import { describe, expect, it } from 'vitest';
import {
  EMPTY_PROGRESS, parseProgress, recordAttempt, serializeProgress, type AttemptSummary,
} from '../../src/persistence/progress';

type JsonValue = null | boolean | number | string | JsonValue[] | JsonObject;
interface JsonObject { [key: string]: JsonValue }

const NOT_JSON = 'El archivo no contiene un JSON válido.';
const FORMAT = 'El archivo no es un progreso de Simulador-RC.';
const VERSION = 'La versión de este archivo no es compatible.';
const LESSON = 'El archivo menciona una lección desconocida.';
const DUPLICATE = 'El archivo repite una lección.';
const ORDER = 'Las lecciones del archivo no están en el orden del recorrido.';
const ATTEMPTS = 'El número de intentos de una lección no es válido.';
const PASS_REVISION = 'Una lección aprobada no guarda la revisión de sus criterios.';
const REVISION = 'La revisión de los criterios no es válida.';
const MEASURES = 'El archivo contiene una medida que no es un número válido.';
const EXTRA = 'El archivo tiene datos que no reconocemos.';
const INCONSISTENT = 'El mejor intento no concuerda con el resto de la lección.';
const TOO_LARGE = 'El archivo es demasiado grande.';

const MAX_PROGRESS_LENGTH = 256 * 1024;

const passed: AttemptSummary = {
  revision: 1, passed: true,
  criteria: [
    { id: 'runway', passed: true, measures: { advanceM: 12, maxOffsetM: 0 } },
    { id: 'climb', passed: true, measures: { peakHeightM: 18 } },
  ],
};
const failed: AttemptSummary = {
  revision: 2, passed: false,
  criteria: [{ id: 'leg', passed: false, measures: { durationSeconds: 3 } }],
};

const validRecord = () => recordAttempt(EMPTY_PROGRESS, 'controlled-takeoff', passed);
const twoLessons = () => recordAttempt(validRecord(), 'straight-and-level', failed);

const file = (progress = validRecord()): JsonObject => JSON.parse(serializeProgress(progress)) as JsonObject;
const entries = (file: JsonObject): JsonObject[] => file.lessons as JsonObject[];
const lesson = (file: JsonObject, index = 0): JsonObject => entries(file)[index]!;
const best = (entry: JsonObject): JsonObject => entry.best as JsonObject;
const criterion = (entry: JsonObject, index = 0): JsonObject => (best(entry).criteria as JsonObject[])[index]!;
const asText = (value: JsonObject): string => JSON.stringify(value);

const expectRejected = (text: string, reason: string) => {
  expect(parseProgress(text)).toEqual({ ok: false, reason });
};

interface BadFile {
  readonly name: string;
  readonly text: () => string;
  readonly reason: string;
}

