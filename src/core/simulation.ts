/**
 * The fixed-step 6DOF integrator.
 *
 * One step is exactly `FIXED_STEP_SECONDS`: the trajectory is a pure function of
 * the state, the stick and the air, so the same inputs always produce the same
 * flight. Nothing in this file reads a clock, and `advance` exists only so a
 * caller can repeat the same step without writing its own loop — never to skip a
 * variable amount of simulated time.
 *
 * State and equations, in the body frame X forward, Y right, Z down (see
 * `units.ts` and `frames.ts`):
 *
 * - Position and velocity are kept in the world (NED) frame, attitude is the
 *   body-to-world quaternion, and the angular rates are the body rates p, q, r.
 *   Velocity in world sidesteps the `-omega x V` term a body-frame velocity
 *   would drag in, and the aerodynamic side needs the body frame anyway, so the
 *   airspeed is rotated into it once per step.
 * - Translation: `m dV/dt = R(q)(F_aero + T) + W`, with the aerodynamic force
 *   taken at the *airspeed* — velocity relative to the air mass, not to the
 *   ground, so wind already matters here.
 * - Rotation: `I dOmega/dt = M - Omega x (I Omega)` (`rigid-body.ts`), with the
 *   moment from `forces.ts` plus the thrust line's own `r x F` from `aircraft.ts`:
 *   the powerplant sits above the CG, so pulling also pitches the nose down.
 * - Attitude: `dq/dt = 0.5 * q (x) Omega`, normalised after every step so a long
 *   flight cannot drift off the unit sphere.
 * - Ground: `ground.ts` resolves the three wheels against the plane `z = 0` at
 *   the velocity level, between the rate integration and the step that carries
 *   the velocity into a position. That ordering is what makes a wheel rigid
 *   rather than springy: the contact stops the approach, so there is no
 *   penetration to repair afterwards. It is inert while the wheels are clear of
 *   the plane — the motion comes back untouched — which is why nothing that
 *   flies is affected by it.
 *
 * Integration is semi-implicit Euler, as `docs/plan.md` §2 asks: forces and
 * moments are evaluated once at the current state, then the *new* velocity moves
 * the position and the *new* rates turn the attitude. It is first order, it is
 * stable at 250 Hz for this airframe, and it costs one force evaluation per step.
 * RK4 stays behind the door: it needs four evaluations and it is not needed until
 * a trajectory comparison says it is.
 */

import { STILL_AIR, type Atmosphere } from './atmosphere';
import { inertiaTensor, thrustMoment, type Aircraft } from './aircraft';
import {
  aerodynamicForce,
  aerodynamicMoment,
  thrustForce,
  thrustResponseRate,
  type ControlInputs,
} from './forces';
import {
  add,
  magnitude,
  quatMultiply,
  quatNormalize,
  rotateBodyToWorld,
  rotateWorldToBody,
  scale,
  sub,
  vec3,
  type Quat,
  type Vec3,
} from './frames';
import { resolveGround } from './ground';
import { angularAcceleration } from './rigid-body';
import { G } from './units';

/** The one physics timestep: 1/250 s, four milliseconds. */
export const FIXED_STEP_SECONDS = 1 / 250;

/** A complete flight state. */
export interface FlightState {
  /**
   * Simulated seconds since this state was created. The air is a function of it,
   * so the clock travels with the state and a replay lands on the same gusts.
   */
  readonly time: number;
  /** Position in the world frame (NED), metres. */
  readonly position: Vec3;
  /** Velocity in the world frame (NED), m/s. */
  readonly velocity: Vec3;
  /** Body-to-world rotation. */
  readonly attitude: Quat;
  /** Body angular rates p, q, r in rad/s. */
  readonly rates: Vec3;
  /** The motor thrust actually being produced right now, newtons. */
  readonly thrust: number;
}

/** Initial conditions; every field defaults to "at rest, level, at the origin". */
export interface InitialConditions {
  readonly time?: number;
  readonly position?: Vec3;
  readonly velocity?: Vec3;
  readonly attitude?: Quat;
  readonly rates?: Vec3;
  readonly thrust?: number;
}

/** Build a state, filling in the level-and-still defaults. */
export function initialState(conditions: InitialConditions = {}): FlightState {
  return {
    time: conditions.time ?? 0,
    position: conditions.position ?? vec3(0, 0, 0),
    velocity: conditions.velocity ?? vec3(0, 0, 0),
    attitude: conditions.attitude ?? { w: 1, x: 0, y: 0, z: 0 },
    rates: conditions.rates ?? vec3(0, 0, 0),
    thrust: conditions.thrust ?? 0,
  };
}

