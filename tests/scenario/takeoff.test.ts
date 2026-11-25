import { describe, expect, it } from 'vitest';

import { dragForce } from '../../src/core/aero';
import { pitchSpeed } from '../../src/core/aircraft';
import { thrustForce } from '../../src/core/forces';
import { G, SEA_LEVEL_DENSITY } from '../../src/core/units';
import {
  STEPS_PER_SECOND,
  airspeed,
  climbRateOf,
  controls,
  derivedStallSpeedMs,
  fly,
  groundedState,
  loadAircraft,
  lowestClearance,
  mean,
  pitchOf,
  wheelClearances,
} from './harness';

const aircraft = loadAircraft();
const weight = aircraft.mass.allUpMass * G;
const mass = aircraft.mass.allUpMass;
const stallSpeedMs = derivedStallSpeedMs(aircraft);
const DEGREES = 180 / Math.PI;

/**
 * The multiple of the 1 g stall speed a trainer lifts off at, and why: the wing
 * leaves the ground at `CL_max / multiple^2` of its ceiling, so 1.15-1.25 of the
 * stall speed is `CL` 0.98-0.83 out of 1.3 — 64-75 % of the ceiling, the margin a
 * pilot rotates out at instead of dragging the airframe off the strip. It is a
 * modelling choice, not a measurement of the owner's Ranger, so every band built
 * on it is provisional.
 */
const LIFTOFF_MULTIPLE_MIN = 1.15;
const LIFTOFF_MULTIPLE_MAX = 1.25;
const LIFTOFF_SPEED_MIN_MS = LIFTOFF_MULTIPLE_MIN * stallSpeedMs;
const LIFTOFF_SPEED_MAX_MS = LIFTOFF_MULTIPLE_MAX * stallSpeedMs;

/** The speed at which the pilot starts the pull: the bottom of that band. */
const ROTATION_SPEED_MS = LIFTOFF_SPEED_MIN_MS;
/** The rotation input held from that speed on: half of the elevator's travel. */
const ROTATION_ELEVATOR = 0.5;

/**
 * How far every wheel has to be off the plane to call it flight: a millimetre,
 * a twenty-eighth of a tyre radius. Below it a wheel is touching the strip and
 * the contact solver is still carrying it.
 */
const LIFTOFF_CLEARANCE_M = 0.001;

/**
 * The ground run §4's arithmetic predicts, in metres.
 *
 * §4 gives the two numbers the strip needs: static thrust is 0.93 of the weight
 * (A9) and the propeller unloads linearly to nothing at the pitch speed (A12),
 * so `T(v) = 0.93 W (1 - v / V_pitch)`. Against that stand the mass, the rolling
 * resistance `0.03 W` of the gear's own data, and the airframe's drag at the
 * zero angle of attack it rolls at. The tyre's grip is checked, not integrated:
 * at rest the accelerating demand is `T - D - R` = 9.6 N and a tyre can only
 * pass `mu * W` = 6.4 N, but a rolling wheel does not have to pass its own
 * thrust through the contact patch — the grip binds on braking, where the brake
 * asks 2.86 N of that 6.4 N, not on accelerating.
 *
 * Integrating `dv/a(v)` from rest to `speedMs` is the whole derivation; nothing
 * here is read off the model's own trajectory.
 */
function derivedGroundRunM(speedMs: number): number {
  const intervals = 2000;
  let distance = 0;
  for (let index = 0; index < intervals; index += 1) {
    const low = (speedMs * index) / intervals;
    const high = (speedMs * (index + 1)) / intervals;
    const middle = (low + high) / 2;
    distance += (middle / groundAcceleration(middle)) * (high - low);
  }
  return distance;
}

/** The time to the same speed, `∫ dv / a(v)`, seconds. */
function derivedGroundTimeS(speedMs: number): number {
  const intervals = 2000;
  let time = 0;
  for (let index = 0; index < intervals; index += 1) {
    const low = (speedMs * index) / intervals;
    const high = (speedMs * (index + 1)) / intervals;
    const middle = (low + high) / 2;
    time += (high - low) / groundAcceleration(middle);
  }
  return time;
}

