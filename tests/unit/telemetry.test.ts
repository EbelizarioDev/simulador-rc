import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { createDamageState, recordImpact, type ImpactEvent } from '../../src/core/damage';
import { STILL_AIR, constantWind, type Atmosphere } from '../../src/core/atmosphere';
import { validateAircraft, type Aircraft } from '../../src/core/aircraft';
import {
  NEUTRAL_CONTROLS,
  aerodynamicForce,
  thrustForce,
  type ControlInputs,
} from '../../src/core/forces';
import {
  add,
  angleOfAttack,
  magnitude,
  quatFromAxisAngle,
  rotateWorldToBody,
  sideslipAngle,
  sub,
  vec3,
} from '../../src/core/frames';
import {
  FIXED_STEP_SECONDS,
  initialState,
  step,
  type FlightState,
} from '../../src/core/simulation';
import { trimPoint, type TrimPoint } from '../../src/core/trim';
import { G } from '../../src/core/units';
import {
  TELEMETRY_CAPACITY,
  TELEMETRY_PERIOD_SECONDS,
  TELEMETRY_RATE_HZ,
  TELEMETRY_WINDOW_SECONDS,
  createTelemetryRecorder,
  type TelemetryFrame,
  type TelemetryRecorder,
} from '../../src/sim/telemetry';

const RAW = readFileSync(
  new URL('../../src/data/aircraft/ranger-v2-1220.json', import.meta.url),
  'utf8',
);

function load(): Aircraft {
  return validateAircraft(JSON.parse(RAW));
}

function trimOf(aircraft: Aircraft): TrimPoint {
  return trimPoint(aircraft);
}

/** The trim state, so a recording is of a real flight and not of a falling brick. */
function trimmed(aircraft: Aircraft): FlightState {
  const trim = trimOf(aircraft);
  return initialState({
    position: vec3(0, 0, -50),
    velocity: vec3(trim.speedMs, 0, 0),
    attitude: quatFromAxisAngle(vec3(0, 1, 0), trim.alphaRad),
    thrust: thrustForce(aircraft, trim.throttle, trim.speedMs),
  });
}

/** The stick that holds the trim point: centred, at the trim throttle. */
function trimStick(aircraft: Aircraft): ControlInputs {
  return { ...NEUTRAL_CONTROLS, throttle: trimOf(aircraft).throttle };
}

/** A frame, or a loud failure: `noUncheckedIndexedAccess` makes indexing optional. */
function at(frames: readonly TelemetryFrame[], index: number): TelemetryFrame {
  const frame = frames[index];
  if (frame === undefined) {
    throw new Error(`no telemetry frame at ${index} (${frames.length} recorded)`);
  }
  return frame;
}

/** A state, or a loud failure, for the same reason as `at`. */
function stateAt(states: readonly FlightState[], index: number): FlightState {
  const state = states[index];
  if (state === undefined) {
    throw new Error(`no state at ${index} (${states.length} recorded)`);
  }
  return state;
}

interface Recording {
  readonly recorder: TelemetryRecorder;
  /** Every observed state, index 0 being the initial state. */
  readonly states: readonly FlightState[];
  /** The stick used for the step that produced each observed state (index 0 repeats the first). */
  readonly applied: readonly ControlInputs[];
}

/**
 * Fly the core for `seconds`, observing the recorder after every fixed step
 * exactly the way a fixed-step loop does. The states are kept so a test can
 * check which state a frame was sampled from without opening the recorder.
 */
function record(
  aircraft: Aircraft,
  seconds: number,
  initial: FlightState,
  options: {
    readonly stick?: (index: number) => ControlInputs;
    readonly atmosphere?: Atmosphere;
  } = {},
): Recording {
  const atmosphere = options.atmosphere ?? STILL_AIR;
  const stick = options.stick ?? (() => NEUTRAL_CONTROLS);
  const recorder = createTelemetryRecorder({ aircraft, atmosphere });
  const states: FlightState[] = [];
  const applied: ControlInputs[] = [];

  let state = initial;
  const firstStick = stick(0);
  recorder.observe(state, firstStick);
  states.push(state);
  applied.push(firstStick);

  const steps = Math.round(seconds / FIXED_STEP_SECONDS);
  for (let index = 1; index <= steps; index += 1) {
    const controls = stick(index);
    state = step(aircraft, state, controls, atmosphere);
    recorder.observe(state, controls);
    states.push(state);
    applied.push(controls);
  }
  return { recorder, states, applied };
}

