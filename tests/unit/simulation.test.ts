import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { STILL_AIR, constantWind, gustyAir, type Atmosphere } from '../../src/core/atmosphere';
import { validateAircraft, inertiaTensor, thrustMoment, type Aircraft } from '../../src/core/aircraft';
import {
  NEUTRAL_CONTROLS,
  thrustForce,
  type ControlInputs,
} from '../../src/core/forces';
import {
  FORWARD,
  magnitude,
  quatFromAxisAngle,
  rotateBodyToWorld,
  vec3,
  type Quat,
} from '../../src/core/frames';
import {
  FIXED_STEP_SECONDS,
  advance,
  initialState,
  step,
  type FlightState,
} from '../../src/core/simulation';
import { trimPoint } from '../../src/core/trim';
import { G } from '../../src/core/units';

const RAW = readFileSync(
  new URL('../../src/data/aircraft/ranger-v2-1220.json', import.meta.url),
  'utf8',
);

/** The second airframe: the one with flaps (S4, F2). */
const TAILDRAGGER_RAW = readFileSync(
  new URL('../../src/data/aircraft/pa18-super-cub-1700.json', import.meta.url),
  'utf8',
);

function load(): Aircraft {
  return validateAircraft(JSON.parse(RAW));
}

function loadFlapped(): Aircraft {
  return validateAircraft(JSON.parse(TAILDRAGGER_RAW));
}

function controls(overrides: Partial<ControlInputs> = {}): ControlInputs {
  return { ...NEUTRAL_CONTROLS, ...overrides };
}

/**
 * No air at all. Aerodynamics contributes nothing, which isolates the
 * translational and rotational integration from the wing: the free-fall and
 * attitude tests below are about the integrator, not about the airframe.
 */
const VACUUM: Atmosphere = { density: 0, windAt: () => vec3(0, 0, 0) };

/** Angle of a rotation quaternion, ignoring which way the sign points. */
function rotationAngle(q: Quat): number {
  return 2 * Math.acos(Math.min(1, Math.abs(q.w)));
}

describe('the fixed step', () => {
  it('is 1/250 s', () => {
    expect(FIXED_STEP_SECONDS).toBe(0.004);
  });

  it('is the only step the integrator takes', () => {
    const aircraft = load();
    const one = step(aircraft, initialState(), controls(), STILL_AIR);
    let advanced = initialState();
    advanced = advance(aircraft, advanced, controls(), 1, STILL_AIR);
    expect(advanced).toEqual(one);
  });
});

describe('free flight under gravity alone', () => {
  it('accelerates at g straight down when there is no airspeed', () => {
    const aircraft = load();
    const after = step(aircraft, initialState(), controls(), VACUUM);
    expect(after.velocity.x).toBeCloseTo(0, 12);
    expect(after.velocity.y).toBeCloseTo(0, 12);
    expect(after.velocity.z).toBeCloseTo(G * FIXED_STEP_SECONDS, 12);
  });

  it('holds the semi-implicit Euler result after one second of fall', () => {
    const aircraft = load();
    const after = advance(aircraft, initialState(), controls(), 250, VACUUM);
    // Semi-implicit Euler integrates a constant acceleration exactly in velocity,
    // and overshoots the analytic distance by half a step.
    expect(after.velocity.z).toBeCloseTo(G, 9);
    expect(after.position.z).toBeCloseTo(0.5 * G + 0.5 * G * FIXED_STEP_SECONDS, 9);
  });

  it('does not rotate while nothing is spinning', () => {
    const aircraft = load();
    const after = advance(aircraft, initialState(), controls(), 250, VACUUM);
    expect(rotationAngle(after.attitude)).toBeCloseTo(0, 12);
  });
});

