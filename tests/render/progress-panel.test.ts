/**
 * Exporting and importing the progress on the page (M9 T5, S2, S5, S7).
 *
 * This is the DOM half: the buttons, the file picker, the status line and the in-page replace
 * confirmation. There is no browser here — the page is a fake element tree, the file download is a
 * stubbed `Blob`/`URL`, and the durable store is the hand-rolled IndexedDB fake the keeper and the
 * store tests already use — so what is pinned is this module's use of those APIs and every sentence
 * the pilot reads. A real file download, a real picker and the visual panel are the owner's browser
 * trial.
 *
 * Two browsers are two fake factories: the acceptance case is one page exporting a file and another
 * page importing it, with nothing shared between them.
 */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LessonList } from '../../src/app/lesson-menu';
import {
  CANCEL_NOTHING, IMPORT_BUSY_NOTICE, IMPORT_READ_FAILED, IMPORTED_NOTICE, ProgressPanel,
  REPLACED_UNREADABLE_NOTICE, FILE_PROGRESS_LABEL, CURRENT_PROGRESS_LABEL,
  type ProgressPanelElements,
} from '../../src/app/progress-panel';
import { ProgressKeeper, UNREADABLE_PROGRESS_NOTICE } from '../../src/app/progress-keeper';
import { LessonSession } from '../../src/app/lesson-session';
import { FILE_TOO_LARGE_REASON, exportFileName } from '../../src/app/progress-transfer';
import { LessonArc } from '../../src/lessons/arc';
import { STORAGE_UNAVAILABLE_NOTICE, createProgressStore, type ProgressStorage } from '../../src/persistence';
import { createFakeIndexedDb } from '../helpers/fake-indexeddb';
import { createMemoryStore } from '../../src/persistence/memory-store';
import {
  EMPTY_PROGRESS, MAX_PROGRESS_LENGTH, passedLessonIds, recordAttempt, serializeProgress,
  type AttemptSummary, type CriterionSummary, type LessonProgress, type ProgressRecord,
} from '../../src/persistence/progress';
import type { ProgressStore } from '../../src/persistence/store';
import type { LessonSample } from '../../src/lessons/lesson';
import controlledPassing from '../fixtures/lessons/controlled-takeoff-passing.json';

const NOT_JSON = 'El archivo no contiene un JSON válido.';

type Listener = (event: { preventDefault(): void; code?: string }) => void;

/** The least browser the panel needs: elements, listeners, a file input, an anchor and a body. */
class FakeElement {
  children: FakeElement[] = [];
  readonly listeners = new Map<string, Listener[]>();
  textContent = '';
  className = '';
  title = '';
  type = '';
  tag = '';
  hidden = false;
  disabled = false;
  href = '';
  download = '';
  value = '';
  files: unknown[] = [];
  attributes: Record<string, string> = {};
  clicks = 0;
  removed = 0;
  parent: FakeElement | null = null;

  /** The panel writes text, never markup: reading or writing this is a test failure. */
  get innerHTML(): string {
    throw new Error('the progress panel must write textContent, never innerHTML');
  }

  append(...nodes: FakeElement[]): void {
    for (const node of nodes) node.parent = this;
    this.children.push(...nodes);
  }
  replaceChildren(...nodes: FakeElement[]): void {
    for (const child of this.children) child.parent = null;
    for (const node of nodes) node.parent = this;
    this.children = nodes;
  }
  setAttribute(name: string, value: string): void { this.attributes[name] = value; }
  blur(): void {}
  remove(): void {
    this.removed += 1;
    if (this.parent === null) return;
    this.parent.children = this.parent.children.filter((child) => child !== this);
    this.parent = null;
  }

  addEventListener(name: string, listener: Listener): void {
    const listeners = this.listeners.get(name) ?? [];
    listeners.push(listener);
    this.listeners.set(name, listeners);
  }

  fire(name: string, event: { preventDefault(): void; code?: string } = { preventDefault() {} }): void {
    for (const listener of this.listeners.get(name) ?? []) listener(event);
  }

  click(): void {
    this.clicks += 1;
    this.fire('click');
  }
}

class FakeBlob {
  readonly parts: readonly string[];
  readonly type: string | undefined;
  constructor(parts: readonly unknown[], options?: { type?: string }) {
    this.parts = parts.map(String);
    this.type = options?.type;
  }
}

