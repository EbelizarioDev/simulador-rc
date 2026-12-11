/**
 * The pure half of export and import (M9 T5, S2, S5, S7): the exported file, the numbers the pilot
 * reads before replacing anything, and the strict preparation of an imported text.
 *
 * Nothing here touches the DOM, the storage or a clock. The file name's date is injected by the
 * host page (`index.html` owns the only clock in the program, as `tests/unit/simulation.test.ts`
 * requires), the record is `src/persistence/progress.ts`'s and is serialized and parsed by its own
 * functions, and the panel (`progress-panel.ts`) is the few lines that put these on the page.
 *
 * The import is prepared, never applied: `prepareImport` answers with the parsed record and the
 * numbers of both sides, or with the Spanish reason the file was refused. Nothing stored is touched
 * until the pilot confirms, which is the keeper's `replaceProgress` — the one write an import makes.
 */
import { LessonArc } from '../lessons/arc';
import {
  MAX_PROGRESS_LENGTH,
  parseProgress,
  serializeProgress,
  type ProgressRecord,
} from '../persistence/progress';

/** The stem of the exported file (S7): the date the host page injects completes it. */
export const EXPORT_FILE_PREFIX = 'simulador-rc-progreso';

/** The reason an oversized file is refused with, said before the file is read at all (S7). */
export const FILE_TOO_LARGE_REASON = 'El archivo es demasiado grande.';

/** A file ready to be downloaded, or one ready to be imported. */
export interface ProgressFile {
  readonly name: string;
  /** Exactly `serializeProgress`'s text: an export and the stored record can never disagree. */
  readonly text: string;
}

/** The name of the export (S7): `simulador-rc-progreso-AAAA-MM-DD.json`. */
export function exportFileName(dateStamp: string): string {
  return `${EXPORT_FILE_PREFIX}-${dateStamp}.json`;
}

/**
 * The export (S2, S7): the page's live record serialized with `serializeProgress`, named with the
 * date the host page hands in. An empty record exports too — a pilot who has flown nothing still
 * gets a file — and nothing here reads a clock or asks the network for anything.
 */
export function exportedProgress(progress: ProgressRecord, dateStamp: string): ProgressFile {
  return { name: exportFileName(dateStamp), text: serializeProgress(progress) };
}

/**
 * Whether a chosen file is over the cap before it is read (S7): `file.size` is checked first, so an
 * oversized file never reaches `text()`, let alone the parser. The same cap `parseProgress` applies
 * to a text, so the two can never disagree.
 */
export function isTooLarge(size: number): boolean {
  return size > MAX_PROGRESS_LENGTH;
}

/** The numbers of one side of a replacement: both as values and as the sentence the pilot reads. */
export interface ProgressNumbers {
  /** Lessons of the arc's graded lessons that the record holds as passed. */
  readonly passed: number;
  /** The graded lessons of the arc, derived from the registry rather than assumed. */
  readonly total: number;
  /** Every attempt the record holds for a graded lesson. */
  readonly attempts: number;
  /** `3 de 5 lecciones aprobadas, 12 intentos.` */
  readonly text: string;
}

const attemptsText = (attempts: number): string => `${attempts} ${attempts === 1 ? 'intento' : 'intentos'}`;

/**
 * What one side of the confirmation says (S5): the passes out of the arc's graded lessons and every
 * stored attempt, in the same words the menu's summary uses for the passes.
 */
export function describeProgress(progress: ProgressRecord, arc: LessonArc): ProgressNumbers {
  const graded = new Set(arc.lessons.filter(({ graded: gradeable }) => gradeable).map(({ id }) => id));
  const entries = progress.lessons.filter(({ lessonId }) => graded.has(lessonId));
  const passed = entries.filter(({ passed: wasPassed }) => wasPassed).length;
  const attempts = entries.reduce((total, entry) => total + entry.attempts, 0);
  return {
    passed,
    total: graded.size,
    attempts,
    text: `${passed} de ${graded.size} lecciones aprobadas, ${attemptsText(attempts)}.`,
  };
}

/** The confirmation's two sides, from the stored record and from the file. */
export interface ImportSummaries {
  readonly current: ProgressNumbers;
  readonly imported: ProgressNumbers;
}

/** What an import is prepared as: the record to replace with, or the reason it is refused. */
export type ImportPreparation =
  | { readonly ok: true; readonly progress: ProgressRecord; readonly summaries: ImportSummaries }
  | { readonly ok: false; readonly reason: string };

/**
 * Read an imported file against what this page currently holds (S2, S5, S7).
 *
 * The text goes through the strict `parseProgress`, so a malformed, unsupported or oversized file is
 * refused here with its Spanish reason and `current` is only read, never changed. A success is a
 * preparation, not a replacement: the pilot still has to confirm, and the keeper's
 * `replaceProgress` is the only write.
 */
export function prepareImport(
  text: string,
  current: ProgressRecord,
  arc: LessonArc = new LessonArc(),
): ImportPreparation {
  const parsed = parseProgress(text);
  if (!parsed.ok) return { ok: false, reason: parsed.reason };
  return {
    ok: true,
    progress: parsed.progress,
    summaries: {
      current: describeProgress(current, arc),
      imported: describeProgress(parsed.progress, arc),
    },
  };
}
