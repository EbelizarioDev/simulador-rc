/**
 * The keyboard: `KeyboardEvent.code` in, pilot positions out.
 *
 * The keys are the terminal demo's, key for key, and the throttle lever, the brake
 * toggle and the two switches do exactly what they do there. What differs is *how
 * a key moves a surface*, and it differs deliberately, because a browser has
 * something a terminal does not: a key-release event.
 *
 * - The three **stick** channels are digital and spring-loaded. A key puts its
 *   channel at full deflection (`±1`) and letting go returns it to centre. No
 *   notch, no ramp, no latching on release: `keydown` is full travel, `keyup` is
 *   the stick let go. `tick()` never touches them.
 * - The elevator keys are the elevator **stick of a transmitter**, not a trim
 *   switch: `UP` is the stick pushed forward and the nose goes down, `DOWN` is the
 *   stick pulled back and the nose goes up. That is the opposite of the core's
 *   `+elevator` = pull (`src/core/forces.ts`), which is right about the surface, so
 *   the inversion lives here in `KEY_ACTIONS` and nowhere else.
 * - The **throttle** is a lever and not a stick, so it keeps the terminal's model:
 *   one notch on the press, then a ramp at `REPEAT_PER_SECOND` notches per second
 *   while the key is held — the travel per second the terminal's auto-repeat gives
 *   — driven by the caller's fixed step, not by a timer of its own. Release and the
 *   lever stays where it is. The brake toggle keeps its ramp too.
 * - The **flap lever** is a ratchet, not a ramp: `F` steps it from clean to the
 *   next setting the airframe declares, and past its longest setting back to
 *   clean. The stops are read off the airframe (`flapStops`), never typed here, so
 *   an airframe that declares no flaps has one stop and `F` cannot move it. A
 *   repeat of a key that is still down is the same press — the browser drops
 *   `event.repeat` already, and the pilot drops it too, because a lever that
 *   walked two settings on a stutter would be a lever nobody could aim.
 *
 * The DOM handler is expected to drop `event.repeat` events: the lever's ramp
 * already covers the hold, and counting the repeats as well would double it. The
 * **aircraft key** is dropped the same way and for the same reason: a repeat is the
 * same press, and a selector that walked two models on a stutter would be a
 * selector nobody could aim.
 *
 * A terminal has no key-release event, so `tools/demo/input.ts` keeps the notch
 * model it can have. `tests/render/input.test.ts` drives both files with the same
 * presses and states that difference rather than hiding it.
 *
 * **A gamepad, when there is one, hands over an absolute position** (`setStick`)
 * and this file never throws it away: a keyboard key owns a channel only while it
 * is down, and on release the channel falls back to the absolute position instead
 * of to zero. Do not make the keyboard's discrete path write a channel that no key
 * of its own is holding: the sticks must be able to dictate where each surface is.
 */

import { FLAP_SETTINGS, flapSettingPosition, hasFlaps, type Aircraft } from '../core/aircraft';
import type { ControlInputs } from '../core/forces';
import { AIRCRAFT } from './flight';

/** How far one press moves the throttle lever. */
export const THROTTLE_NOTCH = 0.05;

/** Full brake travel per second while the toggle ramps. */
export const BRAKE_RAMP_PER_SECOND = 6;

/**
 * Notches per second while a throttle key is held: 20 Hz, the rate a terminal's
 * auto-repeat delivers the demo's one-notch events. Holding the lever for a second
 * therefore moves it exactly as far in the browser as in the terminal.
 */
export const REPEAT_PER_SECOND = 20;

/** The key that cycles the camera. It is a view control, not a channel. */
export const CAMERA_KEY = 'KeyC';

/**
 * The key that cycles the aircraft: the owner's choice of which model he flies.
 *
 * `C` is the camera and `F` is the flap lever, so it is `M` — the model. The same
 * key does the same thing in the terminal demo (`M`), which is the whole point of
 * one mnemonic: the two ways of flying the same simulator should not need two
 * legends for the same decision.
 */
export const AIRCRAFT_KEY = 'KeyM';

/**
 * How close two lever positions have to be to be the same stop. The stops are
 * computed from the same airframe data every time, so this is a guard against a
 * caller's own arithmetic, not a tolerance in the flight model.
 */
const LEVER_EPSILON = 1e-9;

/**
 * The flap lever's stops: clean, then every setting the airframe declares, in the
 * order its group lists them. The last one is the airframe's longest throw by
 * construction, because `maxFlapDeflectionMm` is derived from those same settings.
 *
 * An airframe that declares no flaps has **one** stop, clean, so `F` cannot move
 * a surface it does not carry. The list is read off the airframe and never typed
 * here: a hardcoded angle would let the key select a setting no file declared.
 */
