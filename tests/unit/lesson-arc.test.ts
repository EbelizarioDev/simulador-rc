import { describe, expect, it } from 'vitest';
import { CONFIGURATIONS, DEFAULT_CONFIGURATION_ID } from '../../src/data/config';
import { PA18_ID, RANGER_ID, defaultAircraft } from '../../src/data/aircraft/registry';
import { CONTROLLED_TAKEOFF, CONTROLLED_TAKEOFF_LESSON, gradeControlledTakeoff } from '../../src/lessons/controlled-takeoff';
import { STRAIGHT_AND_LEVEL, STRAIGHT_AND_LEVEL_LESSON } from '../../src/lessons/straight-and-level';
import { COORDINATED_TURN_LESSON } from '../../src/lessons/coordinated-turn';
import { APPROACH_AND_LANDING_LESSON } from '../../src/lessons/approach-and-landing';
import { FULL_CIRCUIT_LESSON } from '../../src/lessons/full-circuit';
import { DIAGNOSIS_RULES } from '../../src/diagnosis/rules';
import { diagnose } from '../../src/diagnosis/engine';
import { LESSON_REGISTRY, LessonArc, PRACTICE_MODE, type ArcEntry } from '../../src/lessons/arc';
import type { LessonAttemptContext, LessonReport } from '../../src/lessons/lesson';
import type { TelemetryFrame } from '../../src/sim/telemetry';
import passing from '../fixtures/lessons/controlled-takeoff-passing.json';
import failing from '../fixtures/lessons/controlled-takeoff-failing.json';
import straightPassing from '../fixtures/lessons/straight-and-level-passing.json';
import straightFailing from '../fixtures/lessons/straight-and-level-failing.json';
import turnPassing from '../fixtures/lessons/coordinated-turn-passing.json';
import turnFailing from '../fixtures/lessons/coordinated-turn-failing.json';
import landingPassing from '../fixtures/lessons/approach-and-landing-passing.json';
import landingFailing from '../fixtures/lessons/approach-and-landing-failing.json';
import circuitPassing from '../fixtures/lessons/full-circuit-passing.json';
import circuitFailing from '../fixtures/lessons/full-circuit-failing.json';

// The recorded fixtures keep only the fields lesson 1 grades; frames are cast, never rewritten.
const frames = (samples: unknown) => samples as readonly TelemetryFrame[];
const passingSamples = frames(passing.samples);
const failingSamples = frames(failing.samples);

const defaultContext: LessonAttemptContext = passing.context;
/** The recorded flights of the arc, in order: what a pilot would fly to walk it. */
const recorded = [
  { id: 'controlled-takeoff', passing, failing },
  { id: 'straight-and-level', passing: straightPassing, failing: straightFailing },
  { id: 'coordinated-turn', passing: turnPassing, failing: turnFailing },
  { id: 'approach-and-landing', passing: landingPassing, failing: landingFailing },
  { id: 'full-circuit', passing: circuitPassing, failing: circuitFailing },
] as const;
const ids = ['controlled-takeoff', 'straight-and-level', 'coordinated-turn', 'approach-and-landing', 'full-circuit'];

/** A scripted lesson: passes exactly when the sample list is non-empty and the context is valid. */
function scripted(id: string, title: string): ArcEntry {
  return {
    id, title,
    grade: (samples, context): LessonReport => ({
      passed: samples.length > 0 && context.crashed === false,
      invalidReason: context.crashed ? 'crashed' : null,
    }),
  };
}
const fakeRegistry = (): readonly ArcEntry[] => ids.map((id) => scripted(id, id));
const flight = passingSamples; // Any non-empty telemetry; the scripted graders only look at its length.
const status = (arc: LessonArc) => arc.lessons.map(({ id, status }) => `${id}:${status}`);

