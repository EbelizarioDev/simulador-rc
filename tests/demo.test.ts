/**
 * The terminal demo, pinned end to end through its smoke mode.
 *
 * The demo is the only way the owner can *feel* the model before a renderer
 * exists (M2), so it is a real deliverable and it has to be checkable without a
 * human at a keyboard. This test runs `tools/demo/main.ts` the way the npm
 * script does — through the same ESM hook, with stdin not a terminal — and reads
 * the one-summary-line-per-simulated-second report back:
 *
 * - the process must finish on its own with a clean exit status (a hang is a
 *   failure, not a slow pass: `spawnSync` has a timeout);
 * - the report must carry exactly one summary line per simulated second;
 * - the scripted takeoff must actually leave the strip: a line must say the
 *   wheels are in the air, at a positive wheel clearance, at a plausible time;
 * - two identical runs must print byte-identical output, because the demo adds
 *   no clock of its own to the core's deterministic step.
 *
 * Nothing here re-flies the aircraft: the assertion is on what the demo printed,
 * so a demo that stops working — or a model that stops lifting off — fails here
 * instead of rotting quietly.
 */

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  FLAP_SETTINGS,
  flapDeflectionRad,
  flapSettingPosition,
  validateAircraft,
  type Aircraft,
} from '../src/core/aircraft';
import { NEUTRAL_CONTROLS } from '../src/core/forces';
import { vec3 } from '../src/core/frames';
import { restHeight } from '../src/core/ground';
import { FIXED_STEP_SECONDS, initialState } from '../src/core/simulation';
import { aircraftById } from '../src/data/aircraft/registry';
import { DemoFlight } from '../tools/demo/flight';
import { renderScreen } from '../tools/demo/hud';
import { KeyParser, Pilot as TerminalPilot } from '../tools/demo/input';
import { runSmoke as runSmokeScript } from '../tools/demo/smoke';

/** The repository root, which is also the working directory the npm script runs in. */
const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** The ESM hook that lets `node` resolve the core's extensionless TypeScript imports. */
const HOOK = './tools/demo/hooks.mjs';

/** The demo entry point, run exactly as the `demo` npm script runs it. */
const ENTRY = 'tools/demo/main.ts';

/** Simulated seconds the smoke run flies; short, because the suite pays for it. */
const SMOKE_SECONDS = 20;

