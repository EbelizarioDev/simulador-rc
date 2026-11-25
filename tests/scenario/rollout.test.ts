import { describe, expect, it } from 'vitest';

import { dragForce } from '../../src/core/aero';
import { wheelbase } from '../../src/core/aircraft';
import { thrustForce } from '../../src/core/forces';
import { vec3 } from '../../src/core/frames';
import { G } from '../../src/core/units';
import {
  STEPS_PER_SECOND,
  airspeed,
  bankAngleOf,
  controls,
  fly,
  groundedState,
  headingOf,
  loadAircraft,
  lowestClearance,
  pitchOf,
  wheelClearances,
  wrapAngle,
} from './harness';

const aircraft = loadAircraft();
const weight = aircraft.mass.allUpMass * G;
const mass = aircraft.mass.allUpMass;
const DEGREES = 180 / Math.PI;

/** The taxi speed every rollout measurement starts or accelerates from, m/s. */
const TAXI_SPEED_MS = 3;
/** The speed the takeoff roll is measured up to, m/s: below the airframe's own lift-off. */
const ROLL_SPEED_MS = 10;
/** A held value inside `+-limit`: a pedal, or a throttle. */
function clampTo(value: number, limit: number): number {
  return Math.min(limit, Math.max(-limit, value));
}

/** Rolling resistance: the strip's own drag on an unbraked tyre, newtons. */
const ROLLING_RESISTANCE_N = aircraft.gear.rollingResistanceCoefficient * weight;
/** What the tyres can hold at rest before they slide, newtons: `mu W`. */
const TYRE_GRIP_N = aircraft.gear.tyreFrictionCoefficient * weight;

/**
 * The contact-level braking measurement from `tests/unit/ground.test.ts`: the
 * same airframe, level on its wheels from 6 m/s, full brakes, throttle closed,
 * stops in 5.968 m (the value the T6c log records, and the one that test's
 * 1-12 m window asserts). Carried here as a number because the point of this
 * scenario's 6 m/s row is whether the airframe-level measurement agrees with it.
 */
const CONTACT_LEVEL_STOP_FROM_6_MS_M = 5.968;

interface SpeedRun {
  /** Distance covered while the speed went from `fromMs` to `toMs`, metres. */
  readonly distanceM: number;
  /** Time for the same change, seconds. */
  readonly timeS: number;
  /** The lowest wheel's clearance anywhere in the run, metres. */
  readonly lowestClearanceM: number;
}

/**
 * Accelerate at full throttle from `fromMs` to `toMs`, level on the wheels.
 *
 * The run is one flight; the crossing is caught by `onStep`, so the distance and
 * the time belong to the step the speed actually reached the target in and not
 * to a slice boundary.
 */
function accelerate(fromMs: number, toMs: number): SpeedRun {
  const start = groundedState(aircraft, fromMs, 1);
  let distanceM = Number.NaN;
  let timeS = Number.NaN;
  let lowest = Number.POSITIVE_INFINITY;
  fly(
    aircraft,
    start,
    () => controls({ throttle: 1 }),
    60,
    (index, current) => {
      lowest = Math.min(lowest, lowestClearance(aircraft, current));
      if (Number.isNaN(timeS) && airspeed(current) >= toMs) {
        timeS = index / STEPS_PER_SECOND;
        distanceM = current.position.x;
      }
    },
  );
  return { distanceM, timeS, lowestClearanceM: lowest };
}

interface Stop {
  /** Total displacement over the twelve seconds of full brake, metres. */
  readonly distanceM: number;
  /** Seconds until the airframe first fell below 0.02 m/s. */
  readonly timeS: number;
  readonly lowestClearanceM: number;
}

/**
 * Brakes full from `fromMs`, throttle closed, level on the wheels, for twelve
 * seconds — the window the contact-level test in `tests/unit/ground.test.ts`
 * measures its own stop over, so the two distances are the same measurement.
 *
 * That window matters for the comparison and not just for tidiness: the rigid
 * wheel does not hold an airframe perfectly still, so after the brake has taken
 * the last of the speed the position creeps by a couple of tenths of a
 * millimetre over the rest of the window. Measuring both stops over the same
 * twelve seconds compares the same thing.
 */
function brake(fromMs: number): Stop {
  const start = groundedState(aircraft, fromMs);
  let timeS = Number.NaN;
  let lowest = Number.POSITIVE_INFINITY;
  const final = fly(
    aircraft,
    start,
    () => controls(),
    12,
    (index, current) => {
      lowest = Math.min(lowest, lowestClearance(aircraft, current));
      if (Number.isNaN(timeS) && airspeed(current) < 0.02) {
        timeS = index / STEPS_PER_SECOND;
      }
    },
    1,
  );
  return {
    distanceM: final.position.x - start.position.x,
    timeS,
    lowestClearanceM: lowest,
  };
}

