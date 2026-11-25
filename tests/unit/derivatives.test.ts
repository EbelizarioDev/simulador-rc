import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { meanChord, validateAircraft, type Aircraft } from '../../src/core/aircraft';
import {
  horizontalTailVolume,
  stabilityDerivatives,
  verticalTailVolume,
  wingPitchStiffnessPerRad,
} from '../../src/core/derivatives';

const RAW = readFileSync(
  new URL('../../src/data/aircraft/ranger-v2-1220.json', import.meta.url),
  'utf8',
);

function load(patch?: (raw: Record<string, never>) => void): Aircraft {
  const raw = JSON.parse(RAW) as Record<string, never>;
  if (patch) {
    patch(raw);
  }
  return validateAircraft(raw);
}

describe('tail volumes', () => {
  it('measures the horizontal tail against chord and the vertical tail against span', () => {
    const aircraft = load();
    const { horizontalTailArea, verticalTailArea, wingArea, wingspan } =
      aircraft.geometry;
    expect(horizontalTailVolume(aircraft)).toBeCloseTo(
      (horizontalTailArea / wingArea) *
        (aircraft.tailGeometry.horizontalTailMomentArm / meanChord(aircraft)),
      12,
    );
    expect(verticalTailVolume(aircraft)).toBeCloseTo(
      (verticalTailArea / wingArea) *
        (aircraft.tailGeometry.verticalTailMomentArm / wingspan),
      12,
    );
  });

  it('lands in the range a small high-wing trainer actually has', () => {
    const aircraft = load();
    // A trainer of this class sits around 0.4 to 0.6 horizontal tail volume.
    expect(horizontalTailVolume(aircraft)).toBeGreaterThan(0.3);
    expect(horizontalTailVolume(aircraft)).toBeLessThan(0.6);
    expect(verticalTailVolume(aircraft)).toBeGreaterThan(0.02);
    expect(verticalTailVolume(aircraft)).toBeLessThan(0.08);
  });
});

describe('stability and control derivatives', () => {
  it('makes pitch stiffness negative, because the aircraft must be stable', () => {
    const derivatives = stabilityDerivatives(load());
    expect(derivatives.pitchStiffnessPerRad).toBeLessThan(0);
    expect(derivatives.pitchStiffnessPerRad).toBeGreaterThan(-2);
  });

  it('gives the elevator nose-up authority for a positive input', () => {
    expect(stabilityDerivatives(load()).elevatorPitchPerRad).toBeGreaterThan(0);
  });

  it('relates elevator power to the tail term by effectiveness over downwash', () => {
    const aircraft = load();
    const derivatives = stabilityDerivatives(aircraft);
    const tailTerm =
      -aircraft.derivatives.tailLiftSlopePerRad *
      horizontalTailVolume(aircraft) *
      aircraft.derivatives.downwashReduction;
    expect(derivatives.elevatorPitchPerRad / -tailTerm).toBeCloseTo(
      aircraft.derivatives.elevatorEffectiveness / aircraft.derivatives.downwashReduction,
      12,
    );
  });

  it('gives ailerons roll authority and the rudder yaw authority, both positive', () => {
    const derivatives = stabilityDerivatives(load());
    expect(derivatives.aileronRollPerRad).toBeGreaterThan(0.1);
    expect(derivatives.aileronRollPerRad).toBeLessThan(0.25);
    expect(derivatives.rudderYawPerRad).toBeGreaterThan(0.04);
    expect(derivatives.rudderYawPerRad).toBeLessThan(0.1);
  });

  it('pushes the aircraft away from the side the wind comes from', () => {
    // Positive sideslip means the velocity points to the right, so the force is
    // to the left: negative CY_beta, and the yaw moment turns the nose into it.
    const derivatives = stabilityDerivatives(load());
    expect(derivatives.sideForcePerRad).toBeLessThan(0);
  });

  it('derives every derivative from geometry instead of reading it from the file', () => {
    const raw = JSON.parse(RAW) as Record<string, unknown>;
    const stored = [
      ...Object.keys(raw),
      ...Object.values(raw.derivatives as object),
      ...Object.values(raw.lift as object),
      ...Object.values(raw.lateral as object),
    ].map(String);
    for (const key of [
      'pitchStiffnessPerRad',
      'elevatorPitchPerRad',
      'aileronRollPerRad',
      'rudderYawPerRad',
    ]) {
      expect(stored).not.toContain(key);
    }
  });
});

