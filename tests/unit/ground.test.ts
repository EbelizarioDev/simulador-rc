import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
  gearStations,
  validateAircraft,
  weight,
  wheelbase,
  wheelIds,
  type Aircraft,
} from '../../src/core/aircraft';
import { STILL_AIR } from '../../src/core/atmosphere';
import { stabilityDerivatives } from '../../src/core/derivatives';
import { NEUTRAL_CONTROLS, thrustForce, type ControlInputs } from '../../src/core/forces';
import {
  FORWARD,
  add,
  cross,
  dot,
  magnitude,
  normalize,
  quatFromAxisAngle,
  quatMultiply,
  rotateBodyToWorld,
  rotateWorldToBody,
  scale,
  sub,
  vec3,
  type Quat,
  type Vec3,
} from '../../src/core/frames';
import {
  ROLLING_FREE,
  WHEEL_IDS,
  clearances,
  contactOffsets,
  resolveGround,
  restHeight,
  restingPitchRad,
  staticWheelLoads,
  steerAngle,
  tailClearance,
  type GroundInputs,
  type WheelId,
  type WheelLoads,
} from '../../src/core/ground';
import {
  FIXED_STEP_SECONDS,
  advance,
  initialState,
  step,
  type FlightState,
} from '../../src/core/simulation';
import { trimPoint } from '../../src/core/trim';
import { G } from '../../src/core/units';
import { replay } from '../../src/sim/replay';

const RAW = readFileSync(
  new URL('../../src/data/aircraft/ranger-v2-1220.json', import.meta.url),
  'utf8',
);

/** The second airframe: a taildragger, which this contact model had to learn (F3). */
const TAILDRAGGER_RAW = readFileSync(
  new URL('../../src/data/aircraft/pa18-super-cub-1700.json', import.meta.url),
  'utf8',
);

function load(): Aircraft {
  return validateAircraft(JSON.parse(RAW));
}

function loadTaildragger(): Aircraft {
  return validateAircraft(JSON.parse(TAILDRAGGER_RAW));
}

const STEPS_PER_SECOND = Math.round(1 / FIXED_STEP_SECONDS);

/**
 * How far a contact point may go below the plane before the model is wrong: a
 * tenth of a millimetre, 0.4 % of a tyre radius.
 *
 * A rigid wheel does not penetrate by design — the solver stops the approach
 * before the position moves, so what is left is not a spring's compression but
 * the *integrator's* second-order error over one 4 ms step, and it only exists
 * while the attitude is rotating. Measured across the inputs in this file, at
 * thirty sweeps: -2.8e-17 m rolling straight, -3.6e-13 m through a full-pedal
 * ground loop, and -7.1e-5 m in the worst case known — full elevator at 7 m/s with
 * 0.8 throttle, still on the wheels and rotating nose-up, the last row of the
 * sweep below. The declared tolerance is 1e-4 m, 1.4x that worst case, not the
 * comfortable one. The half-metre drop has its own, larger, measured bound
 * (`DROP_PENETRATION_M`) and does not widen this one.
 */
const PENETRATION_TOLERANCE_M = 1e-4;

/**
 * How far the half-metre drop's impact step may put a wheel below the plane: 0.25 mm.
 *
 * A separate bound because it is a separate measurement, not a wider one: the drop arrives at
 * 3.1 m/s and the first contact step has to take that approach away while the airframe is still
 * pitching. With the mains 0.023 m behind the CG the same normal impulse turns the body much
 * further over the 0.143 m wheelbase than it could over the 0.550 m one, so the integrator's
 * one-step error is 2.18e-4 m where it used to be 2.9e-13 m. Still 23x inside the solver's own
 * 5 mm contact envelope, and the airframe settles on its wheels to 0.0000 m afterwards, which is
 * what the rest of that test asserts.
 */
const DROP_PENETRATION_M = 2.5e-4;

/** No brake at all: what the aeroplane does on its own wheels. */
const NO_BRAKES = 0;

function controls(overrides: Partial<ControlInputs> = {}): ControlInputs {
  return { ...NEUTRAL_CONTROLS, ...overrides };
}

function ground(overrides: Partial<GroundInputs> = {}): GroundInputs {
  return { ...ROLLING_FREE, ...overrides };
}

/** Level, aligned with the runway, sitting on its wheels at `speedMs` forward. */
function rollingState(aircraft: Aircraft, speedMs = 0): FlightState {
  return initialState({
    position: vec3(0, 0, -restHeight(aircraft)),
    velocity: vec3(speedMs, 0, 0),
  });
}

/** The lowest of the airframe's own contact points, in metres above the plane. */
function lowestClearance(aircraft: Aircraft, state: FlightState): number {
  const heights = clearances(aircraft, state);
  return Math.min(...wheelIds(aircraft).map((id) => heights[id]));
}

/** The plane's own height at each wheel, for a readable failure message. */
function clearanceReport(aircraft: Aircraft, state: FlightState): string {
  const heights = clearances(aircraft, state);
  return wheelIds(aircraft)
    .map((id) => `${id} ${heights[id].toFixed(9)}`)
    .join(', ');
}

/**
 * A nose-up attitude about body +Y by `radians`. Positive pitch is nose-up in
 * this repository's frames (see `units.ts`), which is the pose a taildragger
 * rests in.
 */
function noseUp(radians: number): Quat {
  return quatFromAxisAngle(vec3(0, 1, 0), radians);
}

/** The pose the gear's own geometry rests in: level on a tricycle, nose-up on a taildragger. */
function restingState(aircraft: Aircraft): FlightState {
  return initialState({
    position: vec3(0, 0, -restHeight(aircraft)),
    attitude: noseUp(restingPitchRad(aircraft)),
  });
}

/**
 * A nose-up pose whose **lowest contact** is `clearanceM` above the plane, so the
 * airframe is dropped onto the strip from a chosen attitude rather than placed on
 * it. The CG height that puts that contact exactly on the plane is the largest
 * `-armX sin(p) + z cos(p)` over the stations — the same expression `restHeight`
 * uses for the resting pitch, read at `pitch`.
 */
function noseUpAbove(aircraft: Aircraft, pitch: number, clearanceM: number): FlightState {
  const sin = Math.sin(pitch);
  const cos = Math.cos(pitch);
  const lowest = Math.max(
    ...gearStations(aircraft).map(
      (station) => -station.armX * sin + (station.axleDrop + station.tyreRadius) * cos,
    ),
  );
  return initialState({
    position: vec3(0, 0, -(lowest + clearanceM)),
    attitude: noseUp(pitch),
  });
}

/** The resting pose rolling forward at `speedMs` along the airframe's own nose. */
function restingRollingState(aircraft: Aircraft, speedMs: number): FlightState {
  const attitude = noseUp(restingPitchRad(aircraft));
  return initialState({
    position: vec3(0, 0, -restHeight(aircraft)),
    velocity: rotateBodyToWorld(attitude, vec3(speedMs, 0, 0)),
    attitude,
  });
}

/** Horizontal ground speed, m/s: what a rollout's roll is measured against. */
function groundSpeedMs(state: FlightState): number {
  return Math.hypot(state.velocity.x, state.velocity.y);
}

/** Angle of a rotation quaternion, sign ignored: 0 is level, pi is inverted. */
function rotationAngle(q: Quat): number {
  return 2 * Math.acos(Math.min(1, Math.abs(q.w)));
}

/** Ground-track heading of the nose in world axes: atan2(east, north). */
function noseHeading(state: FlightState): number {
  const nose = rotateBodyToWorld(state.attitude, FORWARD);
  return Math.atan2(nose.y, nose.x);
}

/**
 * What the contact solver is handed at the end of one fixed step: the velocity
 * after gravity has added its one-step increment and before the position has
 * moved. That is exactly the state `step` passes it, and the reason a resting
 * aircraft still carries its weight through the wheels.
 */
function contactStep(
  aircraft: Aircraft,
  state: FlightState,
  inputs: GroundInputs = ground(),
): { loads: WheelLoads; tailLoad: number; inContact: boolean } {
  return resolveGround(
    aircraft,
    {
      position: state.position,
      attitude: state.attitude,
      rates: state.rates,
      velocity: add(state.velocity, vec3(0, 0, G * FIXED_STEP_SECONDS)),
    },
    inputs,
    FIXED_STEP_SECONDS,
  );
}

/** Fly a held stick and brakes for `seconds`, sampling the whole trajectory. */
function roll(
  aircraft: Aircraft,
  start: FlightState,
  stick: ControlInputs,
  brakes: number,
  seconds: number,
): { final: FlightState; distance: number; lowest: number } {
  let state = start;
  let lowest = Number.POSITIVE_INFINITY;
  const steps = Math.round(seconds * STEPS_PER_SECOND);
  for (let index = 0; index < steps; index += 1) {
    state = step(aircraft, state, stick, STILL_AIR, brakes);
    lowest = Math.min(lowest, lowestClearance(aircraft, state));
  }
  return { final: state, distance: state.position.x - start.position.x, lowest };
}

