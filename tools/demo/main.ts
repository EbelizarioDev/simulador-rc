/**
 * `npm run demo`: the terminal demo the owner flies to judge the model before
 * there is a renderer.
 *
 * Two modes, one physics path:
 *
 * - **interactive** (the default): raw-mode keyboard, a fixed 250 Hz core step
 *   driven by real time, and a 25 Hz terminal redraw. Nothing here integrates
 *   anything: the loop accumulates elapsed wall time and calls the core's own
 *   `step()` once per 4 ms of simulated time, so the airframe neither outruns the
 *   clock nor quietly drops steps.
 * - **smoke** (`--smoke`): the same `DemoFlight`, the same step, a scripted pilot
 *   instead of a keyboard. It needs no TTY, prints one summary line per simulated
 *   second and exits with a status, so it can be checked by a human or by
 *   `tests/demo.test.ts` without anything hanging.
 *
 * The terminal is restored on `Q`, Ctrl-C, `SIGINT`, `SIGTERM` and on exit:
 * alternate screen left, cursor shown, raw mode off. A crash that bypasses all of
 * that is a bug; the `exit` handler is the last net.
 *
 * `M` picks the aircraft: the next one in `src/data/aircraft/registry.ts`, back on
 * the strip at rest with its own data, gear and physics, and its own flap stops on
 * the `F` lever. It is the same key the browser viewer uses, which is the point —
 * one mnemonic for one decision.
 *
 * How to fly it, and the full key legend, are in `README.md` and in `--help`.
 */

import { FIXED_STEP_SECONDS } from '../../src/core/simulation';
import { defaultAircraft, nextAircraft, type AircraftEntry } from '../../src/data/aircraft/registry';
import { DemoFlight } from './flight';
import { renderScreen } from './hud';
import { KEY_LEGEND, KeyParser, Pilot } from './input';
import { DEFAULT_SMOKE_SECONDS, runSmoke } from './smoke';

const ENTER_ALTERNATE_SCREEN = '\u001b[?1049h';
const LEAVE_ALTERNATE_SCREEN = '\u001b[?1049l';
const HIDE_CURSOR = '\u001b[?25l';
const SHOW_CURSOR = '\u001b[?25h';
const CURSOR_HOME = '\u001b[H';
const CLEAR_BELOW = '\u001b[0J';

/** How often the terminal is redrawn. Never the physics rate: 25 Hz, not 250. */
export const DISPLAY_RATE_HZ = 25;
const DISPLAY_PERIOD_MS = 1000 / DISPLAY_RATE_HZ;

/** How often the loop wakes to pump physics: four milliseconds of real time. */
const PHYSICS_PUMP_MS = 4;

/**
 * The most real time one pump may credit to the simulation. A host that stalls
 * for longer than this — a laptop suspending, a busy CI box — loses simulated
 * time instead of sprinting through a backlog, which is the honest failure: the
 * clock never runs faster than real time, and it never replays minutes of flight
 * into one frame.
 */
const MAX_FRAME_SECONDS = 0.25;

/** The most steps one pump may run, one frame's worth at the fixed step. */
const MAX_STEPS_PER_PUMP = Math.ceil(MAX_FRAME_SECONDS / FIXED_STEP_SECONDS);

/** What the command line asked for. */
export interface DemoOptions {
  readonly smoke: boolean;
  readonly seconds: number;
  readonly wind: boolean;
  readonly help: boolean;
}

const USAGE = `simulador-rc terminal demo

  npm run demo                 fly it: raw-mode keyboard, 250 Hz physics
  npm run demo -- --wind       the same, with the model's wind and seeded gusts
  npm run demo -- --smoke      no TTY needed: scripted takeoff, one line per second
  npm run demo -- --smoke=8    the same script, eight simulated seconds

The strip runs north (heading 360/000) from the origin and the airframe starts at
rest on its wheels. Smoke mode prints one summary line per simulated second and
exits 0, or 1 if the scripted takeoff never leaves the ground.

Keys — hold to ramp a control; release and it stays where you left it:

${KEY_LEGEND.map((line) => `  ${line}`).join('\n')}
`;

/**
 * Read the command line. Unknown arguments are an error rather than a silent
 * ignore: a flag with a typo must not leave the pilot thinking wind is on.
 */
export function parseArgs(argv: readonly string[]): DemoOptions {
  let smoke = false;
  let seconds = DEFAULT_SMOKE_SECONDS;
  let wind = false;
  let help = false;

  for (const argument of argv) {
    if (argument === '--smoke') {
      smoke = true;
      continue;
    }
    if (argument.startsWith('--smoke=')) {
      const value = Number(argument.slice('--smoke='.length));
      if (!Number.isFinite(value) || value <= 0) {
        throw new Error(
          `--smoke needs a positive number of simulated seconds, got "${argument}"`,
        );
      }
      smoke = true;
      seconds = value;
      continue;
    }
    if (argument === '--wind') {
      wind = true;
      continue;
    }
    if (argument === '--help' || argument === '-h') {
      help = true;
      continue;
    }
    throw new Error(`unknown argument "${argument}"`);
  }

  return { smoke, seconds, wind, help };
}

