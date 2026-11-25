/**
 * The keyboard, pinned against the terminal demo's.
 *
 * A browser has key-release events and a terminal does not, so the browser ramps
 * a held key instead of counting the terminal's auto-repeat. What must not differ
 * is the *mapping*: the same keys move the same controls by the same notch, the
 * brake is a toggle that ramps to the pedal, `R` asks for a reset and `G` toggles
 * the wind. The comparison drives `tools/demo/input.ts` with the character a
 * terminal would send and drives `src/app/input.ts` with the `KeyboardEvent.code`
 * a browser sends, and demands the same pilot afterwards.
 */

import { describe, expect, it } from 'vitest';

import {
  BRAKE_RAMP_PER_SECOND,
  KEY_ACTIONS,
  Pilot,
  REPEAT_PER_SECOND,
  RUDDER_NOTCH,
  STICK_NOTCH,
  THROTTLE_NOTCH,
} from '../../src/app/input';
import {
  KeyParser,
  Pilot as TerminalPilot,
  BRAKE_RAMP_PER_SECOND as TERMINAL_BRAKE_RAMP,
  RUDDER_NOTCH as TERMINAL_RUDDER_NOTCH,
  STICK_NOTCH as TERMINAL_STICK_NOTCH,
  THROTTLE_NOTCH as TERMINAL_THROTTLE_NOTCH,
} from '../../tools/demo/input';

/** The same keys, as a browser names them and as a terminal delivers them. */
const SAME_KEYS: readonly (readonly [string, string])[] = [
  ['KeyW', 'w'],
  ['KeyS', 's'],
  ['KeyA', 'a'],
  ['KeyD', 'd'],
  ['KeyB', 'b'],
  ['KeyG', 'g'],
  ['KeyR', 'r'],
  ['ArrowUp', '\u001b[A'],
  ['ArrowDown', '\u001b[B'],
  ['ArrowRight', '\u001b[C'],
  ['ArrowLeft', '\u001b[D'],
];

describe('the browser keyboard maps the same keys as the terminal demo', () => {
  it('moves the same control by the same notch for every key', () => {
    const terminal = new KeyParser();
    for (const [code, characters] of SAME_KEYS) {
      const theirs = terminal.push(characters);
      const ours = KEY_ACTIONS[code];
      expect(ours, `no browser action for ${code}`).toBeDefined();
      expect(theirs).toHaveLength(1);
      expect(ours).toEqual(theirs[0]);
    }
  });

  it('uses the terminal demo’s own travel numbers', () => {
    expect(THROTTLE_NOTCH).toBe(TERMINAL_THROTTLE_NOTCH);
    expect(STICK_NOTCH).toBe(TERMINAL_STICK_NOTCH);
    expect(RUDDER_NOTCH).toBe(TERMINAL_RUDDER_NOTCH);
    expect(BRAKE_RAMP_PER_SECOND).toBe(TERMINAL_BRAKE_RAMP);
  });

  it('reaches the same pilot state after the same key presses', () => {
    const terminal = new TerminalPilot();
    const browser = new Pilot();
    const parser = new KeyParser();
    const codeFor = new Map(SAME_KEYS.map(([code, characters]) => [characters, code]));
    const sequence = ['w', 'w', 'w', '\u001b[A', '\u001b[C', 'a', 'b', '\u001b[D', 's'];
    for (const character of sequence) {
      for (const action of parser.push(character)) {
        terminal.apply(action);
      }
      const code = codeFor.get(character);
      if (code !== undefined) {
        browser.press(code);
      }
    }
    // One press is one notch in both, before any clock has ticked.
    expect(browser.throttle).toBeCloseTo(terminal.throttle, 12);
    expect(browser.elevator).toBeCloseTo(terminal.elevator, 12);
    expect(browser.aileron).toBeCloseTo(terminal.aileron, 12);
    expect(browser.rudder).toBeCloseTo(terminal.rudder, 12);
    expect(browser.brakes).toBeCloseTo(terminal.brakes, 12);
    expect(browser.brakesOn).toBe(terminal.brakesOn);
    expect(browser.controls()).toEqual(terminal.controls());

    // The brake ramp is the caller's clock in both: same dt, same pedal.
    terminal.tick(1 / 250);
    browser.tick(1 / 250);
    expect(browser.brakes).toBeCloseTo(terminal.brakes, 12);
    expect(browser.brakes).toBeGreaterThan(0);
  });
});

