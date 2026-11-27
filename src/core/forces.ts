/**
 * Force and moment assembly in the body frame.
 *
 * `aero.ts` gives the longitudinal force of the wing; this module adds the three
 * things a 6DOF integrator cannot do without:
 *
 * - the **side force** of a slipping airframe (vertical tail, fuselage),
 * - the **moments** — pitch stiffness, the three control powers and the rate
 *   damping of each axis,
 * - the **thrust** of the powerplant, with its spool-up lag.
 *
 * Sign conventions (pinned by `tests/unit/forces.test.ts`), body frame
 * X forward, Y right, Z down:
 *
 * - Sideslip beta > 0 means the velocity has a component toward the right wing,
 *   so the relative wind comes from the right. `CY_beta` is negative in the data
 *   file: the tail is pushed to the left.
 * - Roll about +X positive is right-wing-down, yaw about +Z positive is
 *   nose-right, pitch about +Y positive is nose-up.
 * - Pitch is `Cm0 + Cm_alpha_wing * alpha + slipstream * (Cm_alpha_tail * alpha
 *   + Cm_de * elevator)`, scaled by `q S c`. `Cm0` is the zero-lift moment
 *   derived from the trim requirement (see `trim.ts`): without it the airframe
 *   would trim at alpha = 0 and could not fly level hands-off at all. Its sign is
 *   nose-up, so a positive alpha still pitches the nose down on balance. The
 *   tail's share is scaled by the propeller slipstream (`tailSlipstreamFactor`),
 *   which is 1 with the motor stopped.
 * - Controls are the pilot's own signs: +aileron = stick right, +elevator =
 *   pull, +rudder = right pedal. Full stick is the deflection the owner flies
 *   the surface at, taken from the airframe's published throws.
 *
 * Nothing here touches the DOM, a renderer or the clock: every function is a
 * pure function of the airframe, the state and the stick.
 */

import {
  dynamicPressure,
  flapPitchMomentIncrement,
  longitudinalForce,
} from './aero';
import {
  flapPosition,
  flownDeflectionRad,
  meanChord,
  tailSlipstreamFactor,
  thrustAvailableNewtons,
  type Aircraft,
} from './aircraft';
import {
  stabilityDerivatives,
  tailPitchStiffnessPerRad,
  wingPitchStiffnessPerRad,
} from './derivatives';
import { angleOfAttack, magnitude, sideslipAngle, vec3, type Vec3 } from './frames';
import { zeroLiftPitchMoment } from './trim';
import { SEA_LEVEL_DENSITY } from './units';

/**
 * Stick and throttle, normalised. Axes run -1..+1, throttle runs 0..1, and the
 * flap lever runs 0..1 from clean to the airframe's own longest setting.
 * Values beyond the range are clamped at use, so a caller cannot get more
 * authority than the airframe's own throws allow.
 *
 * The flap lever is **optional on the type** because it is optional on the
 * airframe: an aircraft that declares no flaps flies clean, and only clean. It is
 * also optional so a caller written before flaps existed keeps meaning what it
 * meant — no lever at all is a closed lever.
 */
export interface ControlInputs {
  readonly aileron: number;
  readonly elevator: number;
  readonly rudder: number;
  readonly throttle: number;
  /** Flap lever, 0 = clean and 1 = the group's longest declared setting. */
  readonly flap?: number;
}

/** Sticks centred, throttle closed, flaps up. */
export const NEUTRAL_CONTROLS: ControlInputs = {
  aileron: 0,
  elevator: 0,
  rudder: 0,
  throttle: 0,
  flap: 0,
};

/** A stick axis, held inside +-1. A NaN from a broken input becomes centred. */
function stick(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(-1, value));
}