describe('the wheel geometry', () => {
  it('puts three contact points on the plane when the airframe sits level', () => {
    const aircraft = load();
    const offsets = contactOffsets(aircraft);
    const heights = clearances(aircraft, rollingState(aircraft));

    // Level attitude and the CG at the gear's own height: all three wheels are
    // touching at once, which is what "the airframe sits level" means.
    for (const id of WHEEL_IDS) {
      expect(heights[id], `wheel ${id}`).toBeCloseTo(0, 12);
    }
    expect(offsets.mainLeft.y).toBeLessThan(0);
    expect(offsets.mainRight.y).toBeGreaterThan(0);
    expect(offsets.mainLeft.y).toBeCloseTo(-offsets.mainRight.y, 12);
    expect(offsets.mainLeft.x).toBeLessThan(0);
    expect(offsets.mainRight.x).toBeCloseTo(offsets.mainLeft.x, 12);
    expect(offsets.nose.x).toBeGreaterThan(0);
    expect(offsets.nose.y).toBeCloseTo(0, 12);
    // The gear hangs below the CG by the axle drop plus one wheel radius.
    const gear = aircraft.gear;
    expect(restHeight(aircraft)).toBeCloseTo(gear.axleHeightBelowCg + gear.wheelRadius, 12);
    for (const id of WHEEL_IDS) {
      expect(offsets[id].z).toBeCloseTo(restHeight(aircraft), 12);
    }
  });

  it('keeps the wheelbase a sum of arms, never a number of its own', () => {
    const aircraft = load();
    const raw = JSON.parse(RAW) as Record<string, Record<string, unknown>>;
    expect(wheelbase(aircraft)).toBeCloseTo(
      aircraft.gear.mainWheelArmBehindCg + aircraft.gear.noseWheelArmAheadOfCg,
      12,
    );
    expect(raw.gear?.wheelbase).toBeUndefined();
  });

  it('steers the nose wheel with the pedal, and stops at the linkage limit', () => {
    const aircraft = load();
    expect(steerAngle(aircraft, 0)).toBe(0);
    expect(steerAngle(aircraft, 1)).toBeCloseTo(aircraft.gear.steeringLimitRad, 12);
    expect(steerAngle(aircraft, -1)).toBeCloseTo(-aircraft.gear.steeringLimitRad, 12);
    // A pedal beyond full travel is still a pedal at full travel, and a broken
    // input is centred rather than steering the airframe somewhere random.
    expect(steerAngle(aircraft, 4)).toBeCloseTo(aircraft.gear.steeringLimitRad, 12);
    expect(steerAngle(aircraft, Number.NaN)).toBe(0);
  });
});

describe('resting on its wheels', () => {
  const TEN_SECONDS = 10 * STEPS_PER_SECOND;

  it('holds its position and attitude for ten seconds, with no sink and no jitter', () => {
    const aircraft = load();
    const start = rollingState(aircraft);
    let state = start;
    let positionDrift = 0;
    let attitudeDrift = 0;
    let verticalSpeed = 0;
    let lowest = Number.POSITIVE_INFINITY;

    for (let tick = 0; tick < TEN_SECONDS; tick += 1) {
      state = step(aircraft, state, controls(), STILL_AIR, NO_BRAKES);
      positionDrift = Math.max(positionDrift, magnitude(sub(state.position, start.position)));
      attitudeDrift = Math.max(attitudeDrift, rotationAngle(state.attitude));
      verticalSpeed = Math.max(verticalSpeed, Math.abs(state.velocity.z));
      lowest = Math.min(lowest, lowestClearance(aircraft, state));
    }

    // Tolerances: a micrometre of CG travel and a nanoradian of attitude over ten
    // seconds are the residual of the iterative contact solve — 2.0e-16 m and
    // exactly 0 rad were measured — and they do not grow, because every step
    // re-solves from the current state instead of accumulating an error.
    expect(positionDrift).toBeLessThan(1e-6);
    expect(attitudeDrift).toBeLessThan(1e-6);
    expect(verticalSpeed).toBeLessThan(1e-6);
    expect(lowest, clearanceReport(aircraft, state)).toBeGreaterThan(
      -PENETRATION_TOLERANCE_M,
    );
    // Still on all three wheels at the end, not hovering a millimetre above them.
    expect(lowest).toBeLessThan(1e-6);
  });

  it('carries the weight on three non-negative loads, with the owner\'s split', () => {
    const aircraft = load();
    const rest = rollingState(aircraft);
    const { loads, inContact } = contactStep(aircraft, rest);

    expect(inContact).toBe(true);
    for (const id of WHEEL_IDS) {
      expect(loads[id], `load at ${id}`).toBeGreaterThanOrEqual(0);
    }
    // The loads sum to the weight: nothing is holding the airframe up but the
    // wheels, and nothing is pulling it down but gravity.
    const total = loads.mainLeft + loads.mainRight + loads.nose;
    expect(total).toBeCloseTo(weight(aircraft), 5);
    // The factory lateral reference's mains' arm (0.023 m behind the CG) puts the nose at
    // 1.719 N of 10.689 N = 16.1 % — the LIGHT wheel, which is the whole point of a tricycle:
    // it steers without carrying the aeroplane. Each main carries 4.485 N (42.0 %). The 0.094 m
    // photograph-scaled arm used to make the nose the heaviest at 43.9 %, and that was the
    // geometry's consequence reported, not tuned away; the data moved and this reports the new one.
    expect(loads.nose).toBeLessThan(loads.mainLeft);
    expect(loads.nose).toBeLessThan(loads.mainRight);
    expect(loads.nose / total).toBeCloseTo(0.161, 3);
    // Symmetric in roll: both mains sit at the same station and half-track. Asserted
    // relatively, because what is left is the Gauss-Seidel sweep's own residual and not a
    // geometry error — measured 1.5e-6 N on 4.485 N, 3.3e-7 of the load, against the 5e-7
    // absolute the 0.214 m wheelbase left. The sweep visits `mainLeft` first, and the
    // shorter wheelbase couples the three contacts more tightly, so the pair settles a
    // third of a part per million apart instead of a ninth.
    expect(
      Math.abs(loads.mainLeft - loads.mainRight) / loads.mainLeft,
    ).toBeLessThan(1e-6);

    // The split the geometry predicts: the CG is a fulcrum on the wheelbase, so the
    // nose carries main-arm / wheelbase of the weight and each main half of the rest.
    // On the factory lateral reference's 0.023 m mains' arm the wheelbase is 0.143 m and
    // the nose carries 16.1 % against 42.0 % on each main — inside the 12-20 % a tricycle of
    // this size carries (the Cessna 152's own 17 %). The 0.214 m wheelbase of the 0.094 m
    // arm is what put 43.9 % on the nose, and L16's conflict is closed by the data, not here.
    const expected = staticWheelLoads(aircraft);
    expect(loads.nose).toBeCloseTo(expected.nose, 5);
    expect(loads.mainLeft).toBeCloseTo(expected.mainLeft, 5);
    expect(loads.mainRight).toBeCloseTo(expected.mainRight, 5);
    const noseFraction = loads.nose / weight(aircraft);
    // The factory lateral reference's mains' arm (0.023 m behind the CG): 16.1 % on the nose,
    // inside the 12-20 % a tricycle of this size carries. The conflict of L16 is closed.
    expect(noseFraction).toBeGreaterThan(0.12);
    expect(noseFraction).toBeLessThan(0.2);
    expect(noseFraction).toBeCloseTo(0.161, 3);
  });


  it('is at rest, and not creeping, when its three contact points are at rest', () => {
    const aircraft = load();
    // The nanometre rock a complete stop leaves. Level to 1e-7 rad and no further, so
    // the mains straddle the plane by 2.3e-9 m and the nose sits 1.2e-8 m clear of it,
    // with gravity's one-step increment still in the velocity the solver is handed.
    // Without the resting rule this step answers with a rigid body in motion: measured
    // 3.34e-6 m/s of forward creep and -2.50e-5 rad/s of pitch rate, out of nine
    // nanometres of height — and on the real stop in `tests/scenario/rollout.test.ts` it
    // is the same defect in another direction, p = -7.27e-6 rad/s with the CG carrying
    // (1.0e-7, -9.65e-7, -8.5e-8) m/s while all three contact points are at rest to their
    // own 2.2e-9 m/s. A parked tyre holds statically, so the answer is exactly zero —
    // which is also the state `forces.ts`'s own zero-airspeed guard is written against.
    const rock = {
      position: vec3(0, 0, -restHeight(aircraft)),
      attitude: quatFromAxisAngle(vec3(0, 1, 0), 1e-7),
      velocity: vec3(0, 0, G * FIXED_STEP_SECONDS),
      rates: vec3(0, 0, 0),
    };
    const contact = resolveGround(aircraft, rock, ground(), FIXED_STEP_SECONDS);

    expect(contact.inContact).toBe(true);
    expect(contact.velocity.x).toBe(0);
    expect(contact.velocity.y).toBe(0);
    expect(contact.velocity.z).toBe(0);
    expect(contact.rates.x).toBe(0);
    expect(contact.rates.y).toBe(0);
    expect(contact.rates.z).toBe(0);
    // At rest is still parked: the three wheels carry the weight between them.
    const total = contact.loads.mainLeft + contact.loads.mainRight + contact.loads.nose;
    expect(total).toBeCloseTo(weight(aircraft), 5);
  });

  it('does not latch a contact set that is still rolling, or one on two wheels', () => {
    const aircraft = load();
    // A tenth of a metre per second is four orders above the ten micrometres per
    // second a resting contact resolves, so the friction may slow the roll but the
    // solve may not call it rest: 0.0988 m/s left after one step's rolling resistance.
    const rolling = resolveGround(
      aircraft,
      {
        position: vec3(0, 0, -restHeight(aircraft)),
        attitude: { w: 1, x: 0, y: 0, z: 0 },
        velocity: vec3(0.1, 0, G * FIXED_STEP_SECONDS),
        rates: vec3(0, 0, 0),
      },
      ground(),
      FIXED_STEP_SECONDS,
    );
    expect(rolling.velocity.x).toBeGreaterThan(0.09);
    expect(rolling.velocity.x).toBeLessThan(0.1);

    // And a tail-low airframe is on two wheels, not three: its nose wheel is off the
    // grass and falling towards it, so the solve must keep the pitch rate that brings
    // it down. Latching that would freeze a parked airframe in a pose gravity
    // does not hold it in.
    const tailLow = {
      position: vec3(0, 0, -restHeight(aircraft)),
      attitude: quatFromAxisAngle(vec3(0, 1, 0), (9 * Math.PI) / 180),
      velocity: vec3(0, 0, G * FIXED_STEP_SECONDS),
      rates: vec3(0, 0, 0),
    };
    const falling = resolveGround(aircraft, tailLow, ground(), FIXED_STEP_SECONDS);
    expect(falling.inContact).toBe(true);
    // It rocks forward: the nose comes down, so the pitch rate is negative (nose-down
    // about +Y in the body frame is a negative q here).
    expect(Math.abs(falling.rates.y)).toBeGreaterThan(1e-6);
  });
});

