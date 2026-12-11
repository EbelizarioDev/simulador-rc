import { describe, expect, it } from 'vitest';
import type { Finding } from '../../src/diagnosis/types';
import { APPROACH_AND_LANDING_LESSON } from '../../src/lessons/approach-and-landing';
import { CONTROLLED_TAKEOFF_LESSON, gradeControlledTakeoff } from '../../src/lessons/controlled-takeoff';
import { COORDINATED_TURN_LESSON } from '../../src/lessons/coordinated-turn';
import { briefingLines, debriefLines } from '../../src/lessons/debrief';
import { FULL_CIRCUIT_LESSON } from '../../src/lessons/full-circuit';
import type { Lesson, LessonReport, LessonSample } from '../../src/lessons/lesson';
import { STRAIGHT_AND_LEVEL_LESSON } from '../../src/lessons/straight-and-level';
import controlledPassing from '../fixtures/lessons/controlled-takeoff-passing.json';
import straightPassing from '../fixtures/lessons/straight-and-level-passing.json';
import straightFailing from '../fixtures/lessons/straight-and-level-failing.json';
import turnPassing from '../fixtures/lessons/coordinated-turn-passing.json';
import landingPassing from '../fixtures/lessons/approach-and-landing-passing.json';
import landingFailing from '../fixtures/lessons/approach-and-landing-failing.json';
import circuitPassing from '../fixtures/lessons/full-circuit-passing.json';

const graded = (lesson: Lesson, fixture: { samples: unknown; context: Parameters<Lesson['grade']>[1] }) =>
  lesson.grade(fixture.samples as readonly LessonSample[], fixture.context);

describe('the criteria shown before flight', () => {
  it('lists the goal, the briefing and one line per criterion from the definition summaries', () => {
    const lines = briefingLines(STRAIGHT_AND_LEVEL_LESSON);
    expect(lines).toHaveLength(6);
    expect(lines[0]).toBe(STRAIGHT_AND_LEVEL_LESSON.definition.goal);
    expect(lines[1]).toBe(STRAIGHT_AND_LEVEL_LESSON.definition.briefing);
    expect(lines.slice(2)).toEqual([
      'Tramo: Salir de la posición de partida y volar al menos 30 s.',
      'Rumbo: Desviación máxima respecto al rumbo inicial ≤ 10°.',
      'Altura: Desviación máxima respecto a la altura inicial ≤ 8 m.',
      'Velocidad: Velocidad del aire entre 9,5 y 17 m/s en todo el tramo.',
    ]);
  });

  it.each([
    [COORDINATED_TURN_LESSON, ['Viraje', 'Altura', 'Coordinación']],
    [APPROACH_AND_LANDING_LESSON, ['Aproximación', 'Toma de contacto', 'Recorrido']],
  ])('shows every phase of %#', (lesson, labels) => {
    expect(briefingLines(lesson).slice(2).map((line) => line.split(':')[0])).toEqual(labels);
  });

  it('shows lesson 1 exactly as before and reuses its takeoff criteria inside lesson 5', () => {
    const lesson1 = briefingLines(CONTROLLED_TAKEOFF_LESSON);
    expect(lesson1.slice(2)).toEqual([
      'Carrera en pista: salida a 0,08–0,18 m de altura y ≤ 0,5 m/s; tramo −30 a 150 m; avance ≥ 5 m; desvío ≤ 3 m y rumbo de trayectoria ≤ 15° desde 1 m/s. Despegue: subida de 0,5 m.',
      'Ascenso establecido: ≥ 3 m de altura y ≥ 1 m/s de subida durante ≥ 1 s.',
    ]);
    const lesson5 = briefingLines(FULL_CIRCUIT_LESSON);
    expect(lesson5.slice(2, 4)).toEqual(lesson1.slice(2));
    expect(lesson5.slice(4).map((line) => line.split(':')[0])).toEqual(['Circuito', 'Aproximación', 'Toma de contacto', 'Recorrido']);
  });
});

