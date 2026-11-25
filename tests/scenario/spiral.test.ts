import { describe, expect, it } from 'vitest';

import {
  STEPS_PER_SECOND,
  airspeed,
  bankAngleOf,
  bankedCruiseState,
  controls,
  fly,
  loadAircraft,
  trimOf,
} from './harness';

const aircraft = loadAircraft();
const trim = trimOf(aircraft);
const DEGREES = 180 / Math.PI;
const ENTRY_BANK_RAD = (30 * Math.PI) / 180;
/** Samples of the bank angle, every tenth of a second of the ten measured. */
const SAMPLE_STEPS = Math.round(STEPS_PER_SECOND / 10);

interface SpiralMeasurement {
  /** Bank the aircraft starts with, degrees. */
  readonly entryBankDeg: number;
  /** Bank ten seconds later, degrees. */
  readonly endBankDeg: number;
  /** Steepest bank reached anywhere in the ten seconds, degrees. */
  readonly maxBankDeg: number;
  /** Largest rise between consecutive samples, degrees: zero means it only rolled out. */
  readonly worstRiseDeg: number;
  /** Height lost over the ten seconds, metres. */
  readonly heightLossM: number;
  /** Airspeed after the ten seconds, metres per second. */
  readonly endSpeedMs: number;
}

/**
 * The hands-off spiral: banked thirty degrees at cruise, then nothing.
 *
 * The state is built rather than flown into, so the measurement is what the
 * airframe does with a free stick and not what a roll-in left behind. The sticks
 * are centred for the whole ten seconds (throttle stays at the trim setting),
 * which is the definition of hands-off: the aileron that a pilot would use to
 * level the wings is exactly what the test withholds.
 *
 * Why this is a calibration item and not a detail: with a weak dihedral effect
 * the bank does not come out of its own, so the airframe holds the bank, descends
 * and steepens — a spiral dive. With a plausible one it rolls out toward wings
 * level. §3's provisional target is the second behaviour: banks decrease, never
 * pass the entry, and settle between 3 and 12 degrees in ten seconds.
 */
function measureSpiral(): SpiralMeasurement {
  const entry = bankedCruiseState(aircraft, ENTRY_BANK_RAD, trim);
  const stick = controls({ throttle: trim.throttle });
  const entryAltitudeM = -entry.position.z;
  const entryBankDeg = Math.abs(bankAngleOf(entry)) * DEGREES;
  let previousBankDeg = entryBankDeg;
  let maxBankDeg = entryBankDeg;
  let worstRiseDeg = 0;

  const state = fly(
    aircraft,
    entry,
    () => stick,
    10,
    (index, current) => {
      if (index % SAMPLE_STEPS !== 0) {
        return;
      }
      const bankDeg = Math.abs(bankAngleOf(current)) * DEGREES;
      maxBankDeg = Math.max(maxBankDeg, bankDeg);
      worstRiseDeg = Math.max(worstRiseDeg, bankDeg - previousBankDeg);
      previousBankDeg = bankDeg;
    },
  );

  return {
    entryBankDeg,
    endBankDeg: Math.abs(bankAngleOf(state)) * DEGREES,
    maxBankDeg,
    worstRiseDeg,
    heightLossM: entryAltitudeM - -state.position.z,
    endSpeedMs: airspeed(state),
  };
}

/**
 * Headings and climb in the released spiral are informational here: the target
 * this scenario asserts is about the bank, which is the angle the owner would
 * watch when he lets go of the sticks.
 */
describe('hands-off spiral from thirty degrees of bank at cruise', () => {
  it('starts banked thirty degrees, at the trim speed and path', () => {
    const spiral = measureSpiral();
    expect(spiral.entryBankDeg).toBeGreaterThan(29);
    expect(spiral.entryBankDeg).toBeLessThan(31);
  });

  it('rolls out toward wings level without steepening the bank', () => {
    const spiral = measureSpiral();
    expect(spiral.maxBankDeg).toBeLessThan(spiral.entryBankDeg + 0.1);
    expect(spiral.worstRiseDeg).toBeLessThan(0.1);
  });

  it('settles between three and twelve degrees of bank after ten seconds', () => {
    const spiral = measureSpiral();
    expect(spiral.endBankDeg).toBeGreaterThan(3);
    expect(spiral.endBankDeg).toBeLessThan(12);
    // The airframe is still flying, not mushing: the release costs a few metres.
    expect(spiral.heightLossM).toBeLessThan(15);
    expect(spiral.endSpeedMs).toBeGreaterThan(12);
  });
});
