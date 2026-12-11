/**
 * Records the passing and failing flight fixtures of the five diagnosis rules (M8 T2b, S2/S6).
 *
 *   node --import ./tools/demo/hooks.mjs scripts/record-diagnosis-fixtures.ts
 *
 * Same recipe as the lesson recorder (`scripts/record-lesson-fixtures.ts`): the viewer's
 * damage-aware simulation, telemetry observed after every step, nothing synthesised or
 * interpolated. The pilots below are deterministic functions of the simulated state, so a
 * re-run regenerates every file byte for byte.
 *
 * The difference from the lesson recorder is what is stored. A lesson fixture keeps six
 * fields per sample; a diagnosis fixture must keep the *whole* telemetry frame, because a
 * rule may cite any quantity the frame carries and the citation contract (ADR-0003) is
 * only meaningful over real frames. So each file holds the last 5 s of the 100 Hz ring
 * buffer, thinned to every fourth sample (25 Hz, 125 frames), with every `TelemetryFrame`
 * field present and every number rounded to six decimals (§3.4's grid: 0.04 s apart).
 *
 * One wind exception: `AppFlight` only offers still air or its own 2.5 m/s gusty wind, and
 * the crosswind rule needs a steady 4 m/s crosswind. That pair is stepped through
 * `stepWithDamage` with `constantWind(vec3(0, 4, 0))` — the pattern `tests/scenario/
 * damage.test.ts` uses — with the same telemetry recorder and the same observation
 * arguments `AppFlight.stepOnce` passes.
 *
 * The pairs differ only in the pilot: each rule has one flight that makes the rule fire and
 * one that does not, from the same placement, through the same recorder, under the same
 * air. Nothing here is imported by the tests beyond the recorded files; the script also
 * prints, per fixture, what the committed engine makes of the thinned frames.
 *
 * `--out <dir>` writes somewhere else (the fixture test regenerates into a temp directory)
 * and a rule id filters the run, like the lesson recorder:
 *
 *   ... scripts/record-diagnosis-fixtures.ts --out /tmp/x stall
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';

import type { Aircraft } from '../src/core/aircraft';
import { constantWind, type Atmosphere } from '../src/core/atmosphere';
import {
  createDamageState,
  hasCriticalDamage,
  stepWithDamage,
  type DamageState as ZoneDamage,
  type ImpactEvent,
} from '../src/core/damage';
import { NEUTRAL_CONTROLS, type ControlInputs } from '../src/core/forces';
import {
  DOWN,
  FORWARD,
  RIGHT,
  angleOfAttack,
  quatFromAxisAngle,
  rotateBodyToWorld,
  rotateWorldToBody,
  vec3,
  type Quat,
  type Vec3,
} from '../src/core/frames';
import { FIXED_STEP_SECONDS, initialState, type FlightState } from '../src/core/simulation';
import { RANGER_ID, defaultAircraft } from '../src/data/aircraft/registry';
import { DEFAULT_CONFIGURATION_ID } from '../src/data/config/index';
import { diagnose } from '../src/diagnosis/engine';
import approachAndLanding from '../src/lessons/definitions/approach-and-landing.json' with { type: 'json' };
import straightAndLevel from '../src/lessons/definitions/straight-and-level.json' with { type: 'json' };
import {
  TELEMETRY_CAPACITY,
  TELEMETRY_RATE_HZ,
  TELEMETRY_WINDOW_SECONDS,
  createTelemetryRecorder,
  type TelemetryFrame,
} from '../src/sim/telemetry';

// The browser bundler resolves this directory import; the demo hook only adds .ts.
registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(specifier === '../data/config' ? '../data/config/index.ts' : specifier, context);
  },
});
const { AppFlight } = await import('../src/app/flight');
const { configurationEntryOf } = await import('../src/app/configuration');

const DEG = 180 / Math.PI;
/** The frame rate the fixtures are thinned to: every fourth 100 Hz sample. */
const THIN_EVERY_FRAMES = 4;
/** The strip runs north, so a cross-track offset is the frame's own east coordinate. */
const RUNWAY_HEADING_DEG = 0;
/** The steady crosswind the bespoke pair flies in: 4 m/s from the west, toward +Y. */
const CROSSWIND: Vec3 = vec3(0, 4, 0);
/** How long after the wheels touch the approach pilots keep recording, seconds. */
const STOP_AFTER_TOUCHDOWN_SECONDS = 2;

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

