import type { TelemetryFrame } from '../sim/telemetry';
import definition from '../data/lessons/controlled-takeoff.json' with { type: 'json' };
import type { Lesson, LessonAttemptContext } from './lesson';

export const CONTROLLED_TAKEOFF = Object.freeze({
  ...definition,
  requirements: Object.freeze(definition.requirements),
  sampling: Object.freeze(definition.sampling),
  diagnosisRuleIds: Object.freeze(definition.diagnosisRuleIds),
  criteria: Object.freeze({
    runway: Object.freeze(definition.criteria.runway),
    climb: Object.freeze(definition.criteria.climb),
  }),
});

/** NED position and velocity (SI), on the simulation clock. Full frames also work. */
export type TakeoffSample = Pick<TelemetryFrame, 'time' | 'position' | 'velocity'>;

/** Caller must hold these conditions throughout the attempt, not just at grading time. */
export type TakeoffAttemptContext = LessonAttemptContext;

export interface RunwayVerdict {
  readonly passed: boolean;
  readonly startedOnRunway: boolean;
  readonly withinStripLength: boolean;
  readonly advanceM: number;
  readonly maxOffsetM: number;
  readonly maxTrackErrorDeg: number | null;
  readonly liftOffTimeSeconds: number | null;
}

export interface ClimbVerdict {
  readonly passed: boolean;
  readonly peakHeightM: number;
  readonly sustainedSeconds: number;
}

export interface ControlledTakeoffReport {
  readonly passed: boolean;
  readonly invalidReason: 'telemetry' | 'conditions' | 'crashed' | null;
  /** Null only when no valid telemetry attempt can be scored. */
  readonly runway: RunwayVerdict | null;
  readonly climb: ClimbVerdict | null;
}

function validTimeline(samples: readonly TakeoffSample[]): boolean {
  if (samples[0]?.time !== 0) return false;
  let previous: number | undefined;
  for (const { time, position: p, velocity: v } of samples) {
    if (![time, p.x, p.y, p.z, v.x, v.y, v.z].every(Number.isFinite)) return false;
    if (previous !== undefined && (time <= previous || time - previous > CONTROLLED_TAKEOFF.sampling.maxGapSeconds)) {
      return false;
    }
    previous = time;
  }
  return true;
}

function runwayTracking(samples: readonly TakeoffSample[], start: TakeoffSample): RunwayVerdict {
  const rule = CONTROLLED_TAKEOFF.criteria.runway;
  const withinLength = (x: number) => x >= rule.nearXM && x <= rule.farXM;
  const startedOnRunway = withinLength(start.position.x) && Math.abs(start.position.y) <= rule.maxOffsetM
    && -start.position.z >= rule.minStartHeightM && -start.position.z <= rule.maxStartHeightM
    && Math.hypot(start.velocity.x, start.velocity.y, start.velocity.z) <= rule.maxStartSpeedMs;
  let withinStripLength = true;
  let advanceM = 0;
  let maxOffsetM = 0;
  let maxTrackErrorDeg: number | null = null;
  let liftOffTimeSeconds: number | null = null;
  for (const { time, position, velocity } of samples) {
    withinStripLength &&= withinLength(position.x);
    advanceM = position.x - start.position.x;
    maxOffsetM = Math.max(maxOffsetM, Math.abs(position.y));
    if (Math.hypot(velocity.x, velocity.y) >= rule.trackCheckSpeedMs) {
      const trackError = Math.abs(Math.atan2(velocity.y, velocity.x)) * 180 / Math.PI;
      maxTrackErrorDeg = Math.max(maxTrackErrorDeg ?? 0, trackError);
    }
    // Position is recorded; wheel clearance is not. A rise from the starting
    // pose separates the two scored phases without treating a bounce as a pass.
    if (start.position.z - position.z >= rule.liftOffRiseM) {
      liftOffTimeSeconds = time;
      break;
    }
  }
  return {
    passed: startedOnRunway && withinStripLength && advanceM >= rule.minAdvanceM && maxOffsetM <= rule.maxOffsetM
      && maxTrackErrorDeg !== null && maxTrackErrorDeg <= rule.maxTrackErrorDeg,
    startedOnRunway, withinStripLength, advanceM, maxOffsetM, maxTrackErrorDeg, liftOffTimeSeconds,
  };
}

function establishedClimb(
  samples: readonly TakeoffSample[], start: TakeoffSample, liftOffTimeSeconds: number | null,
): ClimbVerdict {
  const rule = CONTROLLED_TAKEOFF.criteria.climb;
  let peakHeightM = -start.position.z;
  let sustainedSeconds = 0;
  let windowStart: number | undefined;
  for (const { time, position, velocity } of samples) {
    const height = -position.z;
    peakHeightM = Math.max(peakHeightM, height);
    if (liftOffTimeSeconds !== null && time >= liftOffTimeSeconds
      && height >= rule.minHeightM && -velocity.z >= rule.minRateMs) {
      windowStart ??= time;
      sustainedSeconds = Math.max(sustainedSeconds, time - windowStart);
    } else {
      windowStart = undefined;
    }
  }
  return { passed: sustainedSeconds + 1e-9 >= rule.minDurationSeconds, peakHeightM, sustainedSeconds };
}

/** Grade one attempt, starting at t=0 and ending at submission or crash.
 * Feed distinct consecutive frames, not the rolling diagnostic ring snapshot.
 * This function neither records passes nor retains or mutates the caller's data.
 */
export function gradeControlledTakeoff(
  samples: readonly TakeoffSample[], context: TakeoffAttemptContext,
): ControlledTakeoffReport {
  const start = samples[0];
  if (start === undefined || !validTimeline(samples)) {
    return { passed: false, invalidReason: 'telemetry', runway: null, climb: null };
  }
  const required = CONTROLLED_TAKEOFF.requirements;
  const validConditions = context.aircraftId === required.aircraftId && context.configurationId === required.configurationId
    && context.windOn === required.windOn && context.cameraMode === required.cameraMode;
  const invalidReason = !validConditions ? 'conditions' : context.crashed ? 'crashed' : null;
  const runway = runwayTracking(samples, start);
  const climb = establishedClimb(samples, start, runway.liftOffTimeSeconds);
  return { passed: invalidReason === null && runway.passed && climb.passed, invalidReason, runway, climb };
}

/** Lesson 1 through the generic contract (`lesson.ts`); grading is exactly `gradeControlledTakeoff`. */
export const CONTROLLED_TAKEOFF_LESSON: Lesson<ControlledTakeoffReport> = Object.freeze({
  id: CONTROLLED_TAKEOFF.id,
  title: CONTROLLED_TAKEOFF.title,
  definition: CONTROLLED_TAKEOFF,
  grade: gradeControlledTakeoff,
});
