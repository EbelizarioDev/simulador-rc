import { describe, expect, it } from 'vitest';
import { LESSON_REGISTRY } from '../../src/lessons/arc';
import type { Lesson, LessonAttemptContext, LessonReport } from '../../src/lessons/lesson';
import type { TelemetryFrame } from '../../src/sim/telemetry';
import {
  EMPTY_PROGRESS, PROGRESS_FORMAT, PROGRESS_SCHEMA_VERSION, isEarlierCriteria, parseProgress, passedLessonIds,
  recordAttempt, serializeProgress, summarizeReport, type AttemptSummary,
} from '../../src/persistence/progress';
import ctPassing from '../fixtures/lessons/controlled-takeoff-passing.json';
import ctFailing from '../fixtures/lessons/controlled-takeoff-failing.json';
import straightPassing from '../fixtures/lessons/straight-and-level-passing.json';
import straightFailing from '../fixtures/lessons/straight-and-level-failing.json';
import turnPassing from '../fixtures/lessons/coordinated-turn-passing.json';
import turnFailing from '../fixtures/lessons/coordinated-turn-failing.json';
import landingPassing from '../fixtures/lessons/approach-and-landing-passing.json';
import landingFailing from '../fixtures/lessons/approach-and-landing-failing.json';
import circuitPassing from '../fixtures/lessons/full-circuit-passing.json';
import circuitFailing from '../fixtures/lessons/full-circuit-failing.json';

interface Fixture {
  readonly samples: readonly unknown[];
  readonly context: LessonAttemptContext;
}

interface RecordedLesson {
  readonly id: string;
  readonly passing: Fixture;
  readonly failing: Fixture;
  /** The criteria of that lesson's report, in the report's own order. */
  readonly criteriaIds: readonly string[];
}

/** The recorded flights of the arc (as in `lesson-arc.test.ts`), one pass and one fail per lesson. */
const recorded: readonly RecordedLesson[] = [
  { id: 'controlled-takeoff', passing: ctPassing, failing: ctFailing, criteriaIds: ['runway', 'climb'] },
  { id: 'straight-and-level', passing: straightPassing, failing: straightFailing, criteriaIds: ['leg', 'heading', 'altitude', 'airspeed'] },
  { id: 'coordinated-turn', passing: turnPassing, failing: turnFailing, criteriaIds: ['turn', 'altitude', 'coordination'] },
  { id: 'approach-and-landing', passing: landingPassing, failing: landingFailing, criteriaIds: ['approach', 'touchdown', 'rollout'] },
  { id: 'full-circuit', passing: circuitPassing, failing: circuitFailing, criteriaIds: ['takeoff', 'circuit', 'approach', 'touchdown', 'rollout'] },
];

const graded = (id: string): Lesson => {
  const entry = LESSON_REGISTRY.find((candidate) => candidate.id === id);
  if (entry === undefined || !('grade' in entry)) throw new Error(`No grader for ${id}`);
  return entry;
};

const revisionOf = (id: string): number => graded(id).definition.revision;

const grade = (entry: RecordedLesson, samples: readonly unknown[], context: LessonAttemptContext): LessonReport =>
  graded(entry.id).grade(samples as unknown as readonly TelemetryFrame[], context);

const gradeFixture = (entry: RecordedLesson, which: 'passing' | 'failing'): LessonReport => {
  const fixture = entry[which];
  return grade(entry, fixture.samples, fixture.context);
};

const numericFields = (verdict: Record<string, unknown>): Record<string, number> =>
  Object.fromEntries(
    Object.entries(verdict).filter(([, field]) => typeof field === 'number' && Number.isFinite(field)),
  ) as Record<string, number>;

const attempt = (overrides: Partial<AttemptSummary> = {}): AttemptSummary => ({
  revision: 1,
  passed: false,
  criteria: [
    { id: 'a', passed: false, measures: {} },
    { id: 'b', passed: false, measures: {} },
  ],
  ...overrides,
});

const twoPassedCriteria = (): AttemptSummary['criteria'] => [
  { id: 'a', passed: true, measures: { value: 1 } },
  { id: 'b', passed: true, measures: { value: 2 } },
];