function attitude(q: Quat) {
  const nose = rotateBodyToWorld(q, FORWARD);
  const right = rotateBodyToWorld(q, RIGHT);
  const down = rotateBodyToWorld(q, DOWN);
  return { heading: Math.atan2(nose.y, nose.x), pitch: Math.asin(clamp(-nose.z, -1, 1)), bank: Math.atan2(right.z, down.z) };
}

const groundSpeed = (state: FlightState) => Math.hypot(state.velocity.x, state.velocity.y);
const alphaOf = (state: FlightState) => angleOfAttack(rotateWorldToBody(state.attitude, state.velocity));

interface Command { aileron: number; elevator: number; rudder: number; throttle: number; brakes?: number }
type Pilot = (flight: Flyer, time: number) => Command | 'stop';

interface Start { northM: number; eastM: number; heightM: number; airspeedMs: number; headingDeg: number }

/**
 * What a pilot needs to steer: the state, the sticks, the damage and the air.
 *
 * `AppFlight` is one; `windFlight` below is the other, for the one case `AppFlight` cannot
 * express. Both record through the same `fly()`.
 */
interface Flyer {
  aircraft: Aircraft;
  state: FlightState;
  controls: ControlInputs;
  brakes: number;
  readonly damage: ZoneDamage;
  readonly impacts: readonly ImpactEvent[];
  readonly crashed: boolean;
  readonly atmosphere: Atmosphere;
  stepOnce(): void;
}

/** Place the airframe in the air, level, on its declared heading, at its declared speed. */
function place(flight: Flyer, start: Start): void {
  const heading = start.headingDeg / DEG;
  flight.state = initialState({
    position: { x: start.northM, y: start.eastM, z: -start.heightM },
    velocity: { x: start.airspeedMs * Math.cos(heading), y: start.airspeedMs * Math.sin(heading), z: 0 },
    attitude: quatFromAxisAngle(DOWN, heading),
  });
}

/**
 * A flyer stepped through `stepWithDamage` in the air it is handed — the pattern
 * `tests/scenario/damage.test.ts` uses, wrapped in the same damage-aware observation
 * `AppFlight.stepOnce` makes. It is the only way to fly a constant wind.
 */
function windFlight(air: Atmosphere, start: Start): Flyer {
  const aircraft = defaultAircraft().aircraft;
  let damage = createDamageState();
  let impacts: readonly ImpactEvent[] = [];
  const thresholdScale = configurationEntryOf(aircraft)?.damageThresholdProxy ?? 1;
  const flight: Flyer = {
    aircraft,
    state: initialState(),
    controls: NEUTRAL_CONTROLS,
    brakes: 0,
    get damage() { return damage; },
    get impacts() { return impacts; },
    get crashed() { return hasCriticalDamage(damage); },
    atmosphere: air,
    stepOnce() {
      if (hasCriticalDamage(damage)) return;
      const result = stepWithDamage(
        aircraft, flight.state, flight.controls, damage, air, flight.brakes, thresholdScale,
      );
      flight.state = result.state;
      damage = result.damage;
      impacts = result.impacts;
    },
  };
  place(flight, start);
  return flight;
}

interface FlightResult {
  /** The recorder's own 5 s ring buffer at the end of the flight, oldest first. */
  readonly frames: readonly TelemetryFrame[];
  readonly crashed: boolean;
  readonly damage: ZoneDamage;
}

