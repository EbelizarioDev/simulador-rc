/**
 * The channel model: normalized device channels in, the core's control
 * conventions out.
 *
 * This is the layer between a device — a radio's own sticks and throttle axis, or
 * a console controller whose throttle is a **virtual ratchet** — and the flight
 * core's `ControlInputs`. It is pure: no DOM, no Gamepad API, no wall clock. The
 * only time it is ever given is the `dtSeconds` a caller injects, so a recorded
 * report stream and a live pad produce the same outputs for the same inputs
 * (S8). Device discovery, axis assignment, inversion, endpoints and calibration
 * are *not* here; they belong to the adapters and to the calibration screen
 * (`docs/plan.md` §2, M3), so this module never guesses which physical axis is
 * which.
 *
 * ## Shaping order, stated once
 *
 * Every stick axis is shaped in this exact order (pinned by
 * `tests/io/channels.test.ts`, "shaping order"):
 *
 * 1. **Clamp** the raw normalized value into -1..+1. A value the model cannot
 *    read (NaN, either infinity) is **centred**, because a broken axis is not a
 *    full deflection; the core does the same to its own stick at use
 *    (`src/core/forces.ts`).
 * 2. **Expo**, `y = (1 - expo) x + expo x^3`, the standard signed cubic. It is
 *    applied to the pilot's stick, so its zero, its sign and both endpoints are
 *    preserved before any rate scaling bends the curve's scale.
 * 3. **Dual rate**, the airframe's published throw ratio for the selected rate
 *    (`low`/`high`). It scales the whole expo-shaped curve without changing its
 *    shape.
 * 4. **Trim**, an offset in the surface's own sign, held inside the declared
 *    +-20 % of full travel. Trim is a surface offset on top of the shaped stick,
 *    the way a transmitter's trim tab works, so it is added after the curve.
 * 5. **Clamp** the sum back into -1..+1, the contract the core accepts.
 *
 * The throttle is *not* expo-shaped, dual-rated or trimmed: it is a lever, and a
 * lever is linear. A radio's physical throttle axis maps **directly**; a
 * console's throttle is the ratchet below (S6).
 *
 * ## Dual rate and the core's full scale
 *
 * `ControlInputs` are normalized and the core multiplies each stick by the
 * airframe's **flown** throw (`flownDeflectionRad`, from `control.flownRate`), so
 * the channel model's +-1 *is* that flown throw. The default dual-rate state is
 * therefore the airframe's own `flownRate` per axis — repository evidence pins it
 * (`control.flownRate`: the owner flies the aileron and elevator at low rate and
 * the rudder at high rate) — and the default state's factor is exactly 1, which
 * preserves today's full-throw behaviour bit for bit.
 *
 * Every other rate is the ratio of the **deflected angles** the core derives
 * (`deflectionRad(rate) / flownDeflectionRad`), not of the millimetres: the core
 * flies angles, and `asin` is not linear, so 15 mm over 10 mm is not the ratio the
 * surfaces see. A rate *lower* than the flown one is fully reachable (the rudder's
 * low rate is 0.7977 of its flown high rate, say). A rate *higher* than the flown
 * one is steeper below full stick and then meets the core's ceiling, because an
 * unchanged core cannot be asked for more than the flown throw through a +-1
 * channel: the published ratio still governs the curve, and the saturation is
 * stated here rather than hidden. Handing the core a throw *selector* is the
 * adapter's contract to widen (T3), not this module's.
 *
 * ## The console throttle ratchet
 *
 * A console has no throttle lever, only a spring-loaded stick, so it gets a
 * **ratchet**: the stick's vertical deflection moves the held throttle at
 * `RATCHET_RATE_PER_SECOND` and the value **stays** when the stick returns to
 * centre (S6). +1 raises and -1 lowers, and the ratchet itself never leaves 0..1.
 * Injected `dtSeconds` is the only time source.
 *
 * Declared, reversible choices, because the specification does not name them:
 *
 * - **The rate is 1.0 of full throttle per second**, so a full-deflection push
 *   sweeps the lever from closed to open in one second. That is the speed the
 *   keyboard's held throttle key already gives (`THROTTLE_NOTCH 0.05` x
 *   `REPEAT_PER_SECOND 20` in `src/app/input.ts`), so the two input paths do not
 *   teach two different throttle feels.
 * - **There is no deadzone.** The specification says the value holds when the
 *   stick returns to centre, and exactly centre (`0`) does hold with no drift;
 *   smoothing a real stick's jitter is calibration work (T5), not a silent fudge
 *   here.
 * - **A stick or delta the ratchet cannot read is rejected**: a non-finite stick
 *   and any non-positive or non-finite `dtSeconds` step nothing, so a bad frame
 *   cannot corrupt the held throttle. That is deliberately different from the
 *   stateless sticks, which centre.
 */

