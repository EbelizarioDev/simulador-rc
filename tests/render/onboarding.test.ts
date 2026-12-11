/**
 * The device choice (M10, T2; S3/S4): one question on every page load, three big
 * buttons with icons, and the pilot flying before he has read anything.
 *
 * The screen is `OnboardingScreen` — choices, focus, which key does what, and which
 * outcome each answer leads to — and it is DOM-free, so the tests drive it exactly
 * as `main.ts` does: hand it a key, read the action, read `view()`. The other two
 * layers are pinned where they must be: `answered` is driven with a stand-in host
 * (what "Teclado" does to the page, and what "Mando" and "Radio" open), and the
 * panel's markup, its focus ring and its wiring are pinned as text, the way
 * `tests/render/calibration.test.ts` pins the calibration panel — no browser, no
 * jsdom, and no claim that a real focus ring was seen.
 *
 * The one rule a pure model cannot demonstrate on its own is that a flight key
 * pressed while the question is on screen does not also move a surface. It is
 * argued in two halves instead: the screen reports every key as its own while it is
 * open and reports nothing at all once it is closed (`handleKey`), and the page's
 * single keyboard listener asks it before it asks the pilot.
 */

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { CalibrationScreen, type DeviceClass } from '../../src/app/calibration';
import { KEY_ACTIONS, Pilot } from '../../src/app/input';
import {
  ONBOARDING_CHOICES,
  OnboardingScreen,
  answered,
  deviceClassFor,
  outcomeFor,
  type OnboardingChoice,
  type OnboardingHost,
  type OnboardingOutcome,
} from '../../src/app/onboarding';
import { defaultAircraft } from '../../src/data/aircraft/registry';
import type { GamepadLike } from '../../src/io/gamepad';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

const MAIN = read('../../src/app/main.ts');
const INDEX = read('../../index.html');
const ONBOARDING = read('../../src/app/onboarding.ts');
const CALIBRATION = read('../../src/app/calibration.ts');

/** A file with its comments removed: prose may name a key, code is what is checked. */
const code = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');

const RANGER = defaultAircraft().aircraft;

/** The panel's own chunk of `index.html`: from its opening tag to the next `</section>`. */
const PANEL = ((): string => {
  const start = INDEX.indexOf('id="onboarding"');
  expect(start, 'index.html has no #onboarding').toBeGreaterThan(0);
  const end = INDEX.indexOf('</section>', start);
  expect(end, 'the onboarding section is not closed').toBeGreaterThan(start);
  return INDEX.slice(start, end);
})();

/** The model half of `src/app/onboarding.ts`: the class that must touch no DOM. */
const MODEL = ((): string => {
  const start = ONBOARDING.indexOf('export class OnboardingScreen');
  expect(start, 'onboarding.ts has no OnboardingScreen').toBeGreaterThan(0);
  const end = ONBOARDING.indexOf('export class OnboardingOverlay', start);
  expect(end, 'onboarding.ts has no OnboardingOverlay after the model').toBeGreaterThan(start);
  return code(ONBOARDING.slice(start, end));
})();

/** The page's half of the choice, driven by the tests exactly as `main.ts` drives it. */
interface TestPage {
  readonly host: OnboardingHost;
  readonly keys: number;
  readonly calibrated: DeviceClass[];
}

function testHost(): TestPage {
  const calibrated: DeviceClass[] = [];
  let keys = 0;
  return {
    get keys() {
      return keys;
    },
    calibrated,
    host: {
      revealKeys: () => {
        keys += 1;
      },
      calibrate: (kind) => {
        calibrated.push(kind);
      },
    },
  };
}

/** A pad-like object, shaped the way the calibration panel reads one. */
function pad(id = 'onboarding-test-pad'): GamepadLike {
  return { index: 0, id, connected: true, axes: [0, 0, 0, 0] };
}

/** A calibration screen with nothing flying yet: the page's half, stood in for. */
function calibrationScreen(): CalibrationScreen {
  let registration: undefined;
  return new CalibrationScreen({
    current: () => registration,
    adopt: () => {
      registration = undefined;
    },
  });
}

