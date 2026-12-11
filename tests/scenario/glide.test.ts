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
 * trim attitude the Ranger glides **7.97 : 1 at 12.70 m/s**, which is a *worse*
 * glide than the airframe has, and measuring only that would libel the model. At
 * its own best-glide speed — **9.31 : 1 at 9.23 m/s**, 0.99 m/s of sink — it does
 * the job.
 *
 * Both hands-off numbers moved when the powerplant's moments did (T13), and the
 * reason is `Cm0` rather than the slipstream: the zero-lift pitching moment is one
 * scalar and it is derived from the owner's S9 requirement that the airframe flies
 * level hands-off at half throttle, so it now has to cancel the slipstream's
 * stiffer tail and the thrust line's nose-down moment as well. It went from
 * 0.01963 to 0.02759. With the motor off the pitch balance is `Cm0 + Cm_alpha
 * alpha = 0`, so the airframe now glides at 2.19 deg of angle of attack instead of
 * 1.56 — the same 0.63 deg that a nose-down thrust line and a blown tail cost at
 * the top of the throttle — and the hands-off glide improved from 7.48 : 1 at
 * 13.5 m/s to 7.97 : 1 at 12.70 m/s for it. The best glide did not move — 9.37 -> 9.36 : 1,
 * because at that elevator position the wing is doing the same work — so what
 * shrank is the *gap* between hands off and best glide, from a third to a sixth.
 * With the throttle closed the propeller's terms are exactly zero: what moved is
 * the trim the airframe was calibrated to, not a term that leaks into the glide.
 *
 * T4 moved the best glide without touching the polar: it fitted A11's elevator
 * effectiveness (0.5 -> 0.70) for the owner's inverted-flight observations, so the
 * stick position that holds best glide came down from **0.6 to 0.4** of travel, and
 * with it the ratio went 9.36 -> **9.31 : 1** at 9.07 -> **9.23 m/s**. The wing is
 * doing the same work at a different elevator angle: this is the solved position
 * moving, not the drag polar, and the hands-off 7.97 : 1 did not move at all.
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

  it('glides about a sixth further with the stick held at best glide than with it centred', () => {
    // Measured 7.97 : 1 hands off and 9.31 : 1 held: the ratio is 1.17 and not the
    // 1.26 it was, because `Cm0` moved the hands-off trim closer to best glide.
    expect(TRIM_ATTITUDE.glideRatio).toBeGreaterThan(7.9);
    expect(TRIM_ATTITUDE.glideRatio).toBeLessThan(8.1);
    expect(BEST.glideRatio / TRIM_ATTITUDE.glideRatio).toBeGreaterThan(1.15);
    expect(BEST.glideRatio / TRIM_ATTITUDE.glideRatio).toBeLessThan(1.25);
  });

  it('glides worse when the speed is wrong in either direction', () => {
    expect(TOO_FAST.airspeedMs).toBeGreaterThan(BEST.airspeedMs);
    // The too-fast position is 0.2 of travel and the solved best glide is 0.4, and
    // T4 narrowed the margin between them to 9.3065 against 9.3129 : 1 — 0.07 %,
    // because the polar is flat between those two stick positions on this airframe.
    // The ordering is still the model's answer and it is asserted, not assumed.
    expect(TOO_FAST.glideRatio).toBeLessThan(BEST.glideRatio);
    expect(TOO_SLOW.airspeedMs).toBeLessThan(BEST.airspeedMs);
    expect(TOO_SLOW.glideRatio).toBeLessThan(BEST.glideRatio);
  });
});
