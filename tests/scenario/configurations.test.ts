import { describe, expect, it } from 'vitest';

import { initialState, type FlightState } from '../../src/core/simulation';
import { quatFromAxisAngle, vec3 } from '../../src/core/frames';
import { wheelIds, type Aircraft, type WheelId } from '../../src/core/aircraft';
import { thrustForce } from '../../src/core/forces';
import { restHeight, restingPitchRad } from '../../src/core/ground';
import {
  CONFIGURATIONS,
  aircraftForConfiguration,
  configurationById,
} from '../../src/data/config';
import {
  STEPS_PER_SECOND,
  airspeed,
  climbRateOf,
  controls,
  fly,
  groundedState,
  headingOf,
  pitchOf,
  wheelClearances,
  wrapAngle,
} from './harness';

const DEGREES = 180 / Math.PI;
const LIFTOFF_CLEARANCE_M = 0.001;

const TRICYCLE = aircraftForConfiguration(configurationById('foam-electric-tricycle'));
const CONVENTIONAL = aircraftForConfiguration(configurationById('foam-electric-conventional'));
const NITRO = aircraftForConfiguration(configurationById('foam-nitro-tricycle'));
const BALSA = aircraftForConfiguration(configurationById('balsa-electric-tricycle'));

function restingState(aircraft: Aircraft, speedMs = 0, throttle = 0): FlightState {
  return initialState({
    position: vec3(0, 0, -restHeight(aircraft)),
    velocity: vec3(speedMs, 0, 0),
    attitude: quatFromAxisAngle(vec3(0, 1, 0), restingPitchRad(aircraft)),
    thrust: thrustForce(aircraft, throttle, speedMs),
  });
}

function droppedState(aircraft: Aircraft, dropM = 0.05): FlightState {
  return initialState({
    position: vec3(0, 0, -(restHeight(aircraft) + dropM)),
    velocity: vec3(0, 0, 0),
  });
}

function settledFromDrop(aircraft: Aircraft, seconds = 3): { pitchDeg: number; trace: number[] } {
  const trace: number[] = [];
  const final = fly(aircraft, droppedState(aircraft), () => controls(), seconds, (index, state) => {
    if (index % 125 === 0) trace.push(Number((pitchOf(state) * DEGREES).toFixed(3)));
  });
  return { pitchDeg: pitchOf(final) * DEGREES, trace };
}

/* ------------------------------------------------------------------ gear --- */

interface LiftOff {
  readonly wheel: WheelId;
  readonly speedMs: number;
  readonly timeS: number;
  readonly distanceM: number;
}

function firstWheelToLeave(
  aircraft: Aircraft,
  start: FlightState,
  seconds = 10,
  throttle = 1,
): LiftOff | null {
  let found: LiftOff | null = null;
  fly(
    aircraft,
    start,
    () => controls({ throttle }),
    seconds,
    (index, state) => {
      if (found !== null) return;
      const heights = wheelClearances(aircraft, state);
      for (const id of wheelIds(aircraft)) {
        if (heights[id] > LIFTOFF_CLEARANCE_M) {
          found = {
            wheel: id,
            speedMs: airspeed(state),
            timeS: index / STEPS_PER_SECOND,
            distanceM: state.position.x,
          };
          return;
        }
      }
    },
  );
  return found;
}

interface YawResponse {
  readonly headingDeg: number;
  readonly minimumClearanceM: number;
}

function yawResponse(
  aircraft: Aircraft,
  speedMs = 3,
  rudder = 1,
  throttle = 0.35,
  seconds = 2,
): YawResponse {
  const start = restingState(aircraft, speedMs, throttle);
  let minimumClearanceM = Infinity;
  const final = fly(
    aircraft,
    start,
    () => controls({ throttle, rudder }),
    seconds,
    (_index, state) => {
      const heights = wheelClearances(aircraft, state);
      minimumClearanceM = Math.min(minimumClearanceM, ...wheelIds(aircraft).map((id) => heights[id]));
    },
  );
  return {
    headingDeg: wrapAngle(headingOf(final) - headingOf(start)) * DEGREES,
    minimumClearanceM,
  };
}

/* ---------------------------------------------------------------- power --- */

interface ThrottleStep {
  readonly staticThrustN: number;
  readonly halfThrustS: number | null;
  readonly responseS: number | null;
  readonly speedAt1s: number;
  readonly timeTo5Ms: number | null;
  readonly minimumClearanceM: number;
}

function throttleStep(aircraft: Aircraft, seconds = 2): ThrottleStep {
  const staticThrustN = thrustForce(aircraft, 1, 0);
  let halfThrustS: number | null = null;
  let responseS: number | null = null;
  let speedAt1s = Number.NaN;
  let timeTo5Ms: number | null = null;
  let minimumClearanceM = Infinity;
  fly(
    aircraft,
    restingState(aircraft, 0, 0),
    () => controls({ throttle: 1 }),
    seconds,
    (index, state) => {
      const t = index / STEPS_PER_SECOND;
      if (halfThrustS === null && state.thrust >= 0.5 * staticThrustN) halfThrustS = t;
      if (responseS === null && state.thrust >= (1 - Math.exp(-1)) * staticThrustN) responseS = t;
      if (Math.abs(t - 1) < 1e-9) speedAt1s = airspeed(state);
      if (timeTo5Ms === null && airspeed(state) >= 5) timeTo5Ms = t;
      const heights = wheelClearances(aircraft, state);
      minimumClearanceM = Math.min(
        minimumClearanceM,
        ...wheelIds(aircraft).map((id) => heights[id]),
      );
    },
  );
  return { staticThrustN, halfThrustS, responseS, speedAt1s, timeTo5Ms, minimumClearanceM };
}

