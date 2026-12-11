/**
 * The selector panel's DOM half, against a minimal stand-in for `document`:
 * a click on an axis item reports exactly that choice and the airframe the data
 * side generated for it, and the Cub's panel shows no axes.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { PA18_ID } from '../../src/data/aircraft/registry';
import { DEFAULT_SELECTOR_STATE, SelectorPanel, aircraftFor } from '../../src/app/selector';

class FakeElement {
  children: FakeElement[] = [];
  listeners: Record<string, (event: { preventDefault(): void }) => void> = {};
  className = '';
  textContent = '';
  title = '';
  type = '';
  attributes: Record<string, string> = {};
  append(...nodes: FakeElement[]): void {
    this.children.push(...nodes);
  }
  replaceChildren(...nodes: FakeElement[]): void {
    this.children = nodes;
  }
  addEventListener(name: string, listener: (event: { preventDefault(): void }) => void): void {
    this.listeners[name] = listener;
  }
  setAttribute(name: string, value: string): void {
    this.attributes[name] = value;
  }
  blur(): void {}
}

function all(root: FakeElement): FakeElement[] {
  return [root, ...root.children.flatMap(all)];
}

function button(root: FakeElement, label: string): FakeElement {
  const found = all(root).find((node) => node.listeners.click !== undefined && node.textContent === label);
  if (found === undefined) {
    throw new Error(`no button "${label}"`);
  }
  return found;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function panel() {
  vi.stubGlobal('document', { createElement: () => new FakeElement() });
  const root = new FakeElement();
  const changes: { aircraftId: string; power: string; aircraft: unknown }[] = [];
  const selector = new SelectorPanel(
    root as unknown as HTMLElement,
    DEFAULT_SELECTOR_STATE,
    (state, aircraft) =>
      changes.push({ aircraftId: state.aircraftId, power: state.selection.power, aircraft }),
  );
  return { root, selector, changes };
}

describe('the selector panel', () => {
  it('draws the Ranger axes with the default items pressed', () => {
    const { root } = panel();
    expect(button(root, 'Foam').attributes['aria-pressed']).toBe('true');
    expect(button(root, 'Nitro').attributes['aria-pressed']).toBe('false');
  });

  it('reports a click as that one choice, with the generated airframe', () => {
    const { root, changes } = panel();
    button(root, 'Nitro').listeners.click?.({ preventDefault() {} });
    expect(changes).toHaveLength(1);
    expect(changes[0]?.power).toBe('nitro');
    expect(button(root, 'Nitro').attributes['aria-pressed']).toBe('true');
  });

  it('shows no axes for the Cub, and `follow` redraws without reporting', () => {
    const { root, selector, changes } = panel();
    selector.chooseAircraft(PA18_ID);
    expect(all(root).some((node) => node.textContent === 'Nitro')).toBe(false);
    expect(all(root).some((node) => /no variants/.test(node.textContent))).toBe(true);
    const reported = changes.length;
    selector.follow(aircraftFor(DEFAULT_SELECTOR_STATE));
    expect(changes).toHaveLength(reported);
    expect(button(root, 'Foam').attributes['aria-pressed']).toBe('true');
  });

  it('keeps the page flying: a button never takes focus from the keys', () => {
    const { root } = panel();
    let prevented = false;
    button(root, 'Balsa').listeners.mousedown?.({
      preventDefault: () => {
        prevented = true;
      },
    });
    expect(prevented).toBe(true);
  });
});