describe('holding a key ramps the control and releasing keeps it', () => {
  it('ramps the throttle while the key is held and holds the position after release', () => {
    const pilot = new Pilot();
    pilot.press('KeyW');
    // A second of holding: the terminal's 20 Hz auto-repeat would deliver 20
    // notches in that second, so the browser ramps at 20 notches per second.
    for (let step = 0; step < 20; step += 1) {
      pilot.tick(1 / 20);
    }
    expect(pilot.throttle).toBeCloseTo(1, 12);
    pilot.release('KeyW');
    for (let step = 0; step < 20; step += 1) {
      pilot.tick(1 / 20);
    }
    expect(pilot.throttle).toBeCloseTo(1, 12);

    pilot.press('KeyS');
    pilot.tick(0.25);
    // The press itself is one notch; the quarter second of holding is five more.
    expect(pilot.throttle).toBeCloseTo(
      1 - THROTTLE_NOTCH - THROTTLE_NOTCH * REPEAT_PER_SECOND * 0.25,
      12,
    );
  });

  it('ramps every axis key, and stops at the travel stops', () => {
    const pilot = new Pilot();
    const AXES = [
      ['ArrowUp', 'elevator', 1],
      ['ArrowDown', 'elevator', -1],
      ['ArrowRight', 'aileron', 1],
      ['ArrowLeft', 'aileron', -1],
      ['KeyD', 'rudder', 1],
      ['KeyA', 'rudder', -1],
    ] as const;
    for (const [code, axis, expected] of AXES) {
      pilot.centre();
      pilot.press(code);
      for (let step = 0; step < 40; step += 1) {
        pilot.tick(0.05);
      }
      pilot.release(code);
      expect(pilot[axis], code).toBe(expected);
    }
  });
});

describe('the toggles', () => {
  it('ramps the brake to the pedal and back, like the terminal demo', () => {
    const pilot = new Pilot();
    pilot.press('KeyB');
    expect(pilot.brakesOn).toBe(true);
    for (let step = 0; step < 40; step += 1) {
      pilot.tick(1 / 100);
    }
    expect(pilot.brakes).toBeCloseTo(1, 12);
    pilot.press('KeyB');
    expect(pilot.brakesOn).toBe(false);
    for (let step = 0; step < 40; step += 1) {
      pilot.tick(1 / 100);
    }
    expect(pilot.brakes).toBeCloseTo(0, 12);
  });

  it('toggles the wind', () => {
    const pilot = new Pilot();
    expect(pilot.windOn).toBe(false);
    pilot.press('KeyG');
    expect(pilot.windOn).toBe(true);
    pilot.press('KeyG');
    expect(pilot.windOn).toBe(false);
  });

  it('asks for a reset once per press', () => {
    const pilot = new Pilot();
    pilot.press('KeyR');
    expect(pilot.takeReset()).toBe(true);
    expect(pilot.takeReset()).toBe(false);
  });

  it('centres the sticks and the lever on a reset, in both copies', () => {
    const terminal = new TerminalPilot();
    const browser = new Pilot();
    browser.press('KeyW');
    browser.press('ArrowUp');
    browser.press('KeyB');
    for (let step = 0; step < 20; step += 1) {
      browser.tick(0.05);
    }
    browser.centre();
    terminal.centre();
    expect(browser.controls()).toEqual(terminal.controls());
    expect(browser.brakes).toBe(0);
  });
});
