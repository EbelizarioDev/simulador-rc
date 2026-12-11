/**
 * The local progress model of M9 (S2, S3, S6, S7): what a lesson attempt leaves behind,
 * and the JSON file a pilot exports and imports in another browser.
 *
 * Everything here is pure: no DOM, no IndexedDB, no clock, no randomness, no network.
 * Attempts arrive already graded (`summarizeReport` turns a `LessonReport` into the
 * stored summary), so this module neither grades nor re-reads lesson thresholds. The
 * durable store (`ProgressStore`, T2) and the viewer (T3/T4/T5) are built on top of it.
 *
 * What is stored is one entry per attempted lesson: how many attempts it took, whether
 * it was ever passed, the criteria revision of the FIRST pass (a later criteria change
 * never invalidates it; S6) and the best attempt with its measures. Device calibration
 * and the pilot's preferences are deliberately not part of the record (S3).
 *
 * Import is strict (S5, S7): a malformed or unsupported file is rejected with a short
 * Spanish reason before anything stored is touched, and `parseProgress` never throws.
 */
import { LESSON_REGISTRY } from '../lessons/arc';
import type { LessonReport } from '../lessons/lesson';

/** The schema version written into every export; a newer file is rejected, never guessed. */
export const PROGRESS_SCHEMA_VERSION = 1;

/** The tag that makes an imported file recognisably ours. */
export const PROGRESS_FORMAT = 'simulador-rc-progress';

/** An import larger than this is refused before it is parsed (S7). */
export const MAX_PROGRESS_LENGTH = 256 * 1024;

/** One graded criterion of an attempt: the grader's verdict plus the numbers it measured. */
export interface CriterionSummary {
  readonly id: string;
  readonly passed: boolean;
  /** Every finite numeric field of the criterion's verdict, by the verdict's field name. */
  readonly measures: Readonly<Record<string, number>>;
}

/** The attempt that gets stored: enough for the menu to show the best result (S4). */
export interface AttemptSummary {
  /** The criteria revision the attempt was graded under (`LessonDefinition.revision`). */
  readonly revision: number;
  readonly passed: boolean;
  readonly criteria: readonly CriterionSummary[];
}

/** What is known about one attempted lesson. */
export interface LessonProgress {
  readonly lessonId: string;
  readonly attempts: number;
  /** Once true it stays true: a later failing flight never withdraws a pass (S3). */
  readonly passed: boolean;
  /** The criteria revision of the first passing attempt; null until the lesson is passed (S6). */
  readonly passedAtRevision: number | null;
  /** The best attempt flown so far; null only when there is no attempt, which the record never stores. */
  readonly best: AttemptSummary | null;
}

/** The whole record: the attempted lessons of the arc, in the registry's order. */
export interface ProgressRecord {
  readonly schemaVersion: 1;
  readonly lessons: readonly LessonProgress[];
}

/** The record of a pilot who has not flown yet. */
export const EMPTY_PROGRESS: ProgressRecord = Object.freeze({
  schemaVersion: PROGRESS_SCHEMA_VERSION,
  lessons: Object.freeze([] as readonly LessonProgress[]),
});

/** The arc's order, which the record follows and an import is checked against. */
const ARC_ORDER: readonly string[] = Object.freeze(LESSON_REGISTRY.map(({ id }) => id));

const arcIndex = (lessonId: string): number => ARC_ORDER.indexOf(lessonId);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const finiteNumbers = (value: Record<string, unknown>): Readonly<Record<string, number>> => {
  const measures: Record<string, number> = {};
  for (const [key, field] of Object.entries(value)) {
    if (typeof field === 'number' && Number.isFinite(field)) measures[key] = field;
  }
  return Object.freeze(measures);
};

/**
 * Turn a lesson's report into the attempt that gets stored (S3).
 *
 * The summary is generic: every field of the report that is a criterion verdict (a
 * non-null object carrying a boolean `passed`) becomes one criterion, named after its
 * field; `null` criteria are not measured and are skipped; of each verdict only its
 * finite numeric fields survive as measures, so flags and text are never stored.
 */
export function summarizeReport(report: LessonReport, revision: number): AttemptSummary {
  const criteria: CriterionSummary[] = [];
  for (const [id, verdict] of Object.entries(report as unknown as Record<string, unknown>)) {
    if (!isRecord(verdict)) continue;
    const { passed } = verdict;
    if (typeof passed !== 'boolean') continue;
    criteria.push({ id, passed, measures: finiteNumbers(verdict) });
  }
  return { revision, passed: report.passed, criteria };
}

const criteriaPassed = (attempt: AttemptSummary): number => attempt.criteria.filter(({ passed }) => passed).length;

/** Passing beats failing; between the same outcome more criteria passed wins; a tie keeps the earlier attempt. */
function betterAttempt(current: AttemptSummary | null, candidate: AttemptSummary): AttemptSummary {
  if (current === null) return candidate;
  if (candidate.passed !== current.passed) return candidate.passed ? candidate : current;
  return criteriaPassed(candidate) > criteriaPassed(current) ? candidate : current;
}

