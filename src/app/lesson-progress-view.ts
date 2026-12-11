/**
 * The stored progress in plain words (M9 T4, S4, S6): what the lesson menu shows about the
 * attempts behind each lesson and the summary above the list.
 *
 * Pure and DOM-free on purpose. The menu (`lesson-menu.ts`) only places these strings after the
 * lesson's title, so every sentence the pilot reads about his progress is pinned by a test that
 * needs no browser — no element, no event, no clock. Nothing here grades, re-reads a threshold or
 * invents a measure: a number shown here is one the stored record already holds, and the raw
 * measures stay in the debrief, where the pilot reads them beside the criterion they belong to.
 *
 * The summary counts the passes stored in the record out of the **graded** lessons of the arc the
 * menu is showing: the total is derived from the registry, never assumed to be five.
 */
import type { LessonArc } from '../lessons/arc';
import {
  isEarlierCriteria,
  type AttemptSummary,
  type LessonProgress,
  type ProgressRecord,
} from '../persistence/progress';

/** The marker a pass approved under criteria older than the ones in force now carries (S6, Q4). */
export const EARLIER_CRITERIA_MARKER = 'con criterios anteriores';

/** The stored entry of one lesson, or undefined when the pilot has never attempted it. */
export function lessonProgressOf(progress: ProgressRecord, lessonId: string): LessonProgress | undefined {
  return progress.lessons.find((entry) => entry.lessonId === lessonId);
}

/** The best attempt in words: a pass is a pass, and a fail says how many criteria it met of how many. */
function bestLine(best: AttemptSummary): string {
  if (best.passed) return 'Mejor intento: aprobado';
  const met = best.criteria.filter(({ passed }) => passed).length;
  return `Mejor intento: ${met} de ${best.criteria.length} criterios cumplidos`;
}

/**
 * What the menu adds under one lesson's title: the attempt count once there is one, and the best
 * result in words. A lesson with no stored attempt adds nothing at all.
 */
export function progressLines(lesson: LessonProgress | undefined): readonly string[] {
  if (lesson === undefined || lesson.attempts === 0) return [];
  const lines = [`Intentos: ${lesson.attempts}`];
  // The record always keeps a best attempt beside a non-zero count; an entry without one is still
  // shown honestly as its attempts alone rather than as a made-up result.
  if (lesson.best !== null) lines.push(bestLine(lesson.best));
  return lines;
}

/**
 * The marker a passed lesson shows beside its status when the criteria changed after it was
 * approved (S6, Q4), or null when there is nothing to say. The pass itself stays a pass.
 */
export function earlierCriteriaMarker(
  lesson: LessonProgress | undefined, currentRevision: number,
): string | null {
  return lesson !== undefined && isEarlierCriteria(lesson, currentRevision) ? EARLIER_CRITERIA_MARKER : null;
}

/** The line above the lesson list: the stored passes out of the graded lessons of this arc (S4). */
export function progressSummary(progress: ProgressRecord, arc: LessonArc): string {
  const graded = arc.lessons.filter(({ graded: gradeable }) => gradeable);
  const passed = graded.filter(({ id }) => lessonProgressOf(progress, id)?.passed === true).length;
  return `${passed} de ${graded.length} lecciones aprobadas`;
}
