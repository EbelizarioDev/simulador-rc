/**
 * The airframe's sound, as numbers.
 *
 * S8 asks for audio synthesised in code: the motor's pitch from the rpm, the
 * propeller's blade pass, the wind from the indicated airspeed, and relative
 * silence in the glide. None of that can be judged by ear in Node, so every
 * quantity this file pins is the one the browser's audio graph is handed: a
 * frequency in hertz, a gain, or the envelope that moves between two frames.
 *
 * **What is and is not a measurement.** There is no audio measurement of the
 * owner's models anywhere in this repository, and `designRpm` itself is derived
 * data (the Ranger's 9 000 rpm is an estimate, the Cub's 8 300 rpm is
 * KV x volts x 0.75), so the frequencies below are *kinematic identities of that
 * derived data*, not a recording: a two-blade propeller at 9 000 rpm passes a
 * blade 300 times a second because that is what two blades at 150 revolutions a
 * second do. The levels and the wind's filter are declared timbre choices, and
 * the tests name them as such rather than implying a measured spectrum.
 */

import { describe, expect, it } from 'vitest';

import {
  ENVELOPE_TIME_CONSTANT_SECONDS,
  MOTOR_GAIN_AT_FULL_THROTTLE,
  MOTOR_TONE_ORDER,
  PROPELLER_GAIN_AT_FULL_THROTTLE,
  WIND_FILTER_HZ,
  WIND_FULL_AIRSPEED_MS,
  WIND_GAIN_AT_FULL_AIRSPEED,
  WIND_LISTENER_FAR_M,
  WIND_LISTENER_GAIN_FLOOR,
  WIND_LISTENER_NEAR_M,
  WIND_LISTENER_PLATEAU_TOLERANCE,
  audioTargets,
  bladePassHz,
  createNoiseSource,
  fillNoise,
  motorToneHz,
  smoothParameter,
  windListenerGain,
} from '../../src/core/audio';
import type { Aircraft } from '../../src/core/aircraft';
import { aircraftById } from '../../src/data/aircraft/registry';
import { AIRCRAFT } from '../../src/app/flight';

/** The owner's second airframe, so nothing below is the Ranger's number twice. */
const PA18 = aircraftById('pa18-super-cub-1700').aircraft;

/** Revolutions per second at full throttle, the number the picture rotates at. */
function designRps(aircraft: Aircraft): number {
  return aircraft.thrust.designRpm / 60;
}

describe('the motor and the propeller, from the rpm', () => {
  it('puts the motor at the shaft rate and the blade pass at blades x shaft', () => {
    // The kinematic identity, stated once: one revolution is one motor cycle and
    // two blades pass a point in that same revolution.
    expect(MOTOR_TONE_ORDER).toBe(1);
    expect(motorToneHz(150)).toBe(150);
    expect(bladePassHz(150, 2)).toBe(300);
    expect(motorToneHz(0)).toBe(0);
    expect(bladePassHz(0, 2)).toBe(0);
  });

  it('pins both aircraft at full throttle, from their own data files', () => {
    // Ranger V2 1220: "designRpm": 9000, "blades": 2.
    expect(AIRCRAFT.thrust.designRpm).toBe(9000);
    expect(AIRCRAFT.prop.blades).toBe(2);
    expect(designRps(AIRCRAFT)).toBe(150);
    expect(motorToneHz(designRps(AIRCRAFT))).toBe(150);
    expect(bladePassHz(designRps(AIRCRAFT), AIRCRAFT.prop.blades)).toBe(300);

    // PA-18 Super Cub 1700: "designRpm": 8300, "blades": 2.
    expect(PA18.thrust.designRpm).toBe(8300);
    expect(PA18.prop.blades).toBe(2);
    expect(designRps(PA18)).toBeCloseTo(138.33333333333334, 12);
    expect(motorToneHz(designRps(PA18))).toBeCloseTo(138.33333333333334, 12);
    expect(bladePassHz(designRps(PA18), PA18.prop.blades)).toBeCloseTo(276.6666666666667, 12);
  });

  it('follows the throttle, and both aircraft with it', () => {
    for (const aircraft of [AIRCRAFT, PA18]) {
      const rps = designRps(aircraft);
      for (const throttle of [0.25, 0.5, 0.75]) {
        expect(motorToneHz(rps * throttle)).toBeCloseTo(rps * throttle, 12);
        expect(bladePassHz(rps * throttle, aircraft.prop.blades)).toBeCloseTo(
          aircraft.prop.blades * rps * throttle,
          12,
        );
      }
    }
  });
});

