/**
 * The lesson list in the lesson menu (M7 T3, S1/S3): the five lessons of the arc in order, each
 * marked passed, open or locked, then practice, which is always open.
 *
 * A locked lesson is a disabled button that says so in words and with a lock, not a hidden one.
 * While an attempt runs every entry is disabled: the pilot finishes or cancels first. Like the
 * selector, a button never takes focus, so Space and Enter stay with the stick.
 */
import { PRACTICE_ID, type LessonSession } from './lesson-session';

const MARKERS = { locked: '🔒', unlocked: '○', passed: '✓' } as const;

export class LessonList {
  constructor(private readonly root: HTMLElement, private readonly session: LessonSession) {}

  render(): void {
    const { session } = this;
    const entries = session.arc.lessons.map(({ id, title, order, status }) => ({
      id, pressed: session.selectedId === id,
      label: `${MARKERS[status]} ${order} · ${title}${status === 'locked' ? ' (bloqueada)' : ''}`,
      locked: status === 'locked',
      hint: status === 'locked' ? `Aprueba la lección ${order - 1} para abrirla.` : title,
    }));
    entries.push({
      id: PRACTICE_ID, pressed: session.selectedId === PRACTICE_ID, label: 'Práctica libre', locked: false,
      hint: 'Vuelo libre con las ocho configuraciones: sin calificación.',
    });
    this.root.replaceChildren(...entries.map(({ id, pressed, label, locked, hint }) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.disabled = locked || session.active;
      button.textContent = label;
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
