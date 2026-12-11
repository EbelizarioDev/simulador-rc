/**
 * `npm run dev`: the wiring of the 3D viewer, in the browser.
 *
 * The core's step is driven by `FixedStepClock`, the stick comes from the
 * keyboard, the model is placed from the state the core returned, and the HUD
 * reads the same state. There is exactly one physics path here —
 * `flight.stepOnce()` — and it is called once per whole fixed step of real time,
 * so the viewer can never outrun the clock or integrate twice.
 *
 * **Why the real time is injected.** `tests/unit/simulation.test.ts` walks every
 * `.ts` file under `src/` and fails if one reads a clock: the flight core, the
 * telemetry and the replay are all supposed to be importable, testable and
 * reproducible without one. That rule is the reason `src/` is trustworthy, so this
 * file does not bend it — it receives `now()` and `scheduleFrame()` from the host
 * page (`index.html`), which is the only place in the program that knows what time
 * it is. Everything below is a function of the seconds the host hands in.
 *
 * Nothing here, and nothing in `src/render/`, changes the model. If the model is
 * wrong the honest answer is to calibrate it, not to lean on the stick in the
 * renderer: the takeoff rotation is the known MISS of
 * `docs/calibration/ranger-v2-1220.md` §7.8 and is shown as it is.
 *
 * Keys are the terminal demo's (`W`/`S` throttle, arrows for elevator and aileron,
 * `A`/`D` rudder and nose wheel, `F` flaps, `B` brakes, `G` wind, `R` reset) plus
 * `C` for the camera cycle, `M` for the aircraft and `P` for the frame-time
 * sampler. `F` steps the flap lever one
 * declared setting per press, and on the Ranger — which has no flaps — it does
 * nothing at all. `M` swaps the airframe for the next one in the registry: the
 * flight goes back to the strip at rest with the new one, the model is rebuilt from
 * its dimensions, and the flap lever re-reads its stops. What the browser adds is
 * the release: `keyup` springs a stick back to centre, which is why `input.ts` owns
 * a discrete, spring-loaded stick and the elevator's sign. Key repeats are dropped:
 * the throttle lever's ramp already covers a held key, counting the browser's
 * repeats as well would double it, a repeated `F` would skip a flap setting, and a
 * repeated `M` would cycle past the aircraft the owner wanted.
 *
 * **The sound is the same state, one graph away.** `src/app/audio.ts` is handed this
 * file's per-frame airspeed and lever and turns them into motor, propeller and wind
 * levels; it is unlocked from the two gestures the page already hears, because a
 * browser will not start audio without one, and it is silenced on `R` and retuned on
 * `M` beside the flight and the model. Nothing here computes a frequency or a level:
 * the derivations are in `src/core/audio.ts` and the shaft rate is the propeller's
 * own (`propellerRevolutionsPerSecond` in `src/render/airframe.ts`), so the picture
 * and the sound cannot drift.
 *
 * **The wind is heard from wherever the camera is listening.** Once the frame has
 * rendered — which is the call that places the camera — this file asks the rig how
 * far that view's listener sits from the model (`CameraRig.listenerDistanceTo`) and
 * hands that one number to the sound, so the following view keeps the wind the owner
 * accepts, the cockpit is at the model and hears all of it, and the
 * lateral/ground-observer view is the quieter one. There is no view name in the audio
 * path and no per-view gain here: a camera change is a different distance, and the
 * rig's existing envelope smooths it. It costs one `Vector3` distance per frame and
 * no DOM work.
 *
 * The mouse belongs to the `free` camera and to nothing else: left-drag orbits,
 * the wheel changes the distance, right-drag pans the focus. The handlers live
 * here, beside the keyboard, because `src/render/cameras.ts` is pure arithmetic —
 * it is handed pixel and notch deltas and never sees an event. The keyboard keeps
 * flying the aircraft in every view, including this one: the mouse chooses where to
 * look, never what the model does.
 *
 * **A radio or a console controller flies beside the keyboard.** The browser's own
 * `navigator.getGamepads` is not called here: the host page hands this function in
 * as `gamepads()`, the same way it hands in `now()` and `scheduleFrame`, so `src/`
 * never touches a browser global for it. It is asked **once per animation frame**,
 * before the fixed steps, and every step of that frame then reads that same
 * snapshot: a frame of flight cannot be split across two device states, and the
 * console's virtual ratchet advances by `FIXED_STEP_SECONDS` per physics step rather
 * than by the frame's duration. `readGamepads` turns a missing callback, a browser
 * without the API and a refused request (`SecurityError`) into the same thing: no
 * device. The keyboard arbitration lives in `Pilot` (`src/app/input.ts`), the device
 * adapters in `src/io/gamepad.ts`, and the only devices read are the ones a supplied
 * profile names — there is no universal controller mapping here.
 *
 * **A device that goes mid-flight is a failsafe, and the HUD says so** (S7). The
 * pilot sees it on the next poll — one frame, no debounce — centres the sticks,
 * closes the lever and clears the keys that were holding channels, and holds one
 * announcement naming the device. That text is handed to the HUD rows below on every
 * tick until `R` or `M` clears it: the announcement outlives a reattach, so it cannot
 * slip between two 25 Hz updates, and it needs no panel, no overlay and no clock of
 * its own. Nothing here computes any of it — the failsafe is the pilot's and the row
 * is the HUD's.
 *
 * **`P` measures, and this file only wires it.** S7's 60 fps at 1080p is a
 * measurement of a browser drawing this scene on the owner's machine, and no test
 * in this repository can take it: `tools/fit` shades on the CPU and knows nothing
 * of a display or a GPU. `P` therefore starts the sampler in
 * `src/app/perf.ts` — a declared 8 s protocol, real frame intervals, nearest-rank
 * percentiles — and the three rows it reports are appended to the rows the HUD
 * already builds, at the HUD's own 25 Hz, so the page gains no panel and the
 * sampling path gains no DOM work. The time it measures is the `now()` this frame
 * already read from the host, never the clamped `elapsed` the physics is given: a
 * 400 ms stall is a stall here, not a 250 ms frame.
 *
 * The measurement is cancelled by anything that changes what is being drawn — a
 * window resize, `M`, or `R` — and a completed result is not: it stays on screen,
 * labelled with the aircraft it measured, until the next `P`.
 *
 * **`I` calibrates the device that is plugged in, and the page keeps flying while it
 * does** (S4). The panel is `src/app/calibration.ts`: it guides the owner through the
 * device class, each channel's raw axis index, its inversion and its captured
 * endpoints, then hands a validated registration to the pilot — through the same
 * keyboard/device arbitration the page already shares, so the device starts flying on
 * the next frame. It is fed at the HUD's existing 25 Hz from the same host gamepads
 * the flight polls, so it adds no animation frame, no clock and no poll of its own; it
 * never pauses the loop, the HUD or the disconnect failsafe; and it writes nothing to
 * storage. A calibration lives in this page's memory for as long as the page is open,
 * and `Cancel` puts the previous registration back.
 *
 * **The free flight explains itself on the HUD** (M8, S5). At 4 Hz — a tenth of the HUD's cadence —
 * the five diagnosis rules read the flight's own five-second buffer and whatever fired becomes a
 * flagged row, at most three, earliest cause first. It is a reading of the recording and nothing
 * more: no timer of its own, no clock it reads (the host's `now` orders the evaluations as it orders
 * the HUD), and nothing the pilot has to dismiss. A graded lesson attempt gets no such rows — its
 * debrief owns the explanation — so the HUD never talks over the lesson the pilot is flying.
 *
 * **The lesson progress outlives the page** (M9, T3). One `ProgressKeeper` owns the page's record
 * and the store `createProgressStore()` picked: IndexedDB when the browser allows it, memory with a
 * notice when it does not. Its load is started here and the arc is hydrated when it resolves — a
 * pass stored by an earlier page opens the next lesson before anything is flown — and the lesson
 * session reports every finished, graded attempt to it (pass or fail, with the revision it was
 * graded under), which it folds into the record and writes. Nothing about it can stop the flight:
 * the load, the saves and their failures happen behind the loop, and what the pilot needs to know
 * arrives as one flagged `Progreso` row in the HUD. What is stored is the lessons and their best
 * attempts, never the aircraft, the configuration, the camera or the wind the page is flying.
 *
 * **The lesson menu shows that record** (M9 T4). The list is handed `keeper.progress` and the
 * summary element above it, and it is redrawn when the load resolves and once the record holds a
 * finished attempt — through the same `renderLesson` the session's `changed` already uses, so the
 * menu gains no timer and no second path. The flight never waits for the redraw or the write.
 *
 * **The record travels as a file** (M9 T5). `Exportar progreso` serializes the same record and
 * downloads it through a `Blob` and an anchor; `Importar progreso` reads a chosen file with the
 * strict parser and, after an in-page confirmation naming both sides, replaces the record through
 * the keeper and the arc through `LessonArc.replace`. The date in the file name is the host page's
 * (`dateStamp`), never a clock this file reads, and no import touches anything until the pilot
 * presses `Reemplazar`. Importing is refused while an attempt is running.
 */

