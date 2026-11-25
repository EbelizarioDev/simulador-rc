import { describe, expect, it } from 'vitest';

import {
  STEPS_PER_SECOND,
  airspeed,
  bankAngleOf,
  controls,
  coordinatedRadiusM,
  fly,
  headingOf,
  loadAircraft,
  mean,
  sideslipOf,
  trimmedState,
  trimOf,
  wrapAngle,
} from './harness';

const aircraft = loadAircraft();
const trim = trimOf(aircraft);
const TARGET_BANK_RAD = (30 * Math.PI) / 180;
const DEGREES = 180 / Math.PI;

interface RollMeasurement {
  /** Seconds from a centred stick to thirty degrees of bank. */
  readonly timeToTargetBankSec: number;
  /** Mean roll rate over the last tenth of a second before the target. */
  readonly settledRollRateDegPerSecond: number;
}

/**
 * Roll in with the aileron fully over at cruise throttle, and time it.
 *
 * Measured as a time to a bank angle rather than as an average of the body roll
 * rate, because that is what the pilot sees and what the target in §3 describes.
 * The rate is only ever sampled before the bank passes thirty degrees: past the
 * vertical, `atan2` of the wing axis stops being a roll angle and a scenario that
 * kept integrating would be measuring a wrap-around.
 */
function measureRoll(): RollMeasurement {
  const rolling = controls({ aileron: 1, throttle: trim.throttle });
  let timeToTargetBankSec = 0;
  const rates: number[] = [];

  fly(
    aircraft,
    trimmedState(aircraft, trim),
    () => rolling,
    2,
    (index, mutual) => {
      const bank = Math.abs(bankAngleOf(mutual));
      if (timeToTargetBankSec === 0) {
        if (bank < TARGET_BANK_RAD) {
          rates.push(mutual.rates.x);
          if (rates.length > 25) {
            rates.shift();
          }
        } else {
          timeToTargetBankSec = index / STEPS_PER_SECOND;
        }
      }
    },
  );

  return {
    timeToTargetBankSec,
    settledRollRateDegPerSecond: mean(rates.slice(-25)) * DEGREES,
  };
}

interface TurnMeasurement {
  readonly bankDeg: number;
  readonly airspeedMs: number;
  readonly turnRateRadPerSecond: number;
  /** The radius the flight path actually swept. */
  readonly radiusM: number;
  /** The radius a coordinated turn at that bank and speed must have. */
  readonly coordinatedRadiusM: number;
  readonly sideslipDeg: number;
}

/**
 * A held thirty-degree turn at cruise.
 *
 * The sticks are the ones a pilot needs to hold the turn with: a quarter of the
 * aileron to keep the bank from rolling out, a little up elevator for the lift
 * the bank costs. The first ten seconds are the entry and are not measured; the
 * second ten are a steady turn.
 *
 * The rudder is centred, and that is the point: with these coefficients the
 * airframe settles into about eight degrees of sideslip in a turn and cannot be
 * coordinated out of it, so the radius comes out a third wider than the bank
 * implies. That is recorded in §8 as an open calibration item (T6d) and pinned
 * here so that fixing it shows up as a failing test, not as a silent change.
 */
function measureTurn(): TurnMeasurement {
  let headings = 0;
  let speeds = 0;
  let banks = 0;
  let sideslips = 0;
  let count = 0;
  let previousHeading = headingOf(trimmedState(aircraft, trim));

  const state = fly(
    aircraft,
    trimmedState(aircraft, trim),
    () => controls({ aileron: 0.25, elevator: 0.15, throttle: trim.throttle }),
    20,
    (index, current) => {
      const heading = headingOf(current);
      if (index > 10 * STEPS_PER_SECOND) {
        headings += wrapAngle(heading - previousHeading);
        speeds += airspeed(current);
        banks += bankAngleOf(current);
        sideslips += sideslipOf(current);
        count += 1;
      }
      previousHeading = heading;
    },
  );

  const meanSpeed = speeds / count;
  const turnRate = headings / count / (1 / STEPS_PER_SECOND);
  void state;

  return {
    bankDeg: (banks / count) * DEGREES,
    airspeedMs: meanSpeed,
    turnRateRadPerSecond: turnRate,
    radiusM: Math.abs(meanSpeed / turnRate),
    coordinatedRadiusM: coordinatedRadiusM((banks / count), meanSpeed),
    sideslipDeg: (sideslips / count) * DEGREES,
  };
}

/**
 * Lateral-directional behaviour against §3: roll rate at cruise and the radius of
 * a thirty-degree turn at about 13 m/s.
 *
 * Roll rate misses its 90-130 °/s target — the airframe rolls at about 62 °/s to
 * thirty degrees and about 67 °/s sustained — and the turn comes out wider than
 * the bank implies. Both are recorded in §8; neither is tuned away here, because
 * both targets are estimates that the owner has to confirm against the real model.
 */
describe('roll rate at cruise', () => {
  it('reaches thirty degrees of bank in about half a second', () => {
    const roll = measureRoll();
    expect(roll.timeToTargetBankSec).toBeGreaterThan(0.45);
    expect(roll.timeToTargetBankSec).toBeLessThan(0.53);
  });

  it('settles at a roll rate just below the target band', () => {
    const roll = measureRoll();
    expect(roll.settledRollRateDegPerSecond).toBeGreaterThan(60);
    expect(roll.settledRollRateDegPerSecond).toBeLessThan(72);
  });
});

describe('thirty-degree turn at cruise', () => {
  it('holds the bank and the speed the scenario scripts', () => {
    const turn = measureTurn();
    expect(turn.bankDeg).toBeGreaterThan(29);
    expect(turn.bankDeg).toBeLessThan(32);
    expect(turn.airspeedMs).toBeGreaterThan(12.8);
    expect(turn.airspeedMs).toBeLessThan(13.7);
  });

  it('turns on a radius wider than the bank implies, because it skids', () => {
    const turn = measureTurn();
    expect(turn.sideslipDeg).toBeGreaterThan(6);
    expect(turn.sideslipDeg).toBeLessThan(9);
    expect(turn.radiusM / turn.coordinatedRadiusM).toBeGreaterThan(1.2);
    expect(turn.radiusM).toBeGreaterThan(36);
    expect(turn.radiusM).toBeLessThan(43);
  });
});
