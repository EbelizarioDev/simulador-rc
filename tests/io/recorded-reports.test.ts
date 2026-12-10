/**
 * The recorded-report layer: fixtures in, the channel model's own outputs out.
 *
 * Every assertion goes through the public functions. A fixture is only ever
 * parsed or validated whole, and a replay is only ever read through the
 * `ControlInputs` the flight core is handed, never through internal storage.
 *
 * Both fixtures under `tests/fixtures/hid/` are **synthetic authored** streams,
 * not real hardware recordings; each says so in its own `recording` field, and
 * the tests pin that field. Real radio and controller recordings can replace
 * them at owner acceptance without touching this file.
 */

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { validateAircraft, type Aircraft } from '../../src/core/aircraft';
import type { ControlInputs } from '../../src/core/forces';
import {
  ThrottleRatchet,
  radioControlInputs,
  consoleControlInputs,
  type RadioChannels,
  type ConsoleChannels,
} from '../../src/io/channels';
import {
  normaliseLeverAxis,
  normaliseStickAxis,
  replayConsole,
  replayRadio,
  validateConsoleReport,
  validateRadioReport,
  validateRecordedReport,
  type LeverEndpoints,
  type StickEndpoints,
} from '../../src/io/reports';

const RADIO_TEXT = readFileSync(new URL('../fixtures/hid/radio.json', import.meta.url), 'utf8');
const CONSOLE_TEXT = readFileSync(
  new URL('../fixtures/hid/console.json', import.meta.url),
  'utf8',
);

const AIRCRAFT_RAW = readFileSync(
  new URL('../../src/data/aircraft/ranger-v2-1220.json', import.meta.url),
  'utf8',
);

function ranger(): Aircraft {
  return validateAircraft(JSON.parse(AIRCRAFT_RAW));
}

/** A mutable copy of a raw stream, so one field at a time can be broken. */
interface RawAxis {
  [key: string]: unknown;
}
interface RawProfile {
  name?: unknown;
  notes?: unknown;
  axes?: Record<string, RawAxis>;
}
interface RawStream {
  kind?: unknown;
  recording?: unknown;
  notes?: unknown;
  profile?: RawProfile;
  frames?: Record<string, unknown>[];
}

function radioRaw(): RawStream {
  return JSON.parse(RADIO_TEXT) as RawStream;
}

function consoleRaw(): RawStream {
  return JSON.parse(CONSOLE_TEXT) as RawStream;
}

type RawFrame = Record<string, unknown>;

function frameAt(stream: RawStream, index: number): RawFrame {
  const frames = stream.frames ?? [];
  return frames[index] as RawFrame;
}

function expectControls(
  controls: ControlInputs,
  expected: { aileron: number; elevator: number; rudder: number; throttle: number },
): void {
  expect(controls.aileron).toBeCloseTo(expected.aileron, 12);
  expect(controls.elevator).toBeCloseTo(expected.elevator, 12);
  expect(controls.rudder).toBeCloseTo(expected.rudder, 12);
  expect(controls.throttle).toBeCloseTo(expected.throttle, 12);
  expect(controls.flap).toBeUndefined();
}

