import { expect, it } from 'vitest';

import { AIRCRAFT, AppFlight, stripState } from '../../src/app/flight';
import { flightStatusRow } from '../../src/app/hud';
import { createDamageState, recordImpact, stepWithDamage } from '../../src/core/damage';
import { NEUTRAL_CONTROLS } from '../../src/core/forces';
import { quatFromAxisAngle, vec3 } from '../../src/core/frames';
import { initialState, step as stepWithoutDamage } from '../../src/core/simulation';
import { CONFIGURATION_ENTRIES } from '../../src/data/config';
import { buildAirframe, disposeAirframe } from '../../src/render/airframe';

const bankedDescent = initialState({
  position: vec3(0, 0, -0.55),
  attitude: quatFromAxisAngle(vec3(1, 0, 0), 0.75),
  velocity: vec3(13, 0, 6),
});

it('carries wing damage into the physical propeller strike, then keeps stepping and restarts cleanly', () => {
  const flight = new AppFlight();
  flight.state = bankedDescent;
  const trace = [];
  for (let step = 0; step < 250 && !flight.crashed && flight.damage.propeller < 1; step++) {
    const before = flight.state;
    flight.stepOnce();
    if (flight.impacts.length > 0) {
      trace.push({ before, state: flight.state, damage: flight.damage, impacts: flight.impacts });
    }
  }
  const first = trace[0];
  if (first === undefined) throw new Error('missing first impact');
  expect(first.impacts.map(({ zone }) => zone)).toEqual(['wing']);
  expect(first.damage.wing).toBeGreaterThan(0);
  expect(first.damage.propeller).toBe(0);
  expect(first.state.rates.y).toBeLessThan(stepWithoutDamage(AIRCRAFT, first.before, NEUTRAL_CONTROLS).rates.y);
  expect(flight.damage.wing).toBeGreaterThanOrEqual(first.damage.wing);
  expect(flight.impacts.some(({ zone }) => zone === 'propeller')).toBe(true);
  expect(flight.damage.propeller).toBe(1);
  expect(flight.propellerLost).toBe(true);
  expect(flight.crashed).toBe(false);
  expect(flight.state.thrust).toBe(0);
  const final = flight.state;
  const recording = flight.telemetry.frames();
  expect(recording.flatMap(({ contacts }) => contacts).map(({ zone }) => zone)).toEqual(
    trace.flatMap(({ impacts }) => impacts).map(({ zone }) => zone),
  );
  expect(flight.telemetry.latest()?.damage).toEqual({ modelled: true, zones: flight.damage });
  flight.controls = { ...NEUTRAL_CONTROLS, throttle: 1 };
  flight.stepOnce();
  expect(flight.state.time).toBeGreaterThan(final.time);
  expect(flight.state.thrust).toBe(0);
  expect(flight.impacts.some(({ zone }) => zone === 'propeller')).toBe(false);
  flight.reset();
  expect(flight.damage).toEqual(createDamageState());
  expect(flight.impacts).toEqual([]);
  expect(flight.propellerLost).toBe(false);
  expect(flight.crashed).toBe(false);
  expect(flight.state).toEqual(stripState(AIRCRAFT));
  expect(flight.telemetry.size()).toBe(1);
  expect(flight.telemetry.latest()?.contacts).toEqual([]);
  flight.stepOnce();
  expect(flight.state.time).toBeGreaterThan(0);
});

it('still stops the flight on a destroyed motor mount', () => {
  const flight = new AppFlight();
  flight.state = initialState({
    position: vec3(0, 0, -0.53),
    attitude: quatFromAxisAngle(vec3(0, 1, 0), -Math.PI / 2),
    velocity: vec3(0, 0, 5),
    thrust: 2,
  });
  flight.stepOnce();
  expect(flight.damage.motorMount).toBe(1);
  expect(flight.damage.propeller).toBe(0);
  expect(flight.crashed).toBe(true);
  expect(flight.state.thrust).toBe(0);
  const stopped = flight.state;
  const recording = flight.telemetry.frames();
  flight.stepOnce();
  expect(flight.state).toBe(stopped);
  expect(flight.telemetry.frames()).toEqual(recording);
});

