/**
 * The calibration screen: the owner's own radio or controller, measured instead of
 * guessed (S4 — "Ver y configurar canales").
 *
 * Three layers live here, in the order a reader needs them:
 *
 * 1. **`CalibrationScreen`** — the whole guide as data and rules: which step is
 *    current, which raw index each channel is assigned to, whether it is inverted,
 *    where its endpoints sit, what the live raw and applied values are, and
 *    whether the draft is a valid registration. It touches no DOM and reads no
 *    clock, so it is driven headless by the tests exactly as the page drives it.
 * 2. **`CalibrationOverlay`** — the few DOM lines that put that data on the page
 *    and hand button presses back. It builds its rows once and then only writes
 *    changed text, so a focused `<select>` is never replaced under the owner's
 *    hands, and it never runs at frame rate.
 * 3. **`adoptedPilot`** — how a validated registration reaches the flight: a
 *    `Pilot` built with it, carrying the state the previous pilot had.
 *
 * ## Nothing is guessed, and nothing is saved
 *
 * An axis index, an inversion and three endpoints are **that device's** numbers.
 * They are captured from the device in front of the owner (`capture`), never
 * inferred from a controller model, a `Gamepad.mapping`, an array position or a
 * fixture. The registration this screen builds is the T2/T3 shape
 * (`GamepadRegistration`: a class, a pad `id` and a `ReportProfile`), and it is
 * validated by **the very validator the flight uses** — `GamepadAdapter`'s
 * constructor, which is T2's recorded-report validator — so a message the owner
 * reads here is the message a broken registration would throw, and the rules
 * (ordering, inversion, duplicate indices, unknown keys) are not written twice.
 *
 * The registration is **session-only**: it lives in the page's memory (`main.ts`
 * owns one variable) and is replaced by a new one at the next calibration. Nothing
 * is written to `localStorage`, `sessionStorage`, the Cache API or a file — saving
 * device profiles is not in this milestone (S4).
 *
 * ## Re-entering starts from what the device already is
 *
 * `open` seeds the draft from the registration the page is **currently flying**
 * (`host.current()`): the same indices, inversions and endpoints the owner last
 * calibrated. A device with no registration starts empty, with every channel
 * unassigned, because an empty draft is the truth about a device nobody has
 * measured yet. A *different* device — one whose `id` is not the registered pad's
 * — starts empty too: carrying one transmitter's endpoints onto another would be
 * exactly the synthetic guess this screen exists to replace.
 *
 * ## The page keeps flying
 *
 * The panel is a view of the same frame the HUD already renders: `main.ts` reads
 * the host's gamepads once per frame for the flight and hands the panel the same
 * callback at the HUD's own 25 Hz. There is no second animation frame, no timer and
 * no clock in this file. Opening the panel does not pause the physics,
 * does not touch the pilot's keys and does not stop the disconnect failsafe
 * (`src/app/input.ts`): a stick or a key flies the aeroplane throughout, and the
 * panel's own numbers can only ever change its own rows.
 *
 * ## Which key
 *
 * `I` — input. It is the one free mnemonic left beside the flight keys and the
 * page's own (`C` camera, `M` aircraft, `P` frame time, `G` wind, `R` reset,
 * `F` flaps, `B` brakes, `W`/`S`/arrows/`A`/`D`). `I` is deliberately **not** in
 * `KEY_ACTIONS`: the pilot never sees it, exactly like `P`.
 *
 * ## The device choice is a second door, not a second panel
 *
 * The page opens on one question — keyboard, pad or radio (M10, T2; S3/S4) — and its
 * two device answers arrive here with the class already chosen (`open`'s
 * `preselected`, driven by `toggle`'s sibling `openWith`). That is the whole of the
 * interaction between the two screens: the class the owner just picked is the class
 * the panel starts on, and everything else — the device it seeds from, the step it
 * starts on, `Escape`, `Cancel`, the validator, the registration it may replace — is
 * unchanged. Opening it with `I` therefore behaves exactly as it always has, which
 * `tests/render/calibration.test.ts` pins beside the device choice's own tests.
 */

import type { Aircraft } from '../core/aircraft';
import {
  GamepadAdapter,
  type GamepadLike,
  type GamepadRegistration,
} from '../io/gamepad';
import { normaliseLeverAxis, normaliseStickAxis } from '../io/reports';
import { Pilot } from './input';

/** The key that opens and closes the calibration screen. It is not a flight key. */
export const CALIBRATION_KEY = 'KeyI';

/** A radio's four channels, or a console's four (a lever against a throttle stick). */
export type DeviceClass = 'radio' | 'console';

/** The four channels, by the core's own names, in the core's order. */
export type CalibrationChannel = 'aileron' | 'elevator' | 'rudder' | 'throttle';

/** The guided steps, in the order the stepper shows them. */
export type CalibrationStep = 'device' | 'assign' | 'endpoints' | 'review';

/** One endpoint of a channel's travel. A lever has no `center`. */
export type EndpointName = 'low' | 'center' | 'high';

/** How the device in front of the owner reads right now. */
export type CalibrationStatus = 'no-device' | 'live' | 'invalid' | 'disconnected';

/** The four channels, in the order the panel lists them. */
export const CALIBRATION_CHANNELS: readonly CalibrationChannel[] = [
  'aileron',
  'elevator',
  'rudder',
  'throttle',
];

/** The four steps, in the order the stepper shows them. */
export const CALIBRATION_STEPS: readonly CalibrationStep[] = [
  'device',
  'assign',
  'endpoints',
  'review',
];

/** Each step's name, as the stepper and the step heading show it. */
export const STEP_TITLES: Readonly<Record<CalibrationStep, string>> = {
  device: 'Connect a device',
  assign: 'Find each channel',
  endpoints: 'Invert and set endpoints',
  review: 'Review and use',
};

/** Each channel's name on screen. */
export const CHANNEL_LABELS: Readonly<Record<CalibrationChannel, string>> = {
  aileron: 'Aileron',
  elevator: 'Elevator',
  rudder: 'Rudder',
  throttle: 'Throttle',
};