/**
 * Fly `pilot` over `flight` until it stops, crashes or runs out of time, observing the
 * recorder after every step exactly as `AppFlight.stepOnce` does.
 */
function fly(flight: Flyer, pilot: Pilot, maxSeconds: number): FlightResult {
  const recorder = createTelemetryRecorder({
    aircraft: flight.aircraft,
    atmosphere: { density: flight.atmosphere.density, windAt: (time) => flight.atmosphere.windAt(time) },
  });
  recorder.observe(flight.state, flight.controls, { damage: flight.damage });
  for (let step = 1; step * FIXED_STEP_SECONDS <= maxSeconds; step += 1) {
    const command = pilot(flight, flight.state.time);
    if (command === 'stop') break;
    flight.controls = { aileron: command.aileron, elevator: command.elevator, rudder: command.rudder, throttle: command.throttle };
    flight.brakes = command.brakes ?? 0;
    flight.stepOnce();
    recorder.observe(flight.state, flight.controls, { damage: flight.damage, impacts: flight.impacts, terminal: flight.crashed });
    if (flight.crashed) break;
  }
  return { frames: recorder.frames(), crashed: flight.crashed, damage: flight.damage };
}

// ---- Pilot building blocks: the lesson recorder's bank/pitch holds and its speed loops.

const bankHold = (flight: Flyer, bankCommand: number) => clamp(
  1.5 * (bankCommand - attitude(flight.state.attitude).bank) - 0.3 * flight.state.rates.x, -0.5, 0.5);
const pitchHold = (flight: Flyer, pitchCommand: number) => clamp(
  2 * (pitchCommand - attitude(flight.state.attitude).pitch) - 0.3 * flight.state.rates.y, -0.5, 0.5);
const headingBank = (flight: Flyer, headingCommand: number, limit = 0.5) => clamp(
  1.2 * wrap(headingCommand - attitude(flight.state.attitude).heading), -limit, limit);
/** Altitude hold through a vertical-speed command; `extra` adds pitch for a banked turn. */
function altitudePitch(flight: Flyer, heightCommand: number, extra = 0): number {
  const height = -flight.state.position.z;
  const climbRate = -flight.state.velocity.z;
  const rateCommand = clamp(0.25 * (heightCommand - height), -1.5, 2.5);
  return clamp(0.03 + 0.08 * (rateCommand - climbRate) + extra, -0.2, 0.25);
}

// ---- Rule 1, stall: level flight, then the stick held back with the power off.

const cruiseHeight = straightAndLevel.start.heightM;
const levelStart = straightAndLevel.start;
// The stall pair places the aircraft itself and never applies the lesson's start throttle, so its
// recorded placement must not claim one.
const { throttle: _lessonThrottle, ...levelPlacement } = levelStart;

/** Gentle level flight: the lesson's own cruise pilot, so the wing never gets near the stall. */
const levelPilot: Pilot = (flight, time) => ({
  aileron: bankHold(flight, headingBank(flight, 0, 0.3)),
  elevator: pitchHold(flight, altitudePitch(flight, cruiseHeight)),
  rudder: 0,
  throttle: time < 0.6 ? 0 : 0.5,
});

/**
 * Lead in at cruise, then throttle shut and the elevator fully back (the stick back, nose
 * up — the sign the lesson's pitch hold uses) until the wing has been past `alphaStall` for
 * 0.6 s, then release and recover. The 0.6 s is twice the rule's 0.2 s so the pull survives
 * the thinning to 25 Hz.
 */