/* ------------------------------------------------------------ structure --- */

interface GroundSplit {
  readonly timeS: number;
  readonly distanceM: number;
  readonly minimumClearanceM: number;
}

function groundRunTo(aircraft: Aircraft, targetMs: number, seconds = 10): GroundSplit | null {
  let found: { timeS: number; distanceM: number } | null = null;
  let minimumClearanceM = Infinity;
  fly(
    aircraft,
    restingState(aircraft),
    () => controls({ throttle: 1 }),
    seconds,
    (index, state) => {
      const heights = wheelClearances(aircraft, state);
      minimumClearanceM = Math.min(minimumClearanceM, ...wheelIds(aircraft).map((id) => heights[id]));
      if (found === null && airspeed(state) >= targetMs) {
        found = { timeS: index / STEPS_PER_SECOND, distanceM: state.position.x };
      }
    },
  );
  const reached = found as { timeS: number; distanceM: number } | null;
  return reached === null ? null : { ...reached, minimumClearanceM };
}

interface Glide {
  readonly speedMs: number;
  readonly sinkRateMs: number;
  readonly heightLostM: number;
}

const GLIDE_SPEED_MS = 12;
const GLIDE_SECONDS = 20;

function glide(aircraft: Aircraft): Glide {
  const start = initialState({
    position: vec3(0, 0, -400),
    velocity: vec3(GLIDE_SPEED_MS, 0, 0),
  });
  const final = fly(aircraft, start, () => controls(), GLIDE_SECONDS);
  return {
    speedMs: airspeed(final),
    sinkRateMs: -climbRateOf(final),
    heightLostM: final.position.z - start.position.z,
  };
}

/* ------------------------------------------------------------- pairwise --- */

const PAIRWISE_SECONDS = 6;
const VELOCITY_REFERENCE_SECONDS = 1;

function pairwiseStick(index: number) {
  const t = index / STEPS_PER_SECOND;
  return controls({
    throttle: 1,
    rudder: t < 2 ? 0.6 : 0,
    elevator: t >= 1.5 ? 0.5 : 0,
  });
}

function pairwiseFinal(aircraft: Aircraft): FlightState {
  return fly(aircraft, restingState(aircraft), (index) => pairwiseStick(index), PAIRWISE_SECONDS);
}

function separationM(a: FlightState, b: FlightState): number {
  const dx = a.position.x - b.position.x;
  const dy = a.position.y - b.position.y;
  const dz = a.position.z - b.position.z;
  return Math.hypot(dx, dy, dz) + VELOCITY_REFERENCE_SECONDS * Math.abs(airspeed(a) - airspeed(b));
}

describe('exploration', () => {
  it('measures the gear axis', () => {
    console.log('resting pitch tricycle', restingPitchRad(TRICYCLE) * DEGREES);
    console.log('resting pitch conventional', restingPitchRad(CONVENTIONAL) * DEGREES);
    console.log('drop settle tricycle', settledFromDrop(TRICYCLE));
    console.log('drop settle conventional', settledFromDrop(CONVENTIONAL));
    console.log('groundedState settle conventional', pitchOf(fly(CONVENTIONAL, groundedState(CONVENTIONAL), () => controls(), 2)) * DEGREES);
    console.log('tricycle first leave', firstWheelToLeave(TRICYCLE, restingState(TRICYCLE)));
    console.log('conventional first leave', firstWheelToLeave(CONVENTIONAL, restingState(CONVENTIONAL)));
    console.log('tricycle yaw', yawResponse(TRICYCLE));
    console.log('conventional yaw', yawResponse(CONVENTIONAL));
  });

  it('measures the power axis', () => {
    console.log('electric step', throttleStep(TRICYCLE));
    console.log('nitro step', throttleStep(NITRO));
  });

  it('measures the structure axis', () => {
    console.log('foam ground split', groundRunTo(TRICYCLE, 10));
    console.log('balsa ground split', groundRunTo(BALSA, 10));
    console.log('foam glide', glide(TRICYCLE));
    console.log('balsa glide', glide(BALSA));
  });

  it('measures pairwise separations', () => {
    const finals = new Map(CONFIGURATIONS.map((c) => [c.id, pairwiseFinal(aircraftForConfiguration(c))]));
    const rows: { pair: string; separation: number }[] = [];
    const ids = CONFIGURATIONS.map((c) => c.id);
    for (let i = 0; i < ids.length; i += 1) {
      for (let j = i + 1; j < ids.length; j += 1) {
        const a = finals.get(ids[i] as string) as FlightState;
        const b = finals.get(ids[j] as string) as FlightState;
        rows.push({ pair: `${ids[i]} vs ${ids[j]}`, separation: separationM(a, b) });
      }
    }
    rows.sort((x, y) => x.separation - y.separation);
    console.log('pairs', rows.length);
    for (const row of rows) console.log(row.separation.toFixed(6), row.pair);
    expect(rows.length).toBe(28);
  });
});
