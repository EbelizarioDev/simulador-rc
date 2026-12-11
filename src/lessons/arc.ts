/**
 * The lesson arc: the five lessons in order, and the rules that walk them (M7, S1–S3).
 *
 * - Lesson N+1 is locked until lesson N has been passed.
 * - A pass is only recorded for an attempt flown in the default configuration with
 *   the Ranger: any other configuration, or the PA-18, is refused before grading
 *   (S2, `docs/plan.md` §1). Practice mode is where those are flown.
 * - Pass state lives in the `LessonArc` instance only. A page session starts a new arc; the ways a pass
 *   enters it without a grade are `restore`, which hydrates the arc from the progress a previous page
 *   stored (M9, T3), and `replace`, which makes the arc hold exactly the passes of an imported file
 *   (M9, T5). What the pass was earned under is not the arc's business: the stored record keeps the
 *   criteria revision (M9, S6), and a stored pass opens the next lesson whatever that revision says.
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

  /**
   * Hydrate the arc from stored progress (M9, T3): the lessons a stored record says are passed
   * become passed here, so the lessons after them unlock before the page has flown anything.
   *
   * It hydrates and never grades. A pass that was not stored still has to be earned through
   * `submit`, with every rule that submission follows (the default configuration included), so this
   * is no way to open a lesson that has not been flown. Only an entry of this arc that has a grader
   * can be restored; an id the arc does not hold, or a declared entry with no grader, is refused
   * and changes nothing. Returns the ids it refused, in the order they were given.
   *
   * A stored pass is restored as it is, including one approved under criteria that have changed
   * since (owner decision Q4): the revision it was earned under stays in the stored record, and
   * the following lesson opens exactly as it does after a fresh pass.
   */
  restore(passedIds: readonly string[]): readonly string[] {
    const refused: string[] = [];
    for (const id of passedIds) {
      const entry = this.entries.find((candidate) => candidate.id === id);
      if (entry === undefined || !isGraded(entry)) {
        refused.push(id);
        continue;
      }
      this.passed.add(id);
    }
    return refused;
  }

  /**
   * Make the arc hold exactly the passes an imported record holds (M9, T5, S5).
   *
   * An import REPLACES the progress, so the arc must stop claiming a pass the file does not hold;
   * `restore` alone could only ever add. Every restored or freshly recorded pass is cleared first and
   * then the given ids are restored with `restore`'s own refusals — an id this arc does not hold, or a
   * declared entry with no grader, is ignored and returned. It hydrates and never grades, exactly like
   * `restore`: the rules for earning a new pass (the default configuration included) are untouched, and
   * a lesson whose predecessor is not passed stays locked.
   */
  replace(passedIds: readonly string[]): readonly string[] {
    this.passed.clear();
    return this.restore(passedIds);
  }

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
