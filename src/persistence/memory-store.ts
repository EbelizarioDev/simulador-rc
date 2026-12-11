/**
 * The in-memory `ProgressStore` (T2, S7): the fallback when the browser will not keep
 * anything, and the store the unit tests use when they do not need IndexedDB.
 *
 * It holds the same thing the durable store holds — the serialized text — and reads it
 * back through the same strict `parseProgress`, so both stores behave identically from
 * the caller's side. Nothing survives a reload of the page; that is exactly what the
 * pilot is warned about (`STORAGE_UNAVAILABLE_NOTICE`).
 *
 * No clock, no storage API, no network.
 */
import { EMPTY_PROGRESS, parseProgress, serializeProgress, type ProgressRecord } from './progress';
import type { LoadResult, ProgressStore, SaveResult } from './store';

/**
 * Create an empty in-memory store.
 *
 * `initial` is the text it starts out holding, so a test can present a record the store
 * did not write itself (a corrupted one, or one from a newer version). The app never
 * passes it: a real store starts empty.
 */
export function createMemoryStore(initial?: string): ProgressStore {
  let stored: string | null = initial ?? null;

  return {
    async load(): Promise<LoadResult> {
      // Nothing stored yet is not an error: it is a pilot who has not flown.
      if (stored === null) return { ok: true, progress: EMPTY_PROGRESS };
      // A failed parse reports its reason and leaves `stored` alone: loading never repairs
      // and never discards, so a corrupted record survives until the caller writes.
      return parseProgress(stored);
    },

    async save(progress: ProgressRecord): Promise<SaveResult> {
      stored = serializeProgress(progress);
      return { ok: true };
    },

    async clear(): Promise<SaveResult> {
      stored = null;
      return { ok: true };
    },
  };
}