/** The browser globals the panel reaches for, stubbed and recorded. */
function stubBrowser() {
  const created: FakeElement[] = [];
  const blobs: FakeBlob[] = [];
  const urls: string[] = [];
  const revoked: string[] = [];
  const body = new FakeElement();
  vi.stubGlobal('document', {
    createElement: (tag: string) => {
      const element = new FakeElement();
      element.tag = tag;
      created.push(element);
      return element;
    },
    body,
  });
  vi.stubGlobal('Blob', FakeBlob);
  vi.stubGlobal('URL', {
    createObjectURL: (blob: unknown) => {
      blobs.push(blob as FakeBlob);
      const url = `blob:progress-${urls.length + 1}`;
      urls.push(url);
      return url;
    },
    revokeObjectURL: (url: string) => { revoked.push(url); },
  });
  return { created, blobs, urls, revoked, body, anchor: () => created[created.length - 1]! };
}

afterEach(() => { vi.unstubAllGlobals(); });

const criterion = (id: string, passed: boolean): CriterionSummary => ({ id, passed, measures: {} });

const attempt = (
  passed: boolean,
  criteria: readonly CriterionSummary[] = [criterion('runway', passed)],
  revision = 1,
): AttemptSummary => ({ revision, passed, criteria });

const stored = (overrides: Partial<LessonProgress> & Pick<LessonProgress, 'lessonId'>): LessonProgress =>
  ({ attempts: 1, passed: false, passedAtRevision: null, best: null, ...overrides });

const passing = (lessonId: string, attempts = 1, revision = 1): LessonProgress =>
  stored({ lessonId, attempts, passed: true, passedAtRevision: revision, best: attempt(true, undefined, revision) });

const recordOf = (...lessons: readonly LessonProgress[]): ProgressRecord => ({ schemaVersion: 1, lessons });

const kept = (store: ProgressStore): ProgressStorage => ({ store, persistent: true, notice: null });

/** A chosen file, with the number of times it was read (an oversized one must never be read). */
function fileOf(text: string, options: { size?: number } = {}) {
  const file = {
    size: options.size ?? new TextEncoder().encode(text).length,
    reads: 0,
    text: async (): Promise<string> => {
      file.reads += 1;
      return text;
    },
  };
  return file;
}

const settle = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0); });

const sample = controlledPassing.samples[0] as unknown as LessonSample;

function sessionOver(arc: LessonArc, changed: () => void): LessonSession {
  return new LessonSession({
    enter: () => {}, leave: () => {}, changed,
    read: () => ({ sample, context: controlledPassing.context }),
  }, arc);
}

function elements(): { readonly dom: Record<string, FakeElement | Record<string, FakeElement>>; readonly value: ProgressPanelElements } {
  const make = (): FakeElement => new FakeElement();
  const confirm = { root: make(), current: make(), file: make(), warning: make(), replace: make(), cancel: make(), exportFirst: make() };
  const dom = {
    exportButton: make(), importButton: make(), fileInput: make(), status: make(), confirm,
  };
  const value: ProgressPanelElements = {
    exportButton: dom.exportButton as unknown as HTMLElement,
    importButton: dom.importButton as unknown as HTMLElement,
    fileInput: dom.fileInput as unknown as HTMLInputElement,
    status: dom.status as unknown as HTMLElement,
    confirm: {
      root: confirm.root as unknown as HTMLElement,
      current: confirm.current as unknown as HTMLElement,
      file: confirm.file as unknown as HTMLElement,
      warning: confirm.warning as unknown as HTMLElement,
      replace: confirm.replace as unknown as HTMLElement,
      cancel: confirm.cancel as unknown as HTMLElement,
      exportFirst: confirm.exportFirst as unknown as HTMLElement,
    },
  };
  return { dom, value };
}

interface HarnessOptions {
  readonly storage?: ProgressStorage;
  readonly arc?: LessonArc;
  readonly dateStamp?: string;
}

