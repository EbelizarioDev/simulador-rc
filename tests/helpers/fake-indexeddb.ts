/**
 * A hand-rolled, deliberately tiny fake of the browser's IndexedDB, written only as far
 * as `src/persistence/indexeddb-store.ts` reaches into it: `open` + `onupgradeneeded`,
 * `transaction`, `objectStore().get/put/delete`, request events, and transaction
 * completion and abort. Every event is delivered asynchronously (through a microtask),
 * the way a real browser delivers it in a later task, so the store cannot pass the tests
 * by reading a request's result synchronously.
 *
 * What this fake does NOT prove: it is not an IndexedDB implementation. Key ordering,
 * durability across a browser restart, real quota accounting, the real versionchange
 * blocking protocol, structured-clone semantics and the actual behaviour of a private
 * browsing mode all lie outside it. A real browser's IndexedDB is never exercised in
 * Node, so the store's real behaviour there is only covered by the owner's browser
 * trial (T6); these tests cover the store's use of the API and its error handling.
 *
 * The fake is cast to `IDBFactory` at the boundary: it implements the small subset the
 * store uses, not the whole DOM interface, so TypeScript cannot check the two against
 * each other. That is intentional (no new dependency) and the reason the store's own
 * code stays defensive about every call it makes.
 */

export interface FakeIndexedDbOptions {
  /** `factory.open` itself throws, as some private modes do. */
  readonly throwOnOpen?: boolean;
  /** The open request fires `onerror` (denied storage, unreadable database). */
  readonly failOpen?: boolean;
  /** The open request fires `onblocked` and never succeeds. */
  readonly blocked?: boolean;
  /** Every write fails with a `QuotaExceededError` before it is applied. */
  readonly quotaExceeded?: boolean;
  /** The transaction aborts right after a write request succeeds. */
  readonly abortOnPut?: boolean;
  /** Transactions never complete until `releaseCompletions()` is called. */
  readonly holdCompletion?: boolean;
}

/** One `open` call the store made, in order. */
export interface FakeOpenCall {
  readonly name: string;
  readonly version: number;
}

/**
 * The fake plus the test seams the store's contract needs: the durable value can be
 * read and replaced, and a held transaction can be released on demand.
 */
export interface FakeIndexedDb {
  readonly factory: IDBFactory;
  readonly opens: readonly FakeOpenCall[];
  /** Change a failure mode mid-test, once a record is already stored. */
  setBehavior(next: FakeIndexedDbOptions): void;
  /** The raw value of the stored progress record, or `undefined` when nothing is stored. */
  readRaw(): unknown;
  /**
   * Replace the value already stored, keeping its key: this is how a corrupted record or
   * one written by a newer version of the app reaches storage. Requires a stored record.
   */
  writeRaw(value: unknown): void;
  hasObjectStore(name: string): boolean;
  /** Number of transactions waiting for `releaseCompletions()`. */
  readonly heldCompletions: number;
  /** Let every transaction held by `holdCompletion` complete. */
  releaseCompletions(): void;
}

interface FakeRequest {
  result: unknown;
  error: Error | null;
  onsuccess: ((event: Event) => void) | null;
  onerror: ((event: Event) => void) | null;
  onupgradeneeded?: ((event: Event) => void) | null;
  onblocked?: ((event: Event) => void) | null;
}

interface FakeDatabaseState {
  version: number;
  readonly stores: Map<string, Map<unknown, unknown>>;
}

const PROGRESS_STORE = 'progress';

const fakeEvent = (type: string): Event => ({ type } as Event);

const namedError = (name: string, message: string): Error => {
  const error = new Error(message);
  error.name = name;
  return error;
};