/**
 * Merge one graded attempt into the record (S3, S6). Pure: the record and the summary
 * handed in are left untouched, and a new record is returned.
 *
 * The attempt count grows by one, a pass is recorded forever with the revision of the
 * first passing attempt, and `best` follows `betterAttempt`. Lessons stay in the arc's
 * order, so the record reads like the lesson menu.
 */
export function recordAttempt(
  progress: ProgressRecord, lessonId: string, summary: AttemptSummary,
): ProgressRecord {
  const order = arcIndex(lessonId);
  if (order < 0) throw new Error(`Unknown lesson "${lessonId}": the progress record only holds lessons of the arc.`);
  const current = progress.lessons.find((entry) => entry.lessonId === lessonId);
  const passedBefore = current?.passed === true;
  const entry: LessonProgress = Object.freeze({
    lessonId,
    attempts: (current?.attempts ?? 0) + 1,
    passed: passedBefore || summary.passed,
    passedAtRevision: passedBefore ? current.passedAtRevision : summary.passed ? summary.revision : null,
    best: betterAttempt(current?.best ?? null, summary),
  });
  const lessons = [...progress.lessons.filter((other) => other.lessonId !== lessonId), entry]
    .sort((left, right) => arcIndex(left.lessonId) - arcIndex(right.lessonId));
  return Object.freeze({ schemaVersion: PROGRESS_SCHEMA_VERSION, lessons: Object.freeze(lessons) });
}

const sortedMeasures = (measures: Readonly<Record<string, number>>): Record<string, number> => {
  const sorted: Record<string, number> = {};
  for (const key of Object.keys(measures).sort()) sorted[key] = measures[key]!;
  return sorted;
};

const exportedAttempt = (attempt: AttemptSummary): Record<string, unknown> => ({
  revision: attempt.revision,
  passed: attempt.passed,
  criteria: attempt.criteria.map(({ id, passed, measures }) => ({ id, passed, measures: sortedMeasures(measures) })),
});

const exportedLesson = (lesson: LessonProgress): Record<string, unknown> => ({
  lessonId: lesson.lessonId,
  attempts: lesson.attempts,
  passed: lesson.passed,
  passedAtRevision: lesson.passedAtRevision,
  best: lesson.best === null ? null : exportedAttempt(lesson.best),
});

/**
 * The export file (S2, S7): 2-space indented JSON, a trailing newline and a fixed key
 * order, so two browsers holding the same progress write byte-identical files.
 */
export function serializeProgress(progress: ProgressRecord): string {
  const exported = {
    format: PROGRESS_FORMAT,
    schemaVersion: PROGRESS_SCHEMA_VERSION,
    lessons: progress.lessons.map(exportedLesson),
  };
  return `${JSON.stringify(exported, null, 2)}\n`;
}

/** Every reason an import can be refused with, as the pilot reads it. */
const REASONS = Object.freeze({
  tooLarge: 'El archivo es demasiado grande.',
  notJson: 'El archivo no contiene un JSON válido.',
  format: 'El archivo no es un progreso de Simulador-RC.',
  version: 'La versión de este archivo no es compatible.',
  lesson: 'El archivo menciona una lección desconocida.',
  duplicate: 'El archivo repite una lección.',
  order: 'Las lecciones del archivo no están en el orden del recorrido.',
  attempts: 'El número de intentos de una lección no es válido.',
  passRevision: 'Una lección aprobada no guarda la revisión de sus criterios.',
  revision: 'La revisión de los criterios no es válida.',
  measures: 'El archivo contiene una medida que no es un número válido.',
  extra: 'El archivo tiene datos que no reconocemos.',
  inconsistent: 'El mejor intento no concuerda con el resto de la lección.',
} as const);

export interface ProgressParseSuccess {
  readonly ok: true;
  readonly progress: ProgressRecord;
}

export interface ProgressParseFailure {
  readonly ok: false;
  readonly reason: string;
}

export type ProgressParseResult = ProgressParseSuccess | ProgressParseFailure;

type Rejection = { readonly ok: false; readonly reason: string };
type AttemptResult = { readonly ok: true; readonly attempt: AttemptSummary } | Rejection;
type CriterionResult = { readonly ok: true; readonly criterion: CriterionSummary } | Rejection;
type LessonResult = { readonly ok: true; readonly lesson: LessonProgress } | Rejection;

const reject = (reason: string): Rejection => ({ ok: false, reason });

const hasUnknownProperties = (value: Record<string, unknown>, allowed: readonly string[]): boolean =>
  Object.keys(value).some((key) => !allowed.includes(key));

const isPositiveInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1;

function parseCriterion(raw: unknown): CriterionResult {
  if (!isRecord(raw)) return reject(REASONS.format);
  if (hasUnknownProperties(raw, ['id', 'passed', 'measures'])) return reject(REASONS.extra);
  const { id, passed, measures } = raw;
  if (typeof id !== 'string' || id === '') return reject(REASONS.format);
  if (typeof passed !== 'boolean') return reject(REASONS.format);
  if (!isRecord(measures)) return reject(REASONS.format);
  for (const value of Object.values(measures)) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return reject(REASONS.measures);
  }
  return { ok: true, criterion: { id, passed, measures: Object.freeze({ ...(measures as Record<string, number>) }) } };
}