describe('the debrief after the attempt', () => {
  it('reports each phase of a passing straight-and-level flight with its measured evidence', () => {
    expect(debriefLines(STRAIGHT_AND_LEVEL_LESSON, graded(STRAIGHT_AND_LEVEL_LESSON, straightPassing), 'finished')).toEqual([
      'Aprobado.',
      'Tramo: cumplido · salida en posición: sí · duración 30,00 s.',
      'Rumbo: cumplido · desviación máx. 0,00°.',
      'Altura: cumplido · desviación máx. 0,12 m.',
      'Velocidad: cumplido · velocidad mín. 13,50 m/s · velocidad máx. 13,56 m/s.',
    ]);
  });

  it('marks the phase that failed, with the number that failed it', () => {
    const lines = debriefLines(STRAIGHT_AND_LEVEL_LESSON, graded(STRAIGHT_AND_LEVEL_LESSON, straightFailing), 'finished');
    expect(lines[0]).toBe('No aprobado.');
    expect(lines).toContain('Rumbo: no cumplido · desviación máx. 179,88°.');
    expect(lines).toContain('Altura: no cumplido · desviación máx. 13,51 m.');
  });

  it('reports the turn, its altitude and its coordination', () => {
    expect(debriefLines(COORDINATED_TURN_LESSON, graded(COORDINATED_TURN_LESSON, turnPassing), 'finished')).toEqual([
      'Aprobado.',
      'Viraje: cumplido · salida en posición: sí · sentido: izquierda · cambio de rumbo 102,13° · inclinación máx. 28,65° · inclinación final 0,00° · velocidad del aire mín. 12,73 m/s.',
      'Altura: cumplido · desviación máx. 1,17 m.',
      'Coordinación: cumplido · derrape máx. 1,16° · tiempo inclinado 4,70 s.',
    ]);
  });

  it('reports approach, touchdown and rollout, with signed measures for a bad landing', () => {
    expect(debriefLines(APPROACH_AND_LANDING_LESSON, graded(APPROACH_AND_LANDING_LESSON, landingPassing), 'finished')).toEqual([
      'Aprobado.',
      'Aproximación: cumplido · velocidad del aire mín. 11,46 m/s · velocidad del aire máx. 12,34 m/s · desvío máx. 0,00 m · salida en posición: sí.',
      'Toma de contacto: cumplido · tocó pista: sí · toma a 8,80 s · distancia a la cabecera 24,71 m · descenso 0,40 m/s · cabeceo 1,36°.',
      'Recorrido: cumplido · rebote máx. 0,02 m · desvío máx. 0,00 m · parada a 54,62 m · velocidad final 0,60 m/s.',
    ]);
    const bad = debriefLines(APPROACH_AND_LANDING_LESSON, graded(APPROACH_AND_LANDING_LESSON, landingFailing), 'finished');
    expect(bad[0]).toBe('No aprobado.');
    expect(bad).toContain('Toma de contacto: no cumplido · tocó pista: sí · toma a 5,70 s · distancia a la cabecera −9,37 m · descenso 1,93 m/s · cabeceo −6,57°.');
  });

  it('splits the full circuit into takeoff runway and climb, circuit, approach, touchdown and rollout', () => {
    const lines = debriefLines(FULL_CIRCUIT_LESSON, graded(FULL_CIRCUIT_LESSON, circuitPassing), 'finished');
    expect(lines.map((line) => line.split(':')[0])).toEqual([
      'Aprobado.', 'Carrera en pista', 'Ascenso establecido', 'Circuito', 'Aproximación', 'Toma de contacto', 'Recorrido',
    ]);
    expect(lines[1]).toBe('Carrera en pista: cumplido · salida en pista: sí · dentro del tramo: sí · avance 28,75 m · desvío máx. 0,00 m · error de trayectoria máx. 0,00° · despegue a 3,30 s.');
    expect(lines[3]).toBe('Circuito: cumplido · sentido: izquierda · giro acumulado 359,52° · altura máx. 16,07 m · alejamiento máx. 185,30 m · inclinación máx. 27,14° · velocidad del aire mín. 11,32 m/s.');
  });

  it('keeps the lesson 1 debrief word for word', () => {
    const report = gradeControlledTakeoff(controlledPassing.samples, controlledPassing.context);
    expect(debriefLines(CONTROLLED_TAKEOFF_LESSON, report, 'finished')).toEqual([
      'Aprobado.',
      'Carrera en pista: superada · salida en pista: sí · dentro del tramo: sí · avance 22,16 m · desvío máx. 0,00 m · error de trayectoria máx. 0,00° · despegue a 2,80 s.',
      'Ascenso establecido: superado · altura máx. 18,37 m · ascenso sostenido 4,40 s.',
    ]);
  });

  it('says why an attempt did not count, and that a cancelled one still shows what was measured', () => {
    const none: LessonReport = { passed: false, invalidReason: 'telemetry' };
    expect(debriefLines(STRAIGHT_AND_LEVEL_LESSON, none, 'finished')).toEqual(['Intento invalidado: telemetría incompleta o discontinua.']);
    expect(debriefLines(STRAIGHT_AND_LEVEL_LESSON, { passed: false, invalidReason: 'conditions' }, 'finished'))
      .toEqual(['Intento invalidado: cambiaron las condiciones.']);
    expect(debriefLines(STRAIGHT_AND_LEVEL_LESSON, { passed: false, invalidReason: 'crashed' }, 'finished'))
      .toEqual(['No aprobado: impacto crítico.']);
    expect(debriefLines(STRAIGHT_AND_LEVEL_LESSON, null, 'refused')).toEqual(['Intento invalidado: cambiaron las condiciones.']);
    const cancelled = debriefLines(STRAIGHT_AND_LEVEL_LESSON, graded(STRAIGHT_AND_LEVEL_LESSON, straightPassing), 'aborted');
    expect(cancelled[0]).toBe('Intento cancelado.');
    expect(cancelled).toHaveLength(5);
  });
});