/** A lesson menu, its list and the transfer panel over one keeper. */
async function harness(options: HarnessOptions = {}) {
  const browser = stubBrowser();
  const storage = options.storage ?? kept(createMemoryStore());
  const keeper = new ProgressKeeper({ storage });
  await keeper.load();
  const arc = options.arc ?? new LessonArc();
  const menuRoot = new FakeElement();
  const summary = new FakeElement();
  const redraw = (): void => { menu.render(); };
  const session = sessionOver(arc, redraw);
  const menu = new LessonList(menuRoot as unknown as HTMLElement, session, {
    progress: () => keeper.progress,
    summary: summary as unknown as HTMLElement,
  });
  menu.render();
  const ui = elements();
  const panel = new ProgressPanel(ui.value, {
    keeper,
    session,
    changed: redraw,
    dateStamp: () => options.dateStamp ?? '2026-03-07',
  });
  return {
    browser, storage, keeper, arc, session, menu, menuRoot, summary, panel,
    dom: ui.dom as {
      exportButton: FakeElement; importButton: FakeElement; fileInput: FakeElement; status: FakeElement;
      confirm: Record<'root' | 'current' | 'file' | 'warning' | 'replace' | 'cancel' | 'exportFirst', FakeElement>;
    },
    rows: () => menuRoot.children.map((child) => `${child.textContent}${child.disabled ? ' [disabled]' : ''}`),
    statuses: () => arc.lessons.map(({ id, status }) => `${id}:${status}`),
    download: () => {
      const anchor = browser.anchor();
      return {
        name: anchor.download,
        href: anchor.href,
        clicked: anchor.clicks,
        removed: anchor.removed,
        text: browser.blobs[browser.blobs.length - 1]?.parts[0] ?? '',
        revoked: [...browser.revoked],
      };
    },
  };
}

describe('exporting the progress (S2, S7)', () => {
  it('downloads the record as a Blob through a temporary anchor and revokes the URL on the next export', async () => {
    const page = await harness();
    await page.keeper.record('controlled-takeoff', attempt(true));

    page.panel.exportCurrent();

    expect(page.dom.exportButton.listeners.get('click')).toHaveLength(1);
    const anchors = page.browser.created.filter((element) => element.tag === 'a');
    expect(anchors).toHaveLength(1);
    const anchor = anchors[0]!;
    expect(anchor.tag).toBe('a');
    expect(anchor.download).toBe('simulador-rc-progreso-2026-03-07.json');
    expect(anchor.href).toBe('blob:progress-1');
    expect(anchor.clicks).toBe(1);
    // The anchor is in the page for the click and out again, and the blob URL does not outlive it.
    expect(page.browser.body.children).toEqual([]);
    expect(page.browser.urls).toEqual(['blob:progress-1']);
    // Not revoked straight after the click (a browser may still be starting the download)...
    expect(page.browser.revoked).toEqual([]);
    // The file is exactly the record the store holds.
    expect(page.browser.blobs[0]?.parts).toEqual([serializeProgress(page.keeper.progress)]);
    expect(page.browser.blobs[0]?.type).toBe('application/json');
    expect(exportFileName('2026-03-07')).toBe(anchor.download);

    // ...the previous export's URL goes when the next export is made.
    page.panel.exportCurrent();
    expect(page.browser.revoked).toEqual(['blob:progress-1']);
  });

  it('works with the memory store a browser without IndexedDB gets, and with an empty record', async () => {
    const page = await harness({
      storage: { store: createMemoryStore(), persistent: false, notice: STORAGE_UNAVAILABLE_NOTICE },
    });
    // Nothing recorded yet: an empty file is still a file.
    page.panel.exportCurrent();
    expect(page.download().text).toBe(serializeProgress(EMPTY_PROGRESS));

    await page.keeper.record('controlled-takeoff', attempt(true));
    page.panel.exportCurrent();
    expect(page.download().text).toBe(serializeProgress(page.keeper.progress));
    // The browser keeps nothing (S7), and the export is what the pilot has left.
    expect(page.keeper.notice).toBe(STORAGE_UNAVAILABLE_NOTICE);
  });
});

