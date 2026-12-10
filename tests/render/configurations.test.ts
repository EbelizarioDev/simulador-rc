/**
 * The browser's configuration picker (M4, S6): what the owner sees and what the
 * page does when he picks one of the eight generated configurations.
 *
 * The picker is the keyboard's: one free key, `N`, stepping through the eight
 * configurations T1 publishes and no others. The contract is the whole test's
 * honesty requirement: the UI consumes the published list, ids, labels and
 * derived values, and never re-derives a number the data side already computed
 * (L4 of `odd/tasks/aircraft-configurations.md`) — so these tests import from
 * `src/data/config/index.ts` and would fail if the picker invented a second
 * source of truth.
 *
 * The switch itself is the seam the aircraft selector (`M`) already uses: the
 * flight goes back to the strip at rest, the model is rebuilt, and every
 * dependent part is told — pinned here the same way `tests/render/hud.test.ts`
 * pins the aircraft switch, because a configuration change is an airframe change
 * wearing a different hat.
 */

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { NEUTRAL_CONTROLS } from '../../src/core/forces';
import { vec3 } from '../../src/core/frames';
import { restHeight, restingPitchRad } from '../../src/core/ground';
import {
  AIRCRAFT,
  AppFlight,
  stripState,
} from '../../src/app/flight';
import { hudRows } from '../../src/app/hud';
import { CONFIGURATION_KEY, nextConfiguration } from '../../src/app/main';
import type { HudRow } from '../../src/app/hud';
import { readingsFrom } from '../../src/app/readings';
import {
  CONFIGURATIONS,
  CONFIGURATION_ENTRIES,
  DEFAULT_CONFIGURATION_ID,
  derivedValuesForConfiguration,
} from '../../src/data/config';
import { defaultAircraft } from '../../src/data/aircraft/registry';
import { STILL_AIR } from '../../src/core/atmosphere';

const read = (path: string): string =>
  readFileSync(new URL(path, import.meta.url), 'utf8');

const MAIN = read('../../src/app/main.ts');
const INDEX = read('../../index.html');
const README = read('../../README.md');

/** The base trainer the eight configurations are deltas of. */
const RANGER = defaultAircraft().aircraft;

function row(rows: readonly HudRow[], label: string): HudRow {
  const found = rows.find((candidate) => candidate.label === label);
  if (found === undefined) {
    throw new Error(`no HUD row labelled ${label}; got ${rows.map((r) => r.label).join(', ')}`);
  }
  return found;
}

/** The HUD rows of one configuration's airframe, parked on the strip. */
function configRows(configurationId: string): readonly HudRow[] {
  const entry = CONFIGURATION_ENTRIES.find(
    (candidate) => candidate.configuration.id === configurationId,
  );
  if (entry === undefined) {
    throw new Error(`unknown configuration id "${configurationId}"`);
  }
  return hudRows(
    readingsFrom(entry.aircraft, stripState(entry.aircraft), NEUTRAL_CONTROLS, 0, STILL_AIR),
    'chase',
    entry.aircraft,
  );
}

/**
 * The key: one free letter that is not a channel, a view control, the aircraft
 * selector, the frame sampler or the calibration panel. `C` camera, `M` model,
 * `P` perf, `I` calibration; `N` is free and names nothing the legend already
 * promises.
 */
describe('the configuration key', () => {
  it('is one free key, and is not any existing control', () => {
    expect(CONFIGURATION_KEY).toBe('KeyN');
    const taken = ['KeyC', 'KeyM', 'KeyP', 'KeyI', 'KeyF', 'KeyB', 'KeyG', 'KeyR'];
    expect(taken).not.toContain(CONFIGURATION_KEY);
  });

  it('is handled before the stick, like the other non-flight controls', () => {
    const keyboard = MAIN.slice(
      MAIN.indexOf("window.addEventListener('keydown'"),
      MAIN.indexOf("addEventListener('keyup'"),
    );
    expect(keyboard).toMatch(/event\.code === CONFIGURATION_KEY/);
    // A flight control reaches the pilot; the configuration key never does.
    const beforeStick = keyboard.indexOf('event.code === CONFIGURATION_KEY');
    const stick = keyboard.indexOf('pilot.press(');
    expect(beforeStick).toBeGreaterThan(-1);
    expect(beforeStick).toBeLessThan(stick);
  });
});