describe('the levels a frame is handed', () => {
  it('rises from nothing to the declared maximum with the throttle', () => {
    for (const aircraft of [AIRCRAFT, PA18]) {
      const full = audioTargets(aircraft, designRps(aircraft), 0, 0);
      expect(full.motorGain).toBeCloseTo(MOTOR_GAIN_AT_FULL_THROTTLE, 12);
      expect(full.propellerGain).toBeCloseTo(PROPELLER_GAIN_AT_FULL_THROTTLE, 12);
      expect(full.motorHz).toBeCloseTo(designRps(aircraft), 12);
      expect(full.propellerHz).toBeCloseTo(aircraft.prop.blades * designRps(aircraft), 12);

      const half = audioTargets(aircraft, designRps(aircraft) / 2, 0, 0);
      expect(half.motorGain).toBeCloseTo(MOTOR_GAIN_AT_FULL_THROTTLE / 2, 12);
      expect(half.propellerGain).toBeCloseTo(PROPELLER_GAIN_AT_FULL_THROTTLE / 2, 12);
      expect(half.motorHz).toBeCloseTo(designRps(aircraft) / 2, 12);
    }
  });

  it('is silent on the motor and the propeller in a closed-throttle glide', () => {
    // The glide: the lever shut, the airframe flying. Nothing is turning, so
    // neither voice makes a sound — and the wind, which does not depend on the
    // motor, is still there. This is S8's "relative silence in gliding flight".
    for (const aircraft of [AIRCRAFT, PA18]) {
      // The listener at the chase camera's own standoff: the view the owner
      // accepted, and the one the glide is quoted in.
      const glide = audioTargets(aircraft, 0, 12, WIND_LISTENER_NEAR_M);
      expect(glide.motorHz).toBe(0);
      expect(glide.propellerHz).toBe(0);
      expect(glide.motorGain).toBe(0);
      expect(glide.propellerGain).toBe(0);
      expect(glide.windGain).toBeGreaterThan(0);
    }
  });

  it('crosses no threshold the airframe does not declare', () => {
    // The pitch is read off the airframe, so a Cub data file edited in one place
    // moves the sound with it instead of leaving a Ranger frequency behind.
    const variant: Aircraft = {
      ...PA18,
      thrust: { ...PA18.thrust, designRpm: 9000 },
      prop: { ...PA18.prop, blades: 3 },
    };
    const target = audioTargets(variant, 150, 0, 0);
    expect(target.motorHz).toBe(150);
    expect(target.propellerHz).toBe(450);
  });

  it('holds a useless frame at silence instead of throwing it at the graph', () => {
    const target = audioTargets(AIRCRAFT, Number.NaN, Number.NaN, Number.NaN);
    expect(target.motorHz).toBe(0);
    expect(target.propellerHz).toBe(0);
    expect(target.motorGain).toBe(0);
    expect(target.propellerGain).toBe(0);
    expect(target.windGain).toBe(0);
  });
});

describe('the wind, from the indicated airspeed', () => {
  it('is silent at rest and never louder than the declared maximum', () => {
    expect(audioTargets(AIRCRAFT, 0, 0, 0).windGain).toBe(0);
    expect(WIND_FULL_AIRSPEED_MS).toBe(20);
    expect(audioTargets(AIRCRAFT, 0, WIND_FULL_AIRSPEED_MS, 0).windGain).toBeCloseTo(
      WIND_GAIN_AT_FULL_AIRSPEED,
      12,
    );
    expect(audioTargets(AIRCRAFT, 0, 100, 0).windGain).toBeCloseTo(
      WIND_GAIN_AT_FULL_AIRSPEED,
      12,
    );
  });

  it('rises with the airspeed, strictly, up to the speed it saturates at', () => {
    let previous = audioTargets(AIRCRAFT, 0, 0, 0).windGain;
    expect(previous).toBe(0);
    for (let airspeed = 0.5; airspeed <= WIND_FULL_AIRSPEED_MS; airspeed += 0.5) {
      const gain = audioTargets(AIRCRAFT, 0, airspeed, 0).windGain;
      expect(gain).toBeGreaterThan(previous);
      previous = gain;
    }
    // Past the declared speed it holds, and it never falls back.
    for (let airspeed = WIND_FULL_AIRSPEED_MS + 1; airspeed <= 60; airspeed += 1) {
      expect(audioTargets(AIRCRAFT, 0, airspeed, 0).windGain).toBeCloseTo(previous, 12);
    }
    // Half the declared speed is half the level: the ramp is linear, declared once.
    expect(audioTargets(AIRCRAFT, 0, WIND_FULL_AIRSPEED_MS / 2, 0).windGain).toBeCloseTo(
      WIND_GAIN_AT_FULL_AIRSPEED / 2,
      12,
    );
  });

  it('does not care which aircraft is flying, because it is the air, not the airframe', () => {
    for (const airspeed of [0, 3, 11, 25]) {
      expect(audioTargets(PA18, 0, airspeed, WIND_LISTENER_NEAR_M).windGain).toBeCloseTo(
        audioTargets(AIRCRAFT, 0, airspeed, WIND_LISTENER_NEAR_M).windGain,
        12,
      );
    }
  });

  it('declares the wind\'s own colour as a constant the adapter reads', () => {
    expect(WIND_FILTER_HZ).toBeGreaterThan(0);
    expect(WIND_FILTER_HZ).toBeLessThan(8000);
  });
});