describe('one browser’s export imports into another (S2)', () => {
  it('reproduces the record byte for byte, survives a reload and shows the same passes', async () => {
    const browserA = createFakeIndexedDb();
    const pageA = await harness({ storage: createProgressStore(browserA.factory) });
    await pageA.keeper.record('controlled-takeoff', attempt(true));
    await pageA.keeper.record('straight-and-level', attempt(false, undefined, 2));
    await pageA.keeper.record('straight-and-level', attempt(true, [criterion('altitude', true)], 2));
    pageA.arc.restore(passedLessonIds(pageA.keeper.progress));
    pageA.panel.exportCurrent();
    const exported = pageA.download().text;
    expect(exported).toBe(serializeProgress(pageA.keeper.progress));

    // Another browser: a different database, nothing shared.
    const browserB = createFakeIndexedDb();
    const pageB = await harness({ storage: createProgressStore(browserB.factory) });
    expect(pageB.keeper.progress).toEqual(EMPTY_PROGRESS);

    await pageB.panel.importFile(fileOf(exported) as unknown as File);
    expect(pageB.panel.confirming).toBe(true);
    pageB.dom.confirm.replace.click();
    await settle();

    expect(serializeProgress(pageB.keeper.progress)).toBe(exported);
    expect(pageB.keeper.progress).toEqual(pageA.keeper.progress);

    // Reloaded from B's own database, in a fresh keeper: the same bytes again.
    const reloaded = new ProgressKeeper({ storage: createProgressStore(browserB.factory) });
    await reloaded.load();
    expect(serializeProgress(reloaded.progress)).toBe(exported);

    // And the arc of B shows exactly the passes of the file.
    expect(pageB.statuses()).toEqual(pageA.statuses());
    expect(pageB.rows()[0]).toBe('✓ 1 · Despegue controlado');
    expect(pageB.rows()[1]).toBe('✓ 2 · Vuelo recto y nivelado');
    expect(pageB.summary.textContent).toBe('2 de 5 lecciones aprobadas');
  });
});

describe('a bad file changes nothing (S5, S7)', () => {
  const badFiles: ReadonlyArray<{ readonly name: string; readonly text: string; readonly reason: string }> = [
    { name: 'an empty file', text: '', reason: NOT_JSON },
    { name: 'a file that is not JSON', text: '{ "format": ', reason: NOT_JSON },
    {
      name: 'a file from another program',
      text: '{ "format": "otro-programa", "schemaVersion": 1, "lessons": [] }',
      reason: 'El archivo no es un progreso de Simulador-RC.',
    },
    {
      name: 'a newer schema version',
      text: '{ "format": "simulador-rc-progress", "schemaVersion": 2, "lessons": [] }',
      reason: 'La versión de este archivo no es compatible.',
    },
    {
      name: 'an unknown lesson',
      text: serializeProgress(recordOf(stored({ lessonId: 'vuelo-espacial', attempts: 1, best: attempt(false) }))),
      reason: 'El archivo menciona una lección desconocida.',
    },
    {
      name: 'an extra property',
      text: `${JSON.stringify({ ...JSON.parse(serializeProgress(EMPTY_PROGRESS)), pilot: 'anónimo' })}\n`,
      reason: 'El archivo tiene datos que no reconocemos.',
    },
  ];

  it.each(badFiles)('rejects $name, says why and leaves the record, the store and the arc untouched', async ({ text, reason }) => {
    const browser = createFakeIndexedDb();
    const arc = new LessonArc();
    const page = await harness({ storage: createProgressStore(browser.factory), arc });
    await page.keeper.record('controlled-takeoff', attempt(true));
    arc.restore(passedLessonIds(page.keeper.progress));

    const rawBefore = browser.readRaw();
    const progressBefore = serializeProgress(page.keeper.progress);
    const statusesBefore = page.statuses();
    const rowsBefore = page.rows();

    await page.panel.importFile(fileOf(text) as unknown as File);

    expect(page.dom.status.textContent).toBe(reason);
    expect(page.panel.confirming).toBe(false);
    expect(page.dom.confirm.root.hidden).toBe(true);
    expect(serializeProgress(page.keeper.progress)).toBe(progressBefore);
    expect(browser.readRaw()).toBe(rawBefore);
    expect(page.statuses()).toEqual(statusesBefore);
    expect(page.rows()).toEqual(rowsBefore);
  });

  it('refuses a file over the size cap before reading it at all', async () => {
    const browser = createFakeIndexedDb();
    const page = await harness({ storage: createProgressStore(browser.factory) });
    await page.keeper.record('controlled-takeoff', attempt(true));
    const rawBefore = browser.readRaw();
    const oversized = fileOf('{}', { size: MAX_PROGRESS_LENGTH + 1 });

    await page.panel.importFile(oversized as unknown as File);

    expect(oversized.reads).toBe(0);
    expect(page.dom.status.textContent).toBe(FILE_TOO_LARGE_REASON);
    expect(browser.readRaw()).toBe(rawBefore);
    expect(page.panel.confirming).toBe(false);
  });

  it('says so when the chosen file cannot be read at all', async () => {
    const page = await harness();
    const unreadable = {
      size: 10,
      text: async (): Promise<string> => { throw new Error('the file vanished'); },
    };
    await page.panel.importFile(unreadable as unknown as File);
    expect(page.dom.status.textContent).toBe(IMPORT_READ_FAILED);
    expect(page.panel.confirming).toBe(false);
  });

  it('closes a confirmation left open for an earlier file instead of replacing with it', async () => {
    const browser = createFakeIndexedDb();
    const page = await harness({ storage: createProgressStore(browser.factory) });
    await page.keeper.record('controlled-takeoff', attempt(true));
    const rawBefore = browser.readRaw();

    await page.panel.importFile(fileOf(serializeProgress(recordOf(passing('straight-and-level')))) as unknown as File);
    expect(page.panel.confirming).toBe(true);

    // A second, malformed file: the stale confirmation is gone, so there is nothing left to replace with.
    await page.panel.importFile(fileOf('{ nope') as unknown as File);
    expect(page.panel.confirming).toBe(false);
    expect(page.dom.confirm.root.hidden).toBe(true);
    expect(page.dom.status.textContent).toBe(NOT_JSON);
    expect(browser.readRaw()).toBe(rawBefore);
  });
});

