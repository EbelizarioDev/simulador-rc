import definition from './definitions/approach-and-landing.json' with { type: 'json' };
import type { Lesson, LessonAttemptContext } from './lesson';
import { findTouchdown, gradeLanding, type ApproachVerdict, type RolloutVerdict, type TouchdownVerdict } from './landing';
import { invalidReasonOf, startedAtPlacement, validFlightTimeline, type FlightSample } from './measures';

export const APPROACH_AND_LANDING = Object.freeze({
  ...definition,
  requirements: Object.freeze(definition.requirements),
  sampling: Object.freeze(definition.sampling),
  diagnosisRuleIds: Object.freeze(definition.diagnosisRuleIds),
  start: Object.freeze({ ...definition.start, tolerance: Object.freeze(definition.start.tolerance) }),
  measurement: Object.freeze(definition.measurement),
  criteria: Object.freeze({
    approach: Object.freeze(definition.criteria.approach),
    touchdown: Object.freeze(definition.criteria.touchdown),
    rollout: Object.freeze(definition.criteria.rollout),
  }),
});

export type ApproachAndLandingSample = FlightSample;
export type ApproachAndLandingAttemptContext = LessonAttemptContext;

export interface LandingApproachVerdict extends ApproachVerdict {
  /** Whether the attempt began at the declared final-approach placement. */
  readonly startedAtStation: boolean;
}

export interface ApproachAndLandingReport {
  readonly passed: boolean;
  readonly invalidReason: 'telemetry' | 'conditions' | 'crashed' | null;
  /** Null only when no valid telemetry attempt can be scored. */
  readonly approach: LandingApproachVerdict | null;
  readonly touchdown: TouchdownVerdict | null;
  readonly rollout: RolloutVerdict | null;
}

/** Grade one attempt, starting at t=0 on final and ending when the aircraft has stopped. */
export function gradeApproachAndLanding(
  samples: readonly ApproachAndLandingSample[], context: ApproachAndLandingAttemptContext,
): ApproachAndLandingReport {
  const first = samples[0];
  if (first === undefined || !validFlightTimeline(samples, APPROACH_AND_LANDING.sampling.maxGapSeconds)) {
    return { passed: false, invalidReason: 'telemetry', approach: null, touchdown: null, rollout: null };
  }
  const invalidReason = invalidReasonOf(context, APPROACH_AND_LANDING.requirements);
  const { measurement, criteria } = APPROACH_AND_LANDING;
  const landing = gradeLanding(samples, findTouchdown(samples, 0, measurement), criteria, measurement);
  const startedAtStation = startedAtPlacement(first, APPROACH_AND_LANDING.start);
  const approach: LandingApproachVerdict = {
    ...landing.approach, passed: startedAtStation && landing.approach.passed, startedAtStation,
  };
  return {
    passed: invalidReason === null && approach.passed && landing.touchdown.passed && landing.rollout.passed,
    invalidReason, approach, touchdown: landing.touchdown, rollout: landing.rollout,
  };
}

/** Lesson 4 through the generic contract (`lesson.ts`). */
export const APPROACH_AND_LANDING_LESSON: Lesson<ApproachAndLandingReport> = Object.freeze({
  id: APPROACH_AND_LANDING.id,
  title: APPROACH_AND_LANDING.title,
  definition: APPROACH_AND_LANDING,
  grade: gradeApproachAndLanding,
});