describe('recorded radio stream', () => {
  it('is marked a synthetic authored fixture, not a hardware recording', () => {
    const stream = validateRadioReport(JSON.parse(RADIO_TEXT));
    expect(stream.kind).toBe('radio');
    expect(stream.recording).toBe('synthetic-authored');
    expect(stream.frames.map((frame) => frame.atSeconds)).toEqual([0, 0.25, 0.5, 0.75, 1]);
  });

  it('assigns the semantic axis the profile names, not the frame’s array order', () => {
    const replay = replayRadio(ranger(), radioRaw());
    // The aileron is raw index 3, the throttle index 1: guessing array order would
    // put the elevator's value on the aileron instead.
    expect(replay[1]?.channels.aileron).toBeCloseTo(-0.5, 12);
    expect(replay[1]?.channels.elevator).toBeCloseTo(0.375, 12);
    expect(replay[1]?.channels.rudder).toBeCloseTo(0.5, 12);
    expect(replay[1]?.channels.throttle).toBeCloseTo(0.3, 12);

    const remapped = radioRaw();
    const axes = remapped.profile?.axes ?? {};
    axes.aileron!.index = 0;
    axes.elevator!.index = 3;
    remapped.frames = [
      { atSeconds: 0, axes: [0.65, -1, 0.55, 0.5] },
      { atSeconds: 0.5, axes: [0.48, -1, 0.55, 0.65] },
    ];
    const swapped = replayRadio(ranger(), remapped);
    // The same raw numbers now mean the opposite channels, because the profile says so.
    expect(swapped[0]?.channels.aileron).toBeCloseTo(-17 / 38, 12);
    expect(swapped[0]?.channels.elevator).toBe(0);
    expect(swapped[1]?.channels.aileron).toBe(0);
    expect(swapped[1]?.channels.elevator).toBeCloseTo(0.375, 12);
  });

  it('pins the exact ControlInputs of every recorded frame', () => {
    const replay = replayRadio(ranger(), radioRaw());
    expect(replay).toHaveLength(5);
    expect(replay.map((frame) => frame.atSeconds)).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expectControls(replay[0]!.controls, { aileron: 0, elevator: 0, rudder: 0, throttle: 0 });
    expectControls(replay[1]!.controls, {
      aileron: -0.3875,
      elevator: 0.2783203125,
      rudder: 0.3875,
      throttle: 0.3,
    });
    expectControls(replay[2]!.controls, { aileron: 1, elevator: 1, rudder: 1, throttle: 0.8 });
    expectControls(replay[3]!.controls, { aileron: 0, elevator: 0, rudder: 0, throttle: 0.5 });
    expectControls(replay[4]!.controls, {
      aileron: 0.3875,
      elevator: -1,
      rudder: -1,
      throttle: 0,
    });
  });

  it('clamps raw values outside the profile’s endpoints', () => {
    const replay = replayRadio(ranger(), radioRaw());
    // 1.2 is above the elevator's high endpoint and 0.02 below the aileron's low.
    expect(replay[2]?.channels.elevator).toBe(1);
    expect(replay[2]?.channels.aileron).toBe(1);
    expect(replay[2]?.controls.throttle).toBe(0.8);
    const below = replayRadio(ranger(), {
      ...radioRaw(),
      frames: [{ atSeconds: 0, axes: [-0.2, -5, -0.5, 0.2] }],
    });
    expect(below[0]?.channels.elevator).toBe(-1);
    expect(below[0]?.channels.rudder).toBe(-1);
    expect(below[0]?.controls.throttle).toBe(0);
  });

  it('centres non-finite stick samples and closes a non-finite throttle', () => {
    const broken = radioRaw();
    frameAt(broken, 1).axes = [Number.NaN, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY, Number.NaN];
    const replay = replayRadio(ranger(), broken);
    expect(replay[1]?.channels).toEqual({
      aileron: 0,
      elevator: 0,
      rudder: 0,
      throttle: 0,
    });
    expectControls(replay[1]!.controls, { aileron: 0, elevator: 0, rudder: 0, throttle: 0 });
    // The good frames around it are untouched: one bad sample is not a bad stream.
    expect(replay[0]?.controls.aileron).toBe(0);
    expect(replay[2]?.controls.elevator).toBe(1);
  });

  it('feeds the channel model’s own radio function instead of shaping anything itself', () => {
    const replay = replayRadio(ranger(), radioRaw());
    for (const frame of replay) {
      expect(frame.controls).toEqual(radioControlInputs(ranger(), frame.channels));
    }
  });

  it('replays byte for byte', () => {
    const first = JSON.stringify(replayRadio(ranger(), radioRaw()));
    const second = JSON.stringify(replayRadio(ranger(), radioRaw()));
    const third = JSON.stringify(replayRadio(ranger(), JSON.parse(RADIO_TEXT) as RawStream));
    expect(second).toBe(first);
    expect(third).toBe(first);
  });
});