/**
 * S8's second sentence: the wind's loudness follows the camera's listening point.
 *
 * The rule is one derivation and no table: the gain is the inverse of the distance
 * to the model between two declared references — the chase camera's own standoff,
 * where it is exactly 1, and the fixed side view's declared lateral standoff, where
 * it reaches its declared floor. There is no per-view gain anywhere, because a table
 * would be an effects dial and this is geometry.
 */
describe('the wind, from where the camera listens', () => {
  it('is at full level at the chase camera\'s own standoff, and no louder nearer', () => {
    // hypot(CHASE_BACK_M, CHASE_UP_M) = hypot(2.4, 0.9). `src/core/audio.ts` may
    // not import the renderer, so `tests/render/audio.test.ts` pins these two
    // numbers against `src/render/cameras.ts` — this is the same number once.
    expect(WIND_LISTENER_NEAR_M).toBeCloseTo(Math.hypot(2.4, 0.9), 12);
    expect(WIND_LISTENER_NEAR_M).toBeCloseTo(2.563201123595259, 12);
    expect(windListenerGain(WIND_LISTENER_NEAR_M)).toBe(1);
    // Anything at or nearer than that reference is the reference: the cockpit
    // camera sits *at* the model, so a listener there hears the full wind.
    for (const distance of [0, 0.2, 1, 2, WIND_LISTENER_NEAR_M]) {
      expect(windListenerGain(distance)).toBe(1);
    }
    // A station measured back at that reference is a sum of floats and lands a few
    // ulps beyond it; the plateau is a level, so it is exactly 1 there and a real
    // step past it is still attenuated. The tolerance is declared, not discovered.
    expect(WIND_LISTENER_PLATEAU_TOLERANCE).toBe(1e-9);
    expect(windListenerGain(WIND_LISTENER_NEAR_M * (1 + 1e-10))).toBe(1);
    expect(windListenerGain(WIND_LISTENER_NEAR_M * 1.001)).toBeLessThan(1);
    expect(windListenerGain(WIND_LISTENER_NEAR_M * 1.001)).toBeCloseTo(1 / 1.001, 12);
  });

  it('reaches its declared floor at the side view\'s declared lateral standoff', () => {
    // 8 m: the fixed side camera's standoff from the strip's centreline, declared
    // in `src/render/cameras.ts` and pinned against this number in
    // `tests/render/audio.test.ts`.
    expect(WIND_LISTENER_FAR_M).toBe(8);
    expect(WIND_LISTENER_GAIN_FLOOR).toBeCloseTo(WIND_LISTENER_NEAR_M / WIND_LISTENER_FAR_M, 12);
    expect(WIND_LISTENER_GAIN_FLOOR).toBeCloseTo(0.3204001404494074, 12);
    expect(WIND_LISTENER_GAIN_FLOOR).toBeCloseTo(0.32, 2);
    expect(windListenerGain(WIND_LISTENER_FAR_M)).toBeCloseTo(WIND_LISTENER_GAIN_FLOOR, 12);
    // Past the reference it holds rather than going to nothing: the floor is the
    // declared mix for the ground observer, not an asymptote the ear chases.
    for (const distance of [9, 21.574058496258882, 100, 1000]) {
      expect(windListenerGain(distance)).toBeCloseTo(WIND_LISTENER_GAIN_FLOOR, 12);
    }
  });

  it('falls monotonically with the distance, strictly between the two references', () => {
    let previous = windListenerGain(0);
    expect(previous).toBe(1);
    for (let distance = 0.05; distance <= 40; distance += 0.05) {
      const gain = windListenerGain(distance);
      expect(gain).toBeLessThanOrEqual(previous);
      if (distance > WIND_LISTENER_NEAR_M && distance <= WIND_LISTENER_FAR_M) {
        expect(gain).toBeLessThan(previous);
      }
      previous = gain;
    }
    expect(previous).toBeCloseTo(WIND_LISTENER_GAIN_FLOOR, 12);
    // The law is inverse distance and it is stated, not fitted: twice the near
    // reference is half the gain, until the floor holds it.
    expect(windListenerGain(2 * WIND_LISTENER_NEAR_M)).toBeCloseTo(0.5, 12);
    expect(windListenerGain(2 * WIND_LISTENER_FAR_M)).toBeCloseTo(WIND_LISTENER_GAIN_FLOOR, 12);
  });

  it('stays finite and inside its own range for a distance that is not one', () => {
    for (const distance of [
      Number.NaN,
      -0,
      -3,
      Number.NEGATIVE_INFINITY,
      Number.POSITIVE_INFINITY,
    ]) {
      const gain = windListenerGain(distance);
      expect(Number.isFinite(gain)).toBe(true);
      expect(gain).toBeGreaterThanOrEqual(WIND_LISTENER_GAIN_FLOOR - 1e-15);
      expect(gain).toBeLessThanOrEqual(1);
    }
    // A listener the page cannot place is taken to be at the model — the full
    // wind, which is the mix that existed before this rule, and never a silent
    // cockpit by accident. A negative distance cannot be behind the model, so it
    // is the same statement.
    expect(windListenerGain(Number.NaN)).toBe(1);
    expect(windListenerGain(-3)).toBe(1);
    expect(windListenerGain(Number.NEGATIVE_INFINITY)).toBe(1);
    // An infinite distance has no such excuse and falls to the floor.
    expect(windListenerGain(Number.POSITIVE_INFINITY)).toBe(WIND_LISTENER_GAIN_FLOOR);
  });

  it('attenuates only the wind, and leaves zero IAS at zero at any distance', () => {
    for (const aircraft of [AIRCRAFT, PA18]) {
      expect(
        audioTargets(aircraft, 0, WIND_FULL_AIRSPEED_MS, WIND_LISTENER_FAR_M).windGain,
      ).toBeCloseTo(WIND_GAIN_AT_FULL_AIRSPEED * WIND_LISTENER_GAIN_FLOOR, 12);
      // Zero IAS is silence from the air wherever the camera stands.
      for (const distance of [0, WIND_LISTENER_NEAR_M, WIND_LISTENER_FAR_M, 500, Number.NaN]) {
        expect(audioTargets(aircraft, 0, 0, distance).windGain).toBe(0);
      }
      // The motor and the propeller do not know where the camera is.
      const shaft = designRps(aircraft) / 2;
      const chase = audioTargets(aircraft, shaft, 12, 0);
      const side = audioTargets(aircraft, shaft, 12, WIND_LISTENER_FAR_M);
      expect(side.motorGain).toBe(chase.motorGain);
      expect(side.propellerGain).toBe(chase.propellerGain);
      expect(side.motorHz).toBe(chase.motorHz);
      expect(side.propellerHz).toBe(chase.propellerHz);
      expect(side.windGain).toBeLessThan(chase.windGain);
      expect(side.windGain).toBeCloseTo(chase.windGain * WIND_LISTENER_GAIN_FLOOR, 12);
    }
  });

  it('keeps the glide audible from the side view, with the motor still exactly silent', () => {
    for (const aircraft of [AIRCRAFT, PA18]) {
      const glide = audioTargets(aircraft, 0, 12, WIND_LISTENER_FAR_M);
      expect(glide.motorHz).toBe(0);
      expect(glide.propellerHz).toBe(0);
      expect(glide.motorGain).toBe(0);
      expect(glide.propellerGain).toBe(0);
      expect(glide.windGain).toBeCloseTo(
        WIND_GAIN_AT_FULL_AIRSPEED * (12 / WIND_FULL_AIRSPEED_MS) * WIND_LISTENER_GAIN_FLOOR,
        12,
      );
      expect(glide.windGain).toBeGreaterThan(0);
    }
  });
});