describe('the plane is a wall, not a suggestion', () => {
  /**
   * One swept corner: the pedal and the brake, then the stick and the run it is
   * held for. The last row is the worst rotation case known, and the reason the
   * tolerance above is 1e-4 m: full elevator from 7 m/s with the throttle open
   * rotates the airframe nose-up hard enough to put a main wheel 7.1e-5 m below
   * the plane, and it does so while the aircraft is still on its wheels — it lifts
   * off at 1.9 s of the five.
   */
  const CORNERS: readonly (readonly [string, number, number, number, number, number, number])[] = [
    // label, rudder, brakes, throttle, elevator, start speed m/s, seconds
    ['no brakes', 0, 0, 0.7, 0, 6, 4],
    ['brakes', 0, 1, 0.7, 0, 6, 4],
    ['right pedal', 1, 0, 0.7, 0, 6, 4],
    ['left pedal', -1, 0, 0.7, 0, 6, 4],
    ['throttle open and pulling', 1, 0, 0.7, 0.3, 6, 4],
    ['full elevator at 0.8 throttle, lifting off', 0, 0, 0.8, 1, 7, 5],
  ];

  it('never lets a contact point go below the plane under any of the tested inputs', () => {
    const aircraft = load();
    for (const [label, rudder, brakes, throttle, elevator, speedMs, seconds] of CORNERS) {
      const start = rollingState(aircraft, speedMs);
      const stick = controls({ rudder, throttle, elevator });
      const { lowest } = roll(aircraft, start, stick, brakes, seconds);
      expect(lowest, `${label} (${clearanceReport(aircraft, start)})`)
        .toBeGreaterThan(-PENETRATION_TOLERANCE_M);
    }
  });

  it('catches a half-metre drop without sinking through it, and settles on its wheels', () => {
    const aircraft = load();
    // Dropped from half a metre: a little over 3 m/s at touchdown, which is a
    // hard landing on this airframe and still a contact, not a crash.
    const start = initialState({ position: vec3(0, 0, -(restHeight(aircraft) + 0.5)) });
    const { final, lowest } = roll(aircraft, start, controls(), NO_BRAKES, 6);

    // 2.18e-4 m of penetration on the impact step, against the 0.25 mm bound that
    // measurement set: the drop's own case, documented at `DROP_PENETRATION_M`.
    expect(lowest).toBeGreaterThan(-DROP_PENETRATION_M);
    // It stops, on the wheels, rather than bouncing: zero restitution means the
    // normal impulse brings the approach to rest and does not give it back.
    expect(final.velocity.z).toBeGreaterThan(-0.01);
    expect(final.velocity.z).toBeLessThan(0.01);
    // 0.22 mm of settle, from under 0.1: with the mains just behind the CG the contact solve
    // takes a hair longer to find its rest. Well inside the 5 mm contact envelope.
    expect(Math.abs(lowestClearance(aircraft, final))).toBeLessThan(5e-4);
  });

  it('treats a wheel below the contact envelope as broken input, not as a contact', () => {
    const aircraft = load();
    // A scenario that puts the CG at the world origin has buried the wheels
    // 0.133 m in the ground. That is not a landing, and the solver does not
    // shoot the airframe back out: the ground is a plane the model meets, not a
    // safety net. Every airborne test in this repository starts like this.
    const buried = initialState();
    expect(contactStep(aircraft, buried).inContact).toBe(false);
    const after = step(aircraft, buried, controls(), STILL_AIR);
    expect(after.velocity.z).toBeCloseTo(G * FIXED_STEP_SECONDS, 12);
  });
});

describe('friction, brakes and rolling', () => {
  it('stops under the brakes and rolls much farther without them', () => {
    const aircraft = load();
    const start = rollingState(aircraft, 6);
    const braked = roll(aircraft, start, controls(), 1, 12);
    const rolling = roll(aircraft, start, controls(), NO_BRAKES, 12);

    // Brakes: full pedal on the two mains, no thrust. It comes to a stop.
    expect(braked.final.velocity.x).toBeLessThan(0.01);
    expect(braked.final.velocity.x).toBeGreaterThan(-0.01);
    // Rolling free: rolling resistance and the airframe's own drag only.
    expect(rolling.final.velocity.x).toBeGreaterThan(0.5);
    expect(rolling.distance).toBeGreaterThan(3 * braked.distance);

    // Both measured, both asserted, both above the plane for the whole run.
    expect(braked.distance).toBeGreaterThan(1);
    expect(braked.distance).toBeLessThan(12);
    expect(rolling.distance).toBeGreaterThan(20);
    expect(braked.lowest).toBeGreaterThan(-PENETRATION_TOLERANCE_M);
    expect(rolling.lowest).toBeGreaterThan(-PENETRATION_TOLERANCE_M);
  });

  it('does not creep when it is standing still with the brakes off', () => {
    const aircraft = load();
    const start = rollingState(aircraft);
    const { final } = roll(aircraft, start, controls(), NO_BRAKES, 5);

    // Rolling resistance is a force against motion, not a force that makes some.
    expect(final.position.x).toBeCloseTo(0, 6);
    expect(final.position.y).toBeCloseTo(0, 6);
  });
});

describe('steering on the ground', () => {
  it('yaws the airframe the way the pedal points', () => {
    const aircraft = load();
    const start = rollingState(aircraft, 5);
    const right = roll(aircraft, start, controls({ rudder: 1 }), NO_BRAKES, 0.5);
    const left = roll(aircraft, start, controls({ rudder: -1 }), NO_BRAKES, 0.5);
    const straight = roll(aircraft, start, controls(), NO_BRAKES, 0.5);

    // The same convention `forces.ts` pins for the rudder itself: a positive
    // pedal is the right pedal and yaws the nose right, which in NED with +Z
    // down is a positive yaw moment and +Y in the world at zero attitude.
    expect(stabilityDerivatives(aircraft).rudderYawPerRad).toBeGreaterThan(0);
    // Half a second of full pedal turns the nose 0.43 rad (24.5 deg), the
    // kinematic radius `nose arm / tan(steer limit)` at 5 m/s, which is what a
    // tricycle gear's linkage buys.
    expect(noseHeading(right.final)).toBeGreaterThan(0.05);
    expect(noseHeading(left.final)).toBeLessThan(-0.2);
    expect(noseHeading(straight.final)).toBeCloseTo(0, 5);
    // A yaw and not a roll: full pedal on 5 m/s of ground speed turns the nose,
    // it does not bank the wings.
    expect(magnitude(right.final.velocity)).toBeGreaterThan(4);
    // The pedal still yaws rather than rolls, but with 43.9 % of the weight on the steering nose
    // wheel the residual bank is 0.12 rad where it was under 0.02. Recorded as a finding.
    expect(bankedAngle(right.final)).toBeLessThan(0.15);
  });

  it('needs forward motion to turn: a parked airframe with full pedal stays put', () => {
    const aircraft = load();
    const { final } = roll(aircraft, rollingState(aircraft), controls({ rudder: 1 }), NO_BRAKES, 2);
    // The wheel turns, the airframe does not: a steered tyre that is not rolling
    // has no slip to turn into a moment.
    expect(Math.abs(noseHeading(final))).toBeLessThan(1e-6);
    expect(steerAngle(aircraft, 1)).toBeGreaterThan(0.2);
  });
});

/** Little helper: bank angle, so "it is a yaw and not a roll" is checkable. */
function bankedAngle(state: FlightState): number {
  const right = rotateBodyToWorld(state.attitude, vec3(0, 1, 0));
  const down = rotateBodyToWorld(state.attitude, vec3(0, 0, 1));
  return Math.abs(Math.atan2(right.z, down.z));
}

/** Pitch and roll of an attitude, ignoring yaw: how far the airframe is off level. */
function pitchAndRoll(state: FlightState): { pitch: number; roll: number } {
  const forward = rotateBodyToWorld(state.attitude, FORWARD);
  const right = rotateBodyToWorld(state.attitude, vec3(0, 1, 0));
  const down = rotateBodyToWorld(state.attitude, vec3(0, 0, 1));
  return {
    pitch: Math.asin(Math.min(1, Math.max(-1, -forward.z))),
    roll: Math.atan2(right.z, down.z),
  };
}

/**
 * One contact step's momentum, split along the contact normal.
 *
 * Linear momentum is exact and observable through the public interface: the
 * impulses the solver applied are `m * (velocity after - velocity before)`, so
 * their component along the contact normal is `m * dv . up`. The solver also
 * reports the normal impulse it applied, `load . dt`. The two must be the same
 * number: whatever is left over is friction pushing along the normal, and a tyre
 * standing on a plane has nowhere to push except along it.
 *
 * The residual reported here is the plane constraint itself — how far the
 * contact point's normal rate is from the `height / dt` the rigid wheel promises —
 * read after the step, which is where the last friction of the last sweep would
 * have broken it.
 *
 * `brakes` must be the brake value the trajectory was stepped with: the split is
 * a function of it, because the brake is part of the longitudinal demand the
 * friction cap bounds, so measuring with `ground()`'s default of no brakes would
 * report a different configuration than the row's label.
 */
function contactSplit(
  aircraft: Aircraft,
  state: FlightState,
  brakes = 0,
): { frictionAlongNormal: number; worstResidual: number } | null {
  const contact = resolveGround(
    aircraft,
    {
      position: state.position,
      velocity: state.velocity,
      attitude: state.attitude,
      rates: state.rates,
    },
    ground({ brakes }),
    FIXED_STEP_SECONDS,
  );
  if (!contact.inContact) {
    return null;
  }

  const up = rotateWorldToBody(state.attitude, vec3(0, 0, -1));
  const deltaBody = rotateWorldToBody(
    state.attitude,
    sub(contact.velocity, state.velocity),
  );
  const normalImpulse =
    (contact.loads.mainLeft + contact.loads.mainRight + contact.loads.nose) *
    FIXED_STEP_SECONDS;
  const alongNormal = aircraft.mass.allUpMass * dot(deltaBody, up);

  const heights = clearances(aircraft, state);
  const offsets = contactOffsets(aircraft);
  let worstResidual = 0;
  for (const id of WHEEL_IDS) {
    if (contact.loads[id] <= 0) {
      continue;
    }
    const point = add(
      contact.velocity,
      rotateBodyToWorld(state.attitude, cross(contact.rates, offsets[id])),
    );
    worstResidual = Math.max(
      worstResidual,
      Math.abs(-point.z + heights[id] / FIXED_STEP_SECONDS),
    );
  }

  return { frictionAlongNormal: alongNormal - normalImpulse, worstResidual };
}