/** Every number in a frame, so a test can assert none of them is NaN or infinite. */
function numbersIn(frame: TelemetryFrame): number[] {
  return [
    frame.time,
    frame.position.x,
    frame.position.y,
    frame.position.z,
    frame.velocity.x,
    frame.velocity.y,
    frame.velocity.z,
    frame.attitude.w,
    frame.attitude.x,
    frame.attitude.y,
    frame.attitude.z,
    frame.rates.x,
    frame.rates.y,
    frame.rates.z,
    frame.airspeed,
    frame.angleOfAttack,
    frame.sideslip,
    frame.throttle,
    frame.channels.aileron,
    frame.channels.elevator,
    frame.channels.rudder,
    frame.channels.throttle,
    frame.thrust,
    frame.loadFactor,
  ];
}

describe('the telemetry frame', () => {
  it('records exactly the magnitudes docs/plan.md §3.4 names, and nothing else', () => {
    const aircraft = load();
    const recorder = createTelemetryRecorder({ aircraft });
    recorder.observe(trimmed(aircraft), trimStick(aircraft));
    const frame = at(recorder.frames(), 0);

    expect(Object.keys(frame).sort()).toEqual(
      [
        'airspeed',
        'angleOfAttack',
        'attitude',
        'channels',
        'contacts',
        'damage',
        'loadFactor',
        'position',
        'rates',
        'sideslip',
        'throttle',
        'thrust',
        'time',
        'velocity',
        'wind',
      ].sort(),
    );
    expect(Object.keys(frame.channels).sort()).toEqual(
      ['aileron', 'elevator', 'rudder', 'throttle'].sort(),
    );
  });

  it('records the wind of the air mass at the state\'s own instant (M8, S4)', () => {
    const aircraft = load();
    const state = trimmed(aircraft);

    const still = createTelemetryRecorder({ aircraft });
    still.observe(state, trimStick(aircraft));
    expect(at(still.frames(), 0).wind).toEqual(vec3(0, 0, 0));

    const windy = createTelemetryRecorder({ aircraft, atmosphere: constantWind(vec3(1.5, -2.5, 0)) });
    windy.observe(state, trimStick(aircraft));
    expect(at(windy.frames(), 0).wind).toEqual(vec3(1.5, -2.5, 0));
  });

  it('is measured from the state and the air, never invented', () => {
    const aircraft = load();
    const state = initialState({
      time: 3.5,
      position: vec3(10, -4, -50),
      velocity: vec3(12, 1, 0.5),
      attitude: quatFromAxisAngle(vec3(0, 1, 0), 0.05),
      rates: vec3(0.1, -0.05, 0.2),
      thrust: 3.2,
    });
    const controls: ControlInputs = {
      aileron: 0.25,
      elevator: -0.5,
      rudder: 0.75,
      throttle: 0.6,
    };
    const recorder = createTelemetryRecorder({ aircraft, atmosphere: STILL_AIR });
    recorder.observe(state, controls);
    const frame = at(recorder.frames(), 0);

    // The same quantities, computed here from the core's public functions.
    const airspeedBody = rotateWorldToBody(state.attitude, state.velocity);
    const nonGravityBody = add(
      aerodynamicForce(aircraft, airspeedBody, STILL_AIR.density),
      vec3(state.thrust, 0, 0),
    );
    const weight = aircraft.mass.allUpMass * G;

    expect(frame.time).toBe(3.5);
    expect(frame.position).toEqual(state.position);
    expect(frame.velocity).toEqual(state.velocity);
    expect(frame.attitude).toEqual(state.attitude);
    expect(frame.rates).toEqual(state.rates);
    expect(frame.airspeed).toBeCloseTo(magnitude(airspeedBody), 12);
    expect(frame.angleOfAttack).toBeCloseTo(angleOfAttack(airspeedBody), 12);
    expect(frame.sideslip).toBeCloseTo(sideslipAngle(airspeedBody), 12);
    expect(frame.thrust).toBe(state.thrust);
    expect(frame.loadFactor).toBeCloseTo(-nonGravityBody.z / weight, 12);
    expect(frame.channels).toEqual(controls);
    expect(frame.throttle).toBe(controls.throttle);
    for (const number of numbersIn(frame)) {
      expect(Number.isFinite(number), `non-finite magnitude in ${JSON.stringify(frame)}`).toBe(true);
    }
  });

  it('reads about one g in level flight at trim', () => {
    const aircraft = load();
    const recorder = createTelemetryRecorder({ aircraft });
    recorder.observe(trimmed(aircraft), trimStick(aircraft));
    const frame = at(recorder.frames(), 0);

    expect(frame.loadFactor).toBeCloseTo(1, 2);
    expect(frame.angleOfAttack).toBeCloseTo(trimOf(aircraft).alphaRad, 9);
    expect(frame.airspeed).toBeCloseTo(trimOf(aircraft).speedMs, 9);
  });

  it('measures airspeed against the air mass, not the ground', () => {
    const aircraft = load();
    const air = constantWind(vec3(5, 0, 0));
    const state = initialState({ velocity: vec3(10, 0, 0) });
    const recorder = createTelemetryRecorder({ aircraft, atmosphere: air });
    recorder.observe(state, NEUTRAL_CONTROLS);
    const frame = at(recorder.frames(), 0);

    const expected = rotateWorldToBody(state.attitude, sub(state.velocity, air.windAt(state.time)));
    expect(frame.airspeed).toBeCloseTo(magnitude(expected), 12);
    expect(frame.airspeed).toBeCloseTo(5, 12);
  });

  it('records the applied stick and lever, clamped, so the frame is never out of range', () => {
    const aircraft = load();
    const recorder = createTelemetryRecorder({ aircraft });
    recorder.observe(trimmed(aircraft), {
      aileron: 2,
      elevator: -3,
      rudder: Number.NaN,
      throttle: 5,
    });
    const frame = at(recorder.frames(), 0);

    expect(frame.channels).toEqual({ aileron: 1, elevator: -1, rudder: 0, throttle: 1 });
    expect(frame.throttle).toBe(1);
  });

  it('says plainly that damage and ground contact are not modelled yet', () => {
    const aircraft = load();
    const recorder = createTelemetryRecorder({ aircraft });
    recorder.observe(trimmed(aircraft), trimStick(aircraft));
    const frame = at(recorder.frames(), 0);

    expect(frame.damage).toEqual({ modelled: false });
    expect(frame.contacts).toEqual([]);
  });
});

