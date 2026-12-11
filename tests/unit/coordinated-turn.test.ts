import { describe, expect, it } from 'vitest';
import { quatFromAxisAngle, quatMultiply, type Quat } from '../../src/core/frames';
import {
  COORDINATED_TURN, COORDINATED_TURN_LESSON, gradeCoordinatedTurn,
} from '../../src/lessons/coordinated-turn';
import passing from '../fixtures/lessons/coordinated-turn-passing.json';
import failing from '../fixtures/lessons/coordinated-turn-failing.json';

const context = passing.context;
type Sample = (typeof passing.samples)[number];
const grade = (samples: readonly Sample[] = passing.samples, override = {}) =>
  gradeCoordinatedTurn(samples, { ...context, ...override });
const decimal = (value: number) => String(value).replace('-', '−').replace('.', ',');
const DEG = Math.PI / 180;
const yaw = (degrees: number) => quatFromAxisAngle({ x: 0, y: 0, z: 1 }, degrees * DEG);
const roll = (degrees: number) => quatFromAxisAngle({ x: 1, y: 0, z: 0 }, degrees * DEG);
const withAttitude = (samples: readonly Sample[], index: number, attitude: Quat) =>
  samples.map((sample, i) => i === index ? { ...sample, attitude } : sample);
/** The same flight mirrored about the north axis: a right turn instead of a left one. */
const mirrored = passing.samples.map((sample) => ({
  ...sample,
  position: { ...sample.position, y: -sample.position.y },
  velocity: { ...sample.velocity, y: -sample.velocity.y },
  attitude: { w: sample.attitude.w, x: -sample.attitude.x, y: sample.attitude.y, z: -sample.attitude.z },
  sideslip: -sample.sideslip,
}));

describe('Viraje coordinado con altura constante: criteria shown before flight', () => {
  it('declares the lesson as provisional data with the arc requirements', () => {
    expect(COORDINATED_TURN).toMatchObject({
      id: 'coordinated-turn', title: 'Viraje coordinado con altura constante', provisional: true, passCondition: 'all',
      requirements: { aircraftId: 'ranger-v2-1220', configurationId: 'foam-electric-tricycle', windOn: false, cameraMode: 'pilot-station' },
    });
    expect(COORDINATED_TURN_LESSON).toMatchObject({ id: 'coordinated-turn', definition: COORDINATED_TURN });
  });

  it('states every threshold of every criterion in the text the viewer can display', () => {
    for (const criterion of Object.values(COORDINATED_TURN.criteria)) {
      for (const value of Object.values(criterion).filter((entry): entry is number => typeof entry === 'number')) {
        expect(criterion.summary).toContain(decimal(value));
      }
    }
    expect(Object.values(COORDINATED_TURN.criteria).map(({ label }) => label)).toEqual(['Viraje', 'Altura', 'Coordinación']);
  });
});

