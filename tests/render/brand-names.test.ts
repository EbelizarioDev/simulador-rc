/**
 * R8 of `docs/plan.md`, pinned: "no hardware brand names in the UI" (S7 of
 * `odd/tasks/polish-delivery.md`).
 *
 * The repository may not read as an advertisement for somebody else's product. The rule is about
 * **manufacturer and hardware brands** — the model-aircraft maker, the radio and console makers —
 * and not about aircraft *type* names, which are the subject the simulator teaches: "Super Cub" is
 * the type name of the PA-18 and "Ranger" is the type the owner flies, and the UI names the
 * airframe by its type the way a flight school does. What it may not carry is the manufacturer
 * ("FMS") in front of that type. The audit behind this file found the manufacturer names only in
 * places that are not UI copy: the data files' `name` fields and their provenance prose, and
 * `src/render/geometry.ts`'s `aircraftNamePrefix`, which is the key `shapeProfileFor` matches the
 * data file's `name` against and never a displayed string. The strings that *are* displayed are
 * checked from both sides below: the sources of the copy, and the label the registry hands to the
 * HUD at runtime.
 *
 * What is scanned, and why that is the UI:
 *
 * - `index.html` — the page's own menus and legend.
 * - `src/app/` — the HUD, the menus, the selector, the calibration screen, the lesson session, the
 *   progress panel and the audio's own messages, every `.ts` file under it.
 * - `src/lessons/` and `src/diagnosis/` — the briefings, the debrief and the diagnosis copy.
 * - `src/data/lessons/` — the lesson definitions' own copy.
 * - `src/data/aircraft/registry.ts` — the label the selector buttons and the HUD's `Aircraft` row
 *   are built from (`aircraftLabel`).
 *
 * Comments are stripped from the `.ts` sources first, exactly as `architecture.test.ts` does for
 * its own scan: the rule is about the words a pilot reads, and a docblock that explains why the
 * project is calibrated against a named model is provenance, not copy.
 */

import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { AIRCRAFT_REGISTRY, aircraftLabel } from '../../src/data/aircraft/registry';
import { airframeDimensions } from '../../src/render/geometry';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

/**
 * The hardware and manufacturer brands that must never reach a UI string.
 *
 * One list, in the test, so removing a brand from the UI and removing it from the guard are two
 * edits a reviewer sees together. The model-aircraft maker is first because it is the one this
 * repository's own data names.
 */
const BRANDS = [
  'FMS',
  'Cessna',
  'Piper',
  'Xbox',
  'PlayStation',
  'DualShock',
  'DualSense',
  'Futaba',
  'Spektrum',
  'FrSky',
  'Radiomaster',
  'RadioMaster',
  'Graupner',
  'Turnigy',
  'Multiplex',
  'Hitec',
  'Jeti',
  'Sanwa',
  'Taranis',
  'OpenTX',
  'EdgeTX',
] as const;

const BRAND = new RegExp(`\\b(?:${BRANDS.join('|')})\\b`);

/** The brands a text carries, in the order they are listed above, each with the line it is on. */
function brandsIn(text: string): { brand: string; line: number }[] {
  const found: { brand: string; line: number }[] = [];
  text.split('\n').forEach((content, index) => {
    const match = BRAND.exec(content);
    if (match !== null) {
      found.push({ brand: match[0], line: index + 1 });
    }
  });
  return found;
}

/** A source with its comments removed: prose may name a brand, the strings a pilot reads may not. */
function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
}

/** Every file under a directory, recursively, sorted so a failure is always reported the same way. */
function everyFile(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true })
    .flatMap((entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        return everyFile(path);
      }
      return entry.isFile() ? [path] : [];
    })
    .sort();
}

/** The UI's copy sources: the page, the app's strings, the lesson and diagnosis prose, the labels. */
function uiSources(): string[] {
  const files = [
    join(ROOT, 'index.html'),
    join(ROOT, 'src/data/aircraft/registry.ts'),
    ...['src/app', 'src/lessons', 'src/diagnosis'].flatMap((directory) =>
      everyFile(join(ROOT, directory)).filter((file) => file.endsWith('.ts')),
    ),
    ...['src/data/lessons', 'src/lessons/definitions']
      .flatMap((directory) => everyFile(join(ROOT, directory)))
      .filter((file) => file.endsWith('.json')),
  ];
  return files;
}

describe('no hardware brand name reaches a UI string (R8)', () => {
  const sources = uiSources();

  it('scans the copy sources, so an empty scan cannot pass', () => {
    const paths = sources.map((file) => relative(ROOT, file));
    expect(paths.length).toBeGreaterThan(25);
    // The page, one of the app's own modules, a lesson's definition and the labels are all in.
    for (const expected of [
      'index.html',
      'src/app/hud.ts',
      'src/app/lesson-session.ts',
      'src/lessons/definitions/full-circuit.json',
      'src/data/aircraft/registry.ts',
    ]) {
      expect(paths, `${expected} is scanned`).toContain(expected);
    }
  });

  it('carries none of the listed brands', () => {
    const offenders = sources.flatMap((file) => {
      const raw = readFileSync(file, 'utf8');
      const text = file.endsWith('.ts') ? stripComments(raw) : raw;
      return brandsIn(text).map(
        ({ brand, line }) => `${relative(ROOT, file)}:${line}: ${brand}`,
      );
    });
    expect(offenders).toEqual([]);
  });

  it('names every airframe it flies by its type, with no manufacturer in front of it', () => {
    // The strings the HUD and the selector actually render, read from the running code and not
    // from the sources: `aircraftLabel` is the `Aircraft` row and the selector's buttons, and the
    // profile's `label` is the `Mesh` row.
    expect(AIRCRAFT_REGISTRY.length).toBeGreaterThan(1);
    for (const entry of AIRCRAFT_REGISTRY) {
      const label = aircraftLabel(entry.aircraft);
      expect(label.trim(), `${entry.id} is named`).not.toBe('');
      expect(brandsIn(label), `${entry.id}'s label`).toEqual([]);
      expect(brandsIn(airframeDimensions(entry.aircraft).profile.label)).toEqual([]);
    }
  });

  it('fails on a brand planted in a UI string, so the guard is live', () => {
    // The control the audit cannot provide: the scan above passes because the copy is clean, and
    // this proves it would not pass if it were not.
    expect(brandsIn('Pulsa el botón del mando Xbox para continuar')).toEqual([
      { brand: 'Xbox', line: 1 },
    ]);
    expect(brandsIn('Radio: Futaba T16IZ\nAircraft: FMS Ranger')).toEqual([
      { brand: 'Futaba', line: 1 },
      { brand: 'FMS', line: 2 },
    ]);
    // A type name is not a brand: the copy that names the airframe stays.
    expect(brandsIn('Vuelas el Ranger V2 1220, el PA-18 Super Cub 1700')).toEqual([]);
  });
});