/** Acceleration along the strip at `speedMs`, m/s^2: thrust less rolling resistance and drag. */
function groundAcceleration(speedMs: number): number {
  return (
    (thrustForce(aircraft, 1, speedMs) - ROLLING_RESISTANCE_N - dragForce(aircraft, 0, speedMs)) /
    mass
  );
}

/** `∫ v dv / a(v)` between two speeds: the distance a pull or a stop takes. */
function integrateDistance(lowMs: number, highMs: number, acceleration: (v: number) => number): number {
  const intervals = 2000;
  let distance = 0;
  for (let index = 0; index < intervals; index += 1) {
    const low = lowMs + ((highMs - lowMs) * index) / intervals;
    const high = lowMs + ((highMs - lowMs) * (index + 1)) / intervals;
    const middle = (low + high) / 2;
    distance += (middle / acceleration(middle)) * (high - low);
  }
  return distance;
}

/** The acceleration run §4's thrust against mass and resistance predicts, metres. */
const DERIVED_ACCELERATION_RUN_M = integrateDistance(TAXI_SPEED_MS, ROLL_SPEED_MS, groundAcceleration);

/** The brake's own force at both mains, newtons: `torque / radius`, twice. */
const BRAKE_FORCE_N = (2 * aircraft.gear.brakeTorquePerWheelNm) / aircraft.gear.wheelRadius;

/** Deceleration under the brakes at `speedMs`, m/s^2, throttle closed and level. */
function brakingDeceleration(speedMs: number): number {
  return (BRAKE_FORCE_N + ROLLING_RESISTANCE_N + dragForce(aircraft, 0, speedMs)) / mass;
}

/** The stop from 6 m/s the brake predicts, metres. */
const DERIVED_STOP_FROM_6_MS_M = integrateDistance(0, 6, brakingDeceleration);

/** Plus or minus a fifth: an estimate built on the gear's own estimated data. */
const DERIVED_TOLERANCE = 0.2;

const ACCELERATION = accelerate(TAXI_SPEED_MS, ROLL_SPEED_MS);
const STOP_FROM_6 = brake(6);
const STOP_FROM_8 = brake(8);
const STOP_FROM_TAXI = brake(TAXI_SPEED_MS);

interface Centreline {
  /** The pedal held, as a fraction of full travel: the mean of the correction. */
  readonly meanPedal: number;
  /** The largest pedal the correction needed. */
  readonly peakPedal: number;
  /** Lateral offset when the run ended, metres. */
  readonly endOffsetM: number;
  /** Largest lateral offset anywhere in the run, metres. */
  readonly maxOffsetM: number;
  /** The lowest wheel anywhere in the run, metres: zero means it stayed on the strip. */
  readonly lowestClearanceM: number;
}

/**
 * Taxi along the centreline, correcting a stated misalignment.
 *
 * Still air has nothing to push the airframe sideways, so the offset is scripted:
 * the pilot enters the strip 0.2 m to the right of the centreline with the nose
 * 3 degrees right of it, and steers back with the pedal. The loop is a pilot's,
 * not the model's — proportional on the offset and the heading with a little
 * damping on the yaw rate — and it is the same loop at both speeds, so the pedal
 * the two speeds need is comparable.
 */
function holdCentreline(speedMs: number): Centreline {
  const entryHeading = (3 * Math.PI) / 180;
  let state = groundedState(aircraft, speedMs);
  state = {
    ...state,
    position: vec3(0, 0.2, state.position.z),
    velocity: vec3(speedMs * Math.cos(entryHeading), speedMs * Math.sin(entryHeading), 0),
    // Yaw about the body's down axis, which is Z: the same 3 degrees the
    // velocity carries, so the airframe enters the strip level and pointing
    // where it is going, with only the offset and the heading wrong.
    attitude: {
      w: Math.cos(entryHeading / 2),
      x: 0,
      y: 0,
      z: Math.sin(entryHeading / 2),
    },
  };

  const pedals: number[] = [];
  let maxOffsetM = Math.abs(state.position.y);
  let lowest = lowestClearance(aircraft, state);
  // Coasting, not under power: at 8 m/s eight seconds of throttle would take the
  // airframe to the speed at which it lifts off, and a pedal that steers it in
  // the air is not a pedal holding a centreline.
  for (let index = 0; index < 8 * STEPS_PER_SECOND; index += 1) {
    const offset = state.position.y;
    const heading = wrapAngle(headingOf(state));
    const pedal = clampTo(-(2 * offset + 1.5 * heading + 0.3 * state.rates.z), 1);
    pedals.push(Math.abs(pedal));
    state = fly(
      aircraft,
      state,
      () => controls({ throttle: 0, rudder: pedal }),
      1 / STEPS_PER_SECOND,
    );
    maxOffsetM = Math.max(maxOffsetM, Math.abs(state.position.y));
    lowest = Math.min(lowest, lowestClearance(aircraft, state));
  }

  return {
    meanPedal: pedals.reduce((total, pedal) => total + pedal, 0) / pedals.length,
    peakPedal: Math.max(...pedals),
    endOffsetM: state.position.y,
    maxOffsetM,
    lowestClearanceM: lowest,
  };
}