function stallPilot(): Pilot {
  const limit = defaultAircraft().aircraft.lift.alphaStall;
  let stalledFor = 0;
  let releasedAt: number | undefined;
  return (flight, time) => {
    if (releasedAt !== undefined) {
      if (time > releasedAt + 2.2) return 'stop';
      return {
        aileron: bankHold(flight, headingBank(flight, 0, 0.3)),
        elevator: pitchHold(flight, altitudePitch(flight, cruiseHeight)),
        rudder: 0,
        throttle: 1,
      };
    }
    if (time < 3) return levelPilot(flight, time);
    stalledFor = alphaOf(flight.state) > limit ? stalledFor + FIXED_STEP_SECONDS : 0;
    if (stalledFor >= 0.6) releasedAt = time;
    return {
      aileron: bankHold(flight, headingBank(flight, 0, 0.3)),
      elevator: 1,
      rudder: 0,
      throttle: 0,
    };
  };
}

// ---- Rules 2 and 5, the strip: glide to the aiming point, optionally round out.

const REST_HEIGHT = approachAndLanding.measurement.restHeightM;
const landingStart = approachAndLanding.start;

interface ApproachPlan {
  aimX: number;
  /** Height below which the pilot pulls the nose up to the round-out attitude, or null to never round out. */
  flareHeight: number | null;
  approachPitchDeg: number;
  throttleBias: number;
  brakes: number;
  /** Lever held after the wheels touch; 0 shuts it, anything above keeps thrust commanded. */
  keepThrottle: number;
}

/** The lesson recorder's own landing pilot, stopping two seconds after the wheels touch. */
function approachPilot(plan: ApproachPlan, start: Start): Pilot {
  let stoppedAt: number | undefined;
  let touchedDown = false;
  return (flight, time) => {
    const { state } = flight;
    const height = -state.position.z - REST_HEIGHT;
    touchedDown ||= height < 0.02;
    if (touchedDown) {
      stoppedAt ??= time;
      if (time > stoppedAt + STOP_AFTER_TOUCHDOWN_SECONDS) return 'stop';
    }
    const glide = (start.heightM - REST_HEIGHT) / (plan.aimX - start.northM);
    const desired = Math.max(0, (plan.aimX - state.position.x) * glide);
    const flaring = plan.flareHeight !== null && height < plan.flareHeight;
    const pitchCommand = (flaring ? 4 : plan.approachPitchDeg) / DEG;
    const throttle = touchedDown || flaring || height < 0.3
      ? plan.keepThrottle
      : clamp(plan.throttleBias + 0.04 * (height - desired), 0, 0.6);
    const bankCommand = clamp(-0.05 * state.position.y - attitude(state.attitude).heading, -0.15, 0.15);
    return {
      aileron: bankHold(flight, bankCommand),
      elevator: pitchHold(flight, pitchCommand),
      rudder: 0,
      throttle: clamp(throttle, 0, 1),
      brakes: touchedDown ? plan.brakes : 0,
    };
  };
}

const landingPlan = {
  /** Glide to the aiming point, round out below 1 m, brake on the roll. */
  passing: { aimX: 20, flareHeight: 1, approachPitchDeg: -3, throttleBias: 0.05, brakes: 0.6, keepThrottle: 0 },
  /** A steep, fast, nose-low approach with no round-out: a hard, bouncing landing. */
  failing: { aimX: 20, flareHeight: null, approachPitchDeg: -8, throttleBias: 0, brakes: 0.6, keepThrottle: 0 },
};

/**
 * Rule 5's failing flight: a final flown too slowly. The stick is held back and the lever
 * left nearly shut, so the aircraft settles on the back side of the power curve: it arrives
 * over the strip under the lesson's 8.7 m/s minimum and still touches down.
 */
interface SlowPlan { elevator: number; throttle: number; brakes: number }

/** One held back-stick and one low power setting for the whole final, no feedback. */
function slowApproachPilot(plan: SlowPlan): Pilot {
  let stoppedAt: number | undefined;
  let touchedDown = false;
  return (flight, time) => {
    const height = -flight.state.position.z - REST_HEIGHT;
    touchedDown ||= height < 0.02;
    if (touchedDown) {
      stoppedAt ??= time;
      if (time > stoppedAt + STOP_AFTER_TOUCHDOWN_SECONDS) return 'stop';
    }
    return {
      aileron: bankHold(flight, headingBank(flight, 0, 0.2)),
      elevator: plan.elevator,
      rudder: 0,
      throttle: touchedDown ? 0 : plan.throttle,
      brakes: touchedDown ? plan.brakes : 0,
    };
  };
}

