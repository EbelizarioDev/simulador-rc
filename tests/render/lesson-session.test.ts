/**
 * The lesson arc in the viewer (M7 T3, S1–S3): the session that walks the five lessons, the
 * wiring that enters one, and the airborne start. Flights are the recorded fixtures (the same
 * grading path as the viewer's: telemetry samples through the arc) or the real `AppFlight`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AIRCRAFT, AppFlight } from '../../src/app/flight';
import { Pilot } from '../../src/app/input';
import { lessonFlightHost } from '../../src/app/lesson-flight';
import { LessonSession, PRACTICE_ID, lockedDuringAttempt, type LessonSessionHost } from '../../src/app/lesson-session';
import { SAVE_FAILED_NOTICE, ProgressKeeper } from '../../src/app/progress-keeper';
import { createMemoryStore } from '../../src/persistence/memory-store';
import {
  EMPTY_PROGRESS, passedLessonIds, recordAttempt, summarizeReport, type AttemptSummary, type ProgressRecord,
} from '../../src/persistence/progress';
import { DEFAULT_SELECTOR_STATE, SelectorPanel, aircraftFor, withAxisItem } from '../../src/app/selector';
import { FIXED_STEP_SECONDS } from '../../src/core/simulation';
import { configurationEntryOf } from '../../src/app/configuration';
import { PA18_ID, RANGER_ID } from '../../src/data/aircraft/registry';
import { CONFIGURATIONS, DEFAULT_CONFIGURATION_ID } from '../../src/data/config';
import { LESSON_REGISTRY, LessonArc, PRACTICE_MODE } from '../../src/lessons/arc';
import { CONTROLLED_TAKEOFF_LESSON } from '../../src/lessons/controlled-takeoff';
import { STRAIGHT_AND_LEVEL } from '../../src/lessons/straight-and-level';
import { APPROACH_AND_LANDING } from '../../src/lessons/approach-and-landing';
import type { Lesson, LessonAttemptContext, LessonSample } from '../../src/lessons/lesson';
import { diagnose } from '../../src/diagnosis/engine';
import type { TelemetryFrame } from '../../src/sim/telemetry';
import controlledPassing from '../fixtures/lessons/controlled-takeoff-passing.json';
import controlledFailing from '../fixtures/lessons/controlled-takeoff-failing.json';
import straightPassing from '../fixtures/lessons/straight-and-level-passing.json';
import straightFailing from '../fixtures/lessons/straight-and-level-failing.json';
import turnPassing from '../fixtures/lessons/coordinated-turn-passing.json';
import turnFailing from '../fixtures/lessons/coordinated-turn-failing.json';
import landingPassing from '../fixtures/lessons/approach-and-landing-passing.json';
import landingFailing from '../fixtures/lessons/approach-and-landing-failing.json';
import circuitPassing from '../fixtures/lessons/full-circuit-passing.json';
import circuitFailing from '../fixtures/lessons/full-circuit-failing.json';
import stallFailing from '../fixtures/diagnosis/stall-failing.json';
import stallPassing from '../fixtures/diagnosis/stall-passing.json';
import sinkFailing from '../fixtures/diagnosis/excess-sink-failing.json';
import crosswindFailing from '../fixtures/diagnosis/crosswind-failing.json';

interface Fixture { samples: unknown; context: LessonAttemptContext }
const arcFlights: readonly { id: string; passing: Fixture; failing: Fixture }[] = [
  { id: 'controlled-takeoff', passing: controlledPassing, failing: controlledFailing },
  { id: 'straight-and-level', passing: straightPassing, failing: straightFailing },
  { id: 'coordinated-turn', passing: turnPassing, failing: turnFailing },
  { id: 'approach-and-landing', passing: landingPassing, failing: landingFailing },
  { id: 'full-circuit', passing: circuitPassing, failing: circuitFailing },
];
const framesOf = (fixture: Fixture) => fixture.samples as readonly LessonSample[];

/** One attempt exactly as the session reported it to the host's recorder (M9, T3). */
interface ReportedAttempt {
  readonly lessonId: string;
  readonly summary: AttemptSummary;
}

