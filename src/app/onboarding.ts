/**
 * The device choice (M10, T2; S3/S4): one question on every page load, three big
 * buttons with a drawing each, and the pilot flying before he has read anything.
 *
 * Three layers live here, in the order a reader needs them:
 *
 * 1. **`OnboardingScreen`** — the question as data and rules: whether it is on
 *    screen, which of the three buttons has the focus, what each key does, and what
 *    each answer leads to. It touches no DOM, reads no clock and writes nothing
 *    down, so the tests drive it exactly as the page does: hand it a key, read the
 *    action, read `view()`.
 * 2. **`OnboardingOverlay`** — the few DOM lines that put that state on the page: it
 *    owns the three buttons `index.html` already carries, paints the focus ring on
 *    the one the screen is on, moves the page's focus when an arrow moved the
 *    model's, and reports a click back as an answer. It draws on a change and never
 *    at frame rate.
 * 3. **`answered`** — what one answer does to the page, with the page's own seams
 *    handed in: the key legend for the keyboard, the calibration panel for a device,
 *    and nothing else for either.
 *
 * ## Every page load, and nothing remembered
 *
 * The screen **starts open**. A stored answer would make the page's first state
 * depend on a previous visit — and the owner's decision (S3, S4) is the opposite:
 * the question is asked again every time, because it costs one press and it is the
 * only thing that tells a newcomer which of the three ways in is his. There is no
 * `localStorage`, no `sessionStorage`, no IndexedDB and no cookie in this file, and
 * the device choice is never written anywhere else either: what a device *needs* is
 * a calibration (`src/app/calibration.ts`), and that is session-only by design.
 *
 * ## The three answers
 *
 * - **Teclado** closes the screen and changes nothing about the flight: the page
 *   already opens on the default configuration in free flight, so the answer only
 *   puts the key legend on screen (`revealKeys`). Closing the screen without
 *   choosing — `Escape` — is deliberately the same answer, so the screen can never
 *   strand a pilot who does not want to choose.
 * - **Mando** and **Radio** close it and open the calibration screen with that
 *   device class already chosen (`calibrate`). A device still has to be measured —
 *   the axes, their direction and their endpoints are that device's own numbers and
 *   nobody's guess — so the answer takes the owner to the panel that asks for them
 *   with the class he picked preselecting the first step of it.
 *
 * ## The keyboard
 *
 * The screen is usable with the keyboard alone, and it owns the keyboard while it
 * is on screen:
 *
 * - `←`/`→` and `↑`/`↓` move between the three buttons, wrapping at both ends, and
 *   `Tab`/`Shift+Tab` do the same: the question is a modal dialog, so the keyboard
 *   never wanders off to the toolbar behind it, and the three answers are all it can
 *   reach until one of them is given. The overlay also reports the button a click or
 *   the browser's own focus landed on (`focusOn`), so `Enter` afterwards answers the
 *   button the pilot is looking at.
 * - `Enter` and `Space` answer the focused button; `Escape` answers "Teclado".
 * - Every other key is reported as the screen's own and does **nothing**, which is
 *   what keeps a flight key from also moving a surface behind the question
 *   (`handleKey`). Once the screen is closed `handleKey` reports nothing at all, so
 *   nothing is swallowed afterwards: the keys are the flight's again, unaltered.
 *
 * ## One animation frame
 *
 * The question is static: it is painted when something changed and never per frame.
 * There is no second animation frame and no timer in this file, and the page keeps
 * the single animation frame the physics has always had — opening or closing the
 * question pauses nothing, exactly as the calibration panel documents.
 * The flight itself is never touched from here either: this file knows nothing
 * about the pilot, the aircraft or the scene.
 *
 * ## Which keys are the screen's
 *
 * None of them is a flight key of its own: `Enter`, `Space` and `Escape` are the
 * panel's, and the four arrows are flight keys that the screen borrows while it is
 * open — which is precisely why it has to hand every key it does not use back as
 * inert rather than letting it through.
 */

import type { DeviceClass } from './calibration';

/** The three answers, in the order the panel shows them. */
export const ONBOARDING_CHOICES = ['keyboard', 'console', 'radio'] as const;

/** One answer: fly with the keys, or set up a device. */
export type OnboardingChoice = (typeof ONBOARDING_CHOICES)[number];

/** What the page does once an answer is given. */
export type OnboardingOutcome =
  | { readonly kind: 'fly' }
  | { readonly kind: 'calibrate'; readonly deviceClass: DeviceClass };

/** The keyboard answer, and the one an unanswered screen falls back to. */
const FLY: OnboardingOutcome = { kind: 'fly' };

/** The device class an answer asks the calibration screen to preselect. */
export function deviceClassFor(choice: OnboardingChoice): DeviceClass | undefined {
  switch (choice) {
    case 'keyboard':
      return undefined;
    case 'console':
      return 'console';
    case 'radio':
      return 'radio';
  }
}