// ---- Rule 3, crosswind: a bespoke constant wind, one pilot correcting and one not.

const crosswindStart = { northM: -160, eastM: 0, heightM: 15, airspeedMs: 11, headingDeg: 0 };

/**
 * Final to the strip in a steady 4 m/s wind from the west.
 *
 * `corrects` is the whole difference between the pair: the failing pilot holds the runway
 * heading and lets the wind carry it off the centreline; the passing one crabs into the wind
 * (nose west of the strip) and adds a cross-track term, so the ground track stays on it.
 */
function crosswindPilot(corrects: boolean, start: Start, stopAfterTouchdown = STOP_AFTER_TOUCHDOWN_SECONDS): Pilot {
  let stoppedAt: number | undefined;
  let touchedDown = false;
  return (flight, time) => {
    const { state } = flight;
    const height = -state.position.z - REST_HEIGHT;
    touchedDown ||= height < 0.02;
    if (touchedDown) {
      stoppedAt ??= time;
      if (time > stoppedAt + stopAfterTouchdown) return 'stop';
    }
    const glide = (start.heightM - REST_HEIGHT) / (20 - start.northM);
    const desired = Math.max(0, (20 - state.position.x) * glide);
    const flaring = height < 1;
    const pitchCommand = (flaring ? 4 : -3) / DEG;
    const throttle = flaring || height < 0.3 ? 0 : clamp(0.05 + 0.04 * (height - desired), 0, 0.6);
    // Crab so that the ground track (air velocity plus wind) points at the centreline.
    const track = clamp(-0.06 * state.position.y, -0.25, 0.25);
    const crab = track - Math.asin(clamp(CROSSWIND.y * Math.cos(track) / Math.max(groundSpeed(state), 6), -1, 1));
    const headingCommand = corrects ? crab : 0;
    return {
      aileron: bankHold(flight, headingBank(flight, headingCommand, 0.6)),
      elevator: pitchHold(flight, pitchCommand),
      rudder: 0,
      throttle,
      brakes: touchedDown ? 0.6 : 0,
    };
  };
}

// ---- Rule 4, thrust lost: the same final, once without a round-out and once with one.

// ---- Recording.

interface Recording {
  ruleId: string;
  outcome: 'passing' | 'failing';
  note: string;
  wind: string;
  placement: Record<string, unknown>;
  maxSeconds: number;
  flight: () => Flyer;
  pilot: Pilot;
}

function appFlight(start: Start): Flyer {
  const flight: Flyer = new AppFlight(false);
  place(flight, start);
  return flight;
}