/**
 * A viewer whose flight is a recorded fixture: `enter` loads the first frame, `play` feeds the rest.
 *
 * `report` is the host's own recorder, wired as the viewer wires it: the session reports what a
 * finished, graded attempt earned and the test decides what to do with it.
 */
function recordedViewer(arc = new LessonArc(), report?: (lessonId: string, summary: AttemptSummary) => void) {
  let sample: LessonSample | undefined;
  let context: LessonAttemptContext = controlledPassing.context;
  let fixture: Fixture = controlledPassing;
  // The flight's own five seconds of telemetry, which the diagnosis reads; empty until a test records one.
  let recorded: readonly TelemetryFrame[] = [];
  const entered: string[] = [];
  const attempts: ReportedAttempt[] = [];
  const left = vi.fn();
  const host: LessonSessionHost = {
    enter: (lesson: Lesson) => { entered.push(lesson.id); sample = framesOf(fixture)[0]; context = { ...fixture.context }; },
    leave: left,
    read: () => ({ sample, context }),
    recording: () => ({ frames: recorded, aircraft: AIRCRAFT }),
    changed: vi.fn(),
    record: (lessonId, summary) => { attempts.push({ lessonId, summary }); report?.(lessonId, summary); },
  };
  const session = new LessonSession(host, arc);
  return {
    session, entered, left, attempts,
    /** Pick the flight the pilot is about to fly, then start the attempt. */
    startWith: (next: Fixture) => { fixture = next; session.start(); },
    /** Feed the recorded frames one by one, as the fixed step does (each seen twice, like a repeated latest frame). */
    play: (frames = framesOf(fixture).slice(1)) => {
      for (const next of frames) {
        if (!session.active) return;
        sample = next;
        session.observe();
        session.observe();
      }
    },
    change: (next: Partial<LessonAttemptContext>) => { context = { ...context, ...next }; },
    /** What the flight's own recorder holds when the attempt ends. */
    record: (frames: unknown) => { recorded = frames as readonly TelemetryFrame[]; },
  };
}

const status = (session: LessonSession) => session.arc.lessons.map(({ order, title, status: state }) => `${order} ${title} ${state}`);

describe('the lesson menu lists the arc (S3) and its locks (S1)', () => {
  it('lists the five lessons in the owner-approved order, only the first one open, practice open from the start', () => {
    const { session } = recordedViewer();
    expect(status(session)).toEqual([
      '1 Despegue controlado unlocked',
      '2 Vuelo recto y nivelado locked',
      '3 Viraje coordinado con altura constante locked',
      '4 Aproximación y aterrizaje locked',
      '5 Circuito completo: despegue, circuito y aterrizaje locked',
    ]);
    expect(session.arc.lessons.map(({ id }) => id)).toEqual(arcFlights.map(({ id }) => id));
    expect(PRACTICE_MODE.unlocked).toBe(true);
    expect(PRACTICE_MODE.configurationIds).toHaveLength(8);
    expect(session.select(PRACTICE_ID)).toBe(true);
  });

  it('refuses to open or start a locked lesson', () => {
    const { session, entered } = recordedViewer();
    expect(session.select('straight-and-level')).toBe(false);
    expect(session.selectedId).toBe('controlled-takeoff');
    expect(session.lines[0]).toBe('Empezar en la pista, mantener la dirección durante la carrera y establecer un ascenso. El informe separará la carrera del ascenso.');
    expect(entered).toEqual([]);
  });

  it('practice is open at the start, offers no attempt and says the eight configurations stay in the Aircraft menu', () => {
    const { session, entered } = recordedViewer();
    session.select(PRACTICE_ID);
    expect(session.selectedId).toBe(PRACTICE_ID);
    expect(session.lines.join(' ')).toContain('Práctica libre');
    expect(session.lines.join(' ')).toContain('ocho configuraciones');
    session.start();
    expect(session.active).toBe(false);
    expect(entered).toEqual([]);
  });

  it('shows the criteria of the selected lesson before flight, from its definition', () => {
    const { session } = recordedViewer(passedUpTo(1));
    session.select('straight-and-level');
    expect(session.lines).toContain('Altura: Desviación máxima respecto a la altura inicial ≤ 8 m.');
    expect(session.lines.at(-1)).toBe('Sesión: sin aprobado.');
  });
});

