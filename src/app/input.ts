/**
 * The keyboard: `KeyboardEvent.code` in, pilot positions out.
 *
 * The shared keys come from the terminal demo. Apart from a browser-only full
 * throttle shortcut, the levers and switches work as they do there. What differs is *how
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
 *   lever stays where it is. `T` advances the same lever straight to full once per
 *   press; it does not ramp. The brake toggle keeps its ramp too.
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
 *
 * **The browser's pads are read through `src/io/gamepad.ts` and arbitrated here.**
 * That module owns the snapshot → channels → `ControlInputs` path (a radio's
 * physical throttle, a console's virtual ratchet, supplied profiles only); this
 * class owns the one question it cannot answer alone — who is holding what — and
 * the declared, reversible rule is:
 *
 * - **A stick key owns its channel only while it is held.** Otherwise the device's
 *   own (shaped) stick is that channel's position. With no device the keyboard is
 *   the whole story, exactly as before.
 * - **`W`/`S`/`T` own the throttle only while one is held.** Otherwise the active
 *   device's lever is the throttle; with no device the keyboard's own latch is.
 *   The device's state keeps running underneath — a console's ratchet keeps
 *   integrating the stick it is being given — so releasing the key hands the lever
 *   back to where the device has moved it to, not to where it was.
 * - **A throttle notch starts from where the lever already is**, so taking over from a
 *   device is a notch on top of the device's position rather than a jump to zero.
 *
 * The device's four channels never replace the pilot's `ControlInputs`: the flap
 * lever belongs to the airframe (the PA-18's setting must survive a pad being
 * dragged around), so only the four channels the device owns are merged, one at a
 * time.
 *
 * **A device that is lost mid-flight is a failsafe** (S7 — "Centrar, cortar gas y
 * avisar"), and it is decided in `pollGamepads`, on the frame the adapter stops
 * reading the pad that was flying. Losing the device is not a reason to stop flying:
 * the sticks centre, the lever closes, the keys that were holding channels lose
 * their ownership, and the HUD is told which device went. The session and the
 * keyboard stay alive throughout.
 */

import { FLAP_SETTINGS, flapSettingPosition, hasFlaps, type Aircraft } from '../core/aircraft';
import type { ControlInputs } from '../core/forces';
import {
  GamepadAdapter,
  type GamepadLike,
  type GamepadRegistration,
} from '../io/gamepad';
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
  | { readonly kind: 'full-throttle' }
  | { readonly kind: 'stick'; readonly axis: StickAxis; readonly position: number }
  | { readonly kind: 'flap' }
  | { readonly kind: 'brakes' }
  | { readonly kind: 'wind' }
  | { readonly kind: 'reset' };

/**
 * `KeyboardEvent.code` to action. The stick keys carry a **position** — full travel,
 * `±1` — because a keyboard stick springs to centre; `W`/`S` carry a **delta** to
 * keep the terminal's notches. `ArrowUp` is the elevator stick forward, so it is `-1` and the nose goes
 * down; `ArrowRight` rolls right and `D` is the right pedal, the core's own signs.
 * `F` carries no position at all, because one press is one ratchet stop.
 */