/** Acceleration along the strip at `speedMs`, m/s^2: thrust less rolling resistance and drag. */
function groundAcceleration(speedMs: number): number {
  const rollingResistance = aircraft.gear.rollingResistanceCoefficient * weight;
  const net =
    thrustForce(aircraft, 1, speedMs) - rollingResistance - dragForce(aircraft, 0, speedMs);
  return net / mass;
}

/**
 * The attitude at which the wing carries the weight at `speedMs`, in degrees.
 *
 * Straight from the lift curve: `CL = W / (q S)`, then `alpha = (CL - cl0) / cl_alpha`.
 * This is the rotation a takeoff has to reach, and the reason the derived
 * lift-off speed and the derived lift-off attitude are two statements of the same
 * band rather than two independent targets.
 */
function attitudeCarryingWeightDeg(speedMs: number): number {
  const liftCoef =
    weight / (0.5 * SEA_LEVEL_DENSITY * aircraft.geometry.wingArea * speedMs * speedMs);
  const alpha = (liftCoef - aircraft.lift.cl0) / aircraft.lift.clAlphaPerRad;
  return alpha * DEGREES;
}

/** The ground run §4 predicts for the derived lift-off band, metres. */
const DERIVED_RUN_MIN_M = derivedGroundRunM(LIFTOFF_SPEED_MIN_MS);
const DERIVED_RUN_MAX_M = derivedGroundRunM(LIFTOFF_SPEED_MAX_MS);
/** The time to the same band, seconds. */
const DERIVED_TIME_MIN_S = derivedGroundTimeS(LIFTOFF_SPEED_MIN_MS);
const DERIVED_TIME_MAX_S = derivedGroundTimeS(LIFTOFF_SPEED_MAX_MS);
/** The rotation attitude the same band implies, degrees: higher at the slower end. */
const DERIVED_ATTITUDE_MIN_DEG = attitudeCarryingWeightDeg(LIFTOFF_SPEED_MAX_MS);
const DERIVED_ATTITUDE_MAX_DEG = attitudeCarryingWeightDeg(LIFTOFF_SPEED_MIN_MS);

interface Takeoff {
  /** The elevator the rotation held, -1..1, up positive. */
  readonly elevator: number;
  /** Airspeed the pull started at, m/s. */
  readonly rotationSpeedMs: number;
  /** Airspeed when the nose wheel first left the plane, or null if it never did. */
  readonly noseUpSpeedMs: number | null;
  /** Distance the nose wheel stayed down for, metres. */
  readonly noseUpDistanceM: number | null;
  /** Ground run from rest to the wheels leaving the plane, metres. */
  readonly distanceM: number;
  /** Seconds from rest to the wheels leaving the plane. */
  readonly timeS: number;
  /** Airspeed when the wheels left the plane, m/s. */
  readonly speedMs: number;
  /** Pitch attitude when the wheels left the plane, degrees, nose up positive. */
  readonly pitchDeg: number;
  /** Climb rate five seconds after lift-off, m/s. */
  readonly climbRate5sMs: number;
  /** Airspeed five seconds after lift-off, m/s. */
  readonly speed5sMs: number;
  /** The lowest wheel's clearance at lift-off, metres: positive, or it had not left. */
  readonly clearanceM: number;
}

/**
 * One takeoff: full throttle from rest on the wheels, elevator neutral until the
 * rotation speed, then that elevator held for the five seconds the climb rate is
 * measured over.
 *
 * Returns null when the airframe never leaves the strip inside `seconds`, which
 * is a result in its own right: it is what "does not lift off at this throttle"
 * looks like.
 */
