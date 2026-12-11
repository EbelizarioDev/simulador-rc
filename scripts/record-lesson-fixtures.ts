/**
 * Records the passing and failing flight fixtures of lessons 2–5 (M7 T2).
 *
 *   node --import ./tools/demo/hooks.mjs scripts/record-lesson-fixtures.ts
 *
 * Same recipe as lesson 1 (`tools/lessons/record-controlled-takeoff.ts`): the viewer's
 * damage-aware simulation (`AppFlight.stepOnce`, still air, default Ranger) flown under
 * scripted inputs, telemetry kept every 25th step (0.1 s), nothing synthesised or
 * interpolated. The pilots below are deterministic functions of the simulated state, so a
 * re-run regenerates the fixtures byte for byte. Nothing here is imported by the graders:
 * the graders see only the recorded files.
 *
 * Lessons 2–4 start in the air at the placement their definition declares. `AppFlight` has
 * no way to restart its recorder at a custom state, so those flights observe the same
 * `createTelemetryRecorder` the viewer uses, with the same arguments `AppFlight.stepOnce`
 * passes (state, controls, damage, impacts, terminal). Lesson 5 starts on the strip.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { FIXED_STEP_SECONDS, initialState } from '../src/core/simulation';
import { DOWN, FORWARD, RIGHT, quatFromAxisAngle, rotateBodyToWorld, type Quat } from '../src/core/frames';
import { RANGER_ID } from '../src/data/aircraft/registry';
import { DEFAULT_CONFIGURATION_ID } from '../src/data/config/index';
import { createTelemetryRecorder, type TelemetryFrame } from '../src/sim/telemetry';
import straightAndLevel from '../src/lessons/definitions/straight-and-level.json' with { type: 'json' };
import coordinatedTurn from '../src/lessons/definitions/coordinated-turn.json' with { type: 'json' };
import approachAndLanding from '../src/lessons/definitions/approach-and-landing.json' with { type: 'json' };

// The browser bundler resolves this directory import; the demo hook only adds .ts.
registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(specifier === '../data/config' ? '../data/config/index.ts' : specifier, context);
  },
});
const { AppFlight } = await import('../src/app/flight');
type Flight = InstanceType<typeof AppFlight>;

const DEG = 180 / Math.PI;
const SAMPLE_EVERY_STEPS = 25;
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

function attitude(q: Quat) {
  const nose = rotateBodyToWorld(q, FORWARD);
  const right = rotateBodyToWorld(q, RIGHT);
  const down = rotateBodyToWorld(q, DOWN);
  return { heading: Math.atan2(nose.y, nose.x), pitch: Math.asin(clamp(-nose.z, -1, 1)), bank: Math.atan2(right.z, down.z) };
}

interface Command { aileron: number; elevator: number; rudder: number; throttle: number; brakes?: number }
type Pilot = (flight: Flight, time: number) => Command | 'stop';

interface Start { northM: number; eastM: number; heightM: number; airspeedMs: number; headingDeg: number }

/** Place the airframe in the air, level, on its declared heading, at its declared speed. */
function place(flight: Flight, start: Start): void {
  const heading = start.headingDeg / DEG;
  flight.state = initialState({
    position: { x: start.northM, y: start.eastM, z: -start.heightM },
    velocity: { x: start.airspeedMs * Math.cos(heading), y: start.airspeedMs * Math.sin(heading), z: 0 },
    attitude: quatFromAxisAngle({ x: 0, y: 0, z: 1 }, heading),
  });
}

function fly(flight: Flight, pilot: Pilot, maxSeconds: number): TelemetryFrame[] {
  const recorder = createTelemetryRecorder({
    aircraft: flight.aircraft,
    atmosphere: { density: flight.atmosphere.density, windAt: (time) => flight.atmosphere.windAt(time) },
  });
  const frame = () => {
    const latest = recorder.latest();
    if (latest === undefined) throw new Error('Expected a recorded frame');
    return latest;
  };
  recorder.observe(flight.state, flight.controls, { damage: flight.damage });
  const frames = [frame()];
  for (let step = 1; step * FIXED_STEP_SECONDS <= maxSeconds; step += 1) {
    const command = pilot(flight, flight.state.time);
    if (command === 'stop') break;
    flight.controls = { aileron: command.aileron, elevator: command.elevator, rudder: command.rudder, throttle: command.throttle };
    flight.brakes = command.brakes ?? 0;
    flight.stepOnce();
    recorder.observe(flight.state, flight.controls, { damage: flight.damage, impacts: flight.impacts, terminal: flight.crashed });
    if (step % SAMPLE_EVERY_STEPS === 0 || flight.crashed) frames.push(frame());
    if (flight.crashed) break;
  }
  return frames;
}

