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
 * **The wind is also heard from wherever the camera is listening.** S8 asks for
 * the wind to stay present in the following view and to be reduced in the
 * lateral/ground-pilot view, and the honest way to say that is one rule about the
 * listener's actual distance from the model — not a per-view gain table, which would
 * be an effects dial wearing a viewpoint's name. `windListenerGain` is that rule: the
 * inverse of the distance, held at 1 from the chase camera's own station outwards
 * down to a declared floor at the fixed side view's declared standoff, and finite
 * for a distance that is not one. The lateral standoff is 8 m where the side camera
 * actually sits 21.6 m from an aircraft on the strip, so the ground observer hears
 * the floor (0.32) and the following view hears 1; the cockpit camera sits at the
 * model and therefore hears 1 as well. The following view's distance is its
 * placement's own station rather than its smoothed camera position, so a camera lag
 * — a picture decision — cannot move the wind the owner accepted. Multiplying that
 * gain into the wind and into nothing else is the whole of the change: a closed
 * throttle is still exactly silent in the glide, whatever the camera is doing.
 *
 * **The two references are numbers this file owns.** `src/core/audio.ts` may not
 * import the renderer — the core is testable without three, and a camera module is
 * not a flight derivation — so the two distances are declared here, each beside the
 * name of the constant it mirrors in `src/render/cameras.ts`, and
 * `tests/render/audio.test.ts` is where they are held to it. Two numbers, pinned
 * from outside, rather than an import that would put three in the core's graph.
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
 * How far behind the model the chase camera stands, metres: `CHASE_BACK_M` in
 * `src/render/cameras.ts`, repeated here because the core may not import the
 * renderer. `tests/render/audio.test.ts` holds the two to each other.
 */
const WIND_LISTENER_NEAR_BACK_M = 2.4;

/**
 * How far above it, metres: `CHASE_UP_M` in `src/render/cameras.ts`, for the same
 * reason and under the same pin.
 */
const WIND_LISTENER_NEAR_UP_M = 0.9;

/**
 * The listener's distance at which the wind is at full level, metres: the chase
 * camera's own standoff, `hypot(CHASE_BACK_M, CHASE_UP_M)` = 2.5632 m.
 *
 * It is the view the owner accepted as right, measured rather than assumed: the
 * chase camera sits behind and above, so the distance from the model is the
 * hypotenuse of the two published offsets. Nearer than this the gain stays at 1,
 * which is what makes the cockpit camera full wind — its listener is *at* the model.
 */
export const WIND_LISTENER_NEAR_M = Math.hypot(WIND_LISTENER_NEAR_BACK_M, WIND_LISTENER_NEAR_UP_M);

/**
 * The listener's distance at which the wind reaches its floor, metres: the fixed
 * side view's declared lateral standoff from the strip's centreline,
 * `SIDE_VIEW_POSITION[2]` in `src/render/cameras.ts`.
 *
 * The side view is the external ground observer: a person standing beside the strip
 * watching an aeroplane, not somebody sitting in it. Eight metres is the view's own
 * declared distance sideways, so the floor is reached there and held beyond it.
 */
export const WIND_LISTENER_FAR_M = 8;

/**
 * The quietest the wind gets, as a gain: the level at `WIND_LISTENER_FAR_M`, which
 * is `near / far` = 0.3204 — the inverse-distance law evaluated at the far
 * reference, so the two statements are one number instead of two.
 *
 * Not zero, and not a per-view pick: the ground observer still hears the air, at
 * about a third of the chase view's level, which is what the owner's "too loud from
 * the side" and S8's "reduced" both describe.
 */
export const WIND_LISTENER_GAIN_FLOOR = WIND_LISTENER_NEAR_M / WIND_LISTENER_FAR_M;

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
 * The relative tolerance, as a fraction of the distance, inside which the wind's
 * plateau is taken to be reached **exactly**.
 *
 * A station measured against an aircraft hundreds of metres above the strip comes
 * back a few ulps off the reference — 2.5632011235952593 m for a 2.563201123595259 m
 * standoff — and without this the gain there reads 0.9999999999999979: a difference
 * no ear has, but "full wind" is a level and not a number within a rounding error of
 * one. 1e-9 of the distance is a nanometre at the near reference, well above the
 * float noise at any coordinate this scene uses and far below anything audible, so
 * the plateau is a plateau at every altitude instead of a rounding question.
 */
export const WIND_LISTENER_PLATEAU_TOLERANCE = 1e-9;

/**
 * The wind's level multiplier for a listener `distanceM` from the model.
 *
 * One rule, no table: `near / max(distance, near)` held inside
 * [`WIND_LISTENER_GAIN_FLOOR`, 1]. That is 1 from the chase camera's standoff
 * inwards (a listener at the model, like the cockpit camera, hears everything),
 * the inverse of the distance outwards, and the declared floor from the side view's
 * standoff onwards — so "the following view is right and the side view is too loud"
 * is one arithmetic statement and the free view's own zoom is heard as the distance
 * it is.
 *
 * A distance that is not a number is a listener the page could not place, and it is
 * taken to be at the model: full wind, which is the mix that existed before this
 * rule, rather than a cockpit that goes silent because a camera returned `NaN`. A
 * negative distance is the same statement — there is no behind-the-model — and an
 * infinite one falls to the floor on its own, because it *is* far away.
 */
export function windListenerGain(distanceM: number): number {
  const distance = Number.isNaN(distanceM) ? 0 : distanceM;
  const attenuation = WIND_LISTENER_NEAR_M / Math.max(distance, WIND_LISTENER_NEAR_M);
  if (attenuation >= 1 - WIND_LISTENER_PLATEAU_TOLERANCE) {
    return 1;
  }
  return clamped(attenuation, WIND_LISTENER_GAIN_FLOOR, 1);
}

/**
 * One frame's target for the whole voice.
 *
 * `shaftRevolutionsPerSecond` is the picture's own number
 * (`propellerRevolutionsPerSecond`), `airspeedMs` is the air-relative speed the HUD
 * shows, and `listenerDistanceM` is how far the camera — the listener — sits from
 * the model this frame. Both speeds are magnitudes here: a sign belongs to the
 * physics, not to a sound. The distance is required rather than optional, because an
 * optional one would silently keep the full wind in every view, which is exactly the
 * behaviour this parameter exists to end.
 */
export function audioTargets(
  aircraft: Aircraft,
  shaftRevolutionsPerSecond: number,
  airspeedMs: number,
  listenerDistanceM: number,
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
    // The airspeed sets the level and the listening point attenuates it; zero IAS
    // is zero wind at any distance, because the first factor is the air.
    windGain:
      WIND_GAIN_AT_FULL_AIRSPEED *
      clamped(airspeed / WIND_FULL_AIRSPEED_MS, 0, 1) *
      windListenerGain(listenerDistanceM),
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
