/**
 * The persistence entry point (T2, S1, S7).
 *
 * `createProgressStore` picks the store the browser gives us and says which one it got:
 * IndexedDB when it is available, an in-memory store otherwise. The caller (T3) shows
 * `notice` to the pilot when progress cannot be kept, and keeps flying: nothing is
 * required from the network, and the export (T5) works from the in-memory record too.
 */
import { createIndexedDbStore } from './indexeddb-store';
import { createMemoryStore } from './memory-store';
import type { ProgressStore } from './store';

export * from './progress';
export * from './store';
export * from './memory-store';
export * from './indexeddb-store';

/**
 * The sentence the pilot reads when the browser will not keep the progress (S7): it says
 * the progress is lost when the page closes and that exporting still works.
 */
export const STORAGE_UNAVAILABLE_NOTICE = Object.freeze(
  'El progreso no se guardará al cerrar la página: este navegador no permite almacenar datos. '
    + 'Puedes exportar tu progreso a un archivo antes de cerrarla.',
);

export interface ProgressStorage {
  readonly store: ProgressStore;
  /** True when the store writes to IndexedDB; false for the in-memory fallback. */
  readonly persistent: boolean;
  /** What to tell the pilot about storage, or null when progress is kept. */
  readonly notice: string | null;
}

/**
 * The IndexedDB factory this environment offers, or null when it offers none. Reading
 * `indexedDB` is itself wrapped: some private modes throw on the mere access (S7).
 */
function availableIndexedDb(factory: IDBFactory | undefined): IDBFactory | null {
  try {
    return factory ?? (globalThis as { indexedDB?: IDBFactory | null }).indexedDB ?? null;
  } catch {
    return null;
  }
}

/**
 * The store the app should save through, and whether it is durable.
 *
 * `factory` is for tests: the app calls this with no argument and gets whatever the
 * browser provides.
 */
export function createProgressStore(factory?: IDBFactory): ProgressStorage {
  const available = availableIndexedDb(factory);
  if (available === null) {
    return { store: createMemoryStore(), persistent: false, notice: STORAGE_UNAVAILABLE_NOTICE };
  }
  return { store: createIndexedDbStore(available), persistent: true, notice: null };
}
