import { describe, expect, it } from 'vitest';
import {
  APPROACH_AND_LANDING, APPROACH_AND_LANDING_LESSON, gradeApproachAndLanding,
} from '../../src/lessons/approach-and-landing';
import passing from '../fixtures/lessons/approach-and-landing-passing.json';
import failing from '../fixtures/lessons/approach-and-landing-failing.json';

const context = passing.context;
type Sample = (typeof passing.samples)[number];
const grade = (samples: readonly Sample[] = passing.samples, override = {}) =>
  gradeApproachAndLanding(samples, { ...context, ...override });
const decimal = (value: number) => String(value).replace('-', '−').replace('.', ',');
const { criteria } = APPROACH_AND_LANDING;
const ground = APPROACH_AND_LANDING.measurement.restHeightM + APPROACH_AND_LANDING.measurement.contactHeightM;
/** Index of the first sample on the ground, as the recording shows it (independent of the grader). */
const touchIndex = (samples: readonly Sample[]) => samples.findIndex(({ position }) => -position.z <= ground);
const mapFrom = (samples: readonly Sample[], index: number, change: (sample: Sample) => Partial<Sample>) =>
  samples.map((sample, i) => i >= index ? { ...sample, ...change(sample) } : sample);

describe('Aproximación y aterrizaje: criteria shown before flight', () => {
  it('declares the lesson as provisional data with the arc requirements', () => {
    expect(APPROACH_AND_LANDING).toMatchObject({
      id: 'approach-and-landing', title: 'Aproximación y aterrizaje', provisional: true, passCondition: 'all',
      requirements: { aircraftId: 'ranger-v2-1220', configurationId: 'foam-electric-tricycle', windOn: false, cameraMode: 'pilot-station' },
    });
    expect(APPROACH_AND_LANDING_LESSON).toMatchObject({ id: 'approach-and-landing', definition: APPROACH_AND_LANDING });
  });

  it('states every threshold of every criterion in the text the viewer can display', () => {
    for (const criterion of Object.values(criteria)) {
      for (const value of Object.values(criterion).filter((entry): entry is number => typeof entry === 'number')) {
        expect(criterion.summary).toContain(decimal(value));
      }
    }
    expect(Object.values(criteria).map(({ label }) => label)).toEqual(['Aproximación', 'Toma de contacto', 'Recorrido']);
  });
});

