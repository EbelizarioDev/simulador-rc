/**
 * Stability and control derivatives, derived from airframe geometry.
 *
 * Same rule as `aircraft.ts`: nothing derived is stored. The data file carries
 * only the *estimated factors* (tail lift slope, downwash reduction, the
 * effectiveness of each surface); the derivatives below are arithmetic on those
 * factors plus the tail areas and arms and the wing geometry, so a change to the
 * tail area cannot silently disagree with the pitch stiffness.
 *
 * Sign conventions, in the body frame (X forward, Y right, Z down):
 *
 * - Pitch moment about +Y is nose-up. `pitchStiffnessPerRad` is Cm_alpha and is
 *   negative for a stable aircraft: a positive alpha pushes the nose down.
 *   It is the sum of two terms: the wing's own share, which is destabilising
 *   because the CG sits behind the aerodynamic centre, and the tail's, which is
 *   what makes the aircraft stable.
 * - `elevatorPitchPerRad` is Cm_de with the pilot's sign: positive elevator
 *   (pull, trailing edge up) gives a positive nose-up moment.
 * - Roll moment about +X is right-wing-down. `aileronRollPerRad` is Cl_da with
 *   the pilot's sign: positive aileron (stick right) rolls right.
 * - Yaw moment about +Z is nose-right, because +Z points down. `rudderYawPerRad`
 *   is Cn_dr with the pilot's sign: positive rudder (right pedal) yaws right.
 *
 * Nothing here touches the DOM, a renderer or the clock.
 */

import { cgPercentMac, meanChord, type Aircraft } from './aircraft';

export interface StabilityDerivatives {
  /** Cm_alpha, per radian. Negative means statically stable. */
  readonly pitchStiffnessPerRad: number;
  /** Cm_de, per radian of positive (pull) elevator. */
  readonly elevatorPitchPerRad: number;
  /** Cl_da, per radian of positive (right) aileron. */
  readonly aileronRollPerRad: number;
  /** Cn_dr, per radian of positive (right) rudder. */
  readonly rudderYawPerRad: number;
  /** CY_beta, per radian of sideslip. */
  readonly sideForcePerRad: number;
}

/**
 * Horizontal tail volume coefficient: `(S_t / S) * (l_t / mean chord)`.
 * The classic measure of how much pitch authority the tail has.
 */
export function horizontalTailVolume(aircraft: Aircraft): number {
  const { horizontalTailArea, wingArea } = aircraft.geometry;
  const arm = aircraft.tailGeometry.horizontalTailMomentArm;
  return (horizontalTailArea / wingArea) * (arm / meanChord(aircraft));
}

/**
 * Vertical tail volume coefficient: `(S_v / S) * (l_v / span)`.
 * Yaw moments are referenced to the span, not the chord.
 */
export function verticalTailVolume(aircraft: Aircraft): number {
  const { verticalTailArea, wingArea, wingspan } = aircraft.geometry;
  const arm = aircraft.tailGeometry.verticalTailMomentArm;
  return (verticalTailArea / wingArea) * (arm / wingspan);
}

/**
 * The wing's own contribution to pitch stiffness, per radian:
 * `CL_alpha * (h - h_ac)`, with the CG and the aerodynamic centre both as
 * fractions of the mean chord.
 *
 * This is the term a tail-only model is missing. A CG behind the aerodynamic
 * centre makes it **positive**, i.e. destabilising: lift growing at a positive
 * angle of attack acts ahead of the CG and pitches the nose up further. For the
 * Ranger that is about +0.064 per radian, against a tail term of about -0.786.
 * `h_ac` is an estimate (the classic quarter chord), so this term inherits that
 * and the static margin is only as good as the aerodynamic centre.
 */
export function wingPitchStiffnessPerRad(aircraft: Aircraft): number {
  const cgFraction = cgPercentMac(aircraft) / 100;
  return (
    aircraft.lift.clAlphaPerRad *
    (cgFraction - aircraft.derivatives.aerodynamicCentreFraction)
  );
}

/**
 * The tail's contribution to pitch stiffness, per radian:
 * `-CL_alpha_tail * V_H * (1 - dEpsilon/dAlpha)`.
 * Negative for any tail behind the CG: that is what makes the aircraft stable.
 */
export function tailPitchStiffnessPerRad(aircraft: Aircraft): number {
  return (
    -aircraft.derivatives.tailLiftSlopePerRad *
    horizontalTailVolume(aircraft) *
    aircraft.derivatives.downwashReduction
  );
}

/**
 * The four derivatives the flight model needs, plus the sideslip side force.
 *
 * - `Cm_alpha` is the wing term plus the tail term: the downwash reduction is
 *   what lets the tail sit in air that has already been turned by the wing, and
 *   it is the reason a real trainer is less stiff than bare tail volume
 *   suggests. Leaving the wing term out is not a simplification: it is the
 *   difference between an aircraft that trims at alpha = 0 and one that trims
 *   where it actually flies.
 * - `Cm_de`, `Cn_dr` scale the same tail volume by the surface effectiveness.
 * - `Cl_da` uses the wing's own lift slope, the aileron's share of the chord and
 *   its moment arm as a fraction of the semi-span.
 */
export function stabilityDerivatives(aircraft: Aircraft): StabilityDerivatives {
  const factors = aircraft.derivatives;
  const horizontalVolume = horizontalTailVolume(aircraft);
  const verticalVolume = verticalTailVolume(aircraft);
  const aileronChordFraction =
    aircraft.control.controlSurfaceChordM.aileron / meanChord(aircraft);

  return {
    pitchStiffnessPerRad:
      wingPitchStiffnessPerRad(aircraft) + tailPitchStiffnessPerRad(aircraft),
    elevatorPitchPerRad:
      factors.tailLiftSlopePerRad * horizontalVolume * factors.elevatorEffectiveness,
    aileronRollPerRad:
      aircraft.lift.clAlphaPerRad *
      factors.aileronEffectiveness *
      aileronChordFraction *
      factors.aileronSpanFraction,
    rudderYawPerRad:
      factors.tailLiftSlopePerRad * verticalVolume * factors.rudderEffectiveness,
    sideForcePerRad: factors.sideForcePerRad,
  };
}
