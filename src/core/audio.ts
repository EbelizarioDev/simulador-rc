/**
 * The airframe's voice as numbers: no Web Audio, no DOM, no clock.
 *
 * S8 asks for audio beside the visual pass — the motor from the rpm, the
 * propeller, the wind from the indicated airspeed, and relative silence in the
 * glide — and this file is the half of it a Node test can hold: hertz, levels and
 * the envelope that carries one frame's number to the next. `src/app/audio.ts`
 * turns these numbers into a Web Audio graph and does no arithmetic of its own,
 * so every claim about the sound is pinned here and nothing is pinned twice.
 *
 * **What these numbers are, and what they are not.** There is no acoustic
 * measurement of either model in this repository. The frequencies are the
 * *kinematic identities of derived data*: `designRpm` is 9 000 for the Ranger
 * (an estimate) and 8 300 for the PA-18 (750 KV x 14.8 V x the 0.75 a loaded
 * propeller takes off an outrunner, from its own data file), so a two-blade
 * propeller at 9 000 rpm passes a blade 300 times a second because that is what
 * two blades at 150 revolutions a second means — not because anyone put a
 * microphone in front of the model. The levels (`MOTOR_GAIN_AT_FULL_THROTTLE`
 * and its two siblings), the wind's filter and the envelope's time constant are
 * declared **timbre choices**, kept as named constants so that a listening
 * owner moves one number and the tests move with him.
 *
 * **The voice is three voices and one rule.** The motor and the propeller are
 * scaled by the *shaft load* — the revolutions per second the picture turns,
 * divided by the airframe's own design rate — so a closed lever is 0.000 for
 * both, which is the glide: the motor is not turning, the propeller is not
 * turning, and the only thing left is the air going past the airframe. The wind
 * is scaled by the **indicated** airspeed, the air-relative speed the HUD shows,
 * never the ground speed: an airframe parked in a gale still hears the relative
 * wind even though its ground speed is zero.
 *
 * **The derivations it does not own.** The shaft rate itself comes from
 * `propellerRevolutionsPerSecond` in `src/render/airframe.ts`, the function the
 * mesh's propeller turns by, so the picture and the sound cannot drift; this file
 * starts from the revolutions per second it is handed and never reads the
 * throttle a second time.
 */

import type { Aircraft } from './aircraft';

/**
 * The motor's tone sits on the shaft's own rotation rate: one cycle per
 * revolution. Stated as an order so a later round can move it to a harmonic
 * without any other number changing — it is a timbre choice, not a measurement.
 */
export const MOTOR_TONE_ORDER = 1;

/** The motor's level at full throttle, mixed under `MASTER_GAIN`. */
export const MOTOR_GAIN_AT_FULL_THROTTLE = 0.12;

/** The propeller blade-pass level at full throttle. */
export const PROPELLER_GAIN_AT_FULL_THROTTLE = 0.2;

/** The wind's level at, and above, `WIND_FULL_AIRSPEED_MS`. */
export const WIND_GAIN_AT_FULL_AIRSPEED = 0.24;

/**
 * The airspeed the wind's level saturates at, m/s.
 *
 * 20 m/s is 72 km/h, which is above the level speed of both airframes and near
 * what a dive reaches: the wind ramps linearly from rest to there and holds, so
 * the sound keeps rising exactly where the airframe is doing something and does
 * not run away in a dive.
 */
export const WIND_FULL_AIRSPEED_MS = 20;

/**
 * The low-pass corner the wind's noise is shaped by, Hz: a declared colour, the
 * hiss of air over an airframe rather than the top of the spectrum. A choice, not
 * a spectrum measurement.
 */
export const WIND_FILTER_HZ = 1200;

/**
 * How long each parameter takes to close about two thirds of the gap to its
 * target, seconds: a first-order envelope, so a throttle change is a spool and
 * not a step, and the sound cannot zipper.
 */
export const ENVELOPE_TIME_CONSTANT_SECONDS = 0.08;

/** The wind's noise seed. Fixed, so two runs and two builds sound identical. */
export const NOISE_SEED = 0x5eed1e;

/** What the browser's graph is told about one frame. */
export interface AudioTargets {
  /** The motor's tone, Hz. Zero when the shaft is not turning. */
  readonly motorHz: number;
  /** The motor's level, mixed under the propeller and the wind. */
  readonly motorGain: number;
  /** The propeller's blade-pass frequency, Hz: blades x shaft rate. */
  readonly propellerHz: number;
  /** The propeller's level. */
  readonly propellerGain: number;
  /** The wind's level. */
  readonly windGain: number;
}

/** A finite number, or the fallback the caller declares for a useless one. */
function finite(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

/** A number held inside a closed interval. */
function clamped(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), high);
}

