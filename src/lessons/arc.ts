/**
 * The lesson arc: the five lessons in order, and the rules that walk them (M7, S1–S3).
 *
 * - Lesson N+1 is locked until lesson N has been passed.
 * - A pass is only recorded for an attempt flown in the default configuration with
 *   the Ranger: any other configuration, or the PA-18, is refused before grading
 *   (S2, `docs/plan.md` §1). Practice mode is where those are flown.
 * - Pass state lives in the `LessonArc` instance only. Nothing is persisted; durable
 *   storage belongs to M9, and a new page session starts a new arc.
 *
 * Practice mode is not part of the ordering: it is unlocked from the start with all
 * eight configurations (S1). This module only states that; the viewer wires it in `src/app/lesson-session.ts`
 * and `src/app/lesson-menu.ts` (M7 T3).
 */
import { CONFIGURATIONS, DEFAULT_CONFIGURATION_ID } from '../data/config';
import { RANGER_ID } from '../data/aircraft/registry';
import { APPROACH_AND_LANDING_LESSON } from './approach-and-landing';
import { CONTROLLED_TAKEOFF_LESSON } from './controlled-takeoff';
import { COORDINATED_TURN_LESSON } from './coordinated-turn';
import { FULL_CIRCUIT_LESSON } from './full-circuit';
import { STRAIGHT_AND_LEVEL_LESSON } from './straight-and-level';
import type { Lesson, LessonAttemptContext, LessonReport, LessonSample } from './lesson';

/** An entry that holds its place in the order but has no grader (the registry has none left; a custom arc may). */
export interface DeclaredLesson {
  readonly id: string;
  readonly title: string;
}

/** An arc entry is a gradeable lesson or a declared one; only gradeable ones can be passed. */
export type ArcEntry = Lesson | DeclaredLesson;

/** The arc in the owner-approved order (S3): all five lessons have a grader. */
export const LESSON_REGISTRY: readonly ArcEntry[] = Object.freeze([
  CONTROLLED_TAKEOFF_LESSON,
  STRAIGHT_AND_LEVEL_LESSON,
  COORDINATED_TURN_LESSON,
  APPROACH_AND_LANDING_LESSON,
  FULL_CIRCUIT_LESSON,
]);

/** What a lesson attempt must be flown with for a pass to count (S2). */
export const ARC_REQUIREMENTS = Object.freeze({ aircraftId: RANGER_ID, configurationId: DEFAULT_CONFIGURATION_ID });

/** Practice mode: open from the start, keeps the selector with every configuration (S1). */
export const PRACTICE_MODE = Object.freeze({
  unlocked: true as const,
  configurationIds: Object.freeze(CONFIGURATIONS.map(({ id }) => id)),
});

export type LessonStatus = 'locked' | 'unlocked' | 'passed';

export interface ArcLessonView {
  readonly id: string;
  readonly title: string;
  /** 1-based position in the arc. */
  readonly order: number;
  readonly status: LessonStatus;
  /** False for a declared lesson that has no grader yet. */
  readonly graded: boolean;
}

export type SubmitReason = 'passed' | 'not-passed' | 'locked' | 'non-default-configuration' | 'ungraded' | 'unknown-lesson';

export interface SubmitOutcome {
  /** True only when this submission is a pass recorded for the session. */
  readonly recorded: boolean;
  readonly reason: SubmitReason;
  /** The grader's report; null when the attempt was refused before grading. */
  readonly report: LessonReport | null;
}

const isGraded = (entry: ArcEntry): entry is Lesson => 'grade' in entry;

/** Session-only progression through an ordered list of lessons. */
export class LessonArc {
  private readonly passed = new Set<string>();

  constructor(private readonly entries: readonly ArcEntry[] = LESSON_REGISTRY) {}

  get practice(): typeof PRACTICE_MODE { return PRACTICE_MODE; }

  get lessons(): readonly ArcLessonView[] {
    return this.entries.map((entry, index) => ({
      id: entry.id, title: entry.title, order: index + 1,
      status: this.statusAt(index), graded: isGraded(entry),
    }));
  }

  /** The first lesson not yet passed, or null once the whole arc is passed. */
  get nextLessonId(): string | null {
    return this.entries.find(({ id }) => !this.passed.has(id))?.id ?? null;
  }

  get completed(): boolean { return this.nextLessonId === null; }

  isPassed(id: string): boolean { return this.passed.has(id); }

  isUnlocked(id: string): boolean {
    const index = this.entries.findIndex((entry) => entry.id === id);
    return index >= 0 && this.statusAt(index) !== 'locked';
  }

  /**
   * Grade one attempt from its recorded telemetry and record the pass if it earns one.
   * Refusals happen before grading, in this order: unknown, locked, non-default
   * configuration, ungraded. A refused or failed attempt leaves pass state unchanged,
   * and a failed re-flight never removes an earlier pass.
   */
  submit(id: string, samples: readonly LessonSample[], context: LessonAttemptContext): SubmitOutcome {
    const index = this.entries.findIndex((entry) => entry.id === id);
    const entry = this.entries[index];
    if (entry === undefined) return { recorded: false, reason: 'unknown-lesson', report: null };
    if (this.statusAt(index) === 'locked') return { recorded: false, reason: 'locked', report: null };
    if (context.aircraftId !== ARC_REQUIREMENTS.aircraftId || context.configurationId !== ARC_REQUIREMENTS.configurationId) {
      return { recorded: false, reason: 'non-default-configuration', report: null };
    }
    if (!isGraded(entry)) return { recorded: false, reason: 'ungraded', report: null };
    const report = entry.grade(samples, context);
    if (!report.passed) return { recorded: false, reason: 'not-passed', report };
    this.passed.add(id);
    return { recorded: true, reason: 'passed', report };
  }

  private statusAt(index: number): LessonStatus {
    const entry = this.entries[index];
    if (entry !== undefined && this.passed.has(entry.id)) return 'passed';
    const previous = this.entries[index - 1];
    return previous === undefined || this.passed.has(previous.id) ? 'unlocked' : 'locked';
  }
}