/** The throttle, held inside 0..1. A NaN becomes closed. */
function lever(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

/**
 * Side force in newtons: `q S CY_beta beta`.
 * Positive beta produces a negative body Y force, because the airframe is
 * pushed away from the slip.
 */
export function sideForce(
  aircraft: Aircraft,
  velocityBody: Vec3,
  density: number = SEA_LEVEL_DENSITY,
): number {
  const speed = magnitude(velocityBody);
  if (!(speed > 0)) {
    return 0;
  }
  return (
    dynamicPressure(density, speed) *
    aircraft.geometry.wingArea *
    aircraft.derivatives.sideForcePerRad *
    sideslipAngle(velocityBody)
  );
}

/**
 * Total aerodynamic force in the body frame: the wing's longitudinal force — with
 * the flap's own lift and drag increments when the lever is open — plus the side
 * force of the slip. A dead-stick aircraft at zero airspeed has no aerodynamic
 * force at all, which is the answer that keeps gravity honest.
 *
 * The lever is resolved before the airspeed is looked at, so an airframe that
 * declares no flaps refuses a non-zero position even while it is standing still:
 * a flap position nobody can fly is an error to report, not a force of zero.
 */
export function aerodynamicForce(
  aircraft: Aircraft,
  velocityBody: Vec3,
  density: number = SEA_LEVEL_DENSITY,
  requestedFlap = 0,
): Vec3 {
  const flap = flapPosition(aircraft, requestedFlap);
  const speed = magnitude(velocityBody);
  if (!(speed > 0)) {
    return vec3(0, 0, 0);
  }
  const longitudinal = longitudinalForce(
    aircraft,
    angleOfAttack(velocityBody),
    speed,
    density,
    flap,
  );
  return vec3(
    longitudinal.x,
    sideForce(aircraft, velocityBody, density),
    longitudinal.z,
  );
}

/**
 * A rate-damping moment about one axis.
 *
 * The textbook form is `q S L C_rate * (rate L / 2V)`. Written that way it
 * divides by the airspeed and blows up as the aircraft slows to a stop, so the
 * algebra is cancelled first: `q / V` is `0.5 rho V`, and what is left,
 * `0.25 rho V S L^2 C_rate rate`, vanishes with the airspeed the way a real
 * damper does. At zero airspeed the surface is not moving through air, so it
 * cannot damp.
 */
function dampingMoment(
  density: number,
  speed: number,
  area: number,
  length: number,
  coefficient: number,
  rate: number,
): number {
  return 0.25 * density * speed * area * length * length * coefficient * rate;
}

/**
 * Total aerodynamic moment in the body frame.
 *
 * Forces act at the CG, so the moments come from the coefficients alone:
 * static stability and control power scaled by dynamic pressure, plus the rate
 * damping of each axis. Pitch stiffness uses the mean chord as its reference
 * length, roll and yaw use the span, which is why a metre of span buys much more
 * roll authority than a metre of chord buys pitch authority.
 *
 * **The tail does not always see the freestream.** A tractor propeller throws a
 * tube of accelerated air over the tailplane, so the tail's own share of the
 * pitch moment — its stiffness and the elevator's power — is scaled by
 * `tailSlipstreamFactor`, which is dynamic pressure behind the disc over
 * freestream dynamic pressure. The wing's share is not scaled: it is not in the
 * stream. `thrustNewtons` is the thrust the motor is *actually* making at this
 * instant, after the lag, so the slipstream follows the throttle the way the air
 * does; at zero thrust the factor is exactly 1 and the moment is the airframe's
 * own, down to the last bit.
 *
 * The thrust line's own moment is not here: it is not aerodynamic, so
 * `simulation.ts` adds `thrustMoment` beside this one.
 *
 * **The flaps carry their own moment**, and it is the wing's, not the tail's: it
 * acts at mid-chord of the flapped panel, well behind the aerodynamic centre, so
 * it is added to the bracket unscaled by the slipstream. It is derived from the
 * flap's geometry in `aero.ts` and is exactly zero with the lever closed — the
 * lever an airframe without flaps can only ever hold.
 */
export function aerodynamicMoment(
  aircraft: Aircraft,
  velocityBody: Vec3,
  ratesBody: Vec3,
  controls: ControlInputs,
  density: number = SEA_LEVEL_DENSITY,
  thrustNewtons = 0,
): Vec3 {
  const flap = flapPosition(aircraft, controls.flap ?? 0);
  const speed = magnitude(velocityBody);
  if (!(speed > 0)) {
    return vec3(0, 0, 0);
  }

  const q = dynamicPressure(density, speed);
  const { wingArea, wingspan } = aircraft.geometry;
  const chord = meanChord(aircraft);
  const derivatives = stabilityDerivatives(aircraft);
  const { lateral } = aircraft;

  const alpha = angleOfAttack(velocityBody);
  const beta = sideslipAngle(velocityBody);
  const elevator = flownDeflectionRad(aircraft, 'elevator') * stick(controls.elevator);
  const aileron = flownDeflectionRad(aircraft, 'aileron') * stick(controls.aileron);
  const rudder = flownDeflectionRad(aircraft, 'rudder') * stick(controls.rudder);

  // The propeller's axis is body X, so the speed through the disc is the body-X
  // component of the airspeed, not its magnitude: at a large angle of attack the
  // disc is not meeting the air head-on.
  const slipstream = tailSlipstreamFactor(
    aircraft,
    thrustNewtons,
    velocityBody.x,
    density,
  );

  const pitch =
    q * wingArea * chord *
      (zeroLiftPitchMoment(aircraft) +
        wingPitchStiffnessPerRad(aircraft) * alpha +
        slipstream *
          (tailPitchStiffnessPerRad(aircraft) * alpha +
            derivatives.elevatorPitchPerRad * elevator) +
        flapPitchMomentIncrement(aircraft, flap)) +
    dampingMoment(density, speed, wingArea, chord, lateral.pitchDampingPerRad, ratesBody.y);

  const roll =
    q * wingArea * wingspan *
      (lateral.clBetaPerRad * beta + derivatives.aileronRollPerRad * aileron) +
    dampingMoment(density, speed, wingArea, wingspan, lateral.rollDampingPerRad, ratesBody.x);

  const yaw =
    q * wingArea * wingspan *
      (lateral.cnBetaPerRad * beta + derivatives.rudderYawPerRad * rudder) +
    dampingMoment(density, speed, wingArea, wingspan, lateral.yawDampingPerRad, ratesBody.z);

  return vec3(roll, pitch, yaw);
}

/**
 * Thrust in newtons at a throttle setting and airspeed.
 *
 * Static thrust is `T/W * W`, bounded below weight by the owner's own report
 * ("close to 1:1 but it cannot hover"). The unloading curve and its zero at the
 * pitch speed live in `aircraft.ts` (`thrustAvailableNewtons`), shared with the
 * trim solve so the two cannot disagree about what the motor can do; this
 * function adds the control layer's clamp on the throttle.
 */
export function thrustForce(
  aircraft: Aircraft,
  throttle: number,
  speedMs: number,
): number {
  return thrustAvailableNewtons(aircraft, lever(throttle), speedMs);
}

/**
 * Rate of change of thrust, in newtons per second: the first-order lag
 * `(commanded - current) / tau` with the airframe's own motor time constant.
 * A non-positive time constant would be an instantaneous motor, which divides
 * by zero and would make the integrator produce infinities.
 */
export function thrustResponseRate(
  aircraft: Aircraft,
  currentThrust: number,
  commandedThrust: number,
): number {
  const tau = aircraft.thrust.responseTimeConstantSeconds;
  if (!(tau > 0)) {
    return 0;
  }
  return (commandedThrust - currentThrust) / tau;
}