describe('Lesson contract and lesson 1', () => {
  it('exposes Despegue controlado through the generic contract with its grading unchanged', () => {
    expect(CONTROLLED_TAKEOFF_LESSON).toMatchObject({
      id: 'controlled-takeoff', title: 'Despegue controlado',
      definition: CONTROLLED_TAKEOFF,
    });
    expect(CONTROLLED_TAKEOFF_LESSON.definition.requirements).toEqual({
      aircraftId: RANGER_ID, configurationId: DEFAULT_CONFIGURATION_ID, windOn: false, cameraMode: 'pilot-station',
    });
    for (const [samples, context] of [[passingSamples, passing.context], [failingSamples, failing.context]] as const) {
      expect(CONTROLLED_TAKEOFF_LESSON.grade(samples, context)).toEqual(gradeControlledTakeoff(samples, context));
    }
    expect(CONTROLLED_TAKEOFF_LESSON.grade(passingSamples, passing.context)).toMatchObject({ passed: true, invalidReason: null });
    expect(CONTROLLED_TAKEOFF_LESSON.grade(failingSamples, failing.context)).toMatchObject({ passed: false, invalidReason: null });
  });
});

describe('Ordered registry (S1, S3)', () => {
  it('lists the five lessons in the owner-approved order with their titles', () => {
    expect(LESSON_REGISTRY.map((entry) => entry.id)).toEqual(ids);
    expect(LESSON_REGISTRY.map((entry) => entry.title)).toEqual([
      'Despegue controlado',
      'Vuelo recto y nivelado',
      'Viraje coordinado con altura constante',
      'Aproximación y aterrizaje',
      'Circuito completo: despegue, circuito y aterrizaje',
    ]);
    expect(LESSON_REGISTRY[0]).toBe(CONTROLLED_TAKEOFF_LESSON);
  });

  it('presents a fresh arc with only lesson 1 open and nobody passed', () => {
    const arc = new LessonArc();
    expect(arc.lessons.map(({ id, order, title }) => ({ id, order, title }))).toEqual(
      LESSON_REGISTRY.map(({ id, title }, index) => ({ id, order: index + 1, title })),
    );
    expect(status(arc)).toEqual([
      'controlled-takeoff:unlocked', 'straight-and-level:locked', 'coordinated-turn:locked',
      'approach-and-landing:locked', 'full-circuit:locked',
    ]);
    expect(arc.lessons.map(({ graded }) => graded)).toEqual([true, true, true, true, true]);
    expect(arc.nextLessonId).toBe('controlled-takeoff');
    expect(arc.completed).toBe(false);
  });
});

describe('Practice mode (S1)', () => {
  it('is unlocked from the start with all eight configurations, independent of any pass', () => {
    const arc = new LessonArc();
    expect(arc.practice).toBe(PRACTICE_MODE);
    expect(PRACTICE_MODE.unlocked).toBe(true);
    expect(PRACTICE_MODE.configurationIds).toEqual(CONFIGURATIONS.map(({ id }) => id));
    expect(PRACTICE_MODE.configurationIds).toHaveLength(8);
    expect(PRACTICE_MODE.configurationIds).toContain(DEFAULT_CONFIGURATION_ID);
    expect(status(arc)[0]).toBe('controlled-takeoff:unlocked');
    expect(arc.practice.unlocked).toBe(true);
  });
});

describe('Lesson 1 through the arc', () => {
  it('records the recorded passing fixture and unlocks lesson 2, leaving later lessons locked', () => {
    const arc = new LessonArc();
    const outcome = arc.submit('controlled-takeoff', passingSamples, defaultContext);
    expect(outcome).toMatchObject({ recorded: true, reason: 'passed', report: { passed: true, invalidReason: null } });
    expect(arc.isPassed('controlled-takeoff')).toBe(true);
    expect(status(arc)).toEqual([
      'controlled-takeoff:passed', 'straight-and-level:unlocked', 'coordinated-turn:locked',
      'approach-and-landing:locked', 'full-circuit:locked',
    ]);
    expect(arc.nextLessonId).toBe('straight-and-level');
  });

  it('does not record the recorded failing fixture, with the report returned and state unchanged', () => {
    const arc = new LessonArc();
    const outcome = arc.submit('controlled-takeoff', failingSamples, failing.context);
    expect(outcome).toMatchObject({ recorded: false, reason: 'not-passed', report: { passed: false } });
    expect(arc.isPassed('controlled-takeoff')).toBe(false);
    expect(status(arc)[0]).toBe('controlled-takeoff:unlocked');
    expect(status(arc)[1]).toBe('straight-and-level:locked');
  });

  it('does not record a crashed attempt even when the telemetry would pass', () => {
    const arc = new LessonArc();
    const outcome = arc.submit('controlled-takeoff', passingSamples, { ...defaultContext, crashed: true });
    expect(outcome).toMatchObject({ recorded: false, reason: 'not-passed', report: { passed: false, invalidReason: 'crashed' } });
    expect(arc.isPassed('controlled-takeoff')).toBe(false);
  });
});

