/**
 * The pure half of export and import (M9 T5, S2, S5, S7): the export file name and text, the
 * numbers the replace confirmation shows, and the strict preparation of an imported file.
 *
 * Nothing here touches the DOM, a clock or storage: the panel (`progress-panel.ts`) is the few
 * lines that put these on the page, and this file pins every sentence and every number the pilot
 * reads about a file before anything stored is touched.
 */
import { describe, expect, it } from 'vitest';
import {
  FILE_TOO_LARGE_REASON,
  describeProgress,
  exportFileName,
  exportedProgress,
  isTooLarge,
  prepareImport,
} from '../../src/app/progress-transfer';
import { LESSON_REGISTRY, LessonArc } from '../../src/lessons/arc';
import {
  EMPTY_PROGRESS,
  MAX_PROGRESS_LENGTH,
  recordAttempt,
  serializeProgress,
  type AttemptSummary,
  type CriterionSummary,
  type LessonProgress,
  type ProgressRecord,
} from '../../src/persistence/progress';
import { parseProgress } from '../../src/persistence/progress';

const NOT_JSON = 'El archivo no contiene un JSON válido.';
const FORMAT = 'El archivo no es un progreso de Simulador-RC.';
const VERSION = 'La versión de este archivo no es compatible.';
const UNKNOWN_LESSON = 'El archivo menciona una lección desconocida.';
const EXTRA = 'El archivo tiene datos que no reconocemos.';

const criterion = (id: string, passed: boolean): CriterionSummary => ({ id, passed, measures: { score: 1 } });

const attempt = (passed: boolean, criteria: readonly CriterionSummary[] = [criterion('runway', passed)]): AttemptSummary =>
  ({ revision: 1, passed, criteria });

/** One stored lesson entry, with the invariants the record keeps (a pass carries a passing best attempt). */
const stored = (overrides: Partial<LessonProgress> & Pick<LessonProgress, 'lessonId'>): LessonProgress =>
  ({ attempts: 1, passed: false, passedAtRevision: null, best: null, ...overrides });

const passing = (lessonId: string, attempts = 1): LessonProgress =>
  stored({ lessonId, attempts, passed: true, passedAtRevision: 1, best: attempt(true) });

const recordOf = (...lessons: readonly LessonProgress[]): ProgressRecord => ({ schemaVersion: 1, lessons });

/** A record built the way the app builds one: three recorded attempts over two lessons. */
const recorded = (): ProgressRecord => {
  let progress = recordAttempt(EMPTY_PROGRESS, 'controlled-takeoff', attempt(true));
  progress = recordAttempt(progress, 'controlled-takeoff', attempt(false));
  progress = recordAttempt(progress, 'straight-and-level', attempt(false));
  return progress;
};

const asText = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
const exportedObject = (progress: ProgressRecord = recorded()): Record<string, unknown> =>
  JSON.parse(serializeProgress(progress)) as Record<string, unknown>;

describe('the export file (S7)', () => {
  it('names the file after the date the host page injects, never a clock of its own', () => {
    expect(exportFileName('2026-03-07')).toBe('simulador-rc-progreso-2026-03-07.json');
    expect(exportFileName('2026-12-31')).toBe('simulador-rc-progreso-2026-12-31.json');
  });

  it('writes exactly what serializeProgress writes, for the same date and record', () => {
    const progress = recorded();
    const file = exportedProgress(progress, '2026-03-07');
    expect(file.name).toBe('simulador-rc-progreso-2026-03-07.json');
    expect(file.text).toBe(serializeProgress(progress));
    // The same bytes a second export of the same record produces.
    expect(exportedProgress(progress, '2026-03-07').text).toBe(file.text);
  });

  it('exports an empty record too, so a pilot who has flown nothing can still save a file', () => {
    const file = exportedProgress(EMPTY_PROGRESS, '2026-03-07');
    expect(file.text).toBe(serializeProgress(EMPTY_PROGRESS));
    expect(parseProgress(file.text)).toEqual({ ok: true, progress: EMPTY_PROGRESS });
  });
});

describe('the numbers the confirmation shows (S5)', () => {
  it('counts the stored passes out of the graded lessons and adds every stored attempt', () => {
    const numbers = describeProgress(recorded(), new LessonArc());
    const graded = LESSON_REGISTRY.filter((entry) => 'grade' in entry).length;
    expect(graded).toBe(5);
    expect(numbers).toEqual({
      passed: 1,
      total: 5,
      attempts: 3,
      text: '1 de 5 lecciones aprobadas, 3 intentos.',
    });
  });

  it('says an empty record as zero of the graded lessons and no attempts, in the singular', () => {
    expect(describeProgress(EMPTY_PROGRESS, new LessonArc()))
      .toEqual({ passed: 0, total: 5, attempts: 0, text: '0 de 5 lecciones aprobadas, 0 intentos.' });
  });

  it('spells a single attempt in the singular and counts only the arc’s graded lessons', () => {
    const one = recordOf(stored({ lessonId: 'controlled-takeoff', attempts: 1, best: attempt(false) }));
    expect(describeProgress(one, new LessonArc()).text).toBe('0 de 5 lecciones aprobadas, 1 intento.');
  });

  it('derives the total from the arc it is given, never from an assumed five', () => {
    const twoOfTwo = new LessonArc(LESSON_REGISTRY.slice(0, 2));
    expect(describeProgress(recordOf(passing('controlled-takeoff')), twoOfTwo))
      .toEqual({ passed: 1, total: 2, attempts: 1, text: '1 de 2 lecciones aprobadas, 1 intento.' });
  });
});

