/**
 * The browser gamepad adapters: a radio's sticks and its physical throttle, and a
 * console controller whose throttle is a **virtual ratchet** (S6).
 *
 * The module is pure. It is handed *snapshots* — the four fields of a browser
 * `Gamepad` it actually reads (`index`, `id`, `connected`, `axes`) — and never
 * reaches for `navigator`, the DOM or a clock. The browser's own list is obtained
 * by the host page and handed in through `readGamepads`; a page that denies the
 * API, or has none, is a page with no device and the keyboard keeps flying.
 * `Gamepad.timestamp` is deliberately not part of the snapshot and never read: the
 * only time a pad is given is the fixed step its caller injects, so a live pad and
 * a recorded stream produce the same output for the same inputs (S8).
 *
 * ## Where a device's numbers come from
 *
 * Nowhere in here. A pad is only ever read through a **registered profile**: the
 * device class (`radio` or `console`) and the recorded-report profile
 * (`src/io/reports.ts`) that says which raw index means which channel, whether it
 * is inverted and where its endpoints are. Those numbers are calibration data —
 * pinned from a recording or from the owner's own hardware at T5/T7 — never a
 * universal mapping guessed from `Gamepad.mapping`, from an array position or from
 * a controller model's reputation. A pad whose `id` has no registered profile is
 * not read at all.
 *
 * The profile is **validated once, up front**, by the recorded-report layer's own
 * validator (`validateRadioReport` / `validateConsoleReport`), so the rules about
 * ordering, inversion, unknown keys and duplicate indices are not implemented a
 * second time and cannot drift. A malformed profile is a broken registration and
 * throws at construction, naming the offending field; a malformed *sample* never
 * throws — it degrades exactly as a recorded frame does (a stick centres, a lever
 * closes, a console throttle stick holds the lever).
 *
 * ## Which pad is read
 *
 * Deterministically: the **lowest-index** pad that is non-null, not
 * `connected: false`, and whose `id` has a registered profile. `getGamepads()`
 * leaves a disconnecting pad's hole in place and may hand back a stale snapshot
 * marked disconnected, so holes and those snapshots are skipped rather than
 * trusted. Ties — two snapshots claiming the same index — keep the earlier slot in
 * the list, so a list read twice is read the same way. Selection is by **id**, not
 * by index: a device that unplugs and a different one that arrives at the same
 * index can never inherit the first one's profile.
 *
 * ## Time, and the console ratchet
 *
 * A radio's throttle is its physical lever and is passed straight through the
 * channel model (S6 — "radio directa"). A console's throttle is the channel
 * model's `ThrottleRatchet`: this class owns the held value, and every step
 * advances it by exactly the delta the caller injects. The caller is the fixed-step
 * loop, so a live pad's delta is `FIXED_STEP_SECONDS` per physics step and **not**
 * the animation frame's duration: a frame that ran four steps or one advances the
 * lever by four steps or one, and the pad's own timestamp is never consulted.
 * `controls()` reads the current state without advancing anything, which is what a
 * frame needs before its first step.
 *
 * ## What is not here
 *
 * The keyboard/device arbitration and the disconnect failsafe (centring, closing,
 * announcing) are `Pilot`'s (`src/app/input.ts`), because only the pilot knows which
 * key is held and which pad it adopted. The calibration screen, buttons and profile
 * persistence are T5/T6. This file exposes the seam those policies use — `reset()`,
 * which drops the active pad and closes the ratchet. A disappearing pad stops being
 * selected here; `Pilot` clears its applied values through that seam in the same poll.
 */

import type { Aircraft } from '../core/aircraft';
import type { ControlInputs } from '../core/forces';
import {
  ThrottleRatchet,
  consoleControlInputs,
  radioControlInputs,
  type ConsoleChannels,
  type RadioChannels,
} from './channels';
import {
  normaliseLeverAxis,
  normaliseStickAxis,
  validateConsoleReport,
  validateRadioReport,
  type ConsoleAxes,
  type RadioAxes,
  type ReportProfile,
} from './reports';

/**
 * The part of a browser `Gamepad` this module reads, stated structurally so a
 * snapshot can be a plain object in a test and a real `Gamepad` in the page.
 *
 * There is no `timestamp` and no `mapping`: neither is used, so neither is
 * accepted. `buttons` is not read either — no requirement in M3 names one yet.
 */
export interface GamepadLike {
  readonly index: number;
  readonly id: string;
  readonly connected: boolean;
  readonly axes: readonly number[];
}

/**
 * A host's answer to "what is plugged in right now": `index.html` hands in
 * `navigator.getGamepads`.
 */
export type GamepadSource = () => readonly (GamepadLike | null)[] | null | undefined;

/** A radio: three stick axes and a **physical** throttle lever. */
export interface RadioGamepadRegistration {
  readonly kind: 'radio';
  /** The browser's `Gamepad.id` this profile was calibrated for. */
  readonly padId: string;
  readonly profile: ReportProfile<RadioAxes>;
}