function passedUpTo(count: number): LessonArc {
  const arc = new LessonArc();
  for (const { id, passing } of arcFlights.slice(0, count)) {
    expect(arc.submit(id, framesOf(passing), passing.context).recorded).toBe(true);
  }
  return arc;
}

describe('walking the arc 1 → 5 in the viewer', () => {
  it('passes each lesson with its recorded passing flight and unlocks the next one', () => {
    const { session, entered, left, startWith, play } = recordedViewer();
    arcFlights.forEach(({ id, passing }, index) => {
      expect(session.select(id)).toBe(true);
      startWith(passing);
      expect(session.active).toBe(true);
      play();
      if (session.active) session.finish(); // lessons 4 and 5 end by themselves, once the aircraft has stopped
      expect(session.lines[0]).toBe('Aprobado.');
      expect(session.sessionPassed).toBe(true);
      expect(session.arc.isPassed(id)).toBe(true);
      const next = arcFlights[index + 1];
      if (next !== undefined) expect(session.arc.isUnlocked(next.id)).toBe(true);
      session.brief();
    });
    expect(entered).toEqual(arcFlights.map(({ id }) => id));
    expect(left).toHaveBeenCalledTimes(5);
    expect(session.arc.completed).toBe(true);
    expect(status(session).every((line) => line.endsWith(' passed'))).toBe(true);
  });

  it.each(arcFlights.map(({ id }, index) => [index, id] as const))('a failing flight of lesson %i (%s) is graded and unlocks nothing', (index, id) => {
    const { session, startWith, play } = recordedViewer(passedUpTo(index));
    session.select(id);
    startWith(arcFlights[index]!.failing);
    play();
    if (session.active) session.finish();
    expect(session.lines[0]).toBe('No aprobado.');
    expect(session.sessionPassed).toBe(false);
    expect(session.arc.isPassed(id)).toBe(false);
    const next = arcFlights[index + 1];
    if (next !== undefined) expect(session.arc.isUnlocked(next.id)).toBe(false);
  });

  it('shows a debrief with measured evidence for each phase of the lesson just flown', () => {
    const { session, startWith, play } = recordedViewer(passedUpTo(2));
    session.select('coordinated-turn');
    startWith(turnPassing);
    play();
    session.finish();
    expect(session.lines).toEqual([
      'Aprobado.',
      'Viraje: cumplido · salida en posición: sí · sentido: izquierda · cambio de rumbo 102,13° · inclinación máx. 28,65° · inclinación final 0,00° · velocidad del aire mín. 12,73 m/s.',
      'Altura: cumplido · desviación máx. 1,17 m.',
      'Coordinación: cumplido · derrape máx. 1,16° · tiempo inclinado 4,70 s.',
      'Sesión: aprobado.',
    ]);
  });
});