/**
 * A direction with its component along `normal` removed: the tyre's own plane,
 * derived by the test rather than read from the solver.
 */
function tangentTo(normal: Vec3, direction: Vec3): Vec3 {
  const projected = sub(direction, scale(normal, dot(direction, normal)));
  return scale(projected, 1 / magnitude(projected));
}

describe('determinism on the ground', () => {
  it('flies an identical trajectory from identical inputs', () => {
    const aircraft = load();
    const start = rollingState(aircraft, 5);
    const stick = controls({ rudder: 0.4, elevator: 0.1, throttle: 0.5 });
    const first = roll(aircraft, start, stick, 0.5, 3);
    const second = roll(aircraft, start, stick, 0.5, 3);
    expect(second.final).toEqual(first.final);
    expect(second.distance).toBe(first.distance);
  });

  it('replays to the same frames and the same final state, as the replay standard demands', () => {
    const aircraft = load();
    const options = {
      aircraft,
      initial: rollingState(aircraft, 4),
      script: [
        { atSeconds: 0, controls: controls({ throttle: 0.5 }) },
        { atSeconds: 0.5, controls: controls({ throttle: 0.5, rudder: 0.6 }) },
        { atSeconds: 1.5, controls: controls({ throttle: 0.5, rudder: -0.4, elevator: 0.2 }) },
      ],
      durationSeconds: 3,
    } as const;

    const firstSamples: number[] = [];
    const first = replay({ ...options, onSample: (frame) => firstSamples.push(frame.time) });
    const second = replay(options);

    expect(second.finalState).toEqual(first.finalState);
    expect(second.frames).toEqual(first.frames);
    expect(firstSamples.length).toBeGreaterThan(200);
    // And the ground actually did something: the nose ended up off the runway
    // heading and the airframe is still on its wheels.
    expect(Math.abs(noseHeading(first.finalState))).toBeGreaterThan(0.02);
    expect(Math.abs(lowestClearance(aircraft, first.finalState))).toBeLessThan(1e-3);
  });
});

describe('an airborne airframe is not touched by any of this', () => {
  it('leaves the velocity, the rates and the attitude bit-identical 480 m apart', () => {
    const aircraft = load();
    const trim = trimPoint(aircraft);
    const stick = controls({ throttle: 0.5 });

    const flight = (altitude: number): FlightState =>
      advance(
        aircraft,
        initialState({
          position: vec3(0, 0, -altitude),
          velocity: vec3(trim.speedMs, 0, 0),
          attitude: quatFromAxisAngle(vec3(0, 1, 0), trim.alphaRad),
          thrust: thrustForce(aircraft, trim.throttle, trim.speedMs),
        }),
        stick,
        5 * STEPS_PER_SECOND,
        STILL_AIR,
      );

    const low = flight(20);
    const high = flight(500);

    // Gravity is uniform, so the two trajectories differ by nothing but the
    // altitude they started at. If the ground phase touched the low one — a
    // stray impulse, a position nudge, a re-normalised rate — these would part.
    expect(low.velocity).toEqual(high.velocity);
    expect(low.rates).toEqual(high.rates);
    expect(low.attitude).toEqual(high.attitude);
    expect(low.position.z - high.position.z).toBeCloseTo(480, 9);
    expect(low.position.x).toBeCloseTo(high.position.x, 9);
  });

  it('reports no contact at all for an airframe flying well above the plane', () => {
    const aircraft = load();
    const air = initialState({ position: vec3(0, 0, -40), velocity: vec3(13, 0, 0) });
    const contact = resolveGround(
      aircraft,
      { ...air, rates: vec3(0, 0, 0) },
      ground({ rudder: 1, brakes: 1 }),
      FIXED_STEP_SECONDS,
    );
    expect(contact.inContact).toBe(false);
    expect(contact.loads).toEqual({ mainLeft: 0, mainRight: 0, nose: 0, tail: 0 });
    expect(contact.velocity).toBe(air.velocity);
    expect(contact.rates).toEqual(vec3(0, 0, 0));
    const wheels: readonly WheelId[] = WHEEL_IDS;
    expect(wheels.length).toBe(3);
  });

  it('hands back an airborne load report that cannot be mutated into the next call', () => {
    const aircraft = load();
    const air = initialState({ position: vec3(0, 0, -40), velocity: vec3(13, 0, 0) });
    const motion = { ...air, rates: vec3(0, 0, 0) };
    const first = resolveGround(aircraft, motion, ground(), FIXED_STEP_SECONDS);
    expect(first.inContact).toBe(false);

    // The airborne report is a shared module-level constant, so a caller that
    // writes into it would corrupt every later report in the process. It is
    // frozen: assignment throws in the strict mode every module here is compiled
    // in, and would be a silent no-op in sloppy script code.
    expect(Object.isFrozen(first.loads)).toBe(true);
    const writable = first.loads as { mainLeft: number };
    expect(() => {
      writable.mainLeft = 99;
    }).toThrow();
    expect(first.loads.mainLeft).toBe(0);

    // And the next airborne step still reports the same zeros, by value and by
    // reference: nothing a caller did in between could have reached them.
    const second = resolveGround(aircraft, motion, ground(), FIXED_STEP_SECONDS);
    expect(second.loads).toEqual({ mainLeft: 0, mainRight: 0, nose: 0, tail: 0 });
    expect(second.loads).toBe(first.loads);
  });
});

describe('friction in the plane the tyre is standing on', () => {
  /**
   * The two rotations this airframe HAS on the ground: a full-pedal ground loop at 5 m/s and the
   * same at 3 m/s, both held on the brakes with 0.4 of throttle. The wheels stay loaded while the
   * airframe pitches and rolls, which is what the sweep below needs.
   *
   * It used to be two back-pressure runs from 11 m/s — full elevator, brakes on, and the same
   * with the pedal down. Those ask for 10 deg or more of nose-up on the ground, and this gear
   * cannot hold it: the tip-back margin is `atan(0.023 / 0.133)` = 9.81 deg, so the old premise
   * (written for a 35 deg margin) now costs one grounded step per run and the sweep has nothing
   * to sweep. Measured on those inputs: 1 sample each, against the 50 the premise demands.
   */
  const ROTATIONS = [
    { label: '5 m/s, pedal down, brakes on', speedMs: 5, rudder: 1, brakes: 1, seconds: 4 },
    { label: '3 m/s, pedal down, brakes on', speedMs: 3, rudder: 1, brakes: 1, seconds: 4 },
  ] as const;

  it('never pushes along the contact normal while its axes project, and holds the plane constraint at the end of the sweep', () => {
    const aircraft = load();
    const stick = (rudder: number) => controls({ rudder, throttle: 0.4 });

    let worstFrictionAlongNormal = 0;
    let worstResidual = 0;
    let maxPitch = 0;
    let maxRoll = 0;
    let samples = 0;

    for (const rotation of ROTATIONS) {
      let state = rollingState(aircraft, rotation.speedMs);
      const held = stick(rotation.rudder);
      const steps = Math.round(rotation.seconds * STEPS_PER_SECOND);
      for (let index = 0; index < steps; index += 1) {
        const { pitch, roll } = pitchAndRoll(state);
        maxPitch = Math.max(maxPitch, Math.abs(pitch));
        maxRoll = Math.max(maxRoll, Math.abs(roll));
        // The same brake value the trajectory step below used, so the split
        // measures the configuration the row's label claims and not `ground()`'s
        // default of no brakes at all.
        const split = contactSplit(aircraft, state, rotation.brakes);
        if (split !== null) {
          samples += 1;
          worstFrictionAlongNormal = Math.max(
            worstFrictionAlongNormal,
            Math.abs(split.frictionAlongNormal),
          );
          worstResidual = Math.max(worstResidual, split.worstResidual);
        }
        state = step(aircraft, state, held, STILL_AIR, rotation.brakes);
      }
    }

    // The premise, so a level rollout cannot pass this test by accident: the
    // airframe is genuinely pitched and genuinely rolled while the wheels carry
    // load. Measured: 34.6 deg of pitch and 50.4 deg of roll over 1879 grounded
    // steps. The pitch floor is 80 % of the gear's own tip-back margin —
    // `atan(mainArm / restHeight)` = 9.81 deg — and not the flat 10 deg it used to
    // be: asking a 9.81-degree-margin tricycle for 10 deg of pitch on the ground is
    // asking for an attitude it cannot hold, which is why the back-pressure sweep
    // this replaces now grounds one step per run. Roll keeps its 10 deg floor.
    const tipBackMarginRad = Math.atan(
      aircraft.gear.mainWheelArmBehindCg / restHeight(aircraft),
    );
    expect((tipBackMarginRad * 180) / Math.PI).toBeCloseTo(9.81, 2);
    expect(maxPitch).toBeGreaterThan(0.8 * tipBackMarginRad);
    expect(maxRoll).toBeGreaterThan((10 * Math.PI) / 180);
    expect(samples).toBeGreaterThan(50);

    // The rule: every newton-second of momentum the contact step delivered along
    // the normal is the normal impulse the loads report, so the friction carried
    // none of it. Body axes are not tangent to a pitched or banked plane — the
    // solver used to work at up to 3.6 deg off it, pushing up to 3.6e-8 N s into
    // the ground in a single step and 5.4e-3 N s over the braked run — and a tyre
    // has no grip there. Measured after the fix: 4.8e-16 N s, which is
    // floating-point arithmetic on two sums that are now equal. That is true
    // wherever the projection exists, which is every pose these two runs pass
    // through; where it does not exist the residue is not zero, and the test below
    // measures exactly that case instead of pretending otherwise.
    expect(worstFrictionAlongNormal).toBeLessThan(1e-12);

    // And the plane constraint is satisfied *after* the friction, which is what
    // re-solving the normal inside the sweep buys: a wheel that ends the step
    // 1e-9 m/s off the rate the rigid contact promises is already 4e-12 m of
    // penetration on the next one. Measured: 7.1e-15 m/s.
    expect(worstResidual).toBeLessThan(1e-9);
  });
});

