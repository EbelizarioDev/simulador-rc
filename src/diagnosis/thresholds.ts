/**
 * Diagnosis thresholds. PROVISIONAL, like the lesson thresholds: nobody has flown them for
 * calibration (docs/plan.md §7.3). Where a lesson already declares the same limit the value is read
 * from that definition, so a lesson and its diagnosis can never disagree.
 */

import approach from '../lessons/definitions/approach-and-landing.json' with { type: 'json' };

export const DIAGNOSIS_THRESHOLDS = Object.freeze({
  provisional: true,
  /** Rule 1: the angle of attack must stay above the wing's alphaStall this long, seconds. */
  stallMinSeconds: 0.2,
  /** Rule 2: the lesson's touchdown sink limit, m/s, and the window it is measured over, s. */
  maxSinkRateMs: approach.criteria.touchdown.maxSinkRateMs,
  sinkWindowSeconds: approach.measurement.sinkWindowSeconds,
  /** Height of the lowest wheel at or below which the aircraft counts as on the strip, m. */
  groundHeightM: approach.measurement.restHeightM + approach.measurement.contactHeightM,
  /** Rule 3: the crosswind component above which the wind may be named, m/s. */
  crosswindMinMs: 3,
  /** Rule 3: the lesson's centreline tolerance, m. */
  maxOffsetM: approach.criteria.approach.maxOffsetM,
  /** Rule 4: thrust below this fraction of what the throttle gives counts as lost. */
  thrustShortfallFraction: 0.5,
  /** Rule 4 sustained for at least this long, seconds. */
  thrustLostMinSeconds: 0.2,
  /** Rule 5: the window before touchdown and the lesson's minimum airspeed. */
  approachWindowSeconds: approach.criteria.approach.windowSeconds,
  minApproachAirspeedMs: approach.criteria.approach.minAirspeedMs,
});
