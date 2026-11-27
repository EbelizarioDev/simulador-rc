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

import {
  flapChordFraction,
  flapDeflectionRad,
  flapEffectiveness,
  flapPosition,
  inducedDragFactor,
  type Aircraft,
} from './aircraft';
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

/**
 * The flap increments: lift, drag and pitching moment, all derived from the
 * flap's own geometry and the deflection it is at.
 *
 * Nothing here is a dial. The inputs are the three things the airframe's data
 * file declares about the flaps — the chord `c'` at the flapped station, the
 * fraction `f` of the semi-span they cover, and the throw of the setting the
 * lever is asking for — plus two relations and one geometric arm:
 *
 * 1. **Lift — plain-flap effectiveness.** The 2-D DATCOM/Roskam relation for a
 *    plain flap turns the chord ratio into an effectiveness `tau` (see
 *    `flapEffectiveness` in `aircraft.ts`). The flapped panel then carries a
 *    normal-force coefficient
 *
 *      `c_n = CL_alpha * tau * delta`
 *
 *    with the wing's own published lift slope, and its area is `f (c'/c)` of the
 *    wing's. The panel's force is normal to the flap surface, which the flap's
 *    deflection `delta` tilts away from the freestream, so its two components
 *    are
 *
 *      `dCL = c_n * f * (c'/c) * cos(delta)`   (lift)
 *      `dCD = c_n * f * (c'/c) * sin(delta)`   (drag)
 *
 *    One force, two projections: the drag penalty is the same deflection's share
 *    of the same normal force, which is why a flapped Cub is draggy and slow
 *    rather than a wing with more camber and the same drag. The increment scales
 *    with the flapped span fraction and, twice, with the chord ratio — through
 *    `tau` and through the panel's own area.
 * 2. **Pitching moment — the flap's own arm about the aerodynamic centre.** The
 *    same force acts at mid-chord of the flap, `1 - c'/(2c)` of the wing chord,
 *    so it sits that far behind the aerodynamic centre `h_ac` and pitches the
 *    nose down:
 *
 *      `dCm = -dCL * (1 - c'/(2c) - h_ac)`
 *
 *    which is the nose-down moment a pilot feels when the flaps come down, and
 *    the reason a flapped approach is held with the stick rather than trimmed by
 *    itself.
 *
 * Every constant in those three expressions is either the airframe's own
 * published coefficient, its flap geometry, or part of the relations above: no
 * flap derivative is written into a data file, and an airframe with no flap group
 * returns exactly 0 from all three at any position, because there is no flapped
 * panel.
 */

/** The fraction of the wing area the flapped panels cover: `f (c'/c)`. */
function flapPanelAreaFraction(aircraft: Aircraft): number {
  const flaps = aircraft.control.flaps;
  if (flaps === undefined) {
    return 0;
  }
  return flapChordFraction(aircraft) * flaps.spanwiseFraction;
}

/** The flapped panel's normal-force coefficient at a deflection: `CL_alpha tau delta`. */
function flapNormalForceCoefficient(
  aircraft: Aircraft,
  deflectionRad: number,
): number {
  return (
    aircraft.lift.clAlphaPerRad * flapEffectiveness(aircraft) * deflectionRad
  );
}

/**
 * The lift increment of the flaps, `dCL`: zero at a closed lever and on an
 * airframe with no flaps, and refused — not ignored — when the airframe declares
 * no flaps and the lever is open.
 */
export function flapLiftIncrement(aircraft: Aircraft, flap = 0): number {
  const position = flapPosition(aircraft, flap);
  if (aircraft.control.flaps === undefined || position === 0) {
    return 0;
  }
  const deflection = flapDeflectionRad(aircraft, position);
  return (
    flapNormalForceCoefficient(aircraft, deflection) *
    flapPanelAreaFraction(aircraft) *
    Math.cos(deflection)
  );
}

/** The drag increment of the flaps, `dCD`: the same normal force's drag share. */
export function flapDragIncrement(aircraft: Aircraft, flap = 0): number {
  const position = flapPosition(aircraft, flap);
  if (aircraft.control.flaps === undefined || position === 0) {
    return 0;
  }
  const deflection = flapDeflectionRad(aircraft, position);
  return (
    flapNormalForceCoefficient(aircraft, deflection) *
    flapPanelAreaFraction(aircraft) *
    Math.sin(deflection)
  );
}

/**
 * The nose-down pitching moment increment of the flaps, `dCm`, taken about the
 * aerodynamic centre: negative, and zero at a closed lever.
 */
export function flapPitchMomentIncrement(aircraft: Aircraft, flap = 0): number {
  const position = flapPosition(aircraft, flap);
  if (aircraft.control.flaps === undefined || position === 0) {
    return 0;
  }
  const arm =
    1 -
    flapChordFraction(aircraft) / 2 -
    aircraft.derivatives.aerodynamicCentreFraction;
  return -flapLiftIncrement(aircraft, position) * arm;
}

