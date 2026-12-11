/**
 * The IndexedDB `ProgressStore` (T2, S1, S7): one database (`simulador-rc`), version 1,
 * one object store (`progress`), one record under a fixed key.
 *
 * What is stored is the text `serializeProgress` produced, and loading runs that text
 * back through the strict `parseProgress`, so the store never invents, repairs or
 * migrates a record: a corrupted one, or one written by a newer version of the app, is
 * reported with the parse reason and left untouched for whoever can read it (S7).
 *
 * Every failure the API can produce — a throwing `open` (some private modes), an open
 * error, a blocked upgrade, a failed read, a failed write, a full disk and an aborted
 * transaction — comes back as `{ ok: false, reason }` with a short Spanish sentence. No
 * method throws at the caller, and a write is only reported as saved once its
 * transaction has completed (`oncomplete`); a request's own success only means it was
 * accepted.
 *
 * No network, no localStorage, no cookies, no clock.
 */
import { EMPTY_PROGRESS, parseProgress, serializeProgress, type ProgressRecord } from './progress';
import type { LoadResult, ProgressStore, SaveResult } from './store';

/** The database the app owns. */
export const DATABASE_NAME = 'simulador-rc';

/** The schema version of that database; a change here goes through `onupgradeneeded`. */
export const DATABASE_VERSION = 1;

/** The object store holding the progress record. */
export const STORE_NAME = 'progress';

/** The one fixed key the record lives under. */
export const RECORD_KEY = 'progress';

/**
 * Everything the store can tell a pilot, as a sentence they can act on. Exported so the
 * app (T3) and its tests read the same words the store returns.
 */
export const PROGRESS_STORE_REASONS = Object.freeze({
  open: 'No se pudo abrir el almacenamiento del navegador.',
  blocked: 'Otra pestaña del simulador está usando el almacenamiento. Ciérrala e inténtalo de nuevo.',
  read: 'No se pudo leer el progreso guardado.',
  write: 'No se pudo guardar el progreso en el navegador.',
  quota: 'El navegador no tiene espacio para guardar el progreso.',
  aborted: 'La operación se interrumpió antes de terminar; el progreso no se guardó.',
});

type OpenResult =
  | { readonly ok: true; readonly database: IDBDatabase }
  | { readonly ok: false; readonly reason: string };

type ReadResult =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly reason: string };

/** A write failed with a full disk rather than for another reason. */
const writeReason = (error: DOMException | null): string =>
  error?.name === 'QuotaExceededError' ? PROGRESS_STORE_REASONS.quota : PROGRESS_STORE_REASONS.write;

const closeQuietly = (database: IDBDatabase): void => {
  try {
    database.close();
  } catch {
    // A connection that will not close cannot make the result any worse.
  }
};

/**
 * Open the database, creating or upgrading the schema when needed.
 *
 * The upgrade runs in `onupgradeneeded`, which is the only place IndexedDB allows a
 * schema change. A blocked open (another tab holding an older version) and a throwing
 * `open` are both reported instead of hanging the app.
 */
function openDatabase(factory: IDBFactory): Promise<OpenResult> {
  return new Promise<OpenResult>((resolve) => {
    let settled = false;
    const settle = (result: OpenResult): void => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    let request: IDBOpenDBRequest;
    try {
      request = factory.open(DATABASE_NAME, DATABASE_VERSION);
    } catch {
      // Some private modes throw on `open` itself; that is a report, not a crash.
      settle({ ok: false, reason: PROGRESS_STORE_REASONS.open });
      return;
    }

    request.onupgradeneeded = () => {
      try {
        const database = request.result;
        if (!database.objectStoreNames.contains(STORE_NAME)) database.createObjectStore(STORE_NAME);
      } catch {
        // The versionchange transaction is left to fail; `onerror` reports it to the caller.
      }
    };

    request.onsuccess = () => {
      const database = request.result;
      if (settled) {
        // A blocked open that succeeded late: this connection was never handed out.
        closeQuietly(database);
        return;
      }
      settle({ ok: true, database });
    };

    request.onerror = () => settle({ ok: false, reason: PROGRESS_STORE_REASONS.open });
    request.onblocked = () => settle({ ok: false, reason: PROGRESS_STORE_REASONS.blocked });
  });
}