describe('a landing attempt ends only when the aircraft stops', () => {
  const rollout = APPROACH_AND_LANDING.criteria.rollout;
  const frames = framesOf(landingPassing);
  const touchdownIndex = frames.findIndex(({ time }) => time === 8.8);

  it('stays open through touchdown and the roll, then closes by itself with the rollout graded', () => {
    const { session, startWith, play } = recordedViewer(passedUpTo(3));
    session.select('approach-and-landing');
    startWith(landingPassing);
    play(frames.slice(1, touchdownIndex + 1)); // down at last
    expect(session.active).toBe(true);
    const moving = frames.slice(touchdownIndex + 1).findIndex(({ velocity }) => Math.hypot(velocity.x, velocity.y) <= rollout.maxFinalSpeedMs);
    expect(moving).toBeGreaterThan(2); // a real roll before the stop
    play(frames.slice(touchdownIndex + 1, touchdownIndex + moving + 1));
    expect(session.active).toBe(true);
    play(frames.slice(touchdownIndex + moving + 1, touchdownIndex + moving + 2));
    expect(session.active).toBe(false);
    expect(session.lines[0]).toBe('Aprobado.');
    expect(session.lines.some((line) => line.startsWith('Recorrido: cumplido'))).toBe(true);
  });

  it('does not end a lesson that is not a landing', () => {
    const { session, startWith, play } = recordedViewer();
    startWith(controlledPassing);
    play();
    expect(session.active).toBe(true);
  });

  it('a hard bouncing landing is graded once it has stopped and does not unlock lesson 5', () => {
    const { session, startWith, play } = recordedViewer(passedUpTo(3));
    session.select('approach-and-landing');
    startWith(landingFailing);
    play();
    expect(session.active).toBe(false);
    expect(session.lines[0]).toBe('No aprobado.');
    expect(session.arc.isUnlocked('full-circuit')).toBe(false);
  });
});

describe('lessons refuse a non-default configuration (S2)', () => {
  const other = CONFIGURATIONS.find(({ id }) => id !== DEFAULT_CONFIGURATION_ID)!;

  it.each([
    ['another configuration of the Ranger', { configurationId: other.id }],
    ['the Cub', { aircraftId: PA18_ID }],
  ])('a pass flown with %s is not recorded and unlocks nothing', (_name, change) => {
    const { session, left, startWith, change: set, play } = recordedViewer();
    startWith(controlledPassing);
    play(framesOf(controlledPassing).slice(1, 30));
    set(change);
    session.observe();
    expect(session.active).toBe(false);
    expect(session.lines[0]).toBe('Intento invalidado: cambiaron las condiciones.');
    expect(session.lines.at(-1)).toBe('Sesión: sin aprobado.');
    expect(session.sessionPassed).toBe(false);
    expect(session.arc.isUnlocked('straight-and-level')).toBe(false);
    expect(left).toHaveBeenCalledTimes(1);
  });

  it('refuses the pass even if the configuration changed only at the end of a perfect flight', () => {
    const { session, startWith, change, play } = recordedViewer();
    startWith(controlledPassing);
    play();
    change({ configurationId: other.id });
    session.finish();
    expect(session.lines[0]).toBe('Intento invalidado: cambiaron las condiciones.');
    expect(session.arc.isPassed('controlled-takeoff')).toBe(false);
  });

  it('flies the same recording in the default configuration and records it', () => {
    const { session, startWith, play } = recordedViewer();
    startWith(controlledPassing);
    play();
    session.finish();
    expect(session.arc.isPassed('controlled-takeoff')).toBe(true);
  });
});

describe('what stays available during an attempt', () => {
  it('keeps the brakes, throttle and sticks, and locks only reset, wind, camera and aircraft change', () => {
    expect(['KeyB', 'KeyW', 'KeyT', 'ArrowUp', 'KeyF'].map(lockedDuringAttempt)).toEqual([false, false, false, false, false]);
    expect(['KeyR', 'KeyG', 'KeyC', 'KeyM'].map(lockedDuringAttempt)).toEqual([true, true, true, true]);
  });
});

class FakeElement {
  children: FakeElement[] = [];
  textContent = '';
  className = '';
  title = '';
  type = '';
  disabled = false;
  append(...nodes: FakeElement[]) { this.children.push(...nodes); }
  replaceChildren(...nodes: FakeElement[]) { this.children = nodes; }
  addEventListener() {}
  setAttribute() {}
  blur() {}
}

