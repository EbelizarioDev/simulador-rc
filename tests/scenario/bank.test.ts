import { describe, expect, it } from 'vitest';

import {
  STEPS_PER_SECOND,
  airspeed,
  bankAngleOf,
  climbRateOf,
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

/** A value held inside `+-limit`: a stick position, or the integral of one. */
function clampTo(value: number, limit: number): number {
  return Math.min(limit, Math.max(-limit, value));
}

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
 * The sticks belong to a pilot, not to a script: the aileron holds the bank and
 * the elevator holds the height, each a proportional loop with a little integral
 * so it settles on the target instead of sitting off it. That is not decoration.
 * Once the lateral set is coherent the aileron's steady roll moment is what
 * balances `Cl_beta * beta` in the turn, so a hand-picked aileron fraction only
 * holds thirty degrees of bank at one particular sideslip: the old scenario's
 * quarter-stick was part of the old coefficients' roll balance, not a property of
 * the airframe. Sweeping the lateral set with that fraction fixed never held the
 * bank at all, which is why the stick is a loop now.
 *
 * The loop holds 30.5 degrees — the bank the scripted turn used to settle at,
 * 30.6, so the turn is compared against the same bank §3's target describes — and
 * the bank assertion below keeps its band at 29-32. The elevator's 0.15 is only
 * the loop's starting bias; it is not a trim answer. The first ten seconds are
 * the entry and are not measured, the second ten are a steady turn.
 *
 * The rudder stays centred, and that is still the point: a coordinated turn is
 * one whose sideslip the airframe does not need, so the measurement is the
 * airframe settling near the ball, not the pilot holding the ball.
 */
function measureTurn(): TurnMeasurement {
  const step = 1 / STEPS_PER_SECOND;
  const holdBankRad = (30.5 * Math.PI) / 180;
  const entry = trimmedState(aircraft, trim);
  let bankIntegral = 0;
  let climbIntegral = 0;
  let headings = 0;
  let speeds = 0;
  let banks = 0;
  let sideslips = 0;
  let count = 0;
  let previousHeading = headingOf(entry);

  fly(
    aircraft,
    entry,
    (_index, current) => {
      const bank = bankAngleOf(current);
      bankIntegral = clampTo(bankIntegral + (holdBankRad - bank) * step, 0.5);
      const aileron = clampTo(3 * (holdBankRad - bank) + 0.5 * bankIntegral, 1);
      const climb = climbRateOf(current);
      climbIntegral = clampTo(climbIntegral - climb * step, 0.5);
      const elevator = Math.min(
        1,
        Math.max(0, 0.15 + 0.35 * climbIntegral - 0.5 * climb),
      );
      return controls({ aileron, elevator, throttle: trim.throttle });
    },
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
  const turnRate = headings / count / step;

  return {
    bankDeg: (banks / count) * DEGREES,
    airspeedMs: meanSpeed,
    turnRateRadPerSecond: turnRate,
    radiusM: Math.abs(meanSpeed / turnRate),
    coordinatedRadiusM: coordinatedRadiusM(banks / count, meanSpeed),
    sideslipDeg: (sideslips / count) * DEGREES,
  };
}

/**
 * Lateral-directional behaviour against §3: roll rate at cruise and the radius of
 * a thirty-degree turn at about 13 m/s.
 *
 * A11's `Cl_δa` now carries the owner's approximate 3 s full roll: 0.348 s to 30°
 * of bank and 90.3 °/s before it, the bottom edge of §3's 90-130 °/s band. The turn
 * is the one the airframe can fly: about a degree of sideslip on a radius within a
 * few percent of the coordinated one. Both targets were estimated for this
 * airframe, and §3's provisional figures are not the owner's measurements yet.
 */
describe('roll rate at cruise', () => {
  it('reaches thirty degrees of bank in about a third of a second', () => {
    const roll = measureRoll();
    // A11 0.40 → 0.57: 0.496 → 0.348 s with the same full stick.
    expect(roll.timeToTargetBankSec).toBeGreaterThan(0.34);
    expect(roll.timeToTargetBankSec).toBeLessThan(0.36);
  });

  it('reaches the bottom of the provisional rate band before thirty degrees', () => {
    const roll = measureRoll();
    // Last 0.1 s before 30°: 60.90 → 90.33 °/s.
    expect(roll.settledRollRateDegPerSecond).toBeGreaterThan(89);
    expect(roll.settledRollRateDegPerSecond).toBeLessThan(92);
  });
});

describe('thirty-degree turn at cruise', () => {
  it('holds the bank and the speed the turn is flown at', () => {
    const turn = measureTurn();
    expect(turn.bankDeg).toBeGreaterThan(29);
    expect(turn.bankDeg).toBeLessThan(32);
    expect(turn.airspeedMs).toBeGreaterThan(12.8);
    expect(turn.airspeedMs).toBeLessThan(13.7);
  });

  it('turns at the radius its bank implies, nearly coordinated', () => {
    const turn = measureTurn();
    expect(turn.sideslipDeg).toBeGreaterThan(1);
    expect(turn.sideslipDeg).toBeLessThan(3);
    expect(turn.radiusM).toBeGreaterThan(30);
    expect(turn.radiusM).toBeLessThan(32);
    expect(turn.radiusM / turn.coordinatedRadiusM).toBeGreaterThan(1);
    expect(turn.radiusM / turn.coordinatedRadiusM).toBeLessThan(1.05);
  });
});
