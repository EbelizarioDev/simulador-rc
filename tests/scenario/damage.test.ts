import { expect, it } from 'vitest';

import { thrustAxisOffset } from '../../src/core/aircraft';
import { createDamageState, hasCriticalDamage, recordImpact, stepWithDamage } from '../../src/core/damage';
import { NEUTRAL_CONTROLS } from '../../src/core/forces';
import { quatFromAxisAngle, rotateBodyToWorld, vec3 } from '../../src/core/frames';
import { initialState, step } from '../../src/core/simulation';
import { loadAircraft, lowestClearance, pitchOf, restHeightOf, STEPS_PER_SECOND, trimmedState } from './harness';

it('a low banked descent clips a wing, pitches the nose down and destroys the propeller', () => {
  const aircraft = loadAircraft();
  const start = initialState({
    position: vec3(0, 0, -0.55),
    attitude: quatFromAxisAngle(vec3(1, 0, 0), 0.75),
    velocity: vec3(13, 0, 6),
    thrust: 2,
  });

  function fly() {
    let state = start;
    let damage = createDamageState();
    const trace = [];
    for (let i = 0; i < STEPS_PER_SECOND && damage.propeller < 1 && !hasCriticalDamage(damage); i++) {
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
  expect(hasCriticalDamage(flight.damage)).toBe(false);
  expect(noseStrike.state.thrust).toBe(0);
  // Replay that exact approach with the disc already gone: it cannot hit or support the plane.
  const withoutProp = stepWithDamage(aircraft, noseStrike.before, NEUTRAL_CONTROLS, flight.damage);
  expect(withoutProp.impacts.some(({ zone }) => zone === 'propeller')).toBe(false);
  expect(withoutProp.state.position.z).toBeGreaterThan(noseStrike.state.position.z);
  expect(fly()).toEqual(flight);
});

it('glides, flares and rolls to a stop after propeller loss even with the throttle held open', () => {
  const aircraft = loadAircraft();
  const start = { ...trimmedState(aircraft), position: vec3(0, 0, -55) };
  const lost = recordImpact(createDamageState(), 'propeller', 10);

  /** The held glide stick the approach settles on before the flare. */
  const GLIDE_ELEVATOR = 0.6;

  function land(flare: number | null) {
    let state = start;
    let damage = lost;
    let maxThrust = 0;
    let propContacts = 0;
    let touchdown: typeof start | undefined;
    // Settle at a held glide stick position before pulling into the flare.
    for (let i = 0; i < 90 * STEPS_PER_SECOND && !hasCriticalDamage(damage); i++) {
      const flareNow = flare !== null && -state.position.z - restHeightOf(aircraft) < 1;
      const elevator = touchdown === undefined ? (flareNow ? flare : GLIDE_ELEVATOR) : 0;
      const result = stepWithDamage(aircraft, state, { ...NEUTRAL_CONTROLS, throttle: 1, elevator }, damage,
        undefined, touchdown === undefined ? 0 : 1);
      maxThrust = Math.max(maxThrust, result.state.thrust);
      propContacts += result.impacts.filter(({ zone }) => zone === 'propeller').length;
      if (touchdown === undefined && lowestClearance(aircraft, result.state) < 1e-4) touchdown = state;
      ({ state, damage } = result);
      if (touchdown !== undefined && Math.hypot(state.velocity.x, state.velocity.y) < 0.02) break;
    }
    if (touchdown === undefined) throw new Error(`missing wheel touchdown at t=${state.time}, z=${state.position.z}`);
    return { touchdown, state, damage, maxThrust, propContacts };
  }

  /**
   * The flare is solved for the airframe instead of being a fixed 0.85: the way
   * `tests/scenario/landing.test.ts` solves it, sweeping the stick a pilot would
   * try and keeping the least touchdown sink. A stick position is not a property
   * of the airframe, and T4 raised the elevator's authority (A11 0.5 -> 0.70), so
   * the fixed 0.85 now over-rotates and meets the strip *harder* than the approach
   * it was meant to arrest — which is what broke this test's two comparisons.
   */
  const FLARE_SWEEP = [GLIDE_ELEVATOR, 0.7, 0.8, 0.9];
  const SOLVED_FLARE = FLARE_SWEEP
    .map((flare) => ({ flare, result: land(flare) }))
    .reduce((best, next) => (next.result.touchdown.velocity.z < best.result.touchdown.velocity.z ? next : best));

  const flared = SOLVED_FLARE.result;
  const unflared = land(null);
  expect(SOLVED_FLARE.flare).toBeCloseTo(0.7, 2);
  // Measured: the solved 0.70 flare meets the strip at 0.573 m/s of sink where the
  // approach flown on meets it at 0.932, so the flare does what it is for. The old
  // fixed 0.85 no longer does: it arrives at 1.097, steeper than no flare at all.
  expect(land(0.85).touchdown.velocity.z).toBeGreaterThan(unflared.touchdown.velocity.z);
  expect(hasCriticalDamage(flared.damage)).toBe(false);
  expect(flared.damage.propeller).toBe(1);
  expect(flared.maxThrust).toBe(0);
  expect(flared.propContacts).toBe(0);
  expect(flared.touchdown.position.x).toBeGreaterThan(30);
  expect(pitchOf(flared.touchdown)).toBeGreaterThan(pitchOf(unflared.touchdown));
  expect(flared.touchdown.velocity.z).toBeLessThan(unflared.touchdown.velocity.z);
  expect(lowestClearance(aircraft, flared.state)).toBeCloseTo(0, 3);
  expect(Math.hypot(flared.state.velocity.x, flared.state.velocity.y)).toBeLessThan(0.02);
});
