/**
 * The browser gamepad adapter: structural snapshots in, the channel model's own
 * controls out.
 *
 * Nothing here touches a browser. A `Gamepad`-shaped snapshot is a plain object —
 * the index the browser gave it, the id that names the physical device, whether it
 * is connected and the raw axes — so the whole adapter can be driven from
 * recorded-report fixtures (S8). The fixtures under `tests/fixtures/hid/` are
 * **synthetic authored** streams and say so; they are here as the oracle the live
 * adapter must reproduce exactly, not as a claim about any real radio or
 * controller.
 *
 * What these tests pin, in the order S2/S3/S6/S8 ask for it:
 *
 * - a page with no callback, no gamepads or a refused request is a page with no
 *   device, never a broken flight;
 * - a supplied profile is validated once, by the recorded-report layer's own
 *   validator, before any pad is read;
 * - selection is deterministic: the lowest-index connected pad whose **id** has a
 *   registered profile, holes and unregistered pads ignored, index reuse unable
 *   to bind the wrong profile;
 * - normalisation is T2's and shaping is T1's, so the same snapshot yields exactly
 *   the recorded replay's `ControlInputs`;
 * - the console ratchet is stepped by the injected delta only, never by the pad's
 *   own timestamp and never by how a frame's steps were grouped.
 */

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { validateAircraft, type Aircraft } from '../../src/core/aircraft';
import type { ControlInputs } from '../../src/core/forces';
import { FIXED_STEP_SECONDS } from '../../src/core/simulation';
import {
  GamepadAdapter,
  readGamepads,
  type GamepadLike,
  type GamepadRegistration,
} from '../../src/io/gamepad';
import {
  replayConsole,
  replayRadio,
  type ConsoleAxes,
  type RadioAxes,
  type ReportProfile,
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

/** The id a fixture's profile is registered against. */
const RADIO_PAD = 'synthetic-radio';
const CONSOLE_PAD = 'synthetic-console';

interface RawStream<Profile> {
  readonly profile: Profile;
  readonly frames: readonly { readonly atSeconds: number; readonly axes: readonly number[] }[];
}

function radioStream(): RawStream<ReportProfile<RadioAxes>> {
  return JSON.parse(RADIO_TEXT) as RawStream<ReportProfile<RadioAxes>>;
}

function consoleStream(): RawStream<ReportProfile<ConsoleAxes>> {
  return JSON.parse(CONSOLE_TEXT) as RawStream<ReportProfile<ConsoleAxes>>;
}

function ranger(): Aircraft {
  return validateAircraft(JSON.parse(AIRCRAFT_RAW));
}

function radioRegistration(padId: string = RADIO_PAD): GamepadRegistration {
  return { kind: 'radio', padId, profile: radioStream().profile };
}

function consoleRegistration(padId: string = CONSOLE_PAD): GamepadRegistration {
  return { kind: 'console', padId, profile: consoleStream().profile };
}

/** A snapshot of one registered pad, as `navigator.getGamepads()` would hand it in. */
function snapshot(
  axes: readonly number[],
  options: { index?: number; id?: string; connected?: boolean } = {},
): GamepadLike {
  return {
    index: options.index ?? 0,
    id: options.id ?? RADIO_PAD,
    connected: options.connected ?? true,
    axes,
  };
}

/** The radio fixture's raw frame `at`, as a live snapshot. */
function radioFrame(at: number, index = 0): GamepadLike {
  return snapshot(radioStream().frames[at]?.axes ?? [], { index, id: RADIO_PAD });
}

/** The console fixture's raw frame `at`, as a live snapshot. */
function consoleFrame(at: number, index = 0): GamepadLike {
  return snapshot(consoleStream().frames[at]?.axes ?? [], { index, id: CONSOLE_PAD });
}

describe('the host’s snapshot source', () => {
  it('is no device at all when the page has no callback', () => {
    expect(readGamepads(undefined)).toEqual([]);
  });

  it('is no device when the browser answers with nothing', () => {
    expect(readGamepads(() => null)).toEqual([]);
    expect(readGamepads(() => undefined)).toEqual([]);
  });

  it('treats a refused request as no device, not as a broken session', () => {
    // A `SecurityError` is what a browser throws when the Gamepad API is denied —
    // a cross-origin iframe or a permissions policy. The page keeps flying on the
    // keyboard; nothing propagates into the frame.
    const refused = (): readonly (GamepadLike | null)[] => {
      const error = new Error('The request is not allowed by the user agent.');
      error.name = 'SecurityError';
      throw error;
    };
    expect(readGamepads(refused)).toEqual([]);
  });

  it('passes the browser’s own list through, holes and all', () => {
    const pads = [snapshot([0.5, 0.5, 0.5, 0.5], { index: 1 }), null];
    expect(readGamepads(() => pads)).toBe(pads);
  });
});

describe('a supplied profile is validated before a pad is read', () => {
  it('accepts the profiles the recorded-report fixtures carry', () => {
    expect(() => new GamepadAdapter([radioRegistration(), consoleRegistration()])).not.toThrow();
    const adapter = new GamepadAdapter([radioRegistration()]);
    expect(adapter.poll([radioFrame(0)])).toBe(true);
  });

  it('rejects a profile the recorded-report layer rejects, with its own message', () => {
    const broken = radioRegistration();
    const axes = broken.profile.axes as unknown as Record<string, Record<string, unknown>>;
    axes.aileron = { ...axes.aileron, center: 0.12 };
    expect(() => new GamepadAdapter([broken])).toThrow(
      new Error(
        'invalid recorded report: axis "aileron" endpoints are not strictly increasing: low 0.12, center 0.12, high 0.86',
      ),
    );
  });

  it('rejects a lever that declares the phantom midpoint it does not have', () => {
    const broken = radioRegistration();
    const axes = broken.profile.axes as unknown as Record<string, Record<string, unknown>>;
    axes.throttle = { ...axes.throttle, center: 0 };
    expect(() => new GamepadAdapter([broken])).toThrow(
      new Error('invalid recorded report: axis "throttle" is a lever, so a center endpoint is unsupported'),
    );
  });

  it('rejects a raw index that is not a non-negative integer', () => {
    const broken = radioRegistration();
    const axes = broken.profile.axes as unknown as Record<string, Record<string, unknown>>;
    axes.elevator = { ...axes.elevator, index: -1 };
    expect(() => new GamepadAdapter([broken])).toThrow(
      new Error('invalid recorded report: axis "elevator" raw index must be a non-negative integer, got -1'),
    );
  });

  it('rejects a registration that names no device class or no pad', () => {
    const wheel = { kind: 'wheel', padId: RADIO_PAD, profile: radioStream().profile };
    expect(() => new GamepadAdapter([wheel as unknown as GamepadRegistration])).toThrow(
      new Error('invalid gamepad profile: unsupported kind "wheel", expected "radio" or "console"'),
    );
    expect(() => new GamepadAdapter([radioRegistration('')])).toThrow(
      new Error('invalid gamepad profile: padId must be a non-empty string, got ""'),
    );
    expect(() => new GamepadAdapter([null as unknown as GamepadRegistration])).toThrow(
      new Error('invalid gamepad profile: registration is not an object'),
    );
  });

  it('rejects two profiles for one pad, because one id cannot mean two devices', () => {
    expect(() => new GamepadAdapter([radioRegistration(), consoleRegistration(RADIO_PAD)])).toThrow(
      new Error(`invalid gamepad profile: pad "${RADIO_PAD}" is registered twice`),
    );
  });
});

describe('device selection is deterministic', () => {
  it('is no device when nothing is plugged in', () => {
    const adapter = new GamepadAdapter([radioRegistration()]);
    expect(adapter.poll([])).toBe(false);
    expect(adapter.poll([null, null])).toBe(false);
    expect(adapter.poll(null)).toBe(false);
    expect(adapter.attached).toBe(false);
    expect(adapter.padId).toBeUndefined();
    expect(adapter.controls(ranger())).toBeUndefined();
  });

  it('reads the lowest-index connected pad with a registered profile', () => {
    const adapter = new GamepadAdapter([radioRegistration(), consoleRegistration()]);
    // The higher index comes first in the list; the rule is the pad's own index.
    const chosen = adapter.poll([
      consoleFrame(0, 4),
      null,
      radioFrame(0, 2),
      radioFrame(0, 7),
    ]);
    expect(chosen).toBe(true);
    expect(adapter.padId).toBe(RADIO_PAD);
    expect(adapter.attached).toBe(true);
  });

  it('ignores a pad whose id has no profile, and a pad the browser says is gone', () => {
    const adapter = new GamepadAdapter([radioRegistration()]);
    expect(adapter.poll([snapshot([0, 0, 0, 0], { index: 0, id: 'unregistered' })])).toBe(false);
    expect(adapter.poll([snapshot([0, 0, 0, 0], { index: 1, connected: false })])).toBe(false);
    // A stale, disconnected snapshot at a lower index must not shadow a live pad.
    expect(
      adapter.poll([
        snapshot([0, 0, 0, 0], { index: 0, connected: false }),
        radioFrame(0, 5),
      ]),
    ).toBe(true);
    expect(adapter.padId).toBe(RADIO_PAD);
  });

  it('picks the device up when it arrives late, and drops it when it goes', () => {
    const adapter = new GamepadAdapter([radioRegistration()]);
    expect(adapter.poll([])).toBe(false);
    expect(adapter.poll([radioFrame(0, 3)])).toBe(true);
    expect(adapter.poll([null, null, null, radioFrame(0, 3)])).toBe(true);
    expect(adapter.poll([])).toBe(false);
    expect(adapter.attached).toBe(false);
  });

  it('matches by id, so a reused index cannot bind the previous device’s profile', () => {
    // A radio leaves index 0 and a console arrives at the same index. The console's
    // throttle is a ratchet, the radio's a direct lever: the raw value 1 at the
    // console's throttle-stick index is a full push, not a full-open lever.
    const adapter = new GamepadAdapter([radioRegistration(), consoleRegistration()]);
    adapter.poll([radioFrame(0, 0)]);
    expect(adapter.padId).toBe(RADIO_PAD);
    adapter.poll([consoleFrame(0, 0)]);
    expect(adapter.padId).toBe(CONSOLE_PAD);
    adapter.poll([snapshot([0.5, 1, 0.5, 0.5], { index: 0, id: CONSOLE_PAD })]);
    adapter.step(ranger(), 0.5);
    // 0.5 s of a full push at 1.0/s: the ratchet, not the radio's direct lever.
    expect(adapter.controls(ranger())?.throttle).toBeCloseTo(0.5, 12);
  });

  it('reads the same snapshot the same way every time', () => {
    const adapter = new GamepadAdapter([radioRegistration()]);
    const frame = radioFrame(1, 2);
    adapter.poll([frame]);
    const first = JSON.stringify(adapter.controls(ranger()));
    adapter.poll([frame]);
    const second = JSON.stringify(adapter.controls(ranger()));
    adapter.poll([null, null, frame]);
    const third = JSON.stringify(adapter.controls(ranger()));
    expect(second).toBe(first);
    expect(third).toBe(first);
  });
});

describe('normalisation is the recorded-report layer’s and shaping the channel model’s', () => {
  function expectControls(actual: ControlInputs | undefined, expected: ControlInputs): void {
    expect(actual).toBeDefined();
    const controls = actual as ControlInputs;
    expect(controls.aileron).toBeCloseTo(expected.aileron, 12);
    expect(controls.elevator).toBeCloseTo(expected.elevator, 12);
    expect(controls.rudder).toBeCloseTo(expected.rudder, 12);
    expect(controls.throttle).toBeCloseTo(expected.throttle, 12);
    // The device never touches the flap lever.
    expect(controls.flap).toBeUndefined();
  }

  it('reproduces the recorded radio replay frame for frame', () => {
    const aircraft = ranger();
    const replay = replayRadio(aircraft, radioStream());
    const adapter = new GamepadAdapter([radioRegistration()]);
    replay.forEach((recorded, position) => {
      adapter.poll([radioFrame(position)]);
      // The radio's throttle is the physical lever: direct, no ratchet, no delta.
      expectControls(adapter.controls(aircraft), recorded.controls);
      expectControls(adapter.step(aircraft, FIXED_STEP_SECONDS), recorded.controls);
    });
  });

  it('reproduces the recorded console replay, ratchet included', () => {
    const aircraft = ranger();
    const replay = replayConsole(aircraft, consoleStream());
    const adapter = new GamepadAdapter([consoleRegistration()]);
    replay.forEach((recorded, position) => {
      adapter.poll([consoleFrame(position)]);
      expectControls(adapter.step(aircraft, recorded.deltaSeconds), recorded.controls);
      // And reading it without stepping moves no lever.
      expectControls(adapter.controls(aircraft), recorded.controls);
    });
  });

  it('degrades unreadable samples exactly as a recorded frame does', () => {
    const aircraft = ranger();
    const broken = {
      ...radioStream(),
      frames: [{ atSeconds: 0, axes: [Number.NaN, Number.NaN, Number.NaN, Number.NaN] }],
    };
    const recorded = replayRadio(aircraft, broken)[0]?.controls as ControlInputs;
    const adapter = new GamepadAdapter([radioRegistration()]);
    adapter.poll([snapshot([Number.NaN, Number.NaN, Number.NaN, Number.NaN])]);
    expectControls(adapter.controls(aircraft), recorded);
    expect(adapter.controls(aircraft)).toMatchObject({
      aileron: 0,
      elevator: 0,
      rudder: 0,
      throttle: 0,
    });
  });

  it('degrades an index the snapshot does not carry to centre and closed', () => {
    const adapter = new GamepadAdapter([radioRegistration()]);
    adapter.poll([snapshot([])]);
    expect(adapter.controls(ranger())).toMatchObject({
      aileron: 0,
      elevator: 0,
      rudder: 0,
      throttle: 0,
    });
    // Only the elevator's index (0) is there; the other three are unreadable, not
    // guessed, and the elevator itself is read at full travel.
    adapter.poll([snapshot([0.9])]);
    expect(adapter.controls(ranger())).toMatchObject({
      aileron: 0,
      elevator: 1,
      rudder: 0,
      throttle: 0,
    });
  });

  it('clamps an out-of-range axis exactly as a recorded frame does', () => {
    const aircraft = ranger();
    // The radio fixture's indices: elevator 0, throttle 1, rudder 2, aileron 3.
    const wild = [9, 9, -9, -9];
    const recorded = replayRadio(aircraft, {
      ...radioStream(),
      frames: [{ atSeconds: 0, axes: wild }],
    })[0]?.controls as ControlInputs;
    const adapter = new GamepadAdapter([radioRegistration()]);
    adapter.poll([snapshot(wild)]);
    expectControls(adapter.controls(aircraft), recorded);
    // The lever is clamped at its stops, not wrapped or read as a fraction.
    expect(adapter.controls(aircraft)?.throttle).toBe(1);
    adapter.poll([snapshot([0.5, -5, 0.5, 0.5])]);
    expect(adapter.controls(aircraft)?.throttle).toBe(0);
  });
});

describe('the console ratchet runs on the injected fixed step', () => {
  /** One full push of the console's throttle stick, in its own raw units. */
  const PUSHED = [0.5, 0.9, 0.5, 0.5];

  it('moves the held throttle by rate times the step, and never on a read', () => {
    const aircraft = ranger();
    const adapter = new GamepadAdapter([consoleRegistration()]);
    adapter.poll([snapshot(PUSHED, { id: CONSOLE_PAD })]);
    expect(adapter.controls(aircraft)?.throttle).toBe(0);
    adapter.step(aircraft, FIXED_STEP_SECONDS);
    expect(adapter.controls(aircraft)?.throttle).toBeCloseTo(FIXED_STEP_SECONDS, 12);
    adapter.step(aircraft, FIXED_STEP_SECONDS);
    expect(adapter.controls(aircraft)?.throttle).toBeCloseTo(2 * FIXED_STEP_SECONDS, 12);
  });

  it('holds when the stick returns to centre', () => {
    const aircraft = ranger();
    const adapter = new GamepadAdapter([consoleRegistration()]);
    adapter.poll([snapshot(PUSHED, { id: CONSOLE_PAD })]);
    adapter.step(aircraft, 0.25);
    adapter.poll([consoleFrame(0)]);
    adapter.step(aircraft, 5);
    expect(adapter.controls(aircraft)?.throttle).toBeCloseTo(0.25, 12);
  });

  it('does not depend on how a frame’s steps were grouped', () => {
    const aircraft = ranger();
    const grouped = new GamepadAdapter([consoleRegistration()]);
    grouped.poll([snapshot(PUSHED, { id: CONSOLE_PAD })]);
    for (let step = 0; step < 100; step += 1) {
      grouped.step(aircraft, FIXED_STEP_SECONDS);
    }

    // The same 100 steps of the same snapshot, but one poll and one step per frame.
    const perFrame = new GamepadAdapter([consoleRegistration()]);
    for (let frame = 0; frame < 100; frame += 1) {
      perFrame.poll([snapshot(PUSHED, { id: CONSOLE_PAD })]);
      perFrame.step(aircraft, FIXED_STEP_SECONDS);
    }

    expect(perFrame.controls(aircraft)?.throttle).toBeCloseTo(
      grouped.controls(aircraft)?.throttle ?? Number.NaN,
      12,
    );
    expect(grouped.controls(aircraft)?.throttle).toBeCloseTo(100 * FIXED_STEP_SECONDS, 12);
  });

  it('ignores a step of no time, a negative step and a step it cannot read', () => {
    const aircraft = ranger();
    const adapter = new GamepadAdapter([consoleRegistration()]);
    adapter.poll([snapshot(PUSHED, { id: CONSOLE_PAD })]);
    adapter.step(aircraft, 0.5);
    for (const dt of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      adapter.step(aircraft, dt);
      expect(adapter.controls(aircraft)?.throttle).toBeCloseTo(0.5, 12);
    }
  });

  it('never reads the pad’s own timestamp, and never mutates the snapshot', () => {
    const aircraft = ranger();
    const adapter = new GamepadAdapter([consoleRegistration()]);
    const axes = [...PUSHED];
    const hostile = {
      index: 0,
      id: CONSOLE_PAD,
      connected: true,
      axes,
      get timestamp() {
        throw new Error('the adapter read Gamepad.timestamp');
      },
    } as unknown as GamepadLike;
    adapter.poll([hostile]);
    adapter.step(aircraft, FIXED_STEP_SECONDS);
    expect(adapter.controls(aircraft)?.throttle).toBeCloseTo(FIXED_STEP_SECONDS, 12);
    // The adapter reads the snapshot; it never writes it back.
    expect(axes).toEqual(PUSHED);
  });

  it('keeps a radio’s throttle direct: no amount of held time moves it', () => {
    const aircraft = ranger();
    const adapter = new GamepadAdapter([radioRegistration()]);
    adapter.poll([radioFrame(1)]);
    const throttle = adapter.controls(aircraft)?.throttle;
    expect(throttle).toBeCloseTo(0.3, 12);
    for (let step = 0; step < 250; step += 1) {
      adapter.step(aircraft, FIXED_STEP_SECONDS);
    }
    expect(adapter.controls(aircraft)?.throttle).toBeCloseTo(0.3, 12);
  });
});

describe('the inactive and reset seam T4 will use', () => {
  it('is inactive until a snapshot is polled', () => {
    const adapter = new GamepadAdapter([consoleRegistration()]);
    expect(adapter.attached).toBe(false);
    expect(adapter.controls(ranger())).toBeUndefined();
    expect(adapter.step(ranger(), FIXED_STEP_SECONDS)).toBeUndefined();
  });

  it('detaches and closes the ratchet, leaving no lever behind', () => {
    const aircraft = ranger();
    const adapter = new GamepadAdapter([consoleRegistration()]);
    adapter.poll([snapshot([0.5, 0.9, 0.5, 0.5], { id: CONSOLE_PAD })]);
    adapter.step(aircraft, 0.5);
    expect(adapter.controls(aircraft)?.throttle).toBeCloseTo(0.5, 12);
    adapter.reset();
    expect(adapter.attached).toBe(false);
    expect(adapter.controls(aircraft)).toBeUndefined();
    // Reattached, the lever starts closed rather than where it was left.
    adapter.poll([consoleFrame(0)]);
    adapter.step(aircraft, 5);
    expect(adapter.controls(aircraft)?.throttle).toBe(0);
  });

  it('can be reset when there was never a device, without complaint', () => {
    const adapter = new GamepadAdapter([consoleRegistration()]);
    expect(() => adapter.reset()).not.toThrow();
    expect(adapter.attached).toBe(false);
  });

  it('a disconnect leaves the lever where it was, because T4 owns the failsafe', () => {
    const aircraft = ranger();
    const adapter = new GamepadAdapter([consoleRegistration()]);
    adapter.poll([snapshot([0.5, 0.9, 0.5, 0.5], { id: CONSOLE_PAD })]);
    adapter.step(aircraft, 0.5);
    // The pad is gone; nothing here centres, closes or announces anything.
    expect(adapter.poll([])).toBe(false);
    adapter.poll([consoleFrame(0)]);
    adapter.step(aircraft, 5);
    expect(adapter.controls(aircraft)?.throttle).toBeCloseTo(0.5, 12);
  });
});
