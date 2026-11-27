/**
 * The keyboard: raw-mode key events in, pilot positions out.
 *
 * A terminal has no key-release event, so "hold to move the control and release
 * and it stays" is built the way a real transmitter's gimbal works: every key
 * event moves the control by one notch, and the terminal's own auto-repeat
 * turns a held key into a smooth ramp. Release, and the position is simply kept
 * — there is no return-to-centre anywhere in the demo, because there is none on
 * the owner's transmitter either. The one exception is the brake, which is not a
 * stick position: it is a toggle that ramps to the pedal.
 *
 * The flap lever is the other kind of control: a **ratchet**, not a stick and not a
 * ramp. One `f` steps it from clean to the next setting the airframe declares, and
 * past its longest setting back to clean, with the stops read off the airframe
 * (`flapStops`) and never typed here — an airframe that declares no flaps has one
 * stop, so the key cannot move a surface it does not carry. A terminal cannot tell
 * a held key from a repeated press, so holding `f` walks the lever: the same
 * consequence the throttle's notch model already has, and the reason the legend
 * says one press is one stop.
 *
 * Nothing here reads a clock: `Pilot.tick` advances the brake ramp by whatever
 * timestep its caller hands it.
 *
 * The **aircraft key** (`M`) is a request, not a position: one press asks the demo
 * to move to the next airframe in the registry. It is read and cleared like the
 * reset, so one press is one switch, and `useAircraft` re-reads the flap stops off
 * whichever aircraft is now being flown.
 */

import {
  FLAP_SETTINGS,
  flapSettingPosition,
  hasFlaps,
  type Aircraft,
} from '../../src/core/aircraft';
import type { ControlInputs } from '../../src/core/forces';
import { AIRCRAFT } from './flight';

/** How far one throttle key event moves the lever. */
export const THROTTLE_NOTCH = 0.05;

/** How far one key event moves the elevator or the aileron, -1..+1 travel. */
export const STICK_NOTCH = 0.05;

/** Rudder moves in bigger notches: it is a pedal, and it is used in bursts. */
export const RUDDER_NOTCH = 0.08;

/** Full brake travel per second while the toggle ramps. */
export const BRAKE_RAMP_PER_SECOND = 6;

/**
 * How close two lever positions have to be to be the same stop. The stops are
 * computed from the same airframe data every time, so this is a guard against a
 * caller's own arithmetic, not a tolerance in the flight model.
 */
const LEVER_EPSILON = 1e-9;

/**
 * The flap lever's stops: clean, then every setting the airframe declares, in the
 * order its group lists them. The last is its longest throw by construction,
 * because `maxFlapDeflectionMm` is derived from those same settings.
 *
 * An airframe that declares no flaps has **one** stop, clean, so `f` cannot move a
 * surface it does not carry. The list comes off the airframe and is never typed
 * here: a hardcoded angle would let the key select a setting no file declared.
 */
export function flapStops(aircraft: Aircraft): readonly number[] {
  if (!hasFlaps(aircraft)) {
    return [0];
  }
  return [0, ...FLAP_SETTINGS.map((setting) => flapSettingPosition(aircraft, setting))];
}

/** The stop the next press reaches: the next one up the lever, or clean again. */
export function nextFlapStop(stops: readonly number[], lever: number): number {
  const next = stops.find((stop) => stop > lever + LEVER_EPSILON);
  return next === undefined ? 0 : next;
}

/** One thing a key asked the pilot to do. */
export type KeyAction =
  | { readonly kind: 'throttle'; readonly delta: number }
  | { readonly kind: 'control'; readonly axis: 'elevator' | 'aileron' | 'rudder'; readonly delta: number }
  | { readonly kind: 'flap' }
  | { readonly kind: 'brakes' }
  | { readonly kind: 'wind' }
  | { readonly kind: 'reset' }
  | { readonly kind: 'aircraft' }
  | { readonly kind: 'quit' };