describe('the tyre cap bounds the whole longitudinal demand', () => {
  it('never asks a braked wheel for more forward impulse than mu * N', () => {
    const aircraft = load();
    const gear = aircraft.gear;

    // One main compressed: 6 degrees of bank about the body X axis puts the right
    // main alone on the plane, and the approach rate is a millimetre per second,
    // so that wheel carries 0.27 N — light enough that the tyre is the limit and
    // the brake is not. That is the state the defect needs and the state a
    // rollout onto one wheel really passes through.
    const attitude = quatFromAxisAngle(vec3(1, 0, 0), (6 * Math.PI) / 180);
    const lowMain = rotateBodyToWorld(attitude, contactOffsets(aircraft).mainRight).z;
    const motion = {
      position: vec3(0, 0, -lowMain),
      velocity: vec3(4, 0, 0.001),
      attitude,
      rates: vec3(0, 0, 0),
    };
    const contact = resolveGround(aircraft, motion, ground({ brakes: 1 }), FIXED_STEP_SECONDS);

    // The premise: exactly one wheel is loaded and the brake asks for more than
    // the tyre can give, so the cap — not the brake — decides the impulse.
    expect(contact.inContact).toBe(true);
    expect(contact.loads.mainLeft).toBe(0);
    expect(contact.loads.nose).toBe(0);
    expect(contact.loads.mainRight).toBeGreaterThan(0);
    const normalImpulse = contact.loads.mainRight * FIXED_STEP_SECONDS;
    const brakeImpulse = (gear.brakeTorquePerWheelNm / gear.wheelRadius) * FIXED_STEP_SECONDS;
    expect(brakeImpulse).toBeGreaterThan(gear.tyreFrictionCoefficient * normalImpulse);

    // The impulse the wheel applied, from the momentum it left behind: with one
    // contact this is the whole impulse, so its part along the tyre's forward
    // direction is the total longitudinal impulse — rolling resistance and brake
    // together — for the assertion to compare against the cap.
    const up = rotateWorldToBody(attitude, vec3(0, 0, -1));
    const heading = tangentTo(up, FORWARD);
    const impulse = scale(
      rotateWorldToBody(attitude, sub(contact.velocity, motion.velocity)),
      aircraft.mass.allUpMass,
    );
    const longitudinal = dot(impulse, heading);
    const cap = gear.tyreFrictionCoefficient * normalImpulse;

    // R3-003: the cap bounds the total, not each term. Rolling resistance and
    // brake were two independent caps added together, which let the wheel ask for
    // 1.05 times mu * N — 5 % over, on a wheel that has nothing more to give.
    expect(Math.abs(longitudinal)).toBeLessThanOrEqual(cap * (1 + 1e-9));
    // And it is at the cap, so it is the cap that decided this impulse.
    expect(Math.abs(longitudinal) / cap).toBeCloseTo(1, 9);
  });
});

/**
 * How much the sideways momentum a purely longitudinal slide delivers may change,
 * as a fraction of the wheel's own lateral grip, when the forward sliding doubles.
 * A basis that is orthogonal by construction does not change it at all — the two
 * probes below are the same number. The two independent projections this replaced
 * changed it by 0.169 of the grip at these two speeds: the 0.84 degrees between
 * them turned 5 m/s of extra slide into lateral grip nobody asked for.
 */
const AXIS_TOLERANCE = 1e-9;

describe('the heading and the lateral direction are one tangent basis', () => {
  /**
   * A tyre acts along two directions and two only: its heading and its lateral.
   * They have to be orthogonal in the plane the wheel stands on, or each impulse
   * leans on the other axis — a tyre that drags sideways while it only rolls.
   * Two independent projections of the body axes are tangent but *not*
   * orthogonal: pitched 8 degrees nose-up and banked 6 degrees they meet 0.84
   * degrees apart, and the solver then cancels slip along the wrong line.
   *
   * Both directions the assertions use are derived here, from the attitude alone,
   * and never read out of the solver: `heading` is the body forward projected
   * into the plane, and `sideways` is `heading x normal`, the only direction left
   * in the plane perpendicular to it. The observable is the momentum the step
   * delivers: whatever the solver did internally, if the sideways momentum a
   * purely longitudinal slide produces does not depend on how fast it is sliding,
   * the tyre's lateral grip was not excited by the slide along the heading, which
   * is what orthogonal axes mean.
   */
  const PITCH = (8 * Math.PI) / 180;
  const BANK = (6 * Math.PI) / 180;
  /** The same downward rate on every probe, so the load and the caps match. */
  const APPROACH = 0.3;

  const attitude = quatMultiply(
    quatFromAxisAngle(vec3(1, 0, 0), BANK),
    quatFromAxisAngle(vec3(0, 1, 0), PITCH),
  );
  const normal = rotateWorldToBody(attitude, vec3(0, 0, -1));
  const heading = tangentTo(normal, FORWARD);
  const sideways = normalize(cross(heading, normal));

  /** One contact step from `velocityBody` sliding at `speedMs` along `along`. */
  function contactStep(along: Vec3, speedMs: number) {
    const aircraft = load();
    const offsets = contactOffsets(aircraft);
    const deepest = Math.max(
      ...WHEEL_IDS.map((id) => rotateBodyToWorld(attitude, offsets[id]).z),
    );
    const motion = {
      position: vec3(0, 0, -deepest),
      velocity: rotateBodyToWorld(
        attitude,
        add(scale(along, speedMs), scale(normal, -APPROACH)),
      ),
      attitude,
      rates: vec3(0, 0, 0),
    };
    const contact = resolveGround(
      aircraft,
      motion,
      ground({ brakes: 1 }),
      FIXED_STEP_SECONDS,
    );
    const momentum = scale(
      rotateWorldToBody(attitude, sub(contact.velocity, motion.velocity)),
      aircraft.mass.allUpMass,
    );
    const normalImpulse =
      (contact.loads.mainLeft + contact.loads.mainRight + contact.loads.nose) *
      FIXED_STEP_SECONDS;
    return {
      inContact: contact.inContact,
      loads: contact.loads,
      normalImpulse,
      alongNormal: dot(momentum, normal),
      alongHeading: dot(momentum, heading),
      alongSideways: dot(momentum, sideways),
      // The lateral grip this wheel had to work with in this step, newtons.
      grip: aircraft.gear.tyreFrictionCoefficient * normalImpulse,
    };
  }

  it('does not let sliding along the heading excite the lateral grip', () => {
    const { pitch, roll } = pitchAndRoll({ ...initialState(), attitude });

    // The premise: genuinely pitched, genuinely banked, wheels loaded, and
    // exactly one main carrying the load so each step is that wheel's answer.
    expect(Math.abs(pitch)).toBeGreaterThan((5 * Math.PI) / 180);
    expect(Math.abs(roll)).toBeGreaterThan((5 * Math.PI) / 180);

    const slow = contactStep(heading, 5);
    const fast = contactStep(heading, 10);
    for (const probe of [slow, fast]) {
      expect(probe.inContact).toBe(true);
      expect(probe.loads.mainRight).toBeGreaterThan(0);
      expect(probe.loads.mainLeft).toBe(0);
      expect(probe.loads.nose).toBe(0);
      // Both directions are tangent to the plane the tyre stands on: every
      // newton-second the step delivered along the normal is the normal impulse
      // the loads report, so the friction carried none of it into the ground.
      expect(Math.abs(probe.alongNormal - probe.normalImpulse)).toBeLessThan(1e-12);
    }

    // The rule. Doubling the slide along the heading changes the sideways
    // momentum the step delivers by 1.8e-15 of the wheel's own lateral grip,
    // which is arithmetic on a number that does not depend on the slide at all.
    // Measured before the basis was derived from the normal and the heading:
    // 0.169 of the grip at these two speeds — the projections met 0.84 degrees
    // apart, so `sin(0.84 deg) x 5 m/s` of the slide came out as sideways slip
    // and the tyre answered it with lateral grip it should never have used.
    const change = Math.abs(fast.alongSideways - slow.alongSideways);
    expect(change / slow.grip).toBeLessThan(AXIS_TOLERANCE);
    // And the two probes agree on the longitudinal answer too, so the change
    // above is the axis and not an artefact of the load: it is the same wheel,
    // loaded the same way, sliding twice as fast along the same line.
    expect(Math.abs(fast.alongHeading - slow.alongHeading)).toBeLessThan(1e-12);
  });

  it('answers a sideways slip with lateral grip against it, at the cap', () => {
    const { pitch, roll } = pitchAndRoll({ ...initialState(), attitude });
    expect(Math.abs(pitch)).toBeGreaterThan((5 * Math.PI) / 180);
    expect(Math.abs(roll)).toBeGreaterThan((5 * Math.PI) / 180);

    // One metre per second of slip, both ways, and none at all, in the same pose
    // and with the same load path.
    const toTheRight = contactStep(sideways, 1);
    const toTheLeft = contactStep(sideways, -1);
    const straight = contactStep(sideways, 0);
    for (const probe of [toTheRight, toTheLeft, straight]) {
      expect(probe.inContact).toBe(true);
      expect(probe.loads.mainRight).toBeGreaterThan(0);
      expect(probe.loads.mainLeft).toBe(0);
      expect(probe.loads.nose).toBe(0);
    }

    // Direction first, because orthogonality cannot see it. An inverted cross
    // product inside the solver is inert — the axis and the slip flip together —
    // but a solver that pushed *with* the slip would be exactly as orthogonal and
    // exactly as invariant as this one. Measured: with that bug in a scratch copy
    // the invariance test above still passes and only this one fails. The impulse
    // opposes the slip and changes sign with it — measured
    // -0.15052139411908622 N s for the slip to the right, +0.085423399457571006
    // N s for the slip to the left.
    expect(toTheRight.alongSideways).toBeLessThan(0);
    expect(toTheLeft.alongSideways).toBeGreaterThan(0);

    // And it is the *whole* cap, not a fraction of it: one metre per second is
    // twenty times the slip a single 4 ms step of `mu * N` can cancel on this
    // airframe (`mu * N / m` is about 0.13 m/s), so the tyre saturates and hands
    // back exactly the grip it has. Measured: 1.0000000000000016 of the grip to
    // the right, 0.99999999999999778 to the left.
    expect(-toTheRight.alongSideways / toTheRight.grip).toBeCloseTo(1, 12);
    expect(toTheLeft.alongSideways / toTheLeft.grip).toBeCloseTo(1, 12);
    // A tyre that answered this slip with a tenth of its grip, or with twice it,
    // would satisfy every orthogonality assertion above and fail here.
  });

  it('delivers no sideways impulse at all when nothing is sliding sideways', () => {
    // The single loaded wheel above is the wrong place to ask for "nothing": its
    // normal impulse runs through an offset that is not on the CG, so the impulse
    // itself stirs up sideways slip at that point — measured 0.074 m/s, answered
    // with 0.0832 N s of grip on a wheel that carries 55 N. What is exactly zero
    // is the level airframe on all three wheels, where the two mains mirror each
    // other: the total sideways momentum is 1.1e-18 N s, and there is no slip
    // anywhere to explain a lateral impulse.
    const aircraft = load();
    let rest = rollingState(aircraft);
    for (let index = 0; index < STEPS_PER_SECOND; index += 1) {
      rest = step(aircraft, rest, controls(), STILL_AIR, NO_BRAKES);
    }
    const motion = {
      position: rest.position,
      velocity: add(rest.velocity, vec3(0, 0, G * FIXED_STEP_SECONDS)),
      attitude: rest.attitude,
      rates: rest.rates,
    };
    const contact = resolveGround(aircraft, motion, ground(), FIXED_STEP_SECONDS);
    expect(contact.inContact).toBe(true);
    expect(contact.loads.mainRight).toBeGreaterThan(0);
    expect(contact.loads.nose).toBeGreaterThan(0);

    const sidewaysHere = normalize(rotateWorldToBody(rest.attitude, vec3(0, 1, 0)));
    const momentum = scale(
      rotateWorldToBody(rest.attitude, sub(contact.velocity, motion.velocity)),
      aircraft.mass.allUpMass,
    );
    expect(Math.abs(dot(momentum, sidewaysHere))).toBeLessThan(1e-12);
  });
});

