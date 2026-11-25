/**
 * The trim point: the one flight condition the airframe holds on its own.
 *
 * The owner's requirement (S9) is that at half throttle the Ranger flies
 * completely level — neither climbing nor sinking — with no trim input and no
 * hand on the elevator. That is not something the integrator can be tuned into:
 * it needs three things, and this module owns all three.
 *
 * 1. A **positive trim angle of attack**: with `Cm_alpha * alpha` alone the
 *    aircraft trims at alpha = 0 and cannot hold level flight at any speed.
 *    `derivatives.ts` now carries the wing's own share of the pitch stiffness,
 *    which is what makes the trim angle positive instead of zero.
 * 2. A **zero-lift pitching moment** `Cm0` that cancels the stiffness at that
 *    angle: `Cm0 = -Cm_alpha * alpha_trim`. It is computed here, never stored,
 *    so a change to the CG, the wing or the tail moves the trim with it.
 * 3. A **full force balance** at the throttle the owner cruises at, in two
 *    equations, because thrust does not act along the flight path. It acts
 *    along body X, which at angle of attack alpha sits alpha above the path:
 *
 *      along the path:   T cos(alpha) - D = 0
 *      normal to it:     L + T sin(alpha) - W = 0
 *
 *    Balancing lift against weight alone (L = W, T = D) leaves the upward
 *    component `T sin(alpha)` — about 0.04 N at the trim angle — unaccounted
 *    for, and the assembled airframe answers with a steady climb of 1.4 cm/s.
 *    Neither the owner's "ni subir ni bajar" nor a test with a tight tolerance
 *    survives that, so both equations are solved instead of one.
 *
 * The two unknowns are `u = q S` and `alpha`, because the whole longitudinal
 * problem is linear in `u`: `V = sqrt(2u / (rho S))`, `D = u CD0 + k W^2 / u`,
 * and `T` is a function of the airspeed alone. Passing the airframe's own
 * coefficients through:
 *
 * - The **normal** equation is monotone increasing in alpha (both `CL(alpha)`
 *   and `sin(alpha)` grow), so for a given `u` it is a bisection.
 * - The **path** equation, evaluated with that alpha, is positive at the
 *   attached-flow floor `u = W / CL_max` (thrust exceeds the cosine term) and
 *   strictly negative at the propeller's pitch speed, where the available
 *   thrust is clamped to zero. So the outer bisection on `u` has a bracket with
 *   a sign change in it.
 *
 * Both loops use a fixed iteration count and no epsilon early exit, so the
 * answer never depends on how a bracket happened to be rounded: 64 halvings
 * take even the widest bracket of this airframe below one ulp of the root, so
 * the loops are spent at machine precision.
 *
 * **The powerplant is part of the balance, and it used to be left out.** Two
 * moments the motor makes were missing from this solve: the slipstream it throws
 * over the tailplane, and the thrust line sitting 2 cm above the CG. Neither is
 * neglected here any more, and neither is a correction knob — both are derived
 * from the same thrust this solve already computes:
 *
 * - The tail's share of the pitch moment is scaled by
 *   `tailSlipstreamFactor` (`aircraft.ts`), which is 1 with the motor stopped and
 *   about 1.15 at the trim speed at half throttle.
 * - The thrust acts at the motor's own point mass, so `thrustMoment` is a
 *   nose-down `-0.02 T` about +Y.
 *
 * Both enter `Cm0` below, which is why the number moved from +0.0196 to about
 * +0.0276: the airframe needs more nose-up zero-lift moment to sit at the same
 * trimmed angle with the slipstream stiffening its tail and the thrust line
 * pushing the other way. Leaving them out of the solve while the flight model
 * applies them would put a steady pitching moment on an airframe the owner was
 * promised flies level hands-off.
 *
 * Everything else is still air and sea level. With wind or gusts, holding a
 * heading and a height is the pilot's job, and trim is explicitly out of scope
 * for now.
 *
 * **The solve runs once per airframe, not once per call.** It is 64 halvings
 * around 64 halvings — about 35 µs — and `zeroLiftPitchMoment` needs it on every
 * integration step, which used to make 95 % of a step's cost this solve on a
 * value that cannot change: the answer is a function of the airframe alone. The
 * memo is a `WeakMap` keyed by the airframe instance, so it belongs to the
 * airframe rather than to this module: two different aircraft can never share an
 * entry, `validateAircraft` deep-freezes every airframe so the key cannot change
 * under the entry, and an airframe that goes away takes its entry with it. The
 * returned point is frozen too, so a caller cannot corrupt the memo.
 *
 * Nothing here touches the DOM, a renderer or the clock.
 */