/** The keys a single byte can name. Cursor keys arrive as escape sequences. */
const SINGLE_KEYS: Readonly<Record<string, KeyAction>> = {
  w: { kind: 'throttle', delta: THROTTLE_NOTCH },
  s: { kind: 'throttle', delta: -THROTTLE_NOTCH },
  a: { kind: 'control', axis: 'rudder', delta: -RUDDER_NOTCH },
  d: { kind: 'control', axis: 'rudder', delta: RUDDER_NOTCH },
  f: { kind: 'flap' },
  b: { kind: 'brakes' },
  g: { kind: 'wind' },
  r: { kind: 'reset' },
  // The same key as the browser's `M`: the owner's choice of which aircraft he flies.
  m: { kind: 'aircraft' },
  q: { kind: 'quit' },
  // Raw mode turns Ctrl-C into a byte instead of a signal, so it is spelled out.
  '\u0003': { kind: 'quit' },
};

/**
 * Cursor keys, in both the "normal" (`ESC [ A`) and "application" (`ESC O A`)
 * encodings a terminal may send. Up is nose up, right is right wing down.
 */
const CURSOR_KEYS: Readonly<Record<string, KeyAction>> = {
  '\u001b[A': { kind: 'control', axis: 'elevator', delta: STICK_NOTCH },
  '\u001bOA': { kind: 'control', axis: 'elevator', delta: STICK_NOTCH },
  '\u001b[B': { kind: 'control', axis: 'elevator', delta: -STICK_NOTCH },
  '\u001bOB': { kind: 'control', axis: 'elevator', delta: -STICK_NOTCH },
  '\u001b[C': { kind: 'control', axis: 'aileron', delta: STICK_NOTCH },
  '\u001bOC': { kind: 'control', axis: 'aileron', delta: STICK_NOTCH },
  '\u001b[D': { kind: 'control', axis: 'aileron', delta: -STICK_NOTCH },
  '\u001bOD': { kind: 'control', axis: 'aileron', delta: -STICK_NOTCH },
};

/** The legend the HUD shows, line by line. The README repeats it verbatim. */
export const KEY_LEGEND: readonly string[] = [
  'W / S          throttle up / down',
  'UP / DOWN      elevator up / down (pitch)',
  'LEFT / RIGHT   aileron left / right (roll)',
  'A / D          rudder left / right (yaw; the nose wheel on the strip)',
  'F              flaps: clean, each setting the aircraft declares, clean again',
  'B              brakes on / off (ramps to full pedal)',
  'G              wind and seeded gusts on / off',
  'R              reset to the strip',
  'M              next aircraft: the registry\u2019s other model, back on the strip',
  'Q or Ctrl-C    quit',
];

/** The same legend on one line, for the bottom of the HUD. */
export const KEY_LEGEND_LINE =
  'W/S thr   UP/DN elev   LEFT/RIGHT ail   A/D rud   F flaps   B brakes   G wind   R reset   M aircraft   Q quit';

/**
 * Turns raw stdin bytes into key actions. Bytes can be split across reads, so a
 * trailing partial escape sequence is kept until the rest arrives. A lone or
 * unrecognised escape is dropped rather than allowed to wedge the parser: the
 * demo must never become unresponsive because a key it does not know was pressed.
 */
export class KeyParser {
  private buffer = '';

  push(chunk: string): KeyAction[] {
    this.buffer += chunk;
    const actions: KeyAction[] = [];
    while (this.buffer.length > 0) {
      if (this.buffer.startsWith('\u001b')) {
        const sequence = CURSOR_KEYS[this.buffer.slice(0, 3)];
        if (sequence !== undefined) {
          actions.push(sequence);
          this.buffer = this.buffer.slice(3);
          continue;
        }
        const partial =
          this.buffer.length < 3 &&
          (this.buffer === '\u001b' || this.buffer === '\u001b[' || this.buffer === '\u001bO');
        if (partial) {
          break;
        }
        this.buffer = this.buffer.slice(1);
        continue;
      }
      const character = this.buffer.charAt(0);
      this.buffer = this.buffer.slice(1);
      const action = SINGLE_KEYS[character.toLowerCase()];
      if (action !== undefined) {
        actions.push(action);
      }
    }
    return actions;
  }
}

/** Hold a stick axis inside -1..+1, the way the core holds it. */
function stickAxis(value: number): number {
  return Math.min(1, Math.max(-1, value));
}