describe('a wheel with no axis left to roll on', () => {
  it('holds the plane constraint and keeps the residue along the normal inside its own cap', () => {
    const aircraft = load();
    const gear = aircraft.gear;

    // 90 degrees of bank: the body's RIGHT axis *is* the plane normal, so the
    // lateral projection has nothing to project and `tangentTo` keeps the body
    // axis — the normal itself. The airframe is buried a millimetre so the low
    // main carries load rather than merely touching, and it rolls forward at
    // 3 m/s with the brakes on, which is a wingtip scrape with the strip coming
    // up at you, not a landing.
    const attitude = quatFromAxisAngle(vec3(1, 0, 0), Math.PI / 2);
    const offsets = contactOffsets(aircraft);
    const deepest = Math.max(
      ...WHEEL_IDS.map((id) => rotateBodyToWorld(attitude, offsets[id]).z),
    );
    const position = vec3(0, 0, 0.001 - deepest);
    const motion = { position, velocity: vec3(3, 0, 0), attitude, rates: vec3(0, 0, 0) };
    const contact = resolveGround(aircraft, motion, ground({ brakes: 1 }), FIXED_STEP_SECONDS);

    expect(contact.inContact).toBe(true);
    // Only the buried main reaches the plane; the other two hang in the air.
    expect(contact.loads.mainLeft).toBe(0);
    expect(contact.loads.nose).toBe(0);
    expect(contact.loads.mainRight).toBeGreaterThan(0);

    let largest = 0;
    for (const id of WHEEL_IDS) {
      expect(Number.isFinite(contact.loads[id]), `load at ${id}`).toBe(true);
      expect(contact.loads[id], `load at ${id}`).toBeGreaterThanOrEqual(0);
      largest = Math.max(largest, contact.loads[id]);
    }
    // Finite has to mean finite: measured, this pose loads the main with 82.0 N
    // on a 10.7 N airframe, because the normal and the degenerate lateral axis
    // are the same line and the two solves pull against each other. The bound is
    // wide on purpose and it is still a bound.
    expect(largest).toBeLessThan(1e6);

    // The plane constraint is the part that has to survive, and it does: the
    // normal impulse re-solved after the friction is the answer to a friction that
    // pushed along its own direction. Measured 5.6e-17 m/s.
    const heights = clearances(aircraft, motion);
    const point = add(
      contact.velocity,
      rotateBodyToWorld(attitude, cross(contact.rates, offsets.mainRight)),
    );
    expect(Math.abs(-point.z + heights.mainRight / FIXED_STEP_SECONDS)).toBeLessThan(1e-9);

    // And the residue is real. With no tangent axis left, the friction carries
    // momentum along the normal instead of none of it, so the momentum delivered
    // along the normal is not the normal impulse the loads report. It is bounded
    // by the same cap every friction impulse is bounded by — measured 0.196806
    // N s, exactly `mu * N` of the 0.328010 N s normal impulse — and it is not
    // zero. This assertion is what keeps the prose in `ground.ts` honest about it.
    const up = rotateWorldToBody(attitude, vec3(0, 0, -1));
    const normalImpulse = contact.loads.mainRight * FIXED_STEP_SECONDS;
    const alongNormal =
      aircraft.mass.allUpMass *
      dot(rotateWorldToBody(attitude, sub(contact.velocity, motion.velocity)), up);
    const residue = alongNormal - normalImpulse;
    expect(Math.abs(residue)).toBeGreaterThan(1e-6);
    expect(Math.abs(residue)).toBeLessThanOrEqual(
      gear.tyreFrictionCoefficient * normalImpulse * (1 + 1e-9),
    );

    // A hundred real steps from that pose, with pedal and brakes on, stay finite:
    // the degenerate geometry is bounded, not explosive.
    let state = initialState({ position, velocity: vec3(3, 0, 0), attitude });
    for (let index = 0; index < 100; index += 1) {
      state = step(aircraft, state, controls({ rudder: 0.2 }), STILL_AIR, 1);
    }
    const numbers = [
      state.position.x,
      state.position.y,
      state.position.z,
      state.velocity.x,
      state.velocity.y,
      state.velocity.z,
      state.rates.x,
      state.rates.y,
      state.rates.z,
      state.attitude.w,
      state.attitude.x,
      state.attitude.y,
      state.attitude.z,
    ];
    for (const number of numbers) {
      expect(Number.isFinite(number)).toBe(true);
    }
  });
});

/**
 * The second layout on the strip (F3): a taildragger's two mains ahead of the CG
 * and its small tail wheel behind it.
 *
 * Nothing here is a new physics rule. The same solver, the same unilateral
 * normal impulses and the same tangent friction basis meet a contact set that is
 * now derived from signed wheel stations, so the only thing the layout changes is
 * where the three points are, which wheel the pedal steers and which radius the
 * brake's torque is divided by.
 */