describe('the page opens on one question', () => {
  it('starts open, on Teclado, with the three answers in the panel’s own order', () => {
    const screen = new OnboardingScreen();

    // Nothing is stored, so the question is always the page's first state: there is
    // no "already chosen" to read and no call that has to open it.
    expect(ONBOARDING_CHOICES).toEqual(['keyboard', 'console', 'radio']);
    expect(screen.isOpen).toBe(true);
    expect(screen.focusIndex).toBe(0);
    expect(screen.focusedChoice).toBe('keyboard');

    const view = screen.view();
    expect(view.open).toBe(true);
    expect(view.focused).toBe('keyboard');
    expect(view.choices.map((choice) => choice.choice)).toEqual([...ONBOARDING_CHOICES]);
    expect(view.choices.map((choice) => choice.focused)).toEqual([true, false, false]);
  });

  it('keeps the answers and the page’s own copy out of storage and out of the clock', () => {
    // The question is asked again on every page load, so nothing may be remembered:
    // no store of any kind, and no clock to decide whether it was answered.
    for (const banned of [
      /\blocalStorage\b/,
      /\bsessionStorage\b/,
      /\bindexedDB\b/,
      /\bcookie\b/,
      /\bfetch\b/,
      /\bDate\b/,
      /\bperformance\b/,
    ]) {
      expect(code(ONBOARDING), `src/app/onboarding.ts uses ${String(banned)}`).not.toMatch(banned);
    }
  });
});

describe('Teclado flies, and so does leaving without an answer', () => {
  it('closes on Teclado with the default configuration in free flight', () => {
    const screen = new OnboardingScreen();

    expect(screen.choose('keyboard')).toEqual({ kind: 'fly' });
    expect(screen.isOpen).toBe(false);
    expect(screen.view().open).toBe(false);
    // One press, one answer: a second one changes nothing and reports nothing.
    expect(screen.choose('keyboard')).toBeUndefined();
    expect(screen.isOpen).toBe(false);
  });

  it('closes on Escape exactly as Teclado does', () => {
    const screen = new OnboardingScreen();

    expect(screen.handleKey('Escape')).toEqual({ kind: 'choose', outcome: { kind: 'fly' } });
    expect(screen.isOpen).toBe(false);
    // Closing twice is not a second answer.
    expect(screen.handleKey('Escape')).toBeUndefined();
    expect(screen.isOpen).toBe(false);
  });

  it('hands the page the key legend and nothing else for the keyboard answer', () => {
    const page = testHost();
    answered(outcomeFor('keyboard'), page.host);
    answered({ kind: 'fly' }, page.host);

    // The pilot is already flying the default configuration in free flight: the only
    // thing left to do is put the keys on screen.
    expect(page.keys).toBe(2);
    expect(page.calibrated).toEqual([]);
  });
});

describe('Mando and Radio open the calibration screen with their class chosen', () => {
  it('names the device class each answer asks for', () => {
    for (const choice of ONBOARDING_CHOICES) {
      expect([choice, outcomeFor(choice)]).toEqual([choice, expectedOutcome(choice)]);
    }
    expect(deviceClassFor('keyboard')).toBeUndefined();
    expect(deviceClassFor('console')).toBe('console');
    expect(deviceClassFor('radio')).toBe('radio');
  });

  it('closes on Mando and on Radio, and opens the calibration screen with that class', () => {
    for (const choice of ['console', 'radio'] as const) {
      const screen = new OnboardingScreen();
      const page = testHost();
      const outcome = screen.choose(choice);
      expect(outcome).toEqual({ kind: 'calibrate', deviceClass: choice });
      expect(screen.isOpen).toBe(false);

      if (outcome !== undefined) {
        answered(outcome, page.host);
      }
      expect(page.calibrated).toEqual([choice]);
      // Never the key legend: the pilot asked for a device, not for the keys.
      expect(page.keys).toBe(0);
    }
  });

  it('preselects the class on the calibration screen it opens', () => {
    for (const [preselected, expected] of [
      ['console', 'console'],
      ['radio', 'radio'],
    ] as const) {
      const calibration = calibrationScreen();
      calibration.open([pad()], preselected);
      expect(calibration.isOpen).toBe(true);
      expect(calibration.view().kind).toBe(expected);
      // The step is the panel's own first one: the choice of class does not skip the
      // instruction that says to plug the device in.
      expect(calibration.view().step).toBe('device');
    }
  });
});

