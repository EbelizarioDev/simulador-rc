/**
 * The progress keeper (M9 T3, S1, S3, S6): this page's live `ProgressRecord`, the store it is
 * written through, and the sentences the pilot reads when something goes wrong.
 *
 * Node has no IndexedDB, so the durable path here is the hand-rolled fake the store's own tests
 * use (`tests/helpers/fake-indexeddb.ts`): what is pinned is the keeper's use of the store's
 * contract. A real browser's IndexedDB — a real reload, quota, private mode — is the owner's
 * browser trial (T6) and never this file.
 */
import { describe, expect, it } from 'vitest';
import {
  createProgressStore, STORAGE_UNAVAILABLE_NOTICE, type ProgressStorage,
} from '../../src/persistence';
import { createIndexedDbStore } from '../../src/persistence/indexeddb-store';
import { createMemoryStore } from '../../src/persistence/memory-store';
import {
  EMPTY_PROGRESS, recordAttempt, serializeProgress, type AttemptSummary, type ProgressRecord,
} from '../../src/persistence/progress';
import type { LoadResult, ProgressStore, SaveResult } from '../../src/persistence/store';
import {
  IMPORT_REPLACES_HINT, ProgressKeeper, SAVE_FAILED_NOTICE, UNREADABLE_PROGRESS_NOTICE,
} from '../../src/app/progress-keeper';
import { createFakeIndexedDb } from '../helpers/fake-indexeddb';

const QUOTA = 'El navegador no tiene espacio para guardar el progreso.';
const NOT_JSON = 'El archivo no contiene un JSON válido.';

/** One graded attempt, as the session hands it to the keeper. */
const attempt = (overrides: Partial<AttemptSummary> = {}): AttemptSummary => ({
  revision: 1,
  passed: true,
  criteria: [{ id: 'runway', passed: true, measures: { maxOffsetM: 0.2 } }],
  ...overrides,
});

const passedLessonOne = (): ProgressRecord => recordAttempt(EMPTY_PROGRESS, 'controlled-takeoff', attempt());

/** A storage that keeps what it is given — the shape `createProgressStore` reports for IndexedDB. */
const kept = (store: ProgressStore): ProgressStorage => ({ store, persistent: true, notice: null });

/** Let every pending microtask and short timer run, so the keeper's chained promises settle. */
const flush = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0); });

/** A store whose writes never finish until the test lets them, so a second write can be seen to wait. */
function heldSaves(inner: ProgressStore) {
  const starts: ProgressRecord[] = [];
  const pending: Array<(result: SaveResult) => void> = [];
  const store: ProgressStore = {
    load: () => inner.load(),
    clear: () => inner.clear(),
    save: (progress) => {
      starts.push(progress);
      return new Promise<SaveResult>((resolve) => { pending.push(resolve); });
    },
  };
  return {
    store,
    starts,
    get inFlight(): number { return pending.length; },
    complete(): void {
      for (const resolve of pending.splice(0)) resolve({ ok: true });
    },
  };
}

/** A store whose read never finishes until the test lets it. */
function heldLoad(inner: ProgressStore) {
  let release: (() => void) | undefined;
  const store: ProgressStore = {
    load: () => new Promise<LoadResult>((resolve) => {
      release = () => { void inner.load().then(resolve); };
    }),
    save: (progress) => inner.save(progress),
    clear: () => inner.clear(),
  };
  return { store, release: (): void => release?.() };
}

describe('the keeper holds this page’s progress (S1)', () => {
  it('starts empty, loads what was stored and reports no notice when it is kept', async () => {
    const keeper = new ProgressKeeper({ storage: kept(createMemoryStore()) });
    expect(keeper.progress).toEqual(EMPTY_PROGRESS);
    expect(keeper.notice).toBeNull();

    await keeper.load();
    expect(keeper.progress).toEqual(EMPTY_PROGRESS);
    expect(keeper.notice).toBeNull();
  });

  it('loads once, however many times it is asked', async () => {
    const store = createMemoryStore();
    const loads: number[] = [];
    const keeper = new ProgressKeeper({
      storage: kept({
        load: () => { loads.push(1); return store.load(); },
        save: (progress) => store.save(progress),
        clear: () => store.clear(),
      }),
    });
    await keeper.load();
    await keeper.load();
    await keeper.record('controlled-takeoff', attempt());
    expect(loads).toHaveLength(1);
  });

  it('loads back, in a second keeper over the same store, exactly the record the first one wrote', async () => {
    const fake = createFakeIndexedDb();
    const first = new ProgressKeeper({ storage: createProgressStore(fake.factory) });
    await first.load();
    await first.record('controlled-takeoff', attempt());

    const second = new ProgressKeeper({ storage: createProgressStore(fake.factory) });
    await second.load();

    expect(second.progress).toEqual(first.progress);
    // The stored file is the same one: the record survives the page byte for byte.
    expect(serializeProgress(second.progress)).toBe(serializeProgress(first.progress));
    expect(fake.readRaw()).toBe(serializeProgress(first.progress));
    expect(second.notice).toBeNull();
  });

  it('loads the record a previous page left stored, attempts and revision included', async () => {
    const fake = createFakeIndexedDb();
    const stored = recordAttempt(EMPTY_PROGRESS, 'controlled-takeoff', attempt({ revision: 2 }));
    await createIndexedDbStore(fake.factory).save(stored);

    const keeper = new ProgressKeeper({ storage: createProgressStore(fake.factory) });
    await keeper.load();
    expect(keeper.progress).toEqual(stored);
    expect(keeper.progress.lessons[0]?.best?.revision).toBe(2);
  });
});