describe('the attitude integrator', () => {
  it('follows the exact rotation for a constant body rate', () => {
    const aircraft = load();
    // With no air there is no aerodynamic moment, and +Y is a principal axis of
    // this airframe's tensor, so the rate stays constant and the attitude
    // integration can be compared against the exact answer.
    const state = initialState({ rates: vec3(0, 1, 0) });
    const after = advance(aircraft, state, controls(), 62, VACUUM);

    const exact = quatFromAxisAngle(vec3(0, 1, 0), 62 * FIXED_STEP_SECONDS);
    expect(rotationAngle(after.attitude)).toBeCloseTo(rotationAngle(exact), 3);
  });

  it('rotates a positive pitch rate into a nose-up attitude', () => {
    const aircraft = load();
    const state = initialState({ rates: vec3(0, 1, 0) });
    const after = advance(aircraft, state, controls(), 62, VACUUM);
    // +Y is right, and rotation about it takes +X toward -Z: with Z down, that is
    // the nose going up.
    expect(rotateBodyToWorld(after.attitude, FORWARD).z).toBeLessThan(-0.2);
  });

  it('keeps the quaternion of a tumbling airframe unit length', () => {
    const aircraft = load();
    let state: FlightState = initialState({ rates: vec3(2.5, -1.7, 0.9) });
    state = advance(aircraft, state, controls(), 1000, STILL_AIR);
    const q = state.attitude;
    expect(Math.hypot(q.w, q.x, q.y, q.z)).toBeCloseTo(1, 12);
  });
});

describe('the simulated clock', () => {
  it('advances one step per step and starts where it is told', () => {
    const aircraft = load();
    const after = advance(aircraft, initialState({ time: 10 }), controls(), 7, STILL_AIR);
    expect(after.time).toBeCloseTo(10 + 7 * FIXED_STEP_SECONDS, 12);
  });

  it('feels the gusts of the instant it is in, reproducibly', () => {
    const aircraft = load();
    const air = gustyAir({ seed: 424242, mean: vec3(4, 0, 0), turbulence: 2 });
    const start = initialState({ velocity: vec3(12, 0, 0), position: vec3(0, 0, -60) });
    const stick = controls({ throttle: 0.6, elevator: -0.1 });

    const first = advance(aircraft, start, stick, 500, air);
    const second = advance(aircraft, start, stick, 500, air);
    expect(second).toEqual(first);
    // A gust that never touched the airframe would leave it in still-air trim.
    const still = advance(aircraft, start, stick, 500, STILL_AIR);
    expect(first.velocity).not.toEqual(still.velocity);
  });
});

describe('determinism and purity', () => {
  it('produces an identical trajectory from identical inputs', () => {
    const aircraft = load();
    const start = initialState({
      position: vec3(0, 0, -60),
      velocity: vec3(14, 0, 0),
      rates: vec3(0.3, -0.2, 0.1),
    });
    const stick = controls({ aileron: 0.4, elevator: -0.3, rudder: 0.2, throttle: 0.7 });

    const first = advance(aircraft, start, stick, 1000, STILL_AIR);
    const second = advance(aircraft, start, stick, 1000, STILL_AIR);
    expect(second).toEqual(first);
  });

  it('leaves the input state untouched', () => {
    const aircraft = load();
    const start = initialState({ velocity: vec3(12, 1, -0.5), rates: vec3(0.1, 0.2, 0.3) });
    const before = JSON.parse(JSON.stringify(start));
    step(aircraft, start, controls({ elevator: 0.5, throttle: 1 }), STILL_AIR);
    expect(JSON.parse(JSON.stringify(start))).toEqual(before);
  });

  it('keeps the wall clock out of the core', () => {
    const root = new URL('../../src/', import.meta.url);
    const clock = /\b(Date\.now|performance\.now|new Date|requestAnimationFrame|setTimeout|setInterval)\b/;
    const offenders: string[] = [];

    const walk = (directory: URL): void => {
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const child = new URL(`${entry.name}${entry.isDirectory() ? '/' : ''}`, directory);
        if (entry.isDirectory()) {
          walk(child);
        } else if (entry.name.endsWith('.ts')) {
          if (clock.test(readFileSync(child, 'utf8'))) {
            offenders.push(child.pathname);
          }
        }
      }
    };
    walk(root);

    expect(offenders).toEqual([]);
  });
});

