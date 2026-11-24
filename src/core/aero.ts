/**
 * Longitudinal aerodynamic curves: CL(alpha), CD(CL), and the forces they imply.
 *
 * Shape follows `docs/plan.md` §3: coefficients come from the airframe's own
 * parameters, never from a lookup table or a black-box engine (ADR-0003). The
 * point of writing the curves here is that a stall can be *explained* — the
 * model can say alpha, speed and margin over CL_max at the moment something
 * went wrong.
 *
 * Conventions (see `src/core/units.ts`, pinned by `tests/unit/frames.test.ts`):
 *
 * - alpha = atan2(w, u) over the body velocity, positive nose-up.
 * - Lift acts along body -Z when the aircraft is upright with alpha > 0, and
 *   always perpendicular to the flight path; drag always opposes the path.
 *
 * Nothing here touches the DOM, a renderer or the clock.
 */

import { inducedDragFactor, type Aircraft } from './aircraft';
import { SEA_LEVEL_DENSITY } from './units';
import type { Vec3 } from './frames';

/**
 * Dynamic pressure q = 0.5 rho V^2, in pascals.
 * A non-positive speed gives zero, which is the physical answer and keeps
 * force free of NaN.
 */
export function dynamicPressure(density: number, speedMs: number): number {
  return 0.5 * density * speedMs * speedMs;
}

/**
 * The angle at which the linear lift law first reaches CL_max:
 * `(CL_max - CL0) / CL_alpha`. Below the declared stall angle for this
 * airframe, so CL sits on its ceiling for the last fraction of a degree.
 */
export function liftCeilingAlpha(aircraft: Aircraft): number {
  const { clMax, cl0, clAlphaPerRad } = aircraft.lift;
  return (clMax - cl0) / clAlphaPerRad;
}

/** The linear law, held inside the CL envelope. */
function attachedLift(aircraft: Aircraft, alphaRad: number): number {
  const { cl0, clAlphaPerRad, clMax } = aircraft.lift;
  const linear = cl0 + clAlphaPerRad * alphaRad;
  return Math.min(clMax, Math.max(-clMax, linear));
}

/**
 * Lift coefficient at an angle of attack, in radians.
 *
 * - Attached flow: CL = CL0 + CL_alpha * alpha, capped at +-CL_max. A cambered
 *   section therefore still lifts at a small negative alpha.
 * - Past the declared stall angle the wing decays progressively. The decay is
 *   applied to the *magnitude* of CL, so a stalled wing loses lift in either
 *   direction, and it stops at zero: a fully stalled wing does not push down
 *   harder than a flat plate, and negative CL there would be nonsense.
 *
 * The curve is continuous at alpha_stall, and |CL| never exceeds CL_max.
 */
export function liftCoefficient(aircraft: Aircraft, alphaRad: number): number {
  const { alphaStall, postStallSlopePerRad } = aircraft.lift;
  if (Math.abs(alphaRad) <= alphaStall) {
    return attachedLift(aircraft, alphaRad);
  }
  const sign = alphaRad < 0 ? -1 : 1;
  const magnitudeAtStall = Math.abs(attachedLift(aircraft, sign * alphaStall));
  const decayed =
    magnitudeAtStall + postStallSlopePerRad * (Math.abs(alphaRad) - alphaStall);
  const magnitude = Math.max(0, decayed);
  // Guard the sign multiplication: -1 * 0 is -0, which would leak a negative
  // zero into moments and telemetry instead of a plain zero.
  return magnitude === 0 ? 0 : sign * magnitude;
}

/**
 * Drag coefficient from a lift coefficient: CD = CD0 + k CL^2, with
 * k = 1 / (pi AR e) taken from the airframe's own geometry.
 * Symmetric in CL, because induced drag does not care which way the wing lifts.
 */
export function dragCoefficient(aircraft: Aircraft, liftCoef: number): number {
  return aircraft.drag.cd0 + inducedDragFactor(aircraft) * liftCoef * liftCoef;
}

/** Drag coefficient as a function of alpha, through the lift curve. */
export function dragCoefficientAtAlpha(aircraft: Aircraft, alphaRad: number): number {
  return dragCoefficient(aircraft, liftCoefficient(aircraft, alphaRad));
}

/**
 * Best lift-to-drag ratio of the parabolic polar, 1 / (2 sqrt(CD0 k)).
 * For the Ranger this lands near the documented ~9:1 glide ratio, which is the
 * check that CD0 and Oswald efficiency were not invented independently.
 */
export function bestGlideRatio(aircraft: Aircraft): number {
  const k = inducedDragFactor(aircraft);
  return 1 / (2 * Math.sqrt(aircraft.drag.cd0 * k));
}

/** Lift force in newtons; a non-positive speed gives zero. */
export function liftForce(
  aircraft: Aircraft,
  alphaRad: number,
  speedMs: number,
  density: number = SEA_LEVEL_DENSITY,
): number {
  if (!(speedMs > 0)) {
    return 0;
  }
  return (
    dynamicPressure(density, speedMs) *
    aircraft.geometry.wingArea *
    liftCoefficient(aircraft, alphaRad)
  );
}

/** Drag force in newtons; a non-positive speed gives zero. */
export function dragForce(
  aircraft: Aircraft,
  alphaRad: number,
  speedMs: number,
  density: number = SEA_LEVEL_DENSITY,
): number {
  if (!(speedMs > 0)) {
    return 0;
  }
  return (
    dynamicPressure(density, speedMs) *
    aircraft.geometry.wingArea *
    dragCoefficientAtAlpha(aircraft, alphaRad)
  );
}

/**
 * Aerodynamic force in the body frame for the longitudinal problem.
 *
 * Lift is perpendicular to the flight path and towards body -Z, drag is along
 * -V; with alpha = atan2(w, u) the velocity direction is (cos alpha, 0, sin alpha),
 * so the lift direction is (sin alpha, 0, -cos alpha). Lift therefore tilts
 * *forward* of the body axis as alpha grows, which is why a descending glide
 * trades some of it against drag.
 * The lateral component (sideslip, roll and yaw moments) is not part of this
 * function: it comes from the airframe's lateral coefficients in the integrator.
 */
export function longitudinalForce(
  aircraft: Aircraft,
  alphaRad: number,
  speedMs: number,
  density: number = SEA_LEVEL_DENSITY,
): Vec3 {
  const lift = liftForce(aircraft, alphaRad, speedMs, density);
  const drag = dragForce(aircraft, alphaRad, speedMs, density);
  const sinAlpha = Math.sin(alphaRad);
  const cosAlpha = Math.cos(alphaRad);
  return {
    x: lift * sinAlpha - drag * cosAlpha,
    y: 0,
    z: -lift * cosAlpha - drag * sinAlpha,
  };
}