describe('the keeper writes in order and only after it has read (T3)', () => {
  it('serializes saves: never two writes in flight, and never out of order', async () => {
    const saves = heldSaves(createMemoryStore());
    const keeper = new ProgressKeeper({ storage: kept(saves.store) });

    const first = keeper.record('controlled-takeoff', attempt());
    const second = keeper.record('controlled-takeoff', attempt({ passed: false }));
    await flush();

    // The first write is still open, so the second has not started: no reordering is possible.
    expect(saves.inFlight).toBe(1);
    expect(saves.starts).toHaveLength(1);
    expect(saves.starts[0]?.lessons[0]?.attempts).toBe(1);

    saves.complete();
    await flush();
    expect(saves.starts).toHaveLength(2);
    expect(saves.starts[1]?.lessons[0]?.attempts).toBe(2);
    // The pass survives the later failure: the second write is the merged record.
    expect(saves.starts[1]?.lessons[0]?.passed).toBe(true);

    saves.complete();
    await Promise.all([first, second]);
    expect(saves.inFlight).toBe(0);
  });

  it('waits for the initial load, so an attempt before it resolves is added to what was stored', async () => {
    const inner = createMemoryStore();
    await inner.save(passedLessonOne());
    const held = heldLoad(inner);
    const keeper = new ProgressKeeper({ storage: kept(held.store) });

    const loading = keeper.load();
    const recording = keeper.record('straight-and-level', attempt());
    await flush();
    // Nothing has been applied on top of nothing: the record is still the empty one.
    expect(keeper.progress.lessons).toEqual([]);

    held.release();
    await Promise.all([loading, recording]);

    expect(keeper.progress.lessons.map(({ lessonId, attempts }) => [lessonId, attempts]))
      .toEqual([['controlled-takeoff', 1], ['straight-and-level', 1]]);
    const stored = await inner.load();
    expect(stored.ok && stored.progress).toEqual(keeper.progress);
  });
});

describe('the keeper reports a stored record it could not read (M9 T5, S5)', () => {
  it('is session-only after a failed load, and readable again once a replacement is saved', async () => {
    const fake = createFakeIndexedDb();
    await createIndexedDbStore(fake.factory).save(passedLessonOne());
    fake.writeRaw('{ "format": "simulador-rc-progress"');

    const keeper = new ProgressKeeper({ storage: createProgressStore(fake.factory) });
    await keeper.load();
    expect(keeper.storedUnreadable).toBe(true);

    const replacement = recordAttempt(EMPTY_PROGRESS, 'controlled-takeoff', attempt());
    await keeper.replaceProgress(replacement);
    expect(keeper.storedUnreadable).toBe(false);
    expect(keeper.notice).toBeNull();
  });

  it('is never session-only for a readable record or a browser that keeps nothing', async () => {
    const readable = new ProgressKeeper({ storage: kept(createMemoryStore()) });
    await readable.load();
    expect(readable.storedUnreadable).toBe(false);

    const memoryOnly = new ProgressKeeper({
      storage: { store: createMemoryStore(), persistent: false, notice: STORAGE_UNAVAILABLE_NOTICE },
    });
    await memoryOnly.load();
    expect(memoryOnly.storedUnreadable).toBe(false);
  });
});