const onePassedCriterion = (): AttemptSummary['criteria'] => [
  { id: 'a', passed: true, measures: { value: 1 } },
  { id: 'b', passed: false, measures: { value: 2 } },
];

describe('summarizeReport (S3): a report becomes the attempt that gets stored', () => {
  it('summarises the committed passing and failing flight of every lesson from its real report', () => {
    for (const entry of recorded) {
      for (const which of ['passing', 'failing'] as const) {
        const report = gradeFixture(entry, which);
        const summary = summarizeReport(report, revisionOf(entry.id));
        const verdicts = report as unknown as Record<string, unknown>;
        expect(summary.revision, `${entry.id} ${which}`).toBe(revisionOf(entry.id));
        expect(summary.passed, `${entry.id} ${which}`).toBe(report.passed);
        expect(summary.criteria.map(({ id }) => id), `${entry.id} ${which}`).toEqual(entry.criteriaIds);
        summary.criteria.forEach((criterion, index) => {
          const verdict = verdicts[entry.criteriaIds[index]!] as Record<string, unknown>;
          expect(criterion.passed, `${entry.id} ${criterion.id}`).toBe(verdict.passed);
          expect(criterion.measures, `${entry.id} ${criterion.id}`).toEqual(numericFields(verdict));
        });
      }
      expect(gradeFixture(entry, 'passing').passed, entry.id).toBe(true);
      expect(gradeFixture(entry, 'failing').passed, entry.id).toBe(false);
      const failing = summarizeReport(gradeFixture(entry, 'failing'), revisionOf(entry.id));
      expect(failing.criteria.filter(({ passed }) => !passed), entry.id).not.toHaveLength(0);
    }
  });

  it('keeps only the finite numeric fields of each verdict and drops flags and text', () => {
    const [first] = recorded;
    const report = gradeFixture(first!, 'passing');
    const runway = summarizeReport(report, 1).criteria[0]!;
    expect(runway.id).toBe('runway');
    expect(runway.passed).toBe(true);
    expect(runway.measures).not.toHaveProperty('startedOnRunway');
    expect(runway.measures).not.toHaveProperty('withinStripLength');
    expect(runway.measures.advanceM).toBe(22.157392);
    expect(runway.measures.maxOffsetM).toBe(0.000058);
    expect(runway.measures.liftOffTimeSeconds).toBe(2.8);
    expect(Object.values(runway.measures).every(Number.isFinite)).toBe(true);
  });

  it('drops fields that are not numbers, including non-finite ones, and skips what is not a criterion', () => {
    const report = {
      passed: true,
      invalidReason: null,
      phase: {
        passed: true, label: 'Fase', count: 2, ratio: 0.5,
        nested: { inside: 1 }, infinite: Number.POSITIVE_INFINITY, notANumber: Number.NaN,
      },
      unmeasured: null,
      notACriterion: { label: 'sin veredicto' },
    } as unknown as LessonReport;
    expect(summarizeReport(report, 3)).toEqual({
      revision: 3, passed: true, criteria: [{ id: 'phase', passed: true, measures: { count: 2, ratio: 0.5 } }],
    });
  });

  it('summarises an unwinnable attempt as an attempt with no measured criteria', () => {
    for (const entry of recorded) {
      const report = grade(entry, [], entry.passing.context);
      expect(report.passed, entry.id).toBe(false);
      expect(summarizeReport(report, revisionOf(entry.id)).criteria, entry.id).toEqual([]);
    }
  });
});

