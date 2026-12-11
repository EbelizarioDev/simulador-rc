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

/**
 * Where a lesson that starts in the air places the airframe: the geometric placement `StartPlacement`
 * (`./measures`) carries, plus the one thing the *start* has that the placement's tolerance does not —
 * the throttle the aircraft begins at.
 *
 * It is optional, and absent means closed: lessons 3 and 4 declare a placement and no throttle and
 * begin exactly as they always have (lever at 0, motor making no thrust). A lesson that declares it
 * begins with the lever there and the motor already at the thrust that lever commands at the start
 * speed, so it does not have to find its cruise power while the pilot watches.
 */
export interface LessonStartPlacement extends StartPlacement {
  /** The throttle the aircraft starts at, 0..1. Absent means closed (0). */
  readonly throttle?: number;
}

/** What is shown before the flight, and the rules the grade follows. */
export interface LessonDefinition {
  readonly id: string;
  readonly title: string;
  readonly goal: string;
  readonly briefing: string;
  readonly provisional: boolean;
  /**
   * The criteria revision of this definition (M9, S6): a positive integer that changes
   * whenever the criteria a pass was approved under change. A stored pass keeps the
   * revision it was earned under, so a later change never invalidates it; it is shown
   * as "con criterios anteriores" instead. The first definition of every lesson is 1.
   */
  readonly revision: number;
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
  /**
   * Where the attempt starts in the air; absent for the lessons that start on the strip (1 and 5).
   * Its optional `throttle` is the only flight control a lesson sets for the pilot at t = 0.
   */
  readonly start?: LessonStartPlacement;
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