afterEach(() => { vi.unstubAllGlobals(); });

/** The viewer's own wiring: the real flight and selector, a camera stand-in, the session over them. */
function viewerOnRealFlight() {
  vi.stubGlobal('document', { createElement: () => new FakeElement() });
  const flight = new AppFlight(false);
  const pilot = new Pilot(flight.aircraft);
  let aircraftId: string = RANGER_ID;
  const camera = { mode: 'chase' as string, setMode(mode: string) { camera.mode = mode; } };
  const selector: SelectorPanel = new SelectorPanel(new FakeElement() as unknown as HTMLElement, DEFAULT_SELECTOR_STATE, (state, aircraft) => {
    aircraftId = state.aircraftId;
    flight.selectAircraft(aircraft);
    pilot.useAircraft(aircraft);
    pilot.centre();
  });
  const host = lessonFlightHost({
    flight, selector, aircraftId: () => aircraftId, setWind: (on) => flight.setWind(on),
    setThrottle: (position) => pilot.setThrottle(position),
    cameras: () => camera as never, changed: () => {},
  });
  return { flight, pilot, selector, camera, host };
}

/** A session over the real wiring, with the lessons before the one under test already passed. */
function sessionOnRealFlight(passed: number) {
  const viewer = viewerOnRealFlight();
  return { ...viewer, session: new LessonSession(viewer.host, passedUpTo(passed)) };
}

describe('entering a lesson from practice', () => {
  const nitroBalsa = withAxisItem(withAxisItem(DEFAULT_SELECTOR_STATE, 'power', 'nitro'), 'structure', 'balsa');

  it.each(arcFlights.map(({ id }) => id))('%s: always starts in the default Ranger configuration, still air, pilot-station view', (id) => {
    const { flight, selector, camera, session } = sessionOnRealFlight(4);
    selector.choose(nitroBalsa);
    flight.setWind(true);
    expect(configurationEntryOf(flight.aircraft)?.configuration.id).not.toBe(DEFAULT_CONFIGURATION_ID);
    session.select(id);
    session.start();
    expect(session.active).toBe(true);
    expect(selector.choice).toEqual(DEFAULT_SELECTOR_STATE);
    expect(flight.aircraft).toBe(aircraftFor(DEFAULT_SELECTOR_STATE));
    expect(flight.windOn).toBe(false);
    expect(camera.mode).toBe(arcFlights.find((flightOfLesson) => flightOfLesson.id === id)!.passing.context.cameraMode);
    expect(camera.mode).toBe('pilot-station');
    selector.choose(nitroBalsa); // locked: the selector does nothing while an attempt runs
    expect(selector.choice).toEqual(DEFAULT_SELECTOR_STATE);
    session.abort();
    expect(session.active).toBe(false);
    // Back to practice: the choice, the wind and the view the pilot had come back.
    expect(selector.choice).toEqual(nitroBalsa);
    expect(flight.windOn).toBe(true);
    expect(camera.mode).toBe('chase');
  });
});