function takeoff(
  elevator = ROTATION_ELEVATOR,
  rotateAtMs = ROTATION_SPEED_MS,
  throttle = 1,
  seconds = 30,
): Takeoff | null {
  let noseUpSpeedMs: number | null = null;
  let noseUpDistanceM: number | null = null;
  let liftOffIndex = -1;
  let distanceM = 0;
  let speedMs = 0;
  let pitchDeg = 0;
  let clearanceM = 0;
  let climbRate5sMs = Number.NaN;
  let speed5sMs = Number.NaN;

  const final = fly(
    aircraft,
    // The motor starts where a ramp leaves it — idle — and the throttle is what
    // spools it, so the run includes the 20 ms the motor takes to answer.
    groundedState(aircraft),
    (_index, current) =>
      controls({
        throttle,
        elevator: airspeed(current) >= rotateAtMs ? elevator : 0,
      }),
    seconds,
    (index, current) => {
      const heights = wheelClearances(aircraft, current);
      if (noseUpSpeedMs === null && heights.nose > LIFTOFF_CLEARANCE_M) {
        noseUpSpeedMs = airspeed(current);
        noseUpDistanceM = current.position.x;
      }
      if (liftOffIndex < 0 && lowestClearance(aircraft, current) > LIFTOFF_CLEARANCE_M) {
        liftOffIndex = index;
        distanceM = current.position.x;
        speedMs = airspeed(current);
        pitchDeg = pitchOf(current) * DEGREES;
        clearanceM = lowestClearance(aircraft, current);
      }
      if (liftOffIndex > 0 && index === liftOffIndex + 5 * STEPS_PER_SECOND) {
        climbRate5sMs = climbRateOf(current);
        speed5sMs = airspeed(current);
      }
    },
  );

  if (liftOffIndex < 0) {
    return null;
  }
  if (Number.isNaN(climbRate5sMs)) {
    // The five-second window has to fit inside the run that was asked for.
    climbRate5sMs = climbRateOf(final);
    speed5sMs = airspeed(final);
  }

  return {
    elevator,
    rotationSpeedMs: rotateAtMs,
    noseUpSpeedMs,
    noseUpDistanceM,
    distanceM,
    timeS: liftOffIndex / STEPS_PER_SECOND,
    speedMs,
    pitchDeg,
    climbRate5sMs,
    speed5sMs,
    clearanceM,
  };
}

/** The pilot's takeoff: rotation at the bottom of the derived band, half up. */
const TAKEOFF = takeoff();
if (TAKEOFF === null) {
  throw new Error('the reference airframe did not leave the strip at full throttle');
}
/** A gentler and a harder rotation, so the run's response to the stick is measured. */
const GENTLE = takeoff(0.2);
const HARD = takeoff(1);

/**
 * Hands off: the same run with the elevator centred, at each throttle setting.
 * Null means it stayed on the strip for the whole minute.
 */
const HANDS_OFF = [0.5, 0.8, 0.9, 1].map((throttle) => ({
  throttle,
  result: takeoff(0, 0, throttle, 60),
}));

/**
 * Takeoff: the ground run, the rotation and the five seconds after it.
 *
 * §3 has no takeoff target — it never had one, because v1 had no ground — so
 * every band in this file is derived and provisional, and the derivations are
 * written next to them: the lift-off speed from §3's stall speed and the multiple
 * above, the run and the time from §4's thrust against mass plus the gear's own
 * rolling resistance and the airframe's drag, and the attitude from the lift
 * curve. The measured answer is reported against them, MISSes included: the
 * owner's own takeoff, timed on his strip for §7.8, is what corrects the model,
 * and nothing here is tuned toward a band.
 *
 * What the numbers say today, and it is still one finding rather than four: the
 * airframe leaves the strip at **1.79 x its own stall speed** instead of
 * 1.15-1.25 x, after a run **3.1 times** the derived one. The slipstream over the
 * tail (T13) shortened the run by 13 % and brought the full-stick rotation down
 * from 11.6 to 10.4 m/s, but it did not finish the job: at 7.3 m/s the stick on
 * the stop makes 0.477 N m of nose-up moment against the 0.810 N m the nose wheel
 * carries, **1.7x short at full power** instead of 3.78x with the tail in still
 * air. Half a tailplane sits in the jet — the contracted tube is 0.21 m across a
 * 0.42 m span — and the same jet that multiplies the elevator also multiplies the
 * tail's own stiffness, so the angle it can reach barely moves. The airframe
 * therefore accelerates well past the speed at which a properly rotated wing
 * flies. The same §4 arithmetic evaluated at the speed the model actually reaches
 * still predicts the measured run to a few per cent, which is the measurement
 * that separates the two causes instead of blaming both.
 */