interface DemoRun {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

/** Run the smoke mode once, with stdin deliberately not a TTY. */
function runSmoke(seconds: number): DemoRun {
  const result = spawnSync(
    process.execPath,
    ['--import', HOOK, ENTRY, `--smoke=${seconds}`],
    {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 20_000,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

/** One `NNs key=value ...` line of the report. */
interface SummaryLine {
  readonly second: number;
  readonly fields: ReadonlyMap<string, string>;
}

/** The summary lines, in order. Header lines start with `#` and are skipped. */
function summaryLines(stdout: string): SummaryLine[] {
  const lines: SummaryLine[] = [];
  for (const line of stdout.split('\n')) {
    const match = /^\s*(\d+)s\s+(.*)$/.exec(line);
    if (match === null) {
      continue;
    }
    const fields = new Map<string, string>();
    for (const token of (match[2] as string).split(/\s+/)) {
      const split = token.indexOf('=');
      if (split > 0) {
        fields.set(token.slice(0, split), token.slice(split + 1));
      }
    }
    lines.push({ second: Number(match[1]), fields });
  }
  return lines;
}

const RUN = runSmoke(SMOKE_SECONDS);
const SUMMARY = summaryLines(RUN.stdout);

/**
 * The airframe that has the flaps, read the way every other test reads a data
 * file and put through the same `validateAircraft` the demo uses.
 */
const PA18: Aircraft = validateAircraft(
  JSON.parse(
    readFileSync(
      new URL('../src/data/aircraft/pa18-super-cub-1700.json', import.meta.url),
      'utf8',
    ),
  ),
);

const DEGREES = 180 / Math.PI;

/** The lever positions the PA-18 declares, plus clean, read out of the airframe. */
function flapStops(aircraft: Aircraft): readonly number[] {
  return [0, ...FLAP_SETTINGS.map((setting) => flapSettingPosition(aircraft, setting))];
}

describe('the terminal demo smoke mode', () => {
  it('exits on its own with a clean status and no TTY', () => {
    // A non-zero status here is also what a hang looks like: spawnSync's timeout
    // kills the child and leaves `status` null.
    expect(RUN.status).toBe(0);
    expect(RUN.stderr).toBe('');
    expect(RUN.stdout.length).toBeGreaterThan(0);
  });

  it('prints exactly one summary line per simulated second', () => {
    // t=0 (the state before the first step) plus one line per elapsed second.
    expect(SUMMARY).toHaveLength(SMOKE_SECONDS + 1);
    expect(SUMMARY.map((line) => line.second)).toEqual(
      Array.from({ length: SMOKE_SECONDS + 1 }, (_unused, index) => index),
    );
    for (const line of SUMMARY) {
      // Every line is complete: the scripted run always reports the same fields.
      for (const field of [
        'wheels',
        'ias',
        'alt',
        'vs',
        'pitch',
        'bank',
        'hdg',
        'aoa',
        'thr',
        'elev',
        'ail',
        'rud',
        'brk',
        'stalled',
      ]) {
        expect(line.fields.has(field), `line ${line.second}s is missing ${field}`).toBe(true);
      }
    }
  });

  it('starts at rest on the strip with the wheels down', () => {
    const first = SUMMARY[0] as SummaryLine;
    expect(first.fields.get('wheels')).toBe('ground');
    expect(Number(first.fields.get('ias'))).toBeLessThan(1);
    expect(Number(first.fields.get('alt'))).toBeLessThan(0.01);
  });

  it('reports the airframe actually leaving the ground on the scripted takeoff', () => {
    const liftOff = SUMMARY.find((line) => line.fields.get('wheels') === 'air');
    expect(liftOff, 'the scripted takeoff never left the strip').toBeDefined();
    const line = liftOff as SummaryLine;
    // The scripted rotation starts at the bottom of the takeoff band, so the
    // wheels leave in the first few seconds — not at the end of the run. Measured
    // at t=3 s (t=2 s with the 0.094 m mains' arm, which took 24 m to get there).
    expect(line.second).toBeGreaterThan(2);
    expect(line.second).toBeLessThan(8);
    // Airborne is a measured clearance, not a label: the lowest wheel is clear.
    // The line is printed once per simulated second, so the *event* falls a
    // fraction of a second before the print: at t=3 the wheels have only just
    // left (4 cm of altitude) and the vertical speed is still settling through
    // zero — measured -0.13 m/s, where the same line read +0.1 or so with the old
    // arm. What has to be true of THAT line is that the wheels are off the strip;
    // the climb belongs to the next one, and asserting it here would be asserting
    // a sampling instant rather than the lift-off.
    expect(line.fields.get('wheels')).toBe('air');
    expect(Number(line.fields.get('alt'))).toBeGreaterThan(0);
    const next = SUMMARY.find((entry) => entry.second === line.second + 1);
    expect(next, 'the run ended the second after lift-off').toBeDefined();
    expect((next as SummaryLine).fields.get('wheels')).toBe('air');
    // One second later it is climbing, and unambiguously: +0.97 m/s and 0.36 m up.
    expect(Number((next as SummaryLine).fields.get('vs'))).toBeGreaterThan(0);
    expect(Number((next as SummaryLine).fields.get('alt'))).toBeGreaterThan(0.2);
    // And it stays off the ground for the rest of the run, climbing.
    for (const later of SUMMARY.filter((entry) => entry.second >= line.second)) {
      expect(later.fields.get('wheels')).toBe('air');
      expect(Number(later.fields.get('alt'))).toBeGreaterThan(0);
    }
  });

  it('prints byte-identical output on a second run', () => {
    // The core has no clock and the demo's smoke path adds none: if these differ,
    // something started reading wall time or reused hidden generator state.
    expect(runSmoke(SMOKE_SECONDS).stdout).toBe(RUN.stdout);
  });
});

/**
 * The flap lever, from the terminal's keyboard, its HUD and its own scripted
 * pilot. The airframe is the PA-18 — the one with the flaps — loaded through the
 * same `validateAircraft` the demo loads the Ranger with.
 */
describe('the flap lever in the terminal demo', () => {
  it('is the F key, and it steps the declared settings in order and wraps', () => {
    expect(new KeyParser().push('f')).toEqual([{ kind: 'flap' }]);
    expect(new KeyParser().push('F')).toEqual([{ kind: 'flap' }]);

    const pilot = new TerminalPilot(PA18);
    const parser = new KeyParser();
    const stops = flapStops(PA18);
    const seen: number[] = [pilot.controls().flap ?? 0];
    for (let press = 0; press < stops.length + 1; press += 1) {
      for (const action of parser.push('f')) {
        pilot.apply(action);
      }
      seen.push(pilot.controls().flap ?? 0);
    }
    // Clean, takeoff, landing, clean, and on to the first setting again: the
    // file's own order, with no angle typed anywhere in this test.
    expect(seen).toEqual([...stops, stops[0], stops[1]]);
    for (const [index, setting] of FLAP_SETTINGS.entries()) {
      expect(seen[index + 1], setting).toBe(flapSettingPosition(PA18, setting));
    }
  });

  it('does nothing at all on an airframe without flaps, and comes back to clean', () => {
    const terminal = new TerminalPilot();
    for (let press = 0; press < 3; press += 1) {
      terminal.apply({ kind: 'flap' });
    }
    expect(terminal.controls().flap).toBe(0);

    const flapped = new TerminalPilot(PA18);
    flapped.apply({ kind: 'flap' });
    expect(flapped.flap).toBeGreaterThan(0);
    flapped.centre();
    expect(flapped.flap).toBe(0);
    expect(flapped.controls().flap).toBe(0);
  });

  it('states the setting and its deflection in the HUD, and has no flap line without flaps', () => {
    const flight = new DemoFlight(false, PA18);
    const stop = flapSettingPosition(PA18, 'takeoff');
    flight.controls = { ...NEUTRAL_CONTROLS, flap: stop };
    const screen = renderScreen(flight, false);
    const line = screen.split('\n').find((candidate) => candidate.includes('FLAPS'));
    expect(line, 'the flapped airframe has no FLAPS line').toBeDefined();
    expect(line as string).toContain('takeoff');
    // The angle is `asin(throw / c')` off the airframe's own chord and throw.
    expect(line as string).toContain(
      `${(flapDeflectionRad(PA18, stop) * DEGREES).toFixed(1)} deg`,
    );
    // A cleaner setting next to it, so the line is not one hardcoded string.
    flight.controls = { ...NEUTRAL_CONTROLS, flap: 0 };
    expect(screen).not.toBe(renderScreen(flight, false));
    expect(
      renderScreen(flight, false)
        .split('\n')
        .find((candidate) => candidate.includes('FLAPS')),
    ).toContain('clean');
    // The Ranger has no flaps, so it has no flap line rather than a row saying
    // "clean" forever.
    expect(renderScreen(new DemoFlight(), false)).not.toContain('FLAPS');
  });

  it('flies a scripted flap-down run whose wing works less hard for the same speed and climb', () => {
    const clean = flyLevel(0);
    const flapped = flyLevel(flapSettingPosition(PA18, 'takeoff'));
    // The same speed, the same climb — held by the script, not assumed.
    expect(Math.abs(clean.airspeed - flapped.airspeed)).toBeLessThan(0.15);
    expect(Math.abs(clean.verticalSpeed - flapped.verticalSpeed)).toBeLessThan(0.3);
    // And the flapped wing needs measurably less angle of attack to do it.
    expect(flapped.angleOfAttack).toBeLessThan(clean.angleOfAttack - 1 / DEGREES);
  });

  it('carries the lever into the smoke report, and refuses one on an airframe without flaps', () => {
    const flight = new DemoFlight(false, PA18);
    const clean = smokeText(flight, 4, 0);
    const flapped = smokeText(new DemoFlight(false, PA18), 4, flapSettingPosition(PA18, 'takeoff'));
    // t=0 is the state before the first step, so the lever shows up from t=1.
    expect(summaryLines(clean).find((line) => line.second === 1)?.fields.get('flap')).toBe(
      '0.00',
    );
    expect(summaryLines(flapped).find((line) => line.second === 1)?.fields.get('flap')).toBe(
      '0.50',
    );
    // More drag: two seconds into the same full-throttle ground run the flapped
    // airframe is slower — the report reads 11.3 m/s against the clean 11.7.
    const at = (text: string): number =>
      Number(summaryLines(text).find((line) => line.second === 2)?.fields.get('ias'));
    expect(at(flapped)).toBeLessThan(at(clean));
    // A lever nobody can fly is an error, not a silent clean run.
    expect(() => smokeText(new DemoFlight(), 1, 0.5)).toThrow(/declares no flaps/);
  });
});

/**
 * How hard the level script pulls: `-4 m/s` of vertical speed per unit of
 * elevator, damped by the pitch rate, and the throttle chasing the airspeed.
 * Measured through the demo's own `DemoFlight`: with these gains the clean
 * airframe settles at 14.57 m/s, -0.02 m/s and 1.63 deg of angle of attack, and
 * the flapped one at 14.51 m/s, -0.11 m/s and -0.04 deg.
 */
const LEVEL_SPEED_MS = 14.5;
const SPEED_GAIN = 0.05;
const CLIMB_GAIN = 4;
const PITCH_RATE_DAMPING = 1;

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/**
 * A scripted pilot that holds a level flight, flown through the demo's own
 * `DemoFlight` and its fixed 250 Hz step. The script lives on the test side and
 * not in `smoke.ts` because the demo's shipped smoke script is the Ranger's
 * takeoff — byte-pinned above — and a level-flight script is a test fixture, not a
 * second demo mode. The airframe it flies is the taildragger, handed to
 * `DemoFlight` the same way the `M` selector hands it one.
 */
function flyLevel(flap: number, seconds = 16): {
  readonly airspeed: number;
  readonly verticalSpeed: number;
  readonly angleOfAttack: number;
} {
  const flight = new DemoFlight(false, PA18);
  flight.state = initialState({
    position: vec3(0, 0, -50),
    velocity: vec3(LEVEL_SPEED_MS, 0, 0),
    thrust: 9,
  });
  let throttle = 0.5;
  const steps = Math.round(seconds / FIXED_STEP_SECONDS);
  for (let step = 0; step < steps; step += 1) {
    const readings = flight.readings();
    throttle = clamp(
      throttle + SPEED_GAIN * (LEVEL_SPEED_MS - readings.airspeed) * FIXED_STEP_SECONDS,
      0,
      1,
    );
    const elevator = clamp(
      -CLIMB_GAIN * readings.verticalSpeed - PITCH_RATE_DAMPING * flight.state.rates.y,
      -1,
      1,
    );
    flight.controls = { ...NEUTRAL_CONTROLS, throttle, elevator, flap };
    flight.stepOnce();
  }
  const settled = flight.readings();
  return {
    airspeed: settled.airspeed,
    verticalSpeed: settled.verticalSpeed,
    angleOfAttack: settled.angleOfAttack,
  };
}

/** The smoke report as text, for a run that flies `flap`. */
function smokeText(flight: DemoFlight, seconds: number, flap: number): string {
  const lines: string[] = [];
  runSmokeScript(flight, seconds, (line) => lines.push(line), flap);
  return lines.join('\n');
}

/**
 * The demo's aircraft selector: the same key the viewer has, over the same
 * registry, and the scripted run flies whichever airframe it is flying.
 *
 * The demo's flight already takes the airframe it is handed (that seam was the
 * flap run's); what this adds is the owner's choice of *which* airframe, and the
 * reset that comes with it. Selecting an aircraft is not a reskin: it is the new
 * airframe's own strip state, its own gear, its own flap stops and its own
 * physics, and none of the previous one's state rides along.
 */
describe('the demo flies the aircraft the selector picks', () => {
  it('cycles the registry with M, one switch per press', () => {
    expect(new KeyParser().push('m')).toEqual([{ kind: 'aircraft' }]);
    expect(new KeyParser().push('M')).toEqual([{ kind: 'aircraft' }]);

    const pilot = new TerminalPilot();
    expect(pilot.takeAircraftSwitch()).toBe(false);
    for (const action of new KeyParser().push('m')) {
      pilot.apply(action);
    }
    expect(pilot.takeAircraftSwitch()).toBe(true);
    // The request is read and cleared, like the reset's: one press, one switch.
    expect(pilot.takeAircraftSwitch()).toBe(false);
  });

  it('puts the new airframe on the strip at rest, with its own flap lever', () => {
    const flight = new DemoFlight();
    flight.controls = { ...NEUTRAL_CONTROLS, throttle: 0.7, elevator: 0.3 };
    flight.brakes = 1;
    for (let step = 0; step < 250; step += 1) {
      flight.stepOnce();
    }
    expect(flight.state.time).toBeCloseTo(1, 9);

    const pa18 = aircraftById('pa18-super-cub-1700');
    flight.selectAircraft(pa18.aircraft);
    expect(flight.aircraft.gear.layout).toBe('taildragger');
    expect(flight.state.time).toBe(0);
    expect(flight.state.velocity).toEqual(vec3(0, 0, 0));
    expect(flight.state.position.z).toBeCloseTo(-restHeight(pa18.aircraft), 9);
    expect(flight.controls).toEqual(NEUTRAL_CONTROLS);
    expect(flight.brakes).toBe(0);

    // The pilot's lever follows the airframe: `F` steps the Cub's stops now, and
    // the Ranger's single stop went with the Ranger.
    const pilot = new TerminalPilot();
    pilot.useAircraft(pa18.aircraft);
    pilot.centre();
    pilot.apply({ kind: 'flap' });
    expect(pilot.flap).toBe(flapSettingPosition(pa18.aircraft, 'takeoff'));
  });

  it('flies the PA-18 through the same scripted takeoff, on its own numbers', () => {
    const ranger = new DemoFlight();
    const cub = new DemoFlight(false, aircraftById('pa18-super-cub-1700').aircraft);

    // It starts on its own gear, at its own rest attitude: the taildragger rests
    // 10.4776 degrees nose-up where the Ranger rests level, and neither number is
    // typed into the script. The Cub's stance used to be 4.4112 deg — the difference
    // between its two tyre radii alone, because one axle drop served all three wheels
    // — until its tail wheel got a vertical station of its own (`L15` of
    // odd/tasks/pa18-super-cub.md).
    expect(ranger.readings().pitch).toBeCloseTo(0, 9);
    expect(cub.readings().pitch * DEGREES).toBeCloseTo(10.4776, 3);
    expect(cub.readings().pitch).toBeGreaterThan(10 / DEGREES);
    expect(cub.readings().pitch).toBeLessThan(11 / DEGREES);

    // The Cub is heavier on a smaller wing, so its derived 1 g stall speed is
    // higher — and that is the speed its own script starts rotating at.
    expect(cub.readings().stallSpeedMs).toBeGreaterThan(ranger.readings().stallSpeedMs);

    const rangerRun = summaryLines(smokeText(ranger, 6, 0));
    const cubRun = summaryLines(smokeText(cub, 6, 0));
    const token = (lines: readonly SummaryLine[], second: number, name: string): string =>
      lines.find((line) => line.second === second)?.fields.get(name) ?? '';
    const numberAt = (lines: readonly SummaryLine[], second: number, name: string): number =>
      Number(token(lines, second, name));

    // Down the strip the Cub is still the quicker of the two — measured, 11.7 m/s
    // against the Ranger's 10.9 at t=2, both still on the wheels. That is its own
    // data talking: 0.90 of its 20.6 N weight in static thrust on a 26.35 m/s pitch
    // speed, so its thrust unloads more slowly than the Ranger's. The reading moved
    // from 11.8 to 11.7 when the tail was first carried off a drawing, back to 11.8
    // when `L14` gave the tail the owner's **three-view** instead of the DWG's box
    // fill (`Cm0` went from 0.009926 to 0.015506 as the stabiliser and fin grew to
    // the areas their traced outlines enclose), and back to 11.7 when `L15` stood the
    // airframe on its tail wheel's own vertical station: 10.4776 deg of nose-up
    // attitude instead of 4.4112 puts more angle of attack on the wing through the
    // ground run, and the drag that comes with it costs 0.1 m/s at t=2. The pin
    // follows the measurement; it never moves back to keep a pin green.
    expect(token(rangerRun, 2, 'wheels')).toBe('ground');
    expect(token(cubRun, 2, 'wheels')).toBe('ground');
    expect(numberAt(rangerRun, 2, 'ias')).toBeCloseTo(10.9, 1);
    expect(numberAt(cubRun, 2, 'ias')).toBeCloseTo(11.7, 1);
    expect(numberAt(cubRun, 2, 'ias')).toBeGreaterThan(numberAt(rangerRun, 2, 'ias'));

    // And it leaves the strip on the same second, faster, because the script
    // rotates it at 1.15 of a higher stall speed.
    const cubLiftOff = cubRun.find((line) => line.fields.get('wheels') === 'air');
    expect(cubLiftOff, 'the scripted takeoff of the PA-18 never left the strip').toBeDefined();
    expect(numberAt(cubRun, 3, 'ias')).toBeGreaterThan(numberAt(rangerRun, 3, 'ias'));
    expect(Number((cubLiftOff as SummaryLine).fields.get('alt'))).toBeGreaterThan(0);
  });

  it('names the aircraft and the wheel it is reading on the terminal HUD', () => {
    const cub = new DemoFlight(false, aircraftById('pa18-super-cub-1700').aircraft);
    const cubScreen = renderScreen(cub, false);
    expect(cubScreen).toContain('PA-18 Super Cub 1700');
    // The gear line reads the tail wheel this airframe actually has.
    expect(cubScreen).toContain('tail DOWN');
    expect(cubScreen).not.toContain('nose DOWN');

    const rangerScreen = renderScreen(new DemoFlight(), false);
    expect(rangerScreen).toContain('Ranger V2 1220');
    expect(rangerScreen).toContain('nose DOWN');
    expect(rangerScreen).not.toContain('tail DOWN');
  });
});