import { FIXED_STEP_SECONDS } from '../core/simulation';
import { aircraftById, defaultAircraft, nextAircraft, type AircraftEntry } from '../data/aircraft/registry';
import { readGamepads, type GamepadRegistration, type GamepadSource } from '../io/gamepad';
import { Viewer } from '../render/viewer';
import { AudioRig, browserAudioContext } from './audio';
import {
  CALIBRATION_KEY,
  CalibrationOverlay,
  CalibrationScreen,
  adoptedPilot,
} from './calibration';
import { DEFAULT_SELECTOR_STATE, SelectorPanel } from './selector';
import { AppFlight, STRIP_HEADING_RAD } from './flight';
import { lessonFlightHost } from './lesson-flight';
import { LessonList } from './lesson-menu';
import { LessonSession, lockedDuringAttempt } from './lesson-session';
import { HudOverlay, diagnosisRows, flightStatusRow, hudRows, progressRow } from './hud';
import { ProgressKeeper } from './progress-keeper';
import { ProgressPanel } from './progress-panel';
import { Menus } from './menus';
import { OnboardingOverlay, OnboardingScreen, answered } from './onboarding';
import { AIRCRAFT_KEY, CAMERA_KEY, Pilot } from './input';
import { FixedStepClock } from './loop';
import { FrameSampler, PERF_KEY, perfRows } from './perf';
import { diagnose } from '../diagnosis/engine';
import type { Finding } from '../diagnosis/types';
import { createProgressStore, passedLessonIds } from '../persistence';

