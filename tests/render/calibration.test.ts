/**
 * The calibration screen (S4/S8): the owner's own device, guided and measured.
 *
 * The guide is `CalibrationScreen` — state, transitions, T2 validation and the live
 * raw/applied numbers — and it is DOM-free, so the tests drive it exactly as
 * `main.ts` does: hand it a host snapshot list, press the buttons, read `view()`.
 * What cannot be mounted in Node is the page, so the panel's wiring (one keyboard
 * listener, `I` handled before the stick, the HUD's own cadence, the single
 * `hud.update`, the focus and reduced-motion rules in `index.html`) is pinned at the
 * source, the way `tests/render/perf.test.ts` pins `P`.
 *
 * Nothing here is a claim about real hardware. Every id is `calibration-test-…`, the
 * raw numbers are invented to exercise the code, and the only "device" is a plain
 * object shaped like the four `Gamepad` fields the adapter reads (S8).
 */

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { KEY_ACTIONS, Pilot, disconnectNotice } from '../../src/app/input';
import {
  AXIS_INDEX_CHOICES,
  CALIBRATION_CHANNELS,
  CALIBRATION_KEY,
  CALIBRATION_STEPS,
  CalibrationScreen,
  adoptedPilot,
  type CalibrationChannel,
  type CalibrationHost,
  type CalibrationView,
  type ChannelView,
  type EndpointName,
} from '../../src/app/calibration';
import { FIXED_STEP_SECONDS } from '../../src/core/simulation';
import { defaultAircraft, nextAircraft } from '../../src/data/aircraft/registry';
import { GamepadAdapter, type GamepadLike, type GamepadRegistration } from '../../src/io/gamepad';
import { normaliseStickAxis } from '../../src/io/reports';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

const MAIN = read('../../src/app/main.ts');
const INDEX = read('../../index.html');
const README = read('../../README.md');
const HUD = read('../../src/app/hud.ts');
const CALIBRATION = read('../../src/app/calibration.ts');

/** A file with its comments removed: prose may name a key, code is what is checked. */
const code = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');

const RANGER = defaultAircraft().aircraft;
const PA18 = nextAircraft(defaultAircraft()).aircraft;

/**
 * The pads are test objects, never a hardware claim: an invented id per class, and
 * raw numbers chosen to be obviously synthetic.
 */
const RADIO_PAD = 'calibration-test-radio';
const CONSOLE_PAD = 'calibration-test-pad';

interface TestHost {
  readonly host: CalibrationHost;
  readonly adopted: (GamepadRegistration | undefined)[];
  current(): GamepadRegistration | undefined;
}

/** The page's half of the screen, with the registration it ends up flying. */
function makeHost(initial?: GamepadRegistration): TestHost {
  const adopted: (GamepadRegistration | undefined)[] = [];
  let registration = initial;
  return {
    adopted,
    host: {
      current: () => registration,
      adopt: (next) => {
        adopted.push(next);
        registration = next;
      },
    },
    current: () => registration,
  };
}

