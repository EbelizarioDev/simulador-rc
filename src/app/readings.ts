/**
 * Everything the HUD shows, derived from the state the core returned.
 *
 * This is a **second copy** of `tools/demo/flight.ts`'s `readings()`, and the copy
 * is kept rather than merged: the two are separate entry points, and
 * `tests/render/readings.test.ts` flies the same states through both — parked,
 * climbing out banked, and slow with the nose up, in still air and in the model's
 * own wind — and demands the numbers agree to twelve decimal places. If one of them
 * is ever "fixed" alone, that test fails.
 *
 * **The wheels come from the aircraft, never from a trio of names.** `readingsFrom`
 * asks `wheelIds(aircraft)` which wheels this airframe has, because the gear has two
 * layouts (L3): a taildragger's third wheel is `tail`, and walking the tricycle's
 * `mainLeft`/`mainRight`/`nose` left its own wheel unread and its height above the
 * strip `NaN`. Asking the airframe is the only version that is true for both.
 *
 * No physics lives here either: every number is read out of the state through the
 * core's own public functions, exactly as the demo does it.
 */

import type { Atmosphere } from '../core/atmosphere';
import { stallSpeed, wheelIds, type Aircraft } from '../core/aircraft';
import type { ControlInputs } from '../core/forces';
import {
  DOWN,
  FORWARD,
  RIGHT,
  angleOfAttack,
  magnitude,
  rotateBodyToWorld,
  rotateWorldToBody,
  sub,
  type Vec3,
} from '../core/frames';
import { clearances, type WheelId } from '../core/ground';
import type { FlightState } from '../core/simulation';

/**
 * How far a wheel has to be off the plane to call the airframe flying: a
 * millimetre, the same threshold the terminal demo and the takeoff scenario use.
 */
export const LIFTOFF_CLEARANCE_M = 0.001;

/** Everything the HUD reads, all of it derived from the state the core returned. */
export interface Readings {
  /** Simulated seconds since the last reset. */
  readonly time: number;
  /** Speed through the air mass, m/s. Never the ground speed. */
  readonly airspeed: number;
  /** Airspeed as a multiple of the derived 1 g stall speed. */
  readonly airspeedVs: number;
  /** Speed over the strip, m/s. */
  readonly groundSpeed: number;
  /** Height of the lowest wheel above the strip, metres; 0 on the wheels. */
  readonly altitude: number;
  /** Vertical speed, m/s, positive up. */
  readonly verticalSpeed: number;
  /** Pitch attitude in radians, nose up positive. */
  readonly pitch: number;
  /** Bank angle in radians, positive with the right wing down. */
  readonly bank: number;
  /** Nose heading in radians, 0 = north (+X), positive toward the east (+Y). */
  readonly heading: number;
  /** Angle of attack in radians. */
  readonly angleOfAttack: number;
  /** True when the wing is past its own `CL_max` angle: the lift curve's break. */
  readonly stalled: boolean;
  /** Per wheel: true when that wheel is off the plane. */
  readonly wheels: Readonly<Record<WheelId, boolean>>;
  /** True when no wheel touches: the whole airframe is flying. */
  readonly airborne: boolean;
  /** 1 g stall speed of this airframe, m/s — the reference for `airspeedVs`. */
  readonly stallSpeedMs: number;
  /** The stick and lever positions the core is being handed. */
  readonly controls: ControlInputs;
  /** Wheel brake, 0 = rolling free, 1 = full pedal. */
  readonly brakes: number;
  /** Motor thrust actually produced, newtons. */
  readonly thrust: number;
  /** Air-mass velocity in the world frame at this instant, m/s. */
  readonly wind: Vec3;
  /** Speed of that wind, m/s. */
  readonly windSpeed: number;
}

/** The angle of attack at which the lift curve reaches `CL_max`, radians. */
export function ceilingAlpha(aircraft: Aircraft): number {
  return (aircraft.lift.clMax - aircraft.lift.cl0) / aircraft.lift.clAlphaPerRad;
}

/** Read the instruments off one state. Pure: no clock, no DOM, no mutation. */
export function readingsFrom(
  aircraft: Aircraft,
  state: FlightState,
  controls: ControlInputs,
  brakes: number,
  air: Atmosphere,
): Readings {
  const nose = rotateBodyToWorld(state.attitude, FORWARD);
  const right = rotateBodyToWorld(state.attitude, RIGHT);
  const down = rotateBodyToWorld(state.attitude, DOWN);
  const wind = air.windAt(state.time);
  const airRelative = sub(state.velocity, wind);
  const alpha = angleOfAttack(rotateWorldToBody(state.attitude, airRelative));
  const heights = clearances(aircraft, state);
  const wheels = {} as Record<WheelId, boolean>;
  const ids = wheelIds(aircraft);
  let lowest = Number.POSITIVE_INFINITY;
  for (const id of ids) {
    const height = heights[id];
    wheels[id] = height > LIFTOFF_CLEARANCE_M;
    lowest = Math.min(lowest, height);
  }

  const twoPi = 2 * Math.PI;
  const heading = Math.atan2(nose.y, nose.x);
  const speed = magnitude(airRelative);
  const stallSpeedMs = stallSpeed(aircraft);

  return {
    time: state.time,
    airspeed: speed,
    airspeedVs: speed / stallSpeedMs,
    groundSpeed: Math.hypot(state.velocity.x, state.velocity.y),
    altitude: lowest,
    verticalSpeed: -state.velocity.z,
    pitch: Math.asin(Math.min(1, Math.max(-1, -nose.z))),
    bank: Math.atan2(right.z, down.z),
    heading: ((heading % twoPi) + twoPi) % twoPi,
    angleOfAttack: alpha,
    stalled: alpha >= ceilingAlpha(aircraft),
    wheels,
    airborne: ids.every((id) => wheels[id]),
    stallSpeedMs,
    controls,
    brakes,
    thrust: state.thrust,
    wind,
    windSpeed: magnitude(wind),
  };
}