describe('recordAttempt (S3, S6): one attempt merged into the record, purely', () => {
  it('adds the first attempt of a lesson and keeps the arc order of the registry', () => {
    const first = recordAttempt(EMPTY_PROGRESS, 'controlled-takeoff', attempt());
    expect(first.lessons).toEqual([{ lessonId: 'controlled-takeoff', attempts: 1, passed: false, passedAtRevision: null, best: attempt() }]);
    const withLast = recordAttempt(first, 'full-circuit', attempt());
    expect(withLast.lessons.map(({ lessonId }) => lessonId)).toEqual(['controlled-takeoff', 'full-circuit']);
    const withMiddle = recordAttempt(withLast, 'coordinated-turn', attempt());
    expect(withMiddle.lessons.map(({ lessonId }) => lessonId)).toEqual(['controlled-takeoff', 'coordinated-turn', 'full-circuit']);
  });

  it('counts every attempt of the same lesson', () => {
    let progress = EMPTY_PROGRESS;
    for (const count of [1, 2, 3]) {
      progress = recordAttempt(progress, 'straight-and-level', attempt({ revision: 2 }));
      expect(progress.lessons[0]!.attempts).toBe(count);
    }
  });

  it('keeps a passing attempt as best over a later or earlier failing one', () => {
    const passing = attempt({ passed: true, criteria: onePassedCriterion() });
    const failing = attempt({ criteria: twoPassedCriteria() });
    const afterPass = recordAttempt(recordAttempt(EMPTY_PROGRESS, 'controlled-takeoff', passing), 'controlled-takeoff', failing);
    expect(afterPass.lessons[0]!.passed).toBe(true);
    expect(afterPass.lessons[0]!.best).toEqual(passing);
    expect(afterPass.lessons[0]!.attempts).toBe(2);
    const afterFail = recordAttempt(recordAttempt(EMPTY_PROGRESS, 'controlled-takeoff', failing), 'controlled-takeoff', passing);
    expect(afterFail.lessons[0]!.best).toEqual(passing);
  });

  it('between attempts of the same outcome keeps the one with more criteria passed', () => {
    const fewer = attempt({ criteria: onePassedCriterion() });
    const more = attempt({ criteria: twoPassedCriteria() });
    const later = recordAttempt(recordAttempt(EMPTY_PROGRESS, 'controlled-takeoff', fewer), 'controlled-takeoff', more);
    expect(later.lessons[0]!.best).toEqual(more);
    const earlier = recordAttempt(recordAttempt(EMPTY_PROGRESS, 'controlled-takeoff', more), 'controlled-takeoff', fewer);
    expect(earlier.lessons[0]!.best).toEqual(more);
    expect(earlier.lessons[0]!.attempts).toBe(2);
  });

  it('on a tie keeps the earlier attempt', () => {
    const first = attempt({ criteria: onePassedCriterion() });
    const second = attempt({ criteria: onePassedCriterion(), revision: 2 });
    const progress = recordAttempt(recordAttempt(EMPTY_PROGRESS, 'controlled-takeoff', first), 'controlled-takeoff', second);
    expect(progress.lessons[0]!.best).toBe(first);
    expect(progress.lessons[0]!.best!.revision).toBe(1);
  });

  it('passes forever, and passedAtRevision is the revision of the first passing attempt', () => {
    let progress = recordAttempt(EMPTY_PROGRESS, 'straight-and-level', attempt({ revision: 2, passed: true, criteria: onePassedCriterion() }));
    expect(progress.lessons[0]).toMatchObject({ passed: true, passedAtRevision: 2 });
    progress = recordAttempt(progress, 'straight-and-level', attempt({ revision: 1, passed: true, criteria: twoPassedCriteria() }));
    expect(progress.lessons[0]).toMatchObject({ passed: true, passedAtRevision: 2, attempts: 2 });
    progress = recordAttempt(progress, 'straight-and-level', attempt({ revision: 2 }));
    expect(progress.lessons[0]).toMatchObject({ passed: true, passedAtRevision: 2, attempts: 3 });
    expect(progress.lessons[0]!.best!.passed).toBe(true);
  });

  it('never mutates the record nor the attempt handed in, and returns a new record', () => {
    const before = recordAttempt(EMPTY_PROGRESS, 'controlled-takeoff', attempt());
    const snapshot = JSON.stringify(before);
    const summary = attempt({ passed: true, criteria: twoPassedCriteria() });
    const summarySnapshot = JSON.stringify(summary);
    const after = recordAttempt(before, 'controlled-takeoff', summary);
    expect(JSON.stringify(before)).toBe(snapshot);
    expect(JSON.stringify(summary)).toBe(summarySnapshot);
    expect(JSON.stringify(EMPTY_PROGRESS)).toBe('{"schemaVersion":1,"lessons":[]}');
    expect(after).not.toBe(before);
    expect(after.lessons[0]).not.toBe(before.lessons[0]);
    expect(after.lessons[0]!.best).toBe(summary);
  });

  it('refuses a lesson id the arc does not have, as a programming error', () => {
    expect(() => recordAttempt(EMPTY_PROGRESS, 'nope', attempt())).toThrow(/nope/);
    expect(EMPTY_PROGRESS.lessons).toEqual([]);
  });
});

