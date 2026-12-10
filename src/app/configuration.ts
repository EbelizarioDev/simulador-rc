/**
 * The configuration picker's pure half (M4, S6): which key, which one is next,
 * and which configuration an airframe on screen is.
 *
 * It reads only what `src/data/config/index.ts` publishes (L4 of
 * `odd/tasks/aircraft-configurations.md`): the list, the ids, the labels and the
 * derived values. Nothing here re-derives a number or keeps a second list.
 */

import type { Aircraft } from '../core/aircraft';
import { defaultAircraft } from '../data/aircraft/registry';
import {
  CONFIGURATIONS,
  CONFIGURATION_ENTRIES,
  DEFAULT_CONFIGURATION_ID,
  configurationById,
  type Configuration,
  type ConfigurationEntry,
} from '../data/config';

/** `N`: free, and not a channel, a view control, the aircraft key, `P` or `I`. */
export const CONFIGURATION_KEY = 'KeyN';

/** The configuration after `current` in the published order, wrapping round. */
export function nextConfiguration(current: Configuration): Configuration {
  const index = CONFIGURATIONS.findIndex((candidate) => candidate.id === current.id);
  const next = CONFIGURATIONS[(index + 1) % CONFIGURATIONS.length];
  if (next === undefined) {
    throw new Error('no configurations are published');
  }
  return next;
}

/**
 * The configuration an airframe is, or `undefined` for one that is not a
 * configuration of the trainer (the Cub). The registry's Ranger is the default
 * configuration bit for bit (ADR-0004), so it answers as that.
 */
export function configurationEntryOf(aircraft: Aircraft): ConfigurationEntry | undefined {
  const exact = CONFIGURATION_ENTRIES.find((entry) => entry.aircraft === aircraft);
  if (exact !== undefined) {
    return exact;
  }
  if (aircraft === defaultAircraft().aircraft) {
    return CONFIGURATION_ENTRIES.find(
      (entry) => entry.configuration.id === DEFAULT_CONFIGURATION_ID,
    );
  }
  return undefined;
}

/** The configuration the flight should step from: the one on screen, else the default. */
export function currentConfiguration(aircraft: Aircraft): Configuration {
  return (
    configurationEntryOf(aircraft)?.configuration ?? configurationById(DEFAULT_CONFIGURATION_ID)
  );
}
