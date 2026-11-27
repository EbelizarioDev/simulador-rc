/**
 * Shared scaffolding for the calibration scenarios in this directory.
 *
 * Measurement helpers only: the airframe, the trim state every flight scenario
 * starts from, the rest state every strip scenario starts from, and kinematic
 * readings of a `FlightState`. Nothing here steers the aircraft — a scenario
 * scripts the sticks itself, and nothing here reaches into the core beyond its
 * public functions and the state it returns.
 *
 * Every scenario flies the same way: `fly` steps the core at its own fixed step
 * in still air, `STILL_AIR`, so a number belongs to the airframe and to the
 * sticks and to nothing else. The strip scenarios start from `groundedState`
 * instead of `trimmedState`, because a takeoff begins at rest on the wheels with
 * no flight path to be trimmed to. The targets these numbers are compared against
 * live in `docs/calibration/ranger-v2-1220.md` §3, and the achieved-versus-target
 * table is §8 of the same document: a scenario that changes its numbers must
 * change that table or explain why not.
 */

import { readFileSync } from 'node:fs';

import { validateAircraft, wheelIds, type Aircraft } from '../../src/core/aircraft';
import { STILL_AIR } from '../../src/core/atmosphere';
import {
  NEUTRAL_CONTROLS,
  thrustForce,
  type ControlInputs,
} from '../../src/core/forces';
import {
  FORWARD,
  angleOfAttack,
  magnitude,
  quatFromAxisAngle,
  quatMultiply,
  rotateBodyToWorld,
  rotateWorldToBody,
  sideslipAngle,
  vec3,
} from '../../src/core/frames';
import {
  clearances,
  restHeight,
  type WheelId,
} from '../../src/core/ground';
import { FIXED_STEP_SECONDS, initialState, step, type FlightState } from '../../src/core/simulation';
import { trimPoint, type TrimPoint } from '../../src/core/trim';
import { G, SEA_LEVEL_DENSITY } from '../../src/core/units';

const RAW = readFileSync(
  new URL('../../src/data/aircraft/ranger-v2-1220.json', import.meta.url),
  'utf8',
);

/** Steps per simulated second, taken from the core's own fixed step. */
export const STEPS_PER_SECOND = Math.round(1 / FIXED_STEP_SECONDS);

/** The owner's airframe, loaded from its parameter file. */
export function loadAircraft(): Aircraft {
  return validateAircraft(JSON.parse(RAW));
}

/** The trim point every scenario starts from, for the airframe given. */
export function trimOf(aircraft: Aircraft): TrimPoint {
  return trimPoint(aircraft);
}

/** A control state, with the sticks centred and the throttle closed by default. */
export function controls(overrides: Partial<ControlInputs> = {}): ControlInputs {
  return { ...NEUTRAL_CONTROLS, ...overrides };
}

/**
 * Sitting on its wheels, level and pointing down the strip, at `speedMs` forward.
 *
 * The ground scenarios start here and not from the trim state: a takeoff begins
 * at rest on the strip and a rollout at taxi speed, and neither has a flight
 * path to be trimmed to. The CG sits at the gear's own rest height, so all three
 * wheels are on the plane at step zero — the state a real ramp leaves the
 * airframe in.
 *
 * The thrust the motor is already making is the one its own model gives at this
 * speed and throttle, so a taxi is not a step change followed by a lag unless
 * the scenario commands one.
 */
export function groundedState(
  aircraft: Aircraft,
  speedMs = 0,
  throttle = 0,
): FlightState {
  return initialState({
    position: vec3(0, 0, -restHeight(aircraft)),
    velocity: vec3(speedMs, 0, 0),
    thrust: thrustForce(aircraft, throttle, speedMs),
  });
}

/** Height of each contact point above the plane, metres; negative means below it. */
export function wheelClearances(
  aircraft: Aircraft,
  state: FlightState,
): Record<WheelId, number> {
  return clearances(aircraft, state);
}