describe('recorded console stream', () => {
  it('is marked a synthetic authored fixture, not a hardware recording', () => {
    const stream = validateConsoleReport(JSON.parse(CONSOLE_TEXT));
    expect(stream.kind).toBe('console');
    expect(stream.recording).toBe('synthetic-authored');
    expect(stream.frames.map((frame) => frame.atSeconds)).toEqual([0, 0.5, 1, 1.5, 2, 2.5]);
  });

  it('pins the exact ControlInputs of every recorded frame', () => {
    const replay = replayConsole(ranger(), consoleRaw());
    expect(replay).toHaveLength(6);
    expect(replay.map((frame) => frame.atSeconds)).toEqual([0, 0.5, 1, 1.5, 2, 2.5]);
    expectControls(replay[0]!.controls, { aileron: 0, elevator: 0, rudder: 0, throttle: 0 });
    expectControls(replay[1]!.controls, {
      aileron: 0.3875,
      elevator: 0,
      rudder: 0,
      throttle: 0.5,
    });
    expectControls(replay[2]!.controls, {
      aileron: 0,
      elevator: 0,
      rudder: 0.3875,
      throttle: 0.5,
    });
    expectControls(replay[3]!.controls, {
      aileron: -0.3875,
      elevator: 0,
      rudder: 0,
      throttle: 0.25,
    });
    expectControls(replay[4]!.controls, {
      aileron: 0,
      elevator: 1,
      rudder: 0,
      throttle: 0.25,
    });
    expectControls(replay[5]!.controls, { aileron: 0, elevator: 0, rudder: 0, throttle: 0 });
  });

  it('maps the spring-loaded throttle stick and the inverted elevator through the profile', () => {
    const replay = replayConsole(ranger(), consoleRaw());
    const channels = replay[1]?.channels;
    expect(channels?.aileron).toBeCloseTo(0.5, 12);
    expect(channels?.elevator).toBe(0);
    expect(channels?.rudder).toBe(0);
    expect(channels?.throttleStick).toBe(1);
    // Raw 0.25 is the elevator's low endpoint, inverted into +1 of pull.
    expect(replay[4]?.channels.elevator).toBe(1);
    expect(replay[4]?.controls.elevator).toBe(1);
  });

  it('derives the ratchet steps from the injected timestamps, never a clock', () => {
    const stretched = consoleRaw();
    frameAt(stretched, 2).atSeconds = 1.5;
    frameAt(stretched, 3).atSeconds = 1.75;
    const replay = replayConsole(ranger(), stretched);
    expect(replay.map((frame) => frame.deltaSeconds)).toEqual([0, 0.5, 1, 0.25, 0.25, 0.5]);
    // Raise 1.0 x 0.5 s -> 0.5, hold through 1.0 s, then 0.3 -> -0.5 x 0.25 s.
    expect(replay[2]?.controls.throttle).toBe(0.5);
    expect(replay[3]?.controls.throttle).toBeCloseTo(0.375, 12);
  });

  it('holds, lowers and holds again with no input, then ends closed', () => {
    const replay = replayConsole(ranger(), consoleRaw());
    const throttle = replay.map((frame) => frame.controls.throttle);
    expect(throttle[1]).toBe(0.5);
    expect(throttle[2]).toBe(0.5);
    expect(throttle[3]).toBeCloseTo(0.25, 12);
    expect(throttle[4]).toBeCloseTo(0.25, 12);
    expect(throttle[5]).toBe(0);
  });

  it('holds the ratchet through a non-finite throttle stick and centres the sticks', () => {
    const broken = consoleRaw();
    frameAt(broken, 2).axes = [Number.NaN, Number.NaN, Number.NaN, Number.NaN];
    // Everything after the bad frame is neutral, so the ratchet is held, not re-driven.
    for (const position of [3, 4, 5]) {
      frameAt(broken, position).axes = [0.5, 0.5, 0.5, 0.5];
    }
    const ratchet = new ThrottleRatchet();
    const replay = replayConsole(ranger(), broken, ratchet);
    expect(replay[2]?.channels.throttleStick).toBe(0);
    expect(replay[2]?.controls.throttle).toBe(0.5);
    expect(replay[2]?.controls.aileron).toBe(0);
    expect(ratchet.throttle).toBe(0.5);
  });

  it('feeds the channel model’s own console function instead of shaping anything itself', () => {
    const ratchet = new ThrottleRatchet();
    const replay = replayConsole(ranger(), consoleRaw(), ratchet);
    const reference = new ThrottleRatchet();
    for (const frame of replay) {
      const expected = consoleControlInputs(ranger(), reference, frame.channels, frame.deltaSeconds);
      expect(frame.controls).toEqual(expected);
    }
    expect(reference.throttle).toBe(replay[5]?.controls.throttle);
  });

  it('can be reset and replayed from the closed stop', () => {
    const ratchet = new ThrottleRatchet();
    replayConsole(ranger(), consoleRaw(), ratchet);
    expect(ratchet.throttle).toBe(0);
    ratchet.reset(1);
    expect(ratchet.throttle).toBe(1);
    ratchet.reset();
    const replay = replayConsole(ranger(), consoleRaw(), ratchet);
    expect(replay[1]?.controls.throttle).toBe(0.5);
    expect(ratchet.throttle).toBe(0);
  });

  it('replays byte for byte and isolates duplicate runs with fresh state', () => {
    const freshFirst = replayConsole(ranger(), consoleRaw());
    const freshSecond = replayConsole(ranger(), consoleRaw());
    expect(JSON.stringify(freshSecond)).toBe(JSON.stringify(freshFirst));

    const shared = new ThrottleRatchet();
    const sharedFirst = replayConsole(ranger(), consoleRaw(), shared);
    shared.reset();
    const sharedSecond = replayConsole(ranger(), consoleRaw(), shared);
    expect(JSON.stringify(sharedSecond)).toBe(JSON.stringify(sharedFirst));
    // An unreset ratchet demonstrably carries state into the next run...
    const continued = new ThrottleRatchet();
    replayConsole(ranger(), consoleRaw(), continued);
    expect(continued.throttle).toBe(0);
    continued.reset(0.5);
    const afterHold = replayConsole(ranger(), consoleRaw(), continued);
    expect(afterHold[2]?.controls.throttle).toBe(1);
    expect(afterHold[2]?.controls.throttle).not.toBe(freshFirst[2]?.controls.throttle);
  });
});