import { dragCoefficient } from './aero';
import {
  pitchSpeed,
  tailSlipstreamFactor,
  thrustAvailableNewtons,
  thrustMoment,
  weight,
  type Aircraft,
} from './aircraft';
import {
  tailPitchStiffnessPerRad,
  wingPitchStiffnessPerRad,
} from './derivatives';
import { SEA_LEVEL_DENSITY } from './units';

/** A flight condition the airframe holds with the sticks centred. */
export interface TrimPoint {
  /** True airspeed, m/s. */
  readonly speedMs: number;
  /** Angle of attack, radians, positive nose-up. */
  readonly alphaRad: number;
  /** Lift coefficient the wing carries. */
  readonly liftCoefficient: number;
  /** Throttle fraction, 0..1, that pays for the drag at this speed. */
  readonly throttle: number;
}

/**
 * Halvings per solve, for `u` and for `alpha`. Fixed on purpose: a convergence
 * epsilon would make the result depend on the bracket and the airframe, and
 * this function has to be reproducible to the last bit. 64 halvings take the
 * widest bracket this airframe allows (48 m^2/s^2 * Pa for `u`, 0.48 rad for
 * `alpha`) below one ulp of the root, so the loops are spent before they end.
 */
const BISECTION_ITERATIONS = 64;

/** Airspeed at a dynamic-pressure-area `u = q S`, at sea level. */
function speedFromDynamicPressureArea(aircraft: Aircraft, u: number): number {
  return Math.sqrt((2 * u) / (SEA_LEVEL_DENSITY * aircraft.geometry.wingArea));
}

/** Attached-flow lift law: `CL = CL0 + CL_alpha * alpha`. */
function attachedLiftCoefficient(aircraft: Aircraft, alphaRad: number): number {
  return aircraft.lift.cl0 + aircraft.lift.clAlphaPerRad * alphaRad;
}

/**
 * Drag at a dynamic-pressure-area `u = q S` and a lift coefficient: the
 * airframe's own parabolic polar, `u (CD0 + k CL^2)`, taken from `aero.ts` so
 * the trim solve and the flight model cannot disagree about what drag costs.
 *
 * The `CL` has to be the one the normal equation produces, not `W / u`: this
 * trim carries slightly less lift than the weight because the tilted thrust
 * carries the rest, and pricing the induced drag at the heavier coefficient
 * would leave a few millinewtons of thrust unaccounted for along the path.
 */
function dragAtDynamicPressureArea(
  aircraft: Aircraft,
  u: number,
  liftCoefficient: number,
): number {
  return u * dragCoefficient(aircraft, liftCoefficient);
}

/**
 * The angle of attack that balances the normal equation at `u`:
 * `u CL(alpha) + T sin(alpha) = W`, with the thrust of that speed and throttle.
 *
 * The left side grows strictly with alpha — the wing's lift law and the sine of
 * the angle both increase — so the root is a bisection over the attached-flow
 * envelope, `+-alpha_stall`. A bracket with no sign change (a motor far too weak
 * to hold the weight at any angle) returns an end point rather than a NaN.
 */
function normalBalanceAlpha(
  aircraft: Aircraft,
  u: number,
  throttle: number,
  speedMs: number,
): number {
  const w = weight(aircraft);
  const thrust = thrustAvailableNewtons(aircraft, throttle, speedMs);
  const stall = aircraft.lift.alphaStall;

  let low = -stall;
  let high = stall;
  for (let iteration = 0; iteration < BISECTION_ITERATIONS; iteration += 1) {
    const middle = 0.5 * (low + high);
    const normal =
      u * attachedLiftCoefficient(aircraft, middle) +
      thrust * Math.sin(middle) -
      w;
    if (normal > 0) {
      high = middle;
    } else {
      low = middle;
    }
  }
  return 0.5 * (low + high);
}

/**
 * Thrust component along the flight path minus drag at `u`, with the angle of
 * attack taken from the normal equation. Positive below the trim speed and
 * negative past the pitch speed, which is what the outer bisection needs.
 */
function pathBalance(
  aircraft: Aircraft,
  u: number,
  throttle: number,
  speedMs: number,
): number {
  const thrust = thrustAvailableNewtons(aircraft, throttle, speedMs);
  const alphaRad = normalBalanceAlpha(aircraft, u, throttle, speedMs);
  const liftCoefficient = attachedLiftCoefficient(aircraft, alphaRad);
  return thrust * Math.cos(alphaRad) - dragAtDynamicPressureArea(aircraft, u, liftCoefficient);
}