/**
 * Height of the nearest wheel above the plane, metres. Zero means touching and
 * anything above it means flying: the one observable that says whether the
 * airframe is on the wheels, rather than an assumption about the model.
 *
 * The wheels are the airframe's own (`wheelIds`): the tricycle's `nose` is `NaN` on
 * a taildragger and vice versa, so a fixed trio of names would report `NaN` for the
 * airframe whose third wheel has the other id — the same `NaN` L3 removed from the
 * HUD's altitude.
 */
export function lowestClearance(aircraft: Aircraft, state: FlightState): number {
  const heights = clearances(aircraft, state);
  return Math.min(...wheelIds(aircraft).map((id) => heights[id]));
}

/**
 * The trimmed state: level path, nose up by the trim angle, motor already at the
 * thrust that trim costs. Every scenario starts here, so what it measures
 * belongs to the airframe and not to a starting condition.
 */
export function trimmedState(
  aircraft: Aircraft,
  trim: TrimPoint = trimPoint(aircraft),
): FlightState {
  return initialState({
    // 400 m up, not 50: a scenario measures a descent, and at 50 m the real
    // ground plane (T6c) ends the glide test's 72 m of sink at ~25 s, leaving it
    // to measure ground roll. Altitude does not enter the flight physics — the
    // air is still and constant-density — so only the room to descend changes.
    position: vec3(0, 0, -400),
    velocity: vec3(trim.speedMs, 0, 0),
    attitude: quatFromAxisAngle(vec3(0, 1, 0), trim.alphaRad),
    thrust: thrustForce(aircraft, trim.throttle, trim.speedMs),
  });
}

/**
 * The trim state rolled into a bank, still at the trim angle of attack and with
 * the flight path momentarily straight.
 *
 * This is the state a spiral scenario needs: the aircraft is banked with the
 * stick already free, so what happens next belongs to the airframe and not to an
 * entry manoeuvre. Rolling the attitude aft of the trim rotation (body-frame
 * roll) keeps the velocity along the nose, so the state has no sideslip to start
 * with — a steady turn is the one state this constructor deliberately does not
 * produce.
 */
export function bankedCruiseState(
  aircraft: Aircraft,
  bankRad: number,
  trim: TrimPoint = trimPoint(aircraft),
): FlightState {
  const level = trimmedState(aircraft, trim);
  const attitude = quatMultiply(
    level.attitude,
    quatFromAxisAngle(vec3(1, 0, 0), bankRad),
  );
  const along = vec3(
    trim.speedMs * Math.cos(trim.alphaRad),
    0,
    trim.speedMs * Math.sin(trim.alphaRad),
  );
  return initialState({
    position: level.position,
    velocity: rotateBodyToWorld(attitude, along),
    attitude,
    thrust: level.thrust,
  });
}

/**
 * Fly a scripted stick for `seconds` in still air and return the final state,
 * calling `onStep` after every integration step so a scenario can sample the
 * flight. The stick is a function of the step index and the state, so a scenario
 * can hold a surface still or change it when the flight reaches a condition.
 *
 * `brakes` is the wheel brake the ground scenarios hold, 0 = rolling free and 1
 * = full pedal. It sits after `onStep` because it is not on the pilot's stick —
 * an RC transmitter has no brake channel — so a flight passes nothing and a
 * rollout passes both.
 */
export function fly(
  aircraft: Aircraft,
  state: FlightState,
  stick: (index: number, state: FlightState) => ControlInputs,
  seconds: number,
  onStep?: (index: number, state: FlightState) => void,
  brakes = 0,
): FlightState {
  let current = state;
  const steps = Math.round(seconds * STEPS_PER_SECOND);
  for (let index = 1; index <= steps; index += 1) {
    current = step(aircraft, current, stick(index, current), STILL_AIR, brakes);
    onStep?.(index, current);
  }
  return current;
}

/** Airspeed in m/s: the speed through the air mass. The air here is still. */
export function airspeed(state: FlightState): number {
  return magnitude(state.velocity);
}

/** Angle of attack in radians, from the state's own attitude and velocity. */
export function alphaOf(state: FlightState): number {
  return angleOfAttack(rotateWorldToBody(state.attitude, state.velocity));
}