describe('Locking (S2)', () => {
  it('refuses lesson N+1 until lesson N is passed, leaving every pass unchanged', () => {
    const arc = new LessonArc(fakeRegistry());
    for (const id of ids.slice(1)) {
      expect(arc.isUnlocked(id)).toBe(false);
      expect(arc.submit(id, flight, defaultContext)).toEqual({ recorded: false, reason: 'locked', report: null });
    }
    expect(status(arc)).toEqual(['controlled-takeoff:unlocked', ...ids.slice(1).map((id) => `${id}:locked`)]);
    expect(arc.nextLessonId).toBe('controlled-takeoff');
  });

  it('cannot skip: passing lesson 2 does not open lesson 4, and failing lesson 2 keeps lesson 3 shut', () => {
    const arc = new LessonArc(fakeRegistry());
    expect(arc.submit('controlled-takeoff', flight, defaultContext).recorded).toBe(true);
    expect(arc.submit('straight-and-level', [], defaultContext)).toMatchObject({ recorded: false, reason: 'not-passed' });
    expect(arc.isUnlocked('coordinated-turn')).toBe(false);
    expect(arc.submit('coordinated-turn', flight, defaultContext)).toMatchObject({ recorded: false, reason: 'locked' });
    expect(arc.submit('straight-and-level', flight, defaultContext).recorded).toBe(true);
    expect(arc.isUnlocked('coordinated-turn')).toBe(true);
    expect(arc.isUnlocked('approach-and-landing')).toBe(false);
    expect(arc.submit('approach-and-landing', flight, defaultContext)).toMatchObject({ recorded: false, reason: 'locked' });
    expect(arc.isPassed('approach-and-landing')).toBe(false);
  });

  it('can be walked from lesson 1 to lesson 5', () => {
    const arc = new LessonArc(fakeRegistry());
    for (const id of ids) {
      expect(arc.nextLessonId).toBe(id);
      expect(arc.completed).toBe(false);
      expect(arc.submit(id, flight, defaultContext)).toMatchObject({ recorded: true, reason: 'passed' });
    }
    expect(status(arc)).toEqual(ids.map((id) => `${id}:passed`));
    expect(arc.nextLessonId).toBeNull();
    expect(arc.completed).toBe(true);
  });

  it('keeps passed lessons open for re-flying without losing the pass on a later failure', () => {
    const arc = new LessonArc(fakeRegistry());
    arc.submit('controlled-takeoff', flight, defaultContext);
    expect(arc.submit('controlled-takeoff', [], defaultContext)).toMatchObject({ recorded: false, reason: 'not-passed' });
    expect(arc.isPassed('controlled-takeoff')).toBe(true);
    expect(arc.isUnlocked('straight-and-level')).toBe(true);
    expect(arc.submit('controlled-takeoff', flight, defaultContext)).toMatchObject({ recorded: true, reason: 'passed' });
    expect(status(arc).slice(0, 2)).toEqual(['controlled-takeoff:passed', 'straight-and-level:unlocked']);
  });

  it('answers unknown lesson ids without changing anything', () => {
    const arc = new LessonArc(fakeRegistry());
    expect(arc.submit('nope', flight, defaultContext)).toEqual({ recorded: false, reason: 'unknown-lesson', report: null });
    expect(arc.isUnlocked('nope')).toBe(false);
    expect(arc.isPassed('nope')).toBe(false);
    expect(status(arc)[0]).toBe('controlled-takeoff:unlocked');
  });

  it('refuses ungraded entries: a declared lesson cannot be passed before it has a grader', () => {
    const arc = new LessonArc([scripted('controlled-takeoff', 'Despegue controlado'), { id: 'declared', title: 'Declared' }, scripted('after', 'After')]);
    expect(arc.submit('controlled-takeoff', flight, defaultContext).recorded).toBe(true);
    expect(arc.submit('declared', flight, defaultContext)).toEqual({ recorded: false, reason: 'ungraded', report: null });
    expect(arc.isPassed('declared')).toBe(false);
    expect(arc.isUnlocked('after')).toBe(false);
  });
});

