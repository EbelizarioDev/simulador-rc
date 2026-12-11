/**
 * The words a lesson shows the pilot: the criteria before the flight, and the debrief
 * with measured evidence per phase after it (M7, S4). Pure text over a definition and
 * a report; nothing here grades, reads the viewer or the clock. The diagnosis section
 * (M8, S5) is the same kind of thing: the findings are handed in already evaluated, so
 * this file only says what the pilot reads.
 *
 * Lessons 2–5 share one formatter: a report is `passed`, `invalidReason` and one verdict
 * per phase, and each phase is labelled from the definition's `criteria[phase].label`
 * and lists its measured fields in the report's own order. A verdict that only groups
 * other verdicts (lesson 5's `takeoff`) is flattened into its children. Lesson 1 keeps
 * its hand-written lines, which the pilot has seen since M6 and which the tests pin.
 */
import { CONTROLLED_TAKEOFF, type ControlledTakeoffReport } from './controlled-takeoff';
import type { Finding } from '../diagnosis/types';
import type { Lesson, LessonDefinition, LessonReport } from './lesson';

/** The heading the diagnosis section wears; the section is absent when no rule fired. */
export const DIAGNOSIS_HEADING = 'Diagnóstico';

/** How an attempt ended; a refused one never reached a grader. */
export type AttemptOutcome = 'finished' | 'aborted' | 'refused';

export const decimal = (value: number | string): string => String(value).replace('-', '−').replace('.', ',');
export const measure = (value: number): string => decimal(value.toFixed(2));

const INVALID_MESSAGES = {
  conditions: 'Intento invalidado: cambiaron las condiciones.',
  telemetry: 'Intento invalidado: telemetría incompleta o discontinua.',
  crashed: 'No aprobado: impacto crítico.',
} as const;

const { runway, climb } = CONTROLLED_TAKEOFF.criteria;

/** Lesson 1's two criteria lines; lesson 5 reuses them because its takeoff is graded by lesson 1's grader. */
function takeoffCriteriaLines(): string[] {
  return [
    `${runway.label}: salida a ${decimal(runway.minStartHeightM)}–${decimal(runway.maxStartHeightM)} m de altura y ≤ ${decimal(runway.maxStartSpeedMs)} m/s; `
      + `tramo ${decimal(runway.nearXM)} a ${decimal(runway.farXM)} m; avance ≥ ${decimal(runway.minAdvanceM)} m; desvío ≤ ${decimal(runway.maxOffsetM)} m y `
      + `rumbo de trayectoria ≤ ${decimal(runway.maxTrackErrorDeg)}° desde ${decimal(runway.trackCheckSpeedMs)} m/s. Despegue: subida de ${decimal(runway.liftOffRiseM)} m.`,
    `${climb.label}: ≥ ${decimal(climb.minHeightM)} m de altura y ≥ ${decimal(climb.minRateMs)} m/s de subida durante ≥ ${decimal(climb.minDurationSeconds)} s.`,
  ];
}

interface Described { readonly label?: unknown; readonly summary?: unknown }

function criteriaLines(definition: LessonDefinition): string[] {
  return Object.values(definition.criteria).flatMap((node) => {
    const { label, summary } = node as Described;
    if (typeof label === 'string' && typeof summary === 'string') return [`${label}: ${summary}`];
    // Lesson 5's `takeoff` group holds lesson 1's runway and climb criteria, which carry no summary.
    return (node as { runway?: unknown }).runway === undefined ? [] : takeoffCriteriaLines();
  });
}

/** Goal, briefing and every criterion, as shown before the flight. */
export function briefingLines({ definition }: Lesson): string[] {
  return [
    definition.goal, definition.briefing,
    ...(definition.id === CONTROLLED_TAKEOFF.id ? takeoffCriteriaLines() : criteriaLines(definition)),
  ];
}

