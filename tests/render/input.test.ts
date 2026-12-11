/**
 * The browser keyboard: discrete sticks, a lever throttle, and the one difference
 * from the terminal demo that stays deliberate.
 *
 * A browser has `keydown`/`keyup`, so it can fly the way the owner flies a
 * transmitter. The three stick channels are **digital**: a key puts its channel at
 * full deflection and letting go springs it back to centre. The elevator keys are
 * the elevator stick, so `UP` is the stick pushed forward and the nose goes down.
 * The throttle is a lever and not a stick, so it keeps the terminal demo's notches
 * and its ramp, and the brake keeps its toggle ramp.
 *
 * A terminal has no key-release event, so `tools/demo/input.ts` keeps the notch
 * model it can have. The comparison below drives both with the same presses and
 * states that difference instead of hiding it, and pins the nose direction against
 * the airframe rather than against a number this file already knows.
 */

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { adoptedPilot } from '../../src/app/calibration';
import type { GamepadLike, GamepadRegistration } from '../../src/io/gamepad';
import type { RadioAxes, ReportProfile } from '../../src/io/reports';

import { AIRCRAFT } from '../../src/app/flight';
import { defaultAircraft, nextAircraft } from '../../src/data/aircraft/registry';
import {
  BRAKE_RAMP_PER_SECOND,
  KEY_ACTIONS,
  Pilot,
  REPEAT_PER_SECOND,
  THROTTLE_NOTCH,
} from '../../src/app/input';
import { NEUTRAL_CONTROLS, aerodynamicMoment, type ControlInputs } from '../../src/core/forces';
import { vec3 } from '../../src/core/frames';
import { FIXED_STEP_SECONDS } from '../../src/core/simulation';
import {
  KeyParser,
  Pilot as TerminalPilot,
  BRAKE_RAMP_PER_SECOND as TERMINAL_BRAKE_RAMP,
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

/** The channel a key action names, whichever shape each file spells it in. */
function channel(action: unknown): string {
  const record = action as { kind: string; axis?: string };
  return record.axis ?? record.kind;
}

/**
 * A cruise-ish condition: the nose a little up, air moving forward at 9 m/s, no
 * rates. The airframe is the shipped Ranger, not a stand-in.
 */
const CRUISE = vec3(9, 0, 0.5);

/**
 * The pitch moment the airframe answers this stick with, N m about body +Y. The
 * core pins +Y as **nose-up** (`tests/unit/forces.test.ts`), and the difference
 * against the centred stick removes the airframe's own `Cm0` — it trims nose-up at
 * zero angle of attack — so what is left is the elevator's own answer.
 */
function pitchMoment(stick: ControlInputs): number {
  const moment = (controls: ControlInputs): number =>
    aerodynamicMoment(AIRCRAFT, CRUISE, vec3(0, 0, 0), controls).y;
  return moment(stick) - moment(NEUTRAL_CONTROLS);
}

/**
 * Which way the nose goes while `code` is held, read off the airframe. This is the
 * claim S1 is about: not the sign of a stick number, the direction of the pitch.
 */
function noseWhileHeld(code: string): 'up' | 'down' {
  const pilot = new Pilot();
  pilot.press(code);
  const moment = pitchMoment(pilot.controls());
  expect(moment, `${code} does not move the elevator`).not.toBe(0);
  return moment > 0 ? 'up' : 'down';
}

describe('the elevator keys are a transmitter stick, and the nose follows them', () => {
  it('pitches the nose down for UP, the stick pushed forward', () => {
    expect(noseWhileHeld('ArrowUp')).toBe('down');
  });

  it('pitches the nose up for DOWN, the stick pulled back', () => {
    expect(noseWhileHeld('ArrowDown')).toBe('up');
  });

  it('inverts the key in this mapping, not in the core, and pins which sign it is', () => {
    // `src/core/forces.ts` documents `+elevator = pull` and
    // `tests/unit/forces.test.ts` pins a positive elevator to a nose-up moment. The
    // airframe is right about the surface; what was wrong was mapping a keyboard's
    // UP to a pull. So the flip lives here, in `KEY_ACTIONS`, and the core is not
    // touched.
    expect(KEY_ACTIONS.ArrowUp).toMatchObject({ axis: 'elevator', position: -1 });
    expect(KEY_ACTIONS.ArrowDown).toMatchObject({ axis: 'elevator', position: 1 });
  });
});

describe('the keyboard sticks are digital: full deflection on press, centre on release', () => {
  const STICKS = [
    ['ArrowUp', 'elevator', -1],
    ['ArrowDown', 'elevator', 1],
    ['ArrowRight', 'aileron', 1],
    ['ArrowLeft', 'aileron', -1],
    ['KeyD', 'rudder', 1],
    ['KeyA', 'rudder', -1],
  ] as const;

  it('puts the channel at full deflection the moment the key goes down', () => {
    for (const [code, axis, expected] of STICKS) {
      const pilot = new Pilot();
      expect(pilot[axis], 'a stick starts centred').toBe(0);
      pilot.press(code);
      expect(pilot[axis], code).toBe(expected);
      expect(pilot.controls()[axis], code).toBe(expected);
    }
  });

  it('springs the channel back to centre the moment the key comes up', () => {
    for (const [code] of STICKS) {
      const pilot = new Pilot();
      pilot.press(code);
      pilot.release(code);
      // Full deflection, then nothing: no notch, no latch, no residue.
      expect(pilot.elevator, code).toBe(0);
      expect(pilot.aileron, code).toBe(0);
      expect(pilot.rudder, code).toBe(0);
    }
  });

  it('counts no notches: a second keydown on the same key is still full deflection', () => {
    const pilot = new Pilot();
    pilot.press('ArrowRight');
    const first = pilot.aileron;
    pilot.press('ArrowRight');
    expect(pilot.aileron).toBe(first);
    expect(pilot.aileron).toBe(1);
  });

  it('gives the channel to the newest key down, and back to the older one on release', () => {
    const pilot = new Pilot();
    pilot.press('ArrowDown');
    pilot.press('ArrowUp');
    expect(pilot.elevator).toBe(-1);
    pilot.release('ArrowUp');
    expect(pilot.elevator).toBe(1);
    pilot.release('ArrowDown');
    expect(pilot.elevator).toBe(0);
  });
});

describe('the lever a lesson places before the first step', () => {
  it('holds the throttle the lesson started at, and the first fixed step does not close it', () => {
    const pilot = new Pilot();
    pilot.setThrottle(0.5);
    expect(pilot.throttle).toBe(0.5);
    expect(pilot.controls().throttle).toBe(0.5);
    pilot.tick(FIXED_STEP_SECONDS);
    expect(pilot.controls().throttle).toBe(0.5);
  });

  it('hands the lever to the keys from there: W and S notch it around that position, T takes it to full', () => {
    const pilot = new Pilot();
    pilot.setThrottle(0.5);
    pilot.press('KeyW');
    expect(pilot.throttle).toBeCloseTo(0.5 + THROTTLE_NOTCH, 12);
    pilot.release('KeyW');
    pilot.press('KeyS');
    pilot.release('KeyS');
    expect(pilot.throttle).toBeCloseTo(0.5, 12);
    pilot.press('KeyT');
    expect(pilot.throttle).toBe(1);
  });

  it('holds the lever inside its travel and is cleared by the pilot’s own centre', () => {
    const pilot = new Pilot();
    pilot.setThrottle(3);
    expect(pilot.throttle).toBe(1);
    pilot.setThrottle(-1);
    expect(pilot.throttle).toBe(0);
    pilot.setThrottle(0.5);
    pilot.centre();
    expect(pilot.controls().throttle).toBe(0);
  });
});

describe('the fixed step ramps the lever and the brake, and nothing on the sticks', () => {
  it('leaves a held stick at full deflection after one tick of the fixed step', () => {
    const pilot = new Pilot();
    pilot.press('ArrowDown');
    pilot.tick(FIXED_STEP_SECONDS);
    // Full travel, not full travel plus a step of ramp: the stick has no ramp.
    expect(pilot.elevator).toBe(1);
  });

  it('does not ramp a held stick key and does not latch it on release', () => {
    const pilot = new Pilot();
    pilot.press('ArrowRight');
    for (let step = 0; step < 40; step += 1) {
      pilot.tick(0.05);
    }
    expect(pilot.aileron).toBe(1);
    pilot.release('ArrowRight');
    expect(pilot.aileron).toBe(0);
    expect(pilot.rudder).toBe(0);
  });

  it('keeps ramping the throttle lever while its key is held', () => {
    const pilot = new Pilot();
    pilot.press('KeyW');
    // A second of holding: the terminal's 20 Hz auto-repeat would deliver 20
    // notches in that second, so the lever ramps at 20 notches per second.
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
});

describe('T moves the throttle lever directly to full', () => {
  const { profile, frames } = JSON.parse(readFileSync(
    new URL('../fixtures/hid/radio.json', import.meta.url), 'utf8',
  )) as { profile: ReportProfile<RadioAxes>; frames: { axes: number[] }[] };
  const registration: GamepadRegistration = { kind: 'radio', padId: 'radio', profile };
  const radio = (frame: number): GamepadLike => ({
    id: 'radio', index: 0, connected: true, axes: frames[frame]!.axes,
  });

  it('latches immediately without moving a stick; S can still reduce it, even if T repeats', () => {
    const pilot = new Pilot();
    pilot.press('KeyT');
    expect(pilot.controls()).toEqual({ ...NEUTRAL_CONTROLS, throttle: 1 });
    pilot.press('KeyS');
    pilot.tick(0.25);
    expect(pilot.throttle).toBeCloseTo(0.7, 12);
    pilot.release('KeyS');
    pilot.press('KeyT'); // same press, not a second command
    expect(pilot.throttle).toBeCloseTo(0.7, 12);
    pilot.release('KeyT');
    expect(pilot.throttle).toBeCloseTo(0.7, 12);
    pilot.press('KeyT');
    pilot.release('KeyT');
    expect(pilot.throttle).toBe(1);
    pilot.centre();
    expect(pilot.controls()).toEqual(NEUTRAL_CONTROLS);
  });

  it('owns only throttle while held and hands back to the live radio on release', () => {
    const pilot = new Pilot(AIRCRAFT, [registration]);
    const reference = new Pilot(AIRCRAFT, [registration]);
    pilot.pollGamepads([radio(1)]);
    pilot.press('KeyT');
    pilot.pollGamepads([radio(2)]);
    reference.pollGamepads([radio(2)]);
    pilot.tick(FIXED_STEP_SECONDS);
    expect(pilot.controls()).toEqual({ ...reference.controls(), throttle: 1 });
    pilot.release('KeyT');
    expect(pilot.controls()).toEqual(reference.controls());
  });

  it('drops the full-power latch and key ownership on device loss', () => {
    const pilot = new Pilot(AIRCRAFT, [registration]);
    pilot.pollGamepads([radio(1)]);
    pilot.press('KeyT');
    expect(pilot.throttle).toBe(1);
    pilot.pollGamepads([]);
    pilot.tick(FIXED_STEP_SECONDS);
    expect(pilot.controls()).toEqual(NEUTRAL_CONTROLS);
    expect(pilot.deviceNotice).toContain('throttle closed');
    pilot.pollGamepads([radio(1)]);
    expect(pilot.throttle).toBeCloseTo(0.3, 12);
  });

  it('carries the current lever through calibration, not the held shortcut', () => {
    const pilot = new Pilot();
    pilot.press('KeyT');
    const replacement = adoptedPilot(pilot, AIRCRAFT, registration);
    expect(replacement.throttle).toBe(1);
    replacement.pollGamepads([radio(1)]);
    expect(replacement.throttle).toBeCloseTo(0.3, 12);
  });
});

describe('an absolute stick position survives the keyboard', () => {
  it('leaves a device’s stick where that device put it when no key is down', () => {
    const pilot = new Pilot();
    pilot.setStick('elevator', 0.35);
    expect(pilot.elevator).toBeCloseTo(0.35, 12);
    // A key on another channel comes and goes; the absolute channel is untouched.
    pilot.press('ArrowRight');
    pilot.release('ArrowRight');
    pilot.tick(1 / 250);
    expect(pilot.elevator).toBeCloseTo(0.35, 12);
    // A key released without ever being pressed writes nothing at all.
    pilot.release('ArrowDown');
    expect(pilot.elevator).toBeCloseTo(0.35, 12);
  });

  it('hands the channel back to the absolute position when the key comes up', () => {
    const pilot = new Pilot();
    pilot.setStick('aileron', -0.4);
    // While the key is down the keyboard has the channel, at full travel.
    pilot.press('ArrowRight');
    expect(pilot.aileron).toBe(1);
    // And on the way up it goes back to the stick the device is holding, not to 0.
    pilot.release('ArrowRight');
    expect(pilot.aileron).toBeCloseTo(-0.4, 12);
    expect(pilot.controls().aileron).toBeCloseTo(-0.4, 12);
  });

  it('centres the absolute stick too, so a reset leaves nothing hidden', () => {
    const pilot = new Pilot();
    pilot.setStick('rudder', 0.7);
    pilot.centre();
    expect(pilot.rudder).toBe(0);
  });
});

describe('the keyboard lever keeps its latch now that a device can share it', () => {
  it('still takes one notch from a caller’s own action, with no device attached', () => {
    const pilot = new Pilot(AIRCRAFT);
    pilot.apply({ kind: 'throttle', delta: THROTTLE_NOTCH });
    expect(pilot.throttle).toBe(THROTTLE_NOTCH);
    pilot.apply({ kind: 'throttle', delta: -2 * THROTTLE_NOTCH });
    expect(pilot.throttle).toBe(0);
  });

  it('keeps the latch across a release of a key that is not held', () => {
    const pilot = new Pilot(AIRCRAFT);
    pilot.press('KeyW');
    // A keyup for a key this pilot never saw is not a lever movement.
    pilot.release('KeyS');
    expect(pilot.throttle).toBe(THROTTLE_NOTCH);
  });

  it('starts the next notch from the lever’s own position, not from zero', () => {
    const pilot = new Pilot(AIRCRAFT);
    pilot.press('KeyW');
    pilot.release('KeyW');
    pilot.press('KeyW');
    expect(pilot.throttle).toBeCloseTo(2 * THROTTLE_NOTCH, 12);
  });

  it('clears the keyboard’s latch on a reset, so the old lever cannot come back', () => {
    const pilot = new Pilot(AIRCRAFT);
    pilot.press('KeyW');
    for (let step = 0; step < 20; step += 1) {
      pilot.tick(1 / 20);
    }
    pilot.release('KeyW');
    expect(pilot.throttle).toBeCloseTo(1, 12);
    pilot.centre();
    pilot.press('KeyS');
    // Closed, held at the stop: nothing of the previous lever is left underneath.
    expect(pilot.throttle).toBe(0);
  });

  it('re-reads the flap stops off the new airframe and keeps the keyboard’s lever', () => {
    const pa18 = nextAircraft(defaultAircraft()).aircraft;
    const pilot = new Pilot(pa18);
    pilot.press('KeyF');
    const flap = pilot.flap;
    expect(flap, 'the PA-18 declares flaps').toBeGreaterThan(0);
    pilot.press('KeyW');

    pilot.useAircraft(AIRCRAFT);
    // The lever is clean, and an airframe with no flaps has one stop to step to.
    expect(pilot.flap).toBe(0);
    pilot.press('KeyF');
    expect(pilot.flap).toBe(0);
    // The keyboard's own throttle latch is not part of a flap-stop change.
    expect(pilot.throttle).toBe(THROTTLE_NOTCH);
  });
});

describe('the terminal demo keeps its notch keyboard, and the difference is stated', () => {
  it('names the same channel for the same key in both', () => {
    const terminal = new KeyParser();
    for (const [code, characters] of SAME_KEYS) {
      const theirs = terminal.push(characters);
      const ours = KEY_ACTIONS[code];
      expect(ours, `no browser action for ${code}`).toBeDefined();
      expect(theirs).toHaveLength(1);
      expect(channel(ours), `the channel ${code} names`).toBe(channel(theirs[0]));
    }
  });

  it('keeps the terminal demo’s numbers wherever a key still travels by notch', () => {
    // The stick and rudder notches are gone from the browser's input: its sticks
    // are digital. The terminal keeps them, because it has no key-release event.
    expect(THROTTLE_NOTCH).toBe(TERMINAL_THROTTLE_NOTCH);
    expect(BRAKE_RAMP_PER_SECOND).toBe(TERMINAL_BRAKE_RAMP);
  });

  it('differs on purpose on the elevator key: a notch and a pull there, full travel and a push here', () => {
    const terminal = new KeyParser();
    const up = terminal.push('\u001b[A');
    expect(up).toEqual([{ kind: 'control', axis: 'elevator', delta: TERMINAL_STICK_NOTCH }]);
    const theirs = new TerminalPilot();
    for (const action of up) {
      theirs.apply(action);
    }
    // The terminal's UP is one notch of pull, and it stays there: no key release.
    expect(theirs.elevator).toBe(TERMINAL_STICK_NOTCH);

    const ours = new Pilot();
    ours.press('ArrowUp');
    // The browser's UP is the stick pushed forward, at full travel, while held.
    expect(ours.elevator).toBe(-1);
    ours.release('ArrowUp');
    expect(ours.elevator).toBe(0);
    // A terminal cannot express that release, so it keeps its position.
    expect(theirs.elevator).toBe(TERMINAL_STICK_NOTCH);
  });

  it('files the same throttle, brake, wind and reset state after the same keys', () => {
    const terminal = new TerminalPilot();
    const browser = new Pilot();
    const parser = new KeyParser();
    const codeFor = new Map(SAME_KEYS.map(([code, characters]) => [characters, code]));
    const sequence = ['w', 'w', 'w', 'b', 'g', 'r', 's'];
    for (const character of sequence) {
      for (const action of parser.push(character)) {
        terminal.apply(action);
      }
      const code = codeFor.get(character);
      if (code !== undefined) {
        browser.press(code);
      }
    }
    expect(browser.throttle).toBeCloseTo(terminal.throttle, 12);
    expect(browser.brakesOn).toBe(terminal.brakesOn);
    expect(browser.windOn).toBe(terminal.windOn);
    expect(browser.takeReset()).toBe(terminal.takeReset());

    // The brake ramp is the caller's clock in both: same dt, same pedal.
    terminal.tick(1 / 250);
    browser.tick(1 / 250);
    expect(browser.brakes).toBeCloseTo(terminal.brakes, 12);
    expect(browser.brakes).toBeGreaterThan(0);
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
