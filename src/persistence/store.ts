/**
 * The durable side of the progress model (T2, S1, S7): the one interface the app's
 * lesson arc saves through (T3), and the two outcomes every implementation returns.
 *
 * No method ever throws at the caller: a store that cannot read or write reports a short
 * Spanish reason a pilot can read, so the app can show it and keep flying.
 *
 * Loading is a parse of the stored text, never a repair. A corrupted record or one
 * written by a newer version of the app is reported as `ok: false` and left exactly as
 * it was, so a failed load never destroys progress that a later version can still read.
 */
import type { ProgressRecord } from './progress';

/** The stored progress, or the reason it could not be read. */
export type LoadResult =
  | { readonly ok: true; readonly progress: ProgressRecord }
  | { readonly ok: false; readonly reason: string };

/** The outcome of a write or a clear. `ok` means it is durable, not merely accepted. */
export type SaveResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: string };

export interface ProgressStore {
  /** The stored progress; `EMPTY_PROGRESS` when nothing was ever stored. */
  load(): Promise<LoadResult>;
  /** Replace the stored progress with this record. */
  save(progress: ProgressRecord): Promise<SaveResult>;
  /** Forget the stored progress. */
  clear(): Promise<SaveResult>;
}
