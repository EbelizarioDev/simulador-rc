/**
 * The browser half of the gamepad work: the pilot's arbitration, the page's one
 * poll per frame, and the seam a disconnect will use.
 *
 * The pure adapter is pinned in `tests/io/gamepad.test.ts`. What cannot be mounted
 * in Node is the page, so this file does two things:
 *
 * - **Behaviour through the public `Pilot`.** A device's stick is the fallback for
 *   a channel, a keyboard key owns that channel only while it is held, `W`/`S` own
 *   the throttle only while held, and a reset — `R` or `M` — clears the device's
 *   own state. The flap lever belongs to the airframe and never to the device: the
 *   PA-18's flaps survive a pad being dragged around.
 * - **Source checks where mounting is impractical.** `main.ts` and `index.html` are
 *   the host page; the cheap ways to get the wiring wrong are a second keyboard
 *   listener, a device poll inside the fixed-step loop, a snapshot re-read per
 *   step, a `Gamepad` reached from the pure module, or `flight.controls` replaced
 *   wholesale by a device's four channels.
 *
 * The fixtures are synthetic authored streams (`tests/fixtures/hid/`); no claim is
 * made here about any real radio or controller, and no universal mapping is
 * inferred from a standard mapping or from an array index (S2).
 */

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { Pilot, KEY_ACTIONS } from '../../src/app/input';
import { FIXED_STEP_SECONDS } from '../../src/core/simulation';
import { defaultAircraft, nextAircraft } from '../../src/data/aircraft/registry';
import type { GamepadLike, GamepadRegistration } from '../../src/io/gamepad';
import {
  replayConsole,
  replayRadio,
  type ConsoleAxes,
  type RadioAxes,
  type ReportProfile,
} from '../../src/io/reports';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

const MAIN = read('../../src/app/main.ts');
const INDEX = read('../../index.html');
const GAMEPAD = read('../../src/io/gamepad.ts');

const RADIO_TEXT = readFileSync(new URL('../fixtures/hid/radio.json', import.meta.url), 'utf8');
const CONSOLE_TEXT = readFileSync(
  new URL('../fixtures/hid/console.json', import.meta.url),
  'utf8',
);

const RANGER = defaultAircraft().aircraft;
const PA18 = nextAircraft(defaultAircraft()).aircraft;

const RADIO_PAD = 'synthetic-radio';
const CONSOLE_PAD = 'synthetic-console';

interface RawStream<Profile> {
  readonly profile: Profile;
  readonly frames: readonly { readonly atSeconds: number; readonly axes: readonly number[] }[];
}

const RADIO = JSON.parse(RADIO_TEXT) as RawStream<ReportProfile<RadioAxes>>;
const CONSOLE = JSON.parse(CONSOLE_TEXT) as RawStream<ReportProfile<ConsoleAxes>>;

const RADIO_REGISTRATION: GamepadRegistration = {
  kind: 'radio',
  padId: RADIO_PAD,
  profile: RADIO.profile,
};
const CONSOLE_REGISTRATION: GamepadRegistration = {
  kind: 'console',
  padId: CONSOLE_PAD,
  profile: CONSOLE.profile,
};

/** The radio fixture's raw frame `at`, as the browser would hand it in. */
function radioFrame(at: number): GamepadLike {
  return { index: 0, id: RADIO_PAD, connected: true, axes: RADIO.frames[at]?.axes ?? [] };
}

/** The console fixture's raw frame `at`, as the browser would hand it in. */
function consoleFrame(at: number): GamepadLike {
  return { index: 0, id: CONSOLE_PAD, connected: true, axes: CONSOLE.frames[at]?.axes ?? [] };
}

/** A console whose throttle stick is pushed fully up: +1 of ratchet input. */
const CONSOLE_PUSHED: GamepadLike = {
  index: 0,
  id: CONSOLE_PAD,
  connected: true,
  axes: [0.5, 0.9, 0.5, 0.5],
};

function radioPilot(aircraft = RANGER): Pilot {
  return new Pilot(aircraft, [RADIO_REGISTRATION, CONSOLE_REGISTRATION]);
}

/** The source without its comments: prose may name what the code may not use. */
function code(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
}

