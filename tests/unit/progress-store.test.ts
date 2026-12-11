import { describe, expect, it } from 'vitest';
import {
  EMPTY_PROGRESS, PROGRESS_FORMAT, recordAttempt, serializeProgress,
  type AttemptSummary, type ProgressRecord,
} from '../../src/persistence/progress';
import type { LoadResult, SaveResult } from '../../src/persistence/store';
import { createMemoryStore } from '../../src/persistence/memory-store';
import { createIndexedDbStore, PROGRESS_STORE_REASONS } from '../../src/persistence/indexeddb-store';
import { createProgressStore, STORAGE_UNAVAILABLE_NOTICE, type ProgressStorage } from '../../src/persistence';
import { createFakeIndexedDb, type FakeIndexedDb } from '../helpers/fake-indexeddb';

// The exact reasons the progress model refuses a bad record with.
const NOT_JSON = 'El archivo no contiene un JSON válido.';
const VERSION = 'La versión de este archivo no es compatible.';

const passedAttempt: AttemptSummary = {
  revision: 1,
  passed: true,
  criteria: [
    { id: 'runway', passed: true, measures: { advanceM: 12, maxOffsetM: 0 } },
    { id: 'climb', passed: true, measures: { peakHeightM: 18 } },
  ],
};

const progress = (): ProgressRecord => recordAttempt(EMPTY_PROGRESS, 'controlled-takeoff', passedAttempt);

/** The record a load returned, failing the test with the store's own reason when it did not. */
const loadedProgress = (result: LoadResult): ProgressRecord => {
  if (!result.ok) throw new Error(`expected the store to load, it reported: ${result.reason}`);
  return result.progress;
};

/** Let every pending microtask and short timer run, so fake events have been delivered. */
const flush = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0); });

/** A record written by a newer version of the app, which this one must not touch. */
const newerSchemaText = (): string =>
  `${JSON.stringify({ format: PROGRESS_FORMAT, schemaVersion: 2, lessons: [] }, null, 2)}\n`;

describe('the in-memory progress store', () => {
  it('loads EMPTY_PROGRESS when nothing was stored', async () => {
    expect(await createMemoryStore().load()).toEqual({ ok: true, progress: EMPTY_PROGRESS });
  });

  it('loads back exactly what it saved', async () => {
    const store = createMemoryStore();
    const record = progress();
    expect(await store.save(record)).toEqual({ ok: true });
    const loaded = loadedProgress(await store.load());
    expect(loaded).toEqual(record);
    expect(serializeProgress(loaded)).toBe(serializeProgress(record));
  });

  it('forgets the stored progress on clear', async () => {
    const store = createMemoryStore();
    await store.save(progress());
    expect(await store.clear()).toEqual({ ok: true });
    expect(await store.load()).toEqual({ ok: true, progress: EMPTY_PROGRESS });
  });

  it('reports a record it cannot parse and keeps it', async () => {
    const store = createMemoryStore('{ "format": "simulador-rc-progress"');
    expect(await store.load()).toEqual({ ok: false, reason: NOT_JSON });
    // Loading never clears: the broken record is still there, in case a repair is possible.
    expect(await store.load()).toEqual({ ok: false, reason: NOT_JSON });
    // Only an explicit write by the caller replaces it.
    await store.save(progress());
    expect(loadedProgress(await store.load())).toEqual(progress());
  });

  it('reports a newer schema version and keeps it', async () => {
    const newer = newerSchemaText();
    const store = createMemoryStore(newer);
    expect(await store.load()).toEqual({ ok: false, reason: VERSION });
    expect(await store.load()).toEqual({ ok: false, reason: VERSION });
  });
});