/** A console: three stick axes and a spring-loaded throttle stick. */
export interface ConsoleGamepadRegistration {
  readonly kind: 'console';
  readonly padId: string;
  readonly profile: ReportProfile<ConsoleAxes>;
}

/** One device this program knows how to read. */
export type GamepadRegistration = RadioGamepadRegistration | ConsoleGamepadRegistration;

/** A validated registration: the profile's axes, frozen by the report validator. */
type ValidatedRegistration =
  | { readonly kind: 'radio'; readonly padId: string; readonly axes: RadioAxes }
  | { readonly kind: 'console'; readonly padId: string; readonly axes: ConsoleAxes };

/** The pad being read and the profile that says how. */
interface Reading {
  readonly pad: GamepadLike;
  readonly registration: ValidatedRegistration;
}

function invalid(message: string): never {
  throw new Error(`invalid gamepad profile: ${message}`);
}

/** Render a value for an error message: strings quoted, everything else literal. */
function describe(value: unknown): string {
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The widest frame the validation shim will build. A browser pad carries a handful
 * of axes; a registered profile claiming thousands is a typo, and the validator's
 * own bounds check says so without this file allocating an array to match.
 */
const SHIM_MAX_AXES = 64;

/**
 * The frame width the validation shim declares: the highest usable assigned raw
 * index plus one, capped.
 *
 * A profile is only ever validated as part of a complete recorded stream, and that
 * validator bounds every index by the width of the frames that stream carries. The
 * adapter has no frames — its frames are live snapshots — so it hands the
 * validator a **throwaway one-frame scaffold** just wide enough to hold the
 * profile's own indices, and takes the validated, frozen axes back out. Nothing
 * from the scaffold is kept or replayed; it exists so the profile rules live in one
 * place. A malformed index contributes no width, so the validator names that index
 * instead of this file guessing what it meant.
 */
function shimWidth(axes: unknown): number {
  if (!isRecord(axes)) {
    return 1;
  }
  let width = 1;
  for (const axis of Object.values(axes)) {
    const index = isRecord(axis) ? axis.index : undefined;
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0) {
      continue;
    }
    width = Math.min(SHIM_MAX_AXES, Math.max(width, index + 1));
  }
  return width;
}

/** Validate one registration and return the profile's axes, as the validator froze them. */
function validateRegistration(registration: unknown): ValidatedRegistration {
  if (!isRecord(registration)) {
    invalid('registration is not an object');
  }
  const kind = registration.kind;
  if (kind !== 'radio' && kind !== 'console') {
    invalid(`unsupported kind ${describe(kind)}, expected "radio" or "console"`);
  }
  const padId = registration.padId;
  if (typeof padId !== 'string' || padId === '') {
    invalid(`padId must be a non-empty string, got ${describe(padId)}`);
  }
  const profile = registration.profile;
  if (!isRecord(profile)) {
    invalid(`pad ${describe(padId)} has no profile object`);
  }

  const axes = profile.axes;
  const scaffold = {
    kind,
    // The scaffold is not a recording: it is authored here, at registration time,
    // to satisfy the recorded-report validator's provenance requirement. A real
    // recording's profile is validated by the same code when it is loaded.
    recording: 'synthetic-authored',
    profile: {
      name: typeof profile.name === 'string' ? profile.name : `${padId} profile`,
      axes,
    },
    frames: [{ atSeconds: 0, axes: new Array<number>(shimWidth(axes)).fill(0) }],
  };

  if (kind === 'radio') {
    return { kind, padId, axes: validateRadioReport(scaffold).profile.axes };
  }
  return { kind, padId, axes: validateConsoleReport(scaffold).profile.axes };
}

/**
 * Ask the host for the current gamepads, once per frame.
 *
 * A page with no callback, a browser with no Gamepad API and a browser that
 * **refuses** the request (`SecurityError` from a cross-origin frame or a
 * permissions policy, or anything else the host throws) are all the same thing
 * here: no device. The flight is never handed an exception from reading a pad, and
 * the keyboard is always still there.
 */
export function readGamepads(source: GamepadSource | undefined): readonly (GamepadLike | null)[] {
  if (source === undefined) {
    return [];
  }
  try {
    const pads = source();
    return pads === null || pads === undefined ? [] : pads;
  } catch {
    return [];
  }
}

/** One raw axis sample; an index the snapshot does not carry is an unreadable one. */
function sample(pad: GamepadLike, axis: { readonly index: number }): number {
  const value = pad.axes[axis.index];
  return typeof value === 'number' ? value : Number.NaN;
}

/** A pad's raw numbers as the radio's semantic channels, normalised by T2. */
function radioChannels(pad: GamepadLike, axes: RadioAxes): RadioChannels {
  return {
    aileron: normaliseStickAxis(sample(pad, axes.aileron), axes.aileron),
    elevator: normaliseStickAxis(sample(pad, axes.elevator), axes.elevator),
    rudder: normaliseStickAxis(sample(pad, axes.rudder), axes.rudder),
    throttle: normaliseLeverAxis(sample(pad, axes.throttle), axes.throttle),
  };
}

