import { describe, expect, it } from 'vitest';
import { CONTROLLED_TAKEOFF } from '../../src/lessons/controlled-takeoff';
import { FULL_CIRCUIT, FULL_CIRCUIT_LESSON, gradeFullCircuit } from '../../src/lessons/full-circuit';
import passing from '../fixtures/lessons/full-circuit-passing.json';
import failing from '../fixtures/lessons/full-circuit-failing.json';

const context = passing.context;
type Sample = (typeof passing.samples)[number];
const grade = (samples: readonly Sample[] = passing.samples, override = {}) =>
  gradeFullCircuit(samples, { ...context, ...override });
const decimal = (value: number) => String(value).replace('-', '−').replace('.', ',');
const { criteria } = FULL_CIRCUIT;
const ground = FULL_CIRCUIT.measurement.restHeightM + FULL_CIRCUIT.measurement.contactHeightM;
const liftIndex = (samples: readonly Sample[]) => samples.findIndex(({ position }) => -position.z > 0.133 + 0.5);
/** First ground sample after the aircraft has been above 5 m: the landing, read off the recording. */
const landIndex = (samples: readonly Sample[]) => {
  const high = samples.findIndex(({ position }) => -position.z > 5);
  return high + samples.slice(high).findIndex(({ position }) => -position.z <= ground);
};
const mapFrom = (samples: readonly Sample[], index: number, change: (sample: Sample) => Partial<Sample>) =>
  samples.map((sample, i) => i >= index ? { ...sample, ...change(sample) } : sample);

describe('Circuito completo: criteria shown before flight', () => {
  it('declares the lesson as provisional data with the arc requirements', () => {
    expect(FULL_CIRCUIT).toMatchObject({
      id: 'full-circuit', title: 'Circuito completo: despegue, circuito y aterrizaje', provisional: true, passCondition: 'all',
      requirements: { aircraftId: 'ranger-v2-1220', configurationId: 'foam-electric-tricycle', windOn: false, cameraMode: 'pilot-station' },
    });
    expect(FULL_CIRCUIT_LESSON).toMatchObject({ id: 'full-circuit', definition: FULL_CIRCUIT });
  });

  it('shows the takeoff criteria of lesson 1 and states every other threshold in displayable text', () => {
    expect(criteria.takeoff).toEqual({ runway: CONTROLLED_TAKEOFF.criteria.runway, climb: CONTROLLED_TAKEOFF.criteria.climb });
    for (const key of ['circuit', 'approach', 'touchdown', 'rollout'] as const) {
      for (const value of Object.values(criteria[key]).filter((entry): entry is number => typeof entry === 'number')) {
        expect(criteria[key].summary).toContain(decimal(value));
      }
    }
    expect(['circuit', 'approach', 'touchdown', 'rollout'].map((key) => criteria[key as 'circuit'].label))
      .toEqual(['Circuito', 'Aproximación', 'Toma de contacto', 'Recorrido']);
  });
});