describe('the air mass the airframe flies in', () => {
  it('feels no aerodynamics when it drifts exactly with the wind', () => {
    const aircraft = load();
    const wind = vec3(10, 0, 0);
    const atmosphere = constantWind(wind);
    const state = initialState({ velocity: wind, position: vec3(0, 0, -50) });

    const after = step(aircraft, state, controls(), atmosphere);
    expect(after.velocity.x).toBeCloseTo(wind.x, 12);
    expect(after.velocity.y).toBeCloseTo(0, 12);
    expect(after.velocity.z).toBeCloseTo(G * FIXED_STEP_SECONDS, 12);
  });

  it('does feel the same airspeed when the air is still', () => {
    const aircraft = load();
    const state = initialState({ velocity: vec3(10, 0, 0), position: vec3(0, 0, -50) });
    const after = step(aircraft, state, controls(), STILL_AIR);
    // Flying north at 10 m/s through still air, the wing carries part of the weight.
    expect(after.velocity.z).toBeLessThan(G * FIXED_STEP_SECONDS);
  });
});

describe('the assembled airframe', () => {
  it('pitches up in response to a pull at flying speed', () => {
    const aircraft = load();
    let state = initialState({ velocity: vec3(14, 0, 0), position: vec3(0, 0, -50) });
    state = advance(aircraft, state, controls({ elevator: 1 }), 25, STILL_AIR);
    expect(state.rates.y).toBeGreaterThan(0);
  });

  it('pitches the nose down from the thrust line above the CG, with no air to blame', () => {
    const aircraft = load();
    // In vacuum aerodynamics make nothing, so the only moment left is the one a
    // thrust above the CG makes: `r x F` with r_z = -0.02 m. It is a moment no
    // earlier step of this model produced, and it makes rotation harder.
    const thrust = thrustForce(aircraft, 1, 0);
    const after = step(
      aircraft,
      initialState({ thrust }),
      controls({ throttle: 1 }),
      VACUUM,
    );
    const expected =
      (thrustMoment(aircraft, thrust).y / inertiaTensor(aircraft).iyy) *
      FIXED_STEP_SECONDS;
    expect(thrustMoment(aircraft, thrust).y).toBeLessThan(0);
    expect(after.rates.y).toBeCloseTo(expected, 12);
    expect(after.rates.y).toBeLessThan(0);
  });

  it('covers one time constant worth of the gap to the command per step over tau', () => {
    const aircraft = load();
    const tau = aircraft.thrust.responseTimeConstantSeconds;
    // At rest the throttle commands the static thrust, and one 4 ms step must
    // close exactly dt/tau of the gap: that is the lag, integrated.
    const commanded = thrustForce(aircraft, 1, 0);
    const after = step(aircraft, initialState(), controls({ throttle: 1 }), STILL_AIR);
    expect(after.thrust).toBeCloseTo(
      commanded * (FIXED_STEP_SECONDS / tau),
      12,
    );
  });

  it('decays a spinning motor toward a closed throttle, never below zero', () => {
    const aircraft = load();
    const tau = aircraft.thrust.responseTimeConstantSeconds;
    const state = initialState({ thrust: 20 });
    const after = advance(aircraft, state, controls({ throttle: 0 }), 5, STILL_AIR);
    // Closed throttle commands exactly zero, so the state follows (1 - dt/tau)^n.
    expect(after.thrust).toBeCloseTo(20 * (1 - FIXED_STEP_SECONDS / tau) ** 5, 9);
    expect(after.thrust).toBeGreaterThan(0);
  });

  it('does not gain or lose mass-less energy out of nowhere in a second of trimmed glide', () => {
    const aircraft = load();
    const state = initialState({ velocity: vec3(10, 0, 0), position: vec3(0, 0, -50) });
    const after = advance(aircraft, state, controls(), 250, STILL_AIR);
    // A glide trades height for distance; it must not climb without thrust.
    expect(after.position.z).toBeGreaterThan(state.position.z);
    expect(magnitude(after.velocity)).toBeLessThan(25);
  });
});

/**
 * The owner's own requirement (S9): at half throttle the Ranger flies level,
 * neither climbing nor sinking, with no trim and no hand on the elevator.
 * These are the tests that decide whether the model is right, so they fly the
 * assembled airframe rather than any one coefficient.
 */
