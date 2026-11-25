import { describe, expect, it } from 'vitest';

import { longitudinalForce } from '../../src/core/aero';
import { thrustForce } from '../../src/core/forces';
import { G } from '../../src/core/units';
import {
  STEPS_PER_SECOND,
  airspeed,
  alphaOf,
  controls,
  fly,
  loadAircraft,
  trimmedState,
} from './harness';

const aircraft = loadAircraft();
const weight = aircraft.mass.allUpMass * G;

interface ClimbMeasurement {
  /** Mean climb rate over the last five seconds of a thirty-second climb. */
  readonly settledClimbRateMs: number;
  /** The five seconds before that, so "settled" can be told from "still rising". */
  readonly previousClimbRateMs: number;
  /** Mean airspeed over the settled window. */
  readonly settledSpeedMs: number;
  /** The climb rate the force balance pays for: `(T - D) V / W`. */
  readonly excessPowerClimbRateMs: number;
}

/**
 * Full throttle from the trim state, sticks centred: the honest climb number,
 * because a climb is measured at whatever attitude the airframe trims to and not
 * at a chosen airspeed.
 */
function measure(): ClimbMeasurement {
  let zAtPreviousStart = 0;
  let zAtWindowStart = 0;
  let speedSum = 0;
  let speedCount = 0;
  const windowStart = 25 * STEPS_PER_SECOND;

  const state = fly(
    aircraft,
    trimmedState(aircraft),
    () => controls({ throttle: 1 }),
    30,
    (index, current) => {
      if (index === 20 * STEPS_PER_SECOND) {
        zAtPreviousStart = current.position.z;
      }
      if (index === windowStart) {
        zAtWindowStart = current.position.z;
      }
      if (index > windowStart) {
        speedSum += airspeed(current);
        speedCount += 1;
      }
    },
  );

  const speed = airspeed(state);
  const alpha = alphaOf(state);
  const aerodynamic = longitudinalForce(aircraft, alpha, speed);
  // Along the flight path: thrust acts along body X, which sits alpha above the
  // path, and the lift carries a component along it. What is left over after the
  // drag is the force climbing the aircraft: `T cos a - D = W sin gamma`.
  const alongPath =
    (thrustForce(aircraft, 1, speed) + aerodynamic.x) * Math.cos(alpha) +
    aerodynamic.z * Math.sin(alpha);

  return {
    settledClimbRateMs: -(state.position.z - zAtWindowStart) / 5,
    previousClimbRateMs: -(zAtWindowStart - zAtPreviousStart) / 5,
    settledSpeedMs: speedSum / speedCount,
    excessPowerClimbRateMs: (alongPath * speed) / weight,
  };
}

const CLIMB = measure();

/**
 * Climb, measured in still air at full throttle.
 *
 * The target is 6-9 m/s in `docs/calibration/ranger-v2-1220.md` §3, and the
 * airframe does not reach it: with 0.93 W of static thrust falling to nothing at
 * the propeller's pitch speed, about 1.1 N of excess thrust is left at the climb
 * speed, which buys 1.5 m/s and not 6. The second assertion is the physical
 * reason — the climb rate *is* the excess power per unit weight — so a future
 * change to the power system moves both numbers together, and the gap to the
 * target stays visible in §8 instead of being quietly tuned away.
 *
 * The climb was 1.89 m/s at 13.47 m/s before T13 and is measured at **1.48 m/s at
 * 14.03 m/s** now. That is the powerplant's own doing and not a tuning: the same
 * propeller slipstream that gives the elevator its takeoff authority also sits
 * over the tailplane in the climb, so the airframe trims at 1.21 deg instead of
 * 1.56 deg, carries the weight at a smaller lift coefficient, and therefore has to
 * fly faster — where the propeller's linear unloading leaves it less excess
 * thrust. A blown tail is a stiffer tail, and a stiffer tail trims faster.
 */
describe('climb at full throttle', () => {
  it('settles at the climb rate its excess thrust pays for', () => {
    expect(CLIMB.settledClimbRateMs).toBeGreaterThan(1.45);
    expect(CLIMB.settledClimbRateMs).toBeLessThan(1.5);
    expect(CLIMB.settledSpeedMs).toBeGreaterThan(13.9);
    expect(CLIMB.settledSpeedMs).toBeLessThan(14.2);

    // Settled, not still accelerating: the two five-second windows agree.
    expect(Math.abs(CLIMB.previousClimbRateMs - CLIMB.settledClimbRateMs)).toBeLessThan(0.02);

    // Excess power per unit weight is the climb rate, within the integrator's
    // own error. This is what forbids a 6 m/s climb from this power system.
    expect(CLIMB.excessPowerClimbRateMs).toBeGreaterThan(0);
    expect(Math.abs(CLIMB.excessPowerClimbRateMs / CLIMB.settledClimbRateMs - 1)).toBeLessThan(0.02);
  });

  it('replays to the same numbers, to the last digit', () => {
    expect(measure()).toEqual(CLIMB);
  });
});