describe('the wing contribution to pitch stiffness', () => {
  it('is measured from the CG against the aerodynamic centre', () => {
    const aircraft = load();
    const cgFraction =
      aircraft.mass.cgFromLeadingEdge.nominal / meanChord(aircraft);

    expect(wingPitchStiffnessPerRad(aircraft)).toBeCloseTo(
      aircraft.lift.clAlphaPerRad *
        (cgFraction - aircraft.derivatives.aerodynamicCentreFraction),
      12,
    );
    // The CG sits about a percent and a half of chord behind the quarter-chord,
    // so the wing alone would be destabilising: +0.064 per radian.
    expect(cgFraction).toBeGreaterThan(aircraft.derivatives.aerodynamicCentreFraction);
    expect(wingPitchStiffnessPerRad(aircraft)).toBeGreaterThan(0);
    expect(wingPitchStiffnessPerRad(aircraft)).toBeCloseTo(0.0638, 3);
  });

  it('is added to the tail term, not swapped for it', () => {
    const aircraft = load();
    const tailTerm =
      -aircraft.derivatives.tailLiftSlopePerRad *
      horizontalTailVolume(aircraft) *
      aircraft.derivatives.downwashReduction;

    expect(tailTerm).toBeCloseTo(-0.786, 3);
    expect(stabilityDerivatives(aircraft).pitchStiffnessPerRad).toBeCloseTo(
      wingPitchStiffnessPerRad(aircraft) + tailTerm,
      12,
    );
    expect(stabilityDerivatives(aircraft).pitchStiffnessPerRad).toBeCloseTo(-0.722, 3);
  });

  it('leaves a static margin of about 16 % MAC at the nominal CG', () => {
    const aircraft = load();
    const margin =
      -stabilityDerivatives(aircraft).pitchStiffnessPerRad /
      aircraft.lift.clAlphaPerRad;

    // Positive: still statically stable. Plausible for a trainer: between 10 and
    // 20 % of the mean chord.
    expect(margin).toBeGreaterThan(0.1);
    expect(margin).toBeLessThan(0.2);
    expect(margin * 100).toBeCloseTo(16.1, 1);
  });

  it('grows stiffer as the CG moves forward and softer as it goes back', () => {
    const nominal = stabilityDerivatives(load()).pitchStiffnessPerRad;
    const forward = stabilityDerivatives(
      load((raw) => {
        (raw as unknown as { mass: { cgFromLeadingEdge: { nominal: number } } }).mass
          .cgFromLeadingEdge.nominal = 0.05;
      }),
    ).pitchStiffnessPerRad;
    const aft = stabilityDerivatives(
      load((raw) => {
        (raw as unknown as { mass: { cgFromLeadingEdge: { nominal: number } } }).mass
          .cgFromLeadingEdge.nominal = 0.06;
      }),
    ).pitchStiffnessPerRad;

    expect(forward).toBeLessThan(nominal);
    expect(aft).toBeGreaterThan(nominal);
  });
});

describe('sensitivity to the geometry', () => {
  it('grows pitch stiffness with tail area', () => {
    const base = stabilityDerivatives(load()).pitchStiffnessPerRad;
    const bigger = stabilityDerivatives(
      load((raw) => {
        (raw as unknown as { geometry: { horizontalTailArea: number } }).geometry
          .horizontalTailArea = 0.05;
      }),
    ).pitchStiffnessPerRad;
    expect(bigger).toBeLessThan(base);
    expect(Math.abs(bigger)).toBeGreaterThan(Math.abs(base));
  });

  it('grows aileron power with the aileron chord', () => {
    const base = stabilityDerivatives(load()).aileronRollPerRad;
    const bigger = stabilityDerivatives(
      load((raw) => {
        (
          raw as unknown as { control: { controlSurfaceChordM: { aileron: number } } }
        ).control.controlSurfaceChordM.aileron = 0.08;
      }),
    ).aileronRollPerRad;
    expect(bigger).toBeGreaterThan(base);
  });
});