/** How often the HUD is rewritten: 25 Hz, the terminal demo's display rate. */
export const HUD_RATE_HZ = 25;

const HUD_PERIOD_MS = 1000 / HUD_RATE_HZ;
const RESTART_NOTICE_MS = 2000;

/**
 * How often the free-flight diagnosis is evaluated: 4 Hz. Its input is a five-second buffer, so
 * four readings a second is far more than the buffer can change its mind; the HUD's own 25 Hz would
 * re-evaluate five rules over five hundred frames six times more often for the same rows.
 */
export const DIAGNOSIS_RATE_HZ = 4;

const DIAGNOSIS_PERIOD_MS = 1000 / DIAGNOSIS_RATE_HZ;

/** The most real time one frame may hand the model, seconds. */
const MAX_FRAME_SECONDS = 0.25;

/** No mouse button is dragging the free camera. */
const NO_DRAG = -1;

/** A wheel notch's `deltaY` where the browser reports pixels. */
const WHEEL_NOTCH_PIXELS = 100;

/** One wheel line in pixels, where the browser reports lines instead. */
const WHEEL_LINE_PIXELS = 33;

/**
 * The devices this page can read: a browser pad `id`, its class and the profile its
 * owner calibrated for it.
 *
 * It is **empty on purpose**, and it stays the page's starting point. No universal
 * controller mapping is inferred here from `Gamepad.mapping`, from an axis index or
 * from a model's reputation: a device's endpoints, inversion and axis assignment are
 * calibration data, and the only thing that produces them is the owner moving his own
 * sticks on the panel `I` opens (`src/app/calibration.ts`). Until he does, this page
 * reads no pad at all and the keyboard flies; once he does, the registration he
 * applied replaces this list for the rest of the session and is never written down.
 */
const GAMEPAD_PROFILES: readonly GamepadRegistration[] = [];

/**
 * The host page's half of the viewer: the clock, the frame queue, the pads and the date.
 *
 * `now()` is monotonic real time in milliseconds; `scheduleFrame` asks for the
 * next animation frame and calls back with nothing, so the loop asks `now()` again
 * and there is only ever one source of time. `gamepads` is the browser's own
 * `navigator.getGamepads`, handed in rather than reached for, and called with no
 * receiver; a host without pads omits it, which is a page with no device.
 * `dateStamp()` is the date `AAAA-MM-DD` that names an exported progress file (M9,
 * T5). It is a function of the same clock this file is forbidden to read, so the
 * only place a date is taken is the host page; `src/` never asks what day it is.
 */
