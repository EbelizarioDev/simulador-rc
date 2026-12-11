import { describe, expect, it } from 'vitest';
import { quatFromAxisAngle } from '../../src/core/frames';
import { defaultAircraft } from '../../src/data/aircraft/registry';
import {
  STRAIGHT_AND_LEVEL, STRAIGHT_AND_LEVEL_LESSON, gradeStraightAndLevel,
} from '../../src/lessons/straight-and-level';
import passing from '../fixtures/lessons/straight-and-level-passing.json';
import failing from '../fixtures/lessons/straight-and-level-failing.json';

const context = passing.context;
type Sample = (typeof passing.samples)[number];
const grade = (samples: readonly Sample[] = passing.samples, override = {}) =>
  gradeStraightAndLevel(samples, { ...context, ...override });
const from = (seconds: number, change: (sample: Sample) => Partial<Sample>) =>
  passing.samples.map((sample) => sample.time >= seconds ? { ...sample, ...change(sample) } : sample);
const decimal = (value: number) => String(value).replace('-', '−').replace('.', ',');

describe('Vuelo recto y nivelado: criteria shown before flight', () => {
  it('declares the lesson as provisional data with the arc requirements', () => {
    expect(STRAIGHT_AND_LEVEL).toMatchObject({
      id: 'straight-and-level', title: 'Vuelo recto y nivelado', provisional: true, passCondition: 'all',
      requirements: { aircraftId: 'ranger-v2-1220', configurationId: 'foam-electric-tricycle', windOn: false, cameraMode: 'pilot-station' },
    });
    expect(STRAIGHT_AND_LEVEL_LESSON).toMatchObject({ id: 'straight-and-level', title: 'Vuelo recto y nivelado', definition: STRAIGHT_AND_LEVEL });
    expect(STRAIGHT_AND_LEVEL.goal).not.toBe('');
    expect(STRAIGHT_AND_LEVEL.briefing).not.toBe('');
  });

  it('starts the aircraft at the airframe’s own cruise throttle, so the two cannot drift', () => {
    const { thrust } = defaultAircraft().aircraft;
    expect(STRAIGHT_AND_LEVEL.start.throttle).toBe(thrust.cruiseThrottleFraction);
    expect(STRAIGHT_AND_LEVEL.start.throttle).toBeGreaterThan(0);
  });

  it('briefs the cruise start and asks the pilot only for gentle corrections', () => {
    expect(STRAIGHT_AND_LEVEL.briefing).toContain('potencia de crucero');
    expect(STRAIGHT_AND_LEVEL.briefing).toContain('suavidad');
    expect(STRAIGHT_AND_LEVEL.briefing).toContain('Umbrales provisionales.');
    expect(STRAIGHT_AND_LEVEL.briefing).not.toContain('Ajusta la potencia');
  });

  it('pins the altitude band at 8 m and leaves the other thresholds alone', () => {
    expect(STRAIGHT_AND_LEVEL.criteria.altitude).toEqual({
      id: 'altitude-hold', label: 'Altura',
      summary: 'Desviación máxima respecto a la altura inicial ≤ 8 m.', maxDeviationM: 8,
    });
    expect(STRAIGHT_AND_LEVEL.criteria.heading.maxDeviationDeg).toBe(10);
    expect(STRAIGHT_AND_LEVEL.criteria.airspeed).toMatchObject({ minMs: 9.5, maxMs: 17 });
    expect(STRAIGHT_AND_LEVEL.criteria.leg.minDurationSeconds).toBe(30);
    expect(STRAIGHT_AND_LEVEL.start).toMatchObject({
      heightM: 40, airspeedMs: 13.5, headingDeg: 0, throttle: 0.5,
    });
  });

  it('states every threshold of every criterion in the text the viewer can display', () => {
    for (const criterion of Object.values(STRAIGHT_AND_LEVEL.criteria)) {
      expect(criterion.label).not.toBe('');
      for (const value of Object.values(criterion).filter((entry): entry is number => typeof entry === 'number')) {
        expect(criterion.summary).toContain(decimal(value));
      }
    }
    expect(Object.values(STRAIGHT_AND_LEVEL.criteria).map(({ label }) => label)).toEqual(['Tramo', 'Rumbo', 'Altura', 'Velocidad']);
  });
});