describe('hands-off level flight at half throttle', () => {
  const aircraft = load();
  const trim = trimPoint(aircraft);
  const THIRTY_SECONDS = Math.round(30 / FIXED_STEP_SECONDS);

  /** The trim point as a starting state: level path, nose up by the trim angle. */
  function trimmedState(): FlightState {
    return initialState({
      position: vec3(0, 0, -50),
      velocity: vec3(trim.speedMs, 0, 0),
      attitude: quatFromAxisAngle(vec3(0, 1, 0), trim.alphaRad),
      thrust: thrustForce(aircraft, trim.throttle, trim.speedMs),
    });
  }

  it('holds altitude within 5 cm for 30 s with the sticks centred', () => {
    const start = trimmedState();
    const stick = controls({ throttle: 0.5 });
    let state = start;
    let drift = 0;

    // +Z is down, so level flight keeps position.z where it started. Tracked
    // over the whole run, not just the endpoint: a phugoid that happened to
    // cross zero at 30 s would pass an endpoint check and climb in between.
    for (let tick = 0; tick < THIRTY_SECONDS; tick += 1) {
      state = step(aircraft, state, stick, STILL_AIR);
      drift = Math.max(drift, Math.abs(state.position.z - start.position.z));
    }

    expect(drift).toBeLessThan(0.05);
    expect(Math.abs(state.position.y - start.position.y)).toBeLessThan(0.05);
  });

  it('holds its speed within 5 cm/s over the same 30 s', () => {
    const start = trimmedState();
    const stick = controls({ throttle: 0.5 });
    let state = start;
    let drift = 0;

    for (let tick = 0; tick < THIRTY_SECONDS; tick += 1) {
      state = step(aircraft, state, stick, STILL_AIR);
      drift = Math.max(drift, Math.abs(magnitude(state.velocity) - trim.speedMs));
    }

    expect(drift).toBeLessThan(0.05);
    expect(state.rates.y).toBeLessThan(0.05);
    expect(state.rates.y).toBeGreaterThan(-0.05);
  });

  it('sinks with the throttle closed, because nothing is holding it up', () => {
    const start = trimmedState();
    const after = advance(
      aircraft,
      start,
      controls({ throttle: 0 }),
      THIRTY_SECONDS,
      STILL_AIR,
    );

    // Half throttle is what holds this attitude level; at idle the airframe
    // trades height for the speed its drag costs.
    expect(after.position.z - start.position.z).toBeGreaterThan(5);
  });
});

/**
 * The flap lever on the pilot's step (S4, S8).
 *
 * The step carries the flap position the same way it carries the three sticks,
 * and the airframe answers for it: an aircraft that declares no flaps refuses a
 * non-zero position instead of ignoring it, and the one that has them flies
 * differently with them down.
 */
describe("the flap lever on the pilot's step", () => {
  it('refuses flaps on an airframe that declares none, at rest and in flight', () => {
    const aircraft = load();
    expect(NEUTRAL_CONTROLS.flap).toBe(0);
    const flying = initialState({
      position: vec3(0, 0, -400),
      velocity: vec3(12, 0, 0),
    });
    expect(() => step(aircraft, flying, controls({ flap: 0.5 }), STILL_AIR)).toThrow(
      /declares no flaps/,
    );
    // Even where the aerodynamics are inert, because a silent ignore is what this
    // guard exists to make impossible.
    expect(() => step(aircraft, initialState(), controls({ flap: 0.5 }), STILL_AIR)).toThrow(
      /declares no flaps/,
    );
    expect(() => advance(aircraft, flying, controls({ flap: 1 }), 1, STILL_AIR)).toThrow(
      /declares no flaps/,
    );
    // A closed lever is the airframe of old, exactly.
    expect(step(aircraft, flying, controls({ flap: 0 }), STILL_AIR)).toEqual(
      step(aircraft, flying, controls(), STILL_AIR),
    );
  });

  it('flies the PA-18 with the flaps down: more drag, and pitched nose-down', () => {
    const aircraft = loadFlapped();
    const start = initialState({
      position: vec3(0, 0, -400),
      velocity: vec3(10, 0, 1),
    });
    const clean = advance(aircraft, start, controls({ throttle: 0.5, flap: 0 }), 250, STILL_AIR);
    const flapped = advance(aircraft, start, controls({ throttle: 0.5, flap: 1 }), 250, STILL_AIR);
    // The two increments on the assembled airframe: the drag slows it down, and
    // the flap's own moment pitches it over in the same second.
    expect(flapped.velocity.x).toBeLessThan(clean.velocity.x);
    expect(flapped.rates.y).toBeLessThan(clean.rates.y);
    expect(flapped.rates.y).toBeLessThan(0);
  });
});