/** Each endpoint's name on screen. */
export const ENDPOINT_LABELS: Readonly<Record<EndpointName, string>> = {
  low: 'Low',
  center: 'Centre',
  high: 'High',
};

/**
 * The raw indices the panel offers, 0 to this many minus one.
 *
 * These are `<select>` options, not a mapping: a browser reports a pad's axes as an
 * array, the owner assigns the index he moved, and nothing here infers which
 * physical stick an index is. A real radio or pad with more axes than this is a
 * one-line widening of the list.
 */
export const AXIS_INDEX_CHOICES = 8;

/**
 * The endpoints one channel has: every stick has three, and a radio's throttle is a
 * **lever** with two — it has no centre detent, and inventing one would be the
 * phantom midpoint T2 refuses (S6 — "radio directa").
 */
export function endpointsFor(
  kind: DeviceClass,
  channel: CalibrationChannel,
): readonly EndpointName[] {
  return kind === 'radio' && channel === 'throttle'
    ? ['low', 'high']
    : ['low', 'center', 'high'];
}

/** What each class is called on screen. */
export const DEVICE_LABELS: Readonly<Record<DeviceClass, string>> = {
  radio: 'Radio (direct throttle lever)',
  console: 'Console controller (throttle stick and virtual ratchet)',
};

/** The page's own half of the screen: its registration, now and after a change. */
export interface CalibrationHost {
  /** The registration the page flies right now, or nothing for keyboard-only. */
  current(): GamepadRegistration | undefined;
  /** Make a registration — or nothing — the one the page flies from now on. */
  adopt(registration: GamepadRegistration | undefined): void;
}

/** One channel as the panel shows it. */
export interface ChannelView {
  readonly channel: CalibrationChannel;
  readonly label: string;
  /** The key this channel has in a T2 profile (`throttleStick` on a console). */
  readonly profileKey: string;
  readonly index: number | undefined;
  readonly invert: boolean;
  /** The endpoints this class has, in travel order, with the draft's numbers. */
  readonly endpoints: readonly EndpointView[];
  /** True when every endpoint this class needs has been captured or typed. */
  readonly complete: boolean;
  /** The live raw sample, or nothing when the channel is unmapped or unreadable. */
  readonly raw: number | undefined;
  /** The value the pilot's arbitration receives, or nothing while it cannot be computed. */
  readonly applied: number | undefined;
  /** Short readable facts: `unmapped`, `no sample`, `endpoints not set`, `inverted`, `clamped`. */
  readonly notes: readonly string[];
  /** `Axis 3` or `Not assigned`, the chip beside the channel's name. */
  readonly axisText: string;
}

/** One endpoint of one channel as the panel shows it. */
export interface EndpointView {
  readonly name: EndpointName;
  readonly label: string;
  readonly value: number | undefined;
}

/** One step as the stepper shows it. */
export interface StepView {
  readonly step: CalibrationStep;
  readonly number: number;
  readonly title: string;
  readonly state: string;
}

/** Everything the overlay draws, as data. */
export interface CalibrationView {
  readonly open: boolean;
  readonly step: CalibrationStep;
  readonly kind: DeviceClass;
  readonly padId: string;
  readonly deviceLabel: string;
  /** The pad the page flies right now (`keyboard only` when there is none). */
  readonly flying: string;
  readonly status: CalibrationStatus;
  /** One readable sentence for the status; never a colour on its own. */
  readonly statusText: string;
  readonly steps: readonly StepView[];
  readonly channels: readonly ChannelView[];
  /** The validator's own messages, empty when the draft is flyable. */
  readonly problems: readonly string[];
  readonly canApply: boolean;
  /** True once this session has applied a registration to the page. */
  readonly applied: boolean;
}

/** One channel's draft: the owner's own numbers, not yet a registration. */
interface DraftAxis {
  readonly index: number | undefined;
  readonly invert: boolean;
  readonly low: number | undefined;
  readonly center: number | undefined;
  readonly high: number | undefined;
}

type Draft = Record<CalibrationChannel, DraftAxis>;

function emptyAxis(): DraftAxis {
  return { index: undefined, invert: false, low: undefined, center: undefined, high: undefined };
}

function emptyDraft(): Draft {
  return {
    aileron: emptyAxis(),
    elevator: emptyAxis(),
    rudder: emptyAxis(),
    throttle: emptyAxis(),
  };
}

/** The key a channel has in a T2 profile: a console's throttle is `throttleStick`. */
export function profileKeyFor(kind: DeviceClass, channel: CalibrationChannel): string {
  return channel === 'throttle' && kind === 'console' ? 'throttleStick' : channel;
}

function padsFrom(
  pads: readonly (GamepadLike | null)[] | null | undefined,
): readonly (GamepadLike | null)[] {
  return pads ?? [];
}

/** The connected pad with this `id`, or nothing. */
function livePad(
  pads: readonly (GamepadLike | null)[],
  id: string | undefined,
): GamepadLike | undefined {
  if (id === undefined || id === '') {
    return undefined;
  }
  for (const pad of pads) {
    if (pad !== null && pad !== undefined && pad.connected !== false && pad.id === id) {
      return pad;
    }
  }
  return undefined;
}

/**
 * The lowest-index connected pad, the same rule `GamepadAdapter` selects with, so
 * the device the panel calibrates is the device the adapter would read.
 */
function firstLivePad(pads: readonly (GamepadLike | null)[]): GamepadLike | undefined {
  let chosen: GamepadLike | undefined;
  let chosenIndex = Number.POSITIVE_INFINITY;
  for (const pad of pads) {
    if (pad === null || pad === undefined || pad.connected === false) {
      continue;
    }
    if (!Number.isInteger(pad.index) || pad.index < 0 || pad.index >= chosenIndex) {
      continue;
    }
    chosen = pad;
    chosenIndex = pad.index;
  }
  return chosen;
}