/** What the page does about one answer. */
export function outcomeFor(choice: OnboardingChoice): OnboardingOutcome {
  const deviceClass = deviceClassFor(choice);
  return deviceClass === undefined ? FLY : { kind: 'calibrate', deviceClass };
}

/**
 * What one key meant to the screen.
 *
 * `inert` is a key the screen owns — the screen is on top, so the flight must not
 * see it — but which changes nothing here. It is not "unhandled": the difference is
 * the whole reason a flight key cannot also move a surface behind the question.
 */
export type OnboardingKeyAction =
  | { readonly kind: 'focus' }
  | { readonly kind: 'choose'; readonly outcome: OnboardingOutcome }
  | { readonly kind: 'inert' };

/** One button as the overlay paints it. */
export interface OnboardingChoiceView {
  readonly choice: OnboardingChoice;
  readonly focused: boolean;
}

/** Everything the overlay draws, as data. */
export interface OnboardingView {
  readonly open: boolean;
  readonly focused: OnboardingChoice;
  readonly focusIndex: number;
  readonly choices: readonly OnboardingChoiceView[];
}

/**
 * The question itself: state, keys and answers, with no DOM and no clock.
 *
 * `main.ts` owns one of these for the life of the page, hands its keys to it from
 * the page's single keyboard listener and draws `view()`. The overlay hands it the
 * clicks and the focus it receives. The tests drive exactly those calls.
 */
export class OnboardingScreen {
  /**
   * The question is open from the first frame: nothing is stored, so there is no
   * "already answered" to read back (S3/S4). `main.ts` constructs it and the panel
   * is on screen before the first animation frame.
   */
  private openFlag = true;

  /** The button the screen is on: the one `Enter` answers and the ring is drawn on. */
  private focused: OnboardingChoice = 'keyboard';

  /** True while the question is on screen. */
  get isOpen(): boolean {
    return this.openFlag;
  }

  /** The button that has the screen's focus. */
  get focusedChoice(): OnboardingChoice {
    return this.focused;
  }

  /** ...as an index, for the panel that paints the three buttons in order. */
  get focusIndex(): number {
    return ONBOARDING_CHOICES.indexOf(this.focused);
  }

  /**
   * Report that the page's focus is on this button — the overlay's `Tab`, its
   * `Shift+Tab` and its click all arrive here, so the model's focus and the
   * browser's can never disagree about which answer `Enter` gives.
   */
  focusOn(choice: OnboardingChoice): void {
    this.focused = choice;
  }

  /** Move the focus one button along, wrapping at both ends. */
  moveFocus(direction: 1 | -1): void {
    const count = ONBOARDING_CHOICES.length;
    const next = (this.focusIndex + direction + count) % count;
    this.focused = ONBOARDING_CHOICES[next] as OnboardingChoice;
  }

  /**
   * Take one answer and close the question. Nothing when it was already closed:
   * one press is one answer, whether it came from a key or from a click on the same
   * button.
   */
  choose(choice: OnboardingChoice): OnboardingOutcome | undefined {
    if (!this.openFlag) {
      return undefined;
    }
    return this.answer(choice);
  }

  /** Leave without choosing: the same answer as "Teclado", so nobody is stranded. */
  close(): OnboardingOutcome | undefined {
    if (!this.openFlag) {
      return undefined;
    }
    return this.answer('keyboard');
  }

  /**
   * One key, as the page's keyboard listener reports it (`KeyboardEvent.key`).
   *
   * `undefined` means the question is closed and the key is the flight's: nothing is
   * swallowed after it closes. Every other answer is the screen's own — including
   * `inert`, which is a key it owns and does nothing with.
   */
  handleKey(key: string, shift = false): OnboardingKeyAction | undefined {
    if (!this.openFlag) {
      return undefined;
    }
    switch (key) {
      case 'ArrowLeft':
      case 'ArrowUp':
        this.moveFocus(-1);
        return { kind: 'focus' };
      case 'ArrowRight':
      case 'ArrowDown':
        this.moveFocus(1);
        return { kind: 'focus' };
      case 'Tab':
        // Tab stays among the three answers: the dialog is modal, so focus never
        // escapes to the toolbar behind it.
        this.moveFocus(shift ? -1 : 1);
        return { kind: 'focus' };
      case 'Enter':
      case ' ':
        return { kind: 'choose', outcome: this.answer(this.focused) };
      case 'Escape':
        return { kind: 'choose', outcome: this.answer('keyboard') };
      default:
        return { kind: 'inert' };
    }
  }

  /** Everything the overlay draws. Reads the state and writes nothing. */
  view(): OnboardingView {
    return {
      open: this.openFlag,
      focused: this.focused,
      focusIndex: this.focusIndex,
      choices: ONBOARDING_CHOICES.map((choice) => ({
        choice,
        focused: choice === this.focused,
      })),
    };
  }

