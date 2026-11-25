import { describe, expect, it } from 'vitest';

import { STILL_AIR, constantWind, gustyAir } from '../../src/core/atmosphere';
import { magnitude, sub, vec3 } from '../../src/core/frames';
import { SEA_LEVEL_DENSITY } from '../../src/core/units';

/** Sample the wind of an atmosphere on a regular grid, in seconds. */
function series(
  windAt: (time: number) => { x: number; y: number; z: number },
  seconds: number,
  step = 0.004,
  from = 0,
): { x: number; y: number; z: number }[] {
  const samples = [];
  for (let time = from; time < from + seconds; time += step) {
    samples.push(windAt(time));
  }
  return samples;
}

describe('still air', () => {
  it('is sea-level density with no wind, ever', () => {
    expect(STILL_AIR.density).toBe(SEA_LEVEL_DENSITY);
    for (const time of [0, 0.004, 1, 60, 3600]) {
      expect(STILL_AIR.windAt(time)).toEqual(vec3(0, 0, 0));
    }
  });
});

describe('a steady wind', () => {
  it('blows exactly the same vector at every instant', () => {
    const wind = vec3(4, -2, 0.5);
    const air = constantWind(wind);
    expect(air.density).toBe(SEA_LEVEL_DENSITY);
    expect(air.windAt(0)).toEqual(wind);
    expect(air.windAt(37.5)).toEqual(wind);
  });

  it('takes a non-standard density for altitude or high heat', () => {
    expect(constantWind(vec3(1, 0, 0), 1.0).density).toBe(1);
  });
});

describe('gusts from a seeded generator', () => {
  const profile = { seed: 20260101, mean: vec3(3, 1, 0), turbulence: 1.5 };

  it('is reproducible: the same seed flies the same air', () => {
    const first = gustyAir(profile);
    const second = gustyAir(profile);
    expect(series(second.windAt, 20)).toEqual(series(first.windAt, 20));
  });

  it('gives a different air for a different seed', () => {
    const one = gustyAir(profile);
    const other = gustyAir({ ...profile, seed: profile.seed + 1 });
    expect(series(other.windAt, 5)).not.toEqual(series(one.windAt, 5));
  });

  it('never exceeds, on any axis, the amplitude its components can sum to', () => {
    const air = gustyAir(profile);
    const components = 4;
    const bound = profile.turbulence * Math.sqrt(2 * components);

    // The property is about the worst sample, so keep the worst deviation per axis
    // over the same 30,000 samples and assert three times, instead of calling
    // `expect` on all 90,000 deviations. The assertion is what a measurement costs
    // most of here: the property did not change, only how it is checked.
    let worstX = 0;
    let worstY = 0;
    let worstZ = 0;
    for (const sample of series(air.windAt, 300, 0.01)) {
      worstX = Math.max(worstX, Math.abs(sample.x - profile.mean.x));
      worstY = Math.max(worstY, Math.abs(sample.y - profile.mean.y));
      worstZ = Math.max(worstZ, Math.abs(sample.z - profile.mean.z));
    }

    expect(worstX).toBeLessThanOrEqual(bound + 1e-12);
    expect(worstY).toBeLessThanOrEqual(bound + 1e-12);
    expect(worstZ).toBeLessThanOrEqual(bound + 1e-12);
  });

  it('has the requested turbulence as its RMS about the mean wind', () => {
    const air = gustyAir(profile);
    const samples = series(air.windAt, 600, 0.05);
    const energy =
      samples.reduce((total, sample) => {
        const deviation = sub(sample, profile.mean);
        return total + deviation.x ** 2 + deviation.y ** 2 + deviation.z ** 2;
      }, 0) / samples.length;
    // Three axes of independent components, so the total RMS is sqrt(3) times one axis.
    expect(Math.sqrt(energy)).toBeGreaterThan(0.8 * Math.sqrt(3) * profile.turbulence);
    expect(Math.sqrt(energy)).toBeLessThan(1.2 * Math.sqrt(3) * profile.turbulence);
  });

  it('is continuous: neighbouring 4 ms samples do not jump', () => {
    const air = gustyAir(profile);
    let previous = air.windAt(0);
    for (const time of series(air.windAt, 20).slice(1).map((_, index) => (index + 1) * 0.004)) {
      const current = air.windAt(time);
      expect(magnitude(sub(current, previous))).toBeLessThan(0.25);
      previous = current;
    }
  });

  it('reduces to the steady wind when there is no turbulence', () => {
    const air = gustyAir({ seed: 7, mean: vec3(-2, 0, 0), turbulence: 0 });
    for (const sample of series(air.windAt, 2)) {
      expect(sample.x).toBeCloseTo(-2, 12);
      expect(sample.y).toBeCloseTo(0, 12);
      expect(sample.z).toBeCloseTo(0, 12);
    }
  });
});
