import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { validateAircraft, type Aircraft } from '../../src/core/aircraft';
import { constantWind } from '../../src/core/atmosphere';
import { thrustAvailableNewtons } from '../../src/core/aircraft';
import { quatFromAxisAngle, vec3, type Vec3 } from '../../src/core/frames';
import { NEUTRAL_CONTROLS } from '../../src/core/forces';
import { initialState } from '../../src/core/simulation';
import { DAMAGE_NOT_MODELLED, createTelemetryRecorder, type TelemetryFrame } from '../../src/sim/telemetry';
import { MAX_DIAGNOSIS_LINES, diagnose } from '../../src/diagnosis/engine';
import { DIAGNOSIS_RULES } from '../../src/diagnosis/rules';
import { DIAGNOSIS_THRESHOLDS } from '../../src/diagnosis/thresholds';
import type { DiagnosisContext } from '../../src/diagnosis/types';

const AIRCRAFT: Aircraft = validateAircraft(
  JSON.parse(readFileSync(new URL('../../src/data/aircraft/ranger-v2-1220.json', import.meta.url), 'utf8')),
);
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

/** A descent that touches the strip at frame `touch`, with the given vertical speed and airspeed. */
function landing(touch: number, sink: number, airspeed: number): TelemetryFrame[] {
  return series(touch + 6, (index) => {
    const height = Math.max(0.1, 2 - (2 - 0.1) * (index / touch));
    return {
      position: vec3(index * 0.4, 0, -height),
      velocity: vec3(10, 0, index >= touch - 6 ? sink : 0.5),
      airspeed,
    };
  });
}

const rule = (id: string) => {
  const found = DIAGNOSIS_RULES.find((candidate) => candidate.id === id);
  if (found === undefined) throw new Error(`no rule ${id}`);
  return found;
};

describe('rule 1: stall', () => {
  it('fires when the angle of attack stays above alphaStall for at least 0.2 s', () => {
    const frames = series(40, (_, t) => (t >= 0.4 && t <= 0.8 ? { angleOfAttack: ALPHA_STALL + 0.05, airspeed: 5.8 } : {}));
    const finding = rule('stall').evaluate(frames, CTX);
    expect(finding?.ruleId).toBe('stall');
    expect(finding?.time).toBeCloseTo(0.4, 6);
    expect(finding?.text).toContain('Entraste en pérdida');
    expect(finding?.text).toContain('5,8 m/s');
  });

  it('does not fire for a one-sample spike, or when the wing stays below alphaStall', () => {
    const spike = series(40, (index) => (index === 10 ? { angleOfAttack: ALPHA_STALL + 0.1 } : {}));
    expect(rule('stall').evaluate(spike, CTX)).toBeNull();
    expect(rule('stall').evaluate(series(40, () => ({ angleOfAttack: ALPHA_STALL - 0.02 })), CTX)).toBeNull();
  });
});

describe('rule 2: excess sink at touchdown', () => {
  it('fires when the vertical speed before the first touch is above the lesson limit', () => {
    const finding = rule('excess-sink').evaluate(landing(20, 2.1, 11), CTX);
    expect(finding?.ruleId).toBe('excess-sink');
    expect(finding?.text).toContain('2,10 m/s');
    expect(finding?.text).toContain(String(DIAGNOSIS_THRESHOLDS.maxSinkRateMs).replace('.', ','));
  });

  it('does not fire for a soft touch, or when there is no touchdown', () => {
    expect(rule('excess-sink').evaluate(landing(20, 0.8, 11), CTX)).toBeNull();
    expect(rule('excess-sink').evaluate(series(40, () => ({})), CTX)).toBeNull();
  });
});

describe('rule 3: crosswind', () => {
  const drifting = (wind: Vec3, offset: number) =>
    series(30, (index) => ({ wind, position: vec3(index * 0.4, offset * (index / 29), -10), sideslip: 0.1 }));

  it('fires when the crosswind is above 3 m/s and the strip is left by more than 4 m', () => {
    const finding = rule('crosswind').evaluate(drifting(vec3(0, 4, 0), 6), CTX);
    expect(finding?.ruleId).toBe('crosswind');
    expect(finding?.text).toContain('4,0 m/s');
  });

  it('does not blame the wind when only one of the two conditions holds', () => {
    expect(rule('crosswind').evaluate(drifting(vec3(0, 4, 0), 1), CTX)).toBeNull();
    expect(rule('crosswind').evaluate(drifting(vec3(0, 1, 0), 6), CTX)).toBeNull();
  });

  it('measures the crosswind against the runway heading, not against north', () => {
    const east: DiagnosisContext = { aircraft: AIRCRAFT, runwayHeadingRad: Math.PI / 2 };
    expect(rule('crosswind').evaluate(drifting(vec3(4, 0, 0), 6), east)?.ruleId).toBe('crosswind');
    expect(rule('crosswind').evaluate(drifting(vec3(4, 0, 0), 6), CTX)).toBeNull();
  });
});