describe('a taildragger on the strip', () => {
  it('rests its three contacts on the plane at the nose-up attitude its own geometry gives', () => {
    const aircraft = loadTaildragger();
    const pitch = restingPitchRad(aircraft);

    // The resting attitude is derived, not typed: the mains' contact points hang
    // 0.1994 m below the CG and the tail wheel's 0.057 m — its own short leg, 0.037 m, under a
    // 0.020 m tyre — so over the 0.77 m wheelbase the airframe has to sit
    // atan(0.1424 / 0.77) = 10.4776 deg nose-up. It used to be atan(0.0594 / 0.77) = 4.4112 deg,
    // when one `axleHeightBelowCg` cancelled out of that difference and only the tyre radii
    // remained: the airframe read as an inverted tricycle (finding F5). A real Super Cub sits at
    // 10-11 deg three-point, which is the band this pin lives in.
    const pitchDeg = (pitch * 180) / Math.PI;
    expect(pitchDeg).toBeCloseTo(10.4776, 3);
    expect(pitchDeg).toBeGreaterThan(10);
    expect(pitchDeg).toBeLessThan(11);
    expect(pitch).toBeGreaterThan(0);
    // A tricycle's two tyres of one radius put it at exactly zero: the same two
    // stations, one expression, no layout special case. (Zero to the last digit,
    // which is what keeps every Ranger number where it was.)
    expect(restingPitchRad(load())).toBeCloseTo(0, 12);

    const state = restingState(aircraft);
    const heights = clearances(aircraft, state);
    for (const id of wheelIds(aircraft)) {
      expect(heights[id], `wheel ${id}`).toBeCloseTo(0, 12);
    }
    expect(wheelIds(aircraft)).toEqual(['mainLeft', 'mainRight', 'tail']);
    // The CG sits 0.1797 m above the strip in that pose: the axle drop plus the
    // main tyre, rotated back by the pitch, which is not the 0.1994 m of a level
    // airframe. Derived from the same two stations as the pitch. It used to read 0.1919 m at the
    // 4.4112 deg attitude; the steeper stance lowers the CG by 12 mm.
    expect(restHeight(aircraft)).toBeCloseTo(0.1797, 4);
    expect(restHeight(aircraft)).toBeLessThan(
      aircraft.gear.axleHeightBelowCg + aircraft.gear.wheelRadius,
    );
  });

  it('carries the tail wheel at 11.7 % of the arms at level and 15.9 % at its rest attitude', () => {
    const aircraft = loadTaildragger();
    const { loads, inContact } = contactStep(aircraft, restingState(aircraft));

    expect(inContact).toBe(true);
    const total = loads.mainLeft + loads.mainRight + loads.tail;
    expect(total).toBeCloseTo(weight(aircraft), 5);
    expect(loads.tail).toBeLessThan(loads.mainLeft);
    expect(loads.mainLeft).toBeCloseTo(loads.mainRight, 6);
    // The wheel this airframe does not have carries nothing at all.
    expect(loads.nose).toBe(0);

    // The file's own rigging figure: 0.09 / 0.77 = 11.7 % on the tail wheel, which
    // is what the two arms give at a level attitude. Unchanged by the new vertical station,
    // which tilts the airframe but does not move an arm.
    const [main, , third] = gearStations(aircraft);
    const levelShare = main.armX / (main.armX - third.armX);
    expect(levelShare).toBeCloseTo(0.1169, 3);

    // At the attitude it actually rests at, the normal forces are vertical and
    // their arms are the *horizontal* ones: 0.09 cos(10.4776 deg) + 0.1994 sin(10.4776 deg) =
    // 0.12476 m to the mains against -0.65830 m to the tail wheel. The split that balances those is
    // 15.9 %, where the old 4.4112 deg stance gave 13.6 %, and the solver and the analytic answer
    // agree to five decimals — one geometry, two readings of it. The share is above the 10-15 %
    // a bush plane's tail wheel is rigged to by less than a point: at a fixed pair of arms it rises
    // monotonically with nose-up pitch, so a 10-11 deg stance gives about 15.74-16.14 % (0.15741 at
    // 10 deg, 0.16142 at 11 deg), and the lever that would is the mains' 0.09 m arm, which the
    // owner's three-view fixes. Reported to
    // the parent with the number rather than bent here.
    const sin = Math.sin(restingPitchRad(aircraft));
    const cos = Math.cos(restingPitchRad(aircraft));
    const mainArm = main.armX * cos + (main.axleDrop + main.tyreRadius) * sin;
    const thirdArm = third.armX * cos + (third.axleDrop + third.tyreRadius) * sin;
    expect(mainArm).toBeCloseTo(0.12476, 5);
    expect(thirdArm).toBeCloseTo(-0.6583, 5);
    const restShare = mainArm / (mainArm - thirdArm);
    expect(restShare).toBeCloseTo(0.1593, 3);
    expect(restShare).toBeGreaterThan(levelShare);
    expect(loads.tail / total).toBeCloseTo(restShare, 4);

    const expected = staticWheelLoads(aircraft);
    expect(loads.tail).toBeCloseTo(expected.tail, 5);
    expect(loads.mainLeft).toBeCloseTo(expected.mainLeft, 5);
    expect(loads.mainRight).toBeCloseTo(expected.mainRight, 5);
    expect(expected.nose).toBe(0);
  });

  /**
   * The render follows from the same stations, so the one thing worth pinning is the contact point
   * itself: the Cub's tail wheel moved up to its own leg's height and the Ranger's nose wheel did
   * not move at all.
   */
  it('stands its tail wheel on the tail leg\'s own drop, and leaves the Ranger\'s nose wheel where it was', () => {
    const cub = loadTaildragger();
    const cubContacts = contactOffsets(cub);
    // 0.037 m of leg under a 0.020 m tyre. The placeholder this replaces was the common
    // 0.12 m axle drop under that same small tyre — 0.14 m — and it is what a single
    // `axleHeightBelowCg` gives a taildragger.
    expect(cubContacts.tail.z).toBeCloseTo(0.057, 12);
    expect(cubContacts.tail.z).toBeLessThan(
      cub.gear.axleHeightBelowCg + cub.gear.tailWheelRadius,
    );
    // The mains keep the tall gear's station.
    expect(cubContacts.mainLeft.z).toBeCloseTo(0.1994, 12);
    expect(cubContacts.mainRight.z).toBeCloseTo(0.1994, 12);

    // The tricycle is untouched: no tail leg, no tail wheel, and its nose wheel's contact is the
    // 0.105 m axle drop plus the 0.028 m tyre it has always been.
    const ranger = load();
    expect(Number.isNaN(ranger.gear.tailWheelAxleHeightBelowCg)).toBe(true);
    expect(contactOffsets(ranger).nose.z).toBeCloseTo(0.133, 12);
    expect(contactOffsets(ranger).mainLeft.z).toBeCloseTo(0.133, 12);
  });

  it('steers the tail wheel and brakes on the mains, read from the layout', () => {
    const aircraft = loadTaildragger();
    const stations = gearStations(aircraft);
    expect(stations.filter((station) => station.steers).map((station) => station.id)).toEqual([
      'tail',
    ]);
    expect(stations.filter((station) => station.braked).map((station) => station.id)).toEqual([
      'mainLeft',
      'mainRight',
    ]);
    // The wheel that steers is behind the CG, so the pedal is linked the other way
    // round: a right pedal turns the tail wheel left and the nose still goes right.
    expect(stations[2].armX).toBeLessThan(0);
    expect(steerAngle(aircraft, 1)).toBeCloseTo(-aircraft.gear.steeringLimitRad, 12);
    expect(steerAngle(aircraft, -1)).toBeCloseTo(aircraft.gear.steeringLimitRad, 12);
  });

  it('yaws the nose the way the pedal points, and brakes with the pedal held', () => {
    const aircraft = loadTaildragger();
    const start = restingRollingState(aircraft, 3);
    const right = roll(aircraft, start, controls({ rudder: 1 }), NO_BRAKES, 0.5);
    const left = roll(aircraft, start, controls({ rudder: -1 }), NO_BRAKES, 0.5);
    const straight = roll(aircraft, start, controls(), NO_BRAKES, 0.5);

    // The premise: the pedal is actually on a wheel. A solver that still steers
    // the tricycle's `nose` id finds no such wheel here and does not turn at all —
    // measured 3.8e-4 rad, which is the residual a steered wheel of the wrong
    // airframe leaves. With the pedal on the tail wheel: half a second of full
    // pedal at 3 m/s turns the nose 0.4305 rad (24.7 deg) to the right and 0.4305 to
    // the left — symmetric, the sign right, and the same order as the Ranger's
    // 0.43 rad, which is what a right pedal should do on any gear. The reading has
    // moved twice with the data, never the other way round: 0.487 → 0.4813 when
    // `L14` gave the Cub's tail the areas the owner's three-view's traced outlines
    // enclose (`odd/tasks/pa18-super-cub.md`), and 0.4813 → 0.4305 when the tail
    // wheel got its own vertical station (`L15`): standing the airframe at 10.4776
    // deg instead of 4.4112 puts more weight on the tail wheel (15.9 % against
    // 13.6 %) and turns the same pedal through a different contact patch, 10.5 %
    // less nose heading per half second of full pedal.
    expect(noseHeading(right.final)).toBeCloseTo(0.4305, 2);
    expect(noseHeading(left.final)).toBeCloseTo(-0.4305, 2);
    expect(noseHeading(straight.final)).toBeCloseTo(0, 5);

    // And the brakes are on the mains: full pedal from 3 m/s stops it dead
    // (measured 0.000 m/s after 6 s) while the unbraked roll keeps going — 0.4406
    // m/s from rolling resistance and drag alone, where the 4.4112 deg stance
    // measured 0.528. The steeper stance puts more angle of attack on the wing while
    // the wheels still roll, and the induced drag it adds outweighs the rolling
    // resistance the lift unloads. Re-pinned at the measurement rather than left as a
    // 0.5 m/s floor the new stance no longer clears.
    const braked = roll(aircraft, start, controls(), 1, 6);
    const rolling = roll(aircraft, start, controls(), NO_BRAKES, 6);
    expect(groundSpeedMs(braked.final)).toBeLessThan(0.05);
    expect(groundSpeedMs(rolling.final)).toBeCloseTo(0.4406, 3);
  });

  it('settles onto its wheels from a nose-up attitude, and then holds still', () => {
    const aircraft = loadTaildragger();
    const restPitch = restingPitchRad(aircraft);
    // Three degrees steeper than its own rest attitude and 2 cm high: the tail
    // wheel comes down first and the mains follow, which is a taildragger's own
    // arrival on the strip rather than a hand-placed pose.
    const start = noseUpAbove(aircraft, restPitch + (3 * Math.PI) / 180, 0.02);

    let state = start;
    let lowest = Number.POSITIVE_INFINITY;
    for (let tick = 0; tick < 3 * STEPS_PER_SECOND; tick += 1) {
      state = step(aircraft, state, controls(), STILL_AIR, NO_BRAKES);
      lowest = Math.min(lowest, lowestClearance(aircraft, state));
    }

    // It never goes through the plane on the way down (measured: 0.000 m, no
    // penetration at any step)...
    expect(lowest).toBeGreaterThan(-PENETRATION_TOLERANCE_M);
    // ...and it comes to rest on all three, at its own attitude, with the weight
    // carried by the wheels: measured 0.1797 m of CG height at 10.4776 deg, the two
    // numbers `restHeight` and `restingPitchRad` derive, to thirteen digits.
    const heights = clearances(aircraft, state);
    for (const id of wheelIds(aircraft)) {
      expect(Math.abs(heights[id]), `wheel ${id}`).toBeLessThan(1e-4);
    }
    expect(state.position.z).toBeCloseTo(-restHeight(aircraft), 3);
    expect(magnitude(state.velocity)).toBeLessThan(0.01);
    expect(Math.abs(rotationAngle(state.attitude) - restPitch)).toBeLessThan(0.01);
    const contact = contactStep(aircraft, state);
    const total = contact.loads.mainLeft + contact.loads.mainRight + contact.loads.tail;
    expect(total).toBeCloseTo(weight(aircraft), 4);
  });

  it('reports the wheels it does not have as not-a-number and carries no load on them', () => {
    const aircraft = loadTaildragger();
    const heights = clearances(aircraft, restingState(aircraft));
    // `nose` is the tricycle's third wheel. This airframe has none, so the answer
    // to "how high is it" is not a number rather than a plausible one.
    expect(Number.isNaN(heights.nose)).toBe(true);
    const offsets = contactOffsets(aircraft);
    expect(Number.isNaN(offsets.nose.x)).toBe(true);
    expect(offsets.tail.x).toBeCloseTo(-0.68, 12);
    expect(contactStep(aircraft, restingState(aircraft)).loads.nose).toBe(0);
    // And the tricycle's own answer is unchanged: it has no tail wheel.
    const tricycle = load();
    expect(Number.isNaN(clearances(tricycle, rollingState(tricycle)).tail)).toBe(true);
  });
});