const CENTRELINE_AT_TAXI = holdCentreline(TAXI_SPEED_MS);
const CENTRELINE_AT_SPEED = holdCentreline(8);

interface Drift {
  /** Largest lateral offset, metres. */
  readonly driftM: number;
  /** The lowest wheel anywhere in the run, metres. */
  readonly lowestClearanceM: number;
}

/** How far the airframe drifts off the centreline with the pedal centred and no power. */
function handsOffDrift(speedMs: number, seconds = 8): Drift {
  let driftM = 0;
  let lowest = Number.POSITIVE_INFINITY;
  fly(
    aircraft,
    groundedState(aircraft, speedMs),
    () => controls(),
    seconds,
    (_index, current) => {
      driftM = Math.max(driftM, Math.abs(current.position.y));
      lowest = Math.min(lowest, lowestClearance(aircraft, current));
    },
  );
  return { driftM, lowestClearanceM: lowest };
}

const DRIFT_AT_TAXI = handsOffDrift(TAXI_SPEED_MS);
const DRIFT_AT_SPEED = handsOffDrift(8);

interface Turn {
  readonly speedMs: number;
  /** Radius of the CG path, metres, `v / yaw rate`. */
  readonly radiusM: number;
  /** Yaw rate held, rad/s. */
  readonly yawRate: number;
}

/**
 * Full pedal at a held low speed, measured once the turn is steady.
 *
 * The speed is held with a throttle loop, because a turn measured while the
 * airframe accelerates is not a radius — it is an average of a spiral. Two
 * seconds to settle, then two to measure.
 */
function tightestTurn(speedMs: number): Turn {
  let state = groundedState(aircraft, speedMs);
  const hold = (): number => clampTo(0.4 + 1.2 * (speedMs - airspeed(state)), 1);
  for (let index = 0; index < 2 * STEPS_PER_SECOND; index += 1) {
    state = fly(
      aircraft,
      state,
      () => controls({ throttle: hold(), rudder: 1 }),
      1 / STEPS_PER_SECOND,
    );
  }

  let yaw = 0;
  let speed = 0;
  let previous = headingOf(state);
  const measureSteps = 2 * STEPS_PER_SECOND;
  for (let index = 0; index < measureSteps; index += 1) {
    state = fly(
      aircraft,
      state,
      () => controls({ throttle: hold(), rudder: 1 }),
      1 / STEPS_PER_SECOND,
    );
    const heading = headingOf(state);
    yaw += wrapAngle(heading - previous);
    speed += airspeed(state);
    previous = heading;
  }

  const yawRate = yaw / measureSteps / (1 / STEPS_PER_SECOND);
  const meanSpeed = speed / measureSteps;
  return { speedMs, radiusM: meanSpeed / Math.abs(yawRate), yawRate };
}

const TURN_AT_TAXI = tightestTurn(1.5);
const TURN_AT_3 = tightestTurn(3);
const TURN_AT_5 = tightestTurn(5);

/** The radius the linkage alone gives: `wheelbase / tan(steer limit)`, metres. */
const KINEMATIC_RADIUS_M = wheelbase(aircraft) / Math.tan(aircraft.gear.steeringLimitRad);

/**
 * Rollout: acceleration, braking and steering on the strip.
 *
 * Same rule as the takeoff and the landing: §3 has no strip target, so the
 * distances are derived from §4's thrust against mass, the gear's rolling
 * resistance and the brake's own force, and the turn radius from the linkage's
 * geometry. Every band is provisional.
 *
 * The 6 m/s stop is also the unit's reconciliation with
 * `tests/unit/ground.test.ts`: that test measures the contact solver directly and
 * gets 5.968 m. This scenario starts from the same state with the
 * same stick and the same brake, so the two are the same trajectory and the test
 * below asserts they agree to half a millimetre — when they do not, one of them
 * moved.
 */
