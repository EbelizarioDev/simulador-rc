/**
 * The demo's one link to the core: the airframe, the strip and the readings the
 * HUD shows.
 *
 * This file holds **no physics of its own**. Every motion a pilot sees comes
 * from `step()` at the core's fixed 1/250 s step, and every number the HUD shows
 * is read back out of the state the core returned, through the core's own public
 * functions (`clearances`, `angleOfAttack`, `stallSpeed`, the frame helpers).
 * The demo is a pair of eyes, not a second integration path: if the model feels
 * wrong, the honest answer is to report it, not to lean on the stick here.
 *
 * The strip, concretely: the world frame is NED, so the ground is the plane
 * `z = 0` and the airframe starts at the origin, at rest, nose along +X — which
 * is north, heading 360/000. `stripState` places the CG at the gear's own rest
 * height so all three wheels are on the plane at step zero, exactly the state
 * `tests/scenario/harness.ts` calls `groundedState` and the takeoff scenario
 * flies from.
 *
 * **The airframe is a value, not a constant.** The demo opens on the registry's
 * own choice and the owner can switch with `M`, which calls `selectAircraft`: the
 * new model's data, gear and physics, back on the strip at rest. Nothing here
 * reads a second airframe behind the caller's back.
 */

import { STILL_AIR, gustyAir, type Atmosphere } from '../../src/core/atmosphere';
import { stallSpeed, wheelIds, type Aircraft } from '../../src/core/aircraft';
import { NEUTRAL_CONTROLS, type ControlInputs } from '../../src/core/forces';
import {
  DOWN,
  FORWARD,
  RIGHT,
  angleOfAttack,
  magnitude,
  quatFromAxisAngle,
  rotateBodyToWorld,
  rotateWorldToBody,
  sub,
  vec3,
  type Vec3,
} from '../../src/core/frames';
import {
  clearances,
  restHeight,
  restingPitchRad,
  type WheelId,
} from '../../src/core/ground';
import { initialState, step, type FlightState } from '../../src/core/simulation';
import { defaultAircraft } from '../../src/data/aircraft/registry';

/**
 * The airframe the demo opens with, loaded and frozen by the registry.
 *
 * The outermost edge's default and nothing more: `DemoFlight` takes the airframe
 * it is given, and `M` swaps it.
 */
export const AIRCRAFT: Aircraft = defaultAircraft().aircraft;

/** The strip runs north: +X of the world frame, so the heading is 360/000. */
export const STRIP_HEADING_DEGREES = 0;

/**
 * The wind the demo offers: a steady 2.5 m/s from the west (toward east, world
 * +Y) with seeded gusts of 1.5 m/s RMS per axis. Same seed every run, because
 * `gustyAir` is a function of simulated time, not of a hidden generator.
 */
export const WIND_SEED = 7;
export const WIND_MEAN: Vec3 = vec3(0, 2.5, 0);
export const WIND_TURBULENCE = 1.5;

/** The air when wind is on. */
export function windyAir(): Atmosphere {
  return gustyAir({ seed: WIND_SEED, mean: WIND_MEAN, turbulence: WIND_TURBULENCE });
}

/**
 * How far a wheel has to be off the plane to call the airframe flying: a
 * millimetre, the same threshold the takeoff scenario calls lift-off with.
 */
export const LIFTOFF_CLEARANCE_M = 0.001;

/**
 * At rest on its wheels, at the origin, nose down the strip.
 *
 * The attitude is the gear's own rest pose rather than level: a tricycle rests
 * level, so this is the identity rotation on the Ranger, while a taildragger rests
 * nose-up on its tail wheel — placed level, that wheel starts below the strip, the
 * ground solver has a penetration to resolve, and the airframe is kicked off it.
 * Derived from the stations, so the pose and the height cannot disagree.
 */
export function stripState(aircraft: Aircraft): FlightState {
  return initialState({
    position: vec3(0, 0, -restHeight(aircraft)),
    attitude: quatFromAxisAngle(RIGHT, restingPitchRad(aircraft)),
  });
}

