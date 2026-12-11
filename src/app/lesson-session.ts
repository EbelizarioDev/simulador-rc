/**
 * One lesson attempt at a time, over the arc (M7 T3, S1–S3).
 *
 * The session is the viewer's half of the lesson contract: it chooses which lesson the menu
 * shows (the five of the arc, or practice), starts an attempt through its host, collects the
 * telemetry the host reads after each physics step, ends the attempt when it must, and hands
 * the samples to `LessonArc.submit` — which is the only place a pass is recorded, so the arc
 * owns the session's progression, the locks and the refusal of non-default configurations.
 *
 * Practice is not an attempt: it is the free flight, open from the start, whose menu keeps the
 * configuration selector with all eight configurations (S1). Nothing is graded there.
 *
 * An attempt ends when the pilot finishes or cancels it, on a crash or a change of conditions,
 * on a telemetry discontinuity, and — for the landing lessons (4 and 5) — when the aircraft has
 * stopped after touching down, the same "stopped" the rollout criterion grades. It never ends at
 * touchdown: the rollout is part of the lesson.
 *
 * **The debrief explains the attempt (M8, S5).** When a graded attempt ends, the flight's own last
 * five seconds are handed to the diagnosis engine with the rule ids the lesson declares, and the
 * findings are appended to the debrief — so the lesson's grade and its explanation are two readings
 * of the same recording, and the explanation never changes the grade. A cancelled or refused attempt
 * is not explained: there is nothing to explain about a flight that was not graded.
 *
 * **A finished, graded attempt is also progress (M9, T3).** The host's `record` is handed the
 * attempt the grader returned and the criteria revision it was graded under, so the page can keep
 * it. Only a finished attempt with a report is reported: a cancelled one was graded for its
 * evidence only, and one the arc refused has no report at all. Recording is a side effect of the
 * debrief and never an input to it — the grade, the debrief and the arc's session behaviour are the
 * same with or without a recorder — and a host that cannot keep the progress cannot end the flight
 * either.
 */
import { diagnose } from '../diagnosis/engine';
import type { Finding } from '../diagnosis/types';
import { LESSON_REGISTRY, LessonArc } from '../lessons/arc';
import { CONTROLLED_TAKEOFF } from '../lessons/controlled-takeoff';
import { briefingLines, debriefLines } from '../lessons/debrief';
import type { Lesson, LessonAttemptContext, LessonReport, LessonSample } from '../lessons/lesson';
import { summarizeReport, type AttemptSummary } from '../persistence/progress';
import { heightOf } from '../lessons/measures';
import type { Aircraft } from '../core/aircraft';
import type { TelemetryFrame } from '../sim/telemetry';
import { STRIP_HEADING_RAD } from './flight';
import { AIRCRAFT_KEY, CAMERA_KEY, KEY_ACTIONS } from './input';

/** The menu entry that is not a lesson: the free flight with every configuration. */
export const PRACTICE_ID = 'practice';

export interface LessonSessionHost {
  /** Put the flight in the lesson's conditions: default configuration, still air, its camera, its start. */
  enter(lesson: Lesson): void;
  /** Give the flight back as it was before the attempt. */
  leave(): void;
  read(): { sample: LessonSample | undefined; context: LessonAttemptContext };
  /**
   * What the diagnosis reads when the attempt ends, when the host keeps a recording: the flight's own
   * last five seconds and the airframe that flew them. The viewer's host always provides it; a host
   * that only replays recorded samples has no recorder to ask, and its debrief then carries no
   * diagnosis section — the one thing it cannot honestly explain.
   */
  recording?(): { readonly frames: readonly TelemetryFrame[]; readonly aircraft: Aircraft };
  /**
   * Hand a finished, graded attempt to the app's progress keeper (M9, T3). Absent in a host that
   * keeps no progress. A cancelled attempt and one the arc refused before grading are never
   * reported, and recording never touches the grade or the debrief.
   */
  record?(lessonId: string, summary: AttemptSummary): void;
  changed(): void;
}

/** Reset, wind, camera and aircraft change are locked while an attempt runs; brakes, throttle, sticks and flaps are not. */
export function lockedDuringAttempt(code: string): boolean {
  const kind = KEY_ACTIONS[code]?.kind;
  return kind === 'reset' || kind === 'wind' || code === CAMERA_KEY || code === AIRCRAFT_KEY;
}

const PRACTICE_LINES: readonly string[] = [
  'Práctica libre: vuelo libre desde el principio, sin calificación.',
  'El menú Aircraft conserva el selector con las ocho configuraciones del Ranger (y el Cub).',
  'Las lecciones solo se califican con el Ranger de serie: foam, eléctrico, triciclo. Volar otra configuración aquí no cuenta para el arco.',
];

