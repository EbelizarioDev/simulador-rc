/** The progress texts of the lesson menu (M9 T4, S4, S6): pure strings, one case per thing the pilot sees. */
import { describe, expect, it } from 'vitest';
import {
  earlierCriteriaMarker,
  lessonProgressOf,
  progressLines,
  progressSummary,
} from '../../src/app/lesson-progress-view';
import { LessonArc } from '../../src/lessons/arc';
import { CONTROLLED_TAKEOFF_LESSON } from '../../src/lessons/controlled-takeoff';
import {
  EMPTY_PROGRESS,
  recordAttempt,
  type AttemptSummary,
  type CriterionSummary,
  type LessonProgress,
  type ProgressRecord,
} from '../../src/persistence/progress';

const criterion = (id: string, passed: boolean): CriterionSummary => ({ id, passed, measures: {} });

const attempt = (passed: boolean, criteria: readonly CriterionSummary[], revision = 1): AttemptSummary =>
  ({ revision, passed, criteria });

/** One stored lesson entry, with the invariants the record keeps (a pass carries a passing best attempt). */
const stored = (overrides: Partial<LessonProgress> & Pick<LessonProgress, 'lessonId'>): LessonProgress =>
  ({ attempts: 1, passed: false, passedAtRevision: null, best: null, ...overrides });

const recordOf = (...lessons: readonly LessonProgress[]): ProgressRecord => ({ schemaVersion: 1, lessons });

const TWO_CRITERIA = [criterion('runway', true), criterion('climb', false)] as const;

const failingBest = (): AttemptSummary => attempt(false, TWO_CRITERIA);
const passingBest = (): AttemptSummary => attempt(true, [criterion('runway', true), criterion('climb', true)]);

describe('the progress lines under a lesson', () => {
  it('shows nothing for a lesson with no stored attempt', () => {
    expect(progressLines(undefined)).toEqual([]);
    expect(progressLines(stored({ lessonId: 'controlled-takeoff', attempts: 0 }))).toEqual([]);
  });

  it('counts the attempts and spells out a failing best result in criteria, never in measures', () => {
    const lesson = stored({ lessonId: 'controlled-takeoff', attempts: 3, best: failingBest() });
    expect(progressLines(lesson)).toEqual(['Intentos: 3', 'Mejor intento: 1 de 2 criterios cumplidos']);
  });

  it('says a passed best attempt in words', () => {
    const lesson = stored({
      lessonId: 'controlled-takeoff', attempts: 2, passed: true, passedAtRevision: 1, best: passingBest(),
    });
    expect(progressLines(lesson)).toEqual(['Intentos: 2', 'Mejor intento: aprobado']);
  });

  it('still counts the attempts of an entry whose best attempt is missing', () => {
    // The record never stores this (an attempt always leaves a best), but the view must not throw on it.
    expect(progressLines(stored({ lessonId: 'controlled-takeoff', attempts: 1, best: null }))).toEqual(['Intentos: 1']);
  });
});

describe('the earlier-criteria marker', () => {
  it('marks a pass approved under criteria older than the ones in force now', () => {
    const lesson = stored({
      lessonId: 'straight-and-level', attempts: 1, passed: true, passedAtRevision: 1, best: passingBest(),
    });
    expect(earlierCriteriaMarker(lesson, 2)).toBe('con criterios anteriores');
  });

  it('marks nothing when the pass follows the current revision, and nothing on a failing or absent entry', () => {
    const passedNow = stored({
      lessonId: 'straight-and-level', attempts: 1, passed: true, passedAtRevision: 2, best: passingBest(),
    });
    expect(earlierCriteriaMarker(passedNow, 2)).toBeNull();
    expect(earlierCriteriaMarker(stored({ lessonId: 'straight-and-level', best: failingBest() }), 2)).toBeNull();
    expect(earlierCriteriaMarker(undefined, 2)).toBeNull();
  });
});

describe('the summary above the lesson list', () => {
  it('counts the stored passes out of the graded lessons of the arc', () => {
    expect(progressSummary(EMPTY_PROGRESS, new LessonArc())).toBe('0 de 5 lecciones aprobadas');
  });

  it('counts one stored pass', () => {
    const arc = new LessonArc();
    const progress = recordAttempt(EMPTY_PROGRESS, 'controlled-takeoff', passingBest());
    expect(progressSummary(progress, arc)).toBe('1 de 5 lecciones aprobadas');
  });

  it('counts the whole arc when every lesson is passed', () => {
    const arc = new LessonArc();
    const progress = arc.lessons.reduce(
      (record, { id }) => recordAttempt(record, id, passingBest()),
      EMPTY_PROGRESS,
    );
    expect(progressSummary(progress, arc)).toBe('5 de 5 lecciones aprobadas');
  });

  it('derives the total from the graded lessons of the arc, not from a fixed five', () => {
    const arc = new LessonArc([{ id: 'declared-only', title: 'Lección sin calificador' }, CONTROLLED_TAKEOFF_LESSON]);
    expect(progressSummary(EMPTY_PROGRESS, arc)).toBe('0 de 1 lecciones aprobadas');
  });
});

describe('the stored entry of one lesson', () => {
  it('finds the lesson progress by id and nothing for an unattempted lesson', () => {
    const lesson = stored({ lessonId: 'controlled-takeoff', attempts: 1, best: failingBest() });
    const progress = recordOf(lesson);
    expect(lessonProgressOf(progress, 'controlled-takeoff')).toBe(lesson);
    expect(lessonProgressOf(progress, 'full-circuit')).toBeUndefined();
    expect(lessonProgressOf(EMPTY_PROGRESS, 'controlled-takeoff')).toBeUndefined();
  });
});