describe('the replace confirmation (S5)', () => {
  const CURRENT = recordOf(
    stored({ lessonId: 'controlled-takeoff', attempts: 10, passed: true, passedAtRevision: 1, best: attempt(true) }),
    stored({ lessonId: 'straight-and-level', attempts: 2, best: attempt(false) }),
  );
  const IMPORTED = recordOf(
    stored({ lessonId: 'controlled-takeoff', attempts: 3, passed: true, passedAtRevision: 1, best: attempt(true) }),
    stored({ lessonId: 'straight-and-level', attempts: 1, passed: true, passedAtRevision: 2, best: attempt(true) }),
  );

  it('names both sides with their numbers and offers Reemplazar, Cancelar and the export first', async () => {
    const page = await harness({ storage: kept(createMemoryStore(serializeProgress(CURRENT))) });
    await page.panel.importFile(fileOf(serializeProgress(IMPORTED)) as unknown as File);

    expect(page.panel.confirming).toBe(true);
    expect(page.dom.confirm.root.hidden).toBe(false);
    expect(page.dom.confirm.current.textContent).toBe(`${CURRENT_PROGRESS_LABEL} 1 de 5 lecciones aprobadas, 12 intentos.`);
    expect(page.dom.confirm.file.textContent).toBe(`${FILE_PROGRESS_LABEL} 2 de 5 lecciones aprobadas, 4 intentos.`);
    // The stored record was readable, so there is nothing to warn about.
    expect(page.dom.confirm.warning.hidden).toBe(true);
    // Nothing has been replaced yet: preparing a file only prepares it.
    expect(page.keeper.progress).toEqual(CURRENT);
  });

  it('exports the current progress first and keeps the confirmation open (the safety valve)', async () => {
    const page = await harness({ storage: kept(createMemoryStore(serializeProgress(CURRENT))) });
    await page.panel.importFile(fileOf(serializeProgress(IMPORTED)) as unknown as File);

    page.dom.confirm.exportFirst.fire('click');

    expect(page.browser.blobs).toHaveLength(1);
    expect(page.browser.blobs[0]?.parts).toEqual([serializeProgress(CURRENT)]);
    expect(page.download().name).toBe('simulador-rc-progreso-2026-03-07.json');
    // Still open, still nothing replaced.
    expect(page.panel.confirming).toBe(true);
    expect(page.dom.confirm.root.hidden).toBe(false);
    expect(page.keeper.progress).toEqual(CURRENT);
  });

  it('cancels with the button or with Esc and changes nothing', async () => {
    const browser = createFakeIndexedDb();
    const arc = new LessonArc();
    const page = await harness({ storage: createProgressStore(browser.factory), arc });
    await page.keeper.record('controlled-takeoff', attempt(true));
    arc.restore(passedLessonIds(page.keeper.progress));
    const rawBefore = browser.readRaw();
    const progressBefore = serializeProgress(page.keeper.progress);
    const statusesBefore = page.statuses();

    await page.panel.importFile(fileOf(serializeProgress(IMPORTED)) as unknown as File);
    expect(page.panel.confirming).toBe(true);
    page.dom.confirm.cancel.fire('click');

    expect(page.panel.confirming).toBe(false);
    expect(page.dom.confirm.root.hidden).toBe(true);
    expect(page.dom.status.textContent).toBe(CANCEL_NOTHING);
    expect(browser.readRaw()).toBe(rawBefore);
    expect(serializeProgress(page.keeper.progress)).toBe(progressBefore);
    expect(page.statuses()).toEqual(statusesBefore);

    // Esc is the same cancel: it consumes the key only while the confirmation is open.
    await page.panel.importFile(fileOf(serializeProgress(IMPORTED)) as unknown as File);
    expect(page.panel.handleKey('Escape')).toBe(true);
    expect(page.panel.confirming).toBe(false);
    expect(browser.readRaw()).toBe(rawBefore);
    expect(page.statuses()).toEqual(statusesBefore);
    expect(page.panel.handleKey('Escape')).toBe(false);
    expect(page.panel.handleKey('KeyR')).toBe(false);
  });

  it('replaces for real: the passes of the file stay, the ones it does not hold are gone, and the next lesson opens', async () => {
    const browser = createFakeIndexedDb();
    const arc = new LessonArc();
    const page = await harness({ storage: createProgressStore(browser.factory), arc });
    // The stored progress of this page: lessons 1 and 2 passed.
    await page.keeper.record('controlled-takeoff', attempt(true));
    await page.keeper.record('straight-and-level', attempt(true, undefined, 2));
    arc.restore(passedLessonIds(page.keeper.progress));
    page.menu.render();
    expect(page.rows()[1]).toBe('✓ 2 · Vuelo recto y nivelado');
    expect(page.summary.textContent).toBe('2 de 5 lecciones aprobadas');

    // The file holds lessons 1 and 3: lesson 2 is not in it, so it must stop being passed.
    const imported = recordOf(passing('controlled-takeoff'), passing('coordinated-turn'));
    await page.panel.importFile(fileOf(serializeProgress(imported)) as unknown as File);
    page.dom.confirm.replace.fire('click');
    await settle();

    expect(page.dom.status.textContent).toBe(IMPORTED_NOTICE);
    expect(page.dom.confirm.root.hidden).toBe(true);
    expect(page.keeper.progress).toEqual(imported);
    expect(browser.readRaw()).toBe(serializeProgress(imported));
    expect(page.statuses()).toEqual([
      'controlled-takeoff:passed',
      'straight-and-level:unlocked',
      'coordinated-turn:passed',
      'approach-and-landing:unlocked',
      'full-circuit:locked',
    ]);
    // The menu follows the arc exactly: lesson 2 lost its pass, lesson 4 opened.
    expect(page.rows()).toEqual([
      '✓ 1 · Despegue controlado',
      '○ 2 · Vuelo recto y nivelado',
      '✓ 3 · Viraje coordinado con altura constante',
      '○ 4 · Aproximación y aterrizaje',
      '🔒 5 · Circuito completo: despegue, circuito y aterrizaje (bloqueada) [disabled]',
      'Práctica libre',
    ]);
    expect(page.summary.textContent).toBe('2 de 5 lecciones aprobadas');
    // A replaced lesson that is no longer passed shows no stored attempts of the old record either.
    expect(page.menuRoot.children[1]?.children).toEqual([]);
  });
});