describe('rule 4: thrust lost to damage', () => {
  const zones = (propeller: number, motorMount = 0) => ({ wing: 0, gear: 0, propeller, motorMount, tail: 0 });
  const expected = thrustAvailableNewtons(AIRCRAFT, 0.8, 8);

  it('fires when the propeller is damaged and the thrust is far below what the throttle gives', () => {
    const frames = series(30, () => ({
      throttle: 0.8, airspeed: 8, thrust: 0, damage: { modelled: true, zones: zones(1) } as const,
    }));
    const finding = rule('thrust-lost').evaluate(frames, CTX);
    expect(finding?.ruleId).toBe('thrust-lost');
    expect(finding?.text).toContain('hélice');
  });

  it('does not fire without damage, or when a damaged propeller still delivers its thrust', () => {
    const undamaged = series(30, () => ({ throttle: 0.8, airspeed: 8, thrust: 0 }));
    expect(rule('thrust-lost').evaluate(undamaged, CTX)).toBeNull();
    const fine = series(30, () => ({
      throttle: 0.8, airspeed: 8, thrust: expected, damage: { modelled: true, zones: zones(0.01) } as const,
    }));
    expect(rule('thrust-lost').evaluate(fine, CTX)).toBeNull();
  });
});

describe('rule 5: approach too slow', () => {
  it('fires when the airspeed in the 5 s before the touch drops below the lesson minimum', () => {
    const finding = rule('approach-slow').evaluate(landing(20, 0.5, 8), CTX);
    expect(finding?.ruleId).toBe('approach-slow');
    expect(finding?.text).toContain('8,0 m/s');
  });

  it('does not fire for a fast enough approach, or when there is no touchdown', () => {
    expect(rule('approach-slow').evaluate(landing(20, 0.5, 10), CTX)).toBeNull();
    expect(rule('approach-slow').evaluate(series(40, () => ({ airspeed: 5 })), CTX)).toBeNull();
  });
});

describe('the engine', () => {
  it('shows every rule that fires, earliest cause first, at most three lines', () => {
    expect(MAX_DIAGNOSIS_LINES).toBe(3);
    const frames = series(60, (index, t) => ({
      angleOfAttack: t >= 0.4 && t <= 0.8 ? ALPHA_STALL + 0.05 : 0.05,
      airspeed: 6,
      position: vec3(index * 0.4, index * 0.2, -Math.max(0.1, 3 - index * 0.1)),
      velocity: vec3(10, 0, 2.5),
      wind: vec3(0, 4, 0),
    }));
    const findings = diagnose(frames, CTX);
    expect(findings.length).toBeLessThanOrEqual(3);
    expect(findings.map((finding) => finding.time)).toEqual([...findings.map((finding) => finding.time)].sort((a, b) => a - b));
    expect(findings[0]?.ruleId).toBe('stall');
  });

  it('returns nothing for a clean flight and honours the rule ids a lesson asks for', () => {
    expect(diagnose(series(40, () => ({})), CTX)).toEqual([]);
    const stalled = series(40, (_, t) => (t >= 0.4 ? { angleOfAttack: ALPHA_STALL + 0.05 } : {}));
    expect(diagnose(stalled, CTX, ['approach-slow'])).toEqual([]);
    expect(diagnose(stalled, CTX, ['stall']).map((finding) => finding.ruleId)).toEqual(['stall']);
  });
});

/** Frames that make every rule fire, so the citation contract exercises each one. */
function everythingGoesWrong(): TelemetryFrame[] {
  return series(60, (index, t) => ({
    angleOfAttack: t >= 0.4 && t <= 0.8 ? ALPHA_STALL + 0.05 : 0.05,
    airspeed: 6,
    throttle: 0.8,
    thrust: 0,
    damage: { modelled: true, zones: { wing: 0, gear: 0, propeller: 1, motorMount: 0, tail: 0 } },
    position: vec3(index * 0.4, index * 0.2, -Math.max(0.1, 3 - index * 0.1)),
    velocity: vec3(10, 0, 2.5),
    wind: vec3(0, 4, 0),
    sideslip: 0.1,
  }));
}

describe('the citation contract (ADR-0003, R7)', () => {
  const realFrame = (() => {
    const recorder = createTelemetryRecorder({ aircraft: AIRCRAFT, atmosphere: constantWind(vec3(0, 1, 0)) });
    recorder.observe(initialState({ velocity: vec3(10, 0, 0), attitude: quatFromAxisAngle(vec3(0, 1, 0), 0.05) }), NEUTRAL_CONTROLS);
    return recorder.frames()[0]!;
  })();

  it('every rule cites only fields that exist in a real telemetry frame', () => {
    for (const { id, cites } of DIAGNOSIS_RULES) {
      expect(cites.length, id).toBeGreaterThan(0);
      for (const field of cites) expect(Object.keys(realFrame), `${id} cites ${field}`).toContain(field);
    }
  });

  it('every rule reads no frame field beyond the ones it cites (plus the time stamp)', () => {
    for (const { id, cites, evaluate } of DIAGNOSIS_RULES) {
      const read = new Set<string>();
      const watched = everythingGoesWrong().map((frame) =>
        new Proxy(frame, { get: (target, key, receiver) => (read.add(String(key)), Reflect.get(target, key, receiver)) }),
      );
      expect(evaluate(watched, CTX), `${id} must fire on the all-wrong flight`).not.toBeNull();
      const allowed = new Set<string>([...cites, 'time']);
      expect([...read].filter((key) => !allowed.has(key)), `${id} read an uncited field`).toEqual([]);
    }
  });
});