export const KEY_ACTIONS: Readonly<Record<string, KeyAction>> = {
  KeyW: { kind: 'throttle', delta: THROTTLE_NOTCH },
  KeyS: { kind: 'throttle', delta: -THROTTLE_NOTCH },
  KeyT: { kind: 'full-throttle' },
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
 * What the HUD announces when a device is lost (S7): which one went, and the three
 * things the failsafe did about it.
 *
 * The id is the browser's own string, quoted because it is data and not this file's
 * wording. There is no time in it on purpose: the announcement is a value the HUD
 * reads at its own 25 Hz, not a message that expires, so it cannot disappear between
 * two ticks.
 */
export function disconnectNotice(padId: string): string {
  return `${JSON.stringify(padId)} lost \u00b7 sticks centred \u00b7 throttle closed \u00b7 keyboard available`;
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

  /**
   * The keyboard's own lever: a latch, exactly as it always was. It is the applied
   * throttle while a throttle key is held, and the whole of the throttle when no
   * device is attached; the device's own lever is tracked beside it, never added to
   * it.
   */
  private keyboardThrottle = 0;

  /** The active device's last shaped controls, or nothing with no device. */
  private deviceControls: ControlInputs | undefined;

  /**
   * The `id` of the pad whose controls are merged right now, or nothing.
   *
   * It is remembered here rather than read back off the adapter after a poll,
   * because the adapter answers "who is plugged in" and this answers "who was
   * flying": a loss is the difference between the two, and a different device
   * arriving is the old one's loss rather than a quiet hand-over.
   */
  private activePadId: string | undefined;

  /**
   * The last disconnect announcement, kept until the pilot's own reset handling
   * clears it. It is a value and not a timer: nothing here knows when the HUD reads
   * it, which is why a device that reattaches immediately cannot swallow it.
   */
  private notice: string | undefined;

  /** The airframe the device's channels are shaped against. */
  private aircraft: Aircraft;

  /** The registered devices, and the one being read. */
  private readonly gamepads: GamepadAdapter;

  /** The stops the flap lever ratchets through, read off the airframe it flies. */
  private flapStops: readonly number[];

  /** The flap key held down, if any: a repeat of it is the same press. */
  private flapKeyHeld: string | undefined;

  /** The throttle keys held down. Only W/S ramp the lever. */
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
   * The airframe whose flaps this lever moves, and whose flown throws the device's
   * sticks are shaped against. The default is the viewer's own airframe, so a caller
   * that builds a `Pilot` without naming one gets exactly the keys the terminal demo
   * has on the Ranger.
   *
   * `gamepads` is the devices this pilot can read: a registration names a browser
   * pad `id` and the recorded/calibrated profile for it, and is validated here, at
   * construction, by the recorded-report layer. No registration at all is the
   * keyboard-only pilot this class has always been.
   */
  constructor(aircraft: Aircraft = AIRCRAFT, gamepads: readonly GamepadRegistration[] = []) {
    this.aircraft = aircraft;
    this.flapStops = flapStops(aircraft);
    this.gamepads = new GamepadAdapter(gamepads);
  }

  /**
   * Fly another airframe: re-read the flap stops off it and put the lever back to
   * clean.
   *
   * The stops belong to the airframe and not to the keyboard, so a selector that
   * changed the aircraft without changing them would leave `F` stepping settings no
   * file declares — or refusing to step the flaps of the one aircraft that has
   * them. The lever itself goes back to clean with the rest of the switch: the
   * position it was in was a position of the previous aircraft. The device's own
   * state goes with it: a ratchet wound up in the previous flight is not a throttle
   * for the next one.
   */
  useAircraft(aircraft: Aircraft): void {
    this.aircraft = aircraft;
    this.flapStops = flapStops(aircraft);
    this.flap = 0;
    this.flapKeyHeld = undefined;
    // The previous aircraft's disconnect is not this flight's news, and `M` is one
    // of the two ordinary handlings that clears the announcement.
    this.notice = undefined;
    this.releaseGamepads();
  }

  /** A key went down: a stick to full travel, or a lever or switch action. */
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
      case 'full-throttle':
      case 'throttle':
        if (action.kind === 'full-throttle' && this.throttleKeys.has(code)) {
          return;
        }
        // The keyboard takes the lever from wherever it already is: a notch on top of
        // the position it had, not a jump back to the keyboard's own last value.
        if (this.throttleKeys.size === 0) {
          this.keyboardThrottle = this.throttle;
        }
        this.throttleKeys.add(code);
        this.apply(action);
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
    // The key is up, so the lever is whoever's it is now: the device's, or the
    // keyboard's own latch when there is no device (which is where it already was).
    this.settleThrottle();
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

  /**
   * Adopt one frame's device snapshots, read once per animation frame.
   *
   * The device moves a channel only where no key of this pilot is holding it, and
   * its own lever only while no throttle key is held. Every fixed step of this
   * frame then reads this same snapshot, so a frame's worth of flight cannot be
   * split across two device states.
   *
   * **One frame without the flying device is a loss**, and a loss is the failsafe:
   * the pad that was being read is gone when the adapter reads no pad at all — an
   * empty list, a hole, a `connected: false` snapshot, a read the browser refused,
   * a replacement with no registered profile — or when it reads a **different** `id`.
   * Both are the last device's disconnect; it is announced, its sticks are centred
   * and its lever is closed. A replacement is adopted on the **next** poll, with a
   * closed ratchet, so one frame never flies two devices and a pad can never
   * inherit the lever the previous one died holding.
   *
   * The same `id` at another index is the same device and is continuous: a browser
   * that renumbers its pads has not unplugged anything, so the ratchet keeps its
   * position. Two identical physical pads that report one `id` cannot be told apart
   * here — a documented limitation of matching on `id`, not a case this guesses at.
   */
  pollGamepads(pads: readonly (GamepadLike | null)[] | null | undefined): void {
    this.gamepads.poll(pads);
    const padId = this.gamepads.padId;
    if (this.activePadId !== undefined && padId !== this.activePadId) {
      this.failsafe(this.activePadId);
      return;
    }
    this.activePadId = padId;
    this.applyDevice(this.gamepads.controls(this.aircraft));
  }

  /**
   * Let go of the device: no pad is read any more and a console's ratchet is closed.
   *
   * This is the seam a reset (`R`), an aircraft change (`M`) and the disconnect
   * failsafe all use. Called on its own it drops the device's own state and nothing
   * else: the sticks it last set are not centred, no throttle other than the
   * device's is touched, and nothing is announced. The failsafe is `pollGamepads`' —
   * it uses this seam and then centres, closes and announces by itself, because a
   * reset is the pilot's decision and a disconnect is not.
   */
  releaseGamepads(): void {
    this.gamepads.reset();
    // Nothing is flying, so the next pad to arrive is an adoption and not a loss.
    this.activePadId = undefined;
    this.applyDevice(undefined);
  }

  /** True while a registered device is being read. */
  get gamepadActive(): boolean {
    return this.gamepads.attached;
  }

  /**
   * The text of the last disconnect announcement, or nothing once the pilot's
   * ordinary reset handling has cleared it — `R`'s `centre()` or `M`'s
   * `useAircraft()`. It survives a reattach on purpose: the HUD reads at 25 Hz, and
   * an announcement that vanished between two ticks would never be seen.
   */
  get deviceNotice(): string | undefined {
    return this.notice;
  }

  /**
   * Take over the announcement of the pilot this one replaces — the seam
   * `adoptedPilot` (`src/app/calibration.ts`) uses when a registration rebuilds the
   * pilot, and the only reason this exists.
   *
   * A rebuilt pilot is the same flight continuing, so a device lost a moment before
   * the panel opened is still lost to the HUD after it; `R`'s `centre()` and `M`'s
   * `useAircraft()` remain the only things that clear it, exactly as they were. The
   * text is never handed in here: a caller can only pass a pilot, so nobody can
   * forge an announcement the flight never made. A previous pilot with nothing to
   * announce leaves this one silent.
   */
  carryNoticeFrom(previous: Pilot): void {
    this.notice = previous.notice;
  }

  /** Apply a lever, flap, brake or switch action. The stick keys own their channels. */
  apply(action: Exclude<KeyAction, { kind: 'stick' }>): void {
    switch (action.kind) {
      case 'full-throttle':
        // Full lever travel saturates from any existing position.
        this.apply({ kind: 'throttle', delta: 1 });
        return;
      case 'throttle':
        this.keyboardThrottle = lever(this.keyboardThrottle + action.delta);
        this.settleThrottle();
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

    // The device advances by exactly the fixed step the physics is given — never by
    // the animation frame's duration and never by the pad's own timestamp — so the
    // console's ratchet reaches the same place however a frame's steps were grouped.
    // The sticks are unchanged by a step (same snapshot, same shaping); the lever is
    // what moves.
    const device = this.gamepads.step(this.aircraft, dt);
    if (device !== undefined) {
      this.deviceControls = device;
      this.settleThrottle();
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

  /**
   * Put the lever at a position, as if the pilot had moved it there.
   *
   * This is the seam a lesson uses when it places the aircraft already at its cruise power
   * (`src/app/lesson-flight.ts`, through `AppFlight.startAt`): the pilot owns the throttle on every
   * step, so a lesson that set only the flight's controls would have the lever closed again on the
   * first frame. It moves the **keyboard's own latch**, which is the whole lever when no device is
   * attached; a device that is flying keeps the throttle it is holding, because that is the arbitration
   * above and placing an aircraft is not a reason to take a lever out of the pilot's hand.
   *
   * `centre()` closes it again, which is what the lesson host's restore path already does.
   */
  setThrottle(position: number): void {
    this.keyboardThrottle = lever(position);
    this.settleThrottle();
  }

  /** Sticks centred, throttle closed, flaps up, brake released, every key and pad let go. */
  centre(): void {
    this.throttle = 0;
    this.keyboardThrottle = 0;
    // The device's own lever and ratchet are part of the switch too.
    this.releaseGamepads();
    // A reset is one of the two ordinary handlings that clear a disconnect
    // announcement; the other is an aircraft change.
    this.notice = undefined;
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

  /**
   * The disconnect failsafe (S7 — "Centrar, cortar gas y avisar"): centre the three
   * sticks, close the lever exactly, drop the lost device's controls and every key
   * that was holding a channel, and say which device went.
   *
   * The keys are cleared because the pilot's hands are still on the keyboard: without
   * this, a key that was down when the radio died would own its channel for as long
   * as it was held, which is the opposite of a failsafe. Nothing re-registers it
   * either — a repeat is the same press and no keydown follows a key that never went
   * up — so the only way back is a fresh press, which flies normally.
   *
   * This is deliberately **not** `centre()`: a failsafe must not put the flaps up,
   * release the brakes or switch the wind off of an aeroplane that is still flying.
   * Only the channels a device can move are touched.
   */
  private failsafe(padId: string): void {
    const notice = disconnectNotice(padId);
    for (const axis of STICK_AXES) {
      this.absolute[axis] = 0;
      this[axis] = 0;
    }
    this.throttleKeys.clear();
    this.stickKeys.length = 0;
    // With no device the keyboard's own latch is the whole lever, so closing the
    // lever exactly means closing that too: a notch left behind is a thrust.
    this.keyboardThrottle = 0;
    // Drops the device's controls and closes a console's ratchet, so the lever
    // cannot be resurrected by the same pad coming back.
    this.releaseGamepads();
    this.notice = notice;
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
   * Merge a device's shaped controls into this pilot: its sticks become the fallback
   * position of their channels and its lever is applied wherever the keyboard is not
   * holding one. `undefined` is "no device" — the keyboard alone, exactly as before.
   */
  private applyDevice(controls: ControlInputs | undefined): void {
    this.deviceControls = controls;
    if (controls !== undefined) {
      for (const axis of STICK_AXES) {
        this.setStick(axis, controls[axis]);
      }
    }
    this.settleThrottle();
  }

  /**
   * Re-derive the applied lever. A held throttle key owns it; otherwise the active
   * device's own lever does; with no device the keyboard's latch is the whole of it.
   */
  private settleThrottle(): void {
    const device = this.deviceControls;
    this.throttle =
      this.throttleKeys.size > 0 || device === undefined
        ? this.keyboardThrottle
        : lever(device.throttle);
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