/** A pad's raw numbers as the console's semantic channels, normalised by T2. */
function consoleChannels(pad: GamepadLike, axes: ConsoleAxes): ConsoleChannels {
  return {
    aileron: normaliseStickAxis(sample(pad, axes.aileron), axes.aileron),
    elevator: normaliseStickAxis(sample(pad, axes.elevator), axes.elevator),
    rudder: normaliseStickAxis(sample(pad, axes.rudder), axes.rudder),
    throttleStick: normaliseStickAxis(sample(pad, axes.throttleStick), axes.throttleStick),
  };
}

/** The pad to read: lowest index, connected, registered, ties by list position. */
function select(
  pads: readonly (GamepadLike | null)[] | null | undefined,
  registrations: readonly ValidatedRegistration[],
): Reading | undefined {
  let chosen: Reading | undefined;
  let chosenIndex = Number.POSITIVE_INFINITY;
  const list = pads ?? [];
  for (let position = 0; position < list.length; position += 1) {
    const pad = list[position];
    // A hole is a pad that is not there, and a stale disconnected snapshot is one
    // the browser has already told us is gone.
    if (pad === null || pad === undefined || pad.connected === false) {
      continue;
    }
    const index = pad.index;
    if (!Number.isInteger(index) || index < 0 || index >= chosenIndex) {
      continue;
    }
    const registration = registrations.find((candidate) => candidate.padId === pad.id);
    if (registration === undefined) {
      continue;
    }
    chosen = { pad, registration };
    chosenIndex = index;
  }
  return chosen;
}

/**
 * The registered devices, read from fresh snapshots.
 *
 * One instance is one flight's device state: the active pad and, for a console, the
 * held throttle. Everything it produces is the channel model's own output, so the
 * shaping (expo, dual rate, trim) is applied once, by `src/io/channels.ts`.
 */
export class GamepadAdapter {
  private readonly registrations: readonly ValidatedRegistration[];

  /** The console's virtual throttle; a radio never touches it. */
  private readonly ratchet = new ThrottleRatchet();

  private reading: Reading | undefined;

  constructor(registrations: readonly GamepadRegistration[] = []) {
    const validated: ValidatedRegistration[] = [];
    const pads = new Set<string>();
    for (const registration of registrations) {
      const device = validateRegistration(registration);
      if (pads.has(device.padId)) {
        invalid(`pad ${describe(device.padId)} is registered twice`);
      }
      pads.add(device.padId);
      validated.push(device);
    }
    this.registrations = Object.freeze(validated);
  }

  /** True while a registered device is being read. */
  get attached(): boolean {
    return this.reading !== undefined;
  }

  /** The `id` of the pad being read, for the pilot's disconnect notice and HUD. */
  get padId(): string | undefined {
    return this.reading?.pad.id;
  }

  /**
   * Adopt one frame's snapshots. Returns whether a device is active.
   *
   * Called once per animation frame by the page; the fixed steps of that frame all
   * read this same snapshot. A pad that disappears is simply no longer selected —
   * the pilot, not this adapter, centres, closes and announces the loss.
   */
  poll(pads: readonly (GamepadLike | null)[] | null | undefined): boolean {
    this.reading = select(pads, this.registrations);
    return this.reading !== undefined;
  }

  /**
   * The active device's shaped controls **without advancing** the ratchet, so a read
   * can never move the lever. `undefined` with no device, which is what lets the
   * pilot keep its keyboard behaviour bit for bit.
   */
  controls(aircraft: Aircraft): ControlInputs | undefined {
    const reading = this.reading;
    if (reading === undefined) {
      return undefined;
    }
    return this.shape(reading, aircraft, 0);
  }

  /**
   * One fixed step of the active device: the console ratchet moves by
   * `throttleStick x RATCHET_RATE_PER_SECOND x dtSeconds`, and a delta the ratchet
   * cannot use (zero, negative, non-finite) moves nothing. The caller's delta is the
   * physics step, never a frame duration and never the pad's timestamp.
   */
  step(aircraft: Aircraft, dtSeconds: number): ControlInputs | undefined {
    const reading = this.reading;
    if (reading === undefined) {
      return undefined;
    }
    return this.shape(reading, aircraft, dtSeconds);
  }

  /**
   * Drop the device and close the lever: the seam the pilot's disconnect failsafe,
   * a reset and an aircraft change use. It does not centre the pilot's sticks or
   * announce the loss; that policy stays in `Pilot`.
   */
  reset(): void {
    this.ratchet.reset();
    this.reading = undefined;
  }

  /** T2's channels into T1's controls, in exactly one place. */
  private shape(reading: Reading, aircraft: Aircraft, dtSeconds: number): ControlInputs {
    const { pad, registration } = reading;
    if (registration.kind === 'radio') {
      return radioControlInputs(aircraft, radioChannels(pad, registration.axes));
    }
    return consoleControlInputs(
      aircraft,
      this.ratchet,
      consoleChannels(pad, registration.axes),
      dtSeconds,
    );
  }
}