describe('axis normalisation primitives', () => {
  const aileron: StickEndpoints = {
    index: 3,
    invert: false,
    low: 0.12,
    center: 0.48,
    high: 0.86,
  };
  const throttle: LeverEndpoints = { index: 1, invert: false, low: -1, high: 1 };

  it('maps a stick’s endpoints piecewise to -1, 0 and +1', () => {
    expect(normaliseStickAxis(0.12, aileron)).toBe(-1);
    expect(normaliseStickAxis(0.48, aileron)).toBe(0);
    expect(normaliseStickAxis(0.86, aileron)).toBe(1);
  });

  it('maps asymmetric endpoints linearly on each side of centre', () => {
    expect(normaliseStickAxis(0.3, aileron)).toBeCloseTo(-0.5, 12);
    expect(normaliseStickAxis(0.67, aileron)).toBeCloseTo(0.5, 12);
    expect(normaliseStickAxis(0.67, { ...aileron, low: 0.2, center: 0.4, high: 0.9 })).toBeCloseTo(
      0.54,
      12,
    );
  });

  it('clamps a stick outside its endpoints', () => {
    expect(normaliseStickAxis(1.4, aileron)).toBe(1);
    expect(normaliseStickAxis(-0.3, aileron)).toBe(-1);
  });

  it('applies inversion exactly once, after normalisation', () => {
    const inverted: StickEndpoints = { ...aileron, invert: true };
    for (const raw of [0.12, 0.3, 0.48, 0.67, 0.86]) {
      const upright = normaliseStickAxis(raw, aileron);
      expect(normaliseStickAxis(raw, inverted)).toBe(upright === 0 ? 0 : -upright);
    }
    expect(normaliseStickAxis(0.48, inverted)).toBe(0);
    expect(normaliseStickAxis(0.3, inverted)).toBeCloseTo(0.5, 12);
  });

  it('maps a radio lever from low to high with no phantom midpoint', () => {
    expect(normaliseLeverAxis(-1, throttle)).toBe(0);
    expect(normaliseLeverAxis(1, throttle)).toBe(1);
    expect(normaliseLeverAxis(0, throttle)).toBe(0.5);
    expect(normaliseLeverAxis(-0.4, throttle)).toBeCloseTo(0.3, 12);
    expect(normaliseLeverAxis(-5, throttle)).toBe(0);
    expect(normaliseLeverAxis(5, throttle)).toBe(1);
  });

  it('inverts a lever once and leaves an unreadable lever closed', () => {
    const inverted: LeverEndpoints = { ...throttle, invert: true };
    expect(normaliseLeverAxis(-1, inverted)).toBe(1);
    expect(normaliseLeverAxis(1, inverted)).toBe(0);
    expect(normaliseLeverAxis(-0.4, inverted)).toBeCloseTo(0.7, 12);
    for (const raw of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(normaliseLeverAxis(raw, throttle)).toBe(0);
      expect(normaliseLeverAxis(raw, inverted)).toBe(0);
    }
  });

  it('degrades an unreadable stick to centre with no negative zero', () => {
    for (const raw of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(Object.is(normaliseStickAxis(raw, aileron), 0)).toBe(true);
      expect(Object.is(normaliseStickAxis(raw, { ...aileron, invert: true }), 0)).toBe(true);
      expect(Object.is(normaliseStickAxis(0.48, aileron), 0)).toBe(true);
      expect(Object.is(normaliseStickAxis(0.48, { ...aileron, invert: true }), 0)).toBe(true);
    }
  });
});