describe('the airborne start of lessons 2–4', () => {
  it('places the aircraft at the definition start and restarts the telemetry recording there', () => {
    const flight = new AppFlight(false);
    flight.controls = { throttle: 1, elevator: 0, aileron: 0, rudder: 0 };
    for (let step = 0; step < 250; step += 1) flight.stepOnce(); // a second on the strip first
    expect(flight.telemetry.frames().length).toBeGreaterThan(50);
    flight.startAt(STRAIGHT_AND_LEVEL.start);
    expect(flight.telemetry.size()).toBe(1);
    const first = flight.telemetry.latest()!;
    expect(first.time).toBe(0);
    expect(first.position).toEqual({ x: 0, y: 0, z: -40 });
    expect(first.airspeed).toBeCloseTo(13.5, 3);
    expect(flight.crashed).toBe(false);
    expect(flight.brakes).toBe(0);
    flight.stepOnce();
    expect(flight.state.time).toBeCloseTo(0.004, 6);
  });

  it('puts the nose on the declared heading', () => {
    const flight = new AppFlight(false);
    flight.startAt({ ...APPROACH_AND_LANDING.start, headingDeg: 90 });
    const first = flight.telemetry.latest()!;
    expect(first.velocity.x).toBeCloseTo(0, 6);
    expect(first.velocity.y).toBeCloseTo(APPROACH_AND_LANDING.start.airspeedMs, 6);
  });

  it('lesson 2 flown on the real flight: grading starts at the placement, t = 0, and a cancelled attempt shows its evidence', () => {
    const { flight, session } = sessionOnRealFlight(1);
    session.select('straight-and-level');
    session.start();
    expect(flight.state.position.z).toBe(-40);
    for (let step = 0; step < 1250; step += 1) { // 5 s
      flight.controls = { throttle: 0.5, elevator: 0, aileron: 0, rudder: 0 };
      flight.stepOnce();
      session.observe();
    }
    session.abort();
    expect(session.lines[0]).toBe('Intento cancelado.');
    expect(session.lines[1]).toMatch(/^Tramo: no cumplido · salida en posición: sí · duración [45],\d\d s\.$/);
    expect(session.sessionPassed).toBe(false);
    // Lesson 1's start is the strip, not the air.
    session.select('controlled-takeoff');
    session.start();
    expect(flight.state.position.z).toBeCloseTo(-0.133, 2);
    session.abort();
  });

  it('declares an airborne start for lessons 2–4 only; lessons 1 and 5 keep the runway start', () => {
    expect(LESSON_REGISTRY.map((entry) => ('definition' in entry ? entry.definition.start !== undefined : null)))
      .toEqual([false, true, true, true, false]);
  });

  it('starts lesson 2 at cruise power and hands the same lever to the pilot, who keeps it on the first step', () => {
    const { flight, pilot, session } = sessionOnRealFlight(1);
    session.select('straight-and-level');
    session.start();
    expect(flight.controls.throttle).toBe(STRAIGHT_AND_LEVEL.start.throttle);
    expect(flight.state.thrust).toBeGreaterThan(0);
    expect(pilot.controls().throttle).toBe(STRAIGHT_AND_LEVEL.start.throttle);
    // The viewer's own first step reads the pilot's lever, not a closed one.
    pilot.tick(FIXED_STEP_SECONDS);
    flight.controls = pilot.controls();
    expect(flight.controls.throttle).toBe(STRAIGHT_AND_LEVEL.start.throttle);
    session.abort();
  });
});