/** Everything the HUD reads, all of it derived from the state the core returned. */
export interface Readings {
  /** Simulated seconds since the last reset. */
  readonly time: number;
  /** Speed through the air mass, m/s. Never the ground speed. */
  readonly airspeed: number;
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
  /** 1 g stall speed of this airframe, m/s — the reference for `airspeed`. */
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

/**
 * One demo flight: the core's state, the stick it is handed, and the air it flies
 * through. `stepOnce` is the only place that advances the clock.
 */
export class DemoFlight {
  /** The airframe being flown. Swapped by `selectAircraft`, never edited in place. */
  aircraft: Aircraft;

  state: FlightState;

  controls: ControlInputs = NEUTRAL_CONTROLS;

  brakes = 0;

  private air: Atmosphere = STILL_AIR;

  private windy: boolean;

  /**
   * The airframe is handed in and defaults to the demo's own, which is the
   * outermost edge's choice. It is a value for the same reason the flap lever takes
   * it: a flaps-down run needs an airframe that declares flaps, and `AIRCRAFT`
   * above is the Ranger, which has none.
   */
  constructor(windOn = false, aircraft: Aircraft = AIRCRAFT) {
    this.aircraft = aircraft;
    this.windy = windOn;
    this.air = windOn ? windyAir() : STILL_AIR;
    this.state = stripState(this.aircraft);
  }

  get windOn(): boolean {
    return this.windy;
  }

  /** The air the airframe is flying through right now. */
  get atmosphere(): Atmosphere {
    return this.air;
  }

  setWind(on: boolean): void {
    this.windy = on;
    this.air = on ? windyAir() : STILL_AIR;
  }

  /** Back to the strip, at rest, sticks centred: the state a ramp leaves it in. */
  reset(): void {
    this.state = stripState(this.aircraft);
    this.controls = NEUTRAL_CONTROLS;
    this.brakes = 0;
  }

  /**
   * Fly another airframe, and put it back on the strip at rest to start: what `M`
   * does.
   *
   * None of the previous aircraft's state is carried across — not its attitude, not
   * its speed, not its stick positions — and the reset runs after the swap, so the
   * new airframe lands on **its own** gear at its own rest attitude (a taildragger
   * rests nose-up where the Ranger rests level), clean.
   */
  selectAircraft(aircraft: Aircraft): void {
    this.aircraft = aircraft;
    this.reset();
  }

  /** One core step, at the core's own fixed step. The demo's whole physics path. */
  stepOnce(): void {
    this.state = step(this.aircraft, this.state, this.controls, this.air, this.brakes);
  }

  readings(): Readings {
    const { state, aircraft } = this;
    const nose = rotateBodyToWorld(state.attitude, FORWARD);
    const right = rotateBodyToWorld(state.attitude, RIGHT);
    const down = rotateBodyToWorld(state.attitude, DOWN);
    const airRelative = sub(state.velocity, this.air.windAt(state.time));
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
    const wind = this.air.windAt(state.time);
    const twoPi = 2 * Math.PI;
    const heading = Math.atan2(nose.y, nose.x);

    return {
      time: state.time,
      airspeed: magnitude(airRelative),
      groundSpeed: Math.hypot(state.velocity.x, state.velocity.y),
      altitude: lowest,
      verticalSpeed: -state.velocity.z,
      pitch: Math.asin(Math.min(1, Math.max(-1, -nose.z))),
      bank: Math.atan2(right.z, down.z),
      heading: ((heading % twoPi) + twoPi) % twoPi,
      angleOfAttack: alpha,
      stalled: alpha >= ceilingAlpha(aircraft),
      wheels,
      airborne: ids.every((id) => (wheels[id] ? true : false)),
      stallSpeedMs: stallSpeed(aircraft),
      controls: this.controls,
      brakes: this.brakes,
      thrust: state.thrust,
      wind,
      windSpeed: magnitude(wind),
    };
  }
}