export function flapStops(aircraft: Aircraft): readonly number[] {
  if (!hasFlaps(aircraft)) {
    return [0];
  }
  return [
    0,
    ...FLAP_SETTINGS.map((setting) => flapSettingPosition(aircraft, setting)),
  ];
}

/** The stop the next press reaches: the next one up the lever, or clean again. */
export function nextFlapStop(stops: readonly number[], lever: number): number {
  const next = stops.find((stop) => stop > lever + LEVER_EPSILON);
  return next === undefined ? 0 : next;
}

/**
 * Which way the elevator keys move the stick, in the core's signs. `UP` is the
 * elevator stick pushed forward, and forward is nose **down**, the core's
 * `-elevator`. The core documents `+elevator` = pull and pins it, so the inversion
 * is here, in the mapping, and the airframe is left alone.
 */
const ELEVATOR_FORWARD = -1;

/** The three stick channels, by the core's names, in the core's order. */
const STICK_AXES = ['elevator', 'aileron', 'rudder'] as const;

/** A stick channel the keyboard can drive. */
export type StickAxis = (typeof STICK_AXES)[number];

/** One thing a key asked the pilot to do. */
export type KeyAction =
  | { readonly kind: 'throttle'; readonly delta: number }
  | { readonly kind: 'stick'; readonly axis: StickAxis; readonly position: number }
  | { readonly kind: 'flap' }
  | { readonly kind: 'brakes' }
  | { readonly kind: 'wind' }
  | { readonly kind: 'reset' };

/**
 * `KeyboardEvent.code` to action: the terminal demo's keys. The stick keys carry a
 * **position** — full travel, `±1` — because a keyboard stick springs to centre;
 * the throttle keys carry a **delta**, because the lever keeps the terminal's
 * notches. `ArrowUp` is the elevator stick forward, so it is `-1` and the nose goes
 * down; `ArrowRight` rolls right and `D` is the right pedal, the core's own signs.
 * `F` carries no position at all, because one press is one ratchet stop.
 */
export const KEY_ACTIONS: Readonly<Record<string, KeyAction>> = {
  KeyW: { kind: 'throttle', delta: THROTTLE_NOTCH },
  KeyS: { kind: 'throttle', delta: -THROTTLE_NOTCH },
  KeyA: { kind: 'stick', axis: 'rudder', position: -1 },
  KeyD: { kind: 'stick', axis: 'rudder', position: 1 },
  KeyF: { kind: 'flap' },
  KeyB: { kind: 'brakes' },
  KeyG: { kind: 'wind' },
  KeyR: { kind: 'reset' },
  ArrowUp: { kind: 'stick', axis: 'elevator', position: ELEVATOR_FORWARD },
  ArrowDown: { kind: 'stick', axis: 'elevator', position: -ELEVATOR_FORWARD },
  ArrowRight: { kind: 'stick', axis: 'aileron', position: 1 },
  ArrowLeft: { kind: 'stick', axis: 'aileron', position: -1 },
};

/** Hold a stick channel inside -1..+1, the way the core holds it. */
function clampStick(value: number): number {
  return Math.min(1, Math.max(-1, value));
}