/** The frame callback, from its declaration to the line that asks for the next one. */
function frameSource(): string {
  const start = MAIN.indexOf('const frame = (');
  expect(start, 'main.ts no longer has a frame callback').toBeGreaterThan(0);
  const end = MAIN.indexOf('host.scheduleFrame(frame)', start);
  expect(end).toBeGreaterThan(start);
  return MAIN.slice(start, end);
}

describe('a device flies the pilot through the channel model', () => {
  it('reproduces the recorded radio replay through the pilot, frame for frame', () => {
    const replay = replayRadio(RANGER, RADIO);
    const pilot = radioPilot();
    replay.forEach((recorded, position) => {
      pilot.pollGamepads([radioFrame(position)]);
      expect(pilot.controls()).toEqual({ ...recorded.controls, flap: 0 });
    });
  });

  it('reproduces the recorded console replay through the pilot, ratchet included', () => {
    const replay = replayConsole(RANGER, CONSOLE);
    const pilot = radioPilot();
    replay.forEach((recorded, position) => {
      pilot.pollGamepads([consoleFrame(position)]);
      pilot.tick(recorded.deltaSeconds);
      expect(pilot.controls()).toEqual({ ...recorded.controls, flap: 0 });
    });
  });

  it('moves no lever merely because a frame was polled', () => {
    const pilot = radioPilot();
    pilot.pollGamepads([CONSOLE_PUSHED]);
    // No fixed step has run, so the ratchet has not been stepped.
    expect(pilot.throttle).toBe(0);
    pilot.tick(FIXED_STEP_SECONDS);
    expect(pilot.throttle).toBeCloseTo(FIXED_STEP_SECONDS, 12);
  });

  it('is inert when the page has no gamepads at all', () => {
    const pilot = radioPilot();
    pilot.pollGamepads(undefined);
    expect(pilot.gamepadActive).toBe(false);
    expect(pilot.controls()).toEqual({ throttle: 0, elevator: 0, aileron: 0, rudder: 0, flap: 0 });
  });
});

describe('a stick key owns its channel only while it is held', () => {
  /**
   * Each stick channel, both key directions, and the device's own position on that
   * channel, read off the radio fixture's second frame (all three non-zero and
   * asymmetric, so a rounded or swapped value cannot pass).
   */
  const STICKS: readonly (readonly [string, string, number, string, number])[] = [
    ['aileron', 'ArrowRight', 1, 'ArrowLeft', -1],
    ['elevator', 'ArrowUp', -1, 'ArrowDown', 1],
    ['rudder', 'KeyD', 1, 'KeyA', -1],
  ];

  for (const [axis, right, rightValue, left, leftValue] of STICKS) {
    it(`gives ${axis} to the key while it is down and back to the device on release`, () => {
      const pilot = radioPilot();
      pilot.pollGamepads([radioFrame(1)]);
      const device = pilot[axis as 'aileron' | 'elevator' | 'rudder'];
      expect(Math.abs(device), 'the fixture does not exercise this axis').toBeGreaterThan(0.1);

      pilot.press(right);
      expect(pilot[axis as 'aileron' | 'elevator' | 'rudder']).toBe(rightValue);
      pilot.release(right);
      expect(pilot[axis as 'aileron' | 'elevator' | 'rudder']).toBeCloseTo(device, 12);

      pilot.press(left);
      expect(pilot[axis as 'aileron' | 'elevator' | 'rudder']).toBe(leftValue);
      pilot.release(left);
      expect(pilot[axis as 'aileron' | 'elevator' | 'rudder']).toBeCloseTo(device, 12);
    });
  }

  it('keeps the keyboard’s full travel, not the device’s shaped value, while held', () => {
    const pilot = radioPilot();
    pilot.pollGamepads([radioFrame(1)]);
    pilot.press('ArrowRight');
    // The keyboard has always been a full-deflection digital stick; the device
    // path must not reshape it on its way past.
    expect(pilot.aileron).toBe(1);
  });

  it('keeps the newest-key rule with a device behind it', () => {
    const pilot = radioPilot();
    pilot.pollGamepads([radioFrame(1)]);
    pilot.press('ArrowDown');
    pilot.press('ArrowUp');
    expect(pilot.elevator).toBe(-1);
    pilot.release('ArrowUp');
    expect(pilot.elevator).toBe(1);
    pilot.release('ArrowDown');
    // Both keys up: the device's own elevator, shaped by the channel model.
    expect(pilot.elevator).toBeCloseTo(replayRadio(RANGER, RADIO)[1]!.controls.elevator, 12);
  });
});