  /** Close the question with one answer. Answering is the only thing that closes it. */
  private answer(choice: OnboardingChoice): OnboardingOutcome {
    this.openFlag = false;
    return outcomeFor(choice);
  }
}

/**
 * The page's half of the answer: the two seams an outcome is allowed to reach.
 *
 * It is an interface rather than the page itself so the rule can be stated and
 * driven without a browser: "Teclado" reveals the keys and nothing else, "Mando" and
 * "Radio" open the calibration screen with their class, and neither touches the
 * pilot, the aircraft or the lesson.
 */
export interface OnboardingHost {
  /** Put the key legend on screen: the pilot is already flying what the page opens on. */
  revealKeys(): void;
  /** Open the calibration panel with this device class already chosen. */
  calibrate(kind: DeviceClass): void;
}

/**
 * What one answer does to the page — layer three, and the whole of it.
 *
 * The keyboard answer changes nothing about the flight: the page already opens on
 * the default configuration in free flight, so the only thing left to do is to put
 * the keys on screen for a pilot who is about to use them.
 */
export function answered(outcome: OnboardingOutcome, host: OnboardingHost): void {
  if (outcome.kind === 'fly') {
    host.revealKeys();
    return;
  }
  host.calibrate(outcome.deviceClass);
}

/** One button as the overlay keeps it. */
interface ChoiceButton {
  readonly choice: OnboardingChoice;
  readonly button: HTMLButtonElement;
}

/** Set an attribute only when it changed, so a repaint is never a rebuild. */
function setAttribute(element: Element, name: string, value: string): void {
  if (element.getAttribute(name) !== value) {
    element.setAttribute(name, value);
  }
}

/**
 * The DOM half: the three buttons `index.html` carries, their focus and their clicks.
 *
 * The panel owns no key of its own — the page has one keyboard listener and it is
 * `main.ts`'s, which asks `handleKey` first — so this class is only what a pointer
 * and the browser's focus movement do, and the paint that follows. Nothing here is
 * built at frame rate and nothing here reads the flight.
 */
export class OnboardingOverlay {
  private readonly root: HTMLElement;

  private readonly screen: OnboardingScreen;

  private readonly buttons: readonly ChoiceButton[];

  private readonly done: (outcome: OnboardingOutcome) => void;

  constructor(
    root: HTMLElement,
    screen: OnboardingScreen,
    done: (outcome: OnboardingOutcome) => void,
  ) {
    this.root = root;
    this.screen = screen;
    this.done = done;

    this.buttons = ONBOARDING_CHOICES.map((choice) => {
      const button = root.querySelector<HTMLButtonElement>(
        `[data-onboarding-choice="${choice}"]`,
      );
      if (button === null) {
        throw new Error(
          `index.html is missing [data-onboarding-choice="${choice}"] inside #onboarding`,
        );
      }
      // A click is an answer; the blur that follows keeps a focused button from
      // taking a later Space or Enter from the flight.
      button.addEventListener('click', () => {
        button.blur();
        this.answered(choice);
      });
      // A click, and the `focusCurrent` above, both move the browser's real focus. The
      // model is told, so its ring and the button the pilot is looking at are one thing.
      button.addEventListener('focus', () => {
        this.screen.focusOn(choice);
        this.render();
      });
      return { choice, button };
    });

    this.render();
    this.focusCurrent();
  }

  /**
   * Hand one key to the screen. True when the question used it, and then the page
   * must not — which is how a flight key pressed behind the question steers nothing.
   * False once the screen is closed: nothing is swallowed after it.
   */
  handleKey(key: string, shift = false): boolean {
    const action = this.screen.handleKey(key, shift);
    if (action === undefined) {
      return false;
    }
    if (action.kind === 'choose') {
      this.render();
      this.done(action.outcome);
      return true;
    }
    if (action.kind === 'focus') {
      this.focusCurrent();
      return true;
    }
    // `inert`: the screen is on top, so the key stops here and changes nothing.
    return true;
  }

  /** Paint the panel: shown or hidden, and which button the ring is on. */
  render(): void {
    const view = this.screen.view();
    this.root.hidden = !view.open;
    if (!view.open) {
      if (this.root.contains(document.activeElement)) {
        (document.activeElement as HTMLElement).blur();
      }
      return;
    }
    for (const { choice, button } of this.buttons) {
      const focused = view.focused === choice;
      setAttribute(button, 'data-onboarding-focused', focused ? 'true' : 'false');
      button.classList.toggle('onboarding__choice--focused', focused);
    }
  }

  /** Move the page's focus to the button the screen is on. */
  focusCurrent(): void {
    for (const { choice, button } of this.buttons) {
      if (choice === this.screen.focusedChoice) {
        button.focus();
        return;
      }
    }
  }

  /** One answer from a click or a key: the panel hides before the page moves on. */
  private answered(choice: OnboardingChoice): void {
    const outcome = this.screen.choose(choice);
    if (outcome === undefined) {
      return;
    }
    this.render();
    this.done(outcome);
  }
}
