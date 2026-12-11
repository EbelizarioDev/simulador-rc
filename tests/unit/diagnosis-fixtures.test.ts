/**
 * The recorded flights behind the five diagnosis rules (M8 T2b, S2/S6).
 *
 * Each rule has one failing and one passing fixture, and each fixture is a *whole*
 * flight, not a sketch: the last 5 s of the 100 Hz telemetry buffer, thinned to 25 Hz, with
 * every `TelemetryFrame` field kept. The lesson fixtures store six fields because a lesson
 * grader reads six; a diagnosis rule may cite any quantity the frame carries (ADR-0003), so
 * these fixtures are the contract's own evidence.
 *
 * The pairs come from `scripts/record-diagnosis-fixtures.ts` and differ only in the pilot:
 * same placement, same recorder, same simulation step, same air, and the same script digest
 * in both provenance blocks — which is also asserted against the script on disk, so a
 * fixture cannot survive a change to the recorder it was made with.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, describe, expect, it } from 'vitest';

import { constantWind } from '../../src/core/atmosphere';
import { createDamageState } from '../../src/core/damage';
import { NEUTRAL_CONTROLS } from '../../src/core/forces';
import { vec3 } from '../../src/core/frames';
import { initialState } from '../../src/core/simulation';
import { RANGER_ID, defaultAircraft } from '../../src/data/aircraft/registry';
import { DEFAULT_CONFIGURATION_ID } from '../../src/data/config/index';
import { diagnose } from '../../src/diagnosis/engine';
import { TELEMETRY_CAPACITY, TELEMETRY_WINDOW_SECONDS, createTelemetryRecorder, type TelemetryFrame } from '../../src/sim/telemetry';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const RECORDER = 'scripts/record-diagnosis-fixtures.ts';
const RECORDER_COMMAND = `node --import ./tools/demo/hooks.mjs ${RECORDER}`;
const DIRECTORY = new URL('../fixtures/diagnosis/', import.meta.url);
const AIRCRAFT = defaultAircraft().aircraft;
const CONTEXT = { aircraft: AIRCRAFT, runwayHeadingRad: 0 };

const RULES = ['stall', 'excess-sink', 'crosswind', 'thrust-lost', 'approach-slow'] as const;
const OUTCOMES = ['failing', 'passing'] as const;
type Outcome = (typeof OUTCOMES)[number];

/** How a fixture was recorded: what must be identical across a pair. */
interface Provenance {
  readonly recorder: string;
  readonly scriptSha256: string;
  readonly simulation: string;
  readonly fixedStepSeconds: number;
  readonly telemetryRateHz: number;
  readonly windowSeconds: number;
  readonly thinEveryFrames: number;
  readonly frames: number;
  readonly maxSeconds: number;
  readonly wind: string;
  readonly placement: Record<string, unknown>;
  readonly pilot: string;
  readonly decimals: number;
}

/** What was flown: the scenario, not the recording contract. */
interface FixtureContext {
  readonly aircraftId: string;
  readonly configurationId: string;
  readonly runwayHeadingDeg: number;
  readonly rule: string;
  readonly outcome: string;
  readonly crashed: boolean;
  readonly damage: Record<string, number>;
}

interface Fixture {
  readonly provenance: Provenance;
  readonly context: FixtureContext;
  readonly frames: TelemetryFrame[];
}

function load(rule: string, outcome: Outcome): Fixture {
  return JSON.parse(readFileSync(new URL(`${rule}-${outcome}.json`, DIRECTORY), 'utf8')) as Fixture;
}

/** Every number anywhere in a value, so each one can be held to the recorded precision. */
function numbersIn(value: unknown, found: number[] = []): number[] {
  if (typeof value === 'number') found.push(value);
  else if (Array.isArray(value)) for (const item of value) numbersIn(item, found);
  else if (typeof value === 'object' && value !== null) for (const item of Object.values(value)) numbersIn(item, found);
  return found;
}

const scriptDigest = () => createHash('sha256').update(readFileSync(join(REPO_ROOT, RECORDER), 'utf8')).digest('hex');

describe.each(RULES)('the fixtures of rule "%s"', (rule) => {
  it('explain the failing flight with this rule and leave the passing flight alone', () => {
    const failing = load(rule, 'failing');
    const findings = diagnose(failing.frames, CONTEXT, [rule]);
    expect(findings.map((finding) => finding.ruleId)).toEqual([rule]);
    const first = failing.frames[0]!;
    const last = failing.frames[failing.frames.length - 1]!;
    expect(findings[0]!.time).toBeGreaterThanOrEqual(first.time);
    expect(findings[0]!.time).toBeLessThanOrEqual(last.time);
    expect(findings[0]!.text.length).toBeGreaterThan(0);
    expect(diagnose(load(rule, 'passing').frames, CONTEXT, [rule])).toEqual([]);
  });

  it('differ only in the pilot: one recorder, one placement, one air, one script', () => {
    const failing = load(rule, 'failing').provenance;
    const passing = load(rule, 'passing').provenance;
    expect(failing.recorder).toBe(RECORDER_COMMAND);
    for (const key of Object.keys(failing) as (keyof Provenance)[]) {
      if (key === 'pilot') continue;
      expect(passing[key], key).toEqual(failing[key]);
    }
    expect(passing.pilot).not.toBe(failing.pilot);
    // The digest is the script on disk, in both flights: no code changed between them.
    expect(failing.scriptSha256).toBe(scriptDigest());
  });

  it('was flown in the default Ranger over the strip the diagnosis context describes', () => {
    for (const outcome of OUTCOMES) {
      const { context } = load(rule, outcome);
      expect(context.rule).toBe(rule);
      expect(context.outcome).toBe(outcome);
      expect(context.aircraftId).toBe(RANGER_ID);
      expect(context.configurationId).toBe(DEFAULT_CONFIGURATION_ID);
      expect(context.runwayHeadingDeg).toBe(CONTEXT.runwayHeadingRad);
      expect(context.crashed).toBe(false);
    }
  });
});