describe('the calibration screen opened by its own key is unchanged', () => {
  it('opens with radio as the class and the device step, read from nothing', () => {
    // `I` calls `open(pads)` with one argument: no preselection, exactly as before.
    const calibration = calibrationScreen();
    calibration.open([pad()]);

    const view = calibration.view();
    expect(calibration.isOpen).toBe(true);
    expect(view.kind).toBe('radio');
    expect(view.step).toBe('device');
    expect(view.padId).toBe('onboarding-test-pad');
    // The draft is still empty for an unmeasured device: nothing was preselected into it.
    expect(view.channels.every((channel) => channel.index === undefined)).toBe(true);
  });
});

describe('the whole screen is operable from the keyboard', () => {
  it('starts on Teclado and walks the three buttons with the arrows, wrapping', () => {
    const screen = new OnboardingScreen();

    expect(screen.handleKey('ArrowRight')).toEqual({ kind: 'focus' });
    expect(screen.focusedChoice).toBe('console');
    expect(screen.handleKey('ArrowDown')).toEqual({ kind: 'focus' });
    expect(screen.focusedChoice).toBe('radio');
    // Past the last button is the first one, not a fourth button.
    expect(screen.handleKey('ArrowRight')).toEqual({ kind: 'focus' });
    expect(screen.focusedChoice).toBe('keyboard');
    // And back the other way.
    expect(screen.handleKey('ArrowLeft')).toEqual({ kind: 'focus' });
    expect(screen.focusedChoice).toBe('radio');
    expect(screen.handleKey('ArrowUp')).toEqual({ kind: 'focus' });
    expect(screen.focusedChoice).toBe('console');
    expect(screen.view().focusIndex).toBe(1);
    expect(screen.isOpen).toBe(true);
  });

  it('moves the focus to a button the page focused, so Tab then Enter answers it', () => {
    const screen = new OnboardingScreen();
    // A click (or a focus the page moved) is reported to the model.
    screen.focusOn('radio');
    expect(screen.focusedChoice).toBe('radio');
    expect(screen.handleKey('Enter')).toEqual({
      kind: 'choose',
      outcome: { kind: 'calibrate', deviceClass: 'radio' },
    });
    expect(screen.isOpen).toBe(false);
  });

  it('keeps Tab among the three answers, forwards and backwards', () => {
    const screen = new OnboardingScreen();

    // The question is modal: Tab never reaches the toolbar behind it.
    expect(screen.handleKey('Tab')).toEqual({ kind: 'focus' });
    expect(screen.focusedChoice).toBe('console');
    expect(screen.handleKey('Tab')).toEqual({ kind: 'focus' });
    expect(screen.focusedChoice).toBe('radio');
    expect(screen.handleKey('Tab')).toEqual({ kind: 'focus' });
    expect(screen.focusedChoice).toBe('keyboard');

    expect(screen.handleKey('Tab', true)).toEqual({ kind: 'focus' });
    expect(screen.focusedChoice).toBe('radio');
    expect(screen.handleKey('Tab', true)).toEqual({ kind: 'focus' });
    expect(screen.focusedChoice).toBe('console');
    expect(screen.isOpen).toBe(true);
  });

  it('answers with Enter and with Space, and with neither twice', () => {
    for (const key of ['Enter', ' ']) {
      const screen = new OnboardingScreen();
      screen.focusOn('keyboard');
      expect(screen.handleKey(key)).toEqual({ kind: 'choose', outcome: { kind: 'fly' } });
      expect(screen.isOpen).toBe(false);
      expect(screen.handleKey(key)).toBeUndefined();
    }
  });

  it('is inert for the keys that are a flight’s, and gives them back once closed', () => {
    const screen = new OnboardingScreen();

    // The arrows are flight keys in the pilot — and while the question is on screen
    // they are the screen's, which is why they never reach the pilot.
    expect(KEY_ACTIONS.ArrowDown).toBeDefined();
    expect(KEY_ACTIONS.ArrowRight).toBeDefined();
    expect(screen.handleKey('ArrowDown')).toEqual({ kind: 'focus' });

    // Every other flight key is the screen's too: reported as inert, so the page
    // drops it instead of handing it to the pilot.
    for (const key of ['KeyW', 'KeyF', 'KeyB', 'KeyR', 'KeyT', 'KeyG', 'KeyM', 'KeyC']) {
      expect([key, screen.handleKey(key)]).toEqual([key, { kind: 'inert' }]);
    }
    expect(screen.isOpen).toBe(true);

    // Closed, the same keys belong to the flight again: the screen reports nothing,
    // so nothing is swallowed.
    expect(screen.choose('keyboard')).toEqual({ kind: 'fly' });
    for (const key of ['KeyW', 'ArrowDown', 'ArrowRight', 'Tab', 'Escape', 'Enter', ' ']) {
      expect([key, screen.handleKey(key)]).toEqual([key, undefined]);
    }
    // And the pilot behind it is still the keyboard's to fly.
    const pilot = new Pilot(RANGER);
    pilot.press('ArrowRight');
    expect(pilot.aileron).toBe(1);
  });
});