describe('The real arc, lessons 1 to 5 (S2, S3, S4)', () => {
  const submit = (arc: LessonArc, id: string, which: 'passing' | 'failing') => {
    const fixture = recorded.find((entry) => entry.id === id)![which];
    return arc.submit(id, frames(fixture.samples), fixture.context);
  };

  it('has a real grader behind every entry of the registry', () => {
    expect(LESSON_REGISTRY.every((entry) => 'grade' in entry && 'definition' in entry)).toBe(true);
    for (const entry of LESSON_REGISTRY) {
      expect(entry).toMatchObject({ definition: { id: entry.id, title: entry.title, provisional: true } });
    }
  });

  it('can be walked from lesson 1 to lesson 5 with the recorded passing flights', () => {
    const arc = new LessonArc();
    for (const { id } of recorded) {
      expect(arc.nextLessonId).toBe(id);
      expect(arc.completed).toBe(false);
      expect(submit(arc, id, 'passing')).toMatchObject({ recorded: true, reason: 'passed', report: { passed: true, invalidReason: null } });
    }
    expect(status(arc)).toEqual(ids.map((id) => `${id}:passed`));
    expect(arc.nextLessonId).toBeNull();
    expect(arc.completed).toBe(true);
  });

  it('keeps each next lesson locked after a recorded failing flight and records nothing', () => {
    const arc = new LessonArc();
    for (const [index, { id }] of recorded.entries()) {
      expect(submit(arc, id, 'failing')).toMatchObject({ recorded: false, reason: 'not-passed', report: { passed: false, invalidReason: null } });
      expect(arc.isPassed(id)).toBe(false);
      const next = ids[index + 1];
      if (next !== undefined) expect(arc.isUnlocked(next)).toBe(false);
      expect(submit(arc, id, 'passing').recorded).toBe(true);
      if (next !== undefined) expect(arc.isUnlocked(next)).toBe(true);
    }
    expect(arc.completed).toBe(true);
  });

  it('refuses every recorded passing flight when it is flown in a non-default configuration or with the PA-18', () => {
    for (const [index, { id }] of recorded.entries()) {
      const arc = new LessonArc();
      for (const { id: earlier } of recorded.slice(0, index)) submit(arc, earlier, 'passing');
      const fixture = recorded[index]!.passing;
      for (const override of [{ configurationId: CONFIGURATIONS.find((entry) => entry.id !== DEFAULT_CONFIGURATION_ID)!.id }, { aircraftId: PA18_ID }]) {
        expect(arc.submit(id, frames(fixture.samples), { ...fixture.context, ...override }))
          .toEqual({ recorded: false, reason: 'non-default-configuration', report: null });
      }
      expect(arc.isPassed(id)).toBe(false);
    }
  });

  it('grades fixtures recorded from the flight model, one passing and one failing flight per new lesson', () => {
    for (const { id, passing: good, failing: bad } of recorded.slice(1)) {
      for (const fixture of [good, bad]) {
        expect(fixture.provenance).toMatchObject({
          recorder: 'node --import ./tools/demo/hooks.mjs scripts/record-lesson-fixtures.ts',
          simulation: 'AppFlight(false), damage-aware stepOnce, telemetry recorder observed after every step',
          fixedStepSeconds: 0.004, sampleEverySteps: 25,
        });
        expect(fixture.context).toEqual({ ...defaultContext, crashed: false });
      }
      expect(LESSON_REGISTRY.find((entry) => entry.id === id)).toBeDefined();
    }
  });

  it('records lesson 2 from the same start the viewer places it at, throttle included, and no other lesson declares one', () => {
    for (const fixture of [straightPassing, straightFailing]) {
      expect(fixture.provenance.placement).toEqual(STRAIGHT_AND_LEVEL.start);
    }
    // Lessons 3 and 4 declare a placement and no throttle; lesson 5 starts on the strip.
    for (const fixture of [turnPassing, turnFailing, landingPassing, landingFailing]) {
      expect(Object.keys(fixture.provenance.placement)).not.toContain('throttle');
    }
    expect(circuitPassing.provenance.placement).toBeNull();
  });

  it('does not accept the passing flight of another lesson as a pass', () => {
    const arc = new LessonArc();
    submit(arc, 'controlled-takeoff', 'passing');
    const wrong = recorded[3]!.passing;
    expect(arc.submit('straight-and-level', frames(wrong.samples), wrong.context)).toMatchObject({ recorded: false, reason: 'not-passed' });
    expect(arc.isPassed('straight-and-level')).toBe(false);
  });
});