function parseAttempt(raw: unknown): AttemptResult {
  if (!isRecord(raw)) return reject(REASONS.format);
  if (hasUnknownProperties(raw, ['revision', 'passed', 'criteria'])) return reject(REASONS.extra);
  const { revision, passed, criteria } = raw;
  if (!isPositiveInteger(revision)) return reject(REASONS.revision);
  if (typeof passed !== 'boolean') return reject(REASONS.format);
  if (!Array.isArray(criteria)) return reject(REASONS.format);
  const parsed: CriterionSummary[] = [];
  for (const rawCriterion of criteria) {
    const criterion = parseCriterion(rawCriterion);
    if (!criterion.ok) return criterion;
    parsed.push(criterion.criterion);
  }
  return { ok: true, attempt: { revision, passed, criteria: Object.freeze(parsed) } };
}

function parseLesson(raw: unknown): LessonResult {
  if (!isRecord(raw)) return reject(REASONS.format);
  if (hasUnknownProperties(raw, ['lessonId', 'attempts', 'passed', 'passedAtRevision', 'best'])) return reject(REASONS.extra);
  const { lessonId, attempts, passed, passedAtRevision, best } = raw;
  if (typeof lessonId !== 'string' || arcIndex(lessonId) < 0) return reject(REASONS.lesson);
  if (typeof attempts !== 'number' || !Number.isInteger(attempts) || attempts < 0) return reject(REASONS.attempts);
  if (typeof passed !== 'boolean') return reject(REASONS.format);
  if (passed) {
    if (passedAtRevision === null) return reject(REASONS.passRevision);
    if (!isPositiveInteger(passedAtRevision)) return reject(REASONS.revision);
  } else if (passedAtRevision !== null) {
    return reject(REASONS.revision);
  }
  if (attempts === 0 ? best !== null : best === null) return reject(REASONS.inconsistent);
  let parsedBest: AttemptSummary | null = null;
  if (best !== null) {
    const attempt = parseAttempt(best);
    if (!attempt.ok) return attempt;
    parsedBest = attempt.attempt;
  }
  // A recorded pass is always backed by a passing best attempt, and a lesson never
  // passed only ever had failing attempts behind it.
  if (passed !== (parsedBest?.passed ?? false)) return reject(REASONS.inconsistent);
  return {
    ok: true,
    lesson: { lessonId, attempts, passed, passedAtRevision, best: parsedBest },
  };
}

function parseStrict(text: string): ProgressParseResult {
  if (text.length > MAX_PROGRESS_LENGTH) return reject(REASONS.tooLarge);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return reject(REASONS.notJson);
  }
  if (!isRecord(raw)) return reject(REASONS.format);
  if (raw.format !== PROGRESS_FORMAT) return reject(REASONS.format);
  if (raw.schemaVersion !== PROGRESS_SCHEMA_VERSION) return reject(REASONS.version);
  if (hasUnknownProperties(raw, ['format', 'schemaVersion', 'lessons'])) return reject(REASONS.extra);
  if (!Array.isArray(raw.lessons)) return reject(REASONS.format);
  const lessons: LessonProgress[] = [];
  const seen = new Set<string>();
  let previousOrder = -1;
  for (const rawLesson of raw.lessons) {
    const parsed = parseLesson(rawLesson);
    if (!parsed.ok) return parsed;
    const { lessonId } = parsed.lesson;
    if (seen.has(lessonId)) return reject(REASONS.duplicate);
    const order = arcIndex(lessonId);
    if (order <= previousOrder) return reject(REASONS.order);
    seen.add(lessonId);
    previousOrder = order;
    lessons.push(parsed.lesson);
  }
  return { ok: true, progress: { schemaVersion: PROGRESS_SCHEMA_VERSION, lessons } };
}

/**
 * Read an imported file (S2, S5, S7). Strict and total: every malformed, unsupported or
 * oversized input is refused with a short reason instead of throwing, so a bad file can
 * never touch what is already stored.
 */
export function parseProgress(text: string): ProgressParseResult {
  if (typeof text !== 'string') return reject(REASONS.format);
  try {
    return parseStrict(text);
  } catch {
    return reject(REASONS.format);
  }
}

/** The lessons the arc may hydrate as passed, in the registry's order. */
export function passedLessonIds(progress: ProgressRecord): readonly string[] {
  return ARC_ORDER.filter((lessonId) => progress.lessons.some((entry) => entry.lessonId === lessonId && entry.passed));
}

/** True when the lesson was passed under criteria older than the one in force now (S6). */
export function isEarlierCriteria(lessonProgress: LessonProgress, currentRevision: number): boolean {
  return lessonProgress.passed && lessonProgress.passedAtRevision !== null
    && lessonProgress.passedAtRevision < currentRevision;
}
