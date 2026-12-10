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
    expect(result.closedAt).toBeCloseTo(5.776, 2);
    expect(result.height).toBeCloseTo(18.351, 2);
    expect(result.apexSpeed).toBeCloseTo(3.547, 2);
    expect(Math.abs(result.exitHeightDelta)).toBeLessThan(3);
    expect(result.crashed).toBe(false);
    expect(result.releasedElevator).toBe(0);
  });

  it('still ramps with W and does not close the same loop within ten seconds', () => {
    const result = loop('KeyW');
    expect(result.firstStepThrottle).toBeCloseTo(0.554, 12);
    expect(result.fullAt).toBeCloseTo(0.45, 2);
    expect(result.closedAt).toBeUndefined();
    expect(result.maxSweep).toBeCloseTo(78.29, 1);
    expect(result.crashed).toBe(false);
    expect(result.releasedElevator).toBe(0);
  });
});