describe('a record it could not read is never overwritten (S7)', () => {
  it('flies the page session-only, says why, and writes only when an import replaces it', async () => {
    const fake = createFakeIndexedDb();
    await createIndexedDbStore(fake.factory).save(passedLessonOne());
    const corrupted = '{ "format": "simulador-rc-progress"';
    fake.writeRaw(corrupted);

    const keeper = new ProgressKeeper({ storage: createProgressStore(fake.factory) });
    await keeper.load();

    // The sentence the owner asked for: the store's own reason, then the way out.
    expect(keeper.notice).toContain(UNREADABLE_PROGRESS_NOTICE);
    expect(keeper.notice?.startsWith('No se pudo leer el progreso guardado:')).toBe(true);
    expect(keeper.notice).toContain(NOT_JSON);
    expect(keeper.notice).toContain(IMPORT_REPLACES_HINT);
    expect(keeper.notice).toContain('importando');

    // Session-only: the attempt is kept in this page's record, and the stored text is untouched.
    await keeper.record('controlled-takeoff', attempt());
    expect(keeper.progress.lessons[0]?.attempts).toBe(1);
    expect(fake.readRaw()).toBe(corrupted);

    // An import is the one write: it replaces the record and clears the notice.
    const replacement = recordAttempt(EMPTY_PROGRESS, 'straight-and-level', attempt({ revision: 2 }));
    await keeper.replaceProgress(replacement);
    expect(fake.readRaw()).toBe(serializeProgress(replacement));
    expect(keeper.progress).toEqual(replacement);
    expect(keeper.notice).toBeNull();
  });

  it('reports a record from a newer version of the app without touching it', async () => {
    const fake = createFakeIndexedDb();
    await createIndexedDbStore(fake.factory).save(passedLessonOne());
    const newer = `${JSON.stringify({ format: 'simulador-rc-progress', schemaVersion: 2, lessons: [] }, null, 2)}\n`;
    fake.writeRaw(newer);

    const keeper = new ProgressKeeper({ storage: createProgressStore(fake.factory) });
    await keeper.load();
    expect(keeper.notice).toContain('La versión de este archivo no es compatible.');
    expect(keeper.progress).toEqual(EMPTY_PROGRESS);
    await keeper.record('controlled-takeoff', attempt());
    expect(fake.readRaw()).toBe(newer);
  });
});

describe('a save that fails is a notice, never a crash (S7)', () => {
  it('sets the notice, keeps the record in memory and resolves without throwing', async () => {
    const store = createMemoryStore();
    const keeper = new ProgressKeeper({
      storage: kept({
        load: () => store.load(),
        clear: () => store.clear(),
        save: async () => ({ ok: false, reason: QUOTA }),
      }),
    });

    await expect(keeper.record('controlled-takeoff', attempt())).resolves.toBeUndefined();
    expect(keeper.notice).toBe(`${SAVE_FAILED_NOTICE} ${QUOTA}`);
    // The page keeps its own record: only the writing failed.
    expect(keeper.progress.lessons[0]?.passed).toBe(true);
  });

  it('survives a store that throws instead of reporting, and says the attempt was not saved', async () => {
    const store = createMemoryStore();
    const keeper = new ProgressKeeper({
      storage: kept({
        load: () => store.load(),
        clear: () => store.clear(),
        save: async () => { throw new Error('the transaction was interrupted'); },
      }),
    });

    await expect(keeper.record('controlled-takeoff', attempt())).resolves.toBeUndefined();
    expect(keeper.notice).toContain(SAVE_FAILED_NOTICE);
    expect((keeper.notice ?? '').length).toBeGreaterThan(SAVE_FAILED_NOTICE.length);
  });

  it('clears the notice about a failed save once a later save lands', async () => {
    const store = createMemoryStore();
    let failing = true;
    const keeper = new ProgressKeeper({
      storage: kept({
        load: () => store.load(),
        clear: () => store.clear(),
        save: (progress) => (failing ? Promise.resolve({ ok: false, reason: QUOTA }) : store.save(progress)),
      }),
    });

    await keeper.record('controlled-takeoff', attempt());
    expect(keeper.notice).toBe(`${SAVE_FAILED_NOTICE} ${QUOTA}`);

    failing = false;
    await keeper.record('controlled-takeoff', attempt());
    expect(keeper.notice).toBeNull();
  });
});

describe('a browser that keeps nothing says so and keeps flying (S7)', () => {
  it('keeps the storage notice through the load and the attempts of the session', async () => {
    const keeper = new ProgressKeeper({
      storage: { store: createMemoryStore(), persistent: false, notice: STORAGE_UNAVAILABLE_NOTICE },
    });
    expect(keeper.notice).toBe(STORAGE_UNAVAILABLE_NOTICE);

    await keeper.load();
    expect(keeper.notice).toBe(STORAGE_UNAVAILABLE_NOTICE);

    // A save that "lands" in memory does not clear the sentence: nothing was kept.
    await keeper.record('controlled-takeoff', attempt());
    expect(keeper.notice).toBe(STORAGE_UNAVAILABLE_NOTICE);
    expect(keeper.progress.lessons[0]?.attempts).toBe(1);
  });
});