describe('a throttle key owns the lever only while it is held', () => {
  it('starts the keyboard’s lever where the device’s lever is, and hands it back', () => {
    const pilot = radioPilot();
    pilot.pollGamepads([radioFrame(1)]);
    // The radio's lever is direct: 0.3 on this frame.
    expect(pilot.throttle).toBeCloseTo(0.3, 12);

    pilot.press('KeyW');
    // One notch on top of the position the lever already had: no jump to zero.
    expect(pilot.throttle).toBeCloseTo(0.35, 12);
    pilot.release('KeyW');
    // And the device's own lever is where it is again.
    expect(pilot.throttle).toBeCloseTo(0.3, 12);
  });

  it('lets the console ratchet keep running underneath the keyboard and takes over on release', () => {
    const pilot = radioPilot();
    pilot.pollGamepads([CONSOLE_PUSHED]);
    pilot.tick(0.5);
    expect(pilot.throttle).toBeCloseTo(0.5, 12);

    pilot.press('KeyW');
    expect(pilot.throttle).toBeCloseTo(0.55, 12);
    pilot.tick(0.1);
    // The held key ramps the applied lever: 0.55 + 0.05 x 20 x 0.1.
    expect(pilot.throttle).toBeCloseTo(0.65, 12);
    // The device's own ratchet moved too: 0.5 + 1.0 x 0.1.
    pilot.release('KeyW');
    expect(pilot.throttle).toBeCloseTo(0.6, 12);
  });

  it('keeps the existing keyboard latch exactly when no device is attached', () => {
    const pilot = new Pilot(RANGER);
    pilot.press('KeyW');
    expect(pilot.throttle).toBe(0.05);
    for (let step = 0; step < 20; step += 1) {
      pilot.tick(1 / 20);
    }
    expect(pilot.throttle).toBeCloseTo(1, 12);
    pilot.release('KeyW');
    pilot.tick(0.5);
    expect(pilot.throttle).toBeCloseTo(1, 12);
  });
});

describe('with no device, the keyboard behaves exactly as it did', () => {
  /** A scripted flight: presses, releases and fixed steps, in order. */
  const SCRIPT: readonly (readonly [string, string])[] = [
    ['press', 'KeyW'],
    ['press', 'KeyW'],
    ['tick', '0.05'],
    ['press', 'ArrowUp'],
    ['tick', '0.05'],
    ['release', 'ArrowUp'],
    ['press', 'KeyD'],
    ['press', 'KeyB'],
    ['tick', '0.2'],
    ['release', 'KeyD'],
    ['press', 'KeyS'],
    ['tick', '0.1'],
    ['release', 'KeyS'],
    ['press', 'KeyF'],
    ['press', 'KeyG'],
    ['press', 'KeyW'],
    ['tick', '0.05'],
  ];

  it('files the same controls, pedals and switches as a pilot with no adapter at all', () => {
    const bare = new Pilot(RANGER);
    const wired = new Pilot(RANGER, [RADIO_REGISTRATION, CONSOLE_REGISTRATION]);
    for (const [kind, argument] of SCRIPT) {
      if (kind === 'press') {
        bare.press(argument);
        wired.press(argument);
      } else if (kind === 'release') {
        bare.release(argument);
        wired.release(argument);
      } else {
        bare.tick(Number(argument));
        wired.tick(Number(argument));
      }
      expect(wired.controls()).toEqual(bare.controls());
      expect(wired.brakes).toBe(bare.brakes);
      expect(wired.brakesOn).toBe(bare.brakesOn);
      expect(wired.windOn).toBe(bare.windOn);
      expect(wired.takeReset()).toBe(bare.takeReset());
    }
    // And the script actually moved the lever, so the comparison is not trivial.
    expect(bare.throttle).toBeGreaterThan(0.2);
  });

  it('is inert for a pilot whose adapter is never polled', () => {
    const wired = new Pilot(RANGER, [RADIO_REGISTRATION, CONSOLE_REGISTRATION]);
    wired.tick(1);
    expect(wired.gamepadActive).toBe(false);
    expect(wired.controls()).toEqual({ throttle: 0, elevator: 0, aileron: 0, rudder: 0, flap: 0 });
  });
});

