import { describe, expect, it } from 'vitest';

import { dragForce } from '../../src/core/aero';
import { wheelbase } from '../../src/core/aircraft';
import { thrustForce } from '../../src/core/forces';
import { vec3 } from '../../src/core/frames';
import type { FlightState } from '../../src/core/simulation';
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
  restHeightOf,
  wheelClearances,
  wrapAngle,
} from './harness';

const aircraft = loadAircraft();
const weight = aircraft.mass.allUpMass * G;
const mass = aircraft.mass.allUpMass;
const DEGREES = 180 / Math.PI;

/** The taxi speed every rollout measurement starts or accelerates from, m/s. */
const TAXI_SPEED_MS = 3;
/** Walking pace, m/s: the speed the owner's steering ruling is about. */
const WALKING_PACE_MS = 1.5;
/** Where the centreline correction enters: 0.2 m to the right of the line. */
const ENTRY_OFFSET_M = 0.2;
/** The speed the takeoff roll is measured up to, m/s: below the airframe's own lift-off. */
const ROLL_SPEED_MS = 10;

/**
 * The owner's stop on the grass, as the regression below flies it: a slow taxi
 * turn with the pedal held onto the grass (2.084 s), full brakes until it is
 * stopped (1.2 s), then the throttle opened gently with the feet off (2.8 s).
 *
 * The numbers of stick are the ones the report came from — "despacio" is 0.191 of
 * throttle, a fifth of the lever — and the exact ones matter: a neighbouring
 * throttle (0.19, 0.2 and 0.25 all launch) or a pedal 0.03
 * away leaves the stop with a different *direction* of residual airspeed and does
 * not. That is why the defect is a defect and not a corner of the envelope — the
 * launch needed a stop, not a particular stop — and the contact-level reason is
 * pinned in `ground.test.ts` where it belongs.
 */
const GRASS_TURN_THROTTLE = 0.273;
const GRASS_TURN_PEDAL = -0.572;
const GRASS_TURN_SECONDS = 2.084;
const STOP_SECONDS = 1.2;
const GRASS_ROLL_OFF_THROTTLE = 0.191;
const ROLL_OFF_SECONDS = 2.8;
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
// Measured 5.9685 m from 6 m/s with full brakes on the factory lateral reference's mains' arm
// (0.023 m behind the CG), which is the 5.968 m the contact-level test asserted before the
// photograph-scaled 0.094 m arm existed: that arm unloaded the mains under the brake and
// lengthened the stop to 7.162 m, and moving the mains back under the CG restored it.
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

/**
 * Plus or minus a fifth of the derivation.
 *
 * It is back to a fifth from the quarter the 0.094 m mains' arm forced. That arm put the
 * unbraked nose at 43.9 % of the weight, so the mains unloaded under braking and the measured
 * 6 m/s stop ran 20.5 % past the derivation (7.16 m against 5.94 m). With the mains 0.023 m
 * behind the CG the brake loads the nose instead (16.1 % static), the mains keep their grip,
 * and the measured 5.9685 m sits 0.5 % past the derivation — inside the original band.
 */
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
    position: vec3(0, ENTRY_OFFSET_M, state.position.z),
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

const TURN_AT_TAXI = tightestTurn(WALKING_PACE_MS);
const TURN_AT_3 = tightestTurn(3);
const TURN_AT_5 = tightestTurn(5);

/** The radius the linkage alone gives: `wheelbase / tan(steer limit)`, metres. */
const KINEMATIC_RADIUS_M = wheelbase(aircraft) / Math.tan(aircraft.gear.steeringLimitRad);

interface TipOver {
  /** Largest absolute world roll of the body's right axis anywhere in the run, degrees. */
  readonly maxRollDeg: number;
  /** The same roll at the end of the second second, degrees. */
  readonly rollAt2sDeg: number;
  /** Seconds until the roll passed 90 degrees, or null if it never did. */
  readonly tippedAtS: number | null;
  /** Lowest contact point anywhere in the run, metres: a tip-over on the strip, not off it. */
  readonly lowestClearanceM: number;
}