const badFiles: readonly BadFile[] = [
  {
    name: 'text that is not JSON at all',
    text: () => 'esto no es un archivo de progreso',
    reason: NOT_JSON,
  },
  { name: 'an empty text', text: () => '', reason: NOT_JSON },
  { name: 'a JSON array as the root', text: () => '[]', reason: FORMAT },
  { name: 'a JSON null as the root', text: () => 'null', reason: FORMAT },
  { name: 'a JSON number as the root', text: () => '42', reason: FORMAT },
  { name: 'a file without a format tag', text: () => { const v = file(); delete v.format; return asText(v); }, reason: FORMAT },
  { name: 'a file from another program', text: () => { const v = file(); v.format = 'otro-programa'; return asText(v); }, reason: FORMAT },
  { name: 'a newer schema version', text: () => { const v = file(); v.schemaVersion = 2; return asText(v); }, reason: VERSION },
  { name: 'the schema version 0', text: () => { const v = file(); v.schemaVersion = 0; return asText(v); }, reason: VERSION },
  { name: 'a schema version as text', text: () => { const v = file(); v.schemaVersion = '1'; return asText(v); }, reason: VERSION },
  { name: 'lessons that are not a list', text: () => { const v = file(); v.lessons = {}; return asText(v); }, reason: FORMAT },
  {
    name: 'a lesson the arc does not have',
    text: () => { const v = file(); lesson(v).lessonId = 'vuelo-espacial'; return asText(v); },
    reason: LESSON,
  },
  {
    name: 'the same lesson twice',
    text: () => { const v = file(twoLessons()); const [first] = entries(v); v.lessons = [first!, first!]; return asText(v); },
    reason: DUPLICATE,
  },
  {
    name: 'lessons out of arc order',
    text: () => {
      const v = file(twoLessons());
      v.lessons = [lesson(v, 1), lesson(v, 0)];
      return asText(v);
    },
    reason: ORDER,
  },
  { name: 'a fractional attempt count', text: () => { const v = file(); lesson(v).attempts = 1.5; return asText(v); }, reason: ATTEMPTS },
  { name: 'a negative attempt count', text: () => { const v = file(); lesson(v).attempts = -1; return asText(v); }, reason: ATTEMPTS },
  { name: 'a text attempt count', text: () => { const v = file(); lesson(v).attempts = '1'; return asText(v); }, reason: ATTEMPTS },
  {
    name: 'a pass with no criteria revision',
    text: () => { const v = file(); lesson(v).passedAtRevision = null; return asText(v); },
    reason: PASS_REVISION,
  },
  {
    name: 'a criteria revision of 0',
    text: () => { const v = file(); lesson(v).passedAtRevision = 0; return asText(v); },
    reason: REVISION,
  },
  {
    name: 'a fractional criteria revision',
    text: () => { const v = file(); lesson(v).passedAtRevision = 1.5; return asText(v); },
    reason: REVISION,
  },
  {
    name: 'a criteria revision as text',
    text: () => { const v = file(); lesson(v).passedAtRevision = '1'; return asText(v); },
    reason: REVISION,
  },
  {
    name: 'a failing lesson that claims a criteria revision',
    text: () => { const v = file(twoLessons()); lesson(v, 1).passedAtRevision = 2; return asText(v); },
    reason: REVISION,
  },
  {
    name: 'a lesson whose passed flag is not a boolean',
    text: () => { const v = file(); lesson(v).passed = 'sí'; return asText(v); },
    reason: FORMAT,
  },
  {
    name: 'a best attempt with no criteria revision',
    text: () => { const v = file(); best(lesson(v)).revision = 0; return asText(v); },
    reason: REVISION,
  },
  {
    name: 'criteria that are not a list',
    text: () => { const v = file(); best(lesson(v)).criteria = {}; return asText(v); },
    reason: FORMAT,
  },
  {
    name: 'a criterion without an identifier',
    text: () => { const v = file(); criterion(lesson(v)).id = ''; return asText(v); },
    reason: FORMAT,
  },
  {
    name: 'a criterion whose passed flag is not a boolean',
    text: () => { const v = file(); criterion(lesson(v)).passed = 1; return asText(v); },
    reason: FORMAT,
  },
  {
    name: 'a measure that is not a number',
    text: () => { const v = file(); (criterion(lesson(v)).measures as JsonObject).advanceM = 'doce'; return asText(v); },
    reason: MEASURES,
  },
  {
    name: 'a non-finite measure',
    text: () => serializeProgress(validRecord()).replace('"advanceM": 12', '"advanceM": 1e999'),
    reason: MEASURES,
  },
  { name: 'an unknown property on the file', text: () => { const v = file(); v.calibracion = 1; return asText(v); }, reason: EXTRA },
  {
    name: 'an unknown property on a lesson',
    text: () => { const v = file(); lesson(v).preferencias = {}; return asText(v); },
    reason: EXTRA,
  },
  {
    name: 'an unknown property on the best attempt',
    text: () => { const v = file(); best(lesson(v)).avion = 'pa-18'; return asText(v); },
    reason: EXTRA,
  },
  {
    name: 'an unknown property on a criterion',
    text: () => { const v = file(); criterion(lesson(v)).etiqueta = 'x'; return asText(v); },
    reason: EXTRA,
  },
  {
    name: 'a best attempt with zero attempts',
    text: () => { const v = file(); lesson(v).attempts = 0; return asText(v); },
    reason: INCONSISTENT,
  },
  {
    name: 'attempts with no best attempt',
    text: () => { const v = file(); lesson(v).best = null; return asText(v); },
    reason: INCONSISTENT,
  },
  {
    name: 'a lesson marked passed whose best attempt failed',
    text: () => { const v = file(); best(lesson(v)).passed = false; return asText(v); },
    reason: INCONSISTENT,
  },
  {
    name: 'a lesson not passed whose best attempt passed',
    text: () => { const v = file(); const entry = lesson(v); entry.passed = false; entry.passedAtRevision = null; return asText(v); },
    reason: INCONSISTENT,
  },
  {
    name: 'a file over 256 KB',
    text: () => 'x'.repeat(MAX_PROGRESS_LENGTH + 1),
    reason: TOO_LARGE,
  },
];

describe('parseProgress (S2, S5, S7): strict, and it never throws', () => {
  it('accepts the file serializeProgress writes, including an empty record', () => {
    expect(parseProgress(serializeProgress(EMPTY_PROGRESS))).toEqual({ ok: true, progress: EMPTY_PROGRESS });
    const parsed = parseProgress(serializeProgress(validRecord()));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.progress).toEqual(validRecord());
  });

  it.each(badFiles)('rejects $name with a reason a pilot can read', ({ text, reason }) => {
    expectRejected(text(), reason);
  });

  it('rejects every one of those files without throwing', () => {
    for (const bad of badFiles) {
      expect(() => parseProgress(bad.text()), bad.name).not.toThrow();
      expect(parseProgress(bad.text()).ok, bad.name).toBe(false);
    }
  });

  it('rejects a value that is not text without throwing', () => {
    for (const value of [undefined, null, 1, {}, []]) {
      expect(parseProgress(value as unknown as string)).toEqual({ ok: false, reason: FORMAT });
    }
  });

  it('round-trips every accepted file byte for byte', () => {
    for (const progress of [EMPTY_PROGRESS, validRecord(), twoLessons()]) {
      const text = serializeProgress(progress);
      const parsed = parseProgress(text);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;
      expect(serializeProgress(parsed.progress)).toBe(text);
    }
  });
});