describe('a reset and an aircraft change clear the device’s own state', () => {
  it('centres the sticks, closes the throttle and detaches the device on centre', () => {
    const pilot = radioPilot();
    pilot.pollGamepads([CONSOLE_PUSHED]);
    pilot.tick(0.5);
    expect(pilot.throttle).toBeCloseTo(0.5, 12);
    pilot.centre();
    expect(pilot.gamepadActive).toBe(false);
    expect(pilot.throttle).toBe(0);
    expect(pilot.controls()).toEqual({ throttle: 0, elevator: 0, aileron: 0, rudder: 0, flap: 0 });

    // The ratchet was cleared with the device: reattached at centre it stays closed.
    pilot.pollGamepads([consoleFrame(0)]);
    pilot.tick(2);
    expect(pilot.throttle).toBe(0);
  });

  it('leaves the keyboard flying after a centre', () => {
    const pilot = radioPilot();
    pilot.pollGamepads([CONSOLE_PUSHED]);
    pilot.tick(0.5);
    pilot.centre();
    pilot.press('KeyW');
    expect(pilot.throttle).toBe(0.05);
    pilot.press('ArrowRight');
    expect(pilot.aileron).toBe(1);
  });

  it('clears the ratchet on an aircraft change, so the new flight starts closed', () => {
    const pilot = radioPilot();
    pilot.pollGamepads([CONSOLE_PUSHED]);
    pilot.tick(0.5);
    expect(pilot.throttle).toBeCloseTo(0.5, 12);

    pilot.useAircraft(PA18);
    expect(pilot.gamepadActive).toBe(false);
    expect(pilot.throttle).toBe(0);
    pilot.pollGamepads([consoleFrame(0)]);
    pilot.tick(2);
    expect(pilot.throttle).toBe(0);
  });

  it('exposes a release seam that drops the device and its lever, and nothing else', () => {
    const pilot = radioPilot();
    pilot.pollGamepads([CONSOLE_PUSHED]);
    pilot.tick(0.4);
    expect(pilot.gamepadActive).toBe(true);

    pilot.releaseGamepads();
    expect(pilot.gamepadActive).toBe(false);
    // The device's throttle stops being the lever; the keyboard's own latch is.
    expect(pilot.throttle).toBe(0);
    pilot.tick(1);
    expect(pilot.throttle).toBe(0);
    // T4 owns the visible failsafe; T3's seam only drops the device.
    expect(pilot.controls().flap).toBe(0);
  });

  it('asks for one reset per press with a device attached', () => {
    const pilot = radioPilot();
    pilot.pollGamepads([CONSOLE_PUSHED]);
    pilot.press('KeyR');
    expect(pilot.takeReset()).toBe(true);
    expect(pilot.takeReset()).toBe(false);
  });
});

describe('the flap lever is the airframe’s and survives the device', () => {
  it('keeps the PA-18’s flap setting through a poll, a step and a release', () => {
    const pilot = radioPilot(PA18);
    pilot.press('KeyF');
    const flap = pilot.flap;
    expect(flap, 'the PA-18 declares flaps').toBeGreaterThan(0);

    pilot.pollGamepads([CONSOLE_PUSHED]);
    pilot.tick(0.5);
    expect(pilot.controls().flap).toBe(flap);

    pilot.press('ArrowRight');
    pilot.release('ArrowRight');
    expect(pilot.controls().flap).toBe(flap);
    // A device channel model returns no flap at all, so merging its four channels
    // over the pilot's controls would have dropped this to undefined.
    expect(pilot.controls().flap).not.toBeUndefined();
  });

  it('never lets the device choose the flap stop', () => {
    const pilot = radioPilot(PA18);
    pilot.pollGamepads([CONSOLE_PUSHED]);
    pilot.tick(0.5);
    expect(pilot.flap).toBe(0);
    expect(pilot.controls().flap).toBe(0);
  });
});

describe('the console ratchet is independent of how a frame’s steps were grouped', () => {
  it('reaches the same held throttle whether one frame or a hundred ran', () => {
    const grouped = radioPilot();
    grouped.pollGamepads([CONSOLE_PUSHED]);
    for (let step = 0; step < 100; step += 1) {
      grouped.tick(FIXED_STEP_SECONDS);
    }

    const perFrame = radioPilot();
    for (let frame = 0; frame < 100; frame += 1) {
      perFrame.pollGamepads([CONSOLE_PUSHED]);
      perFrame.tick(FIXED_STEP_SECONDS);
    }

    expect(perFrame.throttle).toBeCloseTo(grouped.throttle, 12);
    expect(grouped.throttle).toBeCloseTo(100 * FIXED_STEP_SECONDS, 12);
  });

  it('holds the lever at the stop when the step budget would overshoot', () => {
    const pilot = radioPilot();
    pilot.pollGamepads([CONSOLE_PUSHED]);
    pilot.tick(5);
    expect(pilot.throttle).toBe(1);
  });
});