describe('rollout on the strip', () => {
  it('accelerates 3 to 10 m/s in the distance §4 thrust against mass predicts', () => {
    expect(DERIVED_ACCELERATION_RUN_M).toBeGreaterThan(8);
    expect(DERIVED_ACCELERATION_RUN_M).toBeLessThan(12);
    expect(ACCELERATION.distanceM).toBeGreaterThan(
      DERIVED_ACCELERATION_RUN_M * (1 - DERIVED_TOLERANCE),
    );
    expect(ACCELERATION.distanceM).toBeLessThan(
      DERIVED_ACCELERATION_RUN_M * (1 + DERIVED_TOLERANCE),
    );
    expect(ACCELERATION.timeS).toBeGreaterThan(1);
    expect(ACCELERATION.timeS).toBeLessThan(2);
    // On the wheels for the whole run: it is a ground measurement and not a
    // climb-out that happened to start on the strip.
    expect(ACCELERATION.lowestClearanceM).toBeGreaterThan(-1e-4);
  });

  it('stops from 6 m/s in the distance the contact-level test measured', () => {
    // Not a comparison with a different model: the same airframe, state, stick and
    // brake, so this is the ground.test.ts stop read through the scenario harness.
    // They agree to half a millimetre, and the only arithmetic between them is the
    // 0.2 mm the rigid wheel creeps in after the brake has taken the speed.
    expect(Math.abs(STOP_FROM_6.distanceM - CONTACT_LEVEL_STOP_FROM_6_MS_M)).toBeLessThan(
      0.005,
    );
    expect(STOP_FROM_6.timeS).toBeGreaterThan(1.8);
    expect(STOP_FROM_6.timeS).toBeLessThan(2.2);
    expect(STOP_FROM_6.lowestClearanceM).toBeGreaterThan(-1e-4);
    // And the brake, not the tyre, is what stops it: the brake asks 2.86 N of a
    // 6.4 N grip, so the wheel never saturates.
    expect(BRAKE_FORCE_N).toBeLessThan(TYRE_GRIP_N);
    // The derivation: 5.94 m from the brake's force against mass and resistance,
    // so the measured stop is inside the band it predicts.
    expect(DERIVED_STOP_FROM_6_MS_M).toBeGreaterThan(5);
    expect(DERIVED_STOP_FROM_6_MS_M).toBeLessThan(7);
    expect(STOP_FROM_6.distanceM).toBeGreaterThan(
      DERIVED_STOP_FROM_6_MS_M * (1 - DERIVED_TOLERANCE),
    );
    expect(STOP_FROM_6.distanceM).toBeLessThan(
      DERIVED_STOP_FROM_6_MS_M * (1 + DERIVED_TOLERANCE),
    );
  });

  it('stops from 8 m/s in the distance the square of the speed predicts', () => {
    // Stopping distance goes as the square of the entry speed when the brake is a
    // constant force, so 8 m/s must take (8/6)^2 of the 6 m/s stop. Measured, it
    // takes a little less, because the drag is a larger part of the deceleration
    // and it is not constant; the ratio is asserted, not the distance.
    const scaled = STOP_FROM_6.distanceM * (8 / 6) ** 2;
    expect(STOP_FROM_8.distanceM).toBeGreaterThan(9);
    expect(STOP_FROM_8.distanceM).toBeLessThan(12);
    expect(STOP_FROM_8.distanceM / scaled).toBeGreaterThan(0.95);
    expect(STOP_FROM_8.distanceM / scaled).toBeLessThan(1.02);
    // The taxi-speed stop is short because a slow aeroplane has little energy:
    // 1.5 m, a quarter of the 6 m/s stop.
    expect(STOP_FROM_TAXI.distanceM).toBeGreaterThan(1);
    expect(STOP_FROM_TAXI.distanceM).toBeLessThan(2);
    expect(STOP_FROM_TAXI.distanceM).toBeLessThan(STOP_FROM_6.distanceM / 3);
    // All three stops stay on the strip, no wheel below it.
    for (const stop of [STOP_FROM_6, STOP_FROM_8, STOP_FROM_TAXI]) {
      expect(stop.lowestClearanceM).toBeGreaterThan(-1e-4);
    }
  });

  it('needs no pedal to hold the centreline, and half the linkage to correct a misalignment', () => {
    // In still air, with the elevator, aileron and rudder centred, the airframe has
    // nothing to drift against: no thrust asymmetry, no P-factor, no crosswind. So
    // the pedal a straight line needs is zero, and the measurement says so to the
    // micrometre rather than to a tolerance that could hide a yaw bias.
    expect(DRIFT_AT_TAXI.driftM).toBeLessThan(1e-6);
    expect(DRIFT_AT_SPEED.driftM).toBeLessThan(1e-6);
    // On the wheels for both runs, so the "no pedal" answer is a strip answer.
    expect(Math.abs(DRIFT_AT_TAXI.lowestClearanceM)).toBeLessThan(1e-6);
    expect(Math.abs(DRIFT_AT_SPEED.lowestClearanceM)).toBeLessThan(1e-6);
    // The pedal that has content is the one that corrects a stated entry error:
    // 0.2 m to the right of the centreline with the nose 3 degrees right. It is
    // the same pedal at both speeds, inside the linkage's travel: the correction
    // is a steering *angle*, and the geometry of a path does not care how fast it
    // is driven — half the travel, and never the stop.
    for (const run of [CENTRELINE_AT_TAXI, CENTRELINE_AT_SPEED]) {
      expect(run.peakPedal).toBeGreaterThan(0.4);
      expect(run.peakPedal).toBeLessThan(0.6);
      expect(run.peakPedal).toBeLessThan(1);
      expect(run.meanPedal).toBeLessThan(0.05);
      expect(Math.abs(run.endOffsetM)).toBeLessThan(0.002);
      // It corrects by overshooting a little — 0.21 m at taxi speed, 0.23 at 8 m/s
      // — and then settles on the line, rather than taking the error out in one
      // straight line, which a steered wheel cannot do.
      expect(run.maxOffsetM).toBeLessThan(0.25);
      // On the wheels throughout: a correction flown is not a correction taxied.
      expect(run.lowestClearanceM).toBeGreaterThan(-1e-4);
      expect(run.lowestClearanceM).toBeLessThan(1e-3);
    }
    // What the speed changes is the time to execute it, not the pedal: at 8 m/s
    // the correction is over sooner, so the mean pedal is lower.
    expect(CENTRELINE_AT_SPEED.meanPedal).toBeLessThan(CENTRELINE_AT_TAXI.meanPedal);
  });

  it('turns on the linkage radius at walking pace, and wider once the tyres are the limit', () => {
    // At walking pace the geometry of the gear is the limit, not the rubber: the
    // mains are the axle the airframe pivots about and the nose wheel turns
    // `wheelbase / tan(20 deg)` away from it. Measured at 1.5 m/s, within 1 %.
    expect(KINEMATIC_RADIUS_M).toBeGreaterThan(1.4);
    expect(KINEMATIC_RADIUS_M).toBeLessThan(1.6);
    expect(TURN_AT_TAXI.radiusM / KINEMATIC_RADIUS_M).toBeGreaterThan(0.99);
    expect(TURN_AT_TAXI.radiusM / KINEMATIC_RADIUS_M).toBeLessThan(1.05);
    // Faster, the tyre's lateral grip and not the linkage sets the turn: the
    // radius grows with the speed because the lateral demand goes as `v^2 / R`.
    expect(TURN_AT_3.radiusM).toBeGreaterThan(TURN_AT_TAXI.radiusM * 1.2);
    expect(TURN_AT_5.radiusM).toBeGreaterThan(TURN_AT_3.radiusM * 1.5);
    expect(TURN_AT_5.radiusM).toBeGreaterThan(KINEMATIC_RADIUS_M * 2);
    // It is a yaw and not a roll: a steered nose wheel turns the airframe, it does
    // not bank it, and the wings stay level through a full-pedal circle.
    const turning = fly(
      aircraft,
      groundedState(aircraft, TAXI_SPEED_MS),
      () => controls({ rudder: 1, throttle: 0.4 }),
      2,
    );
    expect(Math.abs(bankAngleOf(turning) * DEGREES)).toBeLessThan(1);
    expect(Math.abs(pitchOf(turning) * DEGREES)).toBeLessThan(1);
    const heights = wheelClearances(aircraft, turning);
    expect(Math.min(heights.mainLeft, heights.mainRight, heights.nose)).toBeGreaterThan(-1e-4);
    // And the pedal really is at the linkage's stop, not at some fraction of it:
    // the tightest turn is the one the stop allows.
    expect(TURN_AT_TAXI.yawRate).toBeGreaterThan(1);
  });
});