/**
 * The owner's instability, measured: pedal held at walking pace for `seconds`.
 *
 * The entry is the one his ruling is about — 1.5 m/s of taxi speed, 0.4 of throttle, so the
 * airframe is still rolling rather than accelerating away — and `brakes` is 1 unless the caller
 * wants the released-brake control. The roll is the world roll of the body's right axis, the
 * same reading `bankAngleOf` gives: 180 deg means the wings are the other way up.
 */
function pedalAtTaxi(rudder: number, brakes = 1, seconds = 8): TipOver {
  let state = groundedState(aircraft, WALKING_PACE_MS);
  let maxRollDeg = 0;
  let rollAt2sDeg = 0;
  let tippedAtS: number | null = null;
  let lowest = Number.POSITIVE_INFINITY;
  const steps = Math.round(seconds * STEPS_PER_SECOND);
  for (let index = 0; index < steps; index += 1) {
    state = fly(
      aircraft,
      state,
      () => controls({ rudder, throttle: 0.4 }),
      1 / STEPS_PER_SECOND,
      undefined,
      brakes,
    );
    const roll = Math.abs(bankAngleOf(state) * DEGREES);
    lowest = Math.min(lowest, lowestClearance(aircraft, state));
    maxRollDeg = Math.max(maxRollDeg, roll);
    if (index === Math.round(2 * STEPS_PER_SECOND) - 1) {
      rollAt2sDeg = roll;
    }
    if (tippedAtS === null && roll > 90) {
      tippedAtS = (index + 1) / STEPS_PER_SECOND;
    }
  }
  return { maxRollDeg, rollAt2sDeg, tippedAtS, lowestClearanceM: lowest };
}