describe('the page polls once a frame and steps every fixed step', () => {
  it('asks the host for snapshots once, before the fixed steps of that frame', () => {
    const frame = frameSource();
    expect(frame.match(/pilot\.pollGamepads\(/g) ?? []).toHaveLength(1);
    expect(frame).toMatch(/pilot\.pollGamepads\(readGamepads\(host\.gamepads\)\)/);
    const poll = frame.indexOf('pilot.pollGamepads(');
    const advance = frame.indexOf('clock.advance(');
    expect(advance).toBeGreaterThan(0);
    // Before the clock, so every step of this frame reads the same snapshot.
    expect(poll).toBeLessThan(advance);
    // No second snapshot per step.
    expect(frame.slice(advance).match(/pollGamepads/g) ?? []).toHaveLength(0);
  });

  it('applies the snapshot inside each fixed step of the fixed clock', () => {
    const frame = frameSource();
    const advance = frame.indexOf('clock.advance(');
    const step = frame.slice(advance, frame.indexOf('});', advance));
    expect(step).toMatch(/pilot\.tick\(FIXED_STEP_SECONDS\)/);
    expect(step).toMatch(/flight\.controls = pilot\.controls\(\);/);
  });

  it('asks the host for gamepads through the injected callback, not a DOM read', () => {
    expect(MAIN).toMatch(/gamepads\?:\s*GamepadSource/);
    expect(MAIN).toMatch(/readGamepads\(host\.gamepads\)/);
    // The browser's own call lives in the host page.
    expect(code(MAIN)).not.toMatch(/navigator\s*\.\s*getGamepads/);
  });

  it('adds no second keyboard listener and no gamepad key to the pilot', () => {
    expect(MAIN.match(/addEventListener\('keydown'/g) ?? []).toHaveLength(1);
    expect(INDEX.match(/addEventListener\('keydown'/g) ?? []).toHaveLength(0);
    expect(KEY_ACTIONS.KeyP).toBeUndefined();
    const pilot = radioPilot();
    pilot.pollGamepads([CONSOLE_PUSHED]);
    pilot.press('KeyP');
    expect(pilot.takeReset()).toBe(false);
    expect(pilot.throttle).toBe(0);
  });

  it('hands the core the pilot’s controls, not a device’s four channels', () => {
    expect(MAIN.match(/flight\.controls = /g) ?? []).toHaveLength(1);
    expect(MAIN).toMatch(/flight\.controls = pilot\.controls\(\);/);
  });

  it('implements the callback in the host page, treating a refusal as no device', () => {
    expect(INDEX).toMatch(/gamepads:\s*\(\)\s*=>/);
    expect(INDEX).toMatch(/navigator\.getGamepads/);
    const callback = INDEX.slice(INDEX.indexOf('gamepads:'));
    expect(callback).toMatch(/try\s*\{/);
    expect(callback).toMatch(/catch/);
    // The page still owns the clock and the frame queue and nothing else changed.
    expect(INDEX).toMatch(/now:\s*\(\)\s*=>\s*performance\.now\(\)/);
    expect(INDEX).toMatch(/scheduleFrame:\s*\(callback\)\s*=>\s*requestAnimationFrame/);
  });
});

describe('the pure module keeps the browser and the clock out', () => {
  it('reaches for no browser global and no clock', () => {
    const source = code(GAMEPAD);
    for (const banned of [
      /\bnavigator\b/,
      /\bdocument\b/,
      /\bwindow\b/,
      /\bperformance\b/,
      /\bDate\b/,
      /\brequestAnimationFrame\b/,
      /\bsetTimeout\b/,
      /\bsetInterval\b/,
      /\bMath\.random\b/,
    ]) {
      expect(source, `src/io/gamepad.ts uses ${String(banned)}`).not.toMatch(banned);
    }
  });

  it('never reads the pad’s timestamp', () => {
    expect(code(GAMEPAD)).not.toMatch(/timestamp/);
  });
});