import {
  deflectionRad,
  flownDeflectionRad,
  type Aircraft,
  type ControlChannel,
  type ControlRate,
} from '../core/aircraft';
import type { ControlInputs } from '../core/forces';

/** The three surfaces the pilot deflects with a stick, in the core's names. */
export type StickAxis = ControlChannel;

/** The two rates every airframe publishes throws for. */
export type DualRate = ControlRate;

/**
 * Expo the shaping starts at: the owner's declared 30 % (S5). It is an explicit,
 * adjustable initial value, not a measured aircraft constant.
 */
export const EXPO_INITIAL = 0.3;

/**
 * The trim authority: +-20 % of full travel, the owner's declared initial value
 * (S5). A larger request is held at the limit rather than handed to the core.
 */
export const TRIM_LIMIT = 0.2;

/**
 * Throttle travel per second at full console-stick deflection. One full sweep per
 * second matches the keyboard's held throttle key; see the docblock above.
 */
export const RATCHET_RATE_PER_SECOND = 1;

/**
 * Per-axis shaping setup. Every field is optional and each defaults to the
 * declared initial value: expo 30 %, no trim, and the airframe's flown rate.
 */
export interface ChannelSetup {
  /** Expo fraction, 0 = linear, 1 = pure cube. Out-of-range values are clamped. */
  readonly expo?: number;
  /** Surface trim per axis, as a fraction of full travel, held inside +-20 %. */
  readonly trim?: Partial<Record<StickAxis, number>>;
  /** Dual rate per axis; an axis with none flies the airframe's flown rate. */
  readonly rate?: Partial<Record<StickAxis, DualRate>>;
}

/** A radio's channels: three stick axes and the **physical** throttle axis. */
export interface RadioChannels {
  readonly aileron: number;
  readonly elevator: number;
  readonly rudder: number;
  /** Physical throttle axis, 0 = closed .. 1 = open. */
  readonly throttle: number;
}

/** A console's channels: three stick axes and the spring-loaded throttle stick. */
export interface ConsoleChannels {
  readonly aileron: number;
  readonly elevator: number;
  readonly rudder: number;
  /** Vertical throttle stick: +1 raises the ratchet, -1 lowers it, 0 holds. */
  readonly throttleStick: number;
}

/** Hold a normalized stick inside -1..+1, centring one that cannot be read. */
function clampStick(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(-1, value));
}

