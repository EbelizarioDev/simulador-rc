/**
 * The aircraft the project can fly, in one list.
 *
 * The owner chooses which model he flies (S6), so the airframe is a **value the
 * simulation, the renderer and both edges of the app are handed** — it is not a
 * module constant any more. This file is the one place that says which airframes
 * exist, keyed by a stable id, and it is the only place that has to change when a
 * third one is added: the app reads the list, it never names an airframe.
 *
 * Every entry loads its file through `validateAircraft` — the same loader the app
 * already used for the Ranger — so the registry can never be a second, laxer gate
 * on the data. Validation is **loud**: a file that fails throws here, at load, and
 * the program does not start with one aircraft fewer and no explanation. A
 * selector that silently dropped an airframe would be a lie about what can be
 * flown.
 *
 * The JSON is imported with `with { type: 'json' }` rather than read with
 * `node:fs`, so this one list works in the browser bundle (Vite), in the test
 * runner and in the terminal demo under Node's own type stripping. That is what
 * makes it *one* list instead of one per environment.
 *
 * Labels are here and not in the data files because the schema has no field for
 * them (`validateAircraft` rejects an unknown top-level key, and S7 says a field
 * the schema lacks is reported, not bent). A label is a way to *name* an airframe
 * the owner already has, never a number about it.
 */

import { validateAircraft, type Aircraft } from '../../core/aircraft';

import pa18Parameters from './pa18-super-cub-1700.json' with { type: 'json' };
import rangerParameters from './ranger-v2-1220.json' with { type: 'json' };

/** The id of the owner's Ranger, the airframe the project started with. */
export const RANGER_ID = 'ranger-v2-1220';

/** The id of the owner's second aircraft, the taildragger with flaps. */
export const PA18_ID = 'pa18-super-cub-1700';

/** One aircraft file as the registry lists it: a payload the loader validates. */
export interface AircraftSource {
  /** The stable id the app keys the airframe by. */
  readonly id: string;
  /** How the HUD and the selector name it, in words. */
  readonly label: string;
  /** The parsed data file, as `validateAircraft` expects it. */
  readonly payload: unknown;
}

/** One aircraft the project can fly: its id, its name, and the loaded airframe. */
export interface AircraftEntry {
  readonly id: string;
  readonly label: string;
  readonly aircraft: Aircraft;
}

/**
 * The airframes this project flies, in the order the selector cycles them.
 *
 * Adding a third aircraft is adding a row here plus its JSON file — no file under
 * `src/app/`, `src/render/` or `tools/demo/` names an airframe.
 */
const AIRCRAFT_FILES: readonly AircraftSource[] = [
  { id: RANGER_ID, label: 'Ranger V2 1220', payload: rangerParameters },
  { id: PA18_ID, label: 'PA-18 Super Cub 1700', payload: pa18Parameters },
];

/**
 * Load a list of aircraft files through `validateAircraft`.
 *
 * This is the whole of the registry's behaviour, and it is exported so the
 * loudness is testable: one invalid payload is one thrown error with the loader's
 * own message in it, never a skipped entry.
 */
export function loadRegistry(sources: readonly AircraftSource[]): readonly AircraftEntry[] {
  return sources.map((source) => ({
    id: source.id,
    label: source.label,
    aircraft: validateAircraft(source.payload),
  }));
}

/** Every aircraft the project can fly, validated and frozen at load. */
export const AIRCRAFT_REGISTRY: readonly AircraftEntry[] = loadRegistry(AIRCRAFT_FILES);

/** The airframe the page and the terminal demo open with: the first in the list. */
export function defaultAircraft(): AircraftEntry {
  return AIRCRAFT_REGISTRY[0] as AircraftEntry;
}

/**
 * One aircraft by its stable id.
 *
 * An id nobody registered is an error naming what *is* registered, because the
 * caller asked for an aircraft and got nothing: a silent fallback would fly the
 * wrong model with no sign of it.
 */
export function aircraftById(id: string): AircraftEntry {
  const entry = AIRCRAFT_REGISTRY.find((candidate) => candidate.id === id);
  if (entry === undefined) {
    const known = AIRCRAFT_REGISTRY.map((candidate) => candidate.id).join(', ');
    throw new Error(`unknown aircraft id "${id}"; the registry lists ${known}`);
  }
  return entry;
}

/**
 * The entry after `current`, wrapping round: what the selector key presses.
 *
 * The order is the registry's own, so the cycle is data and not a second list
 * kept in step by hand.
 */
export function nextAircraft(current: AircraftEntry): AircraftEntry {
  const index = AIRCRAFT_REGISTRY.findIndex((candidate) => candidate.id === current.id);
  return AIRCRAFT_REGISTRY[(index + 1) % AIRCRAFT_REGISTRY.length] as AircraftEntry;
}

/**
 * How a loaded airframe is named in words, for a HUD row or a selector.
 *
 * Identity first (the registry hands out the same frozen object everywhere), then
 * the airframe's own `name` — a copy re-validated by a test or a scenario is still
 * the same aircraft — and finally that name itself, so an airframe from nowhere
 * keeps the name it carries instead of being given one here.
 */
export function aircraftLabel(aircraft: Aircraft): string {
  const entry =
    AIRCRAFT_REGISTRY.find((candidate) => candidate.aircraft === aircraft) ??
    AIRCRAFT_REGISTRY.find((candidate) => candidate.aircraft.name === aircraft.name);
  return entry === undefined ? aircraft.name : entry.label;
}

/**
 * The airframe whose **shapes** the renderer draws.
 *
 * `src/render/geometry.ts` builds one set of shapes — cabin layout, canopy,
 * cowling sections, livery, checker markings — from the Ranger's proportions, and
 * `airframeDimensions` scales them by whatever airframe it is handed. Until T4
 * builds the Cub from the owner's three-view, every airframe is drawn with these
 * shapes, so this is a fact the viewer has to *state* rather than a detail to
 * leave implicit: a Cub-proportioned Ranger must not pass itself off as a PA-18.
 */
const SHAPES_SOURCE_ID = RANGER_ID;

/** The airframe whose shapes the renderer draws: the Ranger, until T4. */
export function shapesSource(): AircraftEntry {
  return aircraftById(SHAPES_SOURCE_ID);
}
