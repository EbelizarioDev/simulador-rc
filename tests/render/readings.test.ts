/**
 * The instruments, pinned against the terminal demo's.
 *
 * The browser viewer and the terminal demo must read the same state the same way,
 * or the owner would be judging two different aircraft: the demo says 1.16 Vs and
 * the 3D view says something else because one of them rotated the velocity into
 * the body frame wrong. `tools/demo/flight.ts` cannot be imported by the viewer
 * (it reads the data file with `node:fs`, which a browser bundle cannot do), so
 * the readouts are necessarily computed twice — and this file is the proof that
 * the second copy agrees with the first for the same state, in still air and in
 * the model's own wind.
 */

import { describe, expect, it } from 'vitest';

import { STILL_AIR } from '../../src/core/atmosphere';
import { NEUTRAL_CONTROLS } from '../../src/core/forces';
import {
  FORWARD,
  quatFromAxisAngle,
  quatMultiply,
  vec3,
} from '../../src/core/frames';
import { initialState, type FlightState } from '../../src/core/simulation';
import { AIRCRAFT, stripState, windyAir } from '../../src/app/flight';
import { ceilingAlpha, readingsFrom } from '../../src/app/readings';
import { DemoFlight } from '../../tools/demo/flight';

/** The stick the comparison flies with: off-centre on every channel. */
const CONTROLS = { throttle: 0.65, elevator: 0.2, aileron: -0.1, rudder: 0.05 };

/** Three states that exercise the three cases: parked, climbing, and stalled. */
const STATES: readonly { name: string; state: FlightState; brakes: number }[] = [
  { name: 'parked on the strip', state: stripState(AIRCRAFT), brakes: 1 },
  {
    name: 'climbing out with a bank and a pitch attitude',
    state: initialState({
      time: 12.5,
      position: vec3(120, -4, -35),
      velocity: vec3(12, -1, -2),
      attitude: quatMultiply(
        quatFromAxisAngle(vec3(0, 0, 1), 0.4),
        quatFromAxisAngle(vec3(0, 1, 0), 0.15),
      ),
      rates: vec3(0.1, -0.2, 0.05),
      thrust: 3.5,
    }),
    brakes: 0,
  },
  {
    name: 'nose high and slow, past the lift ceiling',
    state: initialState({
      time: 30,
      position: vec3(200, 30, -60),
      velocity: vec3(9, 0, -6),
      attitude: quatFromAxisAngle(vec3(0, 1, 0), 0.5),
      thrust: 1,
    }),
    brakes: 0,
  },
];

function expectReadingsToAgree(
  ours: ReturnType<typeof readingsFrom>,
  theirs: ReturnType<DemoFlight['readings']>,
): void {
  expect(ours.time).toBeCloseTo(theirs.time, 12);
  expect(ours.airspeed).toBeCloseTo(theirs.airspeed, 12);
  expect(ours.groundSpeed).toBeCloseTo(theirs.groundSpeed, 12);
  expect(ours.altitude).toBeCloseTo(theirs.altitude, 12);
  expect(ours.verticalSpeed).toBeCloseTo(theirs.verticalSpeed, 12);
  expect(ours.pitch).toBeCloseTo(theirs.pitch, 12);
  expect(ours.bank).toBeCloseTo(theirs.bank, 12);
  expect(ours.heading).toBeCloseTo(theirs.heading, 12);
  expect(ours.angleOfAttack).toBeCloseTo(theirs.angleOfAttack, 12);
  expect(ours.stalled).toBe(theirs.stalled);
  expect(ours.wheels).toEqual(theirs.wheels);
  expect(ours.airborne).toBe(theirs.airborne);
  expect(ours.stallSpeedMs).toBeCloseTo(theirs.stallSpeedMs, 12);
  expect(ours.airspeedVs).toBeCloseTo(theirs.airspeed / theirs.stallSpeedMs, 12);
  expect(ours.brakes).toBeCloseTo(theirs.brakes, 12);
  expect(ours.thrust).toBeCloseTo(theirs.thrust, 12);
  expect(ours.windSpeed).toBeCloseTo(theirs.windSpeed, 12);
  expect(ours.wind.x).toBeCloseTo(theirs.wind.x, 12);
  expect(ours.wind.y).toBeCloseTo(theirs.wind.y, 12);
  expect(ours.wind.z).toBeCloseTo(theirs.wind.z, 12);
  expect(ours.controls).toEqual(theirs.controls);
}