/**
 * Advance the state by one physics step. Pure: the input state is never mutated,
 * and the same arguments always return the same state.
 *
 * `brakes` is the wheel brake, 0 = rolling free and 1 = full pedal. It is not on
 * the pilot's stick — an RC transmitter has no brake channel — so it stays off
 * unless a caller asks for it, which is exactly what a rollout, a landing and a
 * test of the ground model need. The wheel the gear's layout steers — the nose
 * wheel on a tricycle, the tail wheel on a taildragger — steers with
 * `controls.rudder`, because that is the same pedal a pilot uses on the strip.
 *
 * `controls.flap` is the flap lever, 0 = clean. It reaches both the force (the
 * lift and drag increments of a deflected panel) and the moment (the flap's own
 * nose-down increment), and an airframe that declares no flaps refuses anything
 * but 0 instead of ignoring it.
 */
export function step(
  aircraft: Aircraft,
  state: FlightState,
  controls: ControlInputs,
  atmosphere: Atmosphere = STILL_AIR,
  brakes = 0,
): FlightState {
  const dt = FIXED_STEP_SECONDS;
  const mass = aircraft.mass.allUpMass;
  const { attitude } = state;

  // Airspeed, not ground speed: everything aerodynamic sees the air mass, and
  // that air carries gusts that are a function of the instant only.
  const airspeedBody = rotateWorldToBody(
    attitude,
    sub(state.velocity, atmosphere.windAt(state.time)),
  );
  const speed = magnitude(airspeedBody);

  // Motor: the throttle commands a thrust, the motor reaches it with a lag.
  const commandedThrust = thrustForce(aircraft, controls.throttle, speed);
  const thrust = Math.max(
    0,
    state.thrust + thrustResponseRate(aircraft, state.thrust, commandedThrust) * dt,
  );

  // Forces: aerodynamics plus thrust, all in the body frame, then gravity in world.
  const forceBody = add(
    aerodynamicForce(aircraft, airspeedBody, atmosphere.density, controls.flap ?? 0),
    vec3(thrust, 0, 0),
  );
  const forceWorld = add(
    rotateBodyToWorld(attitude, forceBody),
    vec3(0, 0, mass * G),
  );
  const accelerationWorld = scale(forceWorld, 1 / mass);

  // Moments, in the body frame, through the full tensor. Aerodynamics carries
  // the slipstream over the tail (it needs the thrust the motor is making) and
  // the thrust line adds its own `r x F`: the motor sits above the CG, so pull
  // also pitches the nose down.
  const moment = add(
    aerodynamicMoment(
      aircraft,
      airspeedBody,
      state.rates,
      controls,
      atmosphere.density,
      thrust,
    ),
    thrustMoment(aircraft, thrust),
  );
  const angularAccelerationBody = angularAcceleration(
    inertiaTensor(aircraft),
    moment,
    state.rates,
  );

  // Semi-implicit: update the rates and the velocity first, then carry them.
  const movedVelocity = add(state.velocity, scale(accelerationWorld, dt));
  const movedRates = add(state.rates, scale(angularAccelerationBody, dt));

  // Ground contact, at the velocity level and before the step carries it into a
  // position. Airborne it returns exactly what it was handed; on the wheels it
  // returns the velocities and rates the contacts leave behind.
  const contact = resolveGround(
    aircraft,
    { position: state.position, velocity: movedVelocity, attitude, rates: movedRates },
    { rudder: controls.rudder, brakes },
    dt,
  );
  const velocity = contact.velocity;
  const rates = contact.rates;
  const position = add(state.position, scale(velocity, dt));

  const spin = quatMultiply(attitude, { w: 0, x: rates.x, y: rates.y, z: rates.z });
  const halfStep = 0.5 * dt;
  const advanced = quatNormalize({
    w: attitude.w + halfStep * spin.w,
    x: attitude.x + halfStep * spin.x,
    y: attitude.y + halfStep * spin.y,
    z: attitude.z + halfStep * spin.z,
  });

  return {
    time: state.time + dt,
    position,
    velocity,
    attitude: advanced,
    rates,
    thrust,
  };
}

/**
 * Run `steps` physics steps at the same stick and air. Equal to calling `step`
 * that many times, and it takes exactly the same simulated time every run.
 */
export function advance(
  aircraft: Aircraft,
  state: FlightState,
  controls: ControlInputs,
  steps: number,
  atmosphere: Atmosphere = STILL_AIR,
  brakes = 0,
): FlightState {
  let current = state;
  for (let index = 0; index < steps; index += 1) {
    current = step(aircraft, current, controls, atmosphere, brakes);
  }
  return current;
}