function pad(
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

/** Four raw axes with one sample set: the assignment is the test's own choice. */
function axesWith(index: number, value: number): number[] {
  const axes = [0, 0, 0, 0];
  axes[index] = value;
  return axes;
}

/** One snapshot of a pad whose `index`-th axis reads `value`. */
function snapshotOf(index: number, value: number, id: string = RADIO_PAD): GamepadLike {
  return pad(axesWith(index, value), { id });
}

const STICK_AXES: Readonly<Record<'aileron' | 'elevator' | 'rudder', number>> = {
  aileron: 0,
  elevator: 1,
  rudder: 2,
};

const LEVER_AXIS = 3;

/** Asymmetric endpoints, the way a real stick's travel never is symmetric. */
const STICK_ENDPOINTS: Readonly<
  Record<'aileron' | 'elevator' | 'rudder', { low: number; center: number; high: number }>
> = {
  aileron: { low: 0.02, center: 0.48, high: 0.97 },
  elevator: { low: 0.05, center: 0.51, high: 0.93 },
  rudder: { low: 0.03, center: 0.52, high: 0.98 },
};

const LEVER_ENDPOINTS = { low: 0.01, high: 0.99 };

function captureStick(
  screen: CalibrationScreen,
  channel: 'aileron' | 'elevator' | 'rudder',
  id: string = RADIO_PAD,
): void {
  const index = STICK_AXES[channel];
  const points = STICK_ENDPOINTS[channel];
  for (const name of ['low', 'center', 'high'] as const) {
    screen.observe([snapshotOf(index, points[name], id)]);
    screen.capture(channel, name);
  }
}

function captureLever(screen: CalibrationScreen, id: string = RADIO_PAD): void {
  for (const name of ['low', 'high'] as const) {
    screen.observe([snapshotOf(LEVER_AXIS, LEVER_ENDPOINTS[name], id)]);
    screen.capture('throttle', name);
  }
}

function assignAll(screen: CalibrationScreen): void {
  screen.assign('aileron', STICK_AXES.aileron);
  screen.assign('elevator', STICK_AXES.elevator);
  screen.assign('rudder', STICK_AXES.rudder);
  screen.assign('throttle', LEVER_AXIS);
}

/** A complete radio draft for one pad: four channels, four indices, captured ends. */
function completeRadio(screen: CalibrationScreen, id: string = RADIO_PAD): void {
  assignAll(screen);
  captureStick(screen, 'aileron', id);
  captureStick(screen, 'elevator', id);
  captureStick(screen, 'rudder', id);
  captureLever(screen, id);
}

/** A complete radio draft: four channels, four indices, captured endpoints. */
function radioSession(): { screen: CalibrationScreen; world: TestHost } {
  const world = makeHost();
  const screen = new CalibrationScreen(world.host);
  screen.open([pad([0, 0, 0, 0])]);
  completeRadio(screen);
  return { screen, world };
}

/** A complete console draft: the throttle is a stick with a centre, not a lever. */
function consoleSession(): { screen: CalibrationScreen; world: TestHost } {
  const world = makeHost();
  const screen = new CalibrationScreen(world.host);
  screen.open([pad([0, 0, 0, 0], { id: CONSOLE_PAD })]);
  screen.setKind('console');
  assignAll(screen);
  captureStick(screen, 'aileron', CONSOLE_PAD);
  captureStick(screen, 'elevator', CONSOLE_PAD);
  captureStick(screen, 'rudder', CONSOLE_PAD);
  for (const name of ['low', 'center', 'high'] as const) {
    screen.observe([snapshotOf(LEVER_AXIS, { low: 0.1, center: 0.5, high: 0.9 }[name], CONSOLE_PAD)]);
    screen.capture('throttle', name);
  }
  return { screen, world };
}

function channelOf(view: CalibrationView, channel: CalibrationChannel): ChannelView {
  const found = view.channels.find((candidate) => candidate.channel === channel);
  if (found === undefined) {
    throw new Error(`no view for ${channel}`);
  }
  return found;
}

describe('the panel opens on the device that is there', () => {
  it('opens with no device and says so in words, with nothing to apply', () => {
    const world = makeHost();
    const screen = new CalibrationScreen(world.host);
    screen.open([]);

    const view = screen.view();
    expect(view.open).toBe(true);
    expect(view.step).toBe('device');
    expect(view.status).toBe('no-device');
    expect(view.statusText).toContain('No device reported yet');
    expect(view.statusText).toContain('keyboard still flies');
    expect(view.padId).toBe('');
    expect(view.canApply).toBe(false);
    // Nothing is invented for a device nobody has measured.
    for (const channel of CALIBRATION_CHANNELS) {
      const view$channel = channelOf(view, channel);
      expect(view$channel.index).toBeUndefined();
      expect(view$channel.raw).toBeUndefined();
      expect(view$channel.applied).toBeUndefined();
    }
  });

  it('adopts the lowest-index connected pad, the way the flight selects one', () => {
    const world = makeHost();
    const screen = new CalibrationScreen(world.host);
    screen.open([
      pad([0, 0, 0, 0], { index: 2, id: 'calibration-test-high' }),
      pad([0, 0, 0, 0], { index: 1, id: 'calibration-test-low' }),
    ]);

    // Both pads are plugged in; the one the adapter would read is the one shown.
    expect(screen.view().padId).toBe('calibration-test-low');
    // Nothing is assigned yet, so the panel is not flyable and says so — an
    // unmapped channel is an invalid mapping, not a quiet live one.
    expect(screen.view().status).toBe('invalid');
    expect(screen.view().statusText).toContain('Needs a fix');
    expect(screen.view().statusText).toContain('calibration-test-low');
    expect(screen.view().statusText).toContain('missing axis assignment');

    assignAll(screen);
    completeRadio(screen, 'calibration-test-low');
    const live = screen.view();
    expect(live.status).toBe('live');
    expect(live.statusText).toBe('Live \u00b7 calibration-test-low');
  });

  it('seeds every channel from the registration the page already flies', () => {
    const first = radioSession();
    expect(first.screen.apply()).toBe(true);
    const applied = first.world.current();
    expect(applied).toBeDefined();

    // Re-entering: the same device, plugged in, and the page already flies it.
    const world = makeHost(applied);
    const screen = new CalibrationScreen(world.host);
    screen.open([pad([0, 0, 0, 0])]);

    const view = screen.view();
    expect(view.padId).toBe(RADIO_PAD);
    expect(view.kind).toBe('radio');
    for (const channel of ['aileron', 'elevator', 'rudder'] as const) {
      const view$channel = channelOf(view, channel);
      expect(view$channel.index).toBe(STICK_AXES[channel]);
      expect(view$channel.endpoints.map((endpoint) => endpoint.value)).toEqual([
        STICK_ENDPOINTS[channel].low,
        STICK_ENDPOINTS[channel].center,
        STICK_ENDPOINTS[channel].high,
      ]);
    }
    const throttle = channelOf(view, 'throttle');
    expect(throttle.index).toBe(LEVER_AXIS);
    expect(throttle.endpoints.map((endpoint) => endpoint.name)).toEqual(['low', 'high']);
    expect(view.canApply).toBe(true);
  });

  it('never borrows one device’s numbers for another', () => {
    const first = radioSession();
    expect(first.screen.apply()).toBe(true);

    // The registered radio is unplugged and a different pad is what is there.
    const world = makeHost(first.world.current());
    const screen = new CalibrationScreen(world.host);
    screen.open([pad([0, 0, 0, 0], { id: CONSOLE_PAD })]);

    const view = screen.view();
    expect(view.padId).toBe(CONSOLE_PAD);
    expect(view.kind).toBe('radio');
    for (const channel of CALIBRATION_CHANNELS) {
      expect(channelOf(view, channel).index).toBeUndefined();
    }
    expect(view.canApply).toBe(false);
  });

  it('takes a pad that is plugged in while the panel is open', () => {
    const world = makeHost();
    const screen = new CalibrationScreen(world.host);
    screen.open([]);
    expect(screen.view().status).toBe('no-device');

    screen.observe([pad([0, 0, 0, 0])]);
    const view = screen.view();
    expect(view.padId).toBe(RADIO_PAD);
    expect(view.status).toBe('live');
  });
});

describe('the guided steps', () => {
  it('walks forward and back, and stops at both ends', () => {
    const { screen } = radioSession();
    screen.go('device');
    expect(screen.currentStep).toBe('device');

    for (const step of CALIBRATION_STEPS.slice(1)) {
      screen.next();
      expect(screen.currentStep).toBe(step);
    }
    // Past the last step is the last step, not a fifth one.
    screen.next();
    expect(screen.currentStep).toBe('review');

    screen.back();
    expect(screen.currentStep).toBe('endpoints');
    screen.go('device');
    screen.back();
    expect(screen.currentStep).toBe('device');
  });

  it('keeps the review’s raw and applied numbers live', () => {
    const { screen } = radioSession();
    screen.go('review');

    screen.observe([snapshotOf(STICK_AXES.aileron, 0.48)]);
    const centred = channelOf(screen.view(), 'aileron');
    expect(centred.raw).toBe(0.48);
    expect(centred.applied).toBe(0);

    screen.observe([snapshotOf(STICK_AXES.aileron, 0.97)]);
    const full = channelOf(screen.view(), 'aileron');
    expect(full.raw).toBe(0.97);
    expect(full.applied).toBeCloseTo(1, 10);
    expect(screen.currentStep).toBe('review');

    // A raw value past the captured high end still reads as full travel: the
    // endpoint map clamps, exactly as T2 does for a recorded frame.
    screen.observe([snapshotOf(STICK_AXES.aileron, 1)]);
    expect(channelOf(screen.view(), 'aileron').applied).toBeCloseTo(1, 10);
    expect(channelOf(screen.view(), 'aileron').notes).toContain('clamped');
  });

  it('says which step is current and what each one still needs', () => {
    const world = makeHost();
    const screen = new CalibrationScreen(world.host);
    screen.open([pad([0, 0, 0, 0])]);

    const states = (): Record<string, string> =>
      Object.fromEntries(screen.view().steps.map((step) => [step.step, step.state]));

    expect(states()).toEqual({
      device: 'current step',
      assign: 'to do',
      endpoints: 'to do',
      review: 'needs a fix',
    });

    assignAll(screen);
    expect(states().assign).toBe('done');
    expect(states().endpoints).toBe('to do');

    captureStick(screen, 'aileron');
    captureStick(screen, 'elevator');
    captureStick(screen, 'rudder');
    captureLever(screen);
    expect(states().endpoints).toBe('done');
    expect(states().review).toBe('ready');

    screen.next();
    expect(states().device).toBe('done');
  });
});

describe('each channel is assigned to a raw index the owner picked', () => {
  it('assigns and clears a channel', () => {
    const { screen } = radioSession();
    screen.assign('aileron', 5);
    expect(channelOf(screen.view(), 'aileron').index).toBe(5);
    expect(channelOf(screen.view(), 'aileron').axisText).toBe('Axis 5');

    screen.assign('aileron', undefined);
    const view = channelOf(screen.view(), 'aileron');
    expect(view.index).toBeUndefined();
    expect(view.axisText).toBe('Not assigned');
  });

  it('ignores an index the panel cannot offer', () => {
    const { screen } = radioSession();
    for (const index of [-1, AXIS_INDEX_CHOICES, 2.5, Number.NaN]) {
      screen.assign('aileron', index);
      expect(channelOf(screen.view(), 'aileron').index).toBe(STICK_AXES.aileron);
    }
  });

  it('calls a console’s throttle channel throttleStick in the profile', () => {
    const { screen } = consoleSession();
    expect(channelOf(screen.view(), 'aileron').profileKey).toBe('aileron');
    expect(channelOf(screen.view(), 'throttle').profileKey).toBe('throttleStick');
    expect(screen.view().kind).toBe('console');

    const registration = screen.view().canApply ? screen.apply() : false;
    expect(registration).toBe(true);
  });

  it('keeps the three sticks when the class changes and drops a lever’s centre', () => {
    const { screen } = consoleSession();
    expect(channelOf(screen.view(), 'throttle').endpoints.map((endpoint) => endpoint.name)).toEqual([
      'low',
      'center',
      'high',
    ]);

    screen.setKind('radio');
    const view = screen.view();
    expect(view.kind).toBe('radio');
    expect(channelOf(view, 'aileron').index).toBe(STICK_AXES.aileron);
    expect(channelOf(view, 'aileron').endpoints.map((endpoint) => endpoint.value)).toEqual([
      STICK_ENDPOINTS.aileron.low,
      STICK_ENDPOINTS.aileron.center,
      STICK_ENDPOINTS.aileron.high,
    ]);
    // A lever has no centre detent, so the console's centre is gone rather than
    // carried into a profile T2 would reject.
    expect(channelOf(view, 'throttle').endpoints.map((endpoint) => endpoint.name)).toEqual([
      'low',
      'high',
    ]);
    expect(view.problems).toEqual([]);
  });
});

describe('endpoints are captured from the raw readings of the moment', () => {
  it('records the live raw value under the button that was pressed', () => {
    const world = makeHost();
    const screen = new CalibrationScreen(world.host);
    screen.open([pad([0, 0, 0, 0])]);
    screen.assign('aileron', 0);

    // A recorded sequence of raw samples: the owner sweeps one stick through its
    // travel and presses Set at three moments. Each capture records that frame.
    const sweep = [0.31, 0.02, 0.55, 0.48, 0.74, 0.97];
    const plan: Readonly<Record<number, EndpointName>> = {
      0.02: 'low',
      0.48: 'center',
      0.97: 'high',
    };
    for (const value of sweep) {
      screen.observe([pad([value, 0, 0, 0])]);
      const endpoint = plan[value];
      if (endpoint !== undefined) {
        expect(screen.capture('aileron', endpoint)).toBe(true);
      }
    }

    let view = channelOf(screen.view(), 'aileron');
    expect(view.endpoints.map((endpoint) => endpoint.value)).toEqual([0.02, 0.48, 0.97]);
    expect(view.complete).toBe(true);

    // A capture records the reading of *that* frame, so a second press corrects it.
    screen.observe([pad([0.74, 0, 0, 0])]);
    expect(screen.capture('aileron', 'high')).toBe(true);
    view = channelOf(screen.view(), 'aileron');
    expect(view.endpoints[2]?.value).toBe(0.74);

    screen.observe([pad([0.97, 0, 0, 0])]);
    expect(screen.capture('aileron', 'high')).toBe(true);
    expect(channelOf(screen.view(), 'aileron').endpoints[2]?.value).toBe(0.97);
  });

  it('records nothing when there is no live sample to record', () => {
    const world = makeHost();
    const screen = new CalibrationScreen(world.host);
    screen.open([]);

    // No device at all, and then an unassigned channel on a live device.
    expect(screen.capture('aileron', 'low')).toBe(false);
    screen.observe([pad([0.5, 0.5, 0.5, 0.5])]);
    expect(screen.capture('aileron', 'low')).toBe(false);
    expect(channelOf(screen.view(), 'aileron').endpoints[0]?.value).toBeUndefined();

    // An assigned axis the snapshot does not carry is an unreadable one.
    screen.assign('aileron', 6);
    expect(screen.capture('aileron', 'low')).toBe(false);
    expect(channelOf(screen.view(), 'aileron').notes).toContain('no sample');
  });

  it('takes a typed endpoint and refuses one this class does not have', () => {
    const { screen } = radioSession();
    screen.setEndpoint('aileron', 'low', 0.04);
    expect(channelOf(screen.view(), 'aileron').endpoints[0]?.value).toBe(0.04);

    // A radio throttle is a lever: no centre endpoint exists to type.
    screen.setEndpoint('throttle', 'center', 0.5);
    expect(channelOf(screen.view(), 'throttle').endpoints.map((endpoint) => endpoint.name)).toEqual([
      'low',
      'high',
    ]);
    expect(screen.view().problems).toEqual([]);
  });
});

describe('inversion flips the applied value once', () => {
  it('flips a stick and says it did', () => {
    const { screen } = radioSession();
    screen.observe([snapshotOf(STICK_AXES.aileron, 0.97)]);
    expect(channelOf(screen.view(), 'aileron').applied).toBeCloseTo(1, 10);
    expect(channelOf(screen.view(), 'aileron').notes).not.toContain('inverted');

    screen.setInvert('aileron', true);
    const view = channelOf(screen.view(), 'aileron');
    expect(view.applied).toBeCloseTo(-1, 10);
    expect(view.notes).toContain('inverted');

    // Centred stays centred: an inverted zero is not a negative zero.
    screen.observe([snapshotOf(STICK_AXES.aileron, 0.48)]);
    expect(channelOf(screen.view(), 'aileron').applied).toBe(0);
  });

  it('inverts a lever as 1 - value, once', () => {
    const { screen } = radioSession();
    screen.observe([snapshotOf(LEVER_AXIS, 0.5)]);
    const direct = channelOf(screen.view(), 'throttle').applied;
    screen.setInvert('throttle', true);
    const inverted = channelOf(screen.view(), 'throttle').applied;
    expect(direct).toBeCloseTo(0.5, 10);
    expect(inverted).toBeCloseTo(0.5, 10);

    screen.observe([snapshotOf(LEVER_AXIS, 0.99)]);
    expect(channelOf(screen.view(), 'throttle').applied).toBeCloseTo(0, 10);
  });

  it('never inverts a sample it cannot read', () => {
    const { screen } = radioSession();
    screen.setInvert('aileron', true);
    screen.observe([pad([Number.NaN, 0.5, 0.5, 0.5])]);
    const view = channelOf(screen.view(), 'aileron');
    expect(view.raw).toBeUndefined();
    expect(view.applied).toBeUndefined();
    expect(view.notes).toContain('no sample');
  });
});

describe('validation is the page’s own validator, word for word', () => {
  it('names a channel that is not assigned', () => {
    const { screen } = radioSession();
    screen.assign('aileron', undefined);
    expect(screen.view().problems).toEqual([
      'invalid recorded report: missing axis assignment "aileron" for a radio stream',
    ]);
    expect(screen.view().status).toBe('invalid');
    expect(screen.view().statusText).toContain('Needs a fix');
    expect(screen.view().canApply).toBe(false);
  });

  it('names a raw index two channels claim', () => {
    const { screen } = radioSession();
    screen.assign('elevator', STICK_AXES.aileron);
    expect(screen.view().problems).toEqual([
      'invalid recorded report: raw index 0 is assigned to both "aileron" and "elevator"',
    ]);
  });

  it('names endpoints that are not strictly increasing', () => {
    const { screen } = radioSession();
    screen.setEndpoint('aileron', 'low', 0.6);
    screen.setEndpoint('aileron', 'center', 0.2);
    screen.setEndpoint('aileron', 'high', 0.9);
    expect(screen.view().problems).toEqual([
      'invalid recorded report: axis "aileron" endpoints are not strictly increasing: low 0.6, center 0.2, high 0.9',
    ]);
  });

  it('names an endpoint that was never captured', () => {
    const { screen } = radioSession();
    screen.setEndpoint('throttle', 'high', undefined);
    expect(screen.view().problems).toEqual([
      'invalid recorded report: axis "throttle" is missing its high endpoint',
    ]);
  });

  it('names a console’s throttle stick the way T2 does', () => {
    const { screen } = consoleSession();
    screen.assign('throttle', undefined);
    expect(screen.view().problems).toEqual([
      'invalid recorded report: missing axis assignment "throttleStick" for a console stream',
    ]);
  });
});

describe('an invalid draft never replaces a working registration', () => {
  it('refuses to apply and leaves the flying device exactly as it was', () => {
    const { screen, world } = radioSession();
    expect(screen.apply()).toBe(true);
    const flying = world.current();
    expect(flying).toBeDefined();
    expect(world.adopted).toHaveLength(1);

    // Broken after it was applied: two channels on one axis.
    screen.assign('elevator', STICK_AXES.aileron);
    screen.go('review');
    expect(screen.view().canApply).toBe(false);
    expect(screen.apply()).toBe(false);
    expect(world.adopted).toHaveLength(1);
    expect(world.current()).toBe(flying);
  });

  it('refuses to apply with no device, without inventing an error message', () => {
    const world = makeHost();
    const screen = new CalibrationScreen(world.host);
    screen.open([]);
    assignAll(screen);
    screen.go('review');

    expect(screen.view().problems).toEqual([]);
    expect(screen.view().canApply).toBe(false);
    expect(screen.apply()).toBe(false);
    expect(world.adopted).toHaveLength(0);
  });
});

describe('applying registers the device with the pilot that is flying', () => {
  it('produces a T3 registration the adapter accepts and flies it at once', () => {
    const { screen, world } = radioSession();
    expect(screen.apply()).toBe(true);
    const registration = world.current();
    if (registration === undefined) {
      throw new Error('no registration was adopted');
    }

    // The shape T3 reads, and the validator that decides whether it may fly.
    expect(registration.kind).toBe('radio');
    expect(registration.padId).toBe(RADIO_PAD);
    expect(Object.keys(registration.profile.axes).sort()).toEqual([
      'aileron',
      'elevator',
      'rudder',
      'throttle',
    ]);
    expect(() => new GamepadAdapter([registration])).not.toThrow();

    // The pilot flies it on the next poll, through the existing arbitration.
    const pilot = new Pilot(RANGER, [registration]);
    pilot.pollGamepads([snapshotOf(STICK_AXES.aileron, 0.97)]);
    expect(pilot.gamepadActive).toBe(true);
    expect(pilot.aileron).toBeCloseTo(1, 10);
    expect(pilot.aileron).toBeCloseTo(
      normaliseStickAxis(0.97, {
        index: STICK_AXES.aileron,
        invert: false,
        low: STICK_ENDPOINTS.aileron.low,
        center: STICK_ENDPOINTS.aileron.center,
        high: STICK_ENDPOINTS.aileron.high,
      }),
      10,
    );

    // A radio's throttle is the physical lever, passed straight through (S6).
    pilot.pollGamepads([snapshotOf(LEVER_AXIS, 0.99)]);
    expect(pilot.throttle).toBeCloseTo(1, 10);
  });

  it('inverts through the pilot exactly as the review table said', () => {
    const { screen, world } = radioSession();
    screen.setInvert('rudder', true);
    expect(screen.apply()).toBe(true);
    const registration = world.current();
    if (registration === undefined) {
      throw new Error('no registration was adopted');
    }
    // The same reading in the panel and through the pilot: one inversion, applied
    // to the normalised value after the endpoints have mapped it.
    screen.observe([snapshotOf(STICK_AXES.rudder, 0.98)]);
    const pilot = new Pilot(RANGER, [registration]);
    pilot.pollGamepads([snapshotOf(STICK_AXES.rudder, 0.98)]);
    expect(channelOf(screen.view(), 'rudder').applied).toBeCloseTo(-1, 10);
    expect(pilot.rudder).toBeCloseTo(-1, 10);
  });

  it('flies a console’s throttle as the virtual ratchet', () => {
    const { screen, world } = consoleSession();
    expect(screen.apply()).toBe(true);
    const registration = world.current();
    if (registration === undefined) {
      throw new Error('no registration was adopted');
    }
    expect(registration.kind).toBe('console');

    const pilot = new Pilot(RANGER, [registration]);
    pilot.pollGamepads([snapshotOf(LEVER_AXIS, 0.9, CONSOLE_PAD)]);
    expect(pilot.throttle).toBe(0);
    pilot.tick(FIXED_STEP_SECONDS);
    // The stick is pushed to its high end: one ratchet rate times one fixed step.
    expect(pilot.throttle).toBeCloseTo(1 * FIXED_STEP_SECONDS, 10);

    // And it holds when the stick returns to centre (S6).
    pilot.pollGamepads([snapshotOf(LEVER_AXIS, 0.5, CONSOLE_PAD)]);
    const held = pilot.throttle;
    pilot.tick(FIXED_STEP_SECONDS);
    expect(pilot.throttle).toBeCloseTo(held, 12);
  });
});

describe('leaving the panel', () => {
  it('close keeps what the session applied', () => {
    const { screen, world } = radioSession();
    expect(screen.apply()).toBe(true);
    const applied = world.current();
    screen.close();

    expect(screen.view().open).toBe(false);
    expect(world.current()).toBe(applied);
    expect(world.adopted).toHaveLength(1);
  });

  it('cancel puts the previous registration back', () => {
    const { screen, world } = radioSession();
    expect(screen.apply()).toBe(true);
    expect(world.current()).toBeDefined();

    screen.cancel();
    expect(world.adopted).toHaveLength(2);
    expect(world.current()).toBeUndefined();
    expect(screen.view().open).toBe(false);
  });

  it('restores the device the session replaced, not just “no device”', () => {
    const existing: GamepadRegistration = {
      kind: 'radio',
      padId: 'calibration-test-existing',
      profile: {
        name: 'calibration-test-existing',
        axes: {
          aileron: { index: 0, invert: false, low: 0.1, center: 0.5, high: 0.9 },
          elevator: { index: 1, invert: false, low: 0.1, center: 0.5, high: 0.9 },
          rudder: { index: 2, invert: false, low: 0.1, center: 0.5, high: 0.9 },
          throttle: { index: 3, invert: false, low: 0.1, high: 0.9 },
        },
      },
    };
    const world = makeHost(existing);
    const screen = new CalibrationScreen(world.host);
    screen.open([pad([0, 0, 0, 0])]);
    assignAll(screen);
    captureStick(screen, 'aileron');
    captureStick(screen, 'elevator');
    captureStick(screen, 'rudder');
    captureLever(screen);
    expect(screen.apply()).toBe(true);
    expect(world.current()).not.toBe(existing);

    screen.cancel();
    expect(world.current()).toBe(existing);
  });

  it('cancel without an apply never touches the page', () => {
    const world = makeHost();
    const screen = new CalibrationScreen(world.host);
    screen.open([pad([0, 0, 0, 0])]);
    assignAll(screen);
    screen.cancel();

    expect(world.adopted).toHaveLength(0);
    expect(world.current()).toBeUndefined();
  });
});

describe('a device that goes during calibration', () => {
  it('reads disconnected, stops the raw numbers and leaves the registration alone', () => {
    const { screen, world } = radioSession();
    expect(screen.apply()).toBe(true);
    const flying = world.current();
    expect(screen.view().status).toBe('live');

    screen.observe([]);
    const view = screen.view();
    expect(view.status).toBe('disconnected');
    expect(view.statusText).toContain('Disconnected');
    expect(view.statusText).toContain(RADIO_PAD);
    expect(view.statusText).toContain('keyboard still flies');
    for (const channel of CALIBRATION_CHANNELS) {
      expect(channelOf(view, channel).raw).toBeUndefined();
      expect(channelOf(view, channel).applied).toBeUndefined();
    }
    // The panel does not unregister anything: the flight's own failsafe is the
    // pilot's (S7), and the registration it was flying is still the one it has.
    expect(world.adopted).toHaveLength(1);
    expect(world.current()).toBe(flying);
  });

  it('comes back live when the device comes back', () => {
    const { screen } = radioSession();
    screen.observe([]);
    expect(screen.view().status).toBe('disconnected');

    screen.observe([pad([0.02, 0.05, 0.03, 0.01])]);
    const view = screen.view();
    expect(view.status).toBe('live');
    expect(channelOf(view, 'aileron').raw).toBe(0.02);
  });

  it('treats a pad the browser marks gone as gone', () => {
    const { screen } = radioSession();
    screen.observe([pad([0, 0, 0, 0], { connected: false })]);
    expect(screen.view().status).toBe('disconnected');
  });
});

describe('the page keeps flying while the panel is open', () => {
  it('leaves the keyboard’s own channels and lever working', () => {
    const { screen } = radioSession();
    screen.go('endpoints');
    const pilot = new Pilot(RANGER);

    pilot.press('ArrowRight');
    expect(pilot.aileron).toBe(1);
    pilot.release('ArrowRight');
    expect(pilot.aileron).toBe(0);

    pilot.press('KeyW');
    pilot.tick(FIXED_STEP_SECONDS);
    expect(pilot.throttle).toBeGreaterThan(0);
    pilot.release('KeyW');
    expect(screen.view().open).toBe(true);
  });

  it('is inert in the pilot, like the page’s other view keys', () => {
    const pilot = new Pilot(RANGER);
    pilot.press(CALIBRATION_KEY);
    expect(pilot.throttle).toBe(0);
    expect(pilot.flap).toBe(0);
    expect(pilot.takeReset()).toBe(false);
    expect(pilot.aileron).toBe(0);
    expect(KEY_ACTIONS[CALIBRATION_KEY]).toBeUndefined();
  });

  it('never drives the pilot, the clock or the pads itself', () => {
    const source = code(CALIBRATION);
    for (const banned of [
      /\bpollGamepads\(/,
      /\bpress\(/,
      /\brelease\(/,
      /\bnavigator\b/,
      /\bperformance\b/,
      /\bDate\b/,
      /\brequestAnimationFrame\b/,
      /\bsetTimeout\b/,
      /\bsetInterval\b/,
      /\blocalStorage\b/,
      /\bsessionStorage\b/,
      /\bindexedDB\b/,
      /\bMath\.random\b/,
    ]) {
      expect(source, `src/app/calibration.ts uses ${String(banned)}`).not.toMatch(banned);
    }
    // The pilot seams it does use: building the next pilot, and the two public
    // setters that carry the flight's state across the swap.
    expect(source.match(/\bnew Pilot\(/g) ?? []).toHaveLength(1);
    expect(source.match(/setStick\(/g) ?? []).toHaveLength(3);
  });

  it('leaves the HUD rows and the failsafe announcement untouched', () => {
    expect(HUD).not.toMatch(/calibrat/i);
    // The announcement is never read or written here: what crosses a pilot swap is
    // the pilot's own notice, handed over by the pilot's own seam, so nothing in
    // this file can invent one.
    expect(code(CALIBRATION)).not.toMatch(/deviceNotice|disconnectNotice/);
    expect(code(CALIBRATION)).toMatch(/next\.carryNoticeFrom\(previous\)/);
    // The HUD still takes the four arguments it had; the panel is not one of them.
    expect(HUD).toMatch(
      /export function hudRows\(\s*readings: Readings,\s*camera: CameraMode,\s*aircraft: Aircraft = AIRCRAFT,\s*inputNotice\?: string,\s*\)/,
    );
  });
});

describe('a registration is applied without resetting the flight', () => {
  it('carries the flap setting, the brake pedal, the wind and the lever across', () => {
    const previous = new Pilot(PA18);
    previous.press('KeyF');
    const flap = previous.flap;
    expect(flap).toBeGreaterThan(0);
    previous.press('KeyG');
    previous.press('KeyB');
    previous.tick(FIXED_STEP_SECONDS * 80);
    expect(previous.brakesOn).toBe(true);
    expect(previous.brakes).toBeCloseTo(1, 10);
    for (let notch = 0; notch < 6; notch += 1) {
      previous.press('KeyW');
      previous.release('KeyW');
    }
    const throttle = previous.throttle;
    expect(throttle).toBeGreaterThan(0);

    const { screen, world } = radioSession();
    expect(screen.apply()).toBe(true);
    const registration = world.current();
    const next = adoptedPilot(previous, PA18, registration);

    expect(next.flap).toBe(flap);
    expect(next.brakesOn).toBe(true);
    expect(next.brakes).toBeCloseTo(previous.brakes, 12);
    expect(next.windOn).toBe(true);
    expect(next.throttle).toBeCloseTo(throttle, 12);
    // And the device it was built with flies it on the next poll.
    next.pollGamepads([snapshotOf(STICK_AXES.aileron, 0.97)]);
    expect(next.gamepadActive).toBe(true);
    expect(next.aileron).toBeCloseTo(1, 10);
    // The lever a radio's own throttle reports then owns the throttle, as always.
    next.pollGamepads([snapshotOf(LEVER_AXIS, 0.5)]);
    expect(next.throttle).toBeCloseTo(0.5, 10);
  });

  it('adopting no registration is the keyboard-only pilot the page starts with', () => {
    const previous = new Pilot(RANGER);
    previous.press('KeyW');
    previous.release('KeyW');
    const throttle = previous.throttle;
    expect(throttle).toBeGreaterThan(0);

    const next = adoptedPilot(previous, RANGER, undefined);
    expect(next.gamepadActive).toBe(false);
    expect(next.throttle).toBeCloseTo(throttle, 12);

    // The keyboard flies the next pilot exactly as it flew the previous one.
    next.press('ArrowLeft');
    expect(next.aileron).toBe(-1);
    next.release('ArrowLeft');
    expect(next.aileron).toBe(0);
  });
});

/** The page as `main.ts` wires it: one registration, and one pilot rebuilt through `adoptedPilot`. */
interface TestPage {
  readonly screen: CalibrationScreen;
  pilot(): Pilot;
  registration(): GamepadRegistration | undefined;
}

function pageLike(): TestPage {
  let pilot = new Pilot(PA18);
  let registration: GamepadRegistration | undefined;
  const screen = new CalibrationScreen({
    current: () => registration,
    adopt: (next) => {
      registration = next;
      pilot = adoptedPilot(pilot, PA18, next);
    },
  });
  return { screen, pilot: () => pilot, registration: () => registration };
}

/** A page that already flies the radio this file calibrates. */
function calibratedPage(): TestPage {
  const page = pageLike();
  page.screen.open([pad([0, 0, 0, 0])]);
  completeRadio(page.screen);
  expect(page.screen.apply()).toBe(true);
  return page;
}

/** The radio flies, then it is unplugged: one announcement, on the pilot flying it. */
function loseRadio(page: TestPage): string {
  const flying = page.pilot();
  flying.pollGamepads([snapshotOf(LEVER_AXIS, 0.5)]);
  expect(flying.gamepadActive).toBe(true);
  flying.pollGamepads([]);
  const notice = flying.deviceNotice;
  expect(notice).toBe(disconnectNotice(RADIO_PAD));
  return notice ?? '';
}

/**
 * A calibration is not a forgetful swap of the failsafe (S4/S7).
 *
 * `adoptedPilot` builds a new `Pilot`, and the disconnect announcement belongs to
 * the flight that lost the device, not to the object that happened to be holding
 * the keys at the time. Opening the panel and applying, cancelling or pressing
 * `Escape` must not take the announcement away: only `R` and `M` do, exactly as
 * before the swap.
 */
describe('the disconnect announcement survives the pilot a calibration builds', () => {
  it('still says the device was lost after the owner applies a calibration', () => {
    const page = calibratedPage();
    const notice = loseRadio(page);
    const lost = page.pilot();

    // The pad is gone; its registration still seeds the draft and still validates.
    page.screen.open([]);
    expect(page.screen.apply()).toBe(true);

    // A new pilot is flying, and the announcement went with the flight.
    expect(page.pilot()).not.toBe(lost);
    expect(page.pilot().deviceNotice).toBe(notice);
    // The same words, once: a carried announcement is not a second one.
    expect(page.pilot().deviceNotice).toBe(disconnectNotice(RADIO_PAD));

    // `R` announces before its handling clears it, exactly as it always did.
    page.pilot().press('KeyR');
    expect(page.pilot().takeReset()).toBe(true);
    expect(page.pilot().deviceNotice).toBe(notice);
    page.pilot().centre();
    expect(page.pilot().deviceNotice).toBeUndefined();
  });

  it('keeps it across the Cancel button, and so across `Escape`', () => {
    const page = calibratedPage();
    const notice = loseRadio(page);

    page.screen.open([]);
    expect(page.screen.apply()).toBe(true);
    const applied = page.pilot();
    // The overlay's `Escape` and its Cancel button both call `cancel()`.
    page.screen.cancel();

    // Cancel after an apply puts the previous registration back, which is another
    // rebuilt pilot; the announcement is still the flight's.
    expect(page.pilot()).not.toBe(applied);
    expect(page.pilot().deviceNotice).toBe(notice);
  });

  it('is still the aircraft change’s to clear after the swap', () => {
    const page = calibratedPage();
    const notice = loseRadio(page);

    page.screen.open([]);
    expect(page.screen.apply()).toBe(true);
    expect(page.pilot().deviceNotice).toBe(notice);

    page.pilot().useAircraft(RANGER);
    expect(page.pilot().deviceNotice).toBeUndefined();
  });

  it('carries it when the swap drops the device and flies the keyboard alone', () => {
    const page = calibratedPage();
    const notice = loseRadio(page);

    const next = adoptedPilot(page.pilot(), PA18, undefined);
    expect(next.gamepadActive).toBe(false);
    expect(next.deviceNotice).toBe(notice);
  });

  it('mints no announcement when the flight had none', () => {
    const page = calibratedPage();
    expect(page.pilot().deviceNotice).toBeUndefined();

    page.screen.open([pad([0, 0, 0, 0])]);
    expect(page.screen.apply()).toBe(true);
    // A pilot rebuilt around a live device has nothing to announce.
    expect(page.pilot().deviceNotice).toBeUndefined();
    expect(page.pilot().gamepadActive).toBe(false);
  });
});

describe('the page wires the panel once, and nothing else moves', () => {
  /** The block of `main.ts` from one listener to the next. */
  function listenerSource(event: string, next: string): string {
    const start = MAIN.indexOf(`addEventListener('${event}'`);
    expect(start, `main.ts has no ${event} listener`).toBeGreaterThan(0);
    const end = MAIN.indexOf(next, start);
    expect(end, `main.ts has no ${next} after the ${event} listener`).toBeGreaterThan(start);
    return MAIN.slice(start, end);
  }

  /** The frame callback, from its declaration to the line that asks for the next one. */
  function frameSource(): string {
    const start = MAIN.indexOf('const frame = (');
    expect(start, 'main.ts no longer has a frame callback').toBeGreaterThan(0);
    const end = MAIN.indexOf('host.scheduleFrame(frame)', start);
    expect(end).toBeGreaterThan(start);
    return MAIN.slice(start, end);
  }

  it('opens on I from the existing keyboard listener, before the stick sees it', () => {
    expect(MAIN.match(/addEventListener\('keydown'/g) ?? []).toHaveLength(1);
    const keyboard = listenerSource('keydown', "addEventListener('keyup'");
    expect(keyboard, 'the keydown listener does not know I').toMatch(/CALIBRATION_KEY/);
    const toggle = keyboard.indexOf('panel.toggle(');
    const press = keyboard.indexOf('pilot.press(');
    expect(toggle, 'main.ts never opens the panel').toBeGreaterThan(0);
    expect(press).toBeGreaterThan(0);
    expect(toggle).toBeLessThan(press);
    // Opened on the pads the flight is about to poll, not on a read of its own.
    expect(keyboard).toMatch(/panel\.toggle\(readGamepads\(host\.gamepads\)\)/);
    expect(code(MAIN)).not.toMatch(/navigator\s*\.\s*getGamepads/);
  });

  it('draws the panel at the HUD’s cadence, from the frame that already runs', () => {
    const frame = frameSource();
    // One animation frame for the whole page, and no timer anywhere.
    expect(frame.match(/hud\.update\(/g) ?? []).toHaveLength(1);
    const hudBlock = frame.slice(frame.indexOf('if (now - lastHud'));
    expect(hudBlock).toMatch(/hudRows\(readings,/);
    expect(hudBlock).toMatch(/if \(calibration\.isOpen\)/);
    expect(hudBlock).toMatch(/calibration\.observe\(readGamepads\(host\.gamepads\)\)/);
    expect(hudBlock).toMatch(/panel\.render\(\)/);
    // The panel is fed after the HUD has been written, and never per fixed step.
    expect(hudBlock.indexOf('hud.update(')).toBeLessThan(hudBlock.indexOf('panel.render()'));
    const advance = frame.indexOf('clock.advance(');
    expect(advance).toBeGreaterThan(0);
    expect(frame.slice(advance, frame.indexOf('if (pilot.takeReset())')).match(/calibrat/g)).toBeNull();

    expect(code(MAIN)).not.toMatch(/requestAnimationFrame|setTimeout|setInterval/);
    expect(code(CALIBRATION)).not.toMatch(/requestAnimationFrame|setTimeout|setInterval/);
  });

  it('hands the new registration to the pilot that flies, and keeps one controls path', () => {
    // One pilot variable, rebuilt through the one seam, and the page still hands the
    // core exactly one set of controls.
    expect(MAIN).toMatch(/let pilot = new Pilot\(selected\.aircraft, GAMEPAD_PROFILES\)/);
    expect(MAIN).toMatch(/pilot = adoptedPilot\(pilot, flight\.aircraft, next\)/);
    expect(MAIN).toMatch(/registration = next;/);
    expect(MAIN.match(/flight\.controls = /g) ?? []).toHaveLength(1);
    expect(MAIN).toMatch(/flight\.controls = pilot\.controls\(\);/);
  });

  it('asks index.html for nothing the page does not carry', () => {
    // Every static selector the overlay mounts on must exist in the page, or its
    // constructor throws the moment `I` is pressed. The channel rows are built by
    // the overlay itself, so they are not in this list.
    const asked = [...CALIBRATION.matchAll(/'\[(data-cal-[a-z-]+(?:="[a-z]+")?)\]'/g)].map(
      (match) => match[1] as string,
    );
    expect(asked.length).toBeGreaterThanOrEqual(14);
    for (const selector of new Set(asked)) {
      expect(INDEX, `index.html has no [${selector}]`).toContain(selector);
    }
    // The two families the overlay asks for by class name instead of a literal.
    expect(CALIBRATION).toContain('`[data-cal-kind="${kind}"]`');
    expect(INDEX).toContain('data-cal-kind="radio"');
    expect(INDEX).toContain('data-cal-kind="console"');
  });

  it('declares the panel, its live region, its focus ring and reduced motion', () => {
    expect(INDEX).toMatch(/<section\s+id="calibration"\s+hidden/);
    expect(INDEX).toMatch(/aria-labelledby="calibration-title"/);
    expect(INDEX).toMatch(/id="calibration-title"/);
    expect(INDEX).toMatch(/data-cal-status role="status" aria-live="polite"/);
    expect(INDEX).toMatch(/data-cal-kind="radio"/);
    expect(INDEX).toMatch(/data-cal-kind="console"/);
    expect(INDEX).toMatch(/data-cal-action="apply"/);
    expect(INDEX).toMatch(/data-cal-table/);
    expect(INDEX).toMatch(/#calibration :focus-visible\s*\{[^}]*outline:/);
    expect(INDEX).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*#calibration\s*\{[^}]*scroll-behavior: auto/s);
    // The panel does not sit inside the HUD, and it names no other page panel.
    expect(INDEX).not.toMatch(/id="(?:input|gamepad|notice|disconnect)-/);
    expect(INDEX.indexOf('id="calibration"')).toBeGreaterThan(INDEX.indexOf('id="hud"'));
    // It is a key-driven panel: the page still has no inline keyboard listener.
    expect(INDEX.match(/addEventListener\('keydown'/g) ?? []).toHaveLength(0);
  });

  it('documents the key in the page legend and in the README', () => {
    expect(INDEX).toMatch(/<b>I<\/b> calibrate a radio or controller/);
    expect(README).toMatch(/`I` \| calibrate/);
    expect(README).toMatch(/session only|nothing is saved/i);
    expect(README).toMatch(/raw axis index/);
  });
});

describe('the panel opened by its own key is unchanged by the device choice', () => {
  it('still opens from one argument, seeded from the device the page flies', () => {
    // `I` and the toolbar button both call `toggle`, which calls `open(pads)` — one
    // argument, no class. The device choice (M10, T2) is a second way in (`openWith`),
    // and this is the proof that it did not become the first: with nothing registered
    // the class is still the default radio, and with a console registered it is still
    // the console's own, not anything the caller said.
    const fresh = new CalibrationScreen(makeHost().host);
    fresh.open([pad([0, 0, 0, 0])]);
    expect(fresh.view().kind).toBe('radio');
    expect(fresh.view().step).toBe('device');

    const console_ = consoleSession();
    expect(console_.screen.apply()).toBe(true);
    const registered = console_.world.current();
    expect(registered?.kind).toBe('console');

    const again = new CalibrationScreen(makeHost(registered).host);
    again.open([pad([0, 0, 0, 0], { id: CONSOLE_PAD })]);
    expect(again.view().kind).toBe('console');
    expect(again.view().padId).toBe(CONSOLE_PAD);
    // The draft is the same registration's numbers, not a class's defaults.
    expect(channelOf(again.view(), 'throttle').profileKey).toBe('throttleStick');
    expect(channelOf(again.view(), 'aileron').index).toBe(STICK_AXES.aileron);

    // The key's own path is still one argument in, and the class is still the panel's
    // first step rather than a step the caller skipped.
    expect(code(CALIBRATION)).toMatch(/toggle\([^)]*\)[\s\S]{0,400}this\.screen\.open\(pads\)/);
  });
});

describe('the keys the page already had keep their meaning', () => {
  it('has every flight key and none of the view keys', () => {
    expect(Object.keys(KEY_ACTIONS).sort()).toEqual([
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight',
      'ArrowUp',
      'KeyA',
      'KeyB',
      'KeyD',
      'KeyF',
      'KeyG',
      'KeyR',
      'KeyS',
      'KeyT',
      'KeyW',
    ]);
    for (const viewKey of ['KeyC', 'KeyM', 'KeyP', CALIBRATION_KEY]) {
      expect(KEY_ACTIONS[viewKey]).toBeUndefined();
    }
  });

  it('still flies the same channels and switches', () => {
    const pilot = new Pilot(RANGER);
    pilot.press('KeyG');
    expect(pilot.windOn).toBe(true);
    pilot.press('KeyB');
    pilot.tick(FIXED_STEP_SECONDS);
    expect(pilot.brakesOn).toBe(true);
    pilot.press('ArrowUp');
    expect(pilot.elevator).toBe(-1);
    pilot.release('ArrowUp');
    expect(pilot.elevator).toBe(0);
    pilot.press('KeyR');
    expect(pilot.takeReset()).toBe(true);
  });
});