describe('recorded stream validation', () => {
  function rejects(raw: unknown, message: string): void {
    expect(() => validateRecordedReport(raw)).toThrow(new Error(`invalid recorded report: ${message}`));
  }

  it('accepts both shipped fixtures', () => {
    const radio = validateRecordedReport(JSON.parse(RADIO_TEXT));
    const consoleStream = validateRecordedReport(JSON.parse(CONSOLE_TEXT));
    expect(radio.kind).toBe('radio');
    expect(consoleStream.kind).toBe('console');
  });

  it('rejects a payload that is not an object', () => {
    rejects(null, 'payload is not an object');
    rejects('radio', 'payload is not an object');
  });

  it('rejects an unsupported stream kind', () => {
    rejects({ ...radioRaw(), kind: 'keyboard' }, 'unsupported stream kind "keyboard", expected "radio" or "console"');
    rejects({ ...radioRaw(), kind: undefined }, 'unsupported stream kind undefined, expected "radio" or "console"');
  });

  it('rejects an unmarked or unsupported recording provenance', () => {
    rejects(
      { ...radioRaw(), recording: 'guessed' },
      'unsupported recording provenance "guessed", expected "synthetic-authored" or "real-device-recording"',
    );
    const unmarked = radioRaw();
    delete unmarked.recording;
    rejects(unmarked, 'unsupported recording provenance undefined, expected "synthetic-authored" or "real-device-recording"');
  });

  it('rejects a key the report model does not carry, such as buttons', () => {
    rejects({ ...radioRaw(), buttons: [1, 2] }, 'unsupported stream key "buttons"');
  });

  it('rejects a missing profile or axis table', () => {
    const noProfile = radioRaw();
    delete noProfile.profile;
    rejects(noProfile, 'profile is missing or not an object');
    const noAxes = radioRaw();
    delete noAxes.profile!.axes;
    rejects(noAxes, 'profile.axes is missing or not an object');
  });

  it('rejects a missing axis assignment for the stream’s kind', () => {
    const noAileron = radioRaw();
    delete noAileron.profile!.axes!.aileron;
    rejects(noAileron, 'missing axis assignment "aileron" for a radio stream');
    const noThrottle = radioRaw();
    delete noThrottle.profile!.axes!.throttle;
    rejects(noThrottle, 'missing axis assignment "throttle" for a radio stream');
    const noStick = consoleRaw();
    delete noStick.profile!.axes!.throttleStick;
    rejects(noStick, 'missing axis assignment "throttleStick" for a console stream');
  });

  it('rejects an axis the stream’s kind does not have', () => {
    const withFlap = radioRaw();
    withFlap.profile!.axes!.flap = { index: 3, invert: false, low: 0, center: 0.5, high: 1 };
    rejects(withFlap, 'unsupported axis "flap" for a radio stream');
    const withLever = consoleRaw();
    withLever.profile!.axes!.throttle = { index: 1, invert: false, low: -1, high: 1 };
    rejects(withLever, 'unsupported axis "throttle" for a console stream');
  });

  it('rejects two axes on the same raw index', () => {
    const duplicate = radioRaw();
    duplicate.profile!.axes!.elevator!.index = 3;
    rejects(duplicate, 'raw index 3 is assigned to both "aileron" and "elevator"');
  });

  it('rejects a non-integer or negative raw index', () => {
    const fractional = radioRaw();
    fractional.profile!.axes!.aileron!.index = 1.5;
    rejects(fractional, 'axis "aileron" raw index must be a non-negative integer, got 1.5');
    const negative = radioRaw();
    negative.profile!.axes!.aileron!.index = -1;
    rejects(negative, 'axis "aileron" raw index must be a non-negative integer, got -1');
  });

  it('rejects a raw index outside the axes the frames carry', () => {
    const outOfRange = radioRaw();
    outOfRange.profile!.axes!.aileron!.index = 4;
    rejects(outOfRange, 'axis "aileron" raw index 4 is outside the 4 axes the frames carry');
  });

  it('rejects a missing or non-finite endpoint', () => {
    const missing = radioRaw();
    delete missing.profile!.axes!.elevator!.high;
    rejects(missing, 'axis "elevator" is missing its high endpoint');
    const leverMissing = radioRaw();
    delete leverMissing.profile!.axes!.throttle!.low;
    rejects(leverMissing, 'axis "throttle" is missing its low endpoint');
    const infinite = radioRaw();
    infinite.profile!.axes!.aileron!.center = Number.POSITIVE_INFINITY;
    rejects(infinite, 'axis "aileron" center endpoint is not finite');
    const notANumber = radioRaw();
    notANumber.profile!.axes!.rudder!.low = Number.NaN;
    rejects(notANumber, 'axis "rudder" low endpoint is not finite');
  });

  it('rejects degenerate endpoints that cannot be ordered', () => {
    const flatLow = radioRaw();
    flatLow.profile!.axes!.aileron!.center = 0.12;
    rejects(
      flatLow,
      'axis "aileron" endpoints are not strictly increasing: low 0.12, center 0.12, high 0.86',
    );
    const flatHigh = radioRaw();
    flatHigh.profile!.axes!.elevator!.center = 0.9;
    rejects(
      flatHigh,
      'axis "elevator" endpoints are not strictly increasing: low 0.2, center 0.9, high 0.9',
    );
    const reversedLever = radioRaw();
    reversedLever.profile!.axes!.throttle!.low = 1;
    reversedLever.profile!.axes!.throttle!.high = -1;
    rejects(
      reversedLever,
      'axis "throttle" endpoints are not strictly increasing: low 1, high -1',
    );
  });

  it('rejects a lever that declares the phantom midpoint it does not have', () => {
    const phantom = radioRaw();
    phantom.profile!.axes!.throttle!.center = 0;
    rejects(phantom, 'axis "throttle" is a lever, so a center endpoint is unsupported');
  });

  it('rejects a malformed inversion flag or an unknown axis key', () => {
    const badInvert = radioRaw();
    badInvert.profile!.axes!.aileron!.invert = 'yes';
    rejects(badInvert, 'axis "aileron" invert must be true or false, got "yes"');
    const typo = radioRaw();
    typo.profile!.axes!.aileron!.centre = 0.5;
    rejects(typo, 'axis "aileron" has an unsupported key "centre"');
  });

  it('rejects frames that are missing, empty or not objects', () => {
    const noFrames = radioRaw();
    delete noFrames.frames;
    rejects(noFrames, 'frames must be an array');
    rejects({ ...radioRaw(), frames: [] }, 'frames must not be empty');
    const notAFrame = radioRaw();
    notAFrame.frames![2] = 7 as unknown as Record<string, unknown>;
    rejects(notAFrame, 'frame 2 is not an object');
  });

  it('rejects a frame whose raw axes are not an array of the declared width', () => {
    const notAnArray = radioRaw();
    frameAt(notAnArray, 0).axes = 'raw';
    rejects(notAnArray, 'frame 0 raw axes must be an array');
    const short = radioRaw();
    frameAt(short, 2).axes = [0.5, 0.5, 0.5];
    rejects(short, 'frame 2 carries 3 raw axes, expected 4');
  });

  it('rejects a negative or non-finite timestamp', () => {
    const negative = radioRaw();
    frameAt(negative, 0).atSeconds = -0.5;
    rejects(negative, 'frame 0 timestamp -0.5 is negative');
    const notFinite = radioRaw();
    frameAt(notFinite, 1).atSeconds = Number.NaN;
    rejects(notFinite, 'frame 1 timestamp must be a finite number, got NaN');
    const infinite = radioRaw();
    frameAt(infinite, 1).atSeconds = Number.POSITIVE_INFINITY;
    rejects(infinite, 'frame 1 timestamp must be a finite number, got Infinity');
    const notANumber = radioRaw();
    frameAt(notANumber, 1).atSeconds = 'later';
    rejects(notANumber, 'frame 1 timestamp must be a finite number, got "later"');
  });

  it('rejects duplicated and out-of-order timestamps', () => {
    const duplicate = radioRaw();
    frameAt(duplicate, 2).atSeconds = 0.25;
    rejects(duplicate, 'frame 2 timestamp 0.25 duplicates frame 1');
    const unordered = radioRaw();
    frameAt(unordered, 2).atSeconds = 0.1;
    rejects(unordered, 'frame 2 timestamp 0.1 is not after frame 1 timestamp 0.25');
  });

  it('rejects a broken radio stream before any stateful replay', () => {
    const broken = radioRaw();
    frameAt(broken, 4).atSeconds = 0.5;
    expect(() => replayRadio(ranger(), broken)).toThrow(
      new Error('invalid recorded report: frame 4 timestamp 0.5 is not after frame 3 timestamp 0.75'),
    );
  });

  it('leaves the prior ratchet value unchanged when a console replay is rejected', () => {
    const broken = consoleRaw();
    frameAt(broken, 5).atSeconds = 2;
    const ratchet = new ThrottleRatchet(0.4);
    expect(() => replayConsole(ranger(), broken, ratchet)).toThrow(
      new Error('invalid recorded report: frame 5 timestamp 2 duplicates frame 4'),
    );
    expect(ratchet.throttle).toBe(0.4);

    const wrongIndex = consoleRaw();
    wrongIndex.profile!.axes!.throttleStick!.index = 0;
    expect(() => replayConsole(ranger(), wrongIndex, ratchet)).toThrow(
      new Error('invalid recorded report: raw index 0 is assigned to both "rudder" and "throttleStick"'),
    );
    expect(ratchet.throttle).toBe(0.4);
  });

  it('rejects a broken stream without stepping a ratchet that was never validated', () => {
    const broken = consoleRaw();
    frameAt(broken, 3).axes = [0.5, 0.5];
    const ratchet = new ThrottleRatchet(0.4);
    expect(() => replayConsole(ranger(), broken, ratchet)).toThrow(
      new Error('invalid recorded report: frame 3 carries 2 raw axes, expected 4'),
    );
    expect(ratchet.throttle).toBe(0.4);
  });

  it('throws for a console stream handed to the radio replay and vice versa', () => {
    expect(() => replayRadio(ranger(), consoleRaw())).toThrow(
      new Error('invalid recorded report: unsupported stream kind "console", expected "radio"'),
    );
    expect(() => replayConsole(ranger(), radioRaw())).toThrow(
      new Error('invalid recorded report: unsupported stream kind "radio", expected "console"'),
    );
  });

  it('freezes a validated stream so a replay cannot be mutated underneath it', () => {
    const stream = validateRadioReport(JSON.parse(RADIO_TEXT));
    expect(Object.isFrozen(stream)).toBe(true);
    expect(Object.isFrozen(stream.profile.axes.aileron)).toBe(true);
    expect(Object.isFrozen(stream.frames[0])).toBe(true);
    expect(Object.isFrozen(stream.frames[0]?.axes)).toBe(true);
  });
});

describe('unused channel model contracts still hold', () => {
  it('leaves flap to its owner and keeps radio/console contracts distinct', () => {
    const radioChannels: RadioChannels = replayRadio(ranger(), radioRaw())[0]!.channels;
    const consoleChannels: ConsoleChannels = replayConsole(ranger(), consoleRaw())[0]!.channels;
    expect(radioChannels.throttle).toBe(0);
    expect(consoleChannels.throttleStick).toBe(0);
    expect(radioControlInputs(ranger(), radioChannels).flap).toBeUndefined();
    expect(consoleControlInputs(ranger(), new ThrottleRatchet(), consoleChannels, 0).flap).toBeUndefined();
  });
});
