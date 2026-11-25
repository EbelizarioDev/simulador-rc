import { describe, expect, it } from 'vitest';

import {
  STEPS_PER_SECOND,
  airspeed,
  controls,
  fly,
  loadAircraft,
  trimmedState,
} from './harness';

const aircraft = loadAircraft();

interface GlideMeasurement {
  /** The elevator held, -1..1, up positive. */
  readonly elevator: number;
  readonly airspeedMs: number;
  readonly sinkRateMs: number;
  readonly glideRatio: number;
}

/**
 * One glide, motor off, elevator held where the pilot put it.
 *
 * Thirty seconds to settle and then ten to measure: from the trim state the
 * aircraft enters a phugoid, and the first window still carries it.
 */
function glide(elevator: number): GlideMeasurement {
  const windowStart = 30 * STEPS_PER_SECOND;
  let zAtWindowStart = 0;
  let xAtWindowStart = 0;
  let speedSum = 0;
  let count = 0;

  const state = fly(
    aircraft,
    trimmedState(aircraft),
    () => controls({ throttle: 0, elevator }),
    40,
    (index, current) => {
      if (index === windowStart) {
        zAtWindowStart = current.position.z;
        xAtWindowStart = current.position.x;
      }
      if (index > windowStart) {
        speedSum += airspeed(current);
        count += 1;
      }
    },
  );

  const heightLost = state.position.z - zAtWindowStart;
  const distance = state.position.x - xAtWindowStart;
  return {
    elevator,
    airspeedMs: speedSum / count,
    sinkRateMs: heightLost / 10,
    glideRatio: distance / heightLost,
  };
}

/** The elevator positions a pilot would try between a shallow and a steep glide. */
const SWEEP = [0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9];

const BEST = SWEEP.map(glide).reduce((best, next) =>
  next.glideRatio > best.glideRatio ? next : best,
);
/** Hands off, at the attitude the airframe trims to. */
const TRIM_ATTITUDE = glide(0);
/** Too slow: high lift coefficient, induced drag winning. */
const TOO_SLOW = glide(1);
/** Too fast: nose down, parasite drag winning. */
const TOO_FAST = glide(0.2);

/**
 * Glide, with the elevator swept: the model's best glide against §3.
 *
 * Target: ratio 9 ± 1.5, sink about 1.0 m/s at about 9 m/s. The sweep matters,
 * because a glide is only as good as the speed the pilot holds: hands off at the
 * trim attitude the Ranger glides 7.5 : 1 at 13.5 m/s, which is a *worse* glide
 * than the airframe has, and measuring only that would libel the model. At its
 * own best-glide speed it does the job.
 */
describe('glide with the motor off', () => {
  it('reaches the best glide ratio in the target band, at the target speed', () => {
    expect(BEST.airspeedMs).toBeGreaterThan(8.5);
    expect(BEST.airspeedMs).toBeLessThan(9.4);
    expect(BEST.sinkRateMs).toBeGreaterThan(0.85);
    expect(BEST.sinkRateMs).toBeLessThan(1.1);
    expect(BEST.glideRatio).toBeGreaterThan(8.5);
    expect(BEST.glideRatio).toBeLessThan(9.6);
  });

  it('glides about a third further with the stick held at best glide than with it centred', () => {
    expect(TRIM_ATTITUDE.glideRatio).toBeGreaterThan(7.2);
    expect(TRIM_ATTITUDE.glideRatio).toBeLessThan(7.8);
    expect(BEST.glideRatio / TRIM_ATTITUDE.glideRatio).toBeGreaterThan(1.2);
  });

  it('glides worse when the speed is wrong in either direction', () => {
    expect(TOO_FAST.airspeedMs).toBeGreaterThan(BEST.airspeedMs);
    expect(TOO_FAST.glideRatio).toBeLessThan(BEST.glideRatio);
    expect(TOO_SLOW.airspeedMs).toBeLessThan(BEST.airspeedMs);
    expect(TOO_SLOW.glideRatio).toBeLessThan(BEST.glideRatio);
  });
});