describe('importing waits for the flight (S5)', () => {
  it('refuses to import while a graded attempt is running and changes nothing', async () => {
    const browser = createFakeIndexedDb();
    const page = await harness({ storage: createProgressStore(browser.factory) });
    await page.keeper.record('controlled-takeoff', attempt(true));
    page.session.start();
    expect(page.session.active).toBe(true);
    const rawBefore = browser.readRaw();
    const progressBefore = serializeProgress(page.keeper.progress);
    const file = fileOf(serializeProgress(recordOf(passing('straight-and-level'))));

    page.dom.importButton.fire('click');
    expect(page.dom.status.textContent).toBe(IMPORT_BUSY_NOTICE);
    // The picker was never opened.
    expect(page.dom.fileInput.clicks).toBe(0);

    await page.panel.importFile(file as unknown as File);
    expect(page.dom.status.textContent).toBe(IMPORT_BUSY_NOTICE);
    expect(file.reads).toBe(0);
    expect(page.panel.confirming).toBe(false);
    expect(browser.readRaw()).toBe(rawBefore);
    expect(serializeProgress(page.keeper.progress)).toBe(progressBefore);
  });

  it('refuses the replacement when an attempt starts while the confirmation is open', async () => {
    const browser = createFakeIndexedDb();
    const page = await harness({ storage: createProgressStore(browser.factory) });
    await page.keeper.record('controlled-takeoff', attempt(true));
    const rawBefore = browser.readRaw();
    const progressBefore = serializeProgress(page.keeper.progress);

    await page.panel.importFile(fileOf(serializeProgress(recordOf(passing('straight-and-level')))) as unknown as File);
    expect(page.panel.confirming).toBe(true);
    page.session.start();
    page.dom.confirm.replace.fire('click');
    await settle();

    expect(page.dom.status.textContent).toBe(IMPORT_BUSY_NOTICE);
    expect(page.panel.confirming).toBe(false);
    expect(browser.readRaw()).toBe(rawBefore);
    expect(serializeProgress(page.keeper.progress)).toBe(progressBefore);
  });
});