/**
 * The cycle: the eight configurations T1 publishes, in the order they are
 * published, wrapping round, starting from the default — never a list the picker
 * keeps in step by hand.
 */
describe('the configuration cycle', () => {
  it('walks the published configurations in order and wraps round', () => {
    expect(CONFIGURATIONS).toHaveLength(8);
    let current = CONFIGURATIONS.find(
      (candidate) => candidate.id === DEFAULT_CONFIGURATION_ID,
    );
    expect(current).toBeDefined();
    const seen: string[] = [];
    for (let press = 0; press < 8; press += 1) {
      current = nextConfiguration(current as never);
      seen.push(current.id);
    }
    // Pressed from the default, the lap is the published order starting one past it.
    const ids = CONFIGURATIONS.map((candidate) => candidate.id);
    const start = ids.indexOf(DEFAULT_CONFIGURATION_ID);
    expect(seen).toEqual([...ids.slice(start + 1), ...ids.slice(0, start + 1)]);
    // One full lap lands on the default's neighbour again, not on a ninth thing.
    expect(nextConfiguration(current as never).id).toBe(seen[0]);
  });

  it('starts from the default configuration, and the default is in the eight', () => {
    expect(CONFIGURATIONS.map((candidate) => candidate.id)).toContain(
      DEFAULT_CONFIGURATION_ID,
    );
    // The default is the base trainer bit for bit, so the page the owner opens
    // is the aircraft he can compare against (ADR-0004) — the picker must not
    // quietly re-fly it.
    const first = nextConfiguration(
      CONFIGURATIONS.find((candidate) => candidate.id === DEFAULT_CONFIGURATION_ID) as never,
    );
    expect(first.id).not.toBe(DEFAULT_CONFIGURATION_ID);
  });
});

/**
 * The rows: the configuration's own label, and the derived values beside it —
 * the two numbers the plan names (wing loading, stall speed), read from the
 * contract, in the units the core computes them in.
 */
describe('the HUD shows what the axis changed', () => {
  it('names the selected configuration beside the aircraft it modifies', () => {
    const rows = configRows(DEFAULT_CONFIGURATION_ID);
    const config = row(rows, 'Config');
    expect(config.value).toContain('Foam / Electric / Tricycle');
    expect(config.flag).toBeUndefined();
  });

  it('shows the derived wing loading and stall speed of that configuration', () => {
    const derived = derivedValuesForConfiguration(DEFAULT_CONFIGURATION_ID);
    const rows = configRows(DEFAULT_CONFIGURATION_ID);
    const derivedRow = row(rows, 'Derived');
    expect(derivedRow.value).toContain(`${derived.wingLoading.toFixed(1)} kg/m\u00b2`);
    expect(derivedRow.value).toContain(`${derived.stallSpeed.toFixed(1)} m/s`);
    // Not hand-typed numbers: the row and the contract agree, or this fails.
    expect(derived.wingLoading).toBeGreaterThan(0);
    expect(derived.stallSpeed).toBeGreaterThan(0);
  });

  it('changes its numbers when the configuration changes, per axis', () => {
    // The two structure items differ in mass and drag, so wing loading and stall
    // speed differ: the row the owner reads while picking must show the change,
    // not the default's numbers frozen.
    const foam = derivedValuesForConfiguration('foam-electric-tricycle');
    const balsa = derivedValuesForConfiguration('balsa-electric-tricycle');
    expect(foam.wingLoading).not.toBeCloseTo(balsa.wingLoading, 6);
    const foamRow = row(configRows('foam-electric-tricycle'), 'Derived').value;
    const balsaRow = row(configRows('balsa-electric-tricycle'), 'Derived').value;
    expect(foamRow).not.toBe(balsaRow);
  });

  it('sits with the aircraft rows, not among the instruments', () => {
    const rows = configRows(DEFAULT_CONFIGURATION_ID);
    const config = rows.findIndex((candidate) => candidate.label === 'Config');
    const derived = rows.findIndex((candidate) => candidate.label === 'Derived');
    const aircraft = rows.findIndex((candidate) => candidate.label === 'Aircraft');
    const mesh = rows.findIndex((candidate) => candidate.label === 'Mesh');
    expect(config).toBe(mesh + 1);
    expect(derived).toBe(config + 1);
    expect(aircraft).toBe(0);
  });
});