const recordings: Recording[] = [
  {
    ruleId: 'stall',
    outcome: 'failing',
    maxSeconds: 12,
    wind: 'still air (AppFlight(false))',
    placement: levelPlacement,
    flight: () => appFlight(levelStart),
    pilot: stallPilot(),
    note: 'level lead-in at cruise, then throttle 0 with the elevator held fully back until the wing had been above alphaStall for 0.6 s, then a 2 s recovery',
  },
  {
    ruleId: 'stall',
    outcome: 'passing',
    maxSeconds: 12,
    wind: 'still air (AppFlight(false))',
    placement: levelPlacement,
    flight: () => appFlight(levelStart),
    pilot: levelPilot,
    note: 'cruise throttle 0.5 from t=0.6 s, heading and height held with small corrections',
  },
  {
    ruleId: 'excess-sink',
    outcome: 'failing',
    maxSeconds: 60,
    wind: 'still air (AppFlight(false))',
    placement: { ...landingStart },
    flight: () => appFlight(landingStart),
    pilot: approachPilot(landingPlan.failing, landingStart),
    note: 'steep nose-low approach, no round-out, brakes 0.6 on the roll, stops 2 s after touchdown',
  },
  {
    ruleId: 'excess-sink',
    outcome: 'passing',
    maxSeconds: 60,
    wind: 'still air (AppFlight(false))',
    placement: { ...landingStart },
    flight: () => appFlight(landingStart),
    pilot: approachPilot(landingPlan.passing, landingStart),
    note: 'glide to x=20 m, round out below 1 m, brakes 0.6 on the roll, stops 2 s after touchdown',
  },
  {
    ruleId: 'approach-slow',
    outcome: 'failing',
    maxSeconds: 60,
    wind: 'still air (AppFlight(false))',
    placement: { ...landingStart },
    flight: () => appFlight(landingStart),
    pilot: slowApproachPilot({ elevator: 0.6, throttle: 0.04, brakes: 0.6 }),
    note: 'the same final flown too slowly: the stick held back with 0.04 of throttle, so the aircraft settles under the lesson minimum before the wheels touch',
  },
  {
    ruleId: 'approach-slow',
    outcome: 'passing',
    maxSeconds: 60,
    wind: 'still air (AppFlight(false))',
    placement: { ...landingStart },
    flight: () => appFlight(landingStart),
    pilot: approachPilot(landingPlan.passing, landingStart),
    note: 'glide to x=20 m, round out below 1 m, brakes 0.6 on the roll, stops 2 s after touchdown',
  },
  {
    ruleId: 'crosswind',
    outcome: 'failing',
    maxSeconds: 60,
    wind: 'constantWind(vec3(0, 4, 0)): a steady 4 m/s from the west, toward +Y',
    placement: { ...crosswindStart },
    flight: () => windFlight(constantWind(CROSSWIND), crosswindStart),
    pilot: crosswindPilot(false, crosswindStart, 0),
    note: 'final in a 4 m/s crosswind with the runway heading held and no cross-track correction: the wind carries it off the strip; the recording stops as the wheels touch',
  },
  {
    ruleId: 'crosswind',
    outcome: 'passing',
    maxSeconds: 60,
    wind: 'constantWind(vec3(0, 4, 0)): a steady 4 m/s from the west, toward +Y',
    placement: { ...crosswindStart },
    flight: () => windFlight(constantWind(CROSSWIND), crosswindStart),
    pilot: crosswindPilot(true, crosswindStart, 0),
    note: 'the same final in the same wind, crabbing into it so the ground track stays on the centreline; the recording stops as the wheels touch',
  },
  {
    ruleId: 'thrust-lost',
    outcome: 'failing',
    maxSeconds: 60,
    wind: 'still air (AppFlight(false))',
    placement: { ...landingStart },
    flight: () => appFlight(landingStart),
    pilot: approachPilot({ aimX: 20, flareHeight: null, approachPitchDeg: -10, throttleBias: 0.1, brakes: 0.6, keepThrottle: 0.35 }, landingStart),
    note: 'a steep nose-low approach with no round-out and the lever left open: the nose reaches the strip and the propeller disc is destroyed, so the throttle commands thrust the aircraft does not get',
  },
  {
    ruleId: 'thrust-lost',
    outcome: 'passing',
    maxSeconds: 60,
    wind: 'still air (AppFlight(false))',
    placement: { ...landingStart },
    flight: () => appFlight(landingStart),
    pilot: approachPilot({ aimX: 20, flareHeight: 1, approachPitchDeg: -3, throttleBias: 0.05, brakes: 0.6, keepThrottle: 0.35 }, landingStart),
    note: 'the same final with the round-out below 1 m and the lever left open: nothing reaches the propeller, so the damage is nil and the thrust is whatever the throttle gives',
  },
];

// ---- Writing.

