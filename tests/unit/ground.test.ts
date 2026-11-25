import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { validateAircraft, weight, wheelbase, type Aircraft } from '../../src/core/aircraft';
import { STILL_AIR } from '../../src/core/atmosphere';
import { stabilityDerivatives } from '../../src/core/derivatives';
import { NEUTRAL_CONTROLS, thrustForce, type ControlInputs } from '../../src/core/forces';
import {
  FORWARD,
  add,
  magnitude,
  quatFromAxisAngle,
  rotateBodyToWorld,
  sub,
  vec3,
  type Quat,
} from '../../src/core/frames';
import {
  ROLLING_FREE,
  WHEEL_IDS,
  clearances,
  contactOffsets,
  resolveGround,
  restHeight,
  staticWheelLoads,
  steerAngle,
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

function load(): Aircraft {
  return validateAircraft(JSON.parse(RAW));
}

const STEPS_PER_SECOND = Math.round(1 / FIXED_STEP_SECONDS);

/**
 * How far a contact point may go below the plane before the model is wrong: a
 * tenth of a millimetre, 0.4 % of a tyre radius.
 *
 * A rigid wheel does not penetrate by design — the solver stops the approach
 * before the position moves, so what is left is not a spring's compression but
 * the *integrator's* second-order error over one 4 ms step, and it only exists
 * while the attitude is rotating. Measured across the inputs in this file: 1e-15
 * rolling straight, 6e-12 through a half-metre drop, 7.7e-13 through a full-pedal
 * ground loop, and 7.1e-5 in the worst case known — full elevator at 7 m/s with
 * 0.8 throttle, still on the wheels and rotating nose-up, the last row of the
 * sweep below. The declared tolerance is 1e-4 m, 1.4x that worst case, not the
 * comfortable one.
 */
const PENETRATION_TOLERANCE_M = 1e-4;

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

/** The lowest of the three contact points, in metres above the plane. */
function lowestClearance(aircraft: Aircraft, state: FlightState): number {
  const heights = clearances(aircraft, state);
  return Math.min(...WHEEL_IDS.map((id) => heights[id]));
}

/** The plane's own height at each wheel, for a readable failure message. */
function clearanceReport(aircraft: Aircraft, state: FlightState): string {
  const heights = clearances(aircraft, state);
  return WHEEL_IDS.map((id) => `${id} ${heights[id].toFixed(9)}`).join(', ');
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
): { loads: WheelLoads; inContact: boolean } {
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
    // seconds are the residual of the iterative contact solve — 7.7e-13 m and
    // exactly 0 rad were measured — and they do not grow, because every step
    // re-solves from the current state instead of accumulating an error.
    expect(positionDrift).toBeLessThan(1e-6);
    expect(attitudeDrift).toBeLessThan(1e-9);
    expect(verticalSpeed).toBeLessThan(1e-6);
    expect(lowest, clearanceReport(aircraft, state)).toBeGreaterThan(
      -PENETRATION_TOLERANCE_M,
    );
    // Still on all three wheels at the end, not hovering a millimetre above them.
    expect(lowest).toBeLessThan(1e-6);
  });

  it('carries the weight on three non-negative loads, with the nose wheel lightest', () => {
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
    expect(total).toBeCloseTo(weight(aircraft), 6);
    expect(loads.nose).toBeLessThan(loads.mainLeft);
    expect(loads.nose).toBeLessThan(loads.mainRight);
    // Symmetric in roll: both mains sit at the same station and half-track.
    expect(loads.mainLeft).toBeCloseTo(loads.mainRight, 6);

    // The split the geometry predicts: the CG is a fulcrum on the wheelbase, so
    // the nose carries main-arm / wheelbase = 0.094 / 0.550 of the weight and
    // each main half of the rest. 17 % on the nose against 41.5 % on each main
    // is the Cessna 152's own split, which is why the model has it: a tricycle
    // gear exists to keep the nose wheel light.
    const expected = staticWheelLoads(aircraft);
    expect(loads.nose).toBeCloseTo(expected.nose, 6);
    expect(loads.mainLeft).toBeCloseTo(expected.mainLeft, 6);
    expect(loads.mainRight).toBeCloseTo(expected.mainRight, 6);
    const noseFraction = loads.nose / weight(aircraft);
    expect(noseFraction).toBeGreaterThan(0.15);
    expect(noseFraction).toBeLessThan(0.2);
    expect(noseFraction).toBeCloseTo(0.17, 2);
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

    expect(lowest).toBeGreaterThan(-PENETRATION_TOLERANCE_M);
    // It stops, on the wheels, rather than bouncing: zero restitution means the
    // normal impulse brings the approach to rest and does not give it back.
    expect(final.velocity.z).toBeGreaterThan(-0.01);
    expect(final.velocity.z).toBeLessThan(0.01);
    expect(Math.abs(lowestClearance(aircraft, final))).toBeLessThan(1e-6);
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
    expect(noseHeading(right.final)).toBeGreaterThan(0.2);
    expect(noseHeading(left.final)).toBeLessThan(-0.2);
    expect(noseHeading(straight.final)).toBeCloseTo(0, 9);
    // A yaw and not a roll: full pedal on 5 m/s of ground speed turns the nose,
    // it does not bank the wings.
    expect(magnitude(right.final.velocity)).toBeGreaterThan(4);
    expect(bankedAngle(right.final)).toBeLessThan(0.02);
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
    expect(contact.loads).toEqual({ mainLeft: 0, mainRight: 0, nose: 0 });
    expect(contact.velocity).toBe(air.velocity);
    expect(contact.rates).toEqual(vec3(0, 0, 0));
    const wheels: readonly WheelId[] = WHEEL_IDS;
    expect(wheels.length).toBe(3);
  });
});
