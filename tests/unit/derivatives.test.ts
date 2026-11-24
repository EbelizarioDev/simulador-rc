import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { meanChord, validateAircraft, type Aircraft } from '../../src/core/aircraft';
import {
  horizontalTailVolume,
  stabilityDerivatives,
  verticalTailVolume,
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

  it('relates elevator power to stiffness by the effectiveness over the downwash term', () => {
    const aircraft = load();
    const derivatives = stabilityDerivatives(aircraft);
    expect(
      derivatives.elevatorPitchPerRad / -derivatives.pitchStiffnessPerRad,
    ).toBeCloseTo(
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
