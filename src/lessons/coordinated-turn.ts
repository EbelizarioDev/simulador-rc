import definition from './definitions/coordinated-turn.json' with { type: 'json' };
import type { Lesson, LessonAttemptContext } from './lesson';
import {
  DEGREES_PER_RADIAN, attitudeAngles, directionOf, invalidReasonOf, maxHeightDeviation, minAirspeed, netHeadingChange,
  peakBankDegrees, startedAtPlacement, validFlightTimeline, type FlightSample, type TurnDirection,
} from './measures';

export const COORDINATED_TURN = Object.freeze({
  ...definition,
  requirements: Object.freeze(definition.requirements),
  sampling: Object.freeze(definition.sampling),
  diagnosisRuleIds: Object.freeze(definition.diagnosisRuleIds),
  start: Object.freeze({ ...definition.start, tolerance: Object.freeze(definition.start.tolerance) }),
  criteria: Object.freeze({
    turn: Object.freeze(definition.criteria.turn),
    altitude: Object.freeze(definition.criteria.altitude),
    coordination: Object.freeze(definition.criteria.coordination),
  }),
});

export type CoordinatedTurnSample = FlightSample;
export type CoordinatedTurnAttemptContext = LessonAttemptContext;

export interface TurnVerdict {
  readonly passed: boolean;
  readonly startedAtStation: boolean;
  /** Side of the net heading change; null when the heading did not change. */
  readonly direction: TurnDirection | null;
  /** Net heading change over the attempt, degrees, always positive. */
  readonly headingChangeDeg: number;
  readonly peakBankDeg: number;
  /** Absolute bank at the last sample, degrees. */
  readonly finalBankDeg: number;
  readonly minAirspeedMs: number;
}

export interface TurnAltitudeVerdict {
  readonly passed: boolean;
  /** Largest departure from the height of the first sample, metres. */
  readonly maxDeviationM: number;
}

export interface CoordinationVerdict {
  readonly passed: boolean;
  /** Largest absolute sideslip while banked at least the criterion's bank; null if never banked that far. */
  readonly maxSideslipDeg: number | null;
  /** Time spent banked at least the criterion's bank, seconds. */
  readonly bankedSeconds: number;
}

export interface CoordinatedTurnReport {
  readonly passed: boolean;
  readonly invalidReason: 'telemetry' | 'conditions' | 'crashed' | null;
  /** Null only when no valid telemetry attempt can be scored. */
  readonly turn: TurnVerdict | null;
  readonly altitude: TurnAltitudeVerdict | null;
  readonly coordination: CoordinationVerdict | null;
}

/** Grade one attempt, starting at t=0. Neither records passes nor retains or mutates the caller's data. */
export function gradeCoordinatedTurn(
  samples: readonly CoordinatedTurnSample[], context: CoordinatedTurnAttemptContext,
): CoordinatedTurnReport {
  const first = samples[0];
  const last = samples[samples.length - 1];
  if (first === undefined || last === undefined || !validFlightTimeline(samples, COORDINATED_TURN.sampling.maxGapSeconds)) {
    return { passed: false, invalidReason: 'telemetry', turn: null, altitude: null, coordination: null };
  }
  const { criteria } = COORDINATED_TURN;
  const invalidReason = invalidReasonOf(context, COORDINATED_TURN.requirements);

  const change = netHeadingChange(samples);
  const headingChangeDeg = Math.abs(change) * DEGREES_PER_RADIAN;
  const peakBankDeg = peakBankDegrees(samples);
  const finalBankDeg = Math.abs(attitudeAngles(last.attitude).bankRad) * DEGREES_PER_RADIAN;
  const minAirspeedMs = minAirspeed(samples);
  const startedAtStation = startedAtPlacement(first, COORDINATED_TURN.start);
  const turn: TurnVerdict = {
    passed: startedAtStation && headingChangeDeg >= criteria.turn.minHeadingChangeDeg
      && peakBankDeg >= criteria.turn.minPeakBankDeg && peakBankDeg <= criteria.turn.maxPeakBankDeg
      && finalBankDeg <= criteria.turn.maxFinalBankDeg && minAirspeedMs >= criteria.turn.minAirspeedMs,
    startedAtStation, direction: directionOf(change), headingChangeDeg, peakBankDeg, finalBankDeg, minAirspeedMs,
  };

  const maxDeviationM = maxHeightDeviation(samples);
  const altitude: TurnAltitudeVerdict = { passed: maxDeviationM <= criteria.altitude.maxDeviationM, maxDeviationM };

  let maxSideslipRad: number | null = null;
  let bankedSeconds = 0;
  for (const [index, { time, attitude, sideslip }] of samples.entries()) {
    if (Math.abs(attitudeAngles(attitude).bankRad) * DEGREES_PER_RADIAN < criteria.coordination.minBankDeg) continue;
    maxSideslipRad = Math.max(maxSideslipRad ?? 0, Math.abs(sideslip));
    bankedSeconds += time - (samples[index - 1]?.time ?? time);
  }
  const maxSideslipDeg = maxSideslipRad === null ? null : maxSideslipRad * DEGREES_PER_RADIAN;
  const coordination: CoordinationVerdict = {
    passed: maxSideslipDeg !== null && maxSideslipDeg <= criteria.coordination.maxSideslipDeg, maxSideslipDeg, bankedSeconds,
  };

  return {
    passed: invalidReason === null && turn.passed && altitude.passed && coordination.passed,
    invalidReason, turn, altitude, coordination,
  };
}

/** Lesson 3 through the generic contract (`lesson.ts`). */
export const COORDINATED_TURN_LESSON: Lesson<CoordinatedTurnReport> = Object.freeze({
  id: COORDINATED_TURN.id,
  title: COORDINATED_TURN.title,
  definition: COORDINATED_TURN,
  grade: gradeCoordinatedTurn,
});