describe('the browser readouts are the terminal demo’s readouts', () => {
  for (const { name, state, brakes } of STATES) {
    it(`agrees in still air for the state "${name}"`, () => {
      const demo = new DemoFlight(false);
      demo.state = state;
      demo.controls = CONTROLS;
      demo.brakes = brakes;
      expectReadingsToAgree(
        readingsFrom(AIRCRAFT, state, CONTROLS, brakes, STILL_AIR),
        demo.readings(),
      );
    });

    it(`agrees in the model's wind for the state "${name}"`, () => {
      const demo = new DemoFlight(false);
      demo.setWind(true);
      demo.state = state;
      demo.controls = CONTROLS;
      demo.brakes = brakes;
      expectReadingsToAgree(
        readingsFrom(AIRCRAFT, state, CONTROLS, brakes, windyAir()),
        demo.readings(),
      );
    });
  }

  it('reads airspeed through the air mass, not over the ground', () => {
    // A parked airframe in the model's wind has airspeed but no ground speed.
    const state = stripState(AIRCRAFT);
    const readings = readingsFrom(AIRCRAFT, state, NEUTRAL_CONTROLS, 0, windyAir());
    expect(readings.groundSpeed).toBeCloseTo(0, 12);
    expect(readings.airspeed).toBeGreaterThan(0);
  });
});

describe('the readings the HUD leans on', () => {
  it('expresses airspeed as a multiple of the derived stall speed', () => {
    const speed = 12;
    const state = initialState({
      position: vec3(0, 0, -50),
      velocity: vec3(speed, 0, 0),
      attitude: quatFromAxisAngle(vec3(0, 1, 0), 0.1),
    });
    const readings = readingsFrom(AIRCRAFT, state, NEUTRAL_CONTROLS, 0, STILL_AIR);
    expect(readings.stallSpeedMs).toBeCloseTo(7.27, 2);
    expect(readings.airspeedVs).toBeCloseTo(speed / readings.stallSpeedMs, 6);
    expect(readings.airspeedVs).toBeGreaterThan(1.5);
  });

  it('calls the wing stalled only past its own CL max angle', () => {
    const alpha = ceilingAlpha(AIRCRAFT);
    const before = initialState({
      position: vec3(0, 0, -50),
      velocity: vec3(
        10 * Math.cos(alpha - 0.01),
        0,
        10 * Math.sin(alpha - 0.01),
      ),
    });
    const past = initialState({
      position: vec3(0, 0, -50),
      velocity: vec3(
        10 * Math.cos(alpha + 0.01),
        0,
        10 * Math.sin(alpha + 0.01),
      ),
    });
    expect(readingsFrom(AIRCRAFT, before, NEUTRAL_CONTROLS, 0, STILL_AIR).stalled).toBe(
      false,
    );
    expect(readingsFrom(AIRCRAFT, past, NEUTRAL_CONTROLS, 0, STILL_AIR).stalled).toBe(
      true,
    );
  });

  it('reports the lowest wheel’s height, so the strip reads zero', () => {
    const parked = readingsFrom(
      AIRCRAFT,
      stripState(AIRCRAFT),
      NEUTRAL_CONTROLS,
      0,
      STILL_AIR,
    );
    expect(parked.altitude).toBeCloseTo(0, 9);
    expect(parked.airborne).toBe(false);
    expect(parked.wheels).toEqual({ mainLeft: false, mainRight: false, nose: false });

    const flying = readingsFrom(
      AIRCRAFT,
      initialState({ position: vec3(0, 0, -30) }),
      NEUTRAL_CONTROLS,
      0,
      STILL_AIR,
    );
    expect(flying.altitude).toBeCloseTo(30 - 0.133, 3);
    expect(flying.airborne).toBe(true);
  });

  it('keeps the nose direction readable at a 90 degree pitch, where Euler does not', () => {
    const vertical = initialState({
      position: vec3(0, 0, -50),
      velocity: vec3(0, 0, -10),
      attitude: quatFromAxisAngle(vec3(0, 1, 0), Math.PI / 2),
    });
    const readings = readingsFrom(AIRCRAFT, vertical, NEUTRAL_CONTROLS, 0, STILL_AIR);
    expect(Number.isFinite(readings.pitch)).toBe(true);
    expect(Number.isFinite(readings.heading)).toBe(true);
    expect(Number.isFinite(readings.bank)).toBe(true);
    expect(Math.abs(readings.pitch)).toBeCloseTo(Math.PI / 2, 6);
  });
});
