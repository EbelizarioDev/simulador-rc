/**
 * Exporting and importing the lesson progress on the page (M9 T5, S2, S5, S7).
 *
 * The rules live in `progress-transfer.ts` (the file, its name, the confirmation's numbers and the
 * strict preparation); this module is the DOM that hands them to the pilot and the two browser APIs
 * that make a file real. It owns four things and nothing else:
 *
 * - **The export.** `Exportar progreso` serializes the keeper's live record and downloads it through
 *   a `Blob` and a temporary anchor with the `download` attribute; the object URL is revoked on the next
 *   export, never straight after the click (a browser may still be starting the download).
 *   No network, no `fetch`, and no clock: the date in the name is `dateStamp()`, injected by
 *   `index.html`, because `src/` is forbidden to read one. It works with an empty record and with a
 *   browser that keeps nothing (S7).
 * - **The import.** `Importar progreso` opens the page's own file input
 *   (`accept=".json,application/json"`), refuses a file over the cap **before reading it**, then reads
 *   the text and hands it to `prepareImport`. On any failure the Spanish reason appears in the polite
 *   status line and NOTHING changes: not the keeper's record, not the store, not the arc. On success
 *   nothing is replaced yet — the confirmation opens.
 * - **The confirmation.** An in-page panel, never `window.confirm`, that names the numbers of both
 *   sides (`Tu progreso actual: …` / `El archivo: …`) and, when the stored record could not be read
 *   at all, says that unreadable progress will be replaced. `Reemplazar` calls the keeper's
 *   `replaceProgress` and then makes the arc hold exactly the imported passes with
 *   `LessonArc.replace`, which is why the redraw follows it. `Cancelar` or `Esc` changes nothing, and
 *   `Exportar el actual primero` downloads the current progress and leaves the panel open, so a pilot
 *   can save what he is about to replace. If the replaced record cannot be saved, the keeper's own
 *   notice tells him and this page still shows the imported progress.
 * - **The flight comes first.** While a graded attempt is running an import is refused with one
 *   Spanish sentence, before the picker opens and again before the replacement is written.
 *
 * Text from the file is never inserted as HTML: everything is `textContent`, and the only thing a
 * file reaches is the strict parser. A file that parses is trusted as the owner's own progress (no
 * signature) — it can name lesson passes and measures and nothing else.
 */
import { passedLessonIds, type ProgressRecord } from '../persistence/progress';
import type { LessonSession } from './lesson-session';
import {
  FILE_TOO_LARGE_REASON,
  exportedProgress,
  isTooLarge,
  prepareImport,
  type ImportSummaries,
  type ProgressFile,
} from './progress-transfer';

/** Said when an import is asked for while a graded attempt is running (S5). */
export const IMPORT_BUSY_NOTICE = 'No se puede importar el progreso mientras un intento está en curso.';

/** Said when the chosen file cannot be read at all, before it is even parsed. */
export const IMPORT_READ_FAILED = 'No se pudo leer el archivo.';

/** Said once a replacement is written: the record, the store and the arc are the file's now. */
export const IMPORTED_NOTICE = 'Progreso importado.';

/** Said in the confirmation when the stored progress could not be read at all (S5). */
export const REPLACED_UNREADABLE_NOTICE = 'El progreso guardado no se pudo leer y se reemplazará.';

/** Said after a cancel: nothing was replaced. */
export const CANCEL_NOTHING = 'Importación cancelada: nada ha cambiado.';

/** The confirmation's two labels: what this page holds, and what the file holds. */
export const CURRENT_PROGRESS_LABEL = 'Tu progreso actual:';
export const FILE_PROGRESS_LABEL = 'El archivo:';

/** The record the panel reads and the one write it makes, as the keeper offers them. */
export interface ProgressKeeperView {
  /** What this page currently holds; the export writes it and the confirmation describes it. */
  readonly progress: ProgressRecord;
  /** True when the stored record could not be read, so an import would replace what nothing can read. */
  readonly storedUnreadable: boolean;
  /** Replace the whole record and save it — the only write an import makes. */
  replaceProgress(progress: ProgressRecord): Promise<void>;
}

export interface ProgressPanelOptions {
  readonly keeper: ProgressKeeperView;
  /** The session whose arc the imported passes become, and whose attempt blocks an import. */
  readonly session: LessonSession;
  /** Redraw whatever shows the record and the arc: the lesson menu. */
  readonly changed: () => void;
  /** The date for the export's name, from the host page — the only clock in the program. */
  readonly dateStamp: () => string;
}

/** The elements the panel needs, placed by `index.html` and wired by `main.ts`. */
export interface ProgressPanelElements {
  readonly exportButton: HTMLElement;
  readonly importButton: HTMLElement;
  readonly fileInput: HTMLInputElement;
  /** The polite status line: the refusal's reason, or what just happened. */
  readonly status: HTMLElement;
  readonly confirm: {
    readonly root: HTMLElement;
    /** `Tu progreso actual: …` */
    readonly current: HTMLElement;
    /** `El archivo: …` */
    readonly file: HTMLElement;
    /** Shown only when the stored progress could not be read. */
    readonly warning: HTMLElement;
    readonly replace: HTMLElement;
    readonly cancel: HTMLElement;
    readonly exportFirst: HTMLElement;
  };
}

export class ProgressPanel {
  /** The prepared record waiting for Reemplazar, or null while no confirmation is open. */
  private pending: ProgressRecord | null = null;

  /** The last export's object URL, revoked when the next one is made (no timer is allowed in `src/`). */
  private lastUrl: string | null = null;

