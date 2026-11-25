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
 * Nothing here reads a clock: `Pilot.tick` advances the brake ramp by whatever
 * timestep its caller hands it.
 */

import type { ControlInputs } from '../../src/core/forces';

/** How far one throttle key event moves the lever. */
export const THROTTLE_NOTCH = 0.05;

/** How far one key event moves the elevator or the aileron, -1..+1 travel. */
export const STICK_NOTCH = 0.05;

/** Rudder moves in bigger notches: it is a pedal, and it is used in bursts. */
export const RUDDER_NOTCH = 0.08;

/** Full brake travel per second while the toggle ramps. */
export const BRAKE_RAMP_PER_SECOND = 6;

/** One thing a key asked the pilot to do. */
export type KeyAction =
  | { readonly kind: 'throttle'; readonly delta: number }
  | { readonly kind: 'control'; readonly axis: 'elevator' | 'aileron' | 'rudder'; readonly delta: number }
  | { readonly kind: 'brakes' }
  | { readonly kind: 'wind' }
  | { readonly kind: 'reset' }
  | { readonly kind: 'quit' };

/** The keys a single byte can name. Cursor keys arrive as escape sequences. */
const SINGLE_KEYS: Readonly<Record<string, KeyAction>> = {
  w: { kind: 'throttle', delta: THROTTLE_NOTCH },
  s: { kind: 'throttle', delta: -THROTTLE_NOTCH },
  a: { kind: 'control', axis: 'rudder', delta: -RUDDER_NOTCH },
  d: { kind: 'control', axis: 'rudder', delta: RUDDER_NOTCH },
  b: { kind: 'brakes' },
  g: { kind: 'wind' },
  r: { kind: 'reset' },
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
  'B              brakes on / off (ramps to full pedal)',
  'G              wind and seeded gusts on / off',
  'R              reset to the strip',
  'Q or Ctrl-C    quit',
];

/** The same legend on one line, for the bottom of the HUD. */
export const KEY_LEGEND_LINE =
  'W/S thr   UP/DN elev   LEFT/RIGHT ail   A/D rud   B brakes   G wind   R reset   Q quit';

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
 * The pilot: four control positions that persist between key presses, plus the
 * brake pedal and the two demo toggles.
 */
export class Pilot {
  throttle = 0;

  elevator = 0;

  aileron = 0;

  rudder = 0;

  brakes = 0;

  windOn = false;

  resetRequested = false;

  quit = false;

  private brakeTarget = 0;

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
      case 'brakes':
        this.brakeTarget = this.brakeTarget > 0 ? 0 : 1;
        return;
      case 'wind':
        this.windOn = !this.windOn;
        return;
      case 'reset':
        this.resetRequested = true;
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

  /** The four channels the core is handed. */
  controls(): ControlInputs {
    return {
      throttle: this.throttle,
      elevator: this.elevator,
      aileron: this.aileron,
      rudder: this.rudder,
    };
  }

  /** Sticks centred, throttle closed, brake released: the state after a reset. */
  centre(): void {
    this.throttle = 0;
    this.elevator = 0;
    this.aileron = 0;
    this.rudder = 0;
    this.brakes = 0;
    this.brakeTarget = 0;
    this.resetRequested = false;
  }

  /** Read and clear the reset request, so one press resets once. */
  takeReset(): boolean {
    const requested = this.resetRequested;
    this.resetRequested = false;
    return requested;
  }
}