describe('Default configuration requirement (S2)', () => {
  const refusals: ReadonlyArray<[string, Partial<LessonAttemptContext>]> = [
    ...CONFIGURATIONS.filter(({ id }) => id !== DEFAULT_CONFIGURATION_ID)
      .map(({ id }): [string, Partial<LessonAttemptContext>] => [`configuration ${id}`, { configurationId: id }]),
    ['the PA-18', { aircraftId: PA18_ID }],
    ['the PA-18 with the default configuration id', { aircraftId: PA18_ID, configurationId: DEFAULT_CONFIGURATION_ID }],
  ];

  it('covers every non-default configuration and the PA-18', () => {
    expect(refusals).toHaveLength(7 + 2);
  });

  it.each(refusals)('refuses a passing lesson 1 flown with %s and records nothing', (_name, override) => {
    const arc = new LessonArc();
    const outcome = arc.submit('controlled-takeoff', passingSamples, { ...defaultContext, ...override });
    expect(outcome).toEqual({ recorded: false, reason: 'non-default-configuration', report: null });
    expect(arc.isPassed('controlled-takeoff')).toBe(false);
    expect(status(arc)).toEqual([
      'controlled-takeoff:unlocked', 'straight-and-level:locked', 'coordinated-turn:locked',
      'approach-and-landing:locked', 'full-circuit:locked',
    ]);
  });

  it.each(refusals)('refuses any later lesson flown with %s, even a scripted one that would pass', (_name, override) => {
    const arc = new LessonArc(fakeRegistry());
    arc.submit('controlled-takeoff', flight, defaultContext);
    const outcome = arc.submit('straight-and-level', flight, { ...defaultContext, ...override });
    expect(outcome).toEqual({ recorded: false, reason: 'non-default-configuration', report: null });
    expect(arc.isPassed('straight-and-level')).toBe(false);
    expect(arc.isUnlocked('coordinated-turn')).toBe(false);
    expect(arc.isPassed('controlled-takeoff')).toBe(true);
  });

  it('does not erase an existing pass when a later non-default flight is refused', () => {
    const arc = new LessonArc(fakeRegistry());
    arc.submit('controlled-takeoff', flight, defaultContext);
    arc.submit('controlled-takeoff', flight, { ...defaultContext, aircraftId: PA18_ID });
    expect(arc.isPassed('controlled-takeoff')).toBe(true);
  });

  it('reports the lock before the configuration when both apply, and still records nothing', () => {
    const arc = new LessonArc(fakeRegistry());
    expect(arc.submit('straight-and-level', flight, { ...defaultContext, aircraftId: PA18_ID }))
      .toEqual({ recorded: false, reason: 'locked', report: null });
  });
});

