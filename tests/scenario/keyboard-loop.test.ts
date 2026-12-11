import { describe, expect, it } from 'vitest';

import { AIRCRAFT, AppFlight } from '../../src/app/flight';
import { Pilot } from '../../src/app/input';
import { flownDeflectionRad } from '../../src/core/aircraft';
import { FIXED_STEP_SECONDS, type FlightState } from '../../src/core/simulation';
import { airspeed, trimmedState, wrapAngle } from './harness';

const DEGREES = 180 / Math.PI;
const HORIZON_SECONDS = 10;

function pathAngle(state: FlightState): number {
  return Math.atan2(-state.velocity.z, state.velocity.x);
}

function loop(powerKey: 'KeyT' | 'KeyW') {
  const flight = new AppFlight(false, AIRCRAFT);
  const pilot = new Pilot(AIRCRAFT);
  for (let notch = 0; notch < 10; notch += 1) {
    pilot.press('KeyW');
    pilot.release('KeyW');
  }
  const entry = trimmedState(AIRCRAFT);
  flight.state = entry;
  const advance = () => {
    pilot.tick(FIXED_STEP_SECONDS);
    flight.controls = pilot.controls();
    flight.brakes = pilot.brakes;
    flight.stepOnce();
  };
  // Establish hands-off level cruise; neither command leads the other by a step.
  for (let step = 0; step < 250; step += 1) advance();
  const start = flight.state;
  expect(airspeed(start)).toBeCloseTo(13.561, 2);
  expect(start.velocity.z).toBeCloseTo(0, 5);
  expect(start.position.z).toBeCloseTo(entry.position.z, 5);
  expect(flight.controls.throttle).toBeCloseTo(0.5, 12);
  expect(flight.controls.elevator).toBe(0);

  pilot.press(powerKey);
  pilot.press('ArrowDown');
  expect(pilot.controls().elevator * flownDeflectionRad(AIRCRAFT, 'elevator') * DEGREES)
    .toBeCloseTo(9.594, 2);
  let sweep = 0;
  let maxSweep = 0;
  let highest = start;
  let lowest = start;
  let firstStepThrottle = 0;
  let fullAt = pilot.throttle === 1 ? 0 : undefined;
  let closedAt: number | undefined;
  for (let step = 1; step <= HORIZON_SECONDS / FIXED_STEP_SECONDS; step += 1) {
    const previous = flight.state;
    advance();
    const { state, controls } = flight;
    if (step === 1) firstStepThrottle = controls.throttle;
    if (controls.throttle === 1 && fullAt === undefined) fullAt = step * FIXED_STEP_SECONDS;
    if (state.position.z < highest.position.z) highest = state;
    if (state.position.z > lowest.position.z) lowest = state;
    // Measure the velocity vector, not an attitude rotation or a near stall at the top.
    sweep += wrapAngle(pathAngle(state) - pathAngle(previous));
    maxSweep = Math.max(maxSweep, sweep);
    if (sweep >= 2 * Math.PI) {
      closedAt = step * FIXED_STEP_SECONDS;
      break;
    }
  }
  pilot.release(powerKey);
  pilot.release('ArrowDown');
  return {
    firstStepThrottle, fullAt, closedAt, maxSweep: maxSweep * DEGREES,
    height: lowest.position.z - highest.position.z,
    apexSpeed: airspeed(highest),
    exitHeightDelta: start.position.z - flight.state.position.z,
    crashed: flight.crashed, releasedElevator: pilot.controls().elevator,
  };
}

describe('stock low-rate Ranger through Pilot and AppFlight', () => {
  it('closes a loop from level trim with T and DOWN together', () => {
    const result = loop('KeyT');
    expect(result.firstStepThrottle).toBe(1);
    expect(result.fullAt).toBe(0);
    // Shipped (0.70): 4.136 s round, 14.583 m tall, 5.981 m/s over the top. At the
    // textbook 0.5 it took 5.776 s, 18.351 m and 3.547 m/s.
    expect(result.closedAt).toBeCloseTo(4.136, 2);
    expect(result.height).toBeCloseTo(14.583, 2);
    expect(result.apexSpeed).toBeCloseTo(5.981, 2);
    expect(Math.abs(result.exitHeightDelta)).toBeLessThan(3);
    expect(result.crashed).toBe(false);
    expect(result.releasedElevator).toBe(0);
  });

  it('ramps with W and closes the same loop, later than T', () => {
    const result = loop('KeyW');
    expect(result.firstStepThrottle).toBeCloseTo(0.554, 12);
    expect(result.fullAt).toBeCloseTo(0.45, 2);
    // The ramp now closes the loop too — 4.192 s, 14.539 m, 5.811 m/s over the
    // top — where at 0.5 it swept 78.29 deg and never closed inside ten seconds.
    expect(result.closedAt).toBeCloseTo(4.192, 2);
    expect(result.maxSweep).toBeCloseTo(360.285, 1);
    expect(result.height).toBeCloseTo(14.539, 2);
    expect(result.apexSpeed).toBeCloseTo(5.811, 2);
    // The pump still costs what it cost: 56 ms behind the same loop with T.
    expect((result.closedAt as number) - 4.136).toBeCloseTo(0.056, 2);
    expect(result.crashed).toBe(false);
    expect(result.releasedElevator).toBe(0);
  });
});