/** A live raw sample, or nothing when the pad does not carry a readable one. */
function rawSample(pad: GamepadLike | undefined, index: number | undefined): number | undefined {
  if (pad === undefined || index === undefined) {
    return undefined;
  }
  const value = pad.axes[index];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function asFinite(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function asIndex(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined;
}

/** Seed a draft from the registration the page already flies. */
function seedDraft(registration: GamepadRegistration): Draft {
  const draft = emptyDraft();
  // The registration came from the validator, so its axes are the shape it
  // promises; reading them structurally keeps this side out of the union.
  const axes = registration.profile.axes as unknown as Readonly<
    Record<string, Record<string, unknown> | undefined>
  >;
  for (const channel of CALIBRATION_CHANNELS) {
    const axis = axes[profileKeyFor(registration.kind, channel)];
    if (axis === undefined) {
      continue;
    }
    draft[channel] = {
      index: asIndex(axis.index),
      invert: axis.invert === true,
      low: asFinite(axis.low),
      center: asFinite(axis.center),
      high: asFinite(axis.high),
    };
  }
  return draft;
}

/** The two numbers a channel's endpoint map needs, or nothing while one is missing. */
function endpointsOf(axis: DraftAxis): { low: number; high: number; center: number | undefined } | undefined {
  if (axis.low === undefined || axis.high === undefined) {
    return undefined;
  }
  return { low: axis.low, high: axis.high, center: axis.center };
}

/**
 * The value the pilot's arbitration receives for one live sample: T2's own
 * normalisation, with T1's shaping (expo, dual rate, trim) left to the channel
 * model where it belongs.
 */
function appliedValue(
  kind: DeviceClass,
  channel: CalibrationChannel,
  axis: DraftAxis,
  raw: number,
): number | undefined {
  const points = endpointsOf(axis);
  if (points === undefined || axis.index === undefined) {
    return undefined;
  }
  if (channel === 'throttle' && kind === 'radio') {
    return normaliseLeverAxis(raw, {
      index: axis.index,
      invert: axis.invert,
      low: points.low,
      high: points.high,
    });
  }
  if (points.center === undefined) {
    return undefined;
  }
  return normaliseStickAxis(raw, {
    index: axis.index,
    invert: axis.invert,
    low: points.low,
    center: points.center,
    high: points.high,
  });
}

/**
 * The guide itself: state, transitions and validation, with no DOM and no clock.
 *
 * `main.ts` owns it for the life of the page, hands it the host's gamepads each
 * time the HUD updates, and draws `view()`. The tests drive exactly those calls.
 */
export class CalibrationScreen {
  private readonly host: CalibrationHost;

  private openFlag = false;

  private step: CalibrationStep = 'device';

  private kind: DeviceClass = 'radio';

  private draft: Draft = emptyDraft();

  private padId = '';

  private pads: readonly (GamepadLike | null)[] = [];

  /** The pad has been reported live at least once in this session. */
  private seen = false;

  /** ...and is no longer reported: the panel's `disconnected` state. */
  private lost = false;

  /** The registration the page was flying when this session opened. */
  private prior: GamepadRegistration | undefined;

  /** True once this session has applied a registration to the page. */
  private applied = false;

  /** The page's own validator's messages for the draft, recomputed on every change. */
  private problems: readonly string[] = [];

  constructor(host: CalibrationHost) {
    this.host = host;
  }

  /** True while the panel is on screen. */
  get isOpen(): boolean {
    return this.openFlag;
  }

  /** The step being shown. */
  get currentStep(): CalibrationStep {
    return this.step;
  }

  /** True when the draft validates and there is a device to register it for. */
  get canApply(): boolean {
    return this.openFlag && this.padId !== '' && this.problems.length === 0;
  }

  /**
   * Open the guide on the device in front of the owner, seeded from the
   * registration the page already flies. `pads` is the same snapshot list the
   * flight was polled with, so the panel never asks the browser anything new.
   *
   * `preselected` is the device class the **device choice** (M10, T2) hands in: the
   * owner has just said which of the two he has, so the panel opens with that class
   * already chosen instead of asking again. It changes nothing else — the step is
   * still the first one, the device is still the one that is plugged in, and the
   * draft is still only ever the registration the page already flies. With no
   * argument (the `I` key) this behaves exactly as it always has.
   */
  open(
    pads: readonly (GamepadLike | null)[] | null | undefined,
    preselected?: DeviceClass,
  ): void {
    const current = this.host.current();
    this.prior = current;
    this.applied = false;
    this.openFlag = true;
    this.step = 'device';
    this.pads = padsFrom(pads);

    const registered = current?.padId;
    const registeredLive = livePad(this.pads, registered);
    const live = registeredLive ?? firstLivePad(this.pads);
    // The device the page flies wins when it is plugged in; otherwise the device
    // that is actually there is the one to calibrate. An unregistered pad has no
    // draft to inherit: one device's endpoints are not another's.
    this.padId = registeredLive !== undefined ? (registered as string) : (live?.id ?? registered ?? '');
    if (current !== undefined && this.padId === current.padId) {
      this.kind = current.kind;
      this.draft = seedDraft(current);
    } else {
      // An unregistered device, or a different one: there is nothing to inherit.
      // One device's endpoints and indices are not another's.
      this.kind = 'radio';
      this.draft = emptyDraft();
    }
    if (preselected !== undefined) {
      // The same transition the class buttons make, so a radio's throttle lever can
      // never inherit a console's centre detent.
      this.switchKind(preselected);
    }
    this.seen = livePad(this.pads, this.padId) !== undefined;
    this.lost = false;
    this.refresh();
  }

  /** Leave the panel, keeping whatever this session applied. */
  close(): void {
    this.openFlag = false;
    this.prior = undefined;
    this.pads = [];
    this.seen = false;
    this.lost = false;
    this.applied = false;
    this.problems = [];
  }

  /**
   * Leave the panel and undo the session: a registration this session applied is
   * put back to the one the panel opened with. A session that applied nothing
   * never touches the page, so cancel is inert then.
   */
  cancel(): void {
    const prior = this.prior;
    const restore = this.applied;
    this.close();
    if (restore) {
      this.host.adopt(prior);
    }
  }

  /** Show one step of the guide. */
  go(step: CalibrationStep): void {
    this.step = step;
  }

  /** The next step, if there is one. */
  next(): void {
    const at = CALIBRATION_STEPS.indexOf(this.step);
    const following = CALIBRATION_STEPS[at + 1];
    if (following !== undefined) {
      this.step = following;
    }
  }

  /** The previous step, if there is one. */
  back(): void {
    const at = CALIBRATION_STEPS.indexOf(this.step);
    const previous = CALIBRATION_STEPS[at - 1];
    if (previous !== undefined) {
      this.step = previous;
    }
  }

  /**
   * Choose the class. The three sticks are the same three channels on both, so
   * their assignments survive the switch; a radio's throttle is a **lever** with
   * no centre detent, so a centre captured for a console's throttle stick is
   * dropped rather than carried into a profile the validator would reject.
   */
  setKind(kind: DeviceClass): void {
    if (kind === this.kind) {
      return;
    }
    this.switchKind(kind);
    this.refresh();
  }

  /**
   * The class change itself, without the repaint: the one transition `setKind` and
   * a preselected `open` both make, so a class can never be changed two ways.
   */
  private switchKind(kind: DeviceClass): void {
    if (kind === this.kind) {
      return;
    }
    if (kind === 'radio') {
      this.draft = { ...this.draft, throttle: { ...this.draft.throttle, center: undefined } };
    }
    this.kind = kind;
  }

  /** Assign a channel to a raw axis index, or clear it (`undefined`). */
  assign(channel: CalibrationChannel, index: number | undefined): void {
    if (index !== undefined && (!Number.isInteger(index) || index < 0 || index >= AXIS_INDEX_CHOICES)) {
      // The panel offers a closed set of indices; anything else is not a choice.
      return;
    }
    this.draft = { ...this.draft, [channel]: { ...this.draft[channel], index } };
    this.refresh();
  }

  /** Invert one channel's normalised value. */
  setInvert(channel: CalibrationChannel, invert: boolean): void {
    this.draft = { ...this.draft, [channel]: { ...this.draft[channel], invert } };
    this.refresh();
  }

  /** Type an endpoint by hand, or clear it (`undefined`). */
  setEndpoint(channel: CalibrationChannel, endpoint: EndpointName, value: number | undefined): void {
    if (value !== undefined && !Number.isFinite(value)) {
      return;
    }
    if (!endpointsFor(this.kind, channel).includes(endpoint)) {
      // A radio's throttle is a lever: it has no centre to set.
      return;
    }
    this.draft = { ...this.draft, [channel]: { ...this.draft[channel], [endpoint]: value } };
    this.refresh();
  }

  /**
   * Record the live raw reading as one endpoint — the guided gesture: move the
   * stick to an end (or to centre) and press Set. Returns whether there was a
   * readable sample to capture, so the panel can say so rather than pretend.
   */
  capture(channel: CalibrationChannel, endpoint: EndpointName): boolean {
    const raw = rawSample(this.pad(), this.draft[channel].index);
    if (raw === undefined) {
      return false;
    }
    this.setEndpoint(channel, endpoint, raw);
    return true;
  }

  /**
   * Take one snapshot of the host's pads. Called at the HUD's cadence while the
   * panel is open — never per animation frame of its own.
   *
   * A pad that was reported and is no longer reported is this panel's
   * `disconnected` state: the raw numbers stop, the text says which device went,
   * and the page's own registration is left exactly as it is (the flight's own
   * failsafe is the pilot's, not the panel's).
   */
  observe(pads: readonly (GamepadLike | null)[] | null | undefined): void {
    this.pads = padsFrom(pads);
    if (livePad(this.pads, this.padId) !== undefined) {
      this.seen = true;
      this.lost = false;
    } else if (this.seen) {
      this.lost = true;
    }
    if (this.padId === '') {
      // A device plugged in while the panel is open is the one to calibrate.
      const live = firstLivePad(this.pads);
      if (live !== undefined) {
        this.padId = live.id;
        this.seen = true;
        this.lost = false;
      }
    }
  }

  /**
   * Validate the draft with the page's own validator and, if it passes, make it
   * the registration the page flies. An invalid draft never replaces a working
   * registration: nothing reaches the pilot, and the messages are exactly the ones
   * the validator would have thrown.
   */
  apply(): boolean {
    this.refresh();
    if (!this.canApply) {
      return false;
    }
    this.host.adopt(this.candidate());
    this.applied = true;
    return true;
  }

  /** Everything the overlay draws. Reads the draft, the snapshot and the host's registration; writes nothing. */
  view(): CalibrationView {
    const pad = this.pad();
    const status = this.statusOf(pad);
    const channels = CALIBRATION_CHANNELS.map((channel) => this.channelView(channel, pad));
    return {
      open: this.openFlag,
      step: this.step,
      kind: this.kind,
      padId: this.padId,
      deviceLabel: DEVICE_LABELS[this.kind],
      flying: this.host.current()?.padId ?? 'keyboard only',
      status,
      statusText: statusText(status, this.padId, this.problems),
      steps: this.stepViews(status, channels),
      channels,
      problems: this.problems,
      canApply: this.canApply,
      applied: this.applied,
    };
  }

  /** The live pad this session is calibrating, if it is being reported. */
  private pad(): GamepadLike | undefined {
    return livePad(this.pads, this.padId);
  }

  private statusOf(pad: GamepadLike | undefined): CalibrationStatus {
    if (pad !== undefined) {
      return this.problems.length > 0 ? 'invalid' : 'live';
    }
    return this.lost ? 'disconnected' : 'no-device';
  }

  private stepViews(
    status: CalibrationStatus,
    channels: readonly ChannelView[],
  ): readonly StepView[] {
    const mapped = channels.every((channel) => channel.index !== undefined);
    const complete = channels.every((channel) => channel.complete);
    const waiting = status === 'no-device' || status === 'disconnected';
    return CALIBRATION_STEPS.map((step, at) => ({
      step,
      number: at + 1,
      title: STEP_TITLES[step],
      state:
        step === this.step
          ? 'current step'
          : step === 'device'
            ? status === 'no-device'
              ? 'no device'
              : status === 'disconnected'
                ? 'device lost'
                : 'done'
            : waiting
              ? 'waiting for a device'
              : step === 'assign'
                ? mapped
                  ? 'done'
                  : 'to do'
                : step === 'endpoints'
                  ? complete
                    ? 'done'
                    : 'to do'
                  : this.problems.length > 0
                    ? 'needs a fix'
                    : 'ready',
    }));
  }

  private channelView(channel: CalibrationChannel, pad: GamepadLike | undefined): ChannelView {
    const axis = this.draft[channel];
    const endpoints = endpointsFor(this.kind, channel).map((name) => ({
      name,
      label: ENDPOINT_LABELS[name],
      value: axis[name],
    }));
    const complete = endpoints.every((endpoint) => endpoint.value !== undefined);
    const raw = rawSample(pad, axis.index);
    const applied = raw === undefined ? undefined : appliedValue(this.kind, channel, axis, raw);
    const notes: string[] = [];
    if (axis.index === undefined) {
      notes.push('unmapped');
    } else if (raw === undefined) {
      notes.push('no sample');
    }
    if (!complete) {
      notes.push('endpoints not set');
    }
    if (axis.invert) {
      notes.push('inverted');
    }
    const points = endpointsOf(axis);
    if (
      raw !== undefined &&
      points !== undefined &&
      (raw <= points.low || raw >= points.high)
    ) {
      notes.push('clamped');
    }
    return {
      channel,
      label: CHANNEL_LABELS[channel],
      profileKey: profileKeyFor(this.kind, channel),
      index: axis.index,
      invert: axis.invert,
      endpoints,
      complete,
      raw,
      applied,
      notes,
      axisText: axis.index === undefined ? 'Not assigned' : `Axis ${axis.index}`,
    };
  }

  /**
   * The draft as a T2/T3 registration.
   *
   * An unassigned channel is **left out** rather than given a made-up index, so
   * the validator names it (`missing axis assignment "…"`) instead of this file
   * inventing a number that would then have to be explained.
   */
  private candidate(): GamepadRegistration {
    const axes: Record<string, unknown> = {};
    for (const channel of CALIBRATION_CHANNELS) {
      const axis = this.draft[channel];
      if (axis.index === undefined) {
        continue;
      }
      const entry: Record<string, unknown> = { index: axis.index, invert: axis.invert };
      for (const endpoint of endpointsFor(this.kind, channel)) {
        entry[endpoint] = axis[endpoint];
      }
      axes[profileKeyFor(this.kind, channel)] = entry;
    }
    // The validator below is the type gate: it accepts exactly the shape this
    // branch of the union declares, and rejects everything else, so the cast only
    // states what that check has just proved.
    return {
      kind: this.kind,
      padId: this.padId,
      profile: { name: `${this.padId} calibrated in the browser`, axes },
    } as unknown as GamepadRegistration;
  }

  /**
   * Re-run the page's own registration validator over the draft.
   *
   * `GamepadAdapter`'s constructor validates a registration by handing it to T2's
   * recorded-report validator, so the rules and the wording are the flight's, not
   * a second copy kept in step by hand. With no device there is nothing to
   * validate and no message worth showing: the status says the device is missing.
   */
  private refresh(): void {
    this.problems = this.padId === '' ? [] : this.validateProblems();
  }

  private validateProblems(): readonly string[] {
    try {
      new GamepadAdapter([this.candidate()]);
      return [];
    } catch (error) {
      return [error instanceof Error ? error.message : String(error)];
    }
  }
}

/** One readable sentence per status. No status is ever a colour on its own. */
function statusText(
  status: CalibrationStatus,
  padId: string,
  problems: readonly string[],
): string {
  switch (status) {
    case 'live':
      return `Live \u00b7 ${padId}`;
    case 'invalid':
      return `Needs a fix \u00b7 ${padId} \u00b7 ${problems[0] ?? 'the mapping is incomplete'}`;
    case 'disconnected':
      return `Disconnected \u00b7 ${padId} is no longer reported. Reconnect it and move a stick; the keyboard still flies.`;
    case 'no-device':
      return 'No device reported yet \u00b7 connect a radio or controller and move a stick. The keyboard still flies.';
  }
}

/**
 * The pilot that flies a registration, carrying the state the previous one had.
 *
 * `Pilot` is built with the devices it may read, so a new registration means a new
 * pilot. This is that swap, and it is deliberately **not** a reset: the flap
 * setting, the brake pedal, the wind switch and the positions the controls are in
 * belong to the flight, and a calibration must not put the flaps up or stop the
 * engine. The seams that exist for it are the pilot's own public ones — `setStick`
 * for an absolute position, the brake toggle for the pedal's target, and the
 * throttle action for the keyboard's lever latch — so no private field is reached
 * into.
 *
 * A key held across the swap belongs to the previous pilot and must be pressed
 * again: the panel is operated by a click or by a key that is not a flight key
 * (`I`, `Escape`, `Enter`, `Tab`), and a flight key held through an apply is the
 * one case this seam cannot carry.
 *
 * What is **not** reset either is the disconnect announcement: the failsafe (S7)
 * belongs to the flight that lost the device, so a pilot rebuilt by a calibration
 * takes the previous pilot's own notice through the pilot's narrow hand-off seam
 * (`carryNoticeFrom`) rather than losing it. The text is never passed in from here,
 * so calibrating can neither forge nor duplicate an announcement, and `R`/`M` are
 * still the only things that clear it.
 */
export function adoptedPilot(
  previous: Pilot,
  aircraft: Aircraft,
  registration: GamepadRegistration | undefined,
): Pilot {
  const next = new Pilot(aircraft, registration === undefined ? [] : [registration]);
  // The announcement goes with the flight, not with the object that was flying it:
  // a device lost before the panel opened is still lost until `R` or `M` says
  // otherwise. Only a pilot can be handed over here, never a notice's text.
  next.carryNoticeFrom(previous);
  next.flap = previous.flap;
  next.windOn = previous.windOn;
  if (previous.brakesOn) {
    // The toggle is the only public way to set the pedal's target; the travel it
    // has already made is then carried across, so the pedal does not release.
    next.apply({ kind: 'brakes' });
    next.brakes = previous.brakes;
  }
  next.setStick('elevator', previous.elevator);
  next.setStick('aileron', previous.aileron);
  next.setStick('rudder', previous.rudder);
  // The keyboard's lever latch starts where the lever already is. The throttle
  // action is the one public way to move that latch, so a delta of the position the
  // flight is already holding leaves the lever exactly where it was — no notch is
  // added and nothing snaps to closed when a device is adopted or dropped.
  next.apply({ kind: 'throttle', delta: previous.throttle });
  return next;
}

/** One channel's controls, as the overlay keeps them between paints. */
interface ChannelRow {
  readonly row: HTMLElement;
  readonly chip: HTMLElement;
  readonly raw: HTMLElement;
  readonly applied: HTMLElement;
  readonly notes: HTMLElement;
  readonly axis: HTMLSelectElement;
  readonly invert: HTMLInputElement;
  readonly endpoints: Readonly<Record<EndpointName, { readonly input: HTMLInputElement; readonly capture: HTMLButtonElement }>>;
}

/** One channel's line in the review table. */
interface ReviewRow {
  readonly channel: HTMLElement;
  readonly axis: HTMLElement;
  readonly invert: HTMLElement;
  readonly endpoints: HTMLElement;
  readonly raw: HTMLElement;
  readonly applied: HTMLElement;
  readonly notes: HTMLElement;
}

function signed(value: number, digits: number): string {
  const rounded = Number(value.toFixed(digits));
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(digits)}`;
}

function rawText(value: number | undefined): string {
  return value === undefined ? '--' : value.toFixed(3);
}

function appliedText(channel: CalibrationChannel, value: number | undefined): string {
  if (value === undefined) {
    return '--';
  }
  return channel === 'throttle' ? value.toFixed(2) : signed(value, 2);
}

function endpointText(endpoints: readonly EndpointView[]): string {
  return endpoints
    .map((endpoint) => (endpoint.value === undefined ? '--' : endpoint.value.toFixed(2)))
    .join(' / ');
}

/** Set text only when it changed, so a repaint never fights a selection or a caret. */
function setText(element: HTMLElement, text: string): void {
  if (element.textContent !== text) {
    element.textContent = text;
  }
}

/** Set an attribute only when it changed. */
function setAttribute(element: Element, name: string, value: string | null): void {
  if (element.getAttribute(name) !== value) {
    if (value === null) {
      element.removeAttribute(name);
    } else {
      element.setAttribute(name, value);
    }
  }
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const created = document.createElement(tag);
  created.className = className;
  if (text !== undefined) {
    created.textContent = text;
  }
  return created;
}

function required<T extends HTMLElement = HTMLElement>(root: ParentNode, selector: string): T {
  const found = root.querySelector<T>(selector);
  if (found === null) {
    throw new Error(`index.html is missing ${selector} inside #calibration`);
  }
  return found;
}

