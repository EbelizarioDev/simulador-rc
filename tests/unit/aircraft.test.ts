import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
  aspectRatio,
  cgPercentMac,
  deriveAll,
  inducedDragFactor,
  inertiaTensor,
  meanChord,
  validateAircraft,
  wingLoading,
  type Aircraft,
} from '../../src/core/aircraft';
import { G } from '../../src/core/units';

const RAW = readFileSync(
  new URL('../../src/data/aircraft/ranger-v2-1220.json', import.meta.url),
  'utf8',
);

function load(): Aircraft {
  return validateAircraft(JSON.parse(RAW));
}

const GROUPS = [
  'geometry',
  'tailGeometry',
  'mass',
  'pointMasses',
  'lift',
  'drag',
  'lateral',
  'control',
  'thrust',
  'prop',
] as const;

const DERIVED_KEYS = [
  'aspectRatio',
  'meanChord',
  'wingLoading',
  'cgPercentMac',
  'inducedDragFactor',
  'stallSpeed',
  'weight',
  'inertia',
];

describe('ranger parameters', () => {
  it('exposes every parameter group with a valid provenance', () => {
    const raw = JSON.parse(RAW) as Record<string, unknown>;
    for (const group of GROUPS) {
      const value = raw[group] as { provenance?: string } | undefined;
      expect(value, `missing group ${group}`).toBeDefined();
      expect(
        ['published', 'derived', 'estimated'],
        `bad provenance in ${group}`,
      ).toContain(value?.provenance);
    }
  });

  it('marks every estimated group with a stated assumption', () => {
    const raw = JSON.parse(RAW) as Record<string, { provenance?: string; assumption?: string }>;
    for (const group of GROUPS) {
      if (raw[group]?.provenance === 'estimated') {
        expect(raw[group]?.assumption, `no assumption for ${group}`).toBeTruthy();
      }
    }
  });

  it('never stores a derived quantity as a key', () => {
    const raw = JSON.parse(RAW) as Record<string, unknown>;
    for (const key of DERIVED_KEYS) {
      expect(Object.keys(raw), `derived key ${key} typed by hand`).not.toContain(key);
      for (const group of GROUPS) {
        expect(Object.keys(raw[group] as object)).not.toContain(key);
      }
    }
  });

  it('rejects a payload without provenance', () => {
    const raw = JSON.parse(RAW) as { geometry: { provenance?: string } };
    delete raw.geometry.provenance;
    expect(() => validateAircraft(raw)).toThrow(/provenance/i);
  });
});

describe('derived values match the calibration document', () => {
  it('aspect ratio is 5.86', () => {
    expect(aspectRatio(load())).toBeCloseTo(5.86, 2);
  });

  it('mean chord is 0.208 m', () => {
    expect(meanChord(load())).toBeCloseTo(0.208, 3);
  });

  it('wing loading is 3.94 kg/m2', () => {
    expect(wingLoading(load())).toBeCloseTo(3.94, 2);
  });

  it('all-up weight is 1.000 kg times g', () => {
    const aircraft = load();
    expect(aircraft.mass.allUpMass).toBeCloseTo(1.0, 6);
    expect(deriveAll(aircraft).weightNewtons).toBeCloseTo(1.0 * G, 6);
  });

  it('maps the published CG range onto 24.0 % to 28.8 % MAC', () => {
    const aircraft = load();
    expect(cgPercentMac(aircraft, 0.05)).toBeCloseTo(24.0, 1);
    expect(cgPercentMac(aircraft, 0.06)).toBeCloseTo(28.8, 1);
    expect(cgPercentMac(aircraft)).toBeCloseTo(26.4, 1);
  });

  it('derives the induced drag factor from aspect ratio and Oswald efficiency', () => {
    const aircraft = load();
    const ar = aspectRatio(aircraft);
    expect(inducedDragFactor(aircraft)).toBeCloseTo(
      1 / (Math.PI * ar * aircraft.drag.oswaldEfficiency),
      9,
    );
  });
});

describe('inertia tensor', () => {
  it('is symmetric with positive principal moments', () => {
    const tensor = inertiaTensor(load());
    expect(tensor.ixy).toBe(tensor.iyx);
    expect(tensor.ixz).toBe(tensor.izx);
    expect(tensor.iyz).toBe(tensor.izy);
    expect(tensor.ixx).toBeGreaterThan(0);
    expect(tensor.iyy).toBeGreaterThan(0);
    expect(tensor.izz).toBeGreaterThan(0);
  });

  it('orders yaw above pitch above roll, as a wing-span aircraft should', () => {
    const { ixx, iyy, izz } = inertiaTensor(load());
    expect(izz).toBeGreaterThan(iyy);
    expect(iyy).toBeGreaterThan(ixx);
  });

  it('uses the declared point masses, not the all-up mass twice', () => {
    const aircraft = load();
    const total = aircraft.pointMasses.items.reduce((sum, item) => sum + item.mass, 0);
    expect(total).toBeCloseTo(aircraft.mass.allUpMass, 6);
  });
});

describe('purity', () => {
  it('derives the same values twice', () => {
    const aircraft = load();
    expect(deriveAll(aircraft)).toEqual(deriveAll(aircraft));
  });

  it('cannot be corrupted by mutating a returned object', () => {
    const aircraft = load();
    const first = deriveAll(aircraft);
    (first.inertia as { ixx: number }).ixx = 999;
    expect(deriveAll(aircraft).inertia.ixx).not.toBe(999);
  });
});