describe('the recorded frames', () => {
  const all = RULES.flatMap((rule) => OUTCOMES.map((outcome) => ({ name: `${rule}-${outcome}`, ...load(rule, outcome) })));
  /** A frame the core records itself, to compare the shape against. */
  const fromCore = (() => {
    const recorder = createTelemetryRecorder({ aircraft: AIRCRAFT, atmosphere: constantWind(vec3(0, 4, 0)) });
    recorder.observe(initialState({ velocity: vec3(10, 0, 0) }), NEUTRAL_CONTROLS, { damage: createDamageState() });
    return recorder.frames()[0]!;
  })();

  it('carry every field of a real telemetry frame, with damage measured', () => {
    const zones = Object.keys(createDamageState()).sort();
    for (const { name, frames } of all) {
      for (const frame of frames) {
        expect(Object.keys(frame).sort(), name).toEqual(Object.keys(fromCore).sort());
        for (const key of Object.keys(fromCore) as (keyof TelemetryFrame)[]) {
          expect(typeof frame[key], `${name} ${key}`).toBe(typeof fromCore[key]);
        }
        for (const field of ['position', 'velocity', 'rates', 'wind'] as const) {
          expect(Object.keys(frame[field]).sort(), `${name} ${field}`).toEqual(['x', 'y', 'z']);
        }
        expect(Object.keys(frame.attitude).sort(), name).toEqual(['w', 'x', 'y', 'z']);
        expect(Object.keys(frame.channels).sort(), name).toEqual(['aileron', 'elevator', 'rudder', 'throttle']);
        expect(frame.damage.modelled, name).toBe(true);
        if (frame.damage.modelled) expect(Object.keys(frame.damage.zones).sort(), name).toEqual(zones);
        expect(Array.isArray(frame.contacts), name).toBe(true);
      }
    }
  });

  it('keep every number at the recorded six decimals', () => {
    for (const { name, frames } of all) {
      for (const frame of frames) {
        for (const value of numbersIn(frame)) {
          expect(Number.isFinite(value), `${name} ${value}`).toBe(true);
          expect(Number(value.toFixed(6)), `${name} ${value} is not rounded`).toBe(value);
        }
      }
    }
  });

  it('are the last 5 s of the 100 Hz buffer, thinned to 25 Hz', () => {
    for (const { name, provenance, frames } of all) {
      expect(frames.length, name).toBe(TELEMETRY_CAPACITY / provenance.thinEveryFrames);
      expect(provenance.frames, name).toBe(frames.length);
      expect(provenance.telemetryRateHz).toBe(100);
      expect(provenance.thinEveryFrames).toBe(4);
      for (let index = 1; index < frames.length; index += 1) {
        expect(frames[index]!.time - frames[index - 1]!.time, `${name} frame ${index}`).toBeCloseTo(0.04, 6);
      }
      const span = frames[frames.length - 1]!.time - frames[0]!.time;
      expect(span, name).toBeLessThan(TELEMETRY_WINDOW_SECONDS);
      expect(span + 0.04, name).toBeCloseTo(5, 6);
    }
  });
});

describe('regenerating the fixtures', () => {
  let scratch: string | undefined;

  afterAll(() => {
    if (scratch !== undefined) rmSync(scratch, { recursive: true, force: true });
  });

  it('reproduces every file byte for byte', () => {
    scratch = mkdtempSync(join(tmpdir(), 'diagnosis-fixtures-'));
    const run = spawnSync(process.execPath, ['--import', './tools/demo/hooks.mjs', RECORDER, '--out', scratch], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    });
    expect(run.status, run.stderr).toBe(0);
    const written = readdirSync(scratch).filter((name) => name.endsWith('.json')).sort();
    const expected = RULES.flatMap((rule) => OUTCOMES.map((outcome) => `${rule}-${outcome}.json`)).sort();
    expect(written).toEqual(expected);
    for (const name of written) {
      const regenerated = readFileSync(join(scratch, name));
      const committed = readFileSync(new URL(name, DIRECTORY));
      expect(regenerated.equals(committed), `${name} is not what the recorder writes; re-run it`).toBe(true);
    }
  }, 120_000);
});