/** The linear law, held inside the CL envelope. */
function attachedLift(
  aircraft: Aircraft,
  alphaRad: number,
  flapLift: number,
): number {
  const { cl0, clAlphaPerRad, clMax } = aircraft.lift;
  const linear = cl0 + clAlphaPerRad * alphaRad;
  // A clean aircraft's flap term is exactly zero and is not added at all, so the
  // clean curve stays bit for bit the curve it was before the flaps existed.
  const lifted = flapLift === 0 ? linear : linear + flapLift;
  return Math.min(clMax, Math.max(-clMax, lifted));
}

/**
 * Lift coefficient at an angle of attack, in radians, with the flaps at a lever
 * position (0, the default, is clean).
 *
 * - Attached flow: CL = CL0 + CL_alpha * alpha + the flap's own increment, capped
 *   at +-CL_max. A cambered section therefore still lifts at a small negative
 *   alpha.
 * - Past the declared stall angle the wing decays progressively. The decay is
 *   applied to the *magnitude* of CL, so a stalled wing loses lift in either
 *   direction, and it stops at zero: a fully stalled wing does not push down
 *   harder than a flat plate, and negative CL there would be nonsense.
 *
 * The flap increment is added *inside* the envelope, not on top of it: the
 * declared CL_max is the clean wing's ceiling, this schema carries no flapped
 * one, and a flap that could raise a ceiling nobody measured would be a guess
 * dressed as data. The curve is continuous at alpha_stall, and |CL| never exceeds
 * CL_max.
 */
export function liftCoefficient(
  aircraft: Aircraft,
  alphaRad: number,
  flap = 0,
): number {
  const flapLift = flapLiftIncrement(aircraft, flap);
  const { alphaStall, postStallSlopePerRad } = aircraft.lift;
  if (Math.abs(alphaRad) <= alphaStall) {
    return attachedLift(aircraft, alphaRad, flapLift);
  }
  const sign = alphaRad < 0 ? -1 : 1;
  const magnitudeAtStall = Math.abs(
    attachedLift(aircraft, sign * alphaStall, flapLift),
  );
  const decayed =
    magnitudeAtStall + postStallSlopePerRad * (Math.abs(alphaRad) - alphaStall);
  const magnitude = Math.max(0, decayed);
  // Guard the sign multiplication: -1 * 0 is -0, which would leak a negative
  // zero into moments and telemetry instead of a plain zero.
  return magnitude === 0 ? 0 : sign * magnitude;
}

/**
 * Drag coefficient from a lift coefficient: CD = CD0 + the flap's drag increment
 * + k CL^2, with k = 1 / (pi AR e) taken from the airframe's own geometry.
 * Symmetric in CL, because induced drag does not care which way the wing lifts.
 */
export function dragCoefficient(
  aircraft: Aircraft,
  liftCoef: number,
  flap = 0,
): number {
  return (
    aircraft.drag.cd0 +
    flapDragIncrement(aircraft, flap) +
    inducedDragFactor(aircraft) * liftCoef * liftCoef
  );
}

/** Drag coefficient as a function of alpha, through the lift curve and the flap. */
export function dragCoefficientAtAlpha(
  aircraft: Aircraft,
  alphaRad: number,
  flap = 0,
): number {
  return dragCoefficient(aircraft, liftCoefficient(aircraft, alphaRad, flap), flap);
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
  flap = 0,
): number {
  if (!(speedMs > 0)) {
    return 0;
  }
  return (
    dynamicPressure(density, speedMs) *
    aircraft.geometry.wingArea *
    liftCoefficient(aircraft, alphaRad, flap)
  );
}

/** Drag force in newtons; a non-positive speed gives zero. */
export function dragForce(
  aircraft: Aircraft,
  alphaRad: number,
  speedMs: number,
  density: number = SEA_LEVEL_DENSITY,
  flap = 0,
): number {
  if (!(speedMs > 0)) {
    return 0;
  }
  return (
    dynamicPressure(density, speedMs) *
    aircraft.geometry.wingArea *
    dragCoefficientAtAlpha(aircraft, alphaRad, flap)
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
 * `flap` is the lever position, 0 = clean; both increments of a deflected flap
 * ride on the same wing, so they enter together.
 */
export function longitudinalForce(
  aircraft: Aircraft,
  alphaRad: number,
  speedMs: number,
  density: number = SEA_LEVEL_DENSITY,
  flap = 0,
): Vec3 {
  const lift = liftForce(aircraft, alphaRad, speedMs, density, flap);
  const drag = dragForce(aircraft, alphaRad, speedMs, density, flap);
  const sinAlpha = Math.sin(alphaRad);
  const cosAlpha = Math.cos(alphaRad);
  return {
    x: lift * sinAlpha - drag * cosAlpha,
    y: 0,
    z: -lift * cosAlpha - drag * sinAlpha,
  };
}