describe('the model half touches no DOM and no clock', () => {
  it('keeps the DOM, the clock and the frame queue out of OnboardingScreen', () => {
    for (const banned of [
      /\bdocument\b/,
      /\bwindow\b/,
      /\bHTMLElement\b/,
      /\baddEventListener\b/,
      /\bfocus\(/,
      /\brequestAnimationFrame\b/,
      /\bsetTimeout\b/,
      /\bsetInterval\b/,
      /\bMath\.random\b/,
    ]) {
      expect(MODEL, `OnboardingScreen uses ${String(banned)}`).not.toMatch(banned);
    }
  });

  it('adds no animation frame and no timer to the page', () => {
    // The flight keeps its single animation frame (S4): the question is drawn when
    // something changes and never per frame.
    expect(code(ONBOARDING)).not.toMatch(/requestAnimationFrame|setTimeout|setInterval/);
    expect(code(MAIN)).not.toMatch(/requestAnimationFrame|setTimeout|setInterval/);
  });
});

describe('index.html carries the panel and its three buttons', () => {
  it('declares the panel as a modal dialog that names itself', () => {
    expect(INDEX).toMatch(/<section\s+id="onboarding"\s+hidden/);
    expect(INDEX).toMatch(/role="dialog"/);
    expect(INDEX).toMatch(/aria-modal="true"/);
    expect(INDEX).toMatch(/aria-labelledby="onboarding-title"/);
    expect(INDEX).toMatch(/id="onboarding-title"/);
    // Above the HUD, the legend and the calibration panel: it is the first thing the
    // page says, and it is answered before anything else can be touched.
    expect(INDEX).toMatch(/#onboarding\s*\{[^}]*z-index:\s*[7-9]/);
  });

  it('offers the three answers in the page’s own order, each with a drawing and a word', () => {
    const order = [...PANEL.matchAll(/data-onboarding-choice="([a-z]+)"/g)].map((match) => match[1]);
    expect(order).toEqual([...ONBOARDING_CHOICES]);

    // A drawing per button, inline: no asset file and no dependency.
    expect(PANEL.match(/<svg\b/g) ?? []).toHaveLength(3);
    expect(PANEL).not.toMatch(/<img\b/);
    expect(PANEL).not.toMatch(/src="[^"]*\.(?:svg|png|jpe?g)"/);
    expect(PANEL).not.toMatch(/<script\b/);
    // Icons are decoration: the accessible name is the word under them.
    expect(PANEL.match(/aria-hidden="true"/g) ?? []).toHaveLength(3);

    for (const label of ['Teclado', 'Mando', 'Radio']) {
      expect(PANEL, `the panel no longer says ${label}`).toContain(`>${label}<`);
    }
  });

  it('speaks Spanish, briefly, and says how to leave without choosing', () => {
    expect(PANEL).toMatch(/¿Con qué vas a volar\?/);
    // Every button also says what it is for in one short line, so the choice can be
    // made without reading a paragraph.
    expect(PANEL.match(/class="onboarding__hint"/g)?.length ?? 0).toBeGreaterThanOrEqual(3);
    expect(PANEL).toMatch(/Esc[\s\S]{0,40}teclado/);
  });

  it('keeps a visible focus ring for the button the screen is on', () => {
    expect(INDEX).toMatch(/#onboarding \.onboarding__choice:focus-visible\s*\{[^}]*outline:/);
    expect(INDEX).toMatch(/#onboarding \.onboarding__choice--focused\s*\{[^}]*outline:/);
    // The big buttons are the panel's own: no font, border or colour is invented by
    // the browser's default stylesheet.
    expect(INDEX).toMatch(/#onboarding \.onboarding__choice\s*\{[^}]*background:/);
  });

  it('adds no listener of its own to the page', () => {
    // The page still has exactly one keyboard listener, and it is `main.ts`'s.
    expect(INDEX.match(/addEventListener\('keydown'/g) ?? []).toHaveLength(0);
    expect(INDEX).not.toMatch(/addEventListener\('focus'/);
    expect(MAIN.match(/addEventListener\('keydown'/g) ?? []).toHaveLength(1);
  });
});

describe('the page wires the question once, and answers it', () => {
  it('builds the screen and its panel, and gives each answer its own effect', () => {
    expect(MAIN).toMatch(/const onboarding = new OnboardingScreen\(\)/);
    expect(MAIN).toMatch(/new OnboardingOverlay\(\s*menuElement\('#onboarding'\)/);
    // The third layer is the page's: the key legend for the keyboard, the calibration
    // panel for a device, and nothing else for either.
    expect(MAIN).toMatch(/answered\(outcome,/);
    expect(MAIN).toMatch(/revealKeys:\s*\(\)\s*=>\s*menus\.set\('controls', true\)/);
    expect(MAIN).toMatch(
      /calibrate:\s*\(kind\)\s*=>\s*panel\.openWith\(kind, readGamepads\(host\.gamepads\)\)/,
    );
  });

  it('asks the question before the pilot, so a flight key cannot steer behind it', () => {
    const start = MAIN.indexOf("addEventListener('keydown'");
    expect(start, 'main.ts has no keydown listener').toBeGreaterThan(0);
    const keyboard = MAIN.slice(start, MAIN.indexOf("addEventListener('keyup'", start));

    const question = keyboard.indexOf('onboardingPanel.handleKey(');
    const press = keyboard.indexOf('pilot.press(');
    expect(question, 'main.ts never consults the device choice').toBeGreaterThan(0);
    expect(press).toBeGreaterThan(0);
    expect(question).toBeLessThan(press);
    // The key it took is not passed on: between the question and the stick there is a
    // `return`, so the pilot never receives it.
    expect(keyboard.slice(question, press)).toMatch(/return;/);
  });

  it('opens the calibration screen from the choice without a new key or a new path', () => {
    // The overlay's own `openWith` is the same `open` the `I` key calls, with the
    // class handed in — one panel, one registration path.
    expect(CALIBRATION).toMatch(/openWith\(kind: DeviceClass, pads/);
    expect(CALIBRATION).toMatch(/this\.screen\.open\(pads, kind\)/);
    // The two ways into the panel the page already had — its toolbar button and `I` —
    // are untouched, and the choice adds a method rather than a third caller of `toggle`.
    expect(MAIN.match(/panel\.toggle\(/g) ?? []).toHaveLength(2);
    expect(MAIN.match(/panel\.openWith\(/g) ?? []).toHaveLength(1);
  });
});

/** What one answer is expected to become, written out rather than derived. */
function expectedOutcome(choice: OnboardingChoice): OnboardingOutcome {
  switch (choice) {
    case 'keyboard':
      return { kind: 'fly' };
    case 'console':
      return { kind: 'calibrate', deviceClass: 'console' };
    case 'radio':
      return { kind: 'calibrate', deviceClass: 'radio' };
  }
}