  constructor(
    private readonly elements: ProgressPanelElements,
    private readonly options: ProgressPanelOptions,
  ) {
    elements.exportButton.addEventListener('click', () => { this.exportCurrent(); });
    elements.importButton.addEventListener('click', () => { this.beginImport(); });
    elements.fileInput.addEventListener('change', () => { void this.receive(); });
    elements.confirm.replace.addEventListener('click', () => { void this.confirmReplace(); });
    elements.confirm.cancel.addEventListener('click', () => { this.cancel(); });
    elements.confirm.exportFirst.addEventListener('click', () => { this.exportCurrent(); });
    this.closeConfirm();
  }

  /** True while the in-page confirmation is open: nothing has been replaced yet. */
  get confirming(): boolean { return this.pending !== null; }

  /**
   * `Esc` closes the confirmation and changes nothing (S5). Returns true when it consumed the key,
   * so the page's own keyboard can let `Esc` mean the flight again as soon as no panel is open.
   */
  handleKey(code: string): boolean {
    if (code !== 'Escape' || this.pending === null) return false;
    this.cancel();
    return true;
  }

  /**
   * Download the live record (S2, S7). The text is `serializeProgress`'s own, the name carries the
   * injected date, and the previous export's object URL is revoked here.
   */
  exportCurrent(): void {
    this.save(exportedProgress(this.options.keeper.progress, this.options.dateStamp()));
  }

  /**
   * Ask for a file (S5, S7). An attempt in progress refuses before the picker opens, so the pilot is
   * never left holding a file he cannot use.
   */
  beginImport(): void {
    if (this.options.session.active) {
      this.say(IMPORT_BUSY_NOTICE);
      return;
    }
    this.say(null);
    this.elements.fileInput.click();
  }

  /**
   * Read one chosen file (S5, S7): size first, then the text, then the strict parser. Every failure
   * path leaves the record, the store and the arc exactly as they were.
   */
  async importFile(file: File | undefined): Promise<void> {
    if (file === undefined) return;
    if (this.options.session.active) {
      this.say(IMPORT_BUSY_NOTICE);
      return;
    }
    // A newly chosen file supersedes a confirmation still open for an earlier one: the panel can only
    // ever replace with the file whose numbers it is showing.
    this.pending = null;
    this.closeConfirm();
    // The cap is checked on the size alone, so an oversized file is never read at all.
    if (isTooLarge(file.size)) {
      this.say(FILE_TOO_LARGE_REASON);
      return;
    }
    let text: string;
    try {
      text = await file.text();
    } catch {
      this.say(IMPORT_READ_FAILED);
      return;
    }
    const prepared = prepareImport(text, this.options.keeper.progress, this.options.session.arc);
    if (!prepared.ok) {
      this.say(prepared.reason);
      return;
    }
    this.pending = prepared.progress;
    this.showConfirmation(prepared.summaries);
  }

  /** `Cancelar` and `Esc`: the prepared file is dropped and nothing stored is touched. */
  cancel(): void {
    this.pending = null;
    this.closeConfirm();
    this.say(CANCEL_NOTHING);
  }

  /** `Reemplazar`: the one write an import makes, then the arc, then the redraw (S5). */
  private async confirmReplace(): Promise<void> {
    const progress = this.pending;
    if (progress === null) return;
    // An attempt that started while the confirmation was open still comes first.
    if (this.options.session.active) {
      this.pending = null;
      this.closeConfirm();
      this.say(IMPORT_BUSY_NOTICE);
      return;
    }
    this.pending = null;
    this.closeConfirm();
    try {
      await this.options.keeper.replaceProgress(progress);
    } catch {
      // A keeper that breaks its own contract still does not stop the import: the record below is
      // what this page shows, and the keeper reports its own failure.
    }
    // The arc holds EXACTLY the imported passes: one the file does not hold stops being passed, and
    // the lessons after the ones it does hold open. No lesson rule is consulted or changed here.
    this.options.session.arc.replace(passedLessonIds(progress));
    this.options.changed();
    this.say(IMPORTED_NOTICE);
  }

  /** The chosen file, read from the input: `change` must fire again for the very same file. */
  private async receive(): Promise<void> {
    const input = this.elements.fileInput;
    const file = input.files?.[0] ?? undefined;
    input.value = '';
    await this.importFile(file);
  }

  private showConfirmation(summaries: ImportSummaries): void {
    const { confirm } = this.elements;
    confirm.current.textContent = `${CURRENT_PROGRESS_LABEL} ${summaries.current.text}`;
    confirm.file.textContent = `${FILE_PROGRESS_LABEL} ${summaries.imported.text}`;
    confirm.warning.textContent = REPLACED_UNREADABLE_NOTICE;
    confirm.warning.hidden = !this.options.keeper.storedUnreadable;
    confirm.root.hidden = false;
    this.say(null);
  }

  private closeConfirm(): void {
    this.elements.confirm.root.hidden = true;
  }

  /** One sentence in the polite status line, or nothing at all. Always text, never markup. */
  private say(text: string | null): void {
    this.elements.status.textContent = text ?? '';
  }

  /**
   * The download itself (S2, S7): a `Blob` of the serialized record, an anchor carrying `download`
   * and the file name, one click. Nothing is fetched and nothing is
   * appended to the document beyond the click.
   */
  private save(file: ProgressFile): void {
    // Revoking right after the click can cancel a download a browser is still starting, and `src/`
    // may not use a timer to wait: the previous export's URL goes when the next one is made.
    if (this.lastUrl !== null) URL.revokeObjectURL(this.lastUrl);
    const url = URL.createObjectURL(new Blob([file.text], { type: 'application/json' }));
    this.lastUrl = url;
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = file.name;
    anchor.hidden = true;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
  }
}