it('preserves ordinary wind and control behavior away from contact', () => {
  const flight = new AppFlight(true);
  const start = initialState({ position: vec3(0, 0, -20), velocity: vec3(13, 0, 0) });
  flight.state = start;
  flight.controls = { ...NEUTRAL_CONTROLS, aileron: 0.2, throttle: 0.5 };
  const expected = stepWithoutDamage(AIRCRAFT, start, flight.controls, flight.atmosphere);
  flight.stepOnce();
  expect(flight.state).toEqual(expected);
  expect(flight.impacts).toEqual([]);
  expect(flight.damage).toEqual(createDamageState());
  expect(flight.crashed).toBe(false);
});

it('uses the selected material threshold and discards the previous flight on selection', () => {
  const balsa = CONFIGURATION_ENTRIES.find(({ configuration }) => configuration.selection.structure === 'balsa');
  if (balsa === undefined) throw new Error('missing balsa configuration');
  const flight = new AppFlight();
  flight.state = bankedDescent;
  for (let step = 0; step < 250 && !flight.crashed && flight.damage.propeller < 1; step++) flight.stepOnce();
  expect(flight.damage.propeller).toBe(1);
  expect(flight.crashed).toBe(false);
  flight.selectAircraft(balsa.aircraft);
  expect(flight.damage).toEqual(createDamageState());
  expect(flight.impacts).toEqual([]);
  expect(flight.crashed).toBe(false);
  expect(flight.state).toEqual(stripState(balsa.aircraft));
  const start = { ...bankedDescent, velocity: vec3(13, 0, 3) };
  flight.state = start;
  for (let step = 0; step < 50; step++) {
    const intact = createDamageState();
    const expected = stepWithDamage(balsa.aircraft, flight.state, NEUTRAL_CONTROLS, intact, flight.atmosphere, 0, balsa.damageThresholdProxy);
    const unscaled = stepWithDamage(balsa.aircraft, flight.state, NEUTRAL_CONTROLS, intact, flight.atmosphere);
    flight.stepOnce();
    expect(flight.damage).toEqual(expected.damage);
    if (expected.damage.wing !== unscaled.damage.wing) return;
    expect(flight.damage).toEqual(intact);
  }
  throw new Error('fixture did not distinguish the configuration threshold');
});

it('shows only damaged zones and clears the markers when the flight restarts', () => {
  const model = buildAirframe(AIRCRAFT);
  try {
    const intact = createDamageState();
    const zones = ['wing', 'gear', 'propeller', 'motorMount'] as const;
    for (const zone of zones) {
      model.setDamage(recordImpact(intact, zone, 10));
      for (const candidate of zones) {
        expect(model.group.getObjectByName(`damage-${candidate}`)?.visible).toBe(candidate === zone);
      }
    }
    model.setDamage(recordImpact(intact, 'propeller', 0.18));
    expect(model.propeller.visible).toBe(true);
    model.setDamage(recordImpact(intact, 'propeller', 10));
    model.update(bankedDescent, 0.04, { ...NEUTRAL_CONTROLS, throttle: 1 });
    expect(model.propeller.visible).toBe(false);
    expect(model.group.getObjectByName('propellerDisc')?.visible).toBe(false);
    model.setDamage(intact);
    expect(model.propeller.visible).toBe(true);
    expect(model.group.getObjectByName('propellerDisc')?.visible).toBe(true);
    for (const zone of zones) expect(model.group.getObjectByName(`damage-${zone}`)?.visible).toBe(false);
  } finally {
    disposeAirframe(model);
  }
});

it('shows one crash or restart notice, and nothing during an ordinary flight', () => {
  expect(flightStatusRow(false, false)).toBeUndefined();
  expect(flightStatusRow(false, false, true)).toEqual({ label: 'Flight', value: 'Propeller lost — glide and land' });
  expect(flightStatusRow(true, false, true)).toEqual({ label: 'Flight', value: 'Crashed — press R to restart' });
  expect(flightStatusRow(true, false)).toEqual({ label: 'Flight', value: 'Crashed — press R to restart' });
  expect(flightStatusRow(false, true)).toEqual({ label: 'Flight', value: 'Restarted on the strip' });
});