describe('Circuito completo: grading recorded telemetry', () => {
  it('passes the recorded passing circuit and fails the recorded failing one with the same definition', () => {
    expect(grade()).toMatchObject({
      passed: true, invalidReason: null,
      takeoff: { passed: true, runway: { passed: true }, climb: { passed: true } },
      circuit: { passed: true, direction: 'left' },
      approach: { passed: true }, touchdown: { passed: true, touchedDown: true }, rollout: { passed: true },
    });
    expect(gradeFullCircuit(failing.samples, failing.context)).toMatchObject({
      passed: false, invalidReason: null,
      takeoff: { passed: true }, circuit: { passed: true },
      touchdown: { passed: false, touchedDown: true }, rollout: { passed: false },
    });
    expect(FULL_CIRCUIT_LESSON.grade(passing.samples as never, context)).toEqual(grade());
  });

  it('reports measured evidence for each of the five phases', () => {
    const { takeoff, circuit, approach, touchdown, rollout } = grade();
    expect(takeoff!.runway.liftOffTimeSeconds).not.toBeNull();
    expect(takeoff!.climb.sustainedSeconds).toBeGreaterThanOrEqual(criteria.takeoff.climb.minDurationSeconds);
    expect(circuit!.turnDeg).toBeGreaterThanOrEqual(criteria.circuit.minTurnDeg);
    expect(circuit!.peakHeightM).toBeGreaterThanOrEqual(criteria.circuit.minPeakHeightM);
    expect(circuit!.peakHeightM).toBeLessThanOrEqual(criteria.circuit.maxPeakHeightM);
    expect(circuit!.maxRangeM).toBeLessThanOrEqual(criteria.circuit.maxRangeM);
    expect(circuit!.peakBankDeg).toBeLessThanOrEqual(criteria.circuit.maxPeakBankDeg);
    expect(circuit!.minAirspeedMs).toBeGreaterThanOrEqual(criteria.circuit.minAirspeedMs);
    expect(approach!.maxOffsetM).toBeLessThanOrEqual(criteria.approach.maxOffsetM);
    expect(touchdown!.xM!).toBeGreaterThanOrEqual(criteria.touchdown.zoneNearXM);
    expect(touchdown!.sinkRateMs!).toBeLessThanOrEqual(criteria.touchdown.maxSinkRateMs);
    expect(rollout!.finalSpeedMs!).toBeLessThanOrEqual(criteria.rollout.maxFinalSpeedMs);
    const bad = gradeFullCircuit(failing.samples, failing.context);
    expect(bad.touchdown!.sinkRateMs!).toBeGreaterThan(criteria.touchdown.maxSinkRateMs);
  });

  it('pins the measured evidence of both recorded flights', () => {
    const good = grade();
    expect(good.takeoff!.runway).toMatchObject({ advanceM: 28.74625, liftOffTimeSeconds: 3.3 });
    expect(good.takeoff!.climb.peakHeightM).toBeCloseTo(16.067214, 5);
    expect(good.circuit!.turnDeg).toBeCloseTo(359.5187, 3);
    expect(good.circuit!.maxRangeM).toBeCloseTo(185.3038, 3);
    expect(good.circuit!.peakBankDeg).toBeCloseTo(27.1359, 3);
    expect(good.circuit!.minAirspeedMs).toBeCloseTo(11.324554, 5);
    expect(good.approach).toMatchObject({ minAirspeedMs: 11.324554, maxAirspeedMs: 13.080928, maxOffsetM: 2.892235 });
    expect(good.touchdown).toMatchObject({ timeSeconds: 55.2, xM: 7.560959 });
    expect(good.touchdown!.sinkRateMs).toBeCloseTo(0.662658, 5);
    expect(good.rollout!.endXM).toBeCloseTo(36.654136, 5);
    const bad = gradeFullCircuit(failing.samples, failing.context);
    expect(bad.circuit!.turnDeg).toBeCloseTo(354.2446, 3);
    expect(bad.approach).toMatchObject({ passed: false, maxAirspeedMs: 15.423233 });
    expect(bad.approach!.maxOffsetM).toBeCloseTo(38.014369, 5);
    expect(bad.touchdown).toMatchObject({ timeSeconds: 49.6, xM: -58.179564 });
    expect(bad.touchdown!.sinkRateMs).toBeCloseTo(2.78802, 5);
    expect(bad.rollout!.maxOffsetM).toBeCloseTo(8.006783, 5);
  });

  it('finds the touchdown of the landing, not the ground roll that starts the attempt', () => {
    const { touchdown, takeoff } = grade();
    expect(touchdown!.timeSeconds!).toBeGreaterThan(takeoff!.runway.liftOffTimeSeconds! + 20);
    expect(touchdown!.timeSeconds).toBe(passing.samples[landIndex(passing.samples)]!.time);
  });

  it('fails the takeoff alone when the ground roll leaves the runway', () => {
    const veered = passing.samples.map((sample) => sample.time === 1 ? { ...sample, position: { ...sample.position, y: 4 } } : sample);
    expect(grade(veered)).toMatchObject({
      passed: false, takeoff: { passed: false, runway: { passed: false } },
      circuit: { passed: true }, touchdown: { passed: true }, rollout: { passed: true },
    });
  });

  it('fails the circuit alone when the pilot does not fly around the field', () => {
    const land = landIndex(passing.samples);
    const lift = liftIndex(passing.samples);
    const flatHeading = passing.samples.map((sample, index) =>
      index > lift + 40 && index < land - 100 ? { ...sample, attitude: { w: 1, x: 0, y: 0, z: 0 } } : sample);
    expect(grade(flatHeading).circuit).toMatchObject({ passed: false });
    const far = passing.samples.map((sample, index) => index === lift + 100 ? { ...sample, position: { ...sample.position, y: 300 } } : sample);
    expect(grade(far)).toMatchObject({ passed: false, circuit: { passed: false }, takeoff: { passed: true } });
    expect(grade(far).circuit!.maxRangeM).toBeGreaterThan(criteria.circuit.maxRangeM);
    const slow = passing.samples.map((sample, index) => index === lift + 100 ? { ...sample, airspeed: 9 } : sample);
    expect(grade(slow)).toMatchObject({ passed: false, circuit: { passed: false } });
    const low = passing.samples.map((sample) => -sample.position.z > 10 ? { ...sample, position: { ...sample.position, z: -10 } } : sample);
    expect(grade(low).circuit).toMatchObject({ passed: false });
    const high = passing.samples.map((sample, index) => index === lift + 100 ? { ...sample, position: { ...sample.position, z: -90 } } : sample);
    expect(grade(high).circuit).toMatchObject({ passed: false });
  });

  it('fails the approach alone when the final is off the centreline', () => {
    const land = landIndex(passing.samples);
    const wide = passing.samples.map((sample, index) => index === land - 30 ? { ...sample, position: { ...sample.position, y: 6 } } : sample);
    expect(grade(wide)).toMatchObject({ passed: false, approach: { passed: false }, touchdown: { passed: true } });
  });

  it('fails the touchdown alone when it is too hard or outside the zone', () => {
    const land = landIndex(passing.samples);
    const hard = passing.samples.map((sample, index) => index === land - 1 ? { ...sample, velocity: { ...sample.velocity, z: 2 } } : sample);
    expect(grade(hard)).toMatchObject({ passed: false, circuit: { passed: true }, touchdown: { passed: false }, rollout: { passed: true } });
    const long = mapFrom(passing.samples, land - 1, ({ position }) => ({ position: { ...position, x: position.x + 100 } }));
    expect(grade(long)).toMatchObject({ passed: false, touchdown: { passed: false } });
  });

  it('fails the rollout alone when the aircraft bounces or has not stopped', () => {
    const land = landIndex(passing.samples);
    const bounced = mapFrom(passing.samples, land + 3, ({ position }) => ({ position: { ...position, z: -1 } }));
    expect(grade(bounced)).toMatchObject({ passed: false, touchdown: { passed: true }, rollout: { passed: false } });
    expect(grade(passing.samples.slice(0, land + 10)).rollout).toMatchObject({ passed: false });
  });

  it('reports no touchdown when the circuit is never completed by a landing', () => {
    const land = landIndex(passing.samples);
    const result = grade(passing.samples.slice(0, land - 20));
    expect(result).toMatchObject({
      passed: false, takeoff: { passed: true },
      touchdown: { passed: false, touchedDown: false, timeSeconds: null }, rollout: { passed: false },
    });
  });

  it('invalidates wrong conditions and incomplete, gapped, unordered or non-finite telemetry', () => {
    for (const override of [{ windOn: true }, { cameraMode: 'chase' }, { aircraftId: 'other' }, { configurationId: 'other' }]) {
      expect(grade(passing.samples, override)).toMatchObject({ passed: false, invalidReason: 'conditions' });
    }
    const broken = [
      [], passing.samples.slice(20), passing.samples.filter(({ time }) => time !== 12),
      [...passing.samples, ...passing.samples],
      passing.samples.map((sample, index) => index === 3 ? { ...sample, velocity: { ...sample.velocity, z: Number.NaN } } : sample),
    ];
    for (const samples of broken) {
      expect(grade(samples)).toMatchObject({
        passed: false, invalidReason: 'telemetry', takeoff: null, circuit: null, approach: null, touchdown: null, rollout: null,
      });
    }
  });

  it('does not pass a crashed attempt even when the telemetry alone would', () => {
    expect(grade(passing.samples, { crashed: true })).toMatchObject({
      passed: false, invalidReason: 'crashed', takeoff: { passed: true }, circuit: { passed: true }, rollout: { passed: true },
    });
  });

  it('is repeatable and leaves the caller telemetry untouched', () => {
    const before = JSON.stringify(passing.samples);
    expect(grade()).toEqual(grade());
    expect(JSON.stringify(passing.samples)).toBe(before);
  });
});