describe('the diagnosis in the debrief (M8, S5)', () => {
  const findings: readonly Finding[] = [
    {
      ruleId: 'stall', time: 1.24,
      text: 'Entraste en pérdida: ángulo de ataque 59,8° sobre un límite de 13,8°, a 6,2 m/s, con el elevador en 0,85.',
    },
    { ruleId: 'excess-sink', time: 8.4, text: 'Tocaste con 1,93 m/s de descenso; el límite es 1,2.' },
  ];

  it('shows every finding under one heading, after the measured phases', () => {
    const report = graded(STRAIGHT_AND_LEVEL_LESSON, straightPassing);
    expect(debriefLines(STRAIGHT_AND_LEVEL_LESSON, report, 'finished', findings)).toEqual([
      ...debriefLines(STRAIGHT_AND_LEVEL_LESSON, report, 'finished'),
      'Diagnóstico',
      ...findings.map(({ text }) => text),
    ]);
  });

  it('appends the section to lesson 1’s hand-written debrief as well', () => {
    const report = gradeControlledTakeoff(controlledPassing.samples, controlledPassing.context);
    expect(debriefLines(CONTROLLED_TAKEOFF_LESSON, report, 'finished', findings)).toEqual([
      ...debriefLines(CONTROLLED_TAKEOFF_LESSON, report, 'finished'),
      'Diagnóstico',
      ...findings.map(({ text }) => text),
    ]);
  });

  it('shows no diagnosis section at all when nothing fired', () => {
    const report = graded(STRAIGHT_AND_LEVEL_LESSON, straightPassing);
    const lines = debriefLines(STRAIGHT_AND_LEVEL_LESSON, report, 'finished', []);
    expect(lines).toEqual(debriefLines(STRAIGHT_AND_LEVEL_LESSON, report, 'finished'));
    expect(lines).not.toContain('Diagnóstico');
  });

  it('leaves an attempt that was never graded without a diagnosis', () => {
    expect(debriefLines(STRAIGHT_AND_LEVEL_LESSON, null, 'refused', findings))
      .toEqual(['Intento invalidado: cambiaron las condiciones.']);
  });
});