// ---- Pilot building blocks: a bank hold, a pitch hold, and the loops that command them.

const bankHold = (flight: Flight, bankCommand: number) => clamp(
  1.5 * (bankCommand - attitude(flight.state.attitude).bank) - 0.3 * flight.state.rates.x, -0.5, 0.5);
const pitchHold = (flight: Flight, pitchCommand: number) => clamp(
  2 * (pitchCommand - attitude(flight.state.attitude).pitch) - 0.3 * flight.state.rates.y, -0.5, 0.5);
const headingBank = (flight: Flight, headingCommand: number, limit = 0.5) => clamp(
  1.2 * wrap(headingCommand - attitude(flight.state.attitude).heading), -limit, limit);
/** Altitude hold through a vertical-speed command; `extra` adds pitch for a banked turn. */
function altitudePitch(flight: Flight, heightCommand: number, extra = 0): number {
  const height = -flight.state.position.z;
  const climbRate = -flight.state.velocity.z;
  const rateCommand = clamp(0.25 * (heightCommand - height), -1.5, 2.5);
  return clamp(0.03 + 0.08 * (rateCommand - climbRate) + extra, -0.2, 0.25);
}
const speedThrottle = (flight: Flight, speedCommand: number, rateCommand = 0) => clamp(
  0.5 + 0.15 * (speedCommand - Math.hypot(flight.state.velocity.x, flight.state.velocity.y, flight.state.velocity.z)) + 0.05 * rateCommand, 0, 1);

// ---- Lesson 2: straight and level.

const cruiseHeight = straightAndLevel.start.heightM;
const straightPilots = {
  /** Cruise power found at once, small corrections for heading and height. */
  passing: (flight: Flight, time: number): Command => ({
    aileron: bankHold(flight, headingBank(flight, 0, 0.3)),
    elevator: pitchHold(flight, altitudePitch(flight, cruiseHeight)),
    rudder: 0,
    throttle: time < 0.6 ? 0 : 0.5,
  }),
  /** Cruise power but a little aileron left in and the nose not watched: the wings roll off and the height goes. */
  failing: (flight: Flight, time: number): Command => ({
    aileron: 0.03, elevator: 0, rudder: 0, throttle: time < 0.6 ? 0 : 0.42,
  }),
};

// ---- Lesson 3: coordinated turn.

function turnPilot(bankDegrees: number, holdsAltitude: boolean, throttle: number): Pilot {
  let turned = 0;
  let previous: number | undefined;
  return (flight, time) => {
    const { heading, bank } = attitude(flight.state.attitude);
    turned += previous === undefined ? 0 : wrap(heading - previous);
    previous = heading;
    const rolledOut = Math.abs(turned) * DEG >= 90;
    const bankCommand = rolledOut ? 0 : -bankDegrees / DEG; // negative bank = left wing down
    const elevator = holdsAltitude
      ? pitchHold(flight, altitudePitch(flight, coordinatedTurn.start.heightM, Math.abs(bank) > 0.1 ? 0.05 : 0))
      : 0;
    return { aileron: bankHold(flight, bankCommand), elevator, rudder: 0, throttle: time < 0.6 ? 0 : throttle };
  };
}
const turnPilots = {
  /** A 30° left bank, back-pressure to hold the height, rolled out after ~90° of heading. */
  passing: turnPilot(30, true, 0.6),
  /** The same turn with the stick left alone: the nose drops and the height goes. */
  failing: turnPilot(35, false, 0.5),
};

// ---- Lesson 4: approach and landing.

