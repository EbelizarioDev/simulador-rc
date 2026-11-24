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
 * - `elevatorPitchPerRad` is Cm_de with the pilot's sign: positive elevator
 *   (pull, trailing edge up) gives a positive nose-up moment.
 * - Roll moment about +X is right-wing-down. `aileronRollPerRad` is Cl_da with
 *   the pilot's sign: positive aileron (stick right) rolls right.
 * - Yaw moment about +Z is nose-right, because +Z points down. `rudderYawPerRad`
 *   is Cn_dr with the pilot's sign: positive rudder (right pedal) yaws right.
 *
 * Nothing here touches the DOM, a renderer or the clock.
 */

import { meanChord, type Aircraft } from './aircraft';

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
 * The four derivatives the flight model needs, plus the sideslip side force.
 *
 * - `Cm_alpha = -CL_alpha_tail * V_H * (1 - dEpsilon/dAlpha)`: the downwash term
 *   is what lets the tail sit in air that has already been turned by the wing,
 *   and it is the reason a real trainer is less stiff than bare tail volume
 *   suggests.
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
      -factors.tailLiftSlopePerRad * horizontalVolume * factors.downwashReduction,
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
