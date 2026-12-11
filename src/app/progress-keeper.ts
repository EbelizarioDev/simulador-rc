/**
 * The page's progress keeper (M9 T3, S1, S3, S6): the live `ProgressRecord` of this page and the
 * store it is written through.
 *
 * The pure model (`src/persistence/progress.ts`) says what an attempt leaves behind and the store
 * (`src/persistence/store.ts`) says how it is kept; this file is the small piece of app state that
 * joins them. It owns three things and nothing else:
 *
 * - **The record.** `load()` reads what a previous page stored, `record()` folds one finished,
 *   graded attempt into it with the pure `recordAttempt`, and `progress` is what the menu reads
 *   (T4). Nothing here grades, re-reads a lesson threshold or invents a measure.
 * - **The order.** Saves are chained: a second write never reaches the store before the first has
 *   finished, so two attempts cannot be written out of order, and `record` waits for the initial
 *   load — an attempt that ends while the page is still reading is added to what was stored, not
 *   added to an empty record that is then written over it.
 * - **The notice.** `notice` is the one sentence the pilot reads about storage, or null when there
 *   is nothing to say: the store's own sentence when the browser keeps nothing (S7), a sentence
 *   saying the last attempt could not be saved, or — when a stored record cannot be read — what
 *   failed and that importing a file can replace it. A notice never stops the flight: `record`
 *   resolves whatever the store does, and no method of this class throws at its caller.
 *
 * **A record that cannot be read is never written over.** A corrupted record, or one written by a
 * newer version of the app, is left exactly where it is: the keeper runs session-only for this page
 * (the passes of the session are still in `progress`, so the menu is honest about them) and does not
 * save. Only `replaceProgress` — the seam an import uses (T5) — writes in that state, because that
 * is a pilot deliberately replacing what he could not read.
 *
 * No clock, no DOM, no network: the store is the browser's, and it is handed in.
 */
import { createProgressStore, type ProgressStorage } from '../persistence';
import { EMPTY_PROGRESS, recordAttempt, type AttemptSummary, type ProgressRecord } from '../persistence/progress';
import type { LoadResult, SaveResult } from '../persistence/store';

/** The words a corrupted or newer stored record is announced with, before the parse reason. */
export const UNREADABLE_PROGRESS_NOTICE = 'No se pudo leer el progreso guardado:';

/** What the pilot can still do about a record this page will not write over (the import of T5). */
export const IMPORT_REPLACES_HINT = 'Puedes reemplazarlo importando un archivo de progreso.';

/** The words a failed write is announced with, before the store's own reason. */
export const SAVE_FAILED_NOTICE = 'No se pudo guardar el último intento:';

/** The reason reported for a store that broke its contract and threw instead of answering. */
const NO_ANSWER_REASON = 'el almacenamiento del navegador no respondió.';

export interface ProgressKeeperOptions {
  /**
   * The storage to keep the progress in. The browser's own by default: IndexedDB when it is
   * available, memory with a notice when it is not (S7). Tests hand in the memory store.
   */
  readonly storage?: ProgressStorage;
}

export class ProgressKeeper {
  private readonly storage: ProgressStorage;

  /** What the store itself says about keeping anything; the notice falls back to it, never clears it. */
  private readonly storageNotice: string | null;

  private current: ProgressRecord = EMPTY_PROGRESS;

  private noticeValue: string | null;

  /** Set by a load that could not read the stored record: session-only until an import replaces it. */
  private sessionOnly = false;

  private loading: Promise<void> | null = null;

  /** The chain every write waits its turn in. */
  private writes: Promise<void> = Promise.resolve();

  constructor(options: ProgressKeeperOptions = {}) {
    this.storage = options.storage ?? createProgressStore();
    this.storageNotice = this.storage.notice;
    this.noticeValue = this.storageNotice;
  }

  /** The record this page holds: what a previous page stored plus this session's attempts. */
  get progress(): ProgressRecord { return this.current; }

  /** What to tell the pilot about the progress, or null when there is nothing to say. */
  get notice(): string | null { return this.noticeValue; }

  /**
   * True when the stored record could not be read and this page is session-only until an import
   * replaces it (M9, T5). The import confirmation uses it to say that the unreadable stored progress
   * is what will be replaced; a successful replacement clears it.
   */
  get storedUnreadable(): boolean { return this.sessionOnly; }

  /** Read the stored progress, once. Call it at startup; `record` calls it too if it has not run. */
  load(): Promise<void> {
    this.loading ??= this.read();
    return this.loading;
  }

  /**
   * Fold one finished, graded attempt into the record and save it.
   *
   * It waits for the initial load first, and the write is chained behind every earlier one, so two
   * attempts can never be written out of order. It resolves even when the store does not: a failing
   * save is this keeper's notice and nothing else, because the pilot is flying.
   */
  async record(lessonId: string, summary: AttemptSummary): Promise<void> {
    await this.load();
    this.current = recordAttempt(this.current, lessonId, summary);
    if (this.sessionOnly) return;
    await this.write(this.current);
  }

  /**
   * Replace the whole record and save it — the seam an import uses (T5, S5).
   *
   * It is the one write allowed after a load that could not read the stored record: the pilot has
   * chosen to replace it. A successful replacement clears this keeper's notice (the record is
   * readable and stored again) but never the store's own sentence about a browser that keeps
   * nothing.
   */
  async replaceProgress(progress: ProgressRecord): Promise<void> {
    await this.load();
    this.current = progress;
    await this.write(progress);
  }

  private async read(): Promise<void> {
    const result = await this.readStored();
    if (result.ok) {
      this.current = result.progress;
      return;
    }
    this.sessionOnly = true;
    this.noticeValue = `${UNREADABLE_PROGRESS_NOTICE} ${result.reason} ${IMPORT_REPLACES_HINT}`;
  }

  /** The store's contract says it never throws; a store that breaks it is a report, not a crash. */
  private async readStored(): Promise<LoadResult> {
    try {
      return await this.storage.store.load();
    } catch {
      return { ok: false, reason: NO_ANSWER_REASON };
    }
  }

  /** Chain one write behind every earlier one, and resolve whatever it did. */
  private write(progress: ProgressRecord): Promise<void> {
    const next = this.writes.then(() => this.saveStored(progress));
    this.writes = next.then(() => undefined, () => undefined);
    return this.writes;
  }

  private async saveStored(progress: ProgressRecord): Promise<void> {
    let result: SaveResult;
    try {
      result = await this.storage.store.save(progress);
    } catch {
      result = { ok: false, reason: NO_ANSWER_REASON };
    }
    if (!result.ok) {
      // The record stays in memory and the flight goes on: only the writing failed.
      this.noticeValue = `${SAVE_FAILED_NOTICE} ${result.reason}`;
      return;
    }
    // A write that landed clears a notice about a write that did not; a browser that keeps
    // nothing still gets its own sentence back.
    this.noticeValue = this.storageNotice;
    this.sessionOnly = false;
  }
}
