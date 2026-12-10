/**
 * The browser's aircraft selector (M4, S6): what the owner sees and what the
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
import {
  DEFAULT_SELECTOR_STATE,
  aircraftFor,
  hasVariants,
  stateFor,
  unmodelledNotes,
  withAircraft,
  withAxisItem,
} from '../../src/app/selector';
import { PA18_ID, RANGER_ID, aircraftById } from '../../src/data/aircraft/registry';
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
 * The selector: the owner picks the model, and for the Ranger each axis on its
 * own. Every one of the eight combinations is reachable, each resolves to the
 * airframe the data side generated for it (never one built here), and the Cub
 * has no variants.
 */
describe('the selector state', () => {
  it('opens on the Ranger in the default configuration', () => {
    expect(DEFAULT_SELECTOR_STATE.aircraftId).toBe(RANGER_ID);
    expect(hasVariants(DEFAULT_SELECTOR_STATE)).toBe(true);
    const entry = CONFIGURATION_ENTRIES.find(
      (candidate) => candidate.configuration.id === DEFAULT_CONFIGURATION_ID,
    );
    expect(aircraftFor(DEFAULT_SELECTOR_STATE)).toBe(entry?.aircraft);
  });

  it('reaches every one of the eight configurations by choosing axis items, one axis at a time', () => {
    const reached = new Set<string>();
    for (const structure of ['foam', 'balsa']) {
      for (const power of ['electric', 'nitro']) {
        for (const gear of ['tricycle', 'conventional']) {
          let state = withAxisItem(DEFAULT_SELECTOR_STATE, 'structure', structure);
          state = withAxisItem(state, 'power', power);
          state = withAxisItem(state, 'gear', gear);
          const entry = CONFIGURATION_ENTRIES.find(
            (candidate) => candidate.aircraft === aircraftFor(state),
          );
          expect(entry?.configuration.id).toBe(`${structure}-${power}-${gear}`);
          reached.add(entry?.configuration.id ?? '');
        }
      }
    }
    expect(reached.size).toBe(8);
  });

  it('changing one axis leaves the other two as they were', () => {
    const state = withAxisItem(DEFAULT_SELECTOR_STATE, 'power', 'nitro');
    expect(state.selection).toEqual({
      ...DEFAULT_SELECTOR_STATE.selection,
      power: 'nitro',
    });
  });

  it('refuses an item the axis does not have, naming the ones it has', () => {
    expect(() => withAxisItem(DEFAULT_SELECTOR_STATE, 'gear', 'floats')).toThrow(
      /gear.*floats.*tricycle/,
    );
  });

  it('flies the Cub as the registry has it, with no variants, and remembers the Ranger choice', () => {
    const nitro = withAxisItem(DEFAULT_SELECTOR_STATE, 'power', 'nitro');
    const cub = withAircraft(nitro, PA18_ID);
    expect(hasVariants(cub)).toBe(false);
    expect(aircraftFor(cub)).toBe(aircraftById(PA18_ID).aircraft);
    expect(unmodelledNotes(cub)).toEqual([]);
    const back = withAircraft(cub, RANGER_ID);
    expect(back.selection.power).toBe('nitro');
    expect(aircraftFor(back)).toBe(aircraftFor(nitro));
  });

  it('follows an airframe changed elsewhere (the M key)', () => {
    const nitro = withAxisItem(DEFAULT_SELECTOR_STATE, 'power', 'nitro');
    expect(stateFor(aircraftById(PA18_ID).aircraft, nitro).aircraftId).toBe(PA18_ID);
    expect(stateFor(aircraftFor(nitro), DEFAULT_SELECTOR_STATE)).toEqual(nitro);
    // The registry's own Ranger is the default configuration.
    expect(stateFor(defaultAircraft().aircraft, nitro).selection).toEqual(
      DEFAULT_SELECTOR_STATE.selection,
    );
  });

  it('states what the selected items cannot model instead of hiding it', () => {
    const nitro = withAxisItem(DEFAULT_SELECTOR_STATE, 'power', 'nitro');
    expect(unmodelledNotes(nitro).join('\n')).toMatch(/Nitro: .*[Ff]uel/);
    expect(unmodelledNotes(DEFAULT_SELECTOR_STATE)).toEqual([]);
  });
});

/** The wiring: the page builds the selector, and one seam applies every change. */
describe('the page wiring', () => {
  const keyboard = MAIN.slice(
    MAIN.indexOf("window.addEventListener('keydown'"),
    MAIN.indexOf("addEventListener('keyup'"),
  );

  it('has no key that cycles configurations any more', () => {
    expect(MAIN).not.toMatch(/CONFIGURATION_KEY/);
    expect(MAIN).not.toMatch(/nextConfiguration/);
  });

  it('applies a selector choice through the same seam as the aircraft key', () => {
    const seam = MAIN.slice(
      MAIN.indexOf('new SelectorPanel('),
      MAIN.indexOf("window.addEventListener('keydown'"),
    );
    expect(seam).toMatch(/flight\.selectAircraft\(/);
    expect(seam).toMatch(/pilot\.useAircraft\(/);
    expect(seam).toMatch(/pilot\.centre\(\)/);
    expect(seam).toMatch(/viewer\.setAircraft\(/);
    expect(seam).toMatch(/audio\.setAircraft\(/);
    expect(seam).toMatch(/perf\.cancel\('aircraft'\)/);
    // M goes through the selector, so the panel cannot disagree with the flight.
    expect(keyboard).toMatch(/selector\.chooseAircraft\(/);
  });

  it('the page has the panel, and the README names it', () => {
    expect(INDEX).toMatch(/id="selector"/);
    expect(README).toMatch(/selector panel/);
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