/**
 * The switch: the same seam the aircraft selector uses. A configuration change
 * is an airframe change — the deltas produced a different `Aircraft` — so the
 * flight goes back to the strip at rest and nothing of the previous airframe's
 * state is carried across.
 */
describe('switching configuration in the browser flight', () => {
  it('puts the new airframe on the strip at rest, sticks centred', () => {
    const flight = new AppFlight();
    flight.controls = { ...NEUTRAL_CONTROLS, throttle: 0.8, elevator: 0.4 };
    for (let step = 0; step < 250; step += 1) {
      flight.stepOnce();
    }
    expect(flight.state.time).toBeCloseTo(1, 9);

    const balsa = CONFIGURATION_ENTRIES.find(
      (candidate) => candidate.configuration.id === 'balsa-electric-tricycle',
    );
    if (balsa === undefined) {
      throw new Error('balsa-electric-tricycle is not in the published eight');
    }
    flight.selectAircraft(balsa.aircraft);
    expect(flight.state.time).toBe(0);
    expect(flight.state.velocity).toEqual(vec3(0, 0, 0));
    expect(flight.state.rates).toEqual(vec3(0, 0, 0));
    expect(flight.state.position.z).toBeCloseTo(-restHeight(balsa.aircraft), 9);
    expect(flight.state.attitude.w).toBeCloseTo(
      Math.cos(restingPitchRad(balsa.aircraft) / 2),
      12,
    );
    expect(flight.controls).toEqual(NEUTRAL_CONTROLS);
    expect(flight.brakes).toBe(0);
  });

  it('rebuilds through the same seam the aircraft selector uses, and cancels the measurement', () => {
    // The wiring, pinned the way the perf tests pin the aircraft key's wiring:
    // one handler, before the stick, telling flight, pilot, viewer, audio and
    // the sampler about the new airframe.
    const keyboard = MAIN.slice(
      MAIN.indexOf("window.addEventListener('keydown'"),
      MAIN.indexOf("addEventListener('keyup'"),
    );
    const handler = keyboard.slice(
      keyboard.indexOf('event.code === CONFIGURATION_KEY'),
    );
    expect(handler).toMatch(/flight\.selectAircraft\(/);
    expect(handler).toMatch(/pilot\.useAircraft\(/);
    expect(handler).toMatch(/pilot\.centre\(\)/);
    expect(handler).toMatch(/viewer\.setAircraft\(/);
    expect(handler).toMatch(/audio\.setAircraft\(/);
    expect(handler).toMatch(/perf\.cancel\('aircraft'\)/);
  });
});

/**
 * The legend and the README: one line each, saying what `N` does — the owner
 * learns the key from the page, not from a test.
 */
describe('the legend and the README name the key', () => {
  it('legend: one line, configuration picker with the derived values', () => {
    expect(INDEX).toMatch(/<b>N<\/b>/);
    expect(INDEX).toMatch(/configuration/);
  });

  it('README: the key table names the picker', () => {
    expect(README).toMatch(/\| `N` \|/);
  });
});

/**
 * The Ranger the page opens on is the default configuration's airframe: the
 * registry's own first entry, bit for bit. This is what keeps the grading
 * comparable — the page does not silently fly a delta of the trainer.
 */
describe('the page opens on the default configuration', () => {
  it('flies the registry default, which is the default configuration', () => {
    const entry = CONFIGURATION_ENTRIES.find(
      (candidate) => candidate.configuration.id === DEFAULT_CONFIGURATION_ID,
    );
    expect(entry).toBeDefined();
    expect((entry as { aircraft: typeof RANGER }).aircraft).toStrictEqual(
      defaultAircraft().aircraft,
    );
  });
});
