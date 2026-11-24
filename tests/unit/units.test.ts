import { describe, expect, it } from 'vitest';

import {
  G,
  SEA_LEVEL_DENSITY,
  degToRad,
  gPerDm2ToKgPerM2,
  kgPerM2ToGPerDm2,
  kmhToMs,
  msToKmh,
  radToDeg,
} from '../../src/core/units';

const ROUND_TRIP_TOLERANCE = 1e-12;

describe('units — SI conventions', () => {
  it('states the physical constants the flight model uses', () => {
    // Standard gravity, m/s^2 (ISO 80000-3 / CGPM).
    expect(G).toBe(9.80665);
    // ISA sea-level density, kg/m^3.
    expect(SEA_LEVEL_DENSITY).toBe(1.225);
  });

  it('converts degrees to radians and back within 1e-12', () => {
    for (const deg of [0, 1, 30, 45, 90, 180, 270, -37.5, 359.9]) {
      expect(radToDeg(degToRad(deg))).toBeCloseTo(deg, 12);
    }
    // Known quarter turn, not just a round trip.
    expect(degToRad(180)).toBeCloseTo(Math.PI, 15);
    expect(degToRad(90)).toBeCloseTo(Math.PI / 2, 15);
  });

  it('converts km/h to m/s and back within 1e-12', () => {
    for (const kmh of [0, 1, 36, 72, 100, -15.5]) {
      expect(msToKmh(kmhToMs(kmh))).toBeCloseTo(kmh, 12);
    }
    // 36 km/h is exactly 10 m/s.
    expect(kmhToMs(36)).toBeCloseTo(10, 15);
  });

  it('converts g/dm^2 to kg/m^2 and back within 1e-12', () => {
    for (const wingLoading of [0, 1, 12.5, 39.4, 85]) {
      expect(kgPerM2ToGPerDm2(gPerDm2ToKgPerM2(wingLoading))).toBeCloseTo(
        wingLoading,
        12,
      );
    }
  });

  it("maps the Ranger's published 39.4 g/dm^2 wing loading to 3.94 kg/m^2", () => {
    // docs/calibration/ranger-v2-1220.md: 1.000 kg over 0.254 m^2 = 3.94 kg/m^2.
    expect(gPerDm2ToKgPerM2(39.4)).toBeCloseTo(3.94, 12);
  });
});