/** Read the stored text. The value is returned as it is; parsing it is `load`'s job. */
function readRecord(database: IDBDatabase): Promise<ReadResult> {
  return new Promise<ReadResult>((resolve) => {
    let transaction: IDBTransaction;
    try {
      transaction = database.transaction(STORE_NAME, 'readonly');
    } catch {
      resolve({ ok: false, reason: PROGRESS_STORE_REASONS.read });
      return;
    }

    let failure: string | null = null;
    let value: unknown;
    transaction.oncomplete = () => resolve(
      failure === null ? { ok: true, value } : { ok: false, reason: failure },
    );
    transaction.onabort = () => resolve({ ok: false, reason: failure ?? PROGRESS_STORE_REASONS.read });
    transaction.onerror = () => {
      failure ??= PROGRESS_STORE_REASONS.read;
    };

    try {
      const request = transaction.objectStore(STORE_NAME).get(RECORD_KEY);
      request.onsuccess = () => {
        value = request.result;
      };
      request.onerror = () => {
        failure = PROGRESS_STORE_REASONS.read;
      };
    } catch {
      failure = PROGRESS_STORE_REASONS.read;
      try {
        transaction.abort();
      } catch {
        // The transaction is already failing; its abort event reports the outcome.
      }
    }
  });
}

/**
 * Run one readwrite transaction and report it once the transaction has completed.
 *
 * `work` issues the requests and may report why one of them failed. Nothing is reported
 * before `oncomplete`: a request's success only means it was accepted, so a save that
 * never completes (or aborts) is never reported as saved.
 */
function writeInTransaction(
  database: IDBDatabase,
  work: (store: IDBObjectStore, fail: (reason: string) => void) => void,
): Promise<SaveResult> {
  return new Promise<SaveResult>((resolve) => {
    let transaction: IDBTransaction;
    try {
      transaction = database.transaction(STORE_NAME, 'readwrite');
    } catch {
      resolve({ ok: false, reason: PROGRESS_STORE_REASONS.write });
      return;
    }

    let failure: string | null = null;
    const fail = (reason: string): void => {
      failure ??= reason;
    };

    transaction.oncomplete = () => resolve(
      failure === null ? { ok: true } : { ok: false, reason: failure },
    );
    transaction.onabort = () => resolve({ ok: false, reason: failure ?? PROGRESS_STORE_REASONS.aborted });
    transaction.onerror = () => fail(PROGRESS_STORE_REASONS.write);

    try {
      work(transaction.objectStore(STORE_NAME), fail);
    } catch {
      fail(PROGRESS_STORE_REASONS.write);
      try {
        transaction.abort();
      } catch {
        // Already failing.
      }
    }
  });
}

/**
 * The IndexedDB implementation of `ProgressStore`.
 *
 * `factory` defaults to `globalThis.indexedDB`. Where it is missing the store reports a
 * failure instead of throwing, but the app should ask `createProgressStore` (index.ts)
 * instead, which falls back to memory and hands the pilot the notice.
 */
export function createIndexedDbStore(factory: IDBFactory = globalThis.indexedDB): ProgressStore {
  return {
    async load(): Promise<LoadResult> {
      const opened = await openDatabase(factory);
      if (!opened.ok) return opened;
      try {
        const read = await readRecord(opened.database);
        if (!read.ok) return read;
        // Nothing stored yet: a pilot who has not flown.
        if (read.value === undefined) return { ok: true, progress: EMPTY_PROGRESS };
        // `parseProgress` refuses a value that is not a string itself, so the cast only
        // satisfies its signature; what is stored here is always text.
        return parseProgress(read.value as string);
      } finally {
        closeQuietly(opened.database);
      }
    },

    async save(progress: ProgressRecord): Promise<SaveResult> {
      const text = serializeProgress(progress);
      const opened = await openDatabase(factory);
      if (!opened.ok) return opened;
      try {
        return await writeInTransaction(opened.database, (store, fail) => {
          const request = store.put(text, RECORD_KEY);
          request.onerror = () => fail(writeReason(request.error));
        });
      } finally {
        closeQuietly(opened.database);
      }
    },

    async clear(): Promise<SaveResult> {
      const opened = await openDatabase(factory);
      if (!opened.ok) return opened;
      try {
        return await writeInTransaction(opened.database, (store, fail) => {
          const request = store.delete(RECORD_KEY);
          request.onerror = () => fail(PROGRESS_STORE_REASONS.write);
        });
      } finally {
        closeQuietly(opened.database);
      }
    },
  };
}