describe('the IndexedDB progress store', () => {
  it('opens the database, upgrades it and creates the progress store', async () => {
    const fake = createFakeIndexedDb();
    const store = createIndexedDbStore(fake.factory);

    expect(await store.load()).toEqual({ ok: true, progress: EMPTY_PROGRESS });
    expect(fake.opens).toEqual([{ name: 'simulador-rc', version: 1 }]);
    expect(fake.hasObjectStore('progress')).toBe(true);
  });

  it('loads from a new store instance the progress another instance saved', async () => {
    const fake = createFakeIndexedDb();
    const record = progress();

    expect(await createIndexedDbStore(fake.factory).save(record)).toEqual({ ok: true });
    expect(fake.readRaw()).toBe(serializeProgress(record));

    const loaded = loadedProgress(await createIndexedDbStore(fake.factory).load());
    expect(loaded).toEqual(record);
    expect(serializeProgress(loaded)).toBe(serializeProgress(record));
  });

  it('clears the stored progress', async () => {
    const fake = createFakeIndexedDb();
    const store = createIndexedDbStore(fake.factory);
    await store.save(progress());

    expect(await store.clear()).toEqual({ ok: true });
    expect(fake.readRaw()).toBeUndefined();
    expect(await store.load()).toEqual({ ok: true, progress: EMPTY_PROGRESS });
  });

  it('reports a corrupted record and leaves it untouched', async () => {
    const fake = createFakeIndexedDb();
    const store = createIndexedDbStore(fake.factory);
    await store.save(progress());
    fake.writeRaw('esto no es un archivo de progreso');

    expect(await createIndexedDbStore(fake.factory).load()).toEqual({ ok: false, reason: NOT_JSON });
    expect(fake.readRaw()).toBe('esto no es un archivo de progreso');
  });

  it('reports a newer schema version and leaves it untouched', async () => {
    const fake = createFakeIndexedDb();
    await createIndexedDbStore(fake.factory).save(progress());
    const newer = newerSchemaText();
    fake.writeRaw(newer);

    expect(await createIndexedDbStore(fake.factory).load()).toEqual({ ok: false, reason: VERSION });
    expect(fake.readRaw()).toBe(newer);
  });

  it('reports an open that throws instead of throwing at the caller', async () => {
    const fake = createFakeIndexedDb({ throwOnOpen: true });
    const store = createIndexedDbStore(fake.factory);

    expect(await store.load()).toEqual({ ok: false, reason: PROGRESS_STORE_REASONS.open });
    expect(await store.save(progress())).toEqual({ ok: false, reason: PROGRESS_STORE_REASONS.open });
    expect(await store.clear()).toEqual({ ok: false, reason: PROGRESS_STORE_REASONS.open });
  });

  it('reports an open request that fails', async () => {
    const fake = createFakeIndexedDb({ failOpen: true });
    const store = createIndexedDbStore(fake.factory);

    expect(await store.load()).toEqual({ ok: false, reason: PROGRESS_STORE_REASONS.open });
    expect(await store.save(progress())).toEqual({ ok: false, reason: PROGRESS_STORE_REASONS.open });
  });

  it('reports a blocked open', async () => {
    const fake = createFakeIndexedDb({ blocked: true });
    const store = createIndexedDbStore(fake.factory);

    expect(await store.load()).toEqual({ ok: false, reason: PROGRESS_STORE_REASONS.blocked });
    expect(await store.save(progress())).toEqual({ ok: false, reason: PROGRESS_STORE_REASONS.blocked });
  });

  it('reports a put refused for lack of quota and stores nothing', async () => {
    const fake = createFakeIndexedDb({ quotaExceeded: true });
    const store = createIndexedDbStore(fake.factory);

    expect(await store.save(progress())).toEqual({ ok: false, reason: PROGRESS_STORE_REASONS.quota });
    expect(fake.readRaw()).toBeUndefined();
  });

  it('reports an aborted transaction as not saved', async () => {
    const fake = createFakeIndexedDb();
    const store = createIndexedDbStore(fake.factory);
    const before = progress();
    await store.save(before);

    fake.setBehavior({ abortOnPut: true });
    expect(await store.save(progress())).toEqual({
      ok: false, reason: PROGRESS_STORE_REASONS.aborted,
    });
    // The aborted transaction rolled back, so the record stored before is still stored.
    expect(fake.readRaw()).toBe(serializeProgress(before));
  });

  it('reports a save as ok only once the transaction completes', async () => {
    const fake = createFakeIndexedDb({ holdCompletion: true });
    const store = createIndexedDbStore(fake.factory);
    const record = progress();
    const observed: { result: SaveResult | null } = { result: null };

    const saving = store.save(record).then((result) => {
      observed.result = result;
      return result;
    });
    await flush();

    // The put request already succeeded, but the transaction has not completed, so the
    // store has not reported anything yet.
    expect(observed.result).toBeNull();
    expect(fake.readRaw()).toBe(serializeProgress(record));
    expect(fake.heldCompletions).toBe(1);

    fake.releaseCompletions();
    expect(await saving).toEqual({ ok: true });
  });
});

/**
 * Replace `globalThis.indexedDB` for one test, restoring the original descriptor
 * afterwards. Node has no IndexedDB, so this makes the fallback independent of that.
 */
const withIndexedDbGlobal = async (descriptor: PropertyDescriptor, body: () => Promise<void>): Promise<void> => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  Object.defineProperty(globalThis, 'indexedDB', descriptor);
  try {
    await body();
  } finally {
    if (original === undefined) delete (globalThis as { indexedDB?: unknown }).indexedDB;
    else Object.defineProperty(globalThis, 'indexedDB', original);
  }
};

describe('createProgressStore', () => {
  it('uses IndexedDB and reports it as persistent when storage is available', async () => {
    const fake: FakeIndexedDb = createFakeIndexedDb();
    const record = progress();
    const storage: ProgressStorage = createProgressStore(fake.factory);

    expect(storage.persistent).toBe(true);
    expect(storage.notice).toBeNull();
    expect(await storage.store.save(record)).toEqual({ ok: true });
    expect(fake.readRaw()).toBe(serializeProgress(record));
  });

  it('falls back to memory with a notice when indexedDB is undefined', async () => {
    await withIndexedDbGlobal(
      { value: undefined, configurable: true, writable: true },
      async () => {
        const storage = createProgressStore();
        const record = progress();

        expect(storage.persistent).toBe(false);
        expect(storage.notice).toBe(STORAGE_UNAVAILABLE_NOTICE);
        expect(storage.notice).toContain('cerrar la página');
        expect(storage.notice).toContain('exportar');

        // The fallback honours the same contract: save, load, clear, and a load that
        // cannot parse never clears what is stored.
        expect(await storage.store.load()).toEqual({ ok: true, progress: EMPTY_PROGRESS });
        expect(await storage.store.save(record)).toEqual({ ok: true });
        expect(loadedProgress(await storage.store.load())).toEqual(record);
        expect(await storage.store.clear()).toEqual({ ok: true });
        expect(await storage.store.load()).toEqual({ ok: true, progress: EMPTY_PROGRESS });
      },
    );
  });

  it('falls back to memory with a notice when reading indexedDB throws', async () => {
    await withIndexedDbGlobal(
      {
        get() {
          throw new Error('SecurityError: storage is disabled in this mode');
        },
        configurable: true,
      },
      async () => {
        const storage = createProgressStore();
        expect(storage.persistent).toBe(false);
        expect(storage.notice).toBe(STORAGE_UNAVAILABLE_NOTICE);
      },
    );
  });
});
