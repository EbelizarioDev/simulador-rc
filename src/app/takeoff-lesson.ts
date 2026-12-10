import {
  CONTROLLED_TAKEOFF,
  gradeControlledTakeoff,
  type ControlledTakeoffReport,
  type TakeoffAttemptContext,
  type TakeoffSample,
} from '../lessons/controlled-takeoff';

export interface TakeoffLessonHost {
  enter(): void;
  leave(): void;
  read(): { sample: TakeoffSample | undefined; context: TakeoffAttemptContext };
  changed(): void;
}

const { requirements, criteria: { runway, climb } } = CONTROLLED_TAKEOFF;
const decimal = (value: number | string) => String(value).replace('-', '−').replace('.', ',');
const measure = (value: number) => decimal(value.toFixed(2));
const briefing = [
  CONTROLLED_TAKEOFF.goal,
  CONTROLLED_TAKEOFF.briefing,
  `${runway.label}: salida a ${decimal(runway.minStartHeightM)}–${decimal(runway.maxStartHeightM)} m de altura y ≤ ${decimal(runway.maxStartSpeedMs)} m/s; `
    + `tramo ${decimal(runway.nearXM)} a ${decimal(runway.farXM)} m; avance ≥ ${decimal(runway.minAdvanceM)} m; desvío ≤ ${decimal(runway.maxOffsetM)} m y `
    + `rumbo de trayectoria ≤ ${decimal(runway.maxTrackErrorDeg)}° desde ${decimal(runway.trackCheckSpeedMs)} m/s. Despegue: subida de ${decimal(runway.liftOffRiseM)} m.`,
  `${climb.label}: ≥ ${decimal(climb.minHeightM)} m de altura y ≥ ${decimal(climb.minRateMs)} m/s de subida durante ≥ ${decimal(climb.minDurationSeconds)} s.`,
];

const invalidMessages = {
  conditions: 'Intento invalidado: cambiaron las condiciones.',
  telemetry: 'Intento invalidado: telemetría incompleta o discontinua.',
  crashed: 'No aprobado: impacto crítico.',
};

function debrief({ passed, invalidReason, runway: roll, climb: ascent }: ControlledTakeoffReport, aborted: boolean): string[] {
  const lines = [aborted ? 'Intento cancelado.' : invalidReason !== null ? invalidMessages[invalidReason]
    : passed ? 'Aprobado.' : 'No aprobado.'];
  if (roll !== null) {
    const track = roll.maxTrackErrorDeg === null ? 'sin medición de trayectoria'
      : `error de trayectoria máx. ${measure(roll.maxTrackErrorDeg)}°`;
    const lift = roll.liftOffTimeSeconds === null ? 'sin despegue' : `despegue a ${measure(roll.liftOffTimeSeconds)} s`;
    lines.push(`${runway.label}: ${roll.passed ? 'superada' : 'no superada'} · salida en pista: ${roll.startedOnRunway ? 'sí' : 'no'} `
      + `· dentro del tramo: ${roll.withinStripLength ? 'sí' : 'no'} · avance ${measure(roll.advanceM)} m `
      + `· desvío máx. ${measure(roll.maxOffsetM)} m · ${track} · ${lift}.`);
  }
  if (ascent !== null) {
    lines.push(`${climb.label}: ${ascent.passed ? 'superado' : 'no superado'} · altura máx. ${measure(ascent.peakHeightM)} m `
      + `· ascenso sostenido ${measure(ascent.sustainedSeconds)} s.`);
  }
  return lines;
}

/** One attempt at a time; only an explicitly submitted pass counts for this page session. */
export class TakeoffLesson {
  private samples: TakeoffSample[] | null = null;
  private result: string[] | null = null;
  private passed = false;

  constructor(private readonly host: TakeoffLessonHost) {}

  get active(): boolean { return this.samples !== null; }
  get hasReport(): boolean { return this.result !== null; }
  get sessionPassed(): boolean { return this.passed; }

  get lines(): readonly string[] {
    const content = this.active
      ? ['Intento en curso. R, G, C y el selector de avión están bloqueados.', 'Finaliza tras establecer el ascenso, o cancela para volver al vuelo libre.']
      : this.result ?? briefing;
    return [...content, this.sessionPassed ? 'Sesión: aprobado.' : 'Sesión: sin aprobado.'];
  }

  brief(): void {
    if (this.active) return;
    this.result = null;
    this.host.changed();
  }

  start(): void {
    if (this.active || this.hasReport) return;
    this.host.enter();
    this.samples = [];
    this.observe(); // Record t=0 before the first fixed step.
    if (this.active) this.host.changed();
  }

  /** Called after each physics step, not once per rendered frame or from the final ring. */
  observe(): void {
    const samples = this.samples;
    if (samples === null) return;
    const { sample, context } = this.host.read();
    const previous = samples[samples.length - 1];
    // The recorder returns the same frame between telemetry ticks. A new frame
    // with the same timestamp is not a duplicate tick (e.g. a reset at t=0).
    if (sample !== undefined && sample !== previous) samples.push(sample);
    if (sample === undefined || (sample !== previous && (previous === undefined ? sample.time !== 0
      : sample.time <= previous.time || sample.time - previous.time > CONTROLLED_TAKEOFF.sampling.maxGapSeconds))
      || context.crashed || context.aircraftId !== requirements.aircraftId
      || context.configurationId !== requirements.configurationId || context.windOn !== requirements.windOn
      || context.cameraMode !== requirements.cameraMode) {
      this.end(gradeControlledTakeoff(sample === undefined ? [] : samples, context), false);
    }
  }

  finish(): void { this.submit(false); }
  abort(): void { this.submit(true); }

  private submit(aborted: boolean): void {
    this.observe();
    if (this.samples === null) return;
    this.end(gradeControlledTakeoff(this.samples, this.host.read().context), aborted);
  }

  private end(report: ControlledTakeoffReport, aborted: boolean): void {
    this.samples = null;
    this.result = debrief(report, aborted);
    if (!aborted && report.passed) this.passed = true;
    this.host.leave();
    this.host.changed();
  }
}