describe('Vuelo recto y nivelado: grading recorded telemetry', () => {
  it('passes the recorded passing flight and fails the recorded failing one with the same definition', () => {
    expect(grade()).toMatchObject({
      passed: true, invalidReason: null,
      leg: { passed: true, startedAtStation: true },
      heading: { passed: true }, altitude: { passed: true }, airspeed: { passed: true },
    });
    expect(gradeStraightAndLevel(failing.samples, failing.context)).toMatchObject({
      passed: false, invalidReason: null,
      leg: { passed: true, startedAtStation: true },
      heading: { passed: false }, altitude: { passed: false }, airspeed: { passed: true },
    });
    expect(STRAIGHT_AND_LEVEL_LESSON.grade(passing.samples as never, context)).toEqual(grade());
  });

  it('reports measured evidence for each criterion', () => {
    const { leg, heading, altitude, airspeed } = grade();
    expect(leg!.durationSeconds).toBeCloseTo(30, 6);
    expect(heading!.maxDeviationDeg).toBeLessThanOrEqual(STRAIGHT_AND_LEVEL.criteria.heading.maxDeviationDeg);
    expect(altitude!.maxDeviationM).toBeLessThanOrEqual(STRAIGHT_AND_LEVEL.criteria.altitude.maxDeviationM);
    expect(airspeed!.minMs).toBeGreaterThanOrEqual(STRAIGHT_AND_LEVEL.criteria.airspeed.minMs);
    expect(airspeed!.maxMs).toBeLessThanOrEqual(STRAIGHT_AND_LEVEL.criteria.airspeed.maxMs);
    const bad = gradeStraightAndLevel(failing.samples, failing.context);
    expect(bad.heading!.maxDeviationDeg).toBeGreaterThan(STRAIGHT_AND_LEVEL.criteria.heading.maxDeviationDeg);
    expect(bad.altitude!.maxDeviationM).toBeGreaterThan(STRAIGHT_AND_LEVEL.criteria.altitude.maxDeviationM);
  });

  it('pins the measured evidence of both recorded flights', () => {
    const good = grade();
    expect(good.leg).toMatchObject({ durationSeconds: 30 });
    expect(good.heading!.maxDeviationDeg).toBeCloseTo(0, 3);
    expect(good.altitude!.maxDeviationM).toBeCloseTo(0.120878, 5);
    expect(good.airspeed!.minMs).toBeCloseTo(13.5, 5);
    expect(good.airspeed!.maxMs).toBeCloseTo(13.557324, 5);
    const bad = gradeStraightAndLevel(failing.samples, failing.context);
    expect(bad.heading!.maxDeviationDeg).toBeCloseTo(179.878625, 3);
    expect(bad.altitude!.maxDeviationM).toBeCloseTo(13.508936, 5);
    expect(bad.airspeed!.minMs).toBeCloseTo(13.389516, 5);
    expect(bad.airspeed!.maxMs).toBeCloseTo(13.97182, 5);
  });

  it('fails the heading alone when the nose is turned away from the starting heading', () => {
    const yawed = from(10, () => ({ attitude: quatFromAxisAngle({ x: 0, y: 0, z: 1 }, 12 * Math.PI / 180) }));
    expect(grade(yawed)).toMatchObject({
      passed: false, invalidReason: null,
      heading: { passed: false }, altitude: { passed: true }, airspeed: { passed: true }, leg: { passed: true },
    });
    expect(grade(yawed).heading!.maxDeviationDeg).toBeCloseTo(12, 3);
  });

  it('fails the altitude alone when the height moves beyond the band', () => {
    const climbed = from(10, ({ position }) => ({ position: { ...position, z: position.z - 10 } }));
    expect(grade(climbed)).toMatchObject({
      passed: false, heading: { passed: true }, altitude: { passed: false }, airspeed: { passed: true },
    });
    expect(grade(climbed).altitude!.maxDeviationM).toBeGreaterThan(STRAIGHT_AND_LEVEL.criteria.altitude.maxDeviationM);
  });

  it('holds the altitude band at its own edge: 8 m away still passes and 8,2 m does not', () => {
    // A level timeline of its own, so the edge is the threshold and not the recorded flight's drift.
    const timeline = (deviationM: number): Sample[] => Array.from(
      { length: 30 * 10 + 1 },
      (_, index) => {
        const time = index / 10;
        return {
          time,
          position: { x: 13.5 * time, y: 0, z: -40 - (time >= 10 ? deviationM : 0) },
          velocity: { x: 13.5, y: 0, z: 0 },
          attitude: { w: 1, x: 0, y: 0, z: 0 },
          airspeed: 13.5,
          sideslip: 0,
        };
      },
    );
    expect(grade(timeline(8))).toMatchObject({ passed: true, altitude: { passed: true } });
    expect(grade(timeline(8))!.altitude!.maxDeviationM).toBeCloseTo(8, 9);
    expect(grade(timeline(8.2))).toMatchObject({ passed: false, altitude: { passed: false } });
  });

  it('fails the airspeed alone for one sample outside the band, slow or fast', () => {
    for (const airspeed of [9, 18]) {
      const samples = passing.samples.map((sample, index) => index === 100 ? { ...sample, airspeed } : sample);
      expect(grade(samples)).toMatchObject({ passed: false, heading: { passed: true }, altitude: { passed: true }, airspeed: { passed: false } });
    }
  });

  it('fails the leg when it is too short or does not start from the declared position', () => {
    expect(grade(passing.samples.filter(({ time }) => time <= 20))).toMatchObject({
      passed: false, leg: { passed: false, startedAtStation: true }, heading: { passed: true },
    });
    const displaced = passing.samples.map((sample) => ({ ...sample, position: { ...sample.position, x: sample.position.x + 20 } }));
    expect(grade(displaced)).toMatchObject({ passed: false, leg: { passed: false, startedAtStation: false } });
    const high = passing.samples.map((sample) => ({ ...sample, position: { ...sample.position, z: sample.position.z - 5 } }));
    expect(grade(high)).toMatchObject({ passed: false, leg: { startedAtStation: false } });
  });

  it('invalidates wrong conditions and incomplete, gapped, unordered or non-finite telemetry', () => {
    for (const override of [{ windOn: true }, { cameraMode: 'chase' }, { aircraftId: 'other' }, { configurationId: 'other' }]) {
      expect(grade(passing.samples, override)).toMatchObject({ passed: false, invalidReason: 'conditions' });
    }
    const broken = [
      [], passing.samples.slice(20), passing.samples.filter(({ time }) => time !== 5),
      [...passing.samples, ...passing.samples],
      passing.samples.map((sample, index) => index === 3 ? { ...sample, airspeed: Number.NaN } : sample),
      passing.samples.map((sample, index) => index === 3 ? { ...sample, attitude: { ...sample.attitude, w: Number.NaN } } : sample),
    ];
    for (const samples of broken) {
      expect(grade(samples)).toMatchObject({ passed: false, invalidReason: 'telemetry', leg: null, heading: null, altitude: null, airspeed: null });
    }
  });

  it('does not pass a crashed attempt even when the telemetry alone would', () => {
    expect(grade(passing.samples, { crashed: true })).toMatchObject({
      passed: false, invalidReason: 'crashed', heading: { passed: true }, altitude: { passed: true },
    });
  });

  it('is repeatable and leaves the caller telemetry untouched', () => {
    const before = JSON.stringify(passing.samples);
    expect(grade()).toEqual(grade());
    expect(JSON.stringify(passing.samples)).toBe(before);
  });
});