it('queues off-grid impacts and reports each once with its original simulated time', () => {
  const recorder = createTelemetryRecorder({ aircraft: load() });
  const intact = createDamageState();
  const damage = recordImpact(intact, 'wing', 0.25);
  const impact: ImpactEvent = { zone: 'wing', energyJ: 0.25, point: vec3(1, 2, 0) };
  recorder.observe(initialState(), NEUTRAL_CONTROLS, { damage: intact });
  recorder.observe(initialState({ time: 0.004 }), NEUTRAL_CONTROLS, { damage, impacts: [impact] });
  recorder.observe(initialState({ time: 0.008 }), NEUTRAL_CONTROLS, { damage });
  expect(recorder.size()).toBe(1);
  recorder.observe(initialState({ time: 0.012 }), NEUTRAL_CONTROLS, { damage });
  expect(recorder.latest()).toMatchObject({
    time: 0.01,
    damage: { modelled: true, zones: damage },
    contacts: [{ ...impact, time: 0.004 }],
  });
  recorder.observe(initialState({ time: 0.02 }), NEUTRAL_CONTROLS, { damage });
  expect(recorder.latest()?.contacts).toEqual([]);
});

it('records a terminal state even when the flight ends before the next boundary', () => {
  const recorder = createTelemetryRecorder({ aircraft: load() });
  const intact = createDamageState();
  const damage = recordImpact(intact, 'propeller', 1);
  const impact: ImpactEvent = { zone: 'propeller', energyJ: 1, point: vec3(0, 0, 0) };
  recorder.observe(initialState(), NEUTRAL_CONTROLS, { damage: intact });
  recorder.observe(initialState({ time: 0.004 }), NEUTRAL_CONTROLS, { damage, impacts: [impact], terminal: true });
  expect(recorder.size()).toBe(2);
  expect(recorder.latest()).toMatchObject({
    time: 0.004,
    damage: { modelled: true, zones: damage },
    contacts: [{ ...impact, time: 0.004 }],
  });
});

