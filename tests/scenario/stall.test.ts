import { describe, expect, it } from 'vitest';

import {
  STEPS_PER_SECOND,
  airspeed,
  alphaOf,
  ceilingAlpha,
  controls,
  derivedStallSpeedMs,
  fly,
  loadAircraft,
  pitchOf,
  trimmedState,
} from './harness';

const aircraft = loadAircraft();
const CEILING = ceilingAlpha(aircraft);
const STALL_G = derivedStallSpeedMs(aircraft);

interface StallMeasurement {
  readonly minSpeedMs: number;
  readonly maxAlphaRad: number;
  /** Speed at which the lift curve first ran out, or null if it never did. */
  readonly crossingSpeedMs: number | null;
  /** Body pitch rate a fifth of a second after the wing gave up, nose-down negative. */
  readonly pitchRateAfterCrossing: number | null;
  /** Body pitch rate half a second and a full second after the same moment, degrees per second. */
  readonly pitchRateAtHalfSecond: number | null;
  readonly pitchRateAfterOneSecond: number | null;
  /** Highest and lowest pitch the pull reaches afterwards, degrees, nose up positive. */
  readonly maxPitchDeg: number;
  readonly minPitchDeg: number;
}

/** Motor off from the trim state, with the elevator where the pilot holds it. */
function measure(elevator: number): StallMeasurement {
  let minSpeedMs = Number.POSITIVE_INFINITY;
  let maxAlphaRad = Number.NEGATIVE_INFINITY;
  let crossingSpeedMs: number | null = null;
  let crossingIndex = -1;
  let pitchRateAfterCrossing: number | null = null;
  let pitchRateAtHalfSecond: number | null = null;
  let pitchRateAfterOneSecond: number | null = null;
  let maxPitchDeg = Number.NEGATIVE_INFINITY;
  let minPitchDeg = Number.POSITIVE_INFINITY;

  fly(
    aircraft,
    trimmedState(aircraft),
    () => controls({ throttle: 0, elevator }),
    30,
    (index, current) => {
      const speed = airspeed(current);
      const alpha = alphaOf(current);
      minSpeedMs = Math.min(minSpeedMs, speed);
      maxAlphaRad = Math.max(maxAlphaRad, alpha);
      if (crossingSpeedMs === null && alpha >= CEILING) {
        crossingSpeedMs = speed;
        crossingIndex = index;
      }
      if (crossingIndex > 0 && index === crossingIndex + STEPS_PER_SECOND / 5) {
        pitchRateAfterCrossing = current.rates.y;
      }
      if (crossingIndex > 0 && index === crossingIndex + STEPS_PER_SECOND / 2) {
        pitchRateAtHalfSecond = current.rates.y;
      }
      if (crossingIndex > 0 && index === crossingIndex + STEPS_PER_SECOND) {
        pitchRateAfterOneSecond = current.rates.y;
      }
      const pitch = pitchOf(current);
      maxPitchDeg = Math.max(maxPitchDeg, pitch);
      minPitchDeg = Math.min(minPitchDeg, pitch);
    },
  );

  return {
    minSpeedMs,
    maxAlphaRad,
    crossingSpeedMs,
    pitchRateAfterCrossing,
    pitchRateAtHalfSecond,
    pitchRateAfterOneSecond,
    maxPitchDeg: maxPitchDeg * (180 / Math.PI),
    minPitchDeg: minPitchDeg * (180 / Math.PI),
  };
}

const PULL = measure(1);
const CENTRED = measure(0);

/**
 * Stall, in the condition a stall actually happens: motor off, elevator held back.
 *
 * §3 asks for a 7.3 m/s ± 0.5 stall speed, derived from `V = sqrt(2W/(rho S CL_max))`
 * — 7.27 m/s. The model reaches the lift ceiling at 6.27 m/s, *below* it, and that
 * is not a defect: a full pull rotates the nose up faster than the flight path
 * turns down, so the wing hits `CL_max` while the aircraft is still being
 * decelerated through a descending path. That dynamic overshoot is why the
 * measurement cannot be compared to the 1 g number directly, and why the test
 * asserts the relation between them — the wing cannot have been carrying the
 * weight at the speed where the pull reached the ceiling — instead of asserting
 * equality.
 *
 * The crossing speed moved with T4's elevator calibration: 5.71 m/s at the textbook
 * 0.5, 6.27 at the fitted 0.70, because 40 % more pitch moment rotates the airframe
 * faster and hits the ceiling while it is still faster. It is the §7.6 row that
 * moves out of its band with it, and the row is reported as a MISS rather than
 * re-banded: §3's stall target did not move.
 */
describe('power-off stall', () => {
  it('reaches the lift ceiling only below the speed that could carry the weight', () => {
    expect(PULL.crossingSpeedMs).not.toBeNull();
    // 6.27 m/s, from 5.71: still below the 7.27 m/s the wing needs to carry the
    // weight at 1 g, which is what this test is for. The window is the measured
    // number, not §3's target — the row that compares against the target is the
    // sign-off table, and it records the MISS.
    expect(PULL.crossingSpeedMs as number).toBeGreaterThan(6.2);
    expect(PULL.crossingSpeedMs as number).toBeLessThan(6.35);
    expect(PULL.crossingSpeedMs as number).toBeLessThan(STALL_G);
    expect(PULL.maxAlphaRad).toBeGreaterThanOrEqual(CEILING);
  });

  it('carries the nose over the top first, and drops it a second later', () => {
    // The full pull is a zoom: alpha crosses the ceiling at 1.14 s and the wing
    // gives up. At the textbook effectiveness the airframe was already pitching
    // down a fifth of a second later (-0.30 rad/s) and the test could say "it drops
    // the nose". With 40 % more authority it does not: a fifth of a second after
    // the ceiling it is still rotating up (+6.03 deg/s), the nose reaches 66.63 deg,
    // and only then does it pitch over again — -28.23 deg/s at half a second,
    // -190.57 deg/s at one, and -59.61 deg of pitch at 2.6 s, after which it
    // settles into a 7.3 m/s full-up descent. Recorded as measured: the extra
    // authority buys a deeper, more violent stall, not a different recovery.
    expect(PULL.pitchRateAfterCrossing).not.toBeNull();
    expect((PULL.pitchRateAfterCrossing as number) * (180 / Math.PI)).toBeCloseTo(6.03, 1);
    expect(PULL.pitchRateAtHalfSecond).not.toBeNull();
    expect((PULL.pitchRateAtHalfSecond as number) * (180 / Math.PI)).toBeCloseTo(-28.23, 1);
    expect(PULL.pitchRateAfterOneSecond).not.toBeNull();
    expect((PULL.pitchRateAfterOneSecond as number) * (180 / Math.PI)).toBeCloseTo(-190.57, 0);
    expect(PULL.maxPitchDeg).toBeCloseTo(66.63, 1);
    expect(PULL.minPitchDeg).toBeCloseTo(-59.61, 1);
    // The nose does come down, which is the airframe recovering itself.
    expect(PULL.pitchRateAtHalfSecond as number).toBeLessThan(0);
  });

  it('does not stall with the elevator centred: it just glides', () => {
    expect(CENTRED.crossingSpeedMs).toBeNull();
    expect(CENTRED.maxAlphaRad).toBeLessThan(CEILING);
    expect(CENTRED.minSpeedMs).toBeGreaterThan(11);
  });
});