/**
 * Fly it interactively. Returns nothing: the session ends by quitting, and every
 * way out restores the terminal first.
 *
 * `M` moves to the next aircraft in the registry, exactly as it does in the browser
 * viewer: the flight goes back to the strip at rest with the new airframe, and the
 * pilot re-reads the flap stops off it. The selected entry is the demo's own state
 * because the flight holds the airframe, not the id it came from.
 */
function runInteractive(flight: DemoFlight, entry: AircraftEntry): void {
  let selected = entry;
  const pilot = new Pilot(selected.aircraft);
  pilot.windOn = flight.windOn;
  const keys = new KeyParser();
  const stdin = process.stdin;
  const stdout = process.stdout;

  let restored = false;
  let timer: ReturnType<typeof setInterval> | undefined;

  const restore = (): void => {
    if (restored) {
      return;
    }
    restored = true;
    if (timer !== undefined) {
      clearInterval(timer);
    }
    stdout.write(`${LEAVE_ALTERNATE_SCREEN}${SHOW_CURSOR}`);
    if (stdin.isTTY === true && stdin.isRaw) {
      stdin.setRawMode(false);
    }
    stdin.pause();
  };

  const finish = (code: number): void => {
    restore();
    process.exit(code);
  };

  process.on('exit', restore);
  process.on('SIGINT', () => finish(0));
  process.on('SIGTERM', () => finish(0));

  const draw = (): void => {
    stdout.write(`${CURSOR_HOME}${renderScreen(flight, pilot.windOn)}${CLEAR_BELOW}`);
  };

  stdout.write(`${ENTER_ALTERNATE_SCREEN}${HIDE_CURSOR}`);
  stdin.setRawMode(true);
  stdin.setEncoding('utf8');
  stdin.resume();

  stdin.on('data', (chunk: string | Buffer) => {
    const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
    for (const action of keys.push(text)) {
      pilot.apply(action);
      if (action.kind === 'wind') {
        flight.setWind(pilot.windOn);
      }
    }
    if (pilot.takeAircraftSwitch()) {
      selected = nextAircraft(selected);
      flight.selectAircraft(selected.aircraft);
      pilot.useAircraft(selected.aircraft);
      pilot.centre();
    }
    if (pilot.quit) {
      finish(0);
    }
  });

  // Real time in, fixed steps out. The accumulator is the whole of the timing
  // model: whatever real time has arrived, the simulation owes that many 4 ms
  // steps, and it pays them in one place.
  let accumulator = 0;
  let previous = performance.now();
  let lastDraw = 0;
  draw();

  timer = setInterval(() => {
    const now = performance.now();
    const elapsed = Math.min((now - previous) / 1000, MAX_FRAME_SECONDS);
    previous = now;
    accumulator += elapsed;

    let steps = 0;
    while (accumulator >= FIXED_STEP_SECONDS && steps < MAX_STEPS_PER_PUMP) {
      pilot.tick(FIXED_STEP_SECONDS);
      flight.controls = pilot.controls();
      flight.brakes = pilot.brakes;
      flight.stepOnce();
      accumulator -= FIXED_STEP_SECONDS;
      steps += 1;
    }
    // A pump that hit its cap leaves a debt. Drop it rather than collect it:
    // the simulation may lag the wall clock, never lead it.
    if (steps === MAX_STEPS_PER_PUMP) {
      accumulator = 0;
    }

    if (pilot.takeReset()) {
      flight.reset();
      pilot.centre();
    }

    if (now - lastDraw >= DISPLAY_PERIOD_MS) {
      lastDraw = now;
      draw();
    }
  }, PHYSICS_PUMP_MS);
}

function main(argv: readonly string[]): void {
  let options: DemoOptions;
  try {
    options = parseArgs(argv);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}\n\n${USAGE}`);
    process.exitCode = 2;
    return;
  }

  if (options.help) {
    process.stdout.write(`${USAGE}\n`);
    return;
  }

  const flight = new DemoFlight(options.wind, defaultAircraft().aircraft);

  if (options.smoke) {
    const result = runSmoke(flight, options.seconds, (line) => {
      process.stdout.write(`${line}\n`);
    });
    // A clean status means the scripted takeoff actually flew. That is the one
    // thing this mode exists to prove; anything else is worth failing over.
    process.exitCode = result.liftOffSecond === null ? 1 : 0;
    return;
  }

  // The interactive path needs a terminal it can put in raw mode. This is
  // detected, never assumed: no TTY and no `--smoke` is a usage error, not a
  // hang waiting for keys that will never come.
  if (process.stdin.isTTY !== true || process.stdout.isTTY !== true) {
    process.stderr.write(
      'the interactive demo needs a terminal on stdin and stdout.\n' +
        'No TTY here: run the smoke mode instead:\n\n' +
        '  npm run demo -- --smoke\n',
    );
    process.exitCode = 1;
    return;
  }

  runInteractive(flight, defaultAircraft());
}

main(process.argv.slice(2));