describe('Session-only pass state', () => {
  it('belongs to each arc instance: a new arc starts with no passes and shares nothing', () => {
    const first = new LessonArc();
    first.submit('controlled-takeoff', passingSamples, defaultContext);
    const second = new LessonArc();
    expect(first.isPassed('controlled-takeoff')).toBe(true);
    expect(second.isPassed('controlled-takeoff')).toBe(false);
    expect(status(second)[1]).toBe('straight-and-level:locked');
  });

  it('keeps no persistent storage (durable storage belongs to M9)', async () => {
    const { readFileSync } = await import('node:fs');
    for (const file of ['arc.ts', 'lesson.ts']) {
      const source = readFileSync(new URL(`../../src/lessons/${file}`, import.meta.url), 'utf8');
      expect(source).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie|node:fs/);
    }
  });

  it('keeps the report of a refused attempt from mutating the caller telemetry', () => {
    const before = JSON.stringify(passing.samples);
    new LessonArc().submit('controlled-takeoff', passingSamples, defaultContext);
    expect(JSON.stringify(passing.samples)).toBe(before);
  });
});

describe('the diagnosis rules each lesson asks for (M8, S5)', () => {
  const lessons = [
    CONTROLLED_TAKEOFF_LESSON, STRAIGHT_AND_LEVEL_LESSON, COORDINATED_TURN_LESSON,
    APPROACH_AND_LANDING_LESSON, FULL_CIRCUIT_LESSON,
  ];
  const declared = new Set(DIAGNOSIS_RULES.map(({ id }) => id));

  it('names only rules the engine declares, so a typo is refused instead of silently skipped', () => {
    for (const lesson of lessons) {
      expect(lesson.definition.diagnosisRuleIds.filter((id) => !declared.has(id)), lesson.id).toEqual([]);
    }
  });

  it('wires stall everywhere and the landing rules on the two landing lessons', () => {
    expect(lessons.map(({ definition }) => definition.diagnosisRuleIds)).toEqual([
      ['stall'],
      ['stall'],
      ['stall'],
      ['stall', 'excess-sink', 'approach-slow', 'thrust-lost'],
      ['stall', 'excess-sink', 'approach-slow', 'thrust-lost'],
    ]);
    // The lessons fly in still air, so the crosswind rule stays a free-flight explanation.
    expect(lessons.some(({ definition }) => definition.diagnosisRuleIds.includes('crosswind'))).toBe(false);
  });

  it('refuses an id no rule declares instead of silently skipping that explanation', () => {
    const context = { aircraft: defaultAircraft().aircraft, runwayHeadingRad: 0 };
    expect(() => diagnose(flight, context, ['stall', 'nope'])).toThrow('Unknown diagnosis rule "nope".');
  });
});

describe('criteria revisions (M9, S6)', () => {
  it('gives every definition a positive integer revision, and pins lesson 2 at 2 and the rest at 1', () => {
    const revisions = LESSON_REGISTRY.map((entry) => ('definition' in entry ? entry.definition.revision : null));
    expect(revisions).toEqual([1, 2, 1, 1, 1]);
    for (const entry of LESSON_REGISTRY) expect('definition' in entry && Number.isInteger(entry.definition.revision)).toBe(true);
  });

  it('keeps the revision on the frozen definition each lesson module exports', () => {
    expect(CONTROLLED_TAKEOFF.revision).toBe(1);
    expect(STRAIGHT_AND_LEVEL.revision).toBe(2);
    expect(CONTROLLED_TAKEOFF_LESSON.definition.revision).toBe(1);
    expect(STRAIGHT_AND_LEVEL_LESSON.definition.revision).toBe(2);
  });

  it('numbers lesson 2 as 2 because its criteria changed on 2026-12-11: the 8 m altitude band and the cruise start', () => {
    expect(STRAIGHT_AND_LEVEL.criteria.altitude.maxDeviationM).toBe(8);
    expect(STRAIGHT_AND_LEVEL.start.throttle).toBe(0.5);
    // Lessons 3 and 4 declare a start placement and keep revision 1.
    for (const lesson of [COORDINATED_TURN_LESSON, APPROACH_AND_LANDING_LESSON, FULL_CIRCUIT_LESSON]) {
      expect(lesson.definition.revision).toBe(1);
    }
  });
});

