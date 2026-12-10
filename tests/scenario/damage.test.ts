import { expect, it } from 'vitest';

import { thrustAxisOffset } from '../../src/core/aircraft';
import { createDamageState, hasCriticalDamage, stepWithDamage } from '../../src/core/damage';
import { NEUTRAL_CONTROLS } from '../../src/core/forces';
import { quatFromAxisAngle, rotateBodyToWorld, vec3 } from '../../src/core/frames';
import { initialState, step } from '../../src/core/simulation';
import { loadAircraft, pitchOf, STEPS_PER_SECOND } from './harness';

it('a low banked descent clips a wing, pitches the nose down and destroys the propeller', () => {
  const aircraft = loadAircraft();
  const start = initialState({
    position: vec3(0, 0, -0.55),
    attitude: quatFromAxisAngle(vec3(1, 0, 0), 0.75),
    velocity: vec3(13, 0, 6),
  });

  function fly() {
    let state = start;
    let damage = createDamageState();
    const trace = [];
    for (let i = 0; i < STEPS_PER_SECOND && !hasCriticalDamage(damage); i++) {
      const result = stepWithDamage(aircraft, state, NEUTRAL_CONTROLS, damage);
      if (result.impacts.length > 0) {
        trace.push({ before: state, ...result });
      }
      ({ state, damage } = result);
    }
    return { trace, damage };
  }

  const flight = fly();
  const first = flight.trace[0];
  expect(first?.impacts.map(({ zone }) => zone)).toEqual(['wing']);
  expect(first?.damage.wing).toBeGreaterThan(0);
  expect(first?.damage.propeller).toBe(0);
  if (first === undefined) throw new Error('missing wing strike');
  expect(first.state.rates.y).toBeLessThan(step(aircraft, first.before, NEUTRAL_CONTROLS).rates.y);
  const noseStrike = flight.trace.find(({ impacts }) => impacts.some(({ zone }) => zone === 'propeller'));
  if (noseStrike === undefined) throw new Error('missing propeller strike at the motor nose');
  expect(noseStrike.state.time).toBeGreaterThan(first.state.time);
  expect(pitchOf(noseStrike.state)).toBeLessThan(pitchOf(first.state));
  const motorZ = (state: typeof start) =>
    state.position.z + rotateBodyToWorld(state.attitude, thrustAxisOffset(aircraft)).z;
  expect(motorZ(noseStrike.state)).toBeGreaterThan(motorZ(first.state));
  expect(flight.damage.propeller).toBe(1);
  expect(hasCriticalDamage(flight.damage)).toBe(true);
  expect(fly()).toEqual(flight);
});
