import { describe, expect, it } from 'vitest';

import { AIRCRAFT, AppFlight } from '../../src/app/flight';
import { Pilot } from '../../src/app/input';
import { flownDeflectionRad, type Aircraft } from '../../src/core/aircraft';
import { rotateBodyToWorld, vec3 } from '../../src/core/frames';
import { FIXED_STEP_SECONDS, type FlightState } from '../../src/core/simulation';
import { airspeed, bankAngleOf, trimmedState, wrapAngle } from './harness';

const DEGREES = 180 / Math.PI;

function pathAngle(state: FlightState): number {
  return Math.atan2(-state.velocity.z, state.velocity.x);
}

function noseAngle(state: FlightState): number {
  const nose = rotateBodyToWorld(state.attitude, vec3(1, 0, 0));
  return Math.atan2(-nose.z, nose.x);
}

function addHalfThrottle(pilot: Pilot): void {
  for (let notch = 0; notch < 10; notch += 1) {
    pilot.press('KeyW');
    pilot.release('KeyW');
  }
}

function flyManeuver(
  maneuver: 'loop' | 'roll',
  input: 'keyboard' | 'stick',
  aircraft: Aircraft = AIRCRAFT,
  power: 'ramp' | 'notches' = 'ramp',
) {
  const flight = new AppFlight(false, aircraft);
  const pilot = new Pilot(aircraft);
  addHalfThrottle(pilot);
  // Altitude is clearance only; velocity is horizontal and the engine is already at cruise.
  const entry = trimmedState(aircraft);
  flight.state = entry;
  const looping = maneuver === 'loop';
  const axis = looping ? 'elevator' : 'aileron';
  const key = looping ? 'ArrowDown' : 'ArrowRight';
  if (input === 'keyboard') pilot.press(key);
  else pilot.setStick(axis, 1);
  const throwDegrees = pilot.controls()[axis] * flownDeflectionRad(aircraft, axis) * DEGREES;

  let pathSweep = 0;
  let maxPathSweep = 0;
  let noseSweep = 0;
  let bodyRoll = 0;
  let top = entry;
  let bottom = entry;
  let turnSeconds: number | undefined;
  let bank30Seconds: number | undefined;
  let rateAt30: number | undefined;
  let entryThrottle = pilot.throttle;
  for (let step = 1; step <= 2500; step += 1) {
    // Add power with the pull, not in a dive or while accelerating on entry.
    if (looping && step === 1) {
      if (power === 'notches') addHalfThrottle(pilot);
      else pilot.press('KeyW');
    }
    if (looping && power === 'ramp' && step === 114) pilot.release('KeyW');
    const previous = flight.state;
    pilot.tick(FIXED_STEP_SECONDS);
    flight.controls = pilot.controls();
    flight.brakes = pilot.brakes;
    flight.stepOnce();
    if (step === 1) entryThrottle = flight.controls.throttle;
    const state = flight.state;
    if (state.position.z < top.position.z) top = state;
    if (state.position.z > bottom.position.z) bottom = state;
    pathSweep += wrapAngle(pathAngle(state) - pathAngle(previous));
    maxPathSweep = Math.max(maxPathSweep, pathSweep);
    noseSweep += wrapAngle(noseAngle(state) - noseAngle(previous));
    bodyRoll += state.rates.x * FIXED_STEP_SECONDS;
    if (!looping && bank30Seconds === undefined && bankAngleOf(state) * DEGREES >= 30) {
      bank30Seconds = step * FIXED_STEP_SECONDS;
      rateAt30 = state.rates.x * DEGREES;
    }
    // A loop is a full turn of the *flight path*, not merely the nose pitching
    // over. For a roll use body p: Euler bank folds near vertical pitch.
    if ((looping ? pathSweep : bodyRoll) >= 2 * Math.PI) {
      turnSeconds = step * FIXED_STEP_SECONDS;
      break;
    }
  }
  if (input === 'keyboard') pilot.release(key);
  else pilot.setStick(axis, 0);
  return {
    throwDegrees, entrySpeed: airspeed(entry), entryVerticalSpeed: entry.velocity.z,
    entryThrottle, throttle: pilot.controls().throttle, turnSeconds,
    noseSweepDegrees: noseSweep * DEGREES, maxPathDegrees: maxPathSweep * DEGREES,
    topSpeed: airspeed(top), verticalExtent: bottom.position.z - top.position.z,
    exitHeightDelta: entry.position.z - flight.state.position.z,
    bank30Seconds, rateAt30, crashed: flight.crashed, released: pilot.controls()[axis],
  };
}