function takeoffDebrief({ runway: roll, climb: ascent }: ControlledTakeoffReport): string[] {
  const lines: string[] = [];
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

/** What each measured field is called; a field not listed falls back to its own camelCase words. */
const FIELD_LABELS: Readonly<Record<string, string>> = {
  startedAtStation: 'salida en posición', startedOnRunway: 'salida en pista', withinStripLength: 'dentro del tramo',
  touchedDown: 'tocó pista', durationSeconds: 'duración', timeSeconds: 'toma a', liftOffTimeSeconds: 'despegue a',
  bankedSeconds: 'tiempo inclinado', sustainedSeconds: 'ascenso sostenido', maxDeviationDeg: 'desviación máx.',
  maxDeviationM: 'desviación máx.', minMs: 'velocidad mín.', maxMs: 'velocidad máx.', direction: 'sentido',
  headingChangeDeg: 'cambio de rumbo', turnDeg: 'giro acumulado', peakBankDeg: 'inclinación máx.',
  finalBankDeg: 'inclinación final', minAirspeedMs: 'velocidad del aire mín.', maxAirspeedMs: 'velocidad del aire máx.',
  maxSideslipDeg: 'derrape máx.', maxOffsetM: 'desvío máx.', xM: 'distancia a la cabecera', sinkRateMs: 'descenso',
  pitchDeg: 'cabeceo', maxBounceHeightM: 'rebote máx.', endXM: 'parada a', finalSpeedMs: 'velocidad final',
  peakHeightM: 'altura máx.', maxRangeM: 'alejamiento máx.', advanceM: 'avance', maxTrackErrorDeg: 'error de trayectoria máx.',
};

/** Units come from the field name's suffix, the way the reports name them. */
const UNIT_SUFFIXES: readonly (readonly [RegExp, string])[] = [[/Deg$/, '°'], [/Seconds$/, ' s'], [/Ms$/, ' m/s'], [/M$/, ' m']];

const DIRECTIONS = { left: 'izquierda', right: 'derecha' } as const;

function fieldText(name: string, value: unknown): string {
  const label = FIELD_LABELS[name] ?? name.replace(/([A-Z])/g, ' $1').toLowerCase();
  if (typeof value === 'boolean') return `${label}: ${value ? 'sí' : 'no'}`;
  if (name === 'direction') return `${label}: ${typeof value === 'string' ? (DIRECTIONS as Record<string, string>)[value] ?? value : 'sin giro'}`;
  if (typeof value !== 'number') return `${label}: sin medición`;
  const unit = UNIT_SUFFIXES.find(([suffix]) => suffix.test(name))?.[1] ?? '';
  return `${label} ${measure(value)}${unit}`;
}

const isVerdict = (value: unknown): value is Record<string, unknown> & { passed: boolean } =>
  typeof value === 'object' && value !== null && typeof (value as { passed?: unknown }).passed === 'boolean';

function phaseLines(name: string, verdict: Record<string, unknown> & { passed: boolean }, criteria: unknown): string[] {
  const node = (criteria ?? {}) as Record<string, unknown>;
  const label = typeof (node as Described).label === 'string' ? String((node as Described).label) : name;
  const measured = Object.entries(verdict).filter(([key, value]) => key !== 'passed' && !isVerdict(value));
  const children = Object.entries(verdict).filter(([, value]) => isVerdict(value))
    .flatMap(([key, value]) => phaseLines(key, value as Record<string, unknown> & { passed: boolean }, node[key]));
  if (measured.length === 0 && children.length > 0) return children;
  const fields = measured.map(([key, value]) => fieldText(key, value));
  return [`${[`${label}: ${verdict.passed ? 'cumplido' : 'no cumplido'}`, ...fields].join(' · ')}.`, ...children];
}

function header(report: LessonReport | null, outcome: AttemptOutcome): string {
  if (outcome === 'aborted') return 'Intento cancelado.';
  if (report === null) return INVALID_MESSAGES.conditions;
  return report.invalidReason !== null ? INVALID_MESSAGES[report.invalidReason] : report.passed ? 'Aprobado.' : 'No aprobado.';
}

/**
 * The diagnosis section (M8, S5): one heading, then every explanation the rules found, in the
 * engine's order. A flight no rule explains adds no section at all, so a clean debrief is the
 * debrief it always was.
 */
function diagnosisLines(findings: readonly Finding[]): string[] {
  return findings.length === 0 ? [] : [DIAGNOSIS_HEADING, ...findings.map(({ text }) => text)];
}

/**
 * The verdict line, then one line per phase with what was measured, then the diagnosis of the
 * attempt if the caller recorded any; a refused attempt has no phases and no diagnosis.
 *
 * The findings are handed in rather than computed here: recording and evaluating belong to the
 * flight and the engine, so this formatter stays a pure function of what it is given.
 */
export function debriefLines(
  { definition }: Lesson,
  report: LessonReport | null,
  outcome: AttemptOutcome,
  findings: readonly Finding[] = [],
): string[] {
  const lines = [header(report, outcome)];
  if (report === null) return lines;
  if (definition.id === CONTROLLED_TAKEOFF.id) {
    return [...lines, ...takeoffDebrief(report as ControlledTakeoffReport), ...diagnosisLines(findings)];
  }
  for (const [phase, verdict] of Object.entries(report)) {
    if (isVerdict(verdict)) lines.push(...phaseLines(phase, verdict, definition.criteria[phase]));
  }
  return [...lines, ...diagnosisLines(findings)];
}
