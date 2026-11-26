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
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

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