/** The keys a form field owns once it has focus: typing must not fly the plane. */
function isEditingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'SELECT' ||
    target.tagName === 'TEXTAREA' ||
    target.isContentEditable
  );
}

/**
 * The DOM half: builds the panel's rows once, then writes changed text into them.
 *
 * Everything interactive is a real `<button>`, `<select>` or labelled `<input>`, so
 * the panel is operable from the keyboard; `Escape` leaves it from anywhere inside,
 * and while a field has focus its own keys stay in the field instead of flying the
 * aeroplane.
 */
export class CalibrationOverlay {
  private readonly root: HTMLElement;

  private readonly screen: CalibrationScreen;

  private readonly status: HTMLElement;

  private readonly banner: HTMLElement;

  private readonly deviceLine: HTMLElement;

  private readonly kindButtons: readonly HTMLButtonElement[];

  private readonly stepButtons: readonly { button: HTMLButtonElement; state: HTMLElement }[];

  private readonly panels: Readonly<Record<CalibrationStep, HTMLElement>>;

  private readonly listBody: HTMLElement;

  private readonly tableBody: HTMLElement;

  private readonly actions: Readonly<
    Record<'back' | 'next' | 'apply' | 'cancel' | 'close', HTMLButtonElement>
  >;

  private readonly rows: Readonly<Record<CalibrationChannel, ChannelRow>>;