describe('checking the file size before reading it (S7)', () => {
  it('refuses a file one byte over the cap and accepts one at the cap', () => {
    expect(isTooLarge(MAX_PROGRESS_LENGTH)).toBe(false);
    expect(isTooLarge(MAX_PROGRESS_LENGTH + 1)).toBe(true);
    expect(FILE_TOO_LARGE_REASON).toBe('El archivo es demasiado grande.');
  });

  it('uses the very reason parseProgress gives an oversized text, so the two can never drift', () => {
    const oversized = `{${' '.repeat(MAX_PROGRESS_LENGTH)}}`;
    const parsed = parseProgress(oversized);
    expect(parsed).toEqual({ ok: false, reason: FILE_TOO_LARGE_REASON });
  });
});

describe('preparing an imported file (S2, S5, S7)', () => {
  it('returns the parsed record and the numbers of both sides, touching neither', () => {
    const current = recordOf(
      stored({ lessonId: 'controlled-takeoff', attempts: 2, passed: true, passedAtRevision: 1, best: attempt(true) }),
    );
    const imported = recordOf(
      stored({ lessonId: 'straight-and-level', attempts: 4, passed: true, passedAtRevision: 2, best: attempt(true) }),
    );
    const before = JSON.parse(JSON.stringify(current)) as ProgressRecord;
    const prepared = prepareImport(serializeProgress(imported), current, new LessonArc());
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    expect(prepared.progress).toEqual(imported);
    expect(prepared.summaries.current.text).toBe('1 de 5 lecciones aprobadas, 2 intentos.');
    expect(prepared.summaries.imported.text).toBe('1 de 5 lecciones aprobadas, 4 intentos.');
    expect(current).toEqual(before);
  });

  it('accepts its own export byte for byte, so an empty record round-trips too', () => {
    const prepared = prepareImport(serializeProgress(EMPTY_PROGRESS), EMPTY_PROGRESS);
    expect(prepared).toMatchObject({ ok: true, progress: EMPTY_PROGRESS });
  });

  const badFiles: ReadonlyArray<{ readonly name: string; readonly text: string; readonly reason: string }> = [
    { name: 'an empty file', text: '', reason: NOT_JSON },
    { name: 'a file that is not JSON', text: '{ "format": "simulador-rc-progress"', reason: NOT_JSON },
    { name: 'a JSON array', text: asText([]), reason: FORMAT },
    { name: 'a file without the format tag', text: asText({ schemaVersion: 1, lessons: [] }), reason: FORMAT },
    { name: 'a file from another program', text: asText({ format: 'otro-programa', schemaVersion: 1, lessons: [] }), reason: FORMAT },
    {
      name: 'a newer schema version',
      text: asText({ format: 'simulador-rc-progress', schemaVersion: 2, lessons: [] }),
      reason: VERSION,
    },
    {
      name: 'an unknown lesson',
      text: asText({
        ...exportedObject(), lessons: [stored({ lessonId: 'vuelo-espacial', attempts: 1, best: attempt(false) })],
      }),
      reason: UNKNOWN_LESSON,
    },
    {
      name: 'an extra property somewhere in the file',
      text: asText({ ...exportedObject(), pilot: 'anónimo' }),
      reason: EXTRA,
    },
    {
      name: 'an oversized file',
      text: `{${' '.repeat(MAX_PROGRESS_LENGTH)}}`,
      reason: FILE_TOO_LARGE_REASON,
    },
  ];

  it.each(badFiles)('refuses $name with its Spanish reason and changes nothing', ({ text, reason }) => {
    const current = recordOf(passing('controlled-takeoff'), passing('straight-and-level'));
    const prepared = prepareImport(text, current, new LessonArc());
    expect(prepared).toEqual({ ok: false, reason });
    // The record that was passed in is the very same object, unchanged.
    expect(prepared).not.toHaveProperty('progress');
    expect(JSON.parse(serializeProgress(current))).toEqual(JSON.parse(serializeProgress(recordOf(
      passing('controlled-takeoff'), passing('straight-and-level'),
    ))));
  });
});
