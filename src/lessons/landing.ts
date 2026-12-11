/**
 * The landing phases shared by lessons 4 and 5: the final approach, the touchdown and the
 * rollout, graded from recorded telemetry. Criteria and measurement constants arrive as
 * definition data, so each lesson states its own thresholds.
 *
 * Touchdown is the first recorded sample on the ground after a recorded airborne one. The
 * fixtures keep the centre-of-gravity height, so "on the ground" is a height within
 * `contactHeightM` of the airframe's resting height (`restHeightM`).
 */
import { DEGREES_PER_RADIAN, attitudeAngles, heightOf, type FlightSample } from './measures';

export interface ApproachCriteria {
  readonly windowSeconds: number;
  readonly minAirspeedMs: number;
  readonly maxAirspeedMs: number;
  readonly maxOffsetM: number;
}

export interface TouchdownCriteria {
  readonly zoneNearXM: number;
  readonly zoneFarXM: number;
  readonly maxSinkRateMs: number;
  readonly minPitchDeg: number;
  readonly maxPitchDeg: number;
}

export interface RolloutCriteria {
  readonly maxBounceHeightM: number;
  readonly maxOffsetM: number;
  readonly farXM: number;
  readonly maxFinalSpeedMs: number;
}

export interface LandingMeasurement {
  readonly restHeightM: number;
  readonly contactHeightM: number;
  readonly sinkWindowSeconds: number;
}

export interface ApproachVerdict {
  readonly passed: boolean;
  readonly minAirspeedMs: number;
  readonly maxAirspeedMs: number;
  /** Largest distance from the runway centreline (east–west), metres. */
  readonly maxOffsetM: number;
}

export interface TouchdownVerdict {
  readonly passed: boolean;
  readonly touchedDown: boolean;
  readonly timeSeconds: number | null;
  /** Distance past the threshold, metres (north). */
  readonly xM: number | null;
  readonly sinkRateMs: number | null;
  /** Pitch of the last airborne sample before contact, degrees (nose up positive). */
  readonly pitchDeg: number | null;
}

export interface RolloutVerdict {
  readonly passed: boolean;
  readonly maxBounceHeightM: number | null;
  readonly maxOffsetM: number | null;
  readonly endXM: number | null;
  readonly finalSpeedMs: number | null;
}

export interface LandingVerdicts {
  readonly approach: ApproachVerdict;
  readonly touchdown: TouchdownVerdict;
  readonly rollout: RolloutVerdict;
}

/**
 * Index of the first on-ground sample that follows an airborne one, searching from `fromIndex`
 * (an attempt that starts on the ground, as lesson 5 does, passes the lift-off index), or null.
 */
export function findTouchdown(samples: readonly FlightSample[], fromIndex: number, measurement: LandingMeasurement): number | null {
  const ground = measurement.restHeightM + measurement.contactHeightM;
  for (let index = Math.max(1, fromIndex + 1); index < samples.length; index += 1) {
    if (heightOf(samples[index]!) <= ground && heightOf(samples[index - 1]!) > ground) return index;
  }
  return null;
}

export function gradeLanding(
  samples: readonly FlightSample[], touchdownIndex: number | null,
  criteria: { approach: ApproachCriteria; touchdown: TouchdownCriteria; rollout: RolloutCriteria },
  measurement: LandingMeasurement,
): LandingVerdicts {
  const airborneEnd = touchdownIndex ?? samples.length;
  return {
    approach: approachVerdict(samples.slice(0, airborneEnd), criteria.approach),
    touchdown: touchdownVerdict(samples, touchdownIndex, criteria.touchdown, measurement),
    rollout: rolloutVerdict(samples, touchdownIndex, criteria.rollout, measurement),
  };
}

/** The last `windowSeconds` of the airborne samples: speed band and distance from the centreline. */
function approachVerdict(airborne: readonly FlightSample[], rule: ApproachCriteria): ApproachVerdict {
  const end = airborne[airborne.length - 1]!.time;
  const window = airborne.filter(({ time }) => time >= end - rule.windowSeconds);
  const minAirspeedMs = Math.min(...window.map(({ airspeed }) => airspeed));
  const maxAirspeedMs = Math.max(...window.map(({ airspeed }) => airspeed));
  const maxOffsetM = Math.max(...window.map(({ position }) => Math.abs(position.y)));
  return {
    passed: minAirspeedMs >= rule.minAirspeedMs && maxAirspeedMs <= rule.maxAirspeedMs && maxOffsetM <= rule.maxOffsetM,
    minAirspeedMs, maxAirspeedMs, maxOffsetM,
  };
}

function touchdownVerdict(
  samples: readonly FlightSample[], index: number | null, rule: TouchdownCriteria, measurement: LandingMeasurement,
): TouchdownVerdict {
  if (index === null) {
    return { passed: false, touchedDown: false, timeSeconds: null, xM: null, sinkRateMs: null, pitchDeg: null };
  }
  const contact = samples[index]!;
  // The contact sample already carries the ground's reaction, so the approach is read just before it.
  const before = samples.slice(0, index).filter(({ time }) => time >= contact.time - measurement.sinkWindowSeconds);
  const sinkRateMs = Math.max(...before.map(({ velocity }) => velocity.z));
  const pitchDeg = attitudeAngles(samples[index - 1]!.attitude).pitchRad * DEGREES_PER_RADIAN;
  const xM = contact.position.x;
  return {
    passed: xM >= rule.zoneNearXM && xM <= rule.zoneFarXM && sinkRateMs <= rule.maxSinkRateMs
      && pitchDeg >= rule.minPitchDeg && pitchDeg <= rule.maxPitchDeg,
    touchedDown: true, timeSeconds: contact.time, xM, sinkRateMs, pitchDeg,
  };
}

function rolloutVerdict(
  samples: readonly FlightSample[], index: number | null, rule: RolloutCriteria, measurement: LandingMeasurement,
): RolloutVerdict {
  if (index === null) return { passed: false, maxBounceHeightM: null, maxOffsetM: null, endXM: null, finalSpeedMs: null };
  const rolling = samples.slice(index);
  const last = rolling[rolling.length - 1]!;
  const maxBounceHeightM = Math.max(...rolling.map((sample) => heightOf(sample) - measurement.restHeightM));
  const maxOffsetM = Math.max(...rolling.map(({ position }) => Math.abs(position.y)));
  const endXM = last.position.x;
  const finalSpeedMs = Math.hypot(last.velocity.x, last.velocity.y);
  return {
    passed: maxBounceHeightM <= rule.maxBounceHeightM && maxOffsetM <= rule.maxOffsetM
      && endXM <= rule.farXM && finalSpeedMs <= rule.maxFinalSpeedMs,
    maxBounceHeightM, maxOffsetM, endXM, finalSpeedMs,
  };
}