describe('the 5 s ring buffer at 100 Hz', () => {
  it('starts a recording at the state it was given, stamped on the boundary', () => {
    const aircraft = load();
    const { recorder } = record(aircraft, 0, trimmed(aircraft));
    const frames = recorder.frames();

    expect(frames.length).toBe(1);
    expect(at(frames, 0).time).toBe(0);
  });

  it('takes the first step at or past each 10 ms boundary, stamped with the boundary time', () => {
    const aircraft = load();
    const initial = trimmed(aircraft);
    const stick = trimStick(aircraft);
    const { recorder, states } = record(aircraft, 1, initial, {
      stick: (index) => ({ ...stick, elevator: index < 60 ? 0.2 : -0.1 }),
    });
    const frames = recorder.frames();

    // 0.004 s steps against a 0.01 s grid: boundaries 0.00 .. 1.00 inclusive.
    expect(frames.length).toBe(Math.round(1 * TELEMETRY_RATE_HZ) + 1);

    let observed = 0;
    for (const frame of frames) {
      // The state a frame was sampled from is the first observation at or past
      // the boundary, never an earlier one and never an interpolation.
      while (stateAt(states, observed).time + 1e-9 < frame.time) {
        observed += 1;
      }
      expect(frame.position).toEqual(stateAt(states, observed).position);

      const staleness = stateAt(states, observed).time - frame.time;
      expect(staleness).toBeGreaterThanOrEqual(-1e-9);
      expect(staleness).toBeLessThanOrEqual(FIXED_STEP_SECONDS + 1e-9);
    }
    // A frame per boundary, no more: the grid does not fork or repeat.
    expect(frames.map((frame) => frame.time)).toEqual(
      frames.map((_, index) => index / TELEMETRY_RATE_HZ),
    );
  });

  it('holds exactly 500 frames after 5 s and after 60 s, not 501 and not 499', () => {
    const aircraft = load();
    const initial = trimmed(aircraft);
    const stick = trimStick(aircraft);

    for (const seconds of [TELEMETRY_WINDOW_SECONDS, 60]) {
      const { recorder } = record(aircraft, seconds, initial, { stick: () => stick });
      expect(recorder.frames().length).toBe(TELEMETRY_CAPACITY);
      expect(recorder.size()).toBe(TELEMETRY_CAPACITY);
      expect(recorder.latest()?.time).toBeCloseTo(seconds, 9);
    }
  });

  it('stamps frames exactly 10 ms apart, with no drift across 60 s', () => {
    const aircraft = load();
    const initial = trimmed(aircraft);
    const stick = trimStick(aircraft);
    const { recorder } = record(aircraft, 60, initial, { stick: () => stick });
    const frames = recorder.frames();

    expect(at(frames, 0).time).toBeCloseTo(60 - TELEMETRY_WINDOW_SECONDS + TELEMETRY_PERIOD_SECONDS, 9);
    for (let index = 1; index < frames.length; index += 1) {
      const previous = at(frames, index - 1);
      const frame = at(frames, index);
      expect(frame.time - previous.time).toBeCloseTo(TELEMETRY_PERIOD_SECONDS, 9);
      // On the 10 ms grid, not merely 10 ms after the previous frame.
      expect(Math.abs(frame.time * TELEMETRY_RATE_HZ - Math.round(frame.time * TELEMETRY_RATE_HZ))).toBeLessThan(1e-6);
    }
  });

  it('keeps the last 5 s and drops the oldest: after an hour the window is still 5 s', () => {
    const aircraft = load();
    const stick = trimStick(aircraft);
    const seconds = 3600;
    const recorder = createTelemetryRecorder({ aircraft });
    const steps = Math.round(seconds / FIXED_STEP_SECONDS);

    // An hour of *clock*, not an hour of physics. Both claims below are about the
    // recorder's stamps against simulated time, and the recorder cannot tell a
    // synthetic state from a flown one; flying the core for an hour costs ~36 s of
    // wall time (T9) and measures the airframe, not the ring buffer. The clock is
    // advanced by accumulating the fixed step exactly the way `step()` does, so the
    // drift the stamps have to absorb is the real accumulated drift, not a
    // multiply that would be more accurate than a real flight.
    let state = trimmed(aircraft);
    recorder.observe(state, stick);
    for (let index = 1; index <= steps; index += 1) {
      state = { ...state, time: state.time + FIXED_STEP_SECONDS };
      recorder.observe(state, stick);
    }
    const frames = recorder.frames();

    expect(frames.length).toBe(TELEMETRY_CAPACITY);

    const newest = at(frames, frames.length - 1).time;
    const oldest = at(frames, 0).time;
    expect(newest).toBeCloseTo(seconds, 9);
    // 500 samples at 10 ms span 4.99 s of instants, which is the 5 s window
    // (t - 5, t] at 100 Hz: the oldest sample is the first one after t - 5 s.
    expect(newest - oldest).toBeCloseTo(
      (TELEMETRY_CAPACITY - 1) * TELEMETRY_PERIOD_SECONDS,
      9,
    );
    expect(oldest).toBeGreaterThan(newest - TELEMETRY_WINDOW_SECONDS);
    expect(oldest - TELEMETRY_PERIOD_SECONDS).toBeLessThanOrEqual(
      newest - TELEMETRY_WINDOW_SECONDS + 1e-9,
    );
    // Not the initial state and not a 60 s window: the buffer rolled.
    expect(oldest).toBeGreaterThan(seconds - TELEMETRY_WINDOW_SECONDS);
  });

  it('is still recording after the buffer has wrapped, newest last', () => {
    const aircraft = load();
    const initial = trimmed(aircraft);
    const stick = trimStick(aircraft);
    const { recorder } = record(aircraft, 7, initial, { stick: () => stick });
    const frames = recorder.frames();

    expect(frames.length).toBe(TELEMETRY_CAPACITY);
    for (let index = 1; index < frames.length; index += 1) {
      expect(at(frames, index).time).toBeGreaterThan(at(frames, index - 1).time);
    }
    expect(recorder.latest()?.time).toBeCloseTo(7, 9);
  });
});