const REST_HEIGHT = approachAndLanding.measurement.restHeightM;
interface ApproachPlan { aimX: number; flareHeight: number | null; approachPitchDeg: number; throttleBias: number; brakes: number }
function approachPilot(plan: ApproachPlan, start: Start): Pilot {
  let stoppedAt: number | undefined;
  let touchedDown = false;
  return (flight, time) => {
    const { state } = flight;
    const height = -state.position.z - REST_HEIGHT;
    touchedDown ||= height < 0.02;
    if (touchedDown) {
      stoppedAt ??= time;
      if ((Math.hypot(state.velocity.x, state.velocity.y) < 0.5 && time > stoppedAt + 1) || time > stoppedAt + 25) return 'stop';
    }
    const glide = (start.heightM - REST_HEIGHT) / (plan.aimX - start.northM);
    const desired = Math.max(0, (plan.aimX - state.position.x) * glide);
    const flaring = plan.flareHeight !== null && height < plan.flareHeight;
    const pitchCommand = (flaring ? 4 : plan.approachPitchDeg) / DEG;
    const throttle = flaring || height < 0.3 ? 0 : clamp(plan.throttleBias + 0.04 * (height - desired), 0, 0.6);
    const bankCommand = clamp(-0.05 * state.position.y - attitude(state.attitude).heading, -0.15, 0.15);
    return {
      aileron: bankHold(flight, bankCommand), elevator: pitchHold(flight, pitchCommand), rudder: 0, throttle,
      brakes: touchedDown ? plan.brakes : 0,
    };
  };
}
const landingStart = approachAndLanding.start;
const landingPilots = {
  /** Glide to the aiming point, round out below 1 m, brake on the roll. */
  passing: approachPilot({ aimX: 20, flareHeight: 1, approachPitchDeg: -3, throttleBias: 0.05, brakes: 0.6 }, landingStart),
  /** A steep, fast, nose-low approach with no round-out: a hard, bouncing landing. */
  failing: approachPilot({ aimX: 20, flareHeight: null, approachPitchDeg: -8, throttleBias: 0, brakes: 0.6 }, landingStart),
};

// ---- Lesson 5: full circuit (left-hand pattern).

interface CircuitPlan { flare: boolean; approachPitchDeg: number; throttleBias: number }
function circuitPilot(plan: CircuitPlan): Pilot {
  const cruise = 18;
  const aimX = 60;
  let leg: 'roll' | 'climb' | 'crosswind' | 'downwind' | 'base' | 'final' = 'roll';
  let touchedDown = false;
  let stoppedAt: number | undefined;
  let finalStartHeight: number | undefined;
  let finalStartX = 0;
  return (flight, time) => {
    const { state } = flight;
    const { x, y } = state.position;
    const height = -state.position.z - REST_HEIGHT;
    const speed = Math.hypot(state.velocity.x, state.velocity.y, state.velocity.z);
    const heading = attitude(state.attitude).heading;
    if (leg === 'roll' && speed >= 10) leg = 'climb';
    else if (leg === 'climb' && (height > cruise - 2 || x > 130)) leg = 'crosswind';
    else if (leg === 'crosswind' && y < -55) leg = 'downwind';
    else if (leg === 'downwind' && x < -60) leg = 'base';
    else if (leg === 'base' && y > -42) { leg = 'final'; finalStartHeight = height; finalStartX = x; }
    touchedDown ||= leg === 'final' && height < 0.02;
    if (touchedDown) {
      stoppedAt ??= time;
      if ((Math.hypot(state.velocity.x, state.velocity.y) < 0.5 && time > stoppedAt + 1) || time > stoppedAt + 25) return 'stop';
    }
    if (leg === 'roll') {
      return { aileron: 0, elevator: 0, rudder: 0, throttle: 1 };
    }
    const target = { climb: 0, crosswind: -Math.PI / 2, downwind: Math.PI, base: Math.PI / 2, final: 0 }[leg];
    let headingCommand = target;
    if (leg === 'final') headingCommand = clamp(-0.03 * y, -0.12, 0.12);
    const bank = headingBank(flight, headingCommand, 0.5);
    if (leg === 'final') {
      const glide = ((finalStartHeight ?? height) - 0) / (aimX - finalStartX);
      const desired = Math.max(0, (aimX - x) * glide);
      const flaring = plan.flare && height < 1;
      const pitchCommand = (flaring ? 4 : plan.approachPitchDeg - 6 * Math.abs(attitude(state.attitude).bank)) / DEG;
      const throttle = flaring || height < 0.3 ? 0 : clamp(plan.throttleBias + 0.1 * (height - desired), 0, 0.6);
      return { aileron: bankHold(flight, bank), elevator: pitchHold(flight, pitchCommand), rudder: 0, throttle, brakes: touchedDown ? 0.6 : 0 };
    }
    const heightCommand = leg === 'base' ? 16 : cruise;
    const climbing = leg === 'climb';
    const extra = Math.abs(attitude(state.attitude).bank) > 0.1 ? 0.05 : 0;
    const pitch = climbing ? 0.2 : altitudePitch(flight, heightCommand, extra);
    return {
      aileron: bankHold(flight, bank), elevator: pitchHold(flight, pitch), rudder: 0,
      throttle: climbing ? 1 : speedThrottle(flight, 12),
    };
  };
}
const circuitPilots = {
  passing: circuitPilot({ flare: true, approachPitchDeg: -1, throttleBias: 0.2 }),
  failing: circuitPilot({ flare: false, approachPitchDeg: -8, throttleBias: 0 }),
};

