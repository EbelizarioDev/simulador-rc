/**
 * The keyboard: `KeyboardEvent.code` in, pilot positions out.
 *
 * The mapping is the terminal demo's, key for key and notch for notch, and
 * `tests/render/input.test.ts` drives `tools/demo/input.ts` and this file with the
 * same presses and demands the same pilot. That matters because the owner has
 * already flown the terminal demo: a different feel in the browser would be a
 * second aircraft to learn.
 *
 * The one thing that had to change is *how a hold works*. A terminal has no
 * key-release event, so the demo counts the terminal's auto-repeat and every key
 * event is one notch. A browser has `keydown`/`keyup` and fires repeated
 * `keydown`s while a key is held, so this file:
 *
 * - applies **one notch on the press**, so a tap is one notch and the two feel the
 *   same at the start;
 * - then ramps while the key is held, at `REPEAT_PER_SECOND` notches per second —
 *   the same travel per second the terminal's auto-repeat gives — driven by the
 *   core's own fixed step, not by a timer of its own;
 * - and keeps the position on release, because a gimbal does not spring back.
 *
 * The DOM handler is expected to drop `event.repeat` events: the ramp already
 * covers the hold, and counting the repeats twice would double the speed.
 */

import type { ControlInputs } from '../core/forces';

/** How far one press moves the throttle lever. */
export const THROTTLE_NOTCH = 0.05;

/** How far one press moves the elevator or the aileron, -1..+1 travel. */
export const STICK_NOTCH = 0.05;

/** Rudder moves in bigger notches: it is a pedal, and it is used in bursts. */
export const RUDDER_NOTCH = 0.08;

/** Full brake travel per second while the toggle ramps. */
export const BRAKE_RAMP_PER_SECOND = 6;

/**
 * Notches per second while a key is held: 20 Hz, the rate a terminal's auto-repeat
 * delivers the demo's one-notch events. Holding a control for a second therefore
 * moves it exactly as far in the browser as in the terminal.
 */
export const REPEAT_PER_SECOND = 20;

/** The key that cycles the camera. It is a view control, not a channel. */
export const CAMERA_KEY = 'KeyC';

/** One thing a key asked the pilot to do. */
export type KeyAction =
  | { readonly kind: 'throttle'; readonly delta: number }
  | {
      readonly kind: 'control';
      readonly axis: 'elevator' | 'aileron' | 'rudder';
      readonly delta: number;
    }
  | { readonly kind: 'brakes' }
  | { readonly kind: 'wind' }
  | { readonly kind: 'reset' };

/**
 * `KeyboardEvent.code` to action: the terminal demo's `w`/`s`, `a`/`d`, `b`/`g`/`r`
 * and cursor keys, with the same signs and the same notches.
 */
export const KEY_ACTIONS: Readonly<Record<string, KeyAction>> = {
  KeyW: { kind: 'throttle', delta: THROTTLE_NOTCH },
  KeyS: { kind: 'throttle', delta: -THROTTLE_NOTCH },
  KeyA: { kind: 'control', axis: 'rudder', delta: -RUDDER_NOTCH },
  KeyD: { kind: 'control', axis: 'rudder', delta: RUDDER_NOTCH },
  KeyB: { kind: 'brakes' },
  KeyG: { kind: 'wind' },
  KeyR: { kind: 'reset' },
  ArrowUp: { kind: 'control', axis: 'elevator', delta: STICK_NOTCH },
  ArrowDown: { kind: 'control', axis: 'elevator', delta: -STICK_NOTCH },
  ArrowRight: { kind: 'control', axis: 'aileron', delta: STICK_NOTCH },
  ArrowLeft: { kind: 'control', axis: 'aileron', delta: -STICK_NOTCH },
};

/** Hold a stick axis inside -1..+1, the way the core holds it. */
function stickAxis(value: number): number {
  return Math.min(1, Math.max(-1, value));
}

/** Hold the lever inside 0..1. */
function lever(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** True for the actions that ramp while a key is held. */
function isRamp(action: KeyAction): action is Extract<KeyAction, { delta: number }> {
  return action.kind === 'throttle' || action.kind === 'control';
}

/**
 * The pilot: four control positions that persist, plus the brake pedal and the two
 * toggles. Same fields and same semantics as `tools/demo/input.ts`'s `Pilot`.
 */
export class Pilot {
  throttle = 0;

  elevator = 0;

  aileron = 0;

  rudder = 0;

  brakes = 0;

  windOn = false;

  resetRequested = false;

  private brakeTarget = 0;

  /** The keys currently held down, by `KeyboardEvent.code`. */
  private readonly held = new Set<string>();

  /** A key went down: one notch now, and keep ramping while it stays down. */
  press(code: string): void {
    const action = KEY_ACTIONS[code];
    if (action === undefined) {
      return;
    }
    this.apply(action);
    if (isRamp(action)) {
      this.held.add(code);
    }
  }

  /** A key came up: the control stays where the ramp left it. */
  release(code: string): void {
    this.held.delete(code);
  }

  /** Apply one action. Unknown combinations do nothing, by construction. */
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
    }
  }

  /**
   * One tick of real time: ramp every held key and the brake pedal. The caller is
   * the fixed-step loop, so a tick is `FIXED_STEP_SECONDS`, never a wall clock.
   */
  tick(dt: number): void {
    for (const code of this.held) {
      const action = KEY_ACTIONS[code];
      if (action === undefined || !isRamp(action)) {
        continue;
      }
      const delta = action.delta * REPEAT_PER_SECOND * dt;
      if (action.kind === 'throttle') {
        this.apply({ kind: 'throttle', delta });
      } else {
        this.apply({ kind: 'control', axis: action.axis, delta });
      }
    }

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

  /** Sticks centred, throttle closed, brake released, every key let go. */
  centre(): void {
    this.throttle = 0;
    this.elevator = 0;
    this.aileron = 0;
    this.rudder = 0;
    this.brakes = 0;
    this.brakeTarget = 0;
    this.resetRequested = false;
    this.held.clear();
  }

  /** Read and clear the reset request, so one press resets once. */
  takeReset(): boolean {
    const requested = this.resetRequested;
    this.resetRequested = false;
    return requested;
  }
}