/**
 * Restoring stored progress (M9, T3, S6).
 *
 * The arc is where a pass lives, and the stored record is the only other source of one: `restore`
 * hydrates the arc from it at startup, so the following lessons unlock before the page has flown
 * anything. It hydrates, it does not grade: no rule for a new pass is bypassed, an id the arc does
 * not hold is refused rather than invented, and a stored pass stays valid after a criteria change
 * (owner decision Q4) because the revision it was earned under lives in the record, not here.
 */
describe('restoring stored progress (M9, T3, S6)', () => {
  it('marks the stored lessons passed, so the following lessons unlock', () => {
    const arc = new LessonArc();
    expect(arc.restore(['controlled-takeoff', 'straight-and-level'])).toEqual([]);
    expect(status(arc)).toEqual([
      'controlled-takeoff:passed', 'straight-and-level:passed', 'coordinated-turn:unlocked',
      'approach-and-landing:locked', 'full-circuit:locked',
    ]);
    expect(arc.nextLessonId).toBe('coordinated-turn');
    expect(arc.completed).toBe(false);
  });

  it('unlocks the next lesson after a stored pass even when the criteria revision moved on (Q4)', () => {
    const arc = new LessonArc();
    arc.restore(['controlled-takeoff', 'straight-and-level']);
    // Lesson 2's criteria changed on 2026-12-11 and are at revision 2; the stored pass still counts.
    expect(STRAIGHT_AND_LEVEL_LESSON.definition.revision).toBe(2);
    expect(arc.isPassed('straight-and-level')).toBe(true);
    expect(arc.isUnlocked('coordinated-turn')).toBe(true);
    expect(arc.submit('coordinated-turn', frames(turnPassing.samples), turnPassing.context))
      .toMatchObject({ recorded: true, reason: 'passed' });
  });

  it('refuses ids the arc does not hold and entries with no grader, changing nothing for them', () => {
    const arc = new LessonArc([
      ...fakeRegistry().slice(0, 2), { id: 'declared', title: 'Declared' }, scripted('after', 'After'),
    ]);
    expect(arc.restore(['controlled-takeoff', 'straight-and-level', 'nope', 'declared']))
      .toEqual(['nope', 'declared']);
    expect(status(arc)).toEqual([
      'controlled-takeoff:passed', 'straight-and-level:passed', 'declared:unlocked', 'after:locked',
    ]);
    expect(arc.isPassed('nope')).toBe(false);
    // The declared entry is open but has no grader, so a stored pass cannot be restored for it —
    // and the lesson after it stays shut, exactly as it would after a flight there.
    expect(arc.isPassed('declared')).toBe(false);
    expect(arc.isUnlocked('after')).toBe(false);
  });

  it('bypasses no rule for a new pass, and a failing flight never withdraws a restored one', () => {
    const arc = new LessonArc();
    arc.restore(['controlled-takeoff']);
    const other = CONFIGURATIONS.find(({ id }) => id !== DEFAULT_CONFIGURATION_ID)!;
    expect(arc.submit('straight-and-level', frames(straightPassing.samples), { ...straightPassing.context, configurationId: other.id }))
      .toEqual({ recorded: false, reason: 'non-default-configuration', report: null });
    expect(arc.isPassed('straight-and-level')).toBe(false);
    expect(arc.submit('controlled-takeoff', failingSamples, failing.context))
      .toMatchObject({ recorded: false, reason: 'not-passed' });
    expect(arc.isPassed('controlled-takeoff')).toBe(true);
  });

  it('leaves a fresh arc untouched when there is nothing to restore, and is idempotent', () => {
    const arc = new LessonArc();
    expect(arc.restore([])).toEqual([]);
    expect(arc.nextLessonId).toBe('controlled-takeoff');
    arc.restore(['controlled-takeoff']);
    const before = status(arc);
    expect(arc.restore(['controlled-takeoff'])).toEqual([]);
    expect(status(arc)).toEqual(before);
  });
});