/**
 * The tail hard point: a fourth contact on the Ranger, and nothing on the PA-18.
 *
 * The owner flew the model and reported «la cola atraviesa el suelo» (S10): with the mains on the
 * strip the nose could be pulled up past the angle at which the aft fuselage reaches the plane, and
 * nothing was there to stop it. This block pins the three things that fix it — the point, the load
 * it carries apart from the three wheels, and the pitch it holds the airframe to.
 *
 * **The numbers here are the drawn airframe's, and they were checked against it.** `tailX` is
 * `0.3391 - 0.947 = -0.6079 m` from the CG in `src/render/geometry.ts`'s own axes, and the bottom of
 * that tail cap is 0.0147864 m *below* the CG, so the hard point is body (-0.6079, 0, +0.0148) with
 * z down. What decides the tail-touch pitch is that point read against the **main contact plane**:
 * the tail sits 0.133 - 0.0148 = 0.1182 m above it and 0.6079 - 0.023 = 0.5849 m behind it, so the
 * mains-on-the-plane airframe reaches the strip at `atan(0.1182 / 0.5849) = 11.4261 deg` nose-up.
 * (The explorer's map, odd/tasks/polish-delivery.md L13, read 10.48 deg; that angle does not
 * reproduce from the drawing, and 10.4776 deg is the PA-18's own resting stance — see the ADR.)
 */
describe('the tail hard point', () => {
  /**
   * The pose in which the two main **contact points** are exactly on the plane at a chosen pitch,
   * whatever the nose and the tail are doing. The CG height is the main contact's own
   * `-armX sin(p) + z cos(p)`, the same expression `restHeight` reads at the resting pitch.
   */
  function mainsOnPlane(aircraft: Aircraft, pitch: number): FlightState {
    const attitude = noseUp(pitch);
    const main = contactOffsets(aircraft).mainLeft;
    return initialState({
      position: vec3(0, 0, -rotateBodyToWorld(attitude, main).z),
      attitude,
    });
  }

  const TAIL_TOUCH_RAD = (11.4261 * Math.PI) / 180;

  it('never touches from above: an airframe on its back gets no tail contact', () => {
    // The hard point is the bottom of the tail cap. Rolled past 90 deg that face looks at the sky,
    // and a one-sided push there would launch an airframe already lying through the strip (found
    // by the tip-over rollout scenario, which ran away to NaN before this rule).
    const aircraft = load();
    const offset = aircraft.tailHardPoint!.offset;
    const attitude = quatFromAxisAngle(vec3(1, 0, 0), (170 * Math.PI) / 180);
    const state = initialState({
      position: vec3(0, 0, -rotateBodyToWorld(attitude, offset).z),
      attitude,
      velocity: vec3(0, 0, 0.5),
    });
    expect(tailClearance(aircraft, state)).toBeCloseTo(0, 9);
    expect(resolveGround(aircraft, state, ground(), FIXED_STEP_SECONDS).tailLoad).toBe(0);
  });

  it('declares the point from the drawing, behind the CG and just below it', () => {
    const aircraft = load();
    const point = aircraft.tailHardPoint;
    expect(point?.offset.x).toBeCloseTo(-0.6079, 4);
    expect(point?.offset.y).toBe(0);
    // Body z is down: the bottom of the tail cap sits 14.8 mm below the CG, far above the main
    // contact 133 mm below it, which is why the airframe must pitch 11.4 deg to reach it.
    expect(point?.offset.z).toBeCloseTo(0.0148, 4);
    expect(tailClearance(aircraft, rollingState(aircraft))).toBeGreaterThan(0.11);
    // The PA-18 has no hard point at all, so the accessor has no height to report.
    expect(tailClearance(loadTaildragger(), restingState(loadTaildragger()))).toBeNaN();
  });

  it('carries no load while the airframe rolls on its three wheels', () => {
    const aircraft = load();
    const contact = contactStep(aircraft, rollingState(aircraft, 3));
    expect(contact.tailLoad).toBe(0);
    // The three-wheel report is still the three wheels: a fourth contact adds no key to it, and
    // `WHEEL_IDS` still names the tricycle's trio.
    expect(Object.keys(contact.loads).sort()).toEqual([
      'mainLeft',
      'mainRight',
      'nose',
      'tail',
    ]);
    expect(contact.loads.nose).toBeGreaterThan(0);
    expect(contact.loads.tail).toBe(0);
    expect(WHEEL_IDS).toEqual(['mainLeft', 'mainRight', 'nose']);
    // The three of them still add up to the weight: the tail is taking nothing off them.
    expect(contact.loads.mainLeft + contact.loads.mainRight + contact.loads.nose).toBeCloseTo(
      weight(aircraft),
      4,
    );
  });

  it('lands the tail on the plane only past the tail-touch angle, and holds the pitch there', () => {
    const aircraft = load();
    // Below the angle the tail is clear, the strip is carrying the airframe on its mains alone and
    // the answer is the three-wheeled one it has always been.
    for (const pitch of [8, 10, 11, 11.3]) {
      const state = mainsOnPlane(aircraft, (pitch * Math.PI) / 180);
      expect(tailClearance(aircraft, state), `${pitch} deg`).toBeGreaterThan(0);
      expect(contactStep(aircraft, state).tailLoad, `${pitch} deg`).toBe(0);
    }

    // Past it the tail is the thing that reaches the strip, and it bears the load of doing so. The
    // rate is what matters: the tail arrives, so the airframe is pitching up onto it.
    const nearTouch = mainsOnPlane(aircraft, TAIL_TOUCH_RAD - 0.001);
    const pitching = {
      ...nearTouch,
      // Settling onto the strip as it rotates (z is down), so the mains are arriving too.
      velocity: vec3(0, 0, 0.3),
      rates: vec3(0, 1.5, 0),
    };
    const contact = resolveGround(aircraft, pitching, ground(), FIXED_STEP_SECONDS);
    expect(contact.inContact).toBe(true);
    expect(contact.tailLoad).toBeGreaterThan(0);
    // The mains still carry the aeroplane: the tail limits the rotation, it does not take over
    // from the wheels.
    expect(contact.loads.mainLeft + contact.loads.mainRight).toBeGreaterThan(0);
    // And it is a *limited* rotation: the pitch rate is smaller than the one it arrived with, and
    // the tail point ends the step on the plane rather than through it.
    expect(contact.rates.y).toBeLessThan(pitching.rates.y);
    expect(contact.rates.y).toBeGreaterThan(0);
    const landed = {
      position: nearTouch.position,
      attitude: nearTouch.attitude,
      velocity: contact.velocity,
      rates: contact.rates,
    };
    expect(tailClearance(aircraft, landed)).toBeGreaterThan(-PENETRATION_TOLERANCE_M);
  });

  it('never lets the tail go below the plane while the airframe is driven onto it', () => {
    // Driven, not flown: the mains on the plane at 11 deg with a hard nose-up rate is the worst
    // case a pilot can ask for, and it is the pose the owner's «la cola atraviesa el suelo» came
    // from. The tail is a contact now, so the worst it can do is the second-order error the solver's
    // own 5 mm envelope (`CONTACT_ENVELOPE_M` in `src/core/ground.ts`) is written around.
    const aircraft = load();
    const start = mainsOnPlane(aircraft, (11 * Math.PI) / 180);
    let state: FlightState = { ...start, rates: vec3(0, 5, 0) };
    let lowest = Number.POSITIVE_INFINITY;
    let heaviestTailLoad = 0;
    let peakPitch = 0;
    for (let index = 0; index < STEPS_PER_SECOND; index += 1) {
      state = step(aircraft, state, controls({ elevator: 1 }), STILL_AIR);
      lowest = Math.min(lowest, tailClearance(aircraft, state));
      peakPitch = Math.max(peakPitch, -rotateBodyToWorld(state.attitude, FORWARD).z);
      heaviestTailLoad = Math.max(heaviestTailLoad, contactStep(aircraft, state).tailLoad);
    }
    expect(lowest).toBeGreaterThan(-0.005);
    expect(heaviestTailLoad).toBeGreaterThan(0);
    // The pitch never runs away past the angle the geometry allows, and the tail is what stops it.
    expect(peakPitch).toBeLessThan(Math.sin(TAIL_TOUCH_RAD + 0.05));
  });

  it('keeps the tail above the plane through a full-up takeoff run, where the owner saw it sink', () => {
    // The owner's own finding, flown: full up elevator from a rolling start. The airframe leaves
    // the mains at 10.6 deg and keeps rotating in the air, which is the case that used to put the
    // aft fuselage through the strip.
    const aircraft = load();
    let state = rollingState(aircraft, 6);
    const stick = controls({ elevator: 1, throttle: 0.9 });
    let lowest = Number.POSITIVE_INFINITY;
    let peakPitch = 0;
    for (let index = 0; index < 4 * STEPS_PER_SECOND; index += 1) {
      state = step(aircraft, state, stick, STILL_AIR);
      lowest = Math.min(lowest, tailClearance(aircraft, state));
      peakPitch = Math.max(peakPitch, -rotateBodyToWorld(state.attitude, FORWARD).z);
    }
    expect(lowest).toBeGreaterThan(-0.005);
    // The run is only a test of the tail if it rotated into the hard point's regime.
    expect(peakPitch).toBeGreaterThan(Math.sin((10 * Math.PI) / 180));
  });

  it('reports a fourth contact without inventing a wheel, and leaves the PA-18 alone', () => {
    const aircraft = load();
    // A taildragger's tail is a wheel on its own leg; the hard point is not there to be added.
    const taildragger = loadTaildragger();
    const contact = contactStep(taildragger, restingState(taildragger));
    expect(contact.tailLoad).toBe(0);
    expect(contact.loads.tail).toBeGreaterThan(0);
    expect(wheelIds(taildragger)).toEqual(['mainLeft', 'mainRight', 'tail']);
  });
});
