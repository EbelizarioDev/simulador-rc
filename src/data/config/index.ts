/**
 * The eight generated aircraft configurations: the public contract (S2/S3/S4).
 *
 * `index.ts` is the only module the rest of the project imports. It wires the three
 * axis files and the base trainer together through `deltas.ts` — which validates the
 * axis data, applies each item's deltas and hands the layered payload to the core's
 * own `validateAircraft` — and publishes exactly what a picker and a scenario need:
 *
 * - `AXES`: the three axes with their two items each, in the order the default is
 *   named in (structure, power, gear).
 * - `CONFIGURATIONS`: the eight generated combinations, each with a stable id
 *   (`foam-electric-tricycle`, the selection in the same order) and a label in
 *   words (`Foam / Electric / Tricycle`). None of the eight is authored.
 * - `DEFAULT_CONFIGURATION` / `DEFAULT_CONFIGURATION_ID`: the named default the
 *   grading depends on — foam / electric / tricycle (S2, ADR-0004).
 * - `CONFIGURATION_ENTRIES`: each configuration with its built `Aircraft` and the
 *   derived values computed from that airframe at load (wing loading, aspect
 *   ratio, stall speed, inertia), so a display never re-derives and never stores
 *   them (S4, L4 of `odd/tasks/aircraft-configurations.md`).
 *
 * **The default is the base trainer, bit for bit.** The three default items declare
 * no delta, so `aircraftForConfiguration(DEFAULT_CONFIGURATION)` is exactly the
 * airframe `src/data/aircraft/ranger-v2-1220.json` validates to — same parameters,
 * same derived values, same trajectory. That is not an optimisation: ADR-0004 says
 * the aircraft that grades lessons is the aircraft the owner can compare against, and
 * `docs/plan.md` §1 grades the lessons in the default configuration.
 *
 * Nothing here is a second schema: every airframe below went through the same
 * `validateAircraft` the aircraft registry uses, and the base files are untouched —
 * they are the airframe every configuration is a delta from.
 */

import structureParameters from './structure.json' with { type: 'json' };
import powerParameters from './power.json' with { type: 'json' };
import gearParameters from './gear.json' with { type: 'json' };
import rangerParameters from '../aircraft/ranger-v2-1220.json' with { type: 'json' };

import {
  loadConfigurations,
  type Axis,
  type Configuration,
  type ConfigurationEntry,
} from './deltas';
import type { Aircraft } from '../../core/aircraft';

export {
  AXIS_IDS,
  AXIS_ITEM_IDS,
  CREATABLE_PATHS,
  DELTA_OPS,
  buildAircraft,
  buildConfigurations,
  derivedValuesOf,
  loadConfigurations,
  parseAxes,
} from './deltas';

export type {
  Axis,
  AxisId,
  AxisItem,
  Configuration,
  ConfigurationDerivedValues,
  ConfigurationEntry,
  ConfigurationsModel,
  DamageThresholdProxy,
  DeltaOp,
  GearItemId,
  ParameterDelta,
  PowerItemId,
  Selection,
  StructureItemId,
  UnmodelledBehaviour,
} from './deltas';

/**
 * The default configuration's id: foam / electric / tricycle, the owner's own
 * airframe (ADR-0004) and the configuration the lessons are graded in
 * (`docs/plan.md` §1, M7).
 */
export const DEFAULT_CONFIGURATION_ID = 'foam-electric-tricycle';

/** The three axis files, in the order the default is named in. */
const AXIS_SOURCES: readonly unknown[] = [structureParameters, powerParameters, gearParameters];

/**
 * The generated model: the axes, the eight configurations and their airframes with
 * the derived values, built and validated once at import.
 */
const MODEL = loadConfigurations(AXIS_SOURCES, rangerParameters);

/** The three axes, each with the two items it declares. */
export const AXES: readonly Axis[] = MODEL.axes;

/** The eight generated configurations, in the order the axes are crossed. */
export const CONFIGURATIONS: readonly Configuration[] = MODEL.configurations;

/** Every configuration with its validated airframe and its derived values. */
export const CONFIGURATION_ENTRIES: readonly ConfigurationEntry[] = MODEL.entries;

/** The named default: foam / electric / tricycle, one of the eight above. */
export const DEFAULT_CONFIGURATION: Configuration = configurationById(DEFAULT_CONFIGURATION_ID);

/**
 * One configuration by its stable id.
 *
 * An id nobody generated is an error naming the ids that exist, because the caller
 * asked for a configuration and got nothing: a silent fallback would fly an airframe
 * nobody selected, which is the same class of lie as a dropped aircraft in the
 * registry.
 */
export function configurationById(id: string): Configuration {
  return configurationEntry(id).configuration;
}

/**
 * One generated configuration's airframe, derived values and damage proxy.
 *
 * Accepts the configuration object or its id, and hands back the same frozen entry
 * every other caller gets — so a picker, a scenario and a HUD all fly one object.
 */
export function configurationEntry(configuration: Configuration | string): ConfigurationEntry {
  const id = typeof configuration === 'string' ? configuration : configuration.id;
  const entry = CONFIGURATION_ENTRIES.find((candidate) => candidate.configuration.id === id);
  if (entry === undefined) {
    const known = CONFIGURATIONS.map((candidate) => candidate.id).join(', ');
    throw new Error(`unknown configuration id "${id}"; the configurations are ${known}`);
  }
  return entry;
}

/** The airframe one configuration builds: the base trainer plus that configuration's deltas. */
export function aircraftForConfiguration(configuration: Configuration | string): Aircraft {
  return configurationEntry(configuration).aircraft;
}

/**
 * The derived values a configuration's airframe produces at load: wing loading,
 * aspect ratio, stall speed and the inertia tensor from its point-mass distribution.
 */
export function derivedValuesForConfiguration(
  configuration: Configuration | string,
): ConfigurationEntry['derived'] {
  return configurationEntry(configuration).derived;
}

/**
 * The structure axis's damage-tolerance proxy for a configuration: a ratio to the
 * base foam airframe that M5's damage model consumes (`docs/plan.md` §3.3).
 */
export function damageThresholdProxyForConfiguration(
  configuration: Configuration | string,
): number {
  return configurationEntry(configuration).damageThresholdProxy;
}
