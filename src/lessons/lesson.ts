/**
 * The generic lesson contract (M6 contract, generalised for the M7 arc).
 *
 * A lesson is a pure definition plus a pure grader: criteria are shown before the
 * flight from the definition, and the grade is computed from recorded telemetry
 * only, never from the viewer. Graders neither record passes nor retain or mutate
 * the caller's data; recording a pass is the arc's job (`arc.ts`).
 */
import type { TelemetryFrame } from '../sim/telemetry';
import type { StartPlacement } from './measures';

/** One recorded sample. A grader may read only the fields it needs (it accepts a narrower pick). */
export type LessonSample = TelemetryFrame;

/** Conditions every lesson fixes for its attempt. */
export interface LessonRequirements {
  readonly aircraftId: string;
  readonly configurationId: string;
  readonly windOn: boolean;
  readonly cameraMode: string;
}

/** Caller must hold these conditions throughout the attempt, not just at grading time. */
export interface LessonAttemptContext extends LessonRequirements {
  readonly crashed: boolean;
}

/** What is shown before the flight, and the rules the grade follows. */
export interface LessonDefinition {
  readonly id: string;
  readonly title: string;
  readonly goal: string;
  readonly briefing: string;
  readonly provisional: boolean;
  readonly requirements: LessonRequirements;
  /** How criteria combine; lesson 1 declares "all" in its JSON, which widens to string. */
  readonly passCondition: string;
  /**
   * The diagnosis rules this lesson asks for, by id (`src/diagnosis/rules.ts`); the debrief explains
   * the attempt with these and nothing else. Empty means no explanations, and an id no rule declares
   * throws when the diagnosis runs, so a typo can never silently drop an explanation.
   */
  readonly diagnosisRuleIds: readonly string[];
  /** The recorded timeline may not skip more than this between samples (also what the viewer watches live). */
  readonly sampling: { readonly maxGapSeconds: number };
  /** Where the attempt starts in the air; absent for the lessons that start on the strip (1 and 5). */
  readonly start?: StartPlacement;
  /** Ground contact constants of the landing lessons (4 and 5). */
  readonly measurement?: { readonly restHeightM: number; readonly contactHeightM: number };
  /** The criteria shown before flight and the thresholds the grader reads, keyed by phase. */
  readonly criteria: Readonly<Record<string, unknown>>;
}

export type LessonInvalidReason = 'telemetry' | 'conditions' | 'crashed';

/** The part of every lesson report the arc relies on; each lesson adds its own per-phase verdicts. */
export interface LessonReport {
  readonly passed: boolean;
  readonly invalidReason: LessonInvalidReason | null;
}

/** A lesson that can be graded. */
export interface Lesson<R extends LessonReport = LessonReport> {
  readonly id: string;
  readonly title: string;
  readonly definition: LessonDefinition;
  grade(samples: readonly LessonSample[], context: LessonAttemptContext): R;
}
