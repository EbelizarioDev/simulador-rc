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
 * `A`/`D` rudder and nose wheel, `B` brakes, `G` wind, `R` reset) plus `C` for the
 * camera cycle. What the browser adds is the release: `keyup` springs a stick back
 * to centre, which is why `input.ts` owns a discrete, spring-loaded stick and the
 * elevator's sign. Key repeats are dropped: the throttle lever's ramp already
 * covers a held key, and counting the browser's repeats as well would double it.
 */

import { FIXED_STEP_SECONDS } from '../core/simulation';
import { Viewer } from '../render/viewer';
import { AppFlight } from './flight';
import { HudOverlay, hudRows } from './hud';
import { CAMERA_KEY, Pilot } from './input';
import { FixedStepClock } from './loop';

/** How often the HUD is rewritten: 25 Hz, the terminal demo's display rate. */
export const HUD_RATE_HZ = 25;

const HUD_PERIOD_MS = 1000 / HUD_RATE_HZ;

/** The most real time one frame may hand the model, seconds. */
const MAX_FRAME_SECONDS = 0.25;

/**
 * The host page's half of the viewer: the clock and the frame queue.
 *
 * `now()` is monotonic real time in milliseconds; `scheduleFrame` asks for the
 * next animation frame and calls back with nothing, so the loop asks `now()` again
 * and there is only ever one source of time.
 */
export interface FrameHost {
  now(): number;
  scheduleFrame(callback: () => void): void;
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
  if (canvas === null || hudElement === null || errorElement === null) {
    throw new Error('index.html is missing #view, #hud or #error');
  }

  const flight = new AppFlight();
  const pilot = new Pilot();
  const hud = new HudOverlay(hudElement);

  let viewer: Viewer;
  try {
    viewer = new Viewer(canvas, flight.aircraft, () => flight.atmosphere);
  } catch (error) {
    showError(
      errorElement,
      'No WebGL context.\n\n' +
        'The 3D viewer needs WebGL, which this browser or this machine did not give\n' +
        'it. The flight model itself does not: `npm run demo` flies the same aircraft\n' +
        'with the same physics in a terminal.\n\n' +
        String(error),
    );
    return;
  }

  const resize = (): void => {
    viewer.resize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', resize);
  resize();

  window.addEventListener('keydown', (event) => {
    if (event.repeat) {
      return;
    }
    if (event.code === CAMERA_KEY) {
      viewer.cycleCamera();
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

  const clock = new FixedStepClock();
  let previous = host.now();
  let lastHud = Number.NEGATIVE_INFINITY;

  const frame = (): void => {
    const now = host.now();
    const elapsed = (now - previous) / 1000;
    previous = now;

    clock.advance(elapsed, () => {
      pilot.tick(FIXED_STEP_SECONDS);
      flight.controls = pilot.controls();
      flight.brakes = pilot.brakes;
      flight.stepOnce();
    });

    if (pilot.takeReset()) {
      flight.reset();
      pilot.centre();
    }
    if (pilot.windOn !== flight.windOn) {
      flight.setWind(pilot.windOn);
    }

    // The model is placed from the core's state every frame; real time only drives
    // the propeller and the wheels, so it is clamped as the physics clock clamps it.
    viewer.render(
      flight.state,
      Math.min(Math.max(elapsed, 0), MAX_FRAME_SECONDS),
      flight.controls,
    );

    if (now - lastHud >= HUD_PERIOD_MS) {
      lastHud = now;
      hud.update(hudRows(flight.readings(), viewer.cameras.mode));
    }

    host.scheduleFrame(frame);
  };

  host.scheduleFrame(frame);
}