/** Hold the throttle inside 0..1, closing one that cannot be read. */
function clampThrottle(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

/** Hold a fraction inside 0..1, falling back to the given default. */
function clampFraction(value: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(1, Math.max(0, value));
}

/** The trim one axis asks for, in core signs, held inside +-`TRIM_LIMIT`. */
function trimFor(setup: ChannelSetup, axis: StickAxis): number {
  const requested = setup.trim?.[axis];
  if (requested === undefined || !Number.isFinite(requested)) {
    return 0;
  }
  return Math.min(TRIM_LIMIT, Math.max(-TRIM_LIMIT, requested));
}

/**
 * The standard signed expo curve `y = (1 - expo) x + expo x^3`, applied to a stick
 * already clamped into -1..+1.
 *
 * The curve keeps the endpoints (`0` becomes `0`, `+-1` stays `+-1`), keeps the
 * sign, and is monotone for every expo in 0..1: 30 % gives a softer stick around
 * centre and the same full travel at the stops. `expo` itself is held in 0..1,
 * and a value it cannot read falls back to `EXPO_INITIAL`, so a bad setting can
 * never invert the stick.
 */
export function applyExpo(stick: number, expo: number = EXPO_INITIAL): number {
  const x = clampStick(stick);
  const curve = clampFraction(expo, EXPO_INITIAL);
  return (1 - curve) * x + curve * x * x * x;
}

/**
 * The dual-rate factor for one axis and rate: the selected rate's deflected angle
 * over the airframe's **flown** throw's. It is exactly 1 at the flown rate, which
 * is what keeps today's full-throw behaviour the default; see the docblock for why
 * the angle ratio, not the millimetre ratio, is the honest one, and why a rate
 * higher than the flown one eventually meets the core's ceiling.
 *
 * A rate string the airframe does not declare falls back to the flown rate, so a
 * typo flies the aeroplane rather than an unrequested rate.
 */
export function dualRateFactor(
  aircraft: Aircraft,
  axis: StickAxis,
  rate: DualRate,
): number {
  const flown = flownDeflectionRad(aircraft, axis);
  if (!(flown > 0)) {
    return 1;
  }
  const selected =
    rate === 'low' || rate === 'high' ? deflectionRad(aircraft, axis, rate) : flown;
  return selected / flown;
}

/**
 * One stick axis, shaped: clamp, expo, dual rate, trim, clamp. This is the only
 * place the order lives, so a caller cannot shape a channel in a different one.
 */
export function shapeStick(
  aircraft: Aircraft,
  axis: StickAxis,
  raw: number,
  setup: ChannelSetup = {},
): number {
  const rate = setup.rate?.[axis] ?? aircraft.control.flownRate[axis];
  const shaped = applyExpo(raw, setup.expo) * dualRateFactor(aircraft, axis, rate);
  return Math.min(1, Math.max(-1, shaped + trimFor(setup, axis)));
}

/**
 * The core's controls from a **radio**: sticks shaped as above, and the physical
 * throttle axis passed straight through, clamped to 0..1 (S6 — "radio directa").
 *
 * No flap lever is returned: the stick-and-throttle channel model does not own
 * the flaps, and omitting the optional field leaves whoever does own them
 * (`src/app/input.ts`'s lever) in charge of it.
 */
export function radioControlInputs(
  aircraft: Aircraft,
  channels: RadioChannels,
  setup: ChannelSetup = {},
): ControlInputs {
  return {
    aileron: shapeStick(aircraft, 'aileron', channels.aileron, setup),
    elevator: shapeStick(aircraft, 'elevator', channels.elevator, setup),
    rudder: shapeStick(aircraft, 'rudder', channels.rudder, setup),
    throttle: clampThrottle(channels.throttle),
  };
}

/**
 * The console's virtual throttle: a held value that stick motion ratchets up and
 * down and that **holds exactly** when the stick returns to centre (S6). The
 * injected `dtSeconds` is the only time source; there is no timer and no clock in
 * here.
 *
 * A step the ratchet cannot read changes nothing. That is a deliberate rejection
 * rather than a clamp-to-centre: a `NaN` delta must not move a lever the aeroplane
 * is flying on.
 */
export class ThrottleRatchet {
  private held: number;

  constructor(initial = 0) {
    this.held = clampThrottle(initial);
  }

  /** The throttle the core would be handed right now. */
  get throttle(): number {
    return this.held;
  }

  /**
   * One step of held time: move by `stick * RATCHET_RATE_PER_SECOND * dtSeconds`,
   * held inside 0..1. Returns the new held value.
   */
  update(stick: number, dtSeconds: number): number {
    if (!Number.isFinite(stick) || !Number.isFinite(dtSeconds) || dtSeconds <= 0) {
      return this.held;
    }
    this.held = clampThrottle(
      this.held + clampStick(stick) * RATCHET_RATE_PER_SECOND * dtSeconds,
    );
    return this.held;
  }

  /**
   * Put the lever at a known position: the stop a disconnect or a reset needs
   * (S7's "cortar gas"), and the seed a recorded stream needs. A value it cannot
   * read closes the throttle.
   */
  reset(initial = 0): void {
    this.held = clampThrottle(initial);
  }
}

/**
 * The core's controls from a **console**: the ratchet takes one step of the
 * injected delta, and the three sticks are shaped exactly as a radio's are.
 *
 * The sticks are still shaped when the throttle stick is rejected: one bad
 * channel must not freeze the aeroplane's roll and pitch as well.
 */
export function consoleControlInputs(
  aircraft: Aircraft,
  ratchet: ThrottleRatchet,
  channels: ConsoleChannels,
  dtSeconds: number,
  setup: ChannelSetup = {},
): ControlInputs {
  const throttle = ratchet.update(channels.throttleStick, dtSeconds);
  return {
    aileron: shapeStick(aircraft, 'aileron', channels.aileron, setup),
    elevator: shapeStick(aircraft, 'elevator', channels.elevator, setup),
    rudder: shapeStick(aircraft, 'rudder', channels.rudder, setup),
    throttle,
  };
}
