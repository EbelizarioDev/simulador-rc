/**
 * The lesson list in the lesson menu (M7 T3, S1/S3; progress in M9 T4, S4): the five lessons of the
 * arc in order, each marked passed, open or locked, then practice, which is always open.
 *
 * A locked lesson is a disabled button that says so in words and with a lock, not a hidden one.
 * While an attempt runs every entry is disabled: the pilot finishes or cancels first. Like the
 * selector, a button never takes focus, so Space and Enter stay with the stick.
 *
 * **The stored progress is part of the menu** (M9 T4, S4, S6), never a screen of its own: the
 * summary line above the list counts the stored passes out of the graded lessons of the arc, and a
 * lesson with stored attempts carries `Intentos` and its best result under its title. A pass
 * approved under older criteria says so beside its status and still counts and still opens the next
 * lesson (owner decision Q4). The words are `lesson-progress-view.ts`'s, so this class only places
 * them; locked entries and practice keep the presentation they always had.
 */
import { EMPTY_PROGRESS, type ProgressRecord } from '../persistence/progress';
import {
  earlierCriteriaMarker,
  lessonProgressOf,
  progressLines,
  progressSummary,
} from './lesson-progress-view';
import { PRACTICE_ID, type LessonSession } from './lesson-session';

const MARKERS = { locked: '🔒', unlocked: '○', passed: '✓' } as const;

/** What the list reads beyond the arc, and where its summary line goes (M9 T4). */
export interface LessonListOptions {
  /** The page's live record (`ProgressKeeper.progress`). Absent means the arc with no stored history. */
  readonly progress?: () => ProgressRecord;
  /** The element above the list that carries the summary line; a list without one is drawn as before. */
  readonly summary?: HTMLElement;
}

interface LessonEntry {
  readonly id: string;
  readonly pressed: boolean;
  readonly label: string;
  readonly locked: boolean;
  readonly hint: string;
  /** The progress lines shown under the title: empty when there is nothing to say. */
  readonly lines: readonly string[];
}

export class LessonList {
  private readonly progress: () => ProgressRecord;

  private readonly summary: HTMLElement | undefined;

  constructor(
    private readonly root: HTMLElement,
    private readonly session: LessonSession,
    options: LessonListOptions = {},
  ) {
    this.progress = options.progress ?? (() => EMPTY_PROGRESS);
    this.summary = options.summary;
  }

  render(): void {
    const { session } = this;
    const progress = this.progress();
    if (this.summary !== undefined) this.summary.textContent = progressSummary(progress, session.arc);
    const entries: LessonEntry[] = session.arc.lessons.map(({ id, title, order, status }) => {
      const stored = lessonProgressOf(progress, id);
      const revision = session.revisionOf(id);
      const marker = earlierCriteriaMarker(stored, revision);
      return {
        id,
        pressed: session.selectedId === id,
        label:
          `${MARKERS[status]} ${order} · ${title}`
          + `${status === 'locked' ? ' (bloqueada)' : ''}`
          + `${marker === null ? '' : ` (${marker})`}`,
        locked: status === 'locked',
        hint: status === 'locked' ? `Aprueba la lección ${order - 1} para abrirla.` : title,
        lines: progressLines(stored),
      };
    });
    entries.push({
      id: PRACTICE_ID, pressed: session.selectedId === PRACTICE_ID, label: 'Práctica libre', locked: false,
      hint: 'Vuelo libre con las ocho configuraciones: sin calificación.', lines: [],
    });
    this.root.replaceChildren(...entries.map(({ id, pressed, label, locked, hint, lines }) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.disabled = locked || session.active;
      button.textContent = label;
      for (const line of lines) {
        const detail = document.createElement('span');
        detail.className = 'lesson-progress';
        detail.textContent = line;
        button.append(detail);
      }
      button.title = hint;
      button.setAttribute('aria-pressed', String(pressed));
      // A focused button would take Space and Enter from the stick.
      button.addEventListener('mousedown', (event) => event.preventDefault());
      button.addEventListener('click', () => {
        button.blur();
        session.select(id); // the session reports the change; the viewer redraws the list
      });
      return button;
    }));
  }
}