export interface FrameHost {
  now(): number;
  scheduleFrame(callback: () => void): void;
  gamepads?: GamepadSource;
  dateStamp(): string;
}

function showError(element: HTMLElement, message: string): void {
  element.textContent = message;
  element.style.display = 'block';
}

/** Mount the viewer on the page and start the loop. */
export function startViewer(host: FrameHost): void {
  const canvas = document.querySelector<HTMLCanvasElement>('#view');
  const hudElement = document.querySelector<HTMLElement>('#hud');
  const errorElement = document.querySelector<HTMLElement>('#error');
  const calibrationElement = document.querySelector<HTMLElement>('#calibration');
  if (canvas === null || hudElement === null || errorElement === null) {
    throw new Error('index.html is missing #view, #hud or #error');
  }
  if (calibrationElement === null) {
    throw new Error('index.html is missing #calibration');
  }

  // The airframe the page opens on, and the one it is flying: the outermost edge's
  // choice, made once here and handed down to the flight, the keyboard, the model
  // and the HUD. Nothing below reads a default of its own.
  let selected: AircraftEntry = defaultAircraft();
  const flight = new AppFlight(false, selected.aircraft);
  // The device registrations the page flies. Session-only by design: a calibration
  // is a value in this closure, replaced by the next one and forgotten with the page.
  let registration: GamepadRegistration | undefined;
  let pilot = new Pilot(selected.aircraft, GAMEPAD_PROFILES);
  const menuElement = (id: string): HTMLElement => {
    const found = document.querySelector<HTMLElement>(id);
    if (found === null) {
      throw new Error(`index.html is missing ${id}`);
    }
    return found;
  };
  const hud = new HudOverlay(hudElement, {
    instruments: menuElement('#hud-instruments'),
    aircraft: menuElement('#hud-aircraft'),
  });
  const perf = new FrameSampler();

  // The page's progress (M9, T3): one keeper owning the live record and the store it is written
  // through. The store is the one this browser gives us — IndexedDB when it allows it, memory with a
  // notice when it does not (S7) — and it is picked here, where the page wires everything else. The
  // keeper is created before anything can record, and its load is started once the menu knows its
  // arc (below), so a stored pass can open a lesson before the page has flown anything.
  const keeper = new ProgressKeeper({ storage: createProgressStore() });

  // The calibration guide, and the one seam it owns into the flight: `adopt` puts a
  // validated registration on the pilot that flies from now on, carrying the state
  // the previous one had so a calibration is never a reset.
  const calibration = new CalibrationScreen({
    current: () => registration,
    adopt: (next) => {
      registration = next;
      pilot = adoptedPilot(pilot, flight.aircraft, next);
    },
  });

  let viewer: Viewer;
  try {
    viewer = new Viewer(canvas, flight.aircraft, () => flight.atmosphere);
  } catch (error) {
    showError(
      errorElement,
      'No WebGL context.\n\n' +
        'The 3D viewer needs WebGL, which this browser or this machine did not give\n' +
        'it. The flight model itself does not: `npm run demo` flies the same aircraft\n' +
        'without impact damage in a terminal.\n\n' +
        String(error),
    );
    return;
  }

  const panel = new CalibrationOverlay(calibrationElement, calibration);

  // The toolbar: the instruments, the aircraft selector and the key legend each sit
  // behind a button. The input menu is the calibration panel, which `I` and `Esc`
  // also open and close, so its button follows `calibration.isOpen` on every tick.
  const menus = new Menus(
    menuElement('#toolbar'),
    {
      instruments: menuElement('#menu-instruments'),
      aircraft: menuElement('#menu-aircraft'),
      controls: menuElement('#legend'),
      lesson: menuElement('#menu-lesson'),
    },
    (name) => {
      if (name === 'input') {
        panel.toggle(readGamepads(host.gamepads));
      }
    },
  );

  // The device choice (M10, T2; S3/S4): the page opens on one question and three big
  // buttons, so a newcomer knows which way in before he has read anything. It is a screen
  // in its own right (`src/app/onboarding.ts`) — the model owns the choices, the focus and
  // the keys, the overlay owns the DOM, and `answered` is the only thing that reaches the
  // page — and nothing is stored: the question is asked again on every page load. The page
  // behind it is already the default configuration in free flight.
  const onboarding = new OnboardingScreen();
  const onboardingPanel = new OnboardingOverlay(
    menuElement('#onboarding'),
    onboarding,
    (outcome) =>
      answered(outcome, {
        // "Teclado" changes nothing about the flight: it only puts the key legend on
        // screen, because the pilot is about to use it.
        revealKeys: () => menus.set('controls', true),
        // "Mando" and "Radio" are the calibration panel with that class already chosen:
        // a device still has to be measured, and the answer says what kind of device it is.
        calibrate: (kind) => panel.openWith(kind, readGamepads(host.gamepads)),
      }),
  );

  const resize = (): void => {
    viewer.resize(window.innerWidth, window.innerHeight);
    // The frame size just changed under a run in flight: its numbers would be a
    // mixture of two sizes, so the run is dropped rather than averaged across them.
    perf.cancel('resize');
  };
  window.addEventListener('resize', resize);
  resize();

  // The sound, built for the airframe the page opened on and started by the first
  // real gesture. A page without Web Audio gets a rig that reports itself
  // unavailable and does nothing at all; the flight is not affected either way.
  const audio = new AudioRig(selected.aircraft, { createContext: browserAudioContext });

  window.addEventListener('pointerdown', () => {
    audio.unlock();
  });

  // One seam for every airframe change, whether the owner clicked the selector or
  // pressed `M`: the flight (back on the strip, at rest, with the new airframe), the
  // keyboard (the flap stops are the new airframe's), the model (rebuilt from the new
  // dimensions) and the sound (the new airframe's own rpm and blade count, from
  // silence) are all told, and a measurement in flight is dropped — it would be
  // measuring the other model's frames and labelled with the one that just left.
  // A completed result is left alone: it keeps the label of what it measured.
  const selectorElement = document.querySelector<HTMLElement>('#selector');
  if (selectorElement === null) {
    throw new Error('index.html is missing #selector');
  }
  let restartNoticeUntil = 0;
  const selector: SelectorPanel = new SelectorPanel(
    selectorElement,
    DEFAULT_SELECTOR_STATE,
    (state, aircraft) => {
      selected = aircraftById(state.aircraftId);
      flight.selectAircraft(aircraft);
      restartNoticeUntil = 0;
      pilot.useAircraft(aircraft);
      pilot.centre();
      viewer.setAircraft(aircraft);
      audio.setAircraft(aircraft);
      perf.cancel('aircraft');
    },
  );

  const setWind = (on: boolean): void => {
    pilot.windOn = on;
    flight.setWind(on);
  };
  const lessonTitle = menuElement('#lesson-title');
  const lessonSummary = menuElement('#lesson-summary');
  const lessonLines = menuElement('#lesson-lines');
  const lessonStart = menuElement('#lesson-start');
  const lessonFinish = menuElement('#lesson-finish');
  const lessonAbort = menuElement('#lesson-abort');
  const lessonBrief = menuElement('#lesson-brief');
  const renderLesson = (): void => {
    lessonTitle.textContent = lesson.selectedLesson?.title ?? 'Práctica libre';
    lessonLines.replaceChildren(...lesson.lines.map((text) => {
      const line = document.createElement('div');
      line.textContent = text;
      return line;
    }));
    lessonStart.hidden = lesson.active || lesson.hasReport || lesson.selectedLesson === undefined;
    lessonFinish.hidden = !lesson.active;
    lessonAbort.hidden = !lesson.active;
    lessonBrief.hidden = !lesson.hasReport;
    lessonList.render();
  };
  // The arc and its session-only pass state live in `lesson` (a `LessonArc` inside); the flight
  // wiring enters every lesson in the default configuration (S2) and gives practice back after it.
  const lesson: LessonSession = new LessonSession({
    ...lessonFlightHost({
      flight,
      selector,
      aircraftId: () => selected.id,
      setWind,
      // The lesson host places the aircraft and the keyboard together: the pilot owns the throttle on
      // every step, so a cruise start is a lever position the pilot holds too.
      setThrottle: (position) => pilot.setThrottle(position),
      cameras: () => viewer.cameras,
      changed: () => {
        renderLesson();
        menus.set('lesson', true); // Reveal an automatic crash/invalid-attempt debrief too.
      },
    }),
    // A finished, graded attempt becomes progress (M9, T3). It is deliberately not awaited by the
    // flight: the write happens behind it, and a failing save is the keeper's notice, not the
    // pilot's. The menu is redrawn once the record holds the attempt (T4), through the same
    // `renderLesson` the session's `changed` uses, so there is no timer and no second draw path.
    record: (lessonId, summary) => {
      void keeper.record(lessonId, summary).then(renderLesson);
    },
  });
  const lessonList = new LessonList(menuElement('#lesson-list'), lesson, {
    progress: () => keeper.progress,
    summary: lessonSummary,
  });
  // The export and the import (M9, T5): the two buttons, the page's file input and the in-page
  // confirmation that stands in for `window.confirm`. The date in the exported file's name comes
  // from the host page; the panel replaces the record through the keeper and the passes through
  // the arc, then asks for the redraw the menu already has. Nothing here decides what a file
  // means: `progress-transfer.ts` is the strict reading and `progress-panel.ts` is the DOM.
  const progressPanel = new ProgressPanel(
    {
      exportButton: menuElement('#progress-export'),
      importButton: menuElement('#progress-import'),
      fileInput: menuElement('#progress-file') as HTMLInputElement,
      status: menuElement('#progress-status'),
      confirm: {
        root: menuElement('#progress-confirm'),
        current: menuElement('#progress-confirm-current'),
        file: menuElement('#progress-confirm-file'),
        warning: menuElement('#progress-confirm-warning'),
        replace: menuElement('#progress-replace'),
        cancel: menuElement('#progress-cancel'),
        exportFirst: menuElement('#progress-export-first'),
      },
    },
    {
      keeper,
      session: lesson,
      changed: renderLesson,
      dateStamp: () => host.dateStamp(),
    },
  );
  for (const [button, action] of [
    [lessonStart, () => lesson.start()],
    [lessonFinish, () => lesson.finish()],
    [lessonAbort, () => lesson.abort()],
    [lessonBrief, () => lesson.brief()],
  ] as const) {
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', () => { button.blur(); action(); });
  }
  renderLesson();

  // The stored progress arrives after the page is already flying: IndexedDB is asynchronous, and the
  // page must not wait on it. When it resolves, the arc is hydrated with the passes the record holds
  // and the menu is redrawn, so a pass stored by an earlier page opens the next lesson without a
  // flight; until then the menu shows the arc as it is. A load that failed changes nothing here —
  // the keeper is session-only and the notice it produces is drawn by the HUD.
  void keeper.load().then(() => {
    lesson.arc.restore(passedLessonIds(keeper.progress));
    renderLesson();
  });

  window.addEventListener('keydown', (event) => {
    // Before the repeat check, because a held key is still a gesture and this is
    // idempotent: the graph is built once and only a suspended context resumes.
    audio.unlock();
    if (event.repeat) {
      return;
    }
    // The device choice answers first while it is on screen (M10, T2): the arrows walk its
    // three buttons, Enter, Space and Escape answer it, and every other key is reported as
    // inert — the panel owns the keyboard, so a flight key cannot also move a surface
    // behind it. Once it is closed it reports nothing and the keys are the flight's again,
    // unaltered.
    if (onboardingPanel.handleKey(event.key, event.shiftKey)) {
      if (
        event.key.startsWith('Arrow') ||
        event.key === ' ' ||
        event.key === 'Enter' ||
        event.key === 'Tab'
      ) {
        event.preventDefault();
      }
      return;
    }
    // `Esc` closes the import confirmation and changes nothing (M9, T5). With no confirmation open
    // it falls through to the flight exactly as before.
    if (progressPanel.handleKey(event.code)) {
      event.preventDefault();
      return;
    }
    if (lesson.active && lockedDuringAttempt(event.code)) {
      return;
    }
    if (event.code === CAMERA_KEY) {
      viewer.cycleCamera();
      return;
    }
    if (event.code === AIRCRAFT_KEY) {
      // The next model in the registry, chosen through the selector panel so the
      // panel, the flight and the HUD can never disagree about what is flown.
      selector.chooseAircraft(nextAircraft(selected).id);
      return;
    }
    if (event.code === PERF_KEY) {
      // P is not a flight control — it is not in `KEY_ACTIONS` and the pilot never
      // sees it — so it is handled here, before the stick is handed anything.
      perf.start(host.now(), selected.label, {
        cssWidth: window.innerWidth,
        cssHeight: window.innerHeight,
        bufferWidth: canvas.width,
        bufferHeight: canvas.height,
      });
      return;
    }
    if (event.code === CALIBRATION_KEY) {
      // `I` is not a flight control either: it opens or closes the calibration panel
      // and the pilot never sees the key. The panel is opened on the pads the flight
      // is about to poll, so its first paint already names the device.
      panel.toggle(readGamepads(host.gamepads));
      return;
    }
    pilot.press(event.code);
    if (pilot.windOn !== flight.windOn) {
      flight.setWind(pilot.windOn);
    }
    // Arrow keys scroll the page otherwise, and a flying page is not a document.
    if (event.code.startsWith('Arrow') || event.code === 'Space') {
      event.preventDefault();
    }
  });
  window.addEventListener('keyup', (event) => {
    pilot.release(event.code);
  });

  // --- the free camera's mouse ------------------------------------------------
  // Left button orbits, right button pans, the wheel zooms. Every gesture is
  // reported as a delta in pixels (the wheel as notches), which is all that
  // `CameraRig` knows how to take.
  let dragButton = NO_DRAG;
  let lastX = 0;
  let lastY = 0;

  canvas.addEventListener('mousedown', (event) => {
    if (viewer.cameras.mode !== 'free' || (event.button !== 0 && event.button !== 2)) {
      return;
    }
    dragButton = event.button;
    lastX = event.clientX;
    lastY = event.clientY;
    // No text selection from the left button, no menu from the right.
    event.preventDefault();
  });

  canvas.addEventListener('mousemove', (event) => {
    if (dragButton === NO_DRAG) {
      return;
    }
    if (viewer.cameras.mode !== 'free') {
      // `C` mid-drag: drop the gesture rather than hand it to another view.
      dragButton = NO_DRAG;
      return;
    }
    const deltaX = event.clientX - lastX;
    const deltaY = event.clientY - lastY;
    lastX = event.clientX;
    lastY = event.clientY;
    if (dragButton === 0) {
      viewer.cameras.orbitDrag(deltaX, deltaY);
    } else {
      // The pan scale is derived from the viewport height the camera's aspect uses.
      viewer.cameras.orbitPan(deltaX, deltaY, window.innerHeight);
    }
    event.preventDefault();
  });

  window.addEventListener('mouseup', (event) => {
    if (event.button === dragButton) {
      dragButton = NO_DRAG;
    }
  });

  canvas.addEventListener(
    'wheel',
    (event) => {
      if (viewer.cameras.mode !== 'free') {
        return;
      }
      // A flying page must not scroll under the model.
      event.preventDefault();
      const pixels =
        event.deltaMode === event.DOM_DELTA_LINE
          ? event.deltaY * WHEEL_LINE_PIXELS
          : event.deltaMode === event.DOM_DELTA_PAGE
            ? event.deltaY * window.innerHeight
            : event.deltaY;
      // The wheel's forward roll comes towards the focus, one notch at a time.
      viewer.cameras.orbitZoom(-pixels / WHEEL_NOTCH_PIXELS);
    },
    // Without this, Chrome treats a wheel listener on a canvas as passive and
    // `preventDefault` is a no-op.
    { passive: false },
  );

  canvas.addEventListener('contextmenu', (event) => {
    // The right button is the pan gesture; the menu would steal the drag.
    event.preventDefault();
  });

  const clock = new FixedStepClock();
  let previous = host.now();
  let lastHud = Number.NEGATIVE_INFINITY;
  let lastDiagnosis = Number.NEGATIVE_INFINITY;
  // The findings of the last evaluation, kept between HUD ticks so the rows do not change
  // between two readings of a buffer that has not moved.
  let diagnosis: readonly Finding[] = [];

  const frame = (): void => {
    const now = host.now();
    const elapsed = (now - previous) / 1000;
    previous = now;

    // The sampler is fed the timestamp this frame already read, before the frame
    // does any work: it measures the interval between consecutive frames, not the
    // clamped `elapsed` the physics is handed.
    perf.sample(now);

    // One snapshot of the pads per frame, adopted before the fixed steps: every step
    // below reads this same one, so the device cannot change halfway through a
    // frame's worth of physics. Polling here rather than inside the step is what
    // keeps a console's ratchet on the physics clock instead of the frame rate.
    pilot.pollGamepads(readGamepads(host.gamepads));

    clock.advance(elapsed, () => {
      if (flight.crashed) return;
      pilot.tick(FIXED_STEP_SECONDS);
      flight.controls = pilot.controls();
      flight.brakes = pilot.brakes;
      flight.stepOnce();
      if (flight.crashed) audio.reset();
      lesson.observe();
    });

    if (pilot.takeReset()) {
      if (!lesson.active) {
        flight.reset();
        restartNoticeUntil = now + RESTART_NOTICE_MS;
        pilot.centre();
        // `R` is not a transient: the flight is back on the strip at rest, so the
        // sound is at rest on this frame rather than spooling down over eighty ms.
        audio.reset();
        // And a measurement in flight is measuring a flight that no longer exists.
        perf.cancel('reset');
      }
    }
    if (pilot.windOn !== flight.windOn) {
      flight.setWind(pilot.windOn);
    }

    // One reading per frame, shared by the sound and the HUD: the airspeed the
    // owner hears is the airspeed the instruments show, derived once.
    const readings = flight.readings();

    // The model is placed from the core's state every frame; real time only drives
    // the propeller and the wheels, so it is clamped as the physics clock clamps it.
    viewer.render(
      flight.state,
      Math.min(Math.max(elapsed, 0), MAX_FRAME_SECONDS),
      flight.controls,
      flight.damage,
    );

    // With the propeller gone only the wind remains. Otherwise use the pilot's
    // lever and the air-relative speed above. The adapter clamps a stalled frame itself.
    //
    // Its loudness follows the listener too, and the listener is the point the
    // render above has just attributed to this view — so the distance is read
    // *after* it, and read once into a named number. It changes no input of the
    // flight: it is a measurement of where the picture is seen from.
    const listenerDistance = viewer.cameras.listenerDistanceTo(flight.state);
    if (!flight.crashed) {
      audio.update(flight.propellerLost ? 0 : flight.controls.throttle, readings.airspeed, listenerDistance, elapsed);
    }

    if (now - lastHud >= HUD_PERIOD_MS) {
      lastHud = now;
      // The diagnosis runs on the flight's own five-second buffer at 4 Hz — never per animation
      // frame and never on a clock of its own — and only in free flight: during a graded attempt
      // the debrief owns the explanations, and a lesson's rules are the ones it declares. A row
      // needs no timer to expire: it is gone as soon as its cause leaves the buffer.
      if (lesson.active) {
        // The debrief owns the explanation during a graded attempt, and clearing here rather than
        // at the next evaluation means an attempt never opens under a stale free-flight row.
        if (diagnosis.length > 0) diagnosis = [];
      } else if (now - lastDiagnosis >= DIAGNOSIS_PERIOD_MS) {
        lastDiagnosis = now;
        diagnosis = diagnose(
          flight.telemetry.frames(),
          { aircraft: flight.aircraft, runwayHeadingRad: STRIP_HEADING_RAD },
        );
      }
      const status = flightStatusRow(flight.crashed, now < restartNoticeUntil, flight.propellerLost);
      hud.update([
        ...(status === undefined ? [] : [status]),
        // What the progress keeper has to say (M9, T3): a browser that keeps nothing, a write that
        // failed, or a stored record this page will not write over. One flagged row when there is
        // something to say, and no row at all otherwise.
        ...progressRow(keeper.notice),
        // What the rules make of the last five seconds, above the instruments because it explains
        // them: flagged rows, at most three, in the order the causes happened.
        ...diagnosisRows(diagnosis),
        // The pilot's disconnect announcement (S7) is a row like any other: the
        // failsafe has already centred the sticks and closed the lever by the time
        // this frame's readings were taken, and the notice stays until `R` or `M`
        // clears it, so a pad that reattaches between two ticks cannot hide it.
        ...hudRows(readings, viewer.cameras.mode, flight.aircraft, pilot.deviceNotice),
        // At most three rows, and none at all until a run, a result or a
        // cancellation exists. At the HUD's cadence, never at frame rate.
        ...perfRows(perf.snapshot()),
      ]);

      // The calibration panel draws from this same frame, at this same cadence, and
      // only while it is open: no animation frame of its own, no second clock, and the
      // host is not asked for pads when there is no panel to show them. It reads the
      // same callback the flight polls, and it can only ever change its own rows — the
      // HUD, the physics and the failsafe above are untouched by it.
      menus.set('input', calibration.isOpen);
      if (calibration.isOpen) {
        calibration.observe(readGamepads(host.gamepads));
        panel.render();
      }
    }

    host.scheduleFrame(frame);
  };

  host.scheduleFrame(frame);
}