describe('a stored record that could not be read (S5, S7)', () => {
  it('is replaced by an import that says so, and a failed import before it never writes', async () => {
    const browser = createFakeIndexedDb();
    const kept0 = await createProgressStore(browser.factory).store.save(recordOf(passing('controlled-takeoff')));
    expect(kept0.ok).toBe(true);
    const corrupted = '{ "format": "simulador-rc-progress"';
    browser.writeRaw(corrupted);

    const page = await harness({ storage: createProgressStore(browser.factory) });
    expect(page.keeper.notice).toContain(UNREADABLE_PROGRESS_NOTICE);
    expect(page.keeper.storedUnreadable).toBe(true);

    // A malformed file first: the unreadable record is not written over by a failed import either.
    await page.panel.importFile(fileOf('{ nope') as unknown as File);
    expect(page.dom.status.textContent).toBe(NOT_JSON);
    expect(browser.readRaw()).toBe(corrupted);
    expect(page.keeper.storedUnreadable).toBe(true);

    // Now a good one: the confirmation names the unreadable progress that will be replaced.
    const imported = recordOf(passing('controlled-takeoff'), passing('straight-and-level'));
    await page.panel.importFile(fileOf(serializeProgress(imported)) as unknown as File);
    expect(page.panel.confirming).toBe(true);
    expect(page.dom.confirm.warning.hidden).toBe(false);
    expect(page.dom.confirm.warning.textContent).toBe(REPLACED_UNREADABLE_NOTICE);
    // Nothing is written until Reemplazar is pressed.
    expect(browser.readRaw()).toBe(corrupted);

    page.dom.confirm.replace.fire('click');
    await settle();

    expect(browser.readRaw()).toBe(serializeProgress(imported));
    expect(page.keeper.progress).toEqual(imported);
    // The notice is gone: the record is readable and stored again.
    expect(page.keeper.notice).toBeNull();
    expect(page.keeper.storedUnreadable).toBe(false);
    expect(page.statuses()[1]).toBe('straight-and-level:passed');
  });
});

describe('the panel never trusts the file as markup (S5)', () => {
  it('shows a hostile text as its parse reason, written as text, with no markup applied', async () => {
    const page = await harness();
    const hostile = '<b>progreso</b><img src=x onerror=alert(1)>';
    await page.panel.importFile(fileOf(hostile) as unknown as File);

    expect(page.dom.status.textContent).toBe(NOT_JSON);
    expect(page.dom.status.children).toEqual([]);
    expect(page.panel.confirming).toBe(false);
  });
});

describe('the page markup carries the controls (S7)', () => {
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');

  it('offers both controls, a JSON-only picker, a polite status line and the three confirmation buttons', () => {
    expect(html).toContain('id="progress-export">Exportar progreso</button>');
    expect(html).toContain('id="progress-import">Importar progreso</button>');
    expect(html).toContain('type="file"');
    expect(html).toContain('accept=".json,application/json"');
    expect(html).toContain('id="progress-status" role="status" aria-live="polite"');
    expect(html).toContain('id="progress-replace">Reemplazar</button>');
    expect(html).toContain('id="progress-cancel">Cancelar</button>');
    expect(html).toContain('id="progress-export-first">Exportar el actual primero</button>');
    expect(html).toContain('id="progress-confirm"');
    expect(html).toContain('id="progress-file"');
  });

  it('injects the date for the file name from the page, the only place that reads a clock', () => {
    expect(html).toContain('dateStamp: () =>');
    expect(html).not.toMatch(/simulador-rc-progreso/);
  });
});