/**
 * Replacing the arc with an imported record (M9 T5, S5).
 *
 * An import REPLACES the progress, so the arc must stop claiming a pass the file does not hold —
 * `restore` alone would only ever add. `replace` clears everything and then restores the given ids,
 * with `restore`'s own refusals: an id the arc does not hold, or one with no grader, is reported and
 * ignored, and no rule for earning a new pass is bypassed.
 */
describe('replacing the arc with an imported record (M9, T5, S5)', () => {
  it('clears every pass and keeps exactly the ones it is given, unlocking what follows them', () => {
    const arc = new LessonArc();
    arc.restore(['controlled-takeoff', 'straight-and-level']);
    expect(arc.replace(['controlled-takeoff', 'coordinated-turn'])).toEqual([]);
    expect(status(arc)).toEqual([
      'controlled-takeoff:passed', 'straight-and-level:unlocked', 'coordinated-turn:passed',
      'approach-and-landing:unlocked', 'full-circuit:locked',
    ]);
    expect(arc.nextLessonId).toBe('straight-and-level');
    expect(arc.completed).toBe(false);
  });

  it('empties the arc when the imported record holds no pass, without locking lesson 1', () => {
    const arc = new LessonArc();
    arc.restore(['controlled-takeoff', 'straight-and-level']);
    expect(arc.replace([])).toEqual([]);
    expect(status(arc)).toEqual([
      'controlled-takeoff:unlocked', 'straight-and-level:locked', 'coordinated-turn:locked',
      'approach-and-landing:locked', 'full-circuit:locked',
    ]);
    expect(arc.isPassed('controlled-takeoff')).toBe(false);
    expect(arc.nextLessonId).toBe('controlled-takeoff');
  });

  it('refuses ids the arc does not hold and entries with no grader, exactly like restore', () => {
    const arc = new LessonArc([
      ...fakeRegistry().slice(0, 2), { id: 'declared', title: 'Declared' }, scripted('after', 'After'),
    ]);
    arc.restore(['controlled-takeoff', 'straight-and-level']);
    expect(arc.replace(['controlled-takeoff', 'nope', 'declared'])).toEqual(['nope', 'declared']);
    // `declared` is where it always was: the entry before it was not passed, so it stays locked,
    // and the entry with no grader cannot be passed by a file either.
    expect(status(arc)).toEqual([
      'controlled-takeoff:passed', 'straight-and-level:unlocked', 'declared:locked', 'after:locked',
    ]);
  });

  it('bypasses no rule for a later pass and never unbends a lock the imported passes did not open', () => {
    const arc = new LessonArc();
    arc.replace(['controlled-takeoff']);
    const other = CONFIGURATIONS.find(({ id }) => id !== DEFAULT_CONFIGURATION_ID)!;
    expect(arc.submit('straight-and-level', frames(straightPassing.samples), { ...straightPassing.context, configurationId: other.id }))
      .toEqual({ recorded: false, reason: 'non-default-configuration', report: null });
    expect(arc.isPassed('straight-and-level')).toBe(false);
    expect(arc.submit('coordinated-turn', frames(turnPassing.samples), turnPassing.context))
      .toEqual({ recorded: false, reason: 'locked', report: null });
    expect(arc.submit('controlled-takeoff', frames(passing.samples), passing.context))
      .toMatchObject({ recorded: true, reason: 'passed' });
  });

  it('is idempotent for the same ids and leaves the arc of another import alone', () => {
    const arc = new LessonArc();
    arc.replace(['controlled-takeoff', 'straight-and-level']);
    const once = status(arc);
    expect(arc.replace(['controlled-takeoff', 'straight-and-level'])).toEqual([]);
    expect(status(arc)).toEqual(once);
    const other = new LessonArc();
    other.replace(['full-circuit']);
    expect(arc.isPassed('full-circuit')).toBe(false);
    expect(status(other)[4]).toBe('full-circuit:passed');
  });
});