describe('the diagnosis in the debrief (M8, S5)', () => {
  const diagnosisContext = { aircraft: AIRCRAFT, runwayHeadingRad: 0 };
  const recordedFrames = (fixture: { frames: unknown }) => fixture.frames as readonly TelemetryFrame[];
  const expected = (fixture: { frames: unknown }, ids: readonly string[]) =>
    diagnose(recordedFrames(fixture), diagnosisContext, ids).map(({ text }) => text);

  it('explains a failing attempt after the measured phases, with the rules the lesson asks for', () => {
    const { session, startWith, play, record } = recordedViewer(passedUpTo(1));
    session.select('straight-and-level');
    record(recordedFrames(stallFailing));
    startWith(straightFailing);
    play();
    session.finish();
    const findings = expected(stallFailing, ['stall']);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toContain('Entraste en pérdida');
    expect(session.lines[0]).toBe('No aprobado.');
    expect(session.lines.slice(-3, -1)).toEqual(['Diagnóstico', findings[0]]);
  });

  it('adds no diagnosis section to a clean attempt', () => {
    const { session, startWith, play, record } = recordedViewer(passedUpTo(1));
    session.select('straight-and-level');
    record(recordedFrames(stallPassing));
    startWith(straightPassing);
    play();
    session.finish();
    expect(session.lines[0]).toBe('Aprobado.');
    expect(session.lines).not.toContain('Diagnóstico');
  });

  it('reports only the rules the lesson asks for: the free-flight crosswind is not this lesson’s explanation', () => {
    expect(diagnose(recordedFrames(crosswindFailing), diagnosisContext, STRAIGHT_AND_LEVEL.diagnosisRuleIds)).toEqual([]);
    expect(diagnose(recordedFrames(crosswindFailing), diagnosisContext).map(({ ruleId }) => ruleId)).toEqual(['crosswind']);
    const { session, startWith, play, record } = recordedViewer(passedUpTo(1));
    session.select('straight-and-level');
    record(recordedFrames(crosswindFailing));
    startWith(straightFailing);
    play();
    session.finish();
    expect(session.lines[0]).toBe('No aprobado.');
    expect(session.lines).not.toContain('Diagnóstico');
  });

  it('shows the landing rules on a landing lesson, earliest cause first', () => {
    const { session, startWith, play, record } = recordedViewer(passedUpTo(3));
    session.select('approach-and-landing');
    record(recordedFrames(sinkFailing));
    startWith(landingFailing);
    play();
    if (session.active) session.finish();
    const findings = expected(sinkFailing, APPROACH_AND_LANDING.diagnosisRuleIds);
    expect(findings.length).toBeGreaterThan(1); // the sink and, later in the same buffer, the wing dropping
    expect(session.lines.slice(-(findings.length + 2), -1)).toEqual(['Diagnóstico', ...findings]);
  });

  it('does not explain an attempt the pilot cancelled', () => {
    const { session, startWith, play, record } = recordedViewer(passedUpTo(1));
    session.select('straight-and-level');
    record(recordedFrames(stallFailing));
    startWith(straightFailing);
    play(framesOf(straightFailing).slice(1, 30));
    session.abort();
    expect(session.lines[0]).toBe('Intento cancelado.');
    expect(session.lines).not.toContain('Diagnóstico');
  });
});

/**
 * Progress that survives the page (M9 T3, S1, S3, S6).
 *
 * The session's own half of it: it reports a finished, graded attempt to the host's recorder and
 * nothing else. What is recorded, when, and what a page does with it afterwards is the keeper's
 * (`tests/render/progress-keeper.test.ts`); what is pinned here is that a graded attempt reaches it,
 * a cancelled or refused one does not, and that failing to save never changes the grade, the debrief
 * or the flight.
 */