describe('serializeProgress (S2, S7): a stable file to export', () => {
  it('declares its format tag and schema version', () => {
    expect(PROGRESS_FORMAT).toBe('simulador-rc-progress');
    expect(PROGRESS_SCHEMA_VERSION).toBe(1);
  });

  it('writes indented JSON with a trailing newline in a fixed key order', () => {
    const text = serializeProgress(EMPTY_PROGRESS);
    expect(text).toBe(`${JSON.stringify({ format: PROGRESS_FORMAT, schemaVersion: 1, lessons: [] }, null, 2)}\n`);
    expect(text.endsWith('}\n')).toBe(true);
    expect(text.split('\n').every((line) => (line.length - line.trimStart().length) % 2 === 0)).toBe(true);
  });

  it('orders the keys of the record, the lesson, the attempt and the measures the same way every time', () => {
    const progress = recordAttempt(EMPTY_PROGRESS, 'straight-and-level', {
      revision: 2, passed: true, criteria: [{ id: 'leg', passed: true, measures: { maxDeviationM: 1, durationSeconds: 30 } }],
    });
    const text = serializeProgress(progress);
    const parsed = JSON.parse(text);
    expect(Object.keys(parsed)).toEqual(['format', 'schemaVersion', 'lessons']);
    expect(Object.keys(parsed.lessons[0])).toEqual(['lessonId', 'attempts', 'passed', 'passedAtRevision', 'best']);
    expect(Object.keys(parsed.lessons[0].best)).toEqual(['revision', 'passed', 'criteria']);
    expect(Object.keys(parsed.lessons[0].best.criteria[0])).toEqual(['id', 'passed', 'measures']);
    expect(Object.keys(parsed.lessons[0].best.criteria[0].measures)).toEqual(['durationSeconds', 'maxDeviationM']);
    expect(serializeProgress(progress)).toBe(text);
  });

  it('round-trips the progress of the whole arc byte for byte', () => {
    let progress = EMPTY_PROGRESS;
    for (const entry of recorded) {
      progress = recordAttempt(progress, entry.id, summarizeReport(gradeFixture(entry, 'failing'), revisionOf(entry.id)));
      progress = recordAttempt(progress, entry.id, summarizeReport(gradeFixture(entry, 'passing'), revisionOf(entry.id)));
    }
    const text = serializeProgress(progress);
    const parsed = parseProgress(text);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.progress).toEqual(progress);
    expect(serializeProgress(parsed.progress)).toBe(text);
  });
});

describe('the questions the arc asks of stored progress (S4, S6)', () => {
  const progress = [
    { lessonId: 'controlled-takeoff', attempts: 1, passed: true, passedAtRevision: 1, best: attempt({ revision: 1, passed: true }) },
    { lessonId: 'straight-and-level', attempts: 2, passed: false, passedAtRevision: null, best: attempt({ revision: 2 }) },
    { lessonId: 'coordinated-turn', attempts: 1, passed: true, passedAtRevision: 1, best: attempt({ revision: 1, passed: true }) },
  ];

  it('lists the passed lessons in arc order', () => {
    expect(passedLessonIds(EMPTY_PROGRESS)).toEqual([]);
    expect(passedLessonIds({ schemaVersion: 1, lessons: progress })).toEqual(['controlled-takeoff', 'coordinated-turn']);
  });

  it('marks a pass under earlier criteria only when the lesson was passed below the current revision', () => {
    expect(isEarlierCriteria(progress[0]!, 1)).toBe(false);
    expect(isEarlierCriteria(progress[0]!, 2)).toBe(true);
    expect(isEarlierCriteria(progress[1]!, 2)).toBe(false);
    expect(isEarlierCriteria(progress[1]!, 3)).toBe(false);
  });
});
