import definition from './definitions/full-circuit.json' with { type: 'json' };
import { CONTROLLED_TAKEOFF, gradeControlledTakeoff, type ClimbVerdict, type RunwayVerdict } from './controlled-takeoff';
import type { Lesson, LessonAttemptContext } from './lesson';
import { findTouchdown, gradeLanding, type ApproachVerdict, type RolloutVerdict, type TouchdownVerdict } from './landing';
import {
  DEGREES_PER_RADIAN, directionOf, heightOf, invalidReasonOf, minAirspeed, netHeadingChange, peakBankDegrees,
  validFlightTimeline, type FlightSample, type TurnDirection,
} from './measures';

/**
 * Lesson 5's definition. The takeoff criteria are lesson 1's, taken from its definition so the
 * two cannot drift apart: the takeoff phase here is graded by `gradeControlledTakeoff` itself.
 */
export const FULL_CIRCUIT = Object.freeze({
  ...definition,
  requirements: Object.freeze(definition.requirements),
  sampling: Object.freeze(definition.sampling),
  diagnosisRuleIds: Object.freeze(definition.diagnosisRuleIds),
  measurement: Object.freeze(definition.measurement),
  criteria: Object.freeze({
    takeoff: Object.freeze({ runway: CONTROLLED_TAKEOFF.criteria.runway, climb: CONTROLLED_TAKEOFF.criteria.climb }),
    circuit: Object.freeze(definition.criteria.circuit),
    approach: Object.freeze(definition.criteria.approach),
    touchdown: Object.freeze(definition.criteria.touchdown),
    rollout: Object.freeze(definition.criteria.rollout),
  }),
});

export type FullCircuitSample = FlightSample;
export type FullCircuitAttemptContext = LessonAttemptContext;

export interface TakeoffVerdict {
  readonly passed: boolean;
  readonly runway: RunwayVerdict;
  readonly climb: ClimbVerdict;
}

export interface CircuitVerdict {
  readonly passed: boolean;
  /** Side of the net heading change between lift-off and touchdown. */
  readonly direction: TurnDirection | null;
  /** Net heading change between lift-off and touchdown, degrees, always positive. */
  readonly turnDeg: number;
  /** Highest centre-of-gravity height between lift-off and touchdown, metres. */
  readonly peakHeightM: number;
  /** Farthest horizontal distance from the threshold between lift-off and touchdown, metres. */
  readonly maxRangeM: number;
  readonly peakBankDeg: number;
  readonly minAirspeedMs: number;
}

export interface FullCircuitReport {
  readonly passed: boolean;
  readonly invalidReason: 'telemetry' | 'conditions' | 'crashed' | null;
  /** Null only when no valid telemetry attempt can be scored. */
  readonly takeoff: TakeoffVerdict | null;
  readonly circuit: CircuitVerdict | null;
  readonly approach: ApproachVerdict | null;
  readonly touchdown: TouchdownVerdict | null;
  readonly rollout: RolloutVerdict | null;
}

/** Grade one attempt, starting at t=0 on the strip and ending when the aircraft has stopped after landing. */
export function gradeFullCircuit(
  samples: readonly FullCircuitSample[], context: FullCircuitAttemptContext,
): FullCircuitReport {
  if (samples[0] === undefined || !validFlightTimeline(samples, FULL_CIRCUIT.sampling.maxGapSeconds)) {
    return { passed: false, invalidReason: 'telemetry', takeoff: null, circuit: null, approach: null, touchdown: null, rollout: null };
  }
  const { criteria, measurement } = FULL_CIRCUIT;
  const invalidReason = invalidReasonOf(context, FULL_CIRCUIT.requirements);

  // Lesson 1's grader, under lesson 1's own conditions: this lesson's conditions were judged above.
  const departure = gradeControlledTakeoff(samples, { ...CONTROLLED_TAKEOFF.requirements, crashed: false });
  const takeoff: TakeoffVerdict = {
    passed: departure.runway!.passed && departure.climb!.passed, runway: departure.runway!, climb: departure.climb!,
  };

  const liftOffTime = takeoff.runway.liftOffTimeSeconds;
  const liftIndex = liftOffTime === null ? null : samples.findIndex(({ time }) => time === liftOffTime);
  const touchdownIndex = findTouchdown(samples, liftIndex ?? samples.length, measurement);
  const flown = samples.slice(liftIndex ?? samples.length, touchdownIndex ?? samples.length);
  const change = netHeadingChange(flown);
  const turnDeg = Math.abs(change) * DEGREES_PER_RADIAN;
  const peakHeightM = flown.reduce((highest, sample) => Math.max(highest, heightOf(sample)), 0);
  const maxRangeM = flown.reduce((farthest, { position }) => Math.max(farthest, Math.hypot(position.x, position.y)), 0);
  const peakBankDeg = peakBankDegrees(flown);
  const minAirspeedMs = flown.length === 0 ? 0 : minAirspeed(flown);
  const circuit: CircuitVerdict = {
    passed: liftIndex !== null && turnDeg >= criteria.circuit.minTurnDeg
      && peakHeightM >= criteria.circuit.minPeakHeightM && peakHeightM <= criteria.circuit.maxPeakHeightM
      && maxRangeM <= criteria.circuit.maxRangeM && peakBankDeg <= criteria.circuit.maxPeakBankDeg
      && minAirspeedMs >= criteria.circuit.minAirspeedMs,
    direction: directionOf(change), turnDeg, peakHeightM, maxRangeM, peakBankDeg, minAirspeedMs,
  };

  const landing = gradeLanding(samples, touchdownIndex, criteria, measurement);
  return {
    passed: invalidReason === null && takeoff.passed && circuit.passed
      && landing.approach.passed && landing.touchdown.passed && landing.rollout.passed,
    invalidReason, takeoff, circuit, ...landing,
  };
}

/** Lesson 5 through the generic contract (`lesson.ts`). */
export const FULL_CIRCUIT_LESSON: Lesson<FullCircuitReport> = Object.freeze({
  id: FULL_CIRCUIT.id,
  title: FULL_CIRCUIT.title,
  definition: FULL_CIRCUIT,
  grade: gradeFullCircuit,
});
