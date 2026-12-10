/** The toolbar: each button opens and closes its own menu, and nothing else. */

import { describe, expect, it } from 'vitest';

import { MENU_NAMES, Menus, OPEN_AT_START, type MenuName } from '../../src/app/menus';

class Fake {
  hidden = false;
  attributes: Record<string, string> = {};
  listeners: Record<string, (event: { preventDefault(): void }) => void> = {};
  constructor(private readonly buttons: Record<string, Fake> = {}) {}
  querySelector(selector: string): Fake | null {
    const name = /data-menu="(\w+)"/.exec(selector)?.[1];
    return name === undefined ? null : (this.buttons[name] ?? null);
  }
  addEventListener(name: string, listener: (event: { preventDefault(): void }) => void): void {
    this.listeners[name] = listener;
  }
  setAttribute(name: string, value: string): void {
    this.attributes[name] = value;
  }
  getAttribute(name: string): string | null {
    return this.attributes[name] ?? null;
  }
  blur(): void {}
}

function build() {
  const buttons = Object.fromEntries(MENU_NAMES.map((name) => [name, new Fake()]));
  const panels = { instruments: new Fake(), aircraft: new Fake(), controls: new Fake(), lesson: new Fake() };
  const toggles: [MenuName, boolean][] = [];
  const menus = new Menus(
    new Fake(buttons) as never,
    panels as never,
    (name, open) => toggles.push([name, open]),
  );
  return { buttons, panels, toggles, menus };
}

describe('the toolbar', () => {
  it('starts with every menu closed', () => {
    expect(OPEN_AT_START).toEqual([]);
    const { panels, menus } = build();
    expect(panels.instruments.hidden).toBe(true);
    expect(panels.aircraft.hidden).toBe(true);
    expect(panels.controls.hidden).toBe(true);
    expect(panels.lesson.hidden).toBe(true);
    expect(MENU_NAMES.some((name) => menus.isOpen(name))).toBe(false);
  });

  it('a click opens only that menu and a second click closes it', () => {
    const { buttons, panels, toggles, menus } = build();
    buttons.aircraft?.listeners.click?.({ preventDefault() {} });
    expect(panels.aircraft.hidden).toBe(false);
    expect(panels.instruments.hidden).toBe(true);
    expect(menus.isOpen('aircraft')).toBe(true);
    buttons.aircraft?.listeners.click?.({ preventDefault() {} });
    expect(panels.aircraft.hidden).toBe(true);
    expect(toggles).toEqual([
      ['aircraft', true],
      ['aircraft', false],
    ]);
  });

  it('shows and hides the lesson without changing the aircraft menu', () => {
    const { buttons, panels, menus } = build();
    menus.set('aircraft', true);
    buttons.lesson?.listeners.click?.({ preventDefault() {} });
    expect(panels.lesson.hidden).toBe(false);
    expect(menus.isOpen('lesson')).toBe(true);
    expect(panels.aircraft.hidden).toBe(false);
    buttons.lesson?.listeners.click?.({ preventDefault() {} });
    expect(panels.lesson.hidden).toBe(true);
    expect(menus.isOpen('lesson')).toBe(false);
    expect(panels.aircraft.hidden).toBe(false);
  });

  it('follows a menu that something else opened, without reporting a toggle', () => {
    const { toggles, menus, buttons } = build();
    menus.set('input', true);
    expect(buttons.input?.attributes['aria-pressed']).toBe('true');
    expect(toggles).toEqual([]);
  });

  it('keeps focus off the buttons so the keys keep flying', () => {
    const { buttons } = build();
    let prevented = false;
    buttons.controls?.listeners.mousedown?.({
      preventDefault: () => {
        prevented = true;
      },
    });
    expect(prevented).toBe(true);
  });
});
