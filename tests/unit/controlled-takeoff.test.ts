import { describe, expect, it } from 'vitest';
import { gradeControlledTakeoff, CONTROLLED_TAKEOFF } from '../../src/lessons/controlled-takeoff';
import passing from '../fixtures/lessons/controlled-takeoff-passing.json';
import failing from '../fixtures/lessons/controlled-takeoff-failing.json';

const context = passing.context;
const grade = (samples = passing.samples) => gradeControlledTakeoff(samples, context);

describe('Despegue controlado', () => {
  it('grades both recorded trajectories with one definition and reports both phases', () => {
    expect(CONTROLLED_TAKEOFF).toMatchObject({ title: 'Despegue controlado', provisional: true, passCondition: 'all' });
    expect(grade()).toMatchObject({
      passed: true, invalidReason: null,
      runway: { passed: true, advanceM: 22.157392, maxOffsetM: 0.000058, liftOffTimeSeconds: 2.8 },
      climb: { passed: true, peakHeightM: 18.367873 },
    });
    expect(gradeControlledTakeoff(failing.samples, failing.context)).toMatchObject({
      passed: false, invalidReason: null,
      runway: { passed: true, advanceM: 39.568983, maxOffsetM: 0.000455, liftOffTimeSeconds: null },
      climb: { passed: false, peakHeightM: 0.133, sustainedSeconds: 0 },
    });
    expect(grade()).toEqual(grade());
  });

  it('rejects parking, including a parked attempt of the same duration as the passing flight', () => {
    const parked = { position: { x: 0, y: 0, z: -0.133 }, velocity: { x: 0, y: 0, z: 0 } };
    expect(grade(passing.samples.map(({ time }) => ({ time, ...parked })))).toMatchObject({
      passed: false, invalidReason: null,
      runway: { passed: false, advanceM: 0, liftOffTimeSeconds: null },
      climb: { passed: false, sustainedSeconds: 0 },
    });
  });

  it('does not let later climb erase a runway excursion or wrong track', () => {
    for (const change of [{ position: { x: 12.8, y: 3.01, z: -0.135 } }, { velocity: { x: 10, y: 4, z: 0 } }]) {
      const samples = passing.samples.map(frame => frame.time === 2 ? { ...frame, ...change } : frame);
      expect(grade(samples)).toMatchObject({ passed: false, invalidReason: null, runway: { passed: false }, climb: { passed: true } });
    }
  });

  it('requires a continuous climb, not isolated positive rates', () => {
    const samples = passing.samples.map((frame, i) => i % 5 === 0
      ? { ...frame, velocity: { ...frame.velocity, z: 0 } } : frame);
    expect(grade(samples)).toMatchObject({ passed: false, runway: { passed: true }, climb: { passed: false, peakHeightM: 18.367873 } });
  });

  it('invalidates wrong conditions or an incomplete, gapped, or unordered attempt', () => {
    for (const override of [{ windOn: true }, { cameraMode: 'chase' }, { aircraftId: 'other' }, { configurationId: 'other' }]) {
      expect(gradeControlledTakeoff(passing.samples, { ...context, ...override })).toMatchObject({ passed: false, invalidReason: 'conditions' });
    }
    for (const samples of [[], passing.samples.slice(20), passing.samples.filter(f => f.time !== 2), [...passing.samples, ...passing.samples]]) {
      expect(grade(samples)).toMatchObject({ passed: false, invalidReason: 'telemetry' });
    }
    expect(gradeControlledTakeoff(passing.samples, { ...context, crashed: true })).toMatchObject({
      passed: false, invalidReason: 'crashed', runway: { passed: true }, climb: { passed: true },
    });
  });
});