/** The light end of the pedal, at the walking pace the brief names. */
const TIP_OVER_MILD = pedalAtTaxi(0.2);
/** The pedal on the stop: the owner's "si lo giras con mucha fuerza". */
const TIP_OVER_HARD = pedalAtTaxi(1);
/** The control: the same full pedal with the brake released. */
const TIP_OVER_NO_BRAKES = pedalAtTaxi(1, 0);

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
    // 5.968 m here against the contact-level 5.968 m: they agree, as they did before the
    // 0.094 m mains' arm lengthened the stop to 7.16 m by unloading the mains under the brake.
    expect(Math.abs(STOP_FROM_6.distanceM - CONTACT_LEVEL_STOP_FROM_6_MS_M)).toBeLessThan(
      0.005,
    );
    expect(STOP_FROM_6.timeS).toBeGreaterThan(1.8);
    // 2.01 s, from 2.38 s with the 0.094 m arm and the longer 7.16 m stop.
    expect(STOP_FROM_6.timeS).toBeLessThan(2.2);
    expect(STOP_FROM_6.lowestClearanceM).toBeGreaterThan(-1e-4);
    // And the brake, not the tyre, is what stops it: the brake asks 2.86 N of a
    // 6.4 N grip, so the wheel never saturates.
    expect(BRAKE_FORCE_N).toBeLessThan(TYRE_GRIP_N);
    // The derivation: 5.94 m from the brake's force against mass and resistance,
    // so the measured stop is inside the band it predicts.
    expect(DERIVED_STOP_FROM_6_MS_M).toBeGreaterThan(5);
    expect(DERIVED_STOP_FROM_6_MS_M).toBeLessThan(7);
    // 7.16 m measured against a 5.94 m derivation: the derivation ignores fore-aft load
    // transfer, which the nose-heavy gear now makes large (the same +22 % the landing notes).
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
    // 10.50 m, from 12.83 m with the 0.094 m arm.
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

  it('stops completely on the grass, then rolls off again without leaving it', () => {
    // The owner's report, verbatim (`odd/tasks/airframe-fidelity.md`): "hay un bug
    // nuevo en el que si te detienes completamente en el pasto, y vuelves a avanzar
    // despacio, el avión sale disparado por los aires." The model has one surface —
    // 0.6 of tyre friction and 0.03 of rolling resistance, the values that sit
    // between asphalt and mown grass — so grass and strip are the same plane here,
    // and what the report pins is the *sequence*: turn off the strip at taxi speed,
    // brake to a complete stop, then open the throttle gently.
    //
    // Before a resting contact was made a resting contact (`ground.ts`,
    // `REST_SPEED_M`) this sequence launched the airframe. The stop left nine
    // nanometres of height residue across the mains; the height repair turned that
    // into a 1.0e-6 m/s rocking velocity, because the two heights straddled the
    // plane in opposite directions; and the tail's aerodynamic moment read the
    // resulting airspeed — 1.0e-7 m/s axially, -9.6e-7 m/s laterally, 1 µm/s in all
    // — as 40.0 degrees of attack and -82.2 of sideslip, which the propeller
    // slipstream term scaled into an 8.60 N m moment out of a flow that delivers
    // 3.2 Pa. Measured from there: 16.7 m/s of climb, 90 degrees of pitch and 9.5 m
    // of CG height by the end of the gentle throttle, all of it from a standstill.
    //
    // The bounds are defect detectors, not tuning. At 3.5 m/s the wing makes 0.76 N
    // of the airframe's 10.7 N of weight — 7 % — so it cannot leave the grass at
    // all; 1 cm of CG height is 7.5 % of the gear's own 0.133 m; and what they
    // bound is 9.7e-8 m/s of climb, 0.00 degrees of pitch and 0.00 rad/s of pitch
    // rate.
    const CLIMB_BOUND_MS = 0.01;
    const HEIGHT_BOUND_M = 0.01;
    const PITCH_BOUND_DEG = 0.1;
    const PITCH_RATE_BOUND_RAD_S = 0.01;

    const restHeight = restHeightOf(aircraft);
    const heightOf = (state: FlightState): number => restHeight + state.position.z;
    let climbedMS = 0;
    let highestM = Number.NEGATIVE_INFINITY;
    let maxPitchDeg = 0;
    let maxPitchRate = 0;
    const watch = (state: FlightState): void => {
      climbedMS = Math.max(climbedMS, -state.velocity.z);
      highestM = Math.max(highestM, heightOf(state));
      maxPitchDeg = Math.max(maxPitchDeg, Math.abs(pitchOf(state) * DEGREES));
      maxPitchRate = Math.max(maxPitchRate, Math.abs(state.rates.y));
    };

    // 1. Off the strip and onto the grass: a slow taxi turn, pedal held, 2.084 s.
    let state = groundedState(aircraft);
    state = fly(
      aircraft,
      state,
      () => controls({ throttle: GRASS_TURN_THROTTLE, rudder: GRASS_TURN_PEDAL }),
      GRASS_TURN_SECONDS,
      (_index, sampled) => watch(sampled),
      0,
    );
    expect(Math.hypot(state.velocity.x, state.velocity.y)).toBeGreaterThan(2);

    // 2. Full brakes to a complete stop, held for a second.
    state = fly(
      aircraft,
      state,
      () => controls(),
      STOP_SECONDS,
      (_index, sampled) => watch(sampled),
      1,
    );
    // A parked airframe is at rest, exactly: not creeping at the arithmetic's own
    // last digit, which is what the launch was made of.
    expect(state.velocity.x).toBe(0);
    expect(state.velocity.y).toBe(0);
    expect(state.velocity.z).toBe(0);
    expect(state.rates.x).toBe(0);
    expect(state.rates.y).toBe(0);
    expect(state.rates.z).toBe(0);

    // 3. Gently forward again: 0.191 throttle, feet off, 2.8 s.
    const stoppedState = state;
    state = fly(
      aircraft,
      state,
      () => controls({ throttle: GRASS_ROLL_OFF_THROTTLE }),
      ROLL_OFF_SECONDS,
      (_index, sampled) => watch(sampled),
      0,
    );

    // It rolls off along the grass, in the direction it was already pointing, and it
    // does not fly there: 3.499 m/s measured.
    const rolledOffMs = Math.hypot(state.velocity.x, state.velocity.y);
    expect(rolledOffMs).toBeGreaterThan(3);
    expect(rolledOffMs).toBeLessThan(4);
    expect(state.velocity.z).toBeGreaterThan(-1e-6);
    expect(climbedMS).toBeGreaterThanOrEqual(0);
    expect(climbedMS).toBeLessThan(CLIMB_BOUND_MS);
    // The CG never rose: the height it holds while rolling off is the one it stopped at.
    expect(highestM - heightOf(stoppedState)).toBeLessThan(HEIGHT_BOUND_M);
    expect(heightOf(state)).toBeCloseTo(heightOf(stoppedState), 8);
    // No pitch and no pitch rate: it was never given a moment to pitch on.
    expect(maxPitchDeg).toBeLessThan(PITCH_BOUND_DEG);
    expect(maxPitchRate).toBeLessThan(PITCH_RATE_BOUND_RAD_S);
    // And every wheel is on the plane at the end of it.
    const heights = wheelClearances(aircraft, state);
    for (const id of ['mainLeft', 'mainRight', 'nose'] as const) {
      expect(heights[id], `wheel ${id}`).toBeGreaterThan(-1e-4);
      expect(heights[id], `wheel ${id}`).toBeLessThan(1e-3);
    }
    expect(lowestClearance(aircraft, state)).toBeGreaterThan(-1e-4);
  });

  it('needs no pedal to hold the centreline, and half the linkage to correct a misalignment', () => {
    // In still air, with the elevator, aileron and rudder centred, the airframe has
    // nothing to drift against: no thrust asymmetry, no P-factor, no crosswind. So
    // the pedal a straight line needs is zero, and what the measurement leaves is
    // the contact solve's own creep: 0.10 mm at taxi speed and 0.37 mm at 8 m/s
    // over eight seconds (0.05 mm/s at most), not the 1e-6 m the 0.550 m wheelbase
    // left. The bound is a millimetre — a thirty-sixth of a tyre radius — because
    // below that a yaw bias is still invisible to the pilot, and above it the
    // airframe is being steered by something nobody asked for.
    expect(DRIFT_AT_TAXI.driftM).toBeLessThan(1e-3);
    expect(DRIFT_AT_SPEED.driftM).toBeLessThan(1e-3);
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
      // It corrects by overshooting a little — 0.22 m at taxi speed, 0.25 at 8 m/s
      // — and then settles on the line, rather than taking the error out in one
      // straight line, which a steered wheel cannot do. The bound is the entry
      // offset plus a third, so it says "bounded overshoot" rather than naming a
      // magic distance: the flat 0.25 m it replaces is cleared by 3 mm at 8 m/s.
      expect(run.maxOffsetM).toBeLessThan(ENTRY_OFFSET_M * 1.3);
      // On the wheels throughout: a correction flown is not a correction taxied.
      expect(run.lowestClearanceM).toBeGreaterThan(-1e-4);
      expect(run.lowestClearanceM).toBeLessThan(1e-3);
    }
    // What the speed changes is the time to execute it, not the pedal: at 8 m/s the
    // correction is over sooner and needs 0.049 of the travel against 0.018 at taxi
    // speed. The property is that the correction is a small steering angle, never
    // the stop: both means are a tenth of the 0.4785 peak the entry needs.
    expect(CENTRELINE_AT_SPEED.meanPedal).toBeLessThan(0.1);
    expect(CENTRELINE_AT_TAXI.meanPedal).toBeLessThan(0.1);
  });

  it('turns on the linkage radius at walking pace, and wider once the tyres are the limit', () => {
    // At walking pace the linkage is tight — `wheelbase / tan(20 deg)` on the data's
    // 0.143 m wheelbase is 0.392 m, where the 0.214 m one made it 0.586 — and the
    // measured turn is 0.623 m, 1.59 x that. The linkage sets the geometry and the
    // tyres set the distance: the nose wheel carries 16.1 % of the weight, so its
    // lateral grip is spent before the linkage reaches its stop, and the CG path is
    // wider than the axle's circle by the share the mains have to supply.
    expect(KINEMATIC_RADIUS_M).toBeGreaterThan(0.37);
    expect(KINEMATIC_RADIUS_M).toBeLessThan(0.41);
    expect(TURN_AT_TAXI.radiusM / KINEMATIC_RADIUS_M).toBeGreaterThan(1.5);
    expect(TURN_AT_TAXI.radiusM / KINEMATIC_RADIUS_M).toBeLessThan(1.7);
    // Faster, the tyre's lateral grip and not the linkage sets the turn: the
    // radius grows with the speed because the lateral demand goes as `v^2 / R`.
    expect(TURN_AT_3.radiusM).toBeGreaterThan(TURN_AT_TAXI.radiusM * 1.2);
    expect(TURN_AT_5.radiusM).toBeGreaterThan(TURN_AT_3.radiusM * 1.5);
    expect(TURN_AT_5.radiusM).toBeGreaterThan(KINEMATIC_RADIUS_M * 2);
    // It is a yaw and not a roll: a steered nose wheel turns the airframe, it does
    // not bank it, and the wings stay level through a full-pedal circle. Measured
    // at 3 m/s and 0.4 throttle: 0.00 deg of bank and 0.00 deg of pitch. (With the
    // 0.094 m mains' arm this same two seconds rolled it 180 deg out of level; that
    // was the old gear's consequence, not a property of the steering, and the
    // tip-over test below is where the rolling now belongs.)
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
    // the tightest turn is the one the stop allows. |2.84 rad/s| measured.
    expect(Math.abs(TURN_AT_TAXI.yawRate)).toBeGreaterThan(1);
  });

  it('tips the airframe over on a hard pedal and not on a light one, as the owner ruled', () => {
    // The owner's ruling, verbatim (`odd/tasks/airframe-fidelity.md` L20): "No te preocupes,
    // el modelo real es inestable en el piso, si lo giras con mucha fuerza se puede volcar".
    // The light end was measured first: 0.1, 0.2 and 0.3 of travel at walking pace hold
    // the wings 0.00 deg off level for eight seconds; 0.6 reaches 0.34 deg; the roll starts
    // at 0.8 (12.4 deg inside the first two seconds, over at 2.56 s).
    // The bracket is therefore 0.6-0.8, and the two ends this test pins are 0.2 (nothing) and
    // 1.0 (over).
    //
    // The brakes are not decoration: with the mains 0.023 m behind the CG, braking transfers
    // almost all the fore-aft load to the nose, whose 0.12 m arm is the only one ahead of the
    // CG. The steering wheel then carries enough to roll the airframe over the outer main —
    // with the brakes released the same full pedal never exceeds 0.00 deg, measured.
    expect(TIP_OVER_MILD.tippedAtS).toBeNull();
    expect(TIP_OVER_MILD.maxRollDeg).toBeLessThan(1);
    // On the strip, not in the air: the roll is a tip-over and not a departure.
    expect(TIP_OVER_MILD.lowestClearanceM).toBeGreaterThan(-1e-4);
    expect(TIP_OVER_MILD.lowestClearanceM).toBeLessThan(1e-3);

    expect(TIP_OVER_HARD.tippedAtS).not.toBeNull();
    // Over inside 2.20 s, so the two seconds the mild run was held for already tell
    // them apart: 34.97 deg of roll against 0.00.
    expect(TIP_OVER_HARD.tippedAtS as number).toBeGreaterThan(2);
    expect(TIP_OVER_HARD.tippedAtS as number).toBeLessThan(2.5);
    expect(TIP_OVER_HARD.rollAt2sDeg).toBeGreaterThan(30);
    expect(TIP_OVER_HARD.maxRollDeg).toBeGreaterThan(90);
    // It goes over on the strip, not through it: the worst contact point is
    // 0.08 mm below the plane, inside the same 1e-4 m the rest of this file uses.
    expect(TIP_OVER_HARD.lowestClearanceM).toBeGreaterThan(-1e-4);

    // The mechanism, recorded: the same full pedal with the brakes released
    // leaves the wings level, so it is the brake's load on the nose — not the
    // pedal alone — that rolls it.
    expect(TIP_OVER_NO_BRAKES.maxRollDeg).toBeLessThan(1);
    expect(TIP_OVER_NO_BRAKES.tippedAtS).toBeNull();
  });
});