const scriptSource = readFileSync(new URL(import.meta.url), 'utf8');
const scriptDigest = createHash('sha256').update(scriptSource).digest('hex');
const round = (_key: string, value: unknown) => (typeof value === 'number' ? Number(value.toFixed(6)) : value);

/** The last 5 s of the ring buffer, thinned to 25 Hz, every field kept. */
function thinnedBuffer(frames: readonly TelemetryFrame[]): readonly TelemetryFrame[] {
  return frames.slice(-TELEMETRY_CAPACITY).filter((_, index) => index % THIN_EVERY_FRAMES === 0);
}

function writeFixture(
  path: URL,
  provenance: Record<string, unknown>,
  context: Record<string, unknown>,
  frames: readonly TelemetryFrame[],
): void {
  const rendered = frames.map((frame) => JSON.stringify(frame, round));
  const header = JSON.stringify({ provenance, context }, null, 2).slice(0, -2);
  writeFileSync(path, `${header},\n  "frames": [\n    ${rendered.join(',\n    ')}\n  ]\n}\n`);
}

const defaultDirectory = new URL('../tests/fixtures/diagnosis/', import.meta.url);
const outAt = process.argv.indexOf('--out');
const outPath = outAt >= 0 ? process.argv[outAt + 1] : undefined;
const directory = outPath === undefined ? defaultDirectory : pathToFileURL(`${outPath.replace(/\/$/, '')}/`);
const only = process.argv.slice(2).filter((arg) => !arg.startsWith('--') && arg !== outPath);
mkdirSync(directory, { recursive: true });
const aircraft = defaultAircraft().aircraft;
const context = { aircraft, runwayHeadingRad: RUNWAY_HEADING_DEG / DEG };

for (const recording of recordings) {
  if (only.length > 0 && !only.includes(recording.ruleId)) continue;
  const flight = recording.flight();
  const result = fly(flight, recording.pilot, recording.maxSeconds);
  const frames = thinnedBuffer(result.frames);
  const provenance = {
    recorder: 'node --import ./tools/demo/hooks.mjs scripts/record-diagnosis-fixtures.ts',
    scriptSha256: scriptDigest,
    simulation: 'damage-aware flight stepped at the core fixed step, telemetry recorder observed after every step with {damage, impacts, terminal}',
    fixedStepSeconds: FIXED_STEP_SECONDS,
    telemetryRateHz: TELEMETRY_RATE_HZ,
    windowSeconds: TELEMETRY_WINDOW_SECONDS,
    thinEveryFrames: THIN_EVERY_FRAMES,
    frames: frames.length,
    maxSeconds: recording.maxSeconds,
    wind: recording.wind,
    placement: recording.placement,
    pilot: recording.note,
    decimals: 6,
  };
  const flightContext = {
    aircraftId: RANGER_ID,
    configurationId: DEFAULT_CONFIGURATION_ID,
    runwayHeadingDeg: RUNWAY_HEADING_DEG,
    rule: recording.ruleId,
    outcome: recording.outcome,
    crashed: result.crashed,
    damage: result.damage,
  };
  const path = new URL(`${recording.ruleId}-${recording.outcome}.json`, directory);
  writeFixture(path, provenance, flightContext, frames);
  const findings = diagnose(JSON.parse(readFileSync(path, 'utf8')).frames as TelemetryFrame[], context, [recording.ruleId]);
  const last = frames[frames.length - 1];
  const first = frames[0];
  console.log(
    `${recording.ruleId}-${recording.outcome}: ${frames.length} frames ${first?.time.toFixed(2)}–${last?.time.toFixed(2)} s, `
    + `crashed=${result.crashed}, damage=${JSON.stringify(result.damage)}, findings=${findings.map((f) => `${f.ruleId}@${f.time.toFixed(2)}s`).join(',') || 'none'}`,
  );
  for (const finding of findings) console.log(`  ${finding.time.toFixed(2)} s: ${finding.text}`);
}