/** Hold the lever inside 0..1. */
function lever(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** The stick action a key carries, if it carries one. */
function stickAction(code: string): Extract<KeyAction, { kind: 'stick' }> | undefined {
  const action = KEY_ACTIONS[code];
  return action !== undefined && action.kind === 'stick' ? action : undefined;
}

/**
 * The pilot: five control positions, plus the brake pedal and the two toggles.
 *
 * The stick fields are the positions the core is handed, merged from the two
 * sources that can move them: the keyboard's discrete keys while one is down, and
 * an absolute device's own position otherwise. The flap lever is the fifth: a
 * ratchet the pilot steps, not a spring.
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

  private brakeTarget = 0;

  /** The stops the flap lever ratchets through, read off the airframe it flies. */
  private flapStops: readonly number[];

  /** The flap key held down, if any: a repeat of it is the same press. */
  private flapKeyHeld: string | undefined;

  /** The throttle keys held down. The lever ramps while one of them is. */
  private readonly throttleKeys = new Set<string>();

  /** The stick keys held down, oldest first: the newest one for a channel wins. */
  private readonly stickKeys: string[] = [];

  /**
   * The absolute stick position of a device that has its own gimbal, per channel,
   * centred until something sets it. See the note at the top of the file.
   */
  private readonly absolute: Record<StickAxis, number> = {
    elevator: 0,
    aileron: 0,
    rudder: 0,
  };

  /**
   * The airframe whose flaps this lever moves. The default is the viewer's own
   * airframe, so a caller that builds a `Pilot` without naming one gets exactly
   * the keys the terminal demo has on the Ranger.
   */
  constructor(aircraft: Aircraft = AIRCRAFT) {
    this.flapStops = flapStops(aircraft);
  }

  /**
   * Fly another airframe: re-read the flap stops off it and put the lever back to
   * clean.
   *
   * The stops belong to the airframe and not to the keyboard, so a selector that
   * changed the aircraft without changing them would leave `F` stepping settings no
   * file declares — or refusing to step the flaps of the one aircraft that has
   * them. The lever itself goes back to clean with the rest of the switch: the
   * position it was in was a position of the previous aircraft.
   */
  useAircraft(aircraft: Aircraft): void {
    this.flapStops = flapStops(aircraft);
    this.flap = 0;
    this.flapKeyHeld = undefined;
  }

  /** A key went down: a stick to full travel, the throttle lever one notch on. */
  press(code: string): void {
    const action = KEY_ACTIONS[code];
    if (action === undefined) {
      return;
    }
    switch (action.kind) {
      case 'stick':
        if (!this.stickKeys.includes(code)) {
          this.stickKeys.push(code);
        }
        this.settleStick(action.axis);
        return;
      case 'throttle':
        this.apply(action);
        this.throttleKeys.add(code);
        return;
      case 'flap':
        // One press, one stop. A key that is still down is the same press, so a
        // repeat cannot walk the lever past a setting.
        if (this.flapKeyHeld === code) {
          return;
        }
        this.flapKeyHeld = code;
        this.apply(action);
        return;
      default:
        this.apply(action);
    }
  }

  /** A key came up: a stick springs back to centre, the lever stays put. */
  release(code: string): void {
    this.throttleKeys.delete(code);
    if (this.flapKeyHeld === code) {
      this.flapKeyHeld = undefined;
    }
    const action = KEY_ACTIONS[code];
    if (action === undefined || action.kind !== 'stick') {
      return;
    }
    const at = this.stickKeys.indexOf(code);
    if (at < 0) {
      return;
    }
    this.stickKeys.splice(at, 1);
    this.settleStick(action.axis);
  }

  /**
   * An absolute stick position, -1..+1, from a device with its own gimbal — a
   * gamepad, when there is one. The keyboard never overwrites it: while one of its
   * keys is down it has that channel, and when the key comes up the channel falls
   * back to this position rather than to zero.
   */
  setStick(axis: StickAxis, position: number): void {
    this.absolute[axis] = clampStick(position);
    this.settleStick(axis);
  }

  /** Apply a lever, flap, brake or switch action. The stick keys own their channels. */
  apply(action: Exclude<KeyAction, { kind: 'stick' }>): void {
    switch (action.kind) {
      case 'throttle':
        this.throttle = lever(this.throttle + action.delta);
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
    }
  }

  /**
   * One tick of real time: ramp the held throttle keys and the brake pedal. The
   * sticks are not here — a keyboard stick is a throw and a spring, not a ramp —
   * and the caller is the fixed-step loop, so a tick is `FIXED_STEP_SECONDS`, never
   * a wall clock.
   */
  tick(dt: number): void {
    for (const code of this.throttleKeys) {
      const action = KEY_ACTIONS[code];
      if (action !== undefined && action.kind === 'throttle') {
        this.apply({ kind: 'throttle', delta: action.delta * REPEAT_PER_SECOND * dt });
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

  /** Sticks centred, throttle closed, flaps up, brake released, every key let go. */
  centre(): void {
    this.throttle = 0;
    this.brakes = 0;
    this.brakeTarget = 0;
    this.resetRequested = false;
    this.flap = 0;
    this.flapKeyHeld = undefined;
    for (const axis of STICK_AXES) {
      this.absolute[axis] = 0;
      this[axis] = 0;
    }
    this.throttleKeys.clear();
    this.stickKeys.length = 0;
  }

  /** Read and clear the reset request, so one press resets once. */
  takeReset(): boolean {
    const requested = this.resetRequested;
    this.resetRequested = false;
    return requested;
  }

  /** The newest stick key still down for a channel, if any. */
  private heldStick(axis: StickAxis): Extract<KeyAction, { kind: 'stick' }> | undefined {
    for (let index = this.stickKeys.length - 1; index >= 0; index -= 1) {
      const action = stickAction(this.stickKeys[index] as string);
      if (action !== undefined && action.axis === axis) {
        return action;
      }
    }
    return undefined;
  }

  /**
   * Re-derive one stick channel: the keyboard's key while one is down, the absolute
   * position of the device otherwise. This is the only writer of the three stick
   * fields, so neither source can half-overwrite the other.
   */
  private settleStick(axis: StickAxis): void {
    const key = this.heldStick(axis);
    this[axis] = clampStick(key === undefined ? this.absolute[axis] : key.position);
  }
}