/**
 * The motor's tone, Hz, from the shaft rate.
 *
 * `rpm / 60` is revolutions per second and `MOTOR_TONE_ORDER` is the harmonic the
 * tone sits on — 1, so a shaft at 9 000 rpm (150 rev/s) sounds at 150 Hz. A
 * magnitude, because the picture's rotation carries a sign and a frequency cannot.
 */
export function motorToneHz(shaftRevolutionsPerSecond: number): number {
  return Math.abs(finite(shaftRevolutionsPerSecond, 0)) * MOTOR_TONE_ORDER;
}

/**
 * The blade-pass frequency, Hz: every blade passes a point once per revolution,
 * so two blades at 150 rev/s are 300 Hz. Derived from the airframe's published
 * blade count, never written down beside it.
 */
export function bladePassHz(
  shaftRevolutionsPerSecond: number,
  blades: number,
): number {
  const count = Math.max(0, finite(blades, 0));
  return Math.abs(finite(shaftRevolutionsPerSecond, 0)) * count;
}

/**
 * One frame's target for the whole voice.
 *
 * `shaftRevolutionsPerSecond` is the picture's own number
 * (`propellerRevolutionsPerSecond`), and `airspeedMs` is the air-relative speed
 * the HUD shows. Both are magnitudes here: a sign belongs to the physics, not to
 * a sound.
 */
export function audioTargets(
  aircraft: Aircraft,
  shaftRevolutionsPerSecond: number,
  airspeedMs: number,
): AudioTargets {
  const designRevolutionsPerSecond = aircraft.thrust.designRpm / 60;
  const shaft = Math.abs(finite(shaftRevolutionsPerSecond, 0));
  // How hard the motor is working, 0..1: the picture's revolutions over the
  // airframe's own design rate. A closed lever is exactly 0, which is the glide.
  const load =
    designRevolutionsPerSecond > 0 ? clamped(shaft / designRevolutionsPerSecond, 0, 1) : 0;
  const airspeed = Math.max(0, finite(airspeedMs, 0));
  return {
    motorHz: motorToneHz(shaft),
    motorGain: MOTOR_GAIN_AT_FULL_THROTTLE * load,
    propellerHz: bladePassHz(shaft, aircraft.prop.blades),
    propellerGain: PROPELLER_GAIN_AT_FULL_THROTTLE * load,
    windGain:
      WIND_GAIN_AT_FULL_AIRSPEED * clamped(airspeed / WIND_FULL_AIRSPEED_MS, 0, 1),
  };
}

/**
 * One parameter's value after `dtSeconds`, one first-order step toward `target`.
 *
 * `alpha = 1 - exp(-dt / tau)`, so the envelope depends on **elapsed time and not
 * on the frame rate**: sixty frames of 1/60 s and thirty of 1/30 s land on the
 * same number, which is what stops a pitch that follows the throttle from
 * changing with the monitor. No time at all is no movement, a target that is not
 * a number is no movement, and a time constant of zero is a jump — each stated
 * here so the adapter can pass a stalled frame's time straight in.
 */
export function smoothParameter(
  current: number,
  target: number,
  dtSeconds: number,
  timeConstantSeconds: number = ENVELOPE_TIME_CONSTANT_SECONDS,
): number {
  if (!Number.isFinite(target)) {
    return Number.isFinite(current) ? current : 0;
  }
  if (!Number.isFinite(current)) {
    return target;
  }
  if (!(dtSeconds > 0)) {
    return current;
  }
  if (!(timeConstantSeconds > 0)) {
    return target;
  }
  return current + (target - current) * (1 - Math.exp(-dtSeconds / timeConstantSeconds));
}

/**
 * A deterministic noise source in [-1, 1): xorshift32, seeded once.
 *
 * The wind is noise, and noise that cannot be reproduced is noise a test cannot
 * hear; a seeded generator means two runs, two builds and two machines get the
 * same wind, the same way `atmosphere.ts` gets the same gusts from a seeded
 * sinusoid sum. Not `Math.random`, which is also refused under `src/render/`.
 */
export function createNoiseSource(seed: number): () => number {
  // A zero state is the one state xorshift cannot leave, so it is replaced.
  let state = (Math.floor(finite(seed, 0)) >>> 0) || 0x9e3779b9;
  return () => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 0x80000000 - 1;
  };
}

/** Fill a buffer with the seeded sequence, in place, and hand it back. */
export function fillNoise(seed: number, target: Float32Array): Float32Array {
  const next = createNoiseSource(seed);
  for (let index = 0; index < target.length; index += 1) {
    target[index] = next();
  }
  return target;
}