/** Hold the lever inside 0..1. */
function lever(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/**
 * The pilot: five control positions that persist between key presses, plus the
 * brake pedal and the two demo toggles. The flap lever is one of the five: it
 * ratchets on a key press like the stick notches, and it stays where it is put.
 */
export class Pilot {
  throttle = 0;

  elevator = 0;

  aileron = 0;

  rudder = 0;

  flap = 0;

  brakes = 0;

  windOn = false;

  resetRequested = false;

  /** True once `M` has been pressed, until the demo reads it. */
  aircraftSwitchRequested = false;

  quit = false;

  private brakeTarget = 0;

  /** The stops the flap lever ratchets through, read off the airframe it flies. */
  private flapStops: readonly number[];

  /**
   * The airframe whose flaps this lever moves. The default is the demo's own
   * airframe, so a caller that builds a `Pilot` without naming one gets the keys
   * the demo ships.
   */
  constructor(aircraft: Aircraft = AIRCRAFT) {
    this.flapStops = flapStops(aircraft);
  }

  /**
   * Fly another airframe: re-read this lever's stops off it and put the lever back
   * to clean.
   *
   * The stops are the airframe's, not the keyboard's: a switch that kept the old
   * ones would leave `M` pressing at a list no file declares — the Ranger's single
   * stop on a PA-18 that has two settings, or the reverse.
   */
  useAircraft(aircraft: Aircraft): void {
    this.flapStops = flapStops(aircraft);
    this.flap = 0;
  }

  /** Apply one key action. Unknown combinations do nothing, by construction. */
  apply(action: KeyAction): void {
    switch (action.kind) {
      case 'throttle':
        this.throttle = lever(this.throttle + action.delta);
        return;
      case 'control':
        if (action.axis === 'elevator') {
          this.elevator = stickAxis(this.elevator + action.delta);
        } else if (action.axis === 'aileron') {
          this.aileron = stickAxis(this.aileron + action.delta);
        } else {
          this.rudder = stickAxis(this.rudder + action.delta);
        }
        return;
      case 'flap':
        this.flap = nextFlapStop(this.flapStops, this.flap);
        return;
      case 'brakes':
        this.brakeTarget = this.brakeTarget > 0 ? 0 : 1;
        return;
      case 'wind':
        this.windOn = !this.windOn;
        return;
      case 'reset':
        this.resetRequested = true;
        return;
      case 'aircraft':
        this.aircraftSwitchRequested = true;
        return;
      case 'quit':
        this.quit = true;
        return;
    }
  }

  /** Ramp the brake toward its pedal; call once per physics step. */
  tick(dt: number): void {
    const travel = BRAKE_RAMP_PER_SECOND * dt;
    if (this.brakes < this.brakeTarget) {
      this.brakes = Math.min(this.brakeTarget, this.brakes + travel);
    } else if (this.brakes > this.brakeTarget) {
      this.brakes = Math.max(this.brakeTarget, this.brakes - travel);
    }
  }

  /** True while the brake toggle is on, which is what the HUD labels. */
  get brakesOn(): boolean {
    return this.brakeTarget > 0;
  }

  /** The four channels and the flap lever the core is handed. */
  controls(): ControlInputs {
    return {
      throttle: this.throttle,
      elevator: this.elevator,
      aileron: this.aileron,
      rudder: this.rudder,
      flap: this.flap,
    };
  }

  /** Sticks centred, throttle closed, flaps up, brake released: after a reset. */
  centre(): void {
    this.throttle = 0;
    this.elevator = 0;
    this.aileron = 0;
    this.rudder = 0;
    this.flap = 0;
    this.brakes = 0;
    this.brakeTarget = 0;
    this.resetRequested = false;
    this.aircraftSwitchRequested = false;
  }

  /** Read and clear the reset request, so one press resets once. */
  takeReset(): boolean {
    const requested = this.resetRequested;
    this.resetRequested = false;
    return requested;
  }

  /** Read and clear the aircraft-switch request, so one press switches once. */
  takeAircraftSwitch(): boolean {
    const requested = this.aircraftSwitchRequested;
    this.aircraftSwitchRequested = false;
    return requested;
  }
}