describe('takeoff from the strip at full throttle', () => {
  it('measures the run, the time, the speed and the attitude at lift-off', () => {
    expect(TAKEOFF.distanceM).toBeGreaterThan(23.5);
    expect(TAKEOFF.distanceM).toBeLessThan(24.2);
    expect(TAKEOFF.timeS).toBeGreaterThan(2.85);
    expect(TAKEOFF.timeS).toBeLessThan(2.95);
    expect(TAKEOFF.speedMs).toBeGreaterThan(12.9);
    expect(TAKEOFF.speedMs).toBeLessThan(13.1);
    expect(TAKEOFF.pitchDeg).toBeGreaterThan(3.85);
    expect(TAKEOFF.pitchDeg).toBeLessThan(4);
    // Lift-off is the wheels leaving the plane, not a scripted moment: the
    // lowest wheel is above the strip and it still has positive height there.
    expect(TAKEOFF.clearanceM).toBeGreaterThan(LIFTOFF_CLEARANCE_M);
  });

  it('lifts off at 1.79 x the stall speed, outside the derived 1.15-1.25 x band', () => {
    // The derivation, stated so the assertion is arithmetic and not taste:
    // CL at lift-off is CL_max / multiple^2, i.e. 0.98 down to 0.83 of 1.3.
    expect(LIFTOFF_SPEED_MIN_MS).toBeGreaterThan(8.3);
    expect(LIFTOFF_SPEED_MIN_MS).toBeLessThan(8.4);
    expect(LIFTOFF_SPEED_MAX_MS).toBeGreaterThan(9);
    expect(LIFTOFF_SPEED_MAX_MS).toBeLessThan(9.2);
    // And the measurement: above the band, by this much. This is the row's MISS,
    // pinned as the number it is until the owner's own takeoff replaces it. The
    // slipstream moved it from 1.85 x to 1.79 x.
    expect(TAKEOFF.speedMs).toBeGreaterThan(LIFTOFF_SPEED_MAX_MS);
    expect(TAKEOFF.speedMs / stallSpeedMs).toBeGreaterThan(1.75);
    expect(TAKEOFF.speedMs / stallSpeedMs).toBeLessThan(1.85);
  });

  it('runs the derived §4 distance once it is asked at the speed it actually reaches', () => {
    // The derived band: 6.1-7.6 m, and 1.3-1.5 s, from thrust against mass,
    // rolling resistance and drag at the derived lift-off speeds.
    expect(DERIVED_RUN_MIN_M).toBeGreaterThan(6);
    expect(DERIVED_RUN_MIN_M).toBeLessThan(6.2);
    expect(DERIVED_RUN_MAX_M).toBeGreaterThan(7.5);
    expect(DERIVED_RUN_MAX_M).toBeLessThan(7.7);
    expect(DERIVED_TIME_MIN_S).toBeGreaterThan(1.29);
    expect(DERIVED_TIME_MAX_S).toBeLessThan(1.49);
    // Measured: more than three times the derived run and about twice the derived
    // time, which is the takeoff's MISS. The time ratio dropped under 2x with the
    // slipstream — 1.97x — because the rotation now starts earlier and the wing
    // takes some of the wheel load, so the run no longer scales with the distance.
    expect(TAKEOFF.distanceM).toBeGreaterThan(3 * DERIVED_RUN_MAX_M);
    expect(TAKEOFF.timeS).toBeGreaterThan(1.9 * DERIVED_TIME_MAX_S);

    // The cause, measured rather than argued: the same §4 chain evaluated at the
    // speed the model really lifts off at predicts the real run to a few per
    // cent. The tyres and the motor are doing their job; it is the rotation that
    // is late.
    const derivedAtMeasuredSpeed = derivedGroundRunM(TAKEOFF.speedMs);
    expect(derivedAtMeasuredSpeed / TAKEOFF.distanceM).toBeGreaterThan(0.95);
    expect(derivedAtMeasuredSpeed / TAKEOFF.distanceM).toBeLessThan(1.1);
    // And the attitude tells the same story: the lift curve says 7.4-9.3 degrees
    // to carry the weight at the derived lift-off speed, and the airframe rotates
    // to 3.7 — it leaves the ground on speed, not on attitude.
    expect(DERIVED_ATTITUDE_MIN_DEG).toBeGreaterThan(7.3);
    expect(DERIVED_ATTITUDE_MAX_DEG).toBeGreaterThan(9.2);
    expect(TAKEOFF.pitchDeg).toBeLessThan(DERIVED_ATTITUDE_MIN_DEG);
  });

  it('rotates the nose wheel off the strip before the mains leave it', () => {
    // Rotation is a specific event in the model, not a label: the nose wheel
    // carries 17 % of the weight and it is the one the elevator lifts first.
    expect(TAKEOFF.noseUpSpeedMs).not.toBeNull();
    const noseUp = TAKEOFF.noseUpSpeedMs as number;
    expect(noseUp).toBeGreaterThan(TAKEOFF.rotationSpeedMs);
    expect(noseUp).toBeLessThan(TAKEOFF.speedMs);
    expect(TAKEOFF.noseUpDistanceM as number).toBeLessThan(TAKEOFF.distanceM);
    // There is air under the nose wheel while the mains are still rolling: a
    // rotation, not a takeoff that happened all at once. The window is still
    // short — under half a metre per second — which is itself the finding above:
    // half a stick at 12.6 m/s is barely enough to lift the nose before the wing
    // takes the whole airframe.
    const rotationWindow = TAKEOFF.speedMs - noseUp;
    expect(rotationWindow).toBeGreaterThan(0.1);
    expect(rotationWindow).toBeLessThan(1);
  });

  it('unloads the nose wheel at 10.4 m/s with the stick on the stop, not at the 8.5-9 m/s a trainer rotates at', () => {
    // The row this task opened, measured and pinned as the number it is. With the
    // stick on the stop from the rotation speed the nose wheel leaves at 10.4 m/s
    // — down from 11.6 before the slipstream existed, and above the 8.5-9 m/s band
    // the diagnosis predicted — and the whole airframe follows at 11.2 m/s.
    expect(HARD).not.toBeNull();
    const hard = HARD as Takeoff;
    expect(hard.noseUpSpeedMs).not.toBeNull();
    const noseUp = hard.noseUpSpeedMs as number;
    expect(noseUp).toBeGreaterThan(10.2);
    expect(noseUp).toBeLessThan(10.6);
    expect(noseUp / stallSpeedMs).toBeGreaterThan(1.4);
    // Why it is not lower, in the numbers the model uses: half the tailplane sits
    // in the contracted slipstream — an immersion of 0.55 at this speed — where
    // the dynamic pressure is 2.33x the freestream, and the same jet stiffens the
    // tail by the same factor. The elevator's moment at 7.3 m/s is 0.477 N m
    // against the 0.810 N m the nose wheel carries, 1.7x short.
    expect(hard.speedMs / stallSpeedMs).toBeGreaterThan(1.5);
    expect(hard.speedMs / stallSpeedMs).toBeLessThan(1.6);
    expect(hard.distanceM).toBeLessThan(TAKEOFF.distanceM);
  });

  it('leaves the ground sooner and slower the more elevator the rotation holds', () => {
    expect(GENTLE).not.toBeNull();
    expect(HARD).not.toBeNull();
    const gentle = GENTLE as Takeoff;
    const hard = HARD as Takeoff;

    // Monotone in the stick: more elevator, shorter run, lower lift-off speed and
    // a flatter attitude left on the strip. Asserted as an ordering, because the
    // ordering is the rule and the three numbers are this airframe's.
    expect(hard.distanceM).toBeLessThan(TAKEOFF.distanceM);
    expect(TAKEOFF.distanceM).toBeLessThan(gentle.distanceM);
    expect(hard.speedMs).toBeLessThan(TAKEOFF.speedMs);
    expect(TAKEOFF.speedMs).toBeLessThan(gentle.speedMs);
    // Even full up does not reach the derived attitude band, which is why the
    // run is long: the stick runs out of authority before the wing runs out of
    // lift.
    expect(hard.pitchDeg).toBeLessThan(DERIVED_ATTITUDE_MIN_DEG);
    expect(gentle.timeS).toBeGreaterThan(TAKEOFF.timeS);
  });

  it('lifts off on its own with the elevator centred, slowly, at 0.8 throttle and above', () => {
    // The airframe trims nose-up for S9's hands-off level flight (`Cm0` is
    // positive), so on the strip the same moment rotates it once the speed is
    // high enough. Reported as what it is: a consequence of the trim solve, not a
    // hidden elevator. The powerplant's own moments raised `Cm0` from 0.0196 to
    // 0.0276, so 0.8 throttle now gets there — after 298 m, twelve times the run
    // a rotated takeoff needs — and 0.5 still does not inside a minute.
    const byThrottle = new Map(HANDS_OFF.map((row) => [row.throttle, row.result]));
    expect(byThrottle.get(0.5)).toBeNull();

    const at08 = byThrottle.get(0.8);
    const at09 = byThrottle.get(0.9);
    const at10 = byThrottle.get(1);
    expect(at08).not.toBeNull();
    expect(at09).not.toBeNull();
    expect(at10).not.toBeNull();
    // It does it slowly and late — 298 m, 87 m and 66 m against the 24 m a
    // rotated takeoff needs — and at the same ~15.1-15.3 m/s either way, which
    // says the rotation, not the power, is what sets that speed.
    expect((at08 as Takeoff).distanceM).toBeGreaterThan(10 * TAKEOFF.distanceM);
    expect((at09 as Takeoff).distanceM).toBeGreaterThan((at10 as Takeoff).distanceM);
    expect((at08 as Takeoff).distanceM).toBeGreaterThan((at09 as Takeoff).distanceM);
    expect((at09 as Takeoff).speedMs).toBeCloseTo((at10 as Takeoff).speedMs, 0);
    expect((at10 as Takeoff).distanceM).toBeGreaterThan(2 * TAKEOFF.distanceM);
    for (const row of HANDS_OFF) {
      if (row.result !== null) {
        expect(row.result.speedMs).toBeLessThan(TAKEOFF.speedMs + 4);
      }
    }
  });

  it('climbs in the five seconds after lift-off by trading the speed it left with', () => {
    // The measured climb is a zoom, not a steady climb: five seconds after
    // lift-off the airframe is 1.83 m/s up and 2.28 m/s slower than it was at
    // lift-off, which is where the height came from. The settled full-throttle
    // climb is §7.2's 1.48 m/s at 14.0 m/s — down from 1.89 at 13.5 m/s, because
    // the slipstream stiffens the tail and the airframe therefore trims at a
    // smaller angle of attack and has to fly faster — and §8 note 1 says why it is
    // that small. No band is claimed for this number beyond "it climbs": there is
    // no steady rate to compare a transient against.
    expect(TAKEOFF.climbRate5sMs).toBeGreaterThan(0);
    expect(TAKEOFF.climbRate5sMs).toBeLessThan(TAKEOFF.speedMs);
    expect(TAKEOFF.speed5sMs).toBeLessThan(TAKEOFF.speedMs);
    expect(TAKEOFF.speedMs - TAKEOFF.speed5sMs).toBeGreaterThan(2);
    // Full throttle, still on the motor: the propeller's own speed limit is
    // above whatever the airframe is doing here.
    expect(TAKEOFF.speed5sMs).toBeLessThan(pitchSpeed(aircraft));
    // The five seconds are the same five the run was measured over, so the
    // number belongs to the airframe and not to a different sample.
    expect(mean([TAKEOFF.speed5sMs, TAKEOFF.speedMs])).toBeGreaterThan(TAKEOFF.speed5sMs);
  });
});
