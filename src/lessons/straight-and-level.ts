import definition from './definitions/straight-and-level.json' with { type: 'json' };
import type { Lesson, LessonAttemptContext } from './lesson';
import {
  DEGREES_PER_RADIAN, attitudeAngles, invalidReasonOf, maxHeightDeviation, startedAtPlacement, validFlightTimeline, wrapRadians,
  type FlightSample,
} from './measures';

export const STRAIGHT_AND_LEVEL = Object.freeze({
  ...definition,
  requirements: Object.freeze(definition.requirements),
  sampling: Object.freeze(definition.sampling),
  diagnosisRuleIds: Object.freeze(definition.diagnosisRuleIds),
  start: Object.freeze({ ...definition.start, tolerance: Object.freeze(definition.start.tolerance) }),
  criteria: Object.freeze({
    leg: Object.freeze(definition.criteria.leg),
    heading: Object.freeze(definition.criteria.heading),
    altitude: Object.freeze(definition.criteria.altitude),
    airspeed: Object.freeze(definition.criteria.airspeed),
  }),
});

export type StraightAndLevelSample = FlightSample;
export type StraightAndLevelAttemptContext = LessonAttemptContext;

export interface LegVerdict {
  readonly passed: boolean;
  readonly startedAtStation: boolean;
  readonly durationSeconds: number;
}

export interface HeadingVerdict {
  readonly passed: boolean;
  /** Largest departure from the heading of the first sample, degrees. */
  readonly maxDeviationDeg: number;
}

export interface AltitudeVerdict {
  readonly passed: boolean;
  /** Largest departure from the height of the first sample, metres. */
  readonly maxDeviationM: number;
}

export interface AirspeedVerdict {
  readonly passed: boolean;
  readonly minMs: number;
  readonly maxMs: number;
}

export interface StraightAndLevelReport {
  readonly passed: boolean;
  readonly invalidReason: 'telemetry' | 'conditions' | 'crashed' | null;
  /** Null only when no valid telemetry attempt can be scored. */
  readonly leg: LegVerdict | null;
  readonly heading: HeadingVerdict | null;
  readonly altitude: AltitudeVerdict | null;
  readonly airspeed: AirspeedVerdict | null;
}

/** Grade one attempt, starting at t=0. Neither records passes nor retains or mutates the caller's data. */
export function gradeStraightAndLevel(
  samples: readonly StraightAndLevelSample[], context: StraightAndLevelAttemptContext,
): StraightAndLevelReport {
  const first = samples[0];
  const last = samples[samples.length - 1];
  if (first === undefined || last === undefined || !validFlightTimeline(samples, STRAIGHT_AND_LEVEL.sampling.maxGapSeconds)) {
    return { passed: false, invalidReason: 'telemetry', leg: null, heading: null, altitude: null, airspeed: null };
  }
  const { criteria } = STRAIGHT_AND_LEVEL;
  const invalidReason = invalidReasonOf(context, STRAIGHT_AND_LEVEL.requirements);

  const durationSeconds = last.time - first.time;
  const startedAtStation = startedAtPlacement(first, STRAIGHT_AND_LEVEL.start);
  const leg: LegVerdict = {
    passed: startedAtStation && durationSeconds + 1e-9 >= criteria.leg.minDurationSeconds, startedAtStation, durationSeconds,
  };

  const startHeading = attitudeAngles(first.attitude).headingRad;
  const maxDeviationDeg = samples.reduce((largest, { attitude }) => Math.max(
    largest, Math.abs(wrapRadians(attitudeAngles(attitude).headingRad - startHeading)) * DEGREES_PER_RADIAN), 0);
  const heading: HeadingVerdict = { passed: maxDeviationDeg <= criteria.heading.maxDeviationDeg, maxDeviationDeg };

  const maxDeviationM = maxHeightDeviation(samples);
  const altitude: AltitudeVerdict = { passed: maxDeviationM <= criteria.altitude.maxDeviationM, maxDeviationM };

  const minMs = Math.min(...samples.map(({ airspeed }) => airspeed));
  const maxMs = Math.max(...samples.map(({ airspeed }) => airspeed));
  const airspeed: AirspeedVerdict = { passed: minMs >= criteria.airspeed.minMs && maxMs <= criteria.airspeed.maxMs, minMs, maxMs };

  return {
    passed: invalidReason === null && leg.passed && heading.passed && altitude.passed && airspeed.passed,
    invalidReason, leg, heading, altitude, airspeed,
  };
}

/** Lesson 2 through the generic contract (`lesson.ts`). */
export const STRAIGHT_AND_LEVEL_LESSON: Lesson<StraightAndLevelReport> = Object.freeze({
  id: STRAIGHT_AND_LEVEL.id,
  title: STRAIGHT_AND_LEVEL.title,
  definition: STRAIGHT_AND_LEVEL,
  grade: gradeStraightAndLevel,
});