interface LandingRules {
  readonly groundHeightM: number;
  readonly stoppedMs: number;
  /** Lesson 5 begins on the strip: the landing watch is armed by the lift-off rise, not by the first sample. */
  readonly liftOffRiseM: number | null;
}

/** The landing lessons declare a rollout criterion and ground-contact constants; no other lesson does. */
function landingRules(lesson: Lesson): LandingRules | null {
  const { criteria, measurement, start } = lesson.definition;
  const rollout = criteria['rollout'] as { maxFinalSpeedMs?: number } | undefined;
  if (rollout?.maxFinalSpeedMs === undefined || measurement === undefined) return null;
  const takeoff = criteria['takeoff'] as { runway?: { liftOffRiseM?: number } } | undefined;
  return {
    groundHeightM: measurement.restHeightM + measurement.contactHeightM,
    stoppedMs: rollout.maxFinalSpeedMs,
    liftOffRiseM: start === undefined ? takeoff?.runway?.liftOffRiseM ?? null : null,
  };
}

/** Watches the samples of a landing attempt: airborne, then down, then stopped. */
class LandingWatch {
  private startHeightM: number | undefined;
  private flying = false;
  private touchedDown = false;

  constructor(private readonly rules: LandingRules) {}

  /** True once the aircraft is on the ground, after having flown and touched down, at or below the stopped speed. */
  stopped(sample: LessonSample): boolean {
    const height = heightOf(sample);
    this.startHeightM ??= height;
    const armed = this.rules.liftOffRiseM === null || height - this.startHeightM >= this.rules.liftOffRiseM;
    const onGround = height <= this.rules.groundHeightM;
    if (armed && !onGround) this.flying = true;
    if (this.flying && onGround) this.touchedDown = true;
    return this.touchedDown && onGround && Math.hypot(sample.velocity.x, sample.velocity.y) <= this.rules.stoppedMs;
  }
}

const isGraded = (entry: unknown): entry is Lesson => typeof (entry as Lesson).grade === 'function';

export class LessonSession {
  private selection: string;
  private attempt: Lesson | null = null;
  private samples: LessonSample[] | null = null;
  private watch: LandingWatch | null = null;
  private result: string[] | null = null;
  private readonly lessons: readonly Lesson[];

  constructor(
    private readonly host: LessonSessionHost,
    readonly arc: LessonArc = new LessonArc(),
    lessons: readonly unknown[] = LESSON_REGISTRY,
  ) {
    this.lessons = lessons.filter(isGraded);
    this.selection = this.lessons[0]?.id ?? PRACTICE_ID;
  }

  get active(): boolean { return this.samples !== null; }
  get hasReport(): boolean { return this.result !== null; }
  get selectedId(): string { return this.selection; }
  get selectedLesson(): Lesson | undefined { return this.lessons.find(({ id }) => id === this.selection); }

  /**
   * The criteria revision in force for a lesson of this session's registry (M9 T4, S6): what a stored
   * pass is compared with to say "con criterios anteriores". A declared entry with no grader has no
   * definition and therefore no revision to compare; it reports the first one.
   */
  revisionOf(id: string): number {
    return this.lessons.find((lesson) => lesson.id === id)?.definition.revision ?? 1;
  }

  /** Whether the selected lesson has been passed in this page session (always false in practice). */
  get sessionPassed(): boolean { return this.arc.isPassed(this.selection); }

  /** What the menu shows for the selection: its criteria, the attempt in progress or the last debrief. */
  get lines(): readonly string[] {
    const lesson = this.selectedLesson;
    if (lesson === undefined) return PRACTICE_LINES;
    const content = this.active ? this.attemptLines(this.attempt ?? lesson) : this.result ?? briefingLines(lesson);
    return [...content, this.sessionPassed ? 'Sesión: aprobado.' : 'Sesión: sin aprobado.'];
  }

  /** Show another lesson, or practice. A locked lesson cannot be opened, and nothing changes during an attempt. */
  select(id: string): boolean {
    if (this.active) return false;
    if (id !== PRACTICE_ID && !(this.lessons.some((lesson) => lesson.id === id) && this.arc.isUnlocked(id))) return false;
    if (id !== this.selection) this.result = null;
    this.selection = id;
    this.host.changed();
    return true;
  }

  /** Back from a debrief to the criteria, to fly another attempt. */
  brief(): void {
    if (this.active) return;
    this.result = null;
    this.host.changed();
  }