// ---- Recording.

interface Recording { id: string; name: 'passing' | 'failing'; pilot: Pilot; maxSeconds: number; start: Start | null; note: string }
const recordings: Recording[] = [
  { id: 'straight-and-level', name: 'passing', pilot: straightPilots.passing, maxSeconds: 30, start: straightAndLevel.start, note: 'cruise throttle 0.5 from t=0.6 s, heading and height held with small corrections' },
  { id: 'straight-and-level', name: 'failing', pilot: straightPilots.failing, maxSeconds: 30, start: straightAndLevel.start, note: 'throttle 0.42, aileron 0.03 held, elevator centred' },
  { id: 'coordinated-turn', name: 'passing', pilot: turnPilots.passing, maxSeconds: 30, start: coordinatedTurn.start, note: '30 degree left bank, height held, rolled out after 90 degrees' },
  { id: 'coordinated-turn', name: 'failing', pilot: turnPilots.failing, maxSeconds: 30, start: coordinatedTurn.start, note: '35 degree left bank, elevator centred, rolled out after 90 degrees' },
  { id: 'approach-and-landing', name: 'passing', pilot: landingPilots.passing, maxSeconds: 60, start: landingStart, note: 'glide to x=20 m, round out below 1 m, brakes 0.6 on the roll' },
  { id: 'approach-and-landing', name: 'failing', pilot: landingPilots.failing, maxSeconds: 60, start: landingStart, note: 'steep nose-low approach, no round-out, brakes 0.6 on the roll' },
  { id: 'full-circuit', name: 'passing', pilot: circuitPilots.passing, maxSeconds: 120, start: null, note: 'takeoff, left circuit, glide to x=20 m, round out, brakes 0.6' },
  { id: 'full-circuit', name: 'failing', pilot: circuitPilots.failing, maxSeconds: 120, start: null, note: 'takeoff, left circuit, steep approach without round-out' },
];

const fixtureDirectory = new URL('../tests/fixtures/lessons/', import.meta.url);
mkdirSync(fixtureDirectory, { recursive: true });
const round = (_key: string, value: unknown) => typeof value === 'number' ? Number(value.toFixed(6)) : value;
const only = process.argv.slice(2);

for (const { id, name, pilot, maxSeconds, start, note } of recordings) {
  if (only.length > 0 && !only.includes(id)) continue;
  const flight = new AppFlight(false);
  if (start !== null) place(flight, start);
  const frames = fly(flight, pilot, maxSeconds);
  const samples = frames.map(({ time, position, velocity, attitude: q, airspeed, sideslip }) =>
    JSON.stringify({ time, position, velocity, attitude: q, airspeed, sideslip }, round));
  const metadata = {
    provenance: {
      recorder: 'node --import ./tools/demo/hooks.mjs scripts/record-lesson-fixtures.ts',
      simulation: 'AppFlight(false), damage-aware stepOnce, telemetry recorder observed after every step',
      fixedStepSeconds: FIXED_STEP_SECONDS,
      sampleEverySteps: SAMPLE_EVERY_STEPS,
      maxSeconds,
      placement: start,
      pilot: note,
      decimals: 6,
    },
    context: {
      aircraftId: RANGER_ID, configurationId: DEFAULT_CONFIGURATION_ID,
      windOn: flight.windOn, cameraMode: 'pilot-station', crashed: flight.crashed,
    },
  };
  const header = JSON.stringify(metadata, null, 2).slice(0, -2);
  writeFileSync(new URL(`${id}-${name}.json`, fixtureDirectory),
    `${header},\n  "samples": [\n    ${samples.join(',\n    ')}\n  ]\n}\n`);
  const last = frames[frames.length - 1];
  console.log(`${id}-${name}: ${frames.length} samples, ${last?.time.toFixed(1)} s, crashed=${flight.crashed}, damage=${JSON.stringify(flight.damage)}`);
}
