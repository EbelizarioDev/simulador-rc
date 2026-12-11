/**
 * The diagnosis as HUD rows (M8, S5): a rule that fired becomes one short row, flagged so it is
 * drawn in the panel's always group with the warning styling, at most three, ordered by the time of
 * the cause. The engine's own contract is pinned in `tests/unit/diagnosis.test.ts`; what is pinned
 * here is what the pilot sees in free flight and where that row is drawn.
 */
import { describe, expect, it } from 'vitest';

import { vec3 } from '../../src/core/frames';
import { DAMAGE_NOT_MODELLED, type TelemetryFrame } from '../../src/sim/telemetry';
import { AIRCRAFT } from '../../src/app/flight';
import { DIAGNOSIS_ROW_LABEL, diagnosisRows, groupRows } from '../../src/app/hud';
import { MAX_DIAGNOSIS_LINES, diagnose } from '../../src/diagnosis/engine';
import type { DiagnosisContext } from '../../src/diagnosis/types';
import stallFailing from '../fixtures/diagnosis/stall-failing.json';
import stallPassing from '../fixtures/diagnosis/stall-passing.json';

const CTX: DiagnosisContext = { aircraft: AIRCRAFT, runwayHeadingRad: 0 };
const ALPHA_STALL = AIRCRAFT.lift.alphaStall;
const DT = 0.04;

const LEVEL: Omit<TelemetryFrame, 'time'> = {
  position: vec3(0, 0, -10),
  velocity: vec3(10, 0, 0),
  attitude: { w: 1, x: 0, y: 0, z: 0 },
  rates: vec3(0, 0, 0),
  wind: vec3(0, 0, 0),
  airspeed: 10,
  angleOfAttack: 0.05,
  sideslip: 0,
  throttle: 0.5,
  channels: { aileron: 0, elevator: 0, rudder: 0, throttle: 0.5 },
  thrust: 3,
  loadFactor: 1,
  damage: DAMAGE_NOT_MODELLED,
  contacts: [],
};

/** `count` frames at 25 Hz, each built from LEVEL by `make(index, time)`. */
function series(count: number, make: (index: number, time: number) => Partial<TelemetryFrame>): TelemetryFrame[] {
  return Array.from({ length: count }, (_, index) => {
    const time = Math.round(index * DT * 1000) / 1000;
    return { ...LEVEL, time, ...make(index, time) };
  });
}

/** A flight every rule explains: stall from 0.2 s, drifting off the centreline, then a hard, slow, powered arrival with the propeller gone. */
function everythingGoesWrong(): TelemetryFrame[] {
  return series(40, (index) => ({
    position: vec3(index * 0.4, index * 0.5, -Math.max(0.1, 2 - (2 - 0.1) * (index / 30))),
    velocity: vec3(10, 0, index >= 20 ? 2 : 0.5),
    wind: vec3(0, 4, 0),
    airspeed: 7,
    angleOfAttack: index >= 5 ? ALPHA_STALL + 0.05 : 0.05,
    sideslip: 0.1,
    throttle: index >= 15 ? 0.35 : 0.5,
    channels: { aileron: 0, elevator: 0, rudder: 0, throttle: index >= 15 ? 0.35 : 0.5 },
    thrust: index >= 15 ? 0 : 3,
    damage: index >= 15
      ? { modelled: true, zones: { wing: 0, gear: 0, propeller: 0.6, motorMount: 0, tail: 0 } }
      : DAMAGE_NOT_MODELLED,
  }));
}

const fixtureFrames = (fixture: { frames: unknown }): readonly TelemetryFrame[] =>
  fixture.frames as readonly TelemetryFrame[];

describe('the diagnosis rows (S5)', () => {
  it('shows one flagged row per finding, in the engine order, capped at three', () => {
    const findings = diagnose(everythingGoesWrong(), CTX);
    // Five rules explain this flight; the three earliest causes are the ones shown.
    expect(findings).toHaveLength(MAX_DIAGNOSIS_LINES);
    expect(findings.map(({ ruleId }) => ruleId)).toEqual(['stall', 'crosswind', 'thrust-lost']);
    const rows = diagnosisRows(findings);
    expect(rows).toHaveLength(MAX_DIAGNOSIS_LINES);
    expect(rows.map(({ value }) => value)).toEqual(findings.map(({ text }) => text));
    expect(rows.every(({ label }) => label === DIAGNOSIS_ROW_LABEL)).toBe(true);
    expect(rows.every(({ flag }) => flag === true)).toBe(true);
  });

  it('draws them in the always group, so closing a menu cannot hide the explanation', () => {
    const rows = diagnosisRows(diagnose(everythingGoesWrong(), CTX));
    expect(rows.length).toBeGreaterThan(0);
    expect(groupRows(rows).always).toEqual(rows);
    expect(groupRows(rows).instruments).toEqual([]);
    expect(groupRows(rows).aircraft).toEqual([]);
  });

  it('shows nothing for a flight no rule explains', () => {
    expect(diagnosisRows(diagnose(series(40, () => ({})), CTX))).toEqual([]);
  });

  it('shows the recorded stall flight’s own sentence, and nothing for its passing twin', () => {
    const rows = diagnosisRows(diagnose(fixtureFrames(stallFailing), CTX));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.flag).toBe(true);
    expect(rows[0]?.value).toContain('Entraste en pérdida');
    expect(diagnosisRows(diagnose(fixtureFrames(stallPassing), CTX))).toEqual([]);
  });
});