  start(): void {
    const lesson = this.selectedLesson;
    if (lesson === undefined || this.active || this.hasReport || !this.arc.isUnlocked(lesson.id)) return;
    this.host.enter(lesson);
    this.attempt = lesson;
    const rules = landingRules(lesson);
    this.watch = rules === null ? null : new LandingWatch(rules);
    this.samples = [];
    this.observe(); // Record t=0 before the first fixed step.
    if (this.active) this.host.changed();
  }

  /** Called after each physics step, not once per rendered frame or from the final ring. */
  observe(): void {
    const { attempt, samples } = this;
    if (attempt === null || samples === null) return;
    const { requirements, sampling } = attempt.definition;
    const { sample, context } = this.host.read();
    const previous = samples[samples.length - 1];
    // The recorder returns the same frame between telemetry ticks. A new frame
    // with the same timestamp is not a duplicate tick (e.g. a reset at t=0).
    const fresh = sample !== undefined && sample !== previous;
    if (fresh) samples.push(sample);
    const discontinuous = fresh && (previous === undefined ? sample.time !== 0
      : sample.time <= previous.time || sample.time - previous.time > sampling.maxGapSeconds);
    if (sample === undefined || discontinuous || context.crashed || context.aircraftId !== requirements.aircraftId
      || context.configurationId !== requirements.configurationId || context.windOn !== requirements.windOn
      || context.cameraMode !== requirements.cameraMode) {
      this.conclude(false, sample === undefined ? [] : samples, context);
    } else if (fresh && this.watch?.stopped(sample)) {
      this.conclude(false, samples, context);
    }
  }

  finish(): void { this.submit(false); }
  abort(): void { this.submit(true); }

  private submit(aborted: boolean): void {
    this.observe();
    if (this.samples === null) return;
    this.conclude(aborted, this.samples, this.host.read().context);
  }

  /** Grade the attempt: a cancelled one is graded for its evidence only; any other goes through the arc. */
  private conclude(aborted: boolean, samples: readonly LessonSample[], context: LessonAttemptContext): void {
    const lesson = this.attempt;
    if (lesson === null) return;
    const report = aborted ? lesson.grade(samples, context) : this.arc.submit(lesson.id, samples, context).report;
    // Only a finished attempt the grader answered for is progress: a cancelled one was graded for
    // its evidence only, and a refused one has no report at all (M9, T3).
    if (!aborted && report !== null) this.record(lesson, report);
    // Before the host leaves the lesson's conditions: the diagnosis reads the flight the attempt
    // was flown, and leaving swaps the airframe and resets the recording it is read from.
    const findings = aborted || report === null ? [] : this.diagnosis(lesson);
    this.attempt = null;
    this.samples = null;
    this.watch = null;
    this.result = debriefLines(lesson, report, aborted ? 'aborted' : report === null ? 'refused' : 'finished', findings);
    this.host.leave();
    this.host.changed();
  }

  /**
   * Hand the attempt to the host's progress keeper, with the revision its criteria were graded
   * under (S6). It can never end the flight: a keeper that cannot save reports it to the pilot on
   * its own, and a host that throws here is not allowed to interrupt the loop.
   */
  private record(lesson: Lesson, report: LessonReport): void {
    try {
      this.host.record?.(lesson.id, summarizeReport(report, lesson.definition.revision));
    } catch {
      // The debrief is already built and the flight is already back: nothing here is worth a crash.
    }
  }

  /**
   * What the lesson's own rules make of the flight's last five seconds. The ids come from the
   * definition, so a lesson that names a rule the engine does not declare throws here instead of
   * quietly losing that explanation.
   */
  private diagnosis(lesson: Lesson): readonly Finding[] {
    const recording = this.host.recording?.();
    if (recording === undefined || recording.frames.length === 0) return [];
    const { frames, aircraft } = recording;
    return diagnose(frames, { aircraft, runwayHeadingRad: STRIP_HEADING_RAD }, lesson.definition.diagnosisRuleIds);
  }

  private attemptLines(lesson: Lesson): string[] {
    const hint = lesson.id === CONTROLLED_TAKEOFF.id
      ? 'Finaliza tras establecer el ascenso, o cancela para volver al vuelo libre.'
      : landingRules(lesson) !== null
        ? 'El intento termina solo cuando el avión se detiene tras aterrizar; o cancela para volver al vuelo libre.'
        : 'Finaliza cuando completes el ejercicio, o cancela para volver al vuelo libre.';
    return ['Intento en curso. R, G, C y el selector de avión están bloqueados.', hint];
  }
}