describe('the envelope between two frames', () => {
  it('moves toward the target instead of jumping to it', () => {
    // 1/60 s against the declared 80 ms: a seventh of the way, not all of it.
    const once = smoothParameter(0, 1, 1 / 60, ENVELOPE_TIME_CONSTANT_SECONDS);
    expect(once).toBeGreaterThan(0);
    expect(once).toBeLessThan(1);
    expect(once).toBeCloseTo(1 - Math.exp(-1 / 60 / ENVELOPE_TIME_CONSTANT_SECONDS), 12);
    expect(ENVELOPE_TIME_CONSTANT_SECONDS).toBe(0.08);
  });

  it('gives the same envelope whether the frames are long or short', () => {
    // Two frames of 1/30 s and four of 1/60 s are the same tenth of a second, and
    // a rate that changed with the frame rate would be a pitch that changed with
    // the monitor.
    let coarse = 0;
    for (let frame = 0; frame < 2; frame += 1) {
      coarse = smoothParameter(coarse, 1, 1 / 30, ENVELOPE_TIME_CONSTANT_SECONDS);
    }
    let fine = 0;
    for (let frame = 0; frame < 4; frame += 1) {
      fine = smoothParameter(fine, 1, 1 / 60, ENVELOPE_TIME_CONSTANT_SECONDS);
    }
    expect(coarse).toBeCloseTo(fine, 12);
  });

  it('approaches the target and holds it, without overshoot', () => {
    // A first-order step never lands on its target in a finite number of frames;
    // what it must do is close monotonically, never pass it, and end up within a
    // millionth of it — the difference is inaudible long before the float
    // resolution of the sum runs out.
    let value = 0;
    let previous = -1;
    for (let frame = 0; frame < 600; frame += 1) {
      value = smoothParameter(value, 1, 1 / 60, ENVELOPE_TIME_CONSTANT_SECONDS);
      expect(value).toBeGreaterThanOrEqual(previous);
      expect(value).toBeLessThanOrEqual(1);
      if (frame < 60) {
        // For the first second the step is real, so it is strictly closer.
        expect(value).toBeGreaterThan(previous);
      }
      previous = value;
    }
    expect(value).toBeCloseTo(1, 12);
    // A target that has arrived is the target, not 0.9999 for ever.
    expect(smoothParameter(1, 1, 1 / 60, ENVELOPE_TIME_CONSTANT_SECONDS)).toBe(1);
  });

  it('holds still for no time, and lands at once for no time constant', () => {
    expect(smoothParameter(0.3, 1, 0, ENVELOPE_TIME_CONSTANT_SECONDS)).toBe(0.3);
    expect(smoothParameter(0.3, 1, -1, ENVELOPE_TIME_CONSTANT_SECONDS)).toBe(0.3);
    expect(smoothParameter(0.3, 1, Number.NaN, ENVELOPE_TIME_CONSTANT_SECONDS)).toBe(0.3);
    expect(smoothParameter(0.3, 1, 1 / 60, 0)).toBe(1);
  });

  it('treats a useless target as no change at all', () => {
    expect(smoothParameter(0.4, Number.NaN, 1 / 60, ENVELOPE_TIME_CONSTANT_SECONDS)).toBe(0.4);
    expect(
      smoothParameter(Number.NaN, 0.4, 1 / 60, ENVELOPE_TIME_CONSTANT_SECONDS),
    ).toBe(0.4);
  });
});

describe('the noise the wind is made of', () => {
  it('is the same sequence for the same seed, twice', () => {
    const first = createNoiseSource(7);
    const second = createNoiseSource(7);
    const samples: number[] = [];
    for (let index = 0; index < 500; index += 1) {
      const value = first();
      expect(value).toBe(second());
      expect(value).toBeGreaterThanOrEqual(-1);
      expect(value).toBeLessThanOrEqual(1);
      samples.push(value);
    }
    // A constant generator would pass a "same seed, same output" check and sound
    // like nothing, so the sequence has to be a sequence.
    expect(new Set(samples).size).toBeGreaterThan(400);
    expect(createNoiseSource(8)()).not.toBe(createNoiseSource(7)());
  });

  it('fills a buffer with the same bytes for the same seed', () => {
    const once = new Float32Array(1024);
    const twice = new Float32Array(1024);
    expect(fillNoise(11, once)).toBe(once);
    fillNoise(11, twice);
    expect(Array.from(once)).toEqual(Array.from(twice));
    // Refilling the same buffer is the same buffer: the generator starts from the seed.
    once.fill(0);
    fillNoise(11, once);
    expect(Array.from(once)).toEqual(Array.from(twice));
  });
});