/** Sideslip in radians, positive with the relative wind coming from the right. */
export function sideslipOf(state: FlightState): number {
  return sideslipAngle(rotateWorldToBody(state.attitude, state.velocity));
}

/** Climb rate in m/s, positive up. The world frame is NED, so +Z is down. */
export function climbRateOf(state: FlightState): number {
  return -state.velocity.z;
}

/**
 * Pitch attitude in radians, nose up positive.
 *
 * Read off the nose direction in world axes — `asin` of its downward component —
 * so it is the angle a pilot sees between the nose and the horizon. It stays
 * well-behaved through the attitudes a takeoff and a landing pass through, which
 * the Z-Y-X Euler extraction does not far past 45°.
 */
export function pitchOf(state: FlightState): number {
  const nose = rotateBodyToWorld(state.attitude, FORWARD);
  return Math.asin(Math.min(1, Math.max(-1, -nose.z)));
}

/**
 * Height of the CG above the plane with the airframe on its wheels, metres: the
 * zero a landing is judged from, and the same reference the gear is built on.
 */
export function restHeightOf(aircraft: Aircraft): number {
  return restHeight(aircraft);
}

/** Horizontal ground speed in m/s. */
export function groundSpeed(state: FlightState): number {
  return Math.hypot(state.velocity.x, state.velocity.y);
}

/** Ground-track heading in radians: atan2(east, north) over the horizontal velocity. */
export function headingOf(state: FlightState): number {
  return Math.atan2(state.velocity.y, state.velocity.x);
}

/** A heading difference, wrapped into (-pi, pi], so a turn across north is continuous. */
export function wrapAngle(radians: number): number {
  const twoPi = 2 * Math.PI;
  const wrapped = ((radians + Math.PI) % twoPi + twoPi) % twoPi - Math.PI;
  return wrapped;
}

/**
 * Bank angle in radians, positive with the right wing down.
 *
 * `atan2(right_z, down_z)` of the body axes rotated into the world: for a pure
 * roll it is exactly the roll angle, and with a little pitch or yaw it stays the
 * angle between the wings and the horizon, which is the angle a pilot reads off
 * the wingtip. Extracted from the attitude the integrator returns, not from any
 * internal state of the scenario.
 */
export function bankAngleOf(state: FlightState): number {
  const right = rotateBodyToWorld(state.attitude, vec3(0, 1, 0));
  const down = rotateBodyToWorld(state.attitude, vec3(0, 0, 1));
  return Math.atan2(right.z, down.z);
}

/** Mean of a list; a helper so the scenarios read as arithmetic on samples. */
export function mean(values: readonly number[]): number {
  if (values.length === 0) {
    return Number.NaN;
  }
  let total = 0;
  for (const value of values) {
    total += value;
  }
  return total / values.length;
}

/**
 * The wing's angle of attack at which the lift curve reaches `CL_max`, derived
 * from the airframe's own lift curve rather than stored. Past it the wing is
 * stalled: this is the threshold a stall scenario watches for.
 */
export function ceilingAlpha(aircraft: Aircraft): number {
  return (aircraft.lift.clMax - aircraft.lift.cl0) / aircraft.lift.clAlphaPerRad;
}

/**
 * The 1 g stall speed in m/s, straight from the lift equation:
 * `V = sqrt(2 W / (rho S CL_max))`. Derived here so a scenario can say whether
 * the speed it measured is above or below the speed at which the wing can carry
 * the aircraft's weight.
 */
export function derivedStallSpeedMs(aircraft: Aircraft): number {
  const weight = aircraft.mass.allUpMass * G;
  return Math.sqrt(
    (2 * weight) / (SEA_LEVEL_DENSITY * aircraft.geometry.wingArea * aircraft.lift.clMax),
  );
}

/**
 * The radius in metres a level turn must have at a given bank and speed:
 * `V^2 / (g tan phi)`. The geometry of a coordinated turn; a scenario compares
 * the radius its flight path actually swept against it.
 */
export function coordinatedRadiusM(bankRad: number, speedMs: number): number {
  return (speedMs * speedMs) / (G * Math.tan(bankRad));
}