/** One solved trim point per airframe, keyed by the airframe instance itself. */
const TRIM_POINTS = new WeakMap<Aircraft, TrimPoint>();

/**
 * The airframe's trim point, solved once per `Aircraft` instance.
 *
 * The trim point is a pure function of the airframe, and an airframe is frozen
 * by `validateAircraft`, so there is nothing for a cache to invalidate. Keying it
 * by the instance keeps the memo inside the airframe's own lifetime and makes it
 * impossible for two aircraft to see each other's trim.
 */
export function trimPoint(aircraft: Aircraft): TrimPoint {
  const memoized = TRIM_POINTS.get(aircraft);
  if (memoized !== undefined) {
    return memoized;
  }
  const solved = Object.freeze(solveTrimPoint(aircraft));
  TRIM_POINTS.set(aircraft, solved);
  return solved;
}

/**
 * The solve behind `trimPoint`. The bracket is the attached-flow floor
 * `u = W / CL_max` up to the dynamic-pressure-area of the propeller's pitch
 * speed, above which the available thrust is clamped to zero. A motor too weak to
 * hold the weight at the cruise throttle leaves the bracket with no sign change;
 * bisection then returns the floor, which is honest — the wing cannot hold level
 * flight any slower than that.
 */
function solveTrimPoint(aircraft: Aircraft): TrimPoint {
  const throttle = aircraft.thrust.cruiseThrottleFraction;
  const area = aircraft.geometry.wingArea;
  const pitchSpeedMs = pitchSpeed(aircraft);

  let low = weight(aircraft) / aircraft.lift.clMax;
  let high = 0.5 * SEA_LEVEL_DENSITY * area * pitchSpeedMs * pitchSpeedMs;

  for (let iteration = 0; iteration < BISECTION_ITERATIONS; iteration += 1) {
    const middle = 0.5 * (low + high);
    const speed = speedFromDynamicPressureArea(aircraft, middle);
    if (pathBalance(aircraft, middle, throttle, speed) > 0) {
      low = middle;
    } else {
      high = middle;
    }
  }

  const u = 0.5 * (low + high);
  const speedMs = speedFromDynamicPressureArea(aircraft, u);
  const alphaRad = normalBalanceAlpha(aircraft, u, throttle, speedMs);

  return {
    speedMs,
    alphaRad,
    liftCoefficient: attachedLiftCoefficient(aircraft, alphaRad),
    throttle,
  };
}

/**
 * The zero-lift pitching moment `Cm0` that makes the airframe trim hands-off at
 * its own cruise throttle.
 *
 * With the elevator centred, the pitch moment at the trim condition is
 * `q S c (Cm0 + Cm_alpha_wing alpha + R Cm_alpha_tail alpha)` plus the thrust
 * line's own moment, where `R` is the slipstream factor over the tail. Solving
 * that for `Cm0` with the moment set to zero is the definition:
 *
 *   `Cm0 = -(wing * alpha + R * tail * alpha + M_thrust / (q S c))`
 *
 * Derived, never a literal, for the same reason as every other coefficient: a CG
 * shift, a bigger tail, a different cruise throttle or a motor moved in the
 * point-mass data has to move it, or the model would be holding a number the
 * airframe no longer agrees with. For the Ranger it comes out at about +0.0276,
 * nose-up, which is what lets the wing sit at ~1.56 degrees and carry the weight
 * instead of trimming at alpha = 0.
 *
 * The thrust and the slipstream are evaluated exactly as the flight model does:
 * the axial speed through the disc is `V cos alpha`, and the thrust is the one
 * the airframe makes at this speed and throttle. If the two disagreed by a
 * fraction of a per cent, the 30-second hands-off test would drift.
 */
export function zeroLiftPitchMoment(aircraft: Aircraft): number {
  const trim = trimPoint(aircraft);
  const area = aircraft.geometry.wingArea;
  const chord = area / aircraft.geometry.wingspan;
  const dynamicPressure = 0.5 * SEA_LEVEL_DENSITY * trim.speedMs * trim.speedMs;
  const reference = dynamicPressure * area * chord;
  const thrust = thrustAvailableNewtons(aircraft, trim.throttle, trim.speedMs);
  const slipstream = tailSlipstreamFactor(
    aircraft,
    thrust,
    trim.speedMs * Math.cos(trim.alphaRad),
  );
  const restingMoment =
    wingPitchStiffnessPerRad(aircraft) * trim.alphaRad +
    slipstream * tailPitchStiffnessPerRad(aircraft) * trim.alphaRad +
    thrustMoment(aircraft, thrust).y / reference;
  return -restingMoment;
}