describe('Ranger aerobatics through the viewer pilot', () => {
  it('uses the same flown full-stick throws with keys, and centres on release', () => {
    for (const [maneuver, degrees] of [['loop', 9.594], ['roll', 8.364]] as const) {
      const keyboard = flyManeuver(maneuver, 'keyboard');
      expect(keyboard).toEqual(flyManeuver(maneuver, 'stick'));
      expect(keyboard.throwDegrees).toBeCloseTo(degrees, 2);
      expect(keyboard.released).toBe(0);
      expect(keyboard.entrySpeed).toBeCloseTo(13.561, 2);
      expect(keyboard.entryVerticalSpeed).toBe(0);
    }
  });

  it('preserves hands-off level cruise using the keyboard throttle latch', () => {
    const flight = new AppFlight(false, AIRCRAFT);
    const pilot = new Pilot(AIRCRAFT);
    addHalfThrottle(pilot);
    const entry = trimmedState(AIRCRAFT);
    flight.state = entry;
    for (let step = 0; step < 30 / FIXED_STEP_SECONDS; step += 1) {
      pilot.tick(FIXED_STEP_SECONDS);
      flight.controls = pilot.controls();
      flight.stepOnce();
    }
    expect(flight.controls.elevator).toBe(0);
    expect(flight.state.position.z).toBeCloseTo(entry.position.z, 5);
    expect(airspeed(flight.state)).toBeCloseTo(airspeed(entry), 5);
  });

  // The pitch-only trial: the previous shipped textbook estimate, kept so the
  // fitted 0.70 has a measured before against which to be read.
  const elevatorTrial: Aircraft = {
    ...AIRCRAFT,
    derivatives: { ...AIRCRAFT.derivatives, elevatorEffectiveness: 0.5 },
  };

  it('closes the ramped-power loop the textbook elevator authority used to miss', () => {
    const baseline = flyManeuver('loop', 'keyboard');
    expect(baseline.entryThrottle).toBeCloseTo(0.554, 8);
    expect(baseline.throttle).toBe(1);
    // Shipped (0.70): the loop closes in 4.19 s, 14.54 m tall, apex 5.81 m/s. At
    // the textbook 0.5 it swept 78.29 deg, 32.99 m and 4.81 m/s and never closed,
    // which is the miss this task opened.
    expect(baseline.turnSeconds).toBeCloseTo(4.192, 2);
    expect(baseline.maxPathDegrees).toBeCloseTo(360.285, 1);
    expect(baseline.verticalExtent).toBeCloseTo(14.539, 1);
    expect(baseline.topSpeed).toBeCloseTo(5.811, 2);
    expect(baseline.crashed).toBe(false);

    const result = flyManeuver('loop', 'keyboard', elevatorTrial);
    expect(result).toEqual(flyManeuver('loop', 'stick', elevatorTrial));
    expect(result.entryThrottle).toBeCloseTo(0.554, 8);
    expect(result.throttle).toBe(1);
    expect(result.turnSeconds).toBeUndefined();
    expect(result.maxPathDegrees).toBeCloseTo(78.29, 1);
    expect(result.verticalExtent).toBeCloseTo(32.99, 1);
    expect(result.topSpeed).toBeCloseTo(4.81, 1);
    expect(result.crashed).toBe(false);
  });

  it('distinguishes faster throttle delivery from more stick authority', () => {
    const result = flyManeuver('loop', 'keyboard', AIRCRAFT, 'notches');
    expect(result.entryThrottle).toBe(1);
    expect(result.turnSeconds).toBeCloseTo(4.136, 2);
    expect(result.verticalExtent).toBeCloseTo(14.583, 2);
    expect(result.topSpeed).toBeCloseTo(5.981, 2);
  });

  // The owner's reference: «Unos 3 segundos» for a full roll at full aileron from level,
  // «Baja bastante si no corrijo» for the height lost without correction. The count is
  // approximate, so this asserts the nearest-hundredth calibration, not a measurement.
  it('rolls the shipped Ranger in about three seconds without a dive entry', () => {
    const result = flyManeuver('roll', 'keyboard');
    expect(result.throttle).toBeCloseTo(0.5, 8);
    expect(result.bank30Seconds).toBeCloseTo(0.348, 3);
    expect(result.rateAt30).toBeCloseTo(88.794, 2);
    expect(result.turnSeconds).toBeCloseTo(3.012, 3);
    expect(result.verticalExtent).toBeCloseTo(30.769, 2);
    expect(result.crashed).toBe(false);
  });
});
