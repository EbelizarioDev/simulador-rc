/** The lesson list in the lesson menu (M7 T3): the arc in order, locks you can see, practice always open. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LessonList } from '../../src/app/lesson-menu';
import { LessonSession, PRACTICE_ID } from '../../src/app/lesson-session';
import { LessonArc } from '../../src/lessons/arc';
import type { LessonSample } from '../../src/lessons/lesson';
import {
  EMPTY_PROGRESS,
  passedLessonIds,
  type AttemptSummary,
  type CriterionSummary,
  type LessonProgress,
  type ProgressRecord,
} from '../../src/persistence/progress';
import controlledPassing from '../fixtures/lessons/controlled-takeoff-passing.json';

class FakeElement {
  children: FakeElement[] = [];
  listeners: Record<string, (event: { preventDefault(): void }) => void> = {};
  textContent = '';
  className = '';
  title = '';
  type = '';
  disabled = false;
  attributes: Record<string, string> = {};
  append(...nodes: FakeElement[]) { this.children.push(...nodes); }
  replaceChildren(...nodes: FakeElement[]) { this.children = nodes; }
  addEventListener(name: string, listener: (event: { preventDefault(): void }) => void) { this.listeners[name] = listener; }
  setAttribute(name: string, value: string) { this.attributes[name] = value; }
  blur() {}
}

afterEach(() => { vi.unstubAllGlobals(); });

const criterion = (id: string, passed: boolean): CriterionSummary => ({ id, passed, measures: {} });

const attempt = (passed: boolean, criteria: readonly CriterionSummary[]): AttemptSummary =>
  ({ revision: 1, passed, criteria });

const stored = (overrides: Partial<LessonProgress> & Pick<LessonProgress, 'lessonId'>): LessonProgress =>
  ({ attempts: 1, passed: false, passedAtRevision: null, best: null, ...overrides });

const recordOf = (...lessons: readonly LessonProgress[]): ProgressRecord => ({ schemaVersion: 1, lessons });

function menu(arc = new LessonArc(), progress: ProgressRecord | (() => ProgressRecord) = EMPTY_PROGRESS) {
  vi.stubGlobal('document', { createElement: () => new FakeElement() });
  const root = new FakeElement();
  const summary = new FakeElement();
  const sample = controlledPassing.samples[0] as unknown as LessonSample;
  const session = new LessonSession({
    enter: () => {}, leave: () => {}, changed: () => list.render(),
    read: () => ({ sample, context: controlledPassing.context }),
  }, arc);
  const list: LessonList = new LessonList(root as unknown as HTMLElement, session, {
    progress: () => (typeof progress === 'function' ? progress() : progress),
    summary: summary as unknown as HTMLElement,
  });
  list.render();
  const row = (index: number) => root.children[index]!;
  return {
    root, session, list, summary, row,
    rows: () => root.children.map((child) => `${child.textContent}${child.disabled ? ' [disabled]' : ''}`),
    lines: (index: number) => row(index).children.map((child) => child.textContent),
  };
}

describe('the lesson list', () => {
  it('shows the five lessons in order with the locked ones marked and disabled, then practice, open', () => {
    const { rows } = menu();
    expect(rows()).toEqual([
      '○ 1 · Despegue controlado',
      '🔒 2 · Vuelo recto y nivelado (bloqueada) [disabled]',
      '🔒 3 · Viraje coordinado con altura constante (bloqueada) [disabled]',
      '🔒 4 · Aproximación y aterrizaje (bloqueada) [disabled]',
      '🔒 5 · Circuito completo: despegue, circuito y aterrizaje (bloqueada) [disabled]',
      'Práctica libre',
    ]);
  });

  it('marks the open lesson as the selected one and follows a click on practice', () => {
    const { row, session } = menu();
    expect(row(0).attributes['aria-pressed']).toBe('true');
    row(5).listeners.click?.({ preventDefault() {} });
    expect(session.selectedId).toBe(PRACTICE_ID);
    expect(row(5).attributes['aria-pressed']).toBe('true');
    expect(row(0).attributes['aria-pressed']).toBe('false');
  });

  it('shows a passed lesson as passed and opens the next one', () => {
    const arc = new LessonArc();
    arc.submit('controlled-takeoff', controlledPassing.samples as unknown as LessonSample[], controlledPassing.context);
    const { rows, row, session } = menu(arc);
    expect(rows().slice(0, 3)).toEqual(['✓ 1 · Despegue controlado', '○ 2 · Vuelo recto y nivelado', '🔒 3 · Viraje coordinado con altura constante (bloqueada) [disabled]']);
    row(1).listeners.click?.({ preventDefault() {} });
    expect(session.selectedId).toBe('straight-and-level');
  });

  it('keeps every entry disabled while an attempt is running', () => {
    const { rows, session, list } = menu();
    session.start();
    list.render();
    expect(session.active).toBe(true);
    expect(rows().every((text) => text.endsWith('[disabled]'))).toBe(true);
  });

  it('keeps a button from taking the keys: a click never moves focus off the flight', () => {
    const { row } = menu();
    let prevented = false;
    row(0).listeners.mousedown?.({ preventDefault: () => { prevented = true; } });
    expect(prevented).toBe(true);
  });

  it('shows the attempts and the best result under their lesson, and the stored summary above the list', () => {
    const progress = recordOf(stored({
      lessonId: 'controlled-takeoff',
      attempts: 3,
      best: attempt(false, [criterion('runway', true), criterion('climb', false)]),
    }));
    const { row, summary, lines } = menu(new LessonArc(), progress);
    expect(summary.textContent).toBe('0 de 5 lecciones aprobadas');
    expect(row(0).textContent).toBe('○ 1 · Despegue controlado');
    expect(lines(0)).toEqual(['Intentos: 3', 'Mejor intento: 1 de 2 criterios cumplidos']);
    // An unattempted lesson shows nothing extra.
    expect(lines(1)).toEqual([]);
    expect(lines(5)).toEqual([]);
  });

  it('marks a pass approved under earlier criteria next to its status and still counts it', () => {
    const arc = new LessonArc();
    arc.restore(['controlled-takeoff', 'straight-and-level']);
    const progress = recordOf(
      stored({
        lessonId: 'controlled-takeoff', attempts: 1, passed: true, passedAtRevision: 1,
        best: attempt(true, [criterion('runway', true)]),
      }),
      stored({
        lessonId: 'straight-and-level', attempts: 2, passed: true, passedAtRevision: 1,
        best: attempt(true, [criterion('heading', true)]),
      }),
    );
    const { rows, summary, lines } = menu(arc, progress);
    expect(summary.textContent).toBe('2 de 5 lecciones aprobadas');
    expect(rows().slice(0, 3)).toEqual([
      '✓ 1 · Despegue controlado',
      '✓ 2 · Vuelo recto y nivelado (con criterios anteriores)',
      '○ 3 · Viraje coordinado con altura constante',
    ]);
    expect(lines(1)).toEqual(['Intentos: 2', 'Mejor intento: aprobado']);
  });

  it('shows the stored attempts of a locked lesson without opening it', () => {
    const progress = recordOf(stored({
      lessonId: 'coordinated-turn',
      attempts: 2,
      best: attempt(false, [criterion('height', false)]),
    }));
    const { rows, lines } = menu(new LessonArc(), progress);
    expect(rows()[2]).toBe('🔒 3 · Viraje coordinado con altura constante (bloqueada) [disabled]');
    expect(lines(2)).toEqual(['Intentos: 2', 'Mejor intento: 0 de 1 criterios cumplidos']);
  });

  it('shows exactly the imported passes after a replace, and the summary of the imported record', () => {
    const arc = new LessonArc();
    arc.restore(['controlled-takeoff', 'straight-and-level']);
    let progress = recordOf(
      stored({
        lessonId: 'controlled-takeoff', attempts: 4, passed: true, passedAtRevision: 1,
        best: attempt(true, [criterion('runway', true)]),
      }),
      stored({
        lessonId: 'straight-and-level', attempts: 2, passed: true, passedAtRevision: 2,
        best: attempt(true, [criterion('heading', true)]),
      }),
    );
    const { list, rows, summary, lines } = menu(arc, () => progress);
    expect(summary.textContent).toBe('2 de 5 lecciones aprobadas');

    // The import of a file that holds lesson 1 only: the keeper replaces the record (M9, T5) and the
    // arc replaces its passes, so the list and the summary are redrawn from the imported record.
    progress = recordOf(stored({
      lessonId: 'controlled-takeoff', attempts: 1, passed: true, passedAtRevision: 1,
      best: attempt(true, [criterion('runway', true)]),
    }));
    expect(arc.replace(passedLessonIds(progress))).toEqual([]);
    list.render();

    expect(summary.textContent).toBe('1 de 5 lecciones aprobadas');
    expect(rows().slice(0, 3)).toEqual([
      '✓ 1 · Despegue controlado',
      '○ 2 · Vuelo recto y nivelado',
      '🔒 3 · Viraje coordinado con altura constante (bloqueada) [disabled]',
    ]);
    // Lesson 1's stored attempts are the file's; lesson 2 has no stored attempt any more.
    expect(lines(0)).toEqual(['Intentos: 1', 'Mejor intento: aprobado']);
    expect(lines(1)).toEqual([]);
  });
});