export function createFakeIndexedDb(options: FakeIndexedDbOptions = {}): FakeIndexedDb {
  const databases = new Map<string, FakeDatabaseState>();
  const opens: FakeOpenCall[] = [];
  const held: Array<() => void> = [];
  const behavior = {
    throwOnOpen: options.throwOnOpen === true,
    failOpen: options.failOpen === true,
    blocked: options.blocked === true,
    quotaExceeded: options.quotaExceeded === true,
    abortOnPut: options.abortOnPut === true,
    holdCompletion: options.holdCompletion === true,
  };
  const setBehavior = (next: FakeIndexedDbOptions): void => {
    behavior.throwOnOpen = next.throwOnOpen ?? behavior.throwOnOpen;
    behavior.failOpen = next.failOpen ?? behavior.failOpen;
    behavior.blocked = next.blocked ?? behavior.blocked;
    behavior.quotaExceeded = next.quotaExceeded ?? behavior.quotaExceeded;
    behavior.abortOnPut = next.abortOnPut ?? behavior.abortOnPut;
    behavior.holdCompletion = next.holdCompletion ?? behavior.holdCompletion;
  };

  const progressStore = (): Map<unknown, unknown> | undefined => {
    for (const state of databases.values()) {
      const store = state.stores.get(PROGRESS_STORE);
      if (store !== undefined) return store;
    }
    return undefined;
  };

  class FakeObjectStore {
    constructor(
      private readonly transaction: FakeTransaction,
      private readonly data: Map<unknown, unknown>,
    ) {}

    get(key: unknown): FakeRequest {
      return this.transaction.readRequest(this.data, key);
    }

    put(value: unknown, key: unknown): FakeRequest {
      return this.transaction.writeRequest(this.data, key, () => {
        this.data.set(key, value);
        return key;
      });
    }

    delete(key: unknown): FakeRequest {
      return this.transaction.writeRequest(this.data, key, () => {
        this.data.delete(key);
        return undefined;
      });
    }
  }

  class FakeTransaction {
    readonly mode: IDBTransactionMode;
    error: Error | null = null;
    oncomplete: ((event: Event) => void) | null = null;
    onabort: ((event: Event) => void) | null = null;
    onerror: ((event: Event) => void) | null = null;

    private readonly jobs: Array<() => void> = [];
    private readonly undo: Array<() => void> = [];
    private aborted = false;
    private done = false;

    constructor(
      private readonly stores: Map<string, Map<unknown, unknown>>,
      mode: IDBTransactionMode,
    ) {
      this.mode = mode;
      queueMicrotask(() => this.run());
    }

    objectStore(name: string): FakeObjectStore {
      const data = this.stores.get(name);
      if (data === undefined) throw namedError('NotFoundError', `no object store "${name}"`);
      return new FakeObjectStore(this, data);
    }

    abort(): void {
      if (this.aborted || this.done) return;
      this.aborted = true;
      this.error = namedError('AbortError', 'the transaction was aborted');
      queueMicrotask(() => this.fireAbort());
    }

    readRequest(data: Map<unknown, unknown>, key: unknown): FakeRequest {
      return this.enqueue((request) => {
        request.result = data.get(key);
        request.onsuccess?.(fakeEvent('success'));
      });
    }

    writeRequest(data: Map<unknown, unknown>, key: unknown, apply: () => unknown): FakeRequest {
      return this.enqueue((request) => {
        if (behavior.quotaExceeded) {
          request.error = namedError('QuotaExceededError', 'the quota has been exceeded');
          request.onerror?.(fakeEvent('error'));
          this.abort();
          return;
        }
        // Remember what the write replaces, so an abort can undo it the way a real
        // transaction rolls back.
        const had = data.has(key);
        const previous = data.get(key);
        this.undo.push(() => {
          if (had) data.set(key, previous);
          else data.delete(key);
        });
        request.result = apply();
        request.onsuccess?.(fakeEvent('success'));
        if (behavior.abortOnPut) this.abort();
      });
    }

    private enqueue(job: (request: FakeRequest) => void): FakeRequest {
      const request: FakeRequest = { result: undefined, error: null, onsuccess: null, onerror: null };
      this.jobs.push(() => {
        if (this.aborted || this.done) return;
        job(request);
      });
      return request;
    }

    private run(): void {
      while (!this.aborted && !this.done && this.jobs.length > 0) {
        this.jobs.shift()!();
      }
      if (this.aborted || this.done) return;
      this.finish();
    }

    private finish(): void {
      if (this.done) return;
      this.done = true;
      this.undo.length = 0;
      const complete = (): void => {
        this.oncomplete?.(fakeEvent('complete'));
      };
      if (behavior.holdCompletion) {
        held.push(complete);
        return;
      }
      complete();
    }

    private fireAbort(): void {
      if (this.done) return;
      this.done = true;
      for (const step of this.undo.splice(0).reverse()) step();
      this.onabort?.(fakeEvent('abort'));
    }
  }

  const createDatabase = (name: string, state: FakeDatabaseState): unknown => {
    let closed = false;
    return {
      name,
      version: state.version,
      objectStoreNames: {
        contains: (storeName: string) => state.stores.has(storeName),
        get length() {
          return state.stores.size;
        },
      },
      createObjectStore: (storeName: string) => {
        if (state.stores.has(storeName)) {
          throw namedError('ConstraintError', `the object store "${storeName}" already exists`);
        }
        state.stores.set(storeName, new Map());
        // The store never uses the returned handle: the schema is created, nothing more.
        return { name: storeName };
      },
      transaction: (storeName: string, mode: IDBTransactionMode = 'readonly'): FakeTransaction => {
        if (closed) throw namedError('InvalidStateError', 'the database connection is closed');
        if (!state.stores.has(storeName)) throw namedError('NotFoundError', `no object store "${storeName}"`);
        if (mode !== 'readonly' && mode !== 'readwrite') throw namedError('TypeError', `unknown mode "${mode}"`);
        return new FakeTransaction(state.stores, mode);
      },
      close: () => {
        closed = true;
      },
    };
  };

  const openRequest = (name: string, version?: number): FakeRequest => {
    const requested = version ?? 1;
    opens.push({ name, version: requested });
    if (behavior.throwOnOpen) {
      throw namedError('SecurityError', 'access to IndexedDB is not allowed in this mode');
    }
    const request: FakeRequest = {
      result: undefined, error: null, onsuccess: null, onerror: null, onupgradeneeded: null, onblocked: null,
    };
    queueMicrotask(() => {
      if (behavior.blocked) {
        request.onblocked?.(fakeEvent('blocked'));
        return;
      }
      if (behavior.failOpen) {
        request.error = namedError('UnknownError', 'the database could not be opened');
        request.onerror?.(fakeEvent('error'));
        return;
      }
      let state = databases.get(name);
      if (state === undefined) {
        state = { version: 0, stores: new Map() };
        databases.set(name, state);
      }
      const upgrade = requested > state.version;
      state.version = Math.max(state.version, requested);
      request.result = createDatabase(name, state);
      if (upgrade) {
        try {
          request.onupgradeneeded?.(fakeEvent('upgradeneeded'));
        } catch (error) {
          request.error = error instanceof Error ? error : namedError('AbortError', 'the upgrade failed');
          request.onerror?.(fakeEvent('error'));
          return;
        }
      }
      request.onsuccess?.(fakeEvent('success'));
    });
    return request;
  };

  // Only `open` is implemented, which is all the store calls.
  const factory = { open: openRequest } as unknown as IDBFactory;

  return {
    factory,
    opens,
    setBehavior,
    readRaw: () => {
      const store = progressStore();
      if (store === undefined) return undefined;
      for (const value of store.values()) return value;
      return undefined;
    },
    writeRaw: (value: unknown) => {
      const store = progressStore();
      const keys = store === undefined ? [] : [...store.keys()];
      const key = keys[0];
      if (store === undefined || key === undefined) {
        throw new Error('the fake holds no stored progress to overwrite: save through the store first');
      }
      store.set(key, value);
    },
    hasObjectStore: (storeName: string) =>
      [...databases.values()].some(({ stores }) => stores.has(storeName)),
    get heldCompletions() {
      return held.length;
    },
    releaseCompletions: () => {
      for (const complete of held.splice(0)) complete();
    },
  };
}