describe('a graded attempt becomes progress, a cancelled or refused one does not', () => {
  const flush = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0); });

  /** A keeper over a fresh in-memory record — the shape the viewer holds for the page. */
  const keeperOver = async (initial: ProgressRecord = EMPTY_PROGRESS): Promise<ProgressKeeper> => {
    const store = createMemoryStore();
    await store.save(initial);
    const keeper = new ProgressKeeper({ storage: { store, persistent: true, notice: null } });
    await keeper.load();
    return keeper;
  };

  /** A viewer whose session reports to the keeper, the way `src/app/main.ts` wires it. */
  const keeperViewer = (keeper: ProgressKeeper) =>
    recordedViewer(new LessonArc(), (lessonId, summary) => { void keeper.record(lessonId, summary); });

  it('records a finished passing attempt: the pass, its best attempt and the lesson’s criteria revision', async () => {
    const keeper = await keeperOver();
    const { session, startWith, play } = keeperViewer(keeper);
    startWith(controlledPassing);
    play();
    session.finish();

    await flush();
    const entry = keeper.progress.lessons[0];
    expect(entry).toMatchObject({
      lessonId: 'controlled-takeoff', attempts: 1, passed: true,
      passedAtRevision: CONTROLLED_TAKEOFF_LESSON.definition.revision,
    });
    expect(entry?.best?.passed).toBe(true);
    expect(entry?.best?.revision).toBe(1);
    expect(entry?.best?.criteria.map(({ id }) => id)).toEqual(['runway', 'climb']);
    // The grade and the debrief are the arc's, untouched by the recording.
    expect(session.lines[0]).toBe('Aprobado.');
    expect(session.sessionPassed).toBe(true);
  });

  it('records a finished failing attempt as one attempt and no pass', async () => {
    const keeper = await keeperOver();
    const { session, startWith, play } = keeperViewer(keeper);
    startWith(controlledFailing);
    play();
    session.finish();

    await flush();
    expect(keeper.progress.lessons[0]).toMatchObject({
      lessonId: 'controlled-takeoff', attempts: 1, passed: false, passedAtRevision: null,
    });
    expect(keeper.progress.lessons[0]?.best?.passed).toBe(false);
    expect(session.lines[0]).toBe('No aprobado.');
  });

  it('records nothing for an attempt the pilot cancelled', async () => {
    const keeper = await keeperOver();
    const { session, startWith, play } = keeperViewer(keeper);
    startWith(controlledPassing);
    play(framesOf(controlledPassing).slice(1, 30));
    session.abort();

    await flush();
    expect(session.lines[0]).toBe('Intento cancelado.');
    expect(keeper.progress).toEqual(EMPTY_PROGRESS);
  });

  it('records nothing for an attempt the arc refused before grading', async () => {
    const keeper = await keeperOver();
    const { session, startWith, play, change } = keeperViewer(keeper);
    const other = CONFIGURATIONS.find(({ id }) => id !== DEFAULT_CONFIGURATION_ID)!;
    startWith(controlledPassing);
    play();
    change({ configurationId: other.id });
    session.finish();

    await flush();
    expect(session.lines[0]).toBe('Intento invalidado: cambiaron las condiciones.');
    expect(keeper.progress).toEqual(EMPTY_PROGRESS);
  });

  it('starts a session over stored progress: lesson 1 passed unlocks lesson 2', async () => {
    const stored = recordAttempt(EMPTY_PROGRESS, 'controlled-takeoff', summarizeReport(
      CONTROLLED_TAKEOFF_LESSON.grade(framesOf(controlledPassing), controlledPassing.context), 1,
    ));
    const keeper = await keeperOver(stored);
    const { session } = recordedViewer();

    // What `src/app/main.ts` does once the load resolves.
    session.arc.restore(passedLessonIds(keeper.progress));

    expect(session.arc.isPassed('controlled-takeoff')).toBe(true);
    expect(session.arc.isUnlocked('straight-and-level')).toBe(true);
    expect(status(session).slice(0, 3)).toEqual([
      '1 Despegue controlado passed',
      '2 Vuelo recto y nivelado unlocked',
      '3 Viraje coordinado con altura constante locked',
    ]);
    expect(session.select('straight-and-level')).toBe(true);
  });

  it('a save that fails only sets the notice: the pilot keeps flying and the debrief stands', async () => {
    const store = createMemoryStore();
    const keeper = new ProgressKeeper({
      storage: {
        store: {
          load: () => store.load(),
          clear: () => store.clear(),
          save: async () => ({ ok: false, reason: 'El navegador no tiene espacio para guardar el progreso.' }),
        },
        persistent: true,
        notice: null,
      },
    });
    await keeper.load();
    const { session, startWith, play } = keeperViewer(keeper);
    startWith(controlledPassing);
    play();

    expect(() => session.finish()).not.toThrow();
    expect(session.lines[0]).toBe('Aprobado.');
    expect(session.arc.isPassed('controlled-takeoff')).toBe(true);
    expect(session.active).toBe(false);

    await flush();
    expect(keeper.notice).toContain(SAVE_FAILED_NOTICE);
    // The attempt is still in this page's record: only the writing failed.
    expect(keeper.progress.lessons[0]?.attempts).toBe(1);
  });
});
