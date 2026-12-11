/** The lesson list in the lesson menu (M7 T3): the arc in order, locks you can see, practice always open. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LessonList } from '../../src/app/lesson-menu';
import { LessonSession, PRACTICE_ID } from '../../src/app/lesson-session';
import { LessonArc } from '../../src/lessons/arc';
import type { LessonSample } from '../../src/lessons/lesson';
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

function menu(arc = new LessonArc()) {
  vi.stubGlobal('document', { createElement: () => new FakeElement() });
  const root = new FakeElement();
  const sample = controlledPassing.samples[0] as unknown as LessonSample;
  const session = new LessonSession({
    enter: () => {}, leave: () => {}, changed: () => list.render(),
    read: () => ({ sample, context: controlledPassing.context }),
  }, arc);
  const list: LessonList = new LessonList(root as unknown as HTMLElement, session);
  list.render();
  const row = (index: number) => root.children[index]!;
  return { root, session, list, row, rows: () => root.children.map((child) => `${child.textContent}${child.disabled ? ' [disabled]' : ''}`) };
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
});