describe('Aproximación y aterrizaje: grading recorded telemetry', () => {
  it('passes the recorded passing landing and fails the recorded failing one with the same definition', () => {
    expect(grade()).toMatchObject({
      passed: true, invalidReason: null,
      approach: { passed: true, startedAtStation: true },
      touchdown: { passed: true, touchedDown: true },
      rollout: { passed: true },
    });
    expect(gradeApproachAndLanding(failing.samples, failing.context)).toMatchObject({
      passed: false, invalidReason: null,
      approach: { passed: true, startedAtStation: true },
      touchdown: { passed: false, touchedDown: true },
      rollout: { passed: false },
    });
    expect(APPROACH_AND_LANDING_LESSON.grade(passing.samples as never, context)).toEqual(grade());
  });

  it('reports measured evidence for the approach, the touchdown and the rollout', () => {
    const { approach, touchdown, rollout } = grade();
    expect(approach!.minAirspeedMs).toBeGreaterThanOrEqual(criteria.approach.minAirspeedMs);
    expect(approach!.maxAirspeedMs).toBeLessThanOrEqual(criteria.approach.maxAirspeedMs);
    expect(approach!.maxOffsetM).toBeLessThanOrEqual(criteria.approach.maxOffsetM);
    expect(touchdown!.timeSeconds).toBe(passing.samples[touchIndex(passing.samples)]!.time);
    expect(touchdown!.xM).toBe(passing.samples[touchIndex(passing.samples)]!.position.x);
    expect(touchdown!.xM!).toBeGreaterThanOrEqual(criteria.touchdown.zoneNearXM);
    expect(touchdown!.xM!).toBeLessThanOrEqual(criteria.touchdown.zoneFarXM);
    expect(touchdown!.sinkRateMs!).toBeLessThanOrEqual(criteria.touchdown.maxSinkRateMs);
    expect(touchdown!.pitchDeg!).toBeGreaterThanOrEqual(criteria.touchdown.minPitchDeg);
    expect(rollout!.maxBounceHeightM!).toBeLessThanOrEqual(criteria.rollout.maxBounceHeightM);
    expect(rollout!.finalSpeedMs!).toBeLessThanOrEqual(criteria.rollout.maxFinalSpeedMs);
    expect(rollout!.endXM!).toBeLessThanOrEqual(criteria.rollout.farXM);
    const bad = gradeApproachAndLanding(failing.samples, failing.context);
    expect(bad.touchdown!.sinkRateMs!).toBeGreaterThan(criteria.touchdown.maxSinkRateMs);
    expect(bad.rollout!.maxBounceHeightM!).toBeGreaterThan(criteria.rollout.maxBounceHeightM);
  });

  it('pins the measured evidence of both recorded flights', () => {
    const good = grade();
    expect(good.approach).toMatchObject({ minAirspeedMs: 11.457551, maxAirspeedMs: 12.344441, maxOffsetM: 0 });
    expect(good.touchdown).toMatchObject({ timeSeconds: 8.8, xM: 24.712621 });
    expect(good.touchdown!.sinkRateMs).toBeCloseTo(0.40238, 5);
    expect(good.touchdown!.pitchDeg).toBeCloseTo(1.3611, 3);
    expect(good.rollout!.maxBounceHeightM).toBeCloseTo(0.024631, 5);
    expect(good.rollout!.endXM).toBeCloseTo(54.622538, 5);
    expect(good.rollout!.finalSpeedMs).toBeCloseTo(0.6037, 3);
    const bad = gradeApproachAndLanding(failing.samples, failing.context);
    expect(bad.approach).toMatchObject({ minAirspeedMs: 11.024413, maxAirspeedMs: 13.568755 });
    expect(bad.touchdown).toMatchObject({ timeSeconds: 5.7, xM: -9.374521 }); // -9.374651 before the tail hard point (M10 T8)
    expect(bad.touchdown!.sinkRateMs).toBeCloseTo(1.930084, 5);
    expect(bad.touchdown!.pitchDeg).toBeCloseTo(-6.5710, 3);
    // 6.228828 before the tail hard point (M10 T8): the bounce now pivots on the tail.
    expect(bad.rollout!.maxBounceHeightM).toBeCloseTo(6.263853, 5);
  });

  it('fails the approach alone when the speed leaves the band or the track leaves the centreline', () => {
    const index = touchIndex(passing.samples);
    for (const airspeed of [8, 16]) {
      const odd = passing.samples.map((sample, i) => i === index - 5 ? { ...sample, airspeed } : sample);
      expect(grade(odd)).toMatchObject({ passed: false, approach: { passed: false }, touchdown: { passed: true }, rollout: { passed: true } });
    }
    const wide = mapFrom(passing.samples, 0, ({ position }) => ({ position: { ...position, y: 6 } }));
    expect(grade(wide)).toMatchObject({ passed: false, approach: { passed: false } });
    expect(grade(wide).approach!.maxOffsetM).toBeCloseTo(6, 6);
  });

  it('ignores approach speeds from before the final window', () => {
    const slowEarly = passing.samples.map((sample, i) => i === 1 ? { ...sample, airspeed: 5 } : sample);
    expect(grade(slowEarly).approach).toMatchObject({ passed: true });
  });

  it('fails the touchdown alone when it is too hard, nose-low or outside the zone', () => {
    const index = touchIndex(passing.samples);
    const hard = passing.samples.map((sample, i) => i === index - 1 ? { ...sample, velocity: { ...sample.velocity, z: 2 } } : sample);
    expect(grade(hard)).toMatchObject({ passed: false, approach: { passed: true }, touchdown: { passed: false }, rollout: { passed: true } });
    expect(grade(hard).touchdown!.sinkRateMs).toBeCloseTo(2, 6);
    const long = mapFrom(passing.samples, index - 1, ({ position }) => ({ position: { ...position, x: position.x + 80 } }));
    expect(grade(long)).toMatchObject({ passed: false, touchdown: { passed: false } });
    const short = passing.samples.map((sample) => ({ ...sample, position: { ...sample.position, x: sample.position.x - 40 } }));
    expect(grade(short)).toMatchObject({ passed: false, touchdown: { passed: false } });
    expect(gradeApproachAndLanding(failing.samples, failing.context).touchdown!.pitchDeg!).toBeLessThan(criteria.touchdown.minPitchDeg);
  });

  it('reports no touchdown, and fails every dependent phase, when the aircraft never lands', () => {
    const index = touchIndex(passing.samples);
    const result = grade(passing.samples.slice(0, index));
    expect(result).toMatchObject({
      passed: false, invalidReason: null,
      touchdown: { passed: false, touchedDown: false, timeSeconds: null, xM: null, sinkRateMs: null, pitchDeg: null },
      rollout: { passed: false, maxBounceHeightM: null, endXM: null, finalSpeedMs: null },
    });
  });

  it('fails the rollout alone when the aircraft bounces, leaves the centreline, runs off the strip or has not stopped', () => {
    const index = touchIndex(passing.samples);
    const bounced = mapFrom(passing.samples, index + 3, ({ position }) => ({ position: { ...position, z: -1 } }));
    expect(grade(bounced)).toMatchObject({ passed: false, touchdown: { passed: true }, rollout: { passed: false } });
    const veered = mapFrom(passing.samples, index + 3, ({ position }) => ({ position: { ...position, y: 5 } }));
    expect(grade(veered)).toMatchObject({ passed: false, touchdown: { passed: true }, rollout: { passed: false } });
    const overrun = mapFrom(passing.samples, index + 3, ({ position }) => ({ position: { ...position, x: position.x + 120 } }));
    expect(grade(overrun)).toMatchObject({ passed: false, rollout: { passed: false } });
    expect(grade(passing.samples.slice(0, index + 10)).rollout).toMatchObject({ passed: false });
    expect(grade(passing.samples.slice(0, index + 10)).rollout!.finalSpeedMs!).toBeGreaterThan(criteria.rollout.maxFinalSpeedMs);
  });

  it('fails the approach when the attempt does not start at the declared final-approach position', () => {
    const high = passing.samples.map((sample) => ({ ...sample, position: { ...sample.position, z: sample.position.z - 6 } }));
    expect(grade(high)).toMatchObject({ passed: false, approach: { startedAtStation: false } });
  });

  it('invalidates wrong conditions and incomplete, gapped, unordered or non-finite telemetry', () => {
    for (const override of [{ windOn: true }, { cameraMode: 'chase' }, { aircraftId: 'other' }, { configurationId: 'other' }]) {
      expect(grade(passing.samples, override)).toMatchObject({ passed: false, invalidReason: 'conditions' });
    }
    const broken = [
      [], passing.samples.slice(5), passing.samples.filter(({ time }) => time !== 3),
      [...passing.samples, ...passing.samples],
      passing.samples.map((sample, index) => index === 3 ? { ...sample, position: { ...sample.position, x: Number.NaN } } : sample),
    ];
    for (const samples of broken) {
      expect(grade(samples)).toMatchObject({ passed: false, invalidReason: 'telemetry', approach: null, touchdown: null, rollout: null });
    }
  });

  it('does not pass a crashed attempt even when the telemetry alone would', () => {
    expect(grade(passing.samples, { crashed: true })).toMatchObject({
      passed: false, invalidReason: 'crashed', approach: { passed: true }, touchdown: { passed: true }, rollout: { passed: true },
    });
  });

  it('is repeatable and leaves the caller telemetry untouched', () => {
    const before = JSON.stringify(passing.samples);
    expect(grade()).toEqual(grade());
    expect(JSON.stringify(passing.samples)).toBe(before);
  });
});