  private readonly review: Readonly<Record<CalibrationChannel, ReviewRow>>;

  constructor(root: HTMLElement, screen: CalibrationScreen) {
    this.root = root;
    this.screen = screen;

    this.status = required(root, '[data-cal-status]');
    this.banner = required(root, '[data-cal-banner]');
    this.deviceLine = required(root, '[data-cal-device]');

    this.kindButtons = (['radio', 'console'] as const).map((kind) => {
      const button = required<HTMLButtonElement>(root, `[data-cal-kind="${kind}"]`);
      button.addEventListener('click', () => {
        this.screen.setKind(kind);
        this.render();
      });
      return button;
    });

    const stepper = required(root, '[data-cal-steps]');
    this.stepButtons = CALIBRATION_STEPS.map((step, at) => {
      const item = element('li', 'calibration__step');
      const button = element('button', 'calibration__step-button');
      button.type = 'button';
      setAttribute(button, 'data-cal-step', step);
      const index = element('span', 'calibration__step-index', `Step ${at + 1}`);
      const name = element('span', 'calibration__step-name', STEP_TITLES[step]);
      const state = element('span', 'calibration__step-state');
      setAttribute(state, 'data-cal-step-state', step);
      button.append(index, name, state);
      item.append(button);
      stepper.append(item);
      button.addEventListener('click', () => {
        this.screen.go(step);
        this.render();
      });
      return { button, state };
    });

    this.panels = {
      device: required(root, '[data-cal-panel="device"]'),
      assign: required(root, '[data-cal-panel="assign"]'),
      endpoints: required(root, '[data-cal-panel="endpoints"]'),
      review: required(root, '[data-cal-panel="review"]'),
    };

    this.listBody = required(root, '[data-cal-list]');
    this.tableBody = required(root, '[data-cal-table]');

    this.actions = {
      back: required(root, '[data-cal-action="back"]'),
      next: required(root, '[data-cal-action="next"]'),
      apply: required(root, '[data-cal-action="apply"]'),
      cancel: required(root, '[data-cal-action="cancel"]'),
      close: required(root, '[data-cal-action="close"]'),
    };

    this.actions.back.addEventListener('click', () => {
      this.screen.back();
      this.render();
    });
    this.actions.next.addEventListener('click', () => {
      this.screen.next();
      this.render();
    });
    this.actions.apply.addEventListener('click', () => {
      this.screen.apply();
      this.render();
    });
    this.actions.close.addEventListener('click', () => {
      this.screen.close();
      this.render();
    });
    this.actions.cancel.addEventListener('click', () => {
      this.screen.cancel();
      this.render();
    });

    this.rows = this.buildRows();
    this.review = this.buildReview();

    root.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        // The one key the panel always owns: leave, and put the previous
        // registration back, from anywhere inside it.
        event.preventDefault();
        event.stopPropagation();
        this.screen.cancel();
        this.render();
        return;
      }
      if (isEditingTarget(event.target)) {
        // A field has focus: its keys are data entry, not a flight control.
        event.stopPropagation();
      }
    });
  }

  /** Open or close the panel: `I`, from anywhere on the page. */
  toggle(pads: readonly (GamepadLike | null)[] | null | undefined): void {
    if (this.screen.isOpen) {
      this.screen.close();
      this.render();
      return;
    }
    this.screen.open(pads);
    this.render();
    // Focus moves into the panel, so the keyboard walks the guide instead of the
    // page; the window's own handler still flies whatever the owner presses next.
    this.root.focus();
  }

  /**
   * Open the panel on one device class (M10, T2): the same panel, from the device
   * choice the page opens on, with the class the owner just picked already chosen.
   * `Escape`, `Cancel`, the steps and the registration path are `toggle`'s own — the
   * only difference between the two ways in is the argument.
   */
  openWith(kind: DeviceClass, pads: readonly (GamepadLike | null)[] | null | undefined): void {
    this.screen.open(pads, kind);
    this.render();
    this.root.focus();
  }

  /**
   * Paint the panel from the live state. Called when something changed and at the
   * HUD's own 25 Hz while the panel is open — never from an animation frame of
   * its own, and never while the panel is closed.
   */
  render(): void {
    if (!this.screen.isOpen) {
      if (!this.root.hidden) {
        this.root.hidden = true;
        if (this.root.contains(document.activeElement)) {
          (document.activeElement as HTMLElement).blur();
        }
      }
      return;
    }

    this.root.hidden = false;
    const view = this.screen.view();

    setText(this.status, view.statusText);
    setAttribute(this.status, 'data-cal-state', view.status);

    const problems = view.problems.join(' \u00b7 ');
    setText(this.banner, problems);
    this.banner.hidden = view.problems.length === 0;

    setText(
      this.deviceLine,
      view.padId === ''
        ? 'No pad reported. The keyboard flies the trainer at any time.'
        : `${view.deviceLabel} \u00b7 ${view.padId} \u00b7 the page flies: ${view.flying}`,
    );

    for (const button of this.kindButtons) {
      const kind = button.getAttribute('data-cal-kind');
      setAttribute(button, 'aria-pressed', kind === view.kind ? 'true' : 'false');
    }

    for (const { button, state } of this.stepButtons) {
      const step = button.getAttribute('data-cal-step');
      const stepView = view.steps.find((candidate) => candidate.step === step);
      setAttribute(button, 'aria-current', view.step === step ? 'step' : null);
      setText(state, stepView?.state ?? '');
    }

    for (const step of CALIBRATION_STEPS) {
      this.panels[step].hidden = step !== view.step;
    }
    this.listBody.hidden = view.step === 'device' || view.step === 'review';

    for (const channel of CALIBRATION_CHANNELS) {
      this.paintRow(channel, view);
      this.paintReview(channel, view);
    }

    this.actions.back.hidden = view.step === 'device';
    this.actions.next.hidden = view.step === 'review';
    this.actions.apply.hidden = view.step !== 'review';
    this.actions.apply.disabled = !view.canApply;
    setAttribute(
      this.actions.apply,
      'aria-describedby',
      view.problems.length > 0 ? this.banner.id : null,
    );
    setText(
      this.actions.apply,
      view.applied ? 'Applied \u00b7 use this device again' : 'Use this device',
    );
    this.actions.close.textContent = view.applied ? 'Done' : 'Close';
  }

  /** One channel's controls: chip, live numbers, axis assignment, inversion, endpoints. */
  private paintRow(channel: CalibrationChannel, view: CalibrationView): void {
    const row = this.rows[channel];
    const channelView = view.channels.find((candidate) => candidate.channel === channel);
    if (channelView === undefined) {
      return;
    }

    setText(row.chip, channelView.axisText);
    setAttribute(row.chip, 'data-cal-chip', channelView.index === undefined ? 'unmapped' : 'assigned');
    setText(row.raw, rawText(channelView.raw));
    setText(row.applied, appliedText(channel, channelView.applied));
    setText(row.notes, channelView.notes.join(' \u00b7 '));

    // A value the owner is typing is not overwritten by a repaint.
    if (document.activeElement !== row.axis) {
      const value = channelView.index === undefined ? '' : String(channelView.index);
      if (row.axis.value !== value) {
        row.axis.value = value;
      }
    }
    if (row.invert.checked !== channelView.invert) {
      row.invert.checked = channelView.invert;
    }

    for (const endpoint of channelView.endpoints) {
      const controls = row.endpoints[endpoint.name];
      const shown = endpoint.value === undefined ? '' : String(endpoint.value);
      if (document.activeElement !== controls.input && controls.input.value !== shown) {
        controls.input.value = shown;
      }
      controls.capture.disabled = channelView.raw === undefined;
    }
    for (const name of ['low', 'center', 'high'] as const) {
      const supported = channelView.endpoints.some((endpoint) => endpoint.name === name);
      this.setEndpointHidden(row, name, !supported);
    }
  }

  private setEndpointHidden(row: ChannelRow, name: EndpointName, hidden: boolean): void {
    const controls = row.endpoints[name];
    controls.input.closest('.calibration__endpoint')?.classList.toggle('calibration--hidden', hidden);
  }

  private paintReview(channel: CalibrationChannel, view: CalibrationView): void {
    const row = this.review[channel];
    const channelView = view.channels.find((candidate) => candidate.channel === channel);
    if (channelView === undefined) {
      return;
    }
    setText(row.channel, channelView.label);
    setText(row.axis, channelView.axisText);
    setText(row.invert, channelView.invert ? 'inverted' : 'direct');
    setText(row.endpoints, endpointText(channelView.endpoints));
    setText(row.raw, rawText(channelView.raw));
    setText(row.applied, appliedText(channel, channelView.applied));
    setText(row.notes, channelView.notes.join(' \u00b7 '));
  }

  private buildRows(): Readonly<Record<CalibrationChannel, ChannelRow>> {
    const rows = {} as Record<CalibrationChannel, ChannelRow>;
    for (const channel of CALIBRATION_CHANNELS) {
      const label = CHANNEL_LABELS[channel];
      const row = element('article', 'calibration__row');
      setAttribute(row, 'data-cal-row', channel);

      const head = element('div', 'calibration__row-head');
      const heading = element('h3', 'calibration__row-title', label);
      const chip = element('span', 'calibration__chip', 'Not assigned');
      head.append(heading, chip);

      const live = element('div', 'calibration__live');
      const rawLabel = element('span', 'calibration__label', 'Raw');
      const raw = element('span', 'calibration__num', '--');
      const appliedLabel = element('span', 'calibration__label', 'Applied');
      const applied = element('span', 'calibration__num', '--');
      live.append(rawLabel, raw, appliedLabel, applied);
      const notes = element('span', 'calibration__notes');
      live.append(notes);

      const assign = element('div', 'calibration__field');
      setAttribute(assign, 'data-cal-part', 'assign');
      const selectId = `cal-${channel}-axis`;
      const axisLabel = element('label', 'calibration__label', `${label} axis`);
      axisLabel.setAttribute('for', selectId);
      const axis = element('select', 'calibration__select');
      axis.id = selectId;
      setAttribute(axis, 'data-cal-axis', channel);
      const unassigned = element('option', '', 'Unassigned');
      unassigned.value = '';
      axis.append(unassigned);
      for (let index = 0; index < AXIS_INDEX_CHOICES; index += 1) {
        const option = element('option', '', `Axis ${index}`);
        option.value = String(index);
        axis.append(option);
      }
      axis.addEventListener('change', () => {
        this.screen.assign(channel, axis.value === '' ? undefined : Number(axis.value));
        this.render();
      });
      assign.append(axisLabel, axis);

      const endpoints = element('div', 'calibration__endpoints');
      setAttribute(endpoints, 'data-cal-part', 'endpoints');
      const check = element('label', 'calibration__check');
      const invert = element('input', '');
      invert.type = 'checkbox';
      invert.id = `cal-${channel}-invert`;
      setAttribute(invert, 'data-cal-invert', channel);
      const checkText = element('span', '', `Invert ${label.toLowerCase()}`);
      check.append(invert, checkText);
      invert.addEventListener('change', () => {
        this.screen.setInvert(channel, invert.checked);
        this.render();
      });
      endpoints.append(check);

      const controls = {} as Record<
        EndpointName,
        { input: HTMLInputElement; capture: HTMLButtonElement }
      >;
      for (const name of ['low', 'center', 'high'] as const) {
        const field = element('div', 'calibration__endpoint');
        const endpointLabel = element('label', 'calibration__label', ENDPOINT_LABELS[name]);
        const id = `cal-${channel}-${name}`;
        endpointLabel.setAttribute('for', id);
        const input = element('input', 'calibration__input');
        input.type = 'number';
        input.step = '0.001';
        input.id = id;
        setAttribute(input, 'data-cal-endpoint', `${channel}-${name}`);
        input.addEventListener('change', () => {
          this.screen.setEndpoint(
            channel,
            name,
            input.value === '' ? undefined : Number(input.value),
          );
          this.render();
        });
        const capture = element('button', 'calibration__capture', 'Set');
        capture.type = 'button';
        setAttribute(capture, 'data-cal-capture', `${channel}-${name}`);
        capture.setAttribute(
          'aria-label',
          `Capture ${label.toLowerCase()} ${ENDPOINT_LABELS[name].toLowerCase()} from the live raw value`,
        );
        capture.addEventListener('click', () => {
          this.screen.capture(channel, name);
          this.render();
        });
        field.append(endpointLabel, input, capture);
        endpoints.append(field);
        controls[name] = { input, capture };
      }

      row.append(head, live, assign, endpoints);
      this.listBody.append(row);
      rows[channel] = { row, chip, raw, applied, notes, axis, invert, endpoints: controls };
    }
    return rows;
  }

  private buildReview(): Readonly<Record<CalibrationChannel, ReviewRow>> {
    const rows = {} as Record<CalibrationChannel, ReviewRow>;
    for (const channel of CALIBRATION_CHANNELS) {
      const line = element('tr', '');
      setAttribute(line, 'data-cal-review', channel);
      const cell = (className: string): HTMLElement => {
        const created = element('td', className);
        line.append(created);
        return created;
      };
      const name = cell('calibration__review-channel');
      const axis = cell('');
      const invert = cell('');
      const endpoints = cell('');
      const raw = cell('calibration__num');
      const applied = cell('calibration__num');
      const notes = cell('calibration__notes');
      this.tableBody.append(line);
      rows[channel] = {
        channel: name,
        axis,
        invert,
        endpoints,
        raw,
        applied,
        notes,
      };
    }
    return rows;
  }
}