describe('Viraje coordinado con altura constante: grading recorded telemetry', () => {
  it('passes the recorded passing flight and fails the recorded failing one with the same definition', () => {
    expect(grade()).toMatchObject({
      passed: true, invalidReason: null,
      turn: { passed: true, startedAtStation: true, direction: 'left' },
      altitude: { passed: true }, coordination: { passed: true },
    });
    expect(gradeCoordinatedTurn(failing.samples, failing.context)).toMatchObject({
      passed: false, invalidReason: null,
      turn: { passed: true, startedAtStation: true, direction: 'left' },
      altitude: { passed: false }, coordination: { passed: true },
    });
    expect(COORDINATED_TURN_LESSON.grade(passing.samples as never, context)).toEqual(grade());
  });

  it('reports measured evidence for the turn, the altitude and the coordination', () => {
    const { turn, altitude, coordination } = grade();
    const { criteria } = COORDINATED_TURN;
    expect(turn!.headingChangeDeg).toBeGreaterThanOrEqual(criteria.turn.minHeadingChangeDeg);
    expect(turn!.peakBankDeg).toBeGreaterThanOrEqual(criteria.turn.minPeakBankDeg);
    expect(turn!.peakBankDeg).toBeLessThanOrEqual(criteria.turn.maxPeakBankDeg);
    expect(turn!.finalBankDeg).toBeLessThanOrEqual(criteria.turn.maxFinalBankDeg);
    expect(turn!.minAirspeedMs).toBeGreaterThanOrEqual(criteria.turn.minAirspeedMs);
    expect(altitude!.maxDeviationM).toBeLessThanOrEqual(criteria.altitude.maxDeviationM);
    expect(coordination!.bankedSeconds).toBeGreaterThan(0);
    expect(coordination!.maxSideslipDeg!).toBeLessThanOrEqual(criteria.coordination.maxSideslipDeg);
    const bad = gradeCoordinatedTurn(failing.samples, failing.context);
    expect(bad.altitude!.maxDeviationM).toBeGreaterThan(criteria.altitude.maxDeviationM);
  });

  it('pins the measured evidence of both recorded flights', () => {
    const good = grade();
    expect(good.turn!.headingChangeDeg).toBeCloseTo(102.1314, 3);
    expect(good.turn!.peakBankDeg).toBeCloseTo(28.6542, 3);
    expect(good.turn!.finalBankDeg).toBeCloseTo(0, 3);
    expect(good.turn!.minAirspeedMs).toBeCloseTo(12.727398, 5);
    expect(good.altitude!.maxDeviationM).toBeCloseTo(1.171661, 5);
    expect(good.coordination!.maxSideslipDeg).toBeCloseTo(1.1629, 3);
    expect(good.coordination!.bankedSeconds).toBeCloseTo(4.7, 6);
    const bad = gradeCoordinatedTurn(failing.samples, failing.context);
    expect(bad.turn!.headingChangeDeg).toBeCloseTo(103.2943, 3);
    expect(bad.turn!.peakBankDeg).toBeCloseTo(32.3235, 3);
    expect(bad.altitude!.maxDeviationM).toBeCloseTo(8.94258, 5);
    expect(bad.coordination!.maxSideslipDeg).toBeCloseTo(1.3243, 3);
  });

  it('grades a right turn the same way, reporting its direction', () => {
    expect(grade(mirrored)).toMatchObject({ passed: true, turn: { passed: true, direction: 'right' } });
    expect(grade(mirrored).turn!.headingChangeDeg).toBeCloseTo(grade().turn!.headingChangeDeg, 6);
  });

  it('fails the coordination alone when the airframe slips while banked', () => {
    const skidding = passing.samples.map((sample, index) => index === 20 ? { ...sample, sideslip: 12 * DEG } : sample);
    expect(grade(skidding)).toMatchObject({
      passed: false, turn: { passed: true }, altitude: { passed: true }, coordination: { passed: false },
    });
    expect(grade(skidding).coordination!.maxSideslipDeg).toBeCloseTo(12, 6);
  });

  it('ignores sideslip while the wings are level', () => {
    const lastIndex = passing.samples.length - 1;
    const slipping = passing.samples.map((sample, index) => index === lastIndex ? { ...sample, sideslip: 20 * DEG } : sample);
    expect(grade(slipping)).toMatchObject({ passed: true, coordination: { passed: true } });
  });

  it('fails the altitude alone when the height moves more than the band', () => {
    const sunk = passing.samples.map((sample) => sample.time >= 8 ? { ...sample, position: { ...sample.position, z: sample.position.z + 6 } } : sample);
    expect(grade(sunk)).toMatchObject({ passed: false, turn: { passed: true }, altitude: { passed: false }, coordination: { passed: true } });
  });

  it('fails the turn when it is too small, too shallow or too steep', () => {
    const early = passing.samples.filter(({ time }) => time <= 2);
    expect(grade(early)).toMatchObject({ passed: false, turn: { passed: false, direction: 'left' } });
    const steep = withAttitude(passing.samples, 15, quatMultiply(yaw(-60), roll(-50)));
    expect(grade(steep).turn).toMatchObject({ passed: false });
    expect(grade(steep).turn!.peakBankDeg).toBeGreaterThan(45);
    expect(grade(passing.samples.map((sample) => ({ ...sample, attitude: yaw(0) }))).turn).toMatchObject({ passed: false, headingChangeDeg: 0, direction: null });
  });

  it('fails the turn when the wings are not levelled again or the airspeed drops too low', () => {
    const last = passing.samples.length - 1;
    const banked = withAttitude(passing.samples, last, quatMultiply(passing.samples[last]!.attitude, roll(20)));
    expect(grade(banked)).toMatchObject({ passed: false, turn: { passed: false }, altitude: { passed: true } });
    expect(grade(banked).turn!.finalBankDeg).toBeGreaterThan(10);
    const slow = passing.samples.map((sample, index) => index === 50 ? { ...sample, airspeed: 9 } : sample);
    expect(grade(slow)).toMatchObject({ passed: false, turn: { passed: false } });
  });

  it('fails the turn that does not start from the declared position', () => {
    const displaced = passing.samples.map((sample) => ({ ...sample, position: { ...sample.position, y: sample.position.y + 20 } }));
    expect(grade(displaced)).toMatchObject({ passed: false, turn: { passed: false, startedAtStation: false } });
  });

  it('invalidates wrong conditions and incomplete, gapped, unordered or non-finite telemetry', () => {
    for (const override of [{ windOn: true }, { cameraMode: 'chase' }, { aircraftId: 'other' }, { configurationId: 'other' }]) {
      expect(grade(passing.samples, override)).toMatchObject({ passed: false, invalidReason: 'conditions' });
    }
    const broken = [
      [], passing.samples.slice(20), passing.samples.filter(({ time }) => time !== 5),
      [...passing.samples, ...passing.samples],
      passing.samples.map((sample, index) => index === 3 ? { ...sample, sideslip: Number.NaN } : sample),
    ];
    for (const samples of broken) {
      expect(grade(samples)).toMatchObject({ passed: false, invalidReason: 'telemetry', turn: null, altitude: null, coordination: null });
    }
  });

  it('does not pass a crashed attempt even when the telemetry alone would', () => {
    expect(grade(passing.samples, { crashed: true })).toMatchObject({
      passed: false, invalidReason: 'crashed', turn: { passed: true }, altitude: { passed: true }, coordination: { passed: true },
    });
  });

  it('is repeatable and leaves the caller telemetry untouched', () => {
    const before = JSON.stringify(passing.samples);
    expect(grade()).toEqual(grade());
    expect(JSON.stringify(passing.samples)).toBe(before);
  });
});
