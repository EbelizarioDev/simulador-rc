/**
 * Replay: an input script plus an initial state reproduces a flight.
 *
 * This is `docs/plan.md` §2's determinism rule made executable — "a given
 * initial state plus a given input script must produce the same trajectory every
 * time" — and the M1 acceptance criterion lives here: the same script replayed
 * twice produces identical samples and states. M1 also asked for ten minutes of
 * flight replayed "in under a second"; ten minutes is 150,000 fixed steps, and
 * after T9 the core costs about 2 µs per step, so that replay measures ~0.4 s
 * here — under M1's second, solo or with the whole suite beside it. The cost that
 * dominated a step was the trim solve recomputed inside `aerodynamicMoment`
 * (34.8 µs of 36.7 µs); `trim.ts` now solves it once per airframe, and nothing in
 * a step is cached that a change to the airframe could invalidate, because every
 * airframe is frozen.
 *
 * Two things make a replay reproducible, and neither is an optimisation:
 *
 * - **No variable timestep.** The core's own fixed step is the only step taken;
 *   `steps` is `round(duration / 1/250)`, so a replay is exactly the trajectory
 *   the integrator produces, not a resampled approximation of it.
 * - **No clock and no hidden state.** The script is data, resolved against the
 *   *simulated* time of the state (`FlightState.time`), and the atmosphere is a
 *   function of that same time. Nothing here reads a wall clock; a replay run
 *   today and a replay run tomorrow see the same air and the same sticks.
 *
 * An input takes effect at the first step whose start time is at or after its
 * `atSeconds`, with the shared tolerance from `telemetry.ts` absorbing the
 * drift of an accumulated clock. A frame stamped `t` therefore shows the input
 * that was in effect during the step that produced its state, which is why a
 * change names at `t` first appears in the frame for `t + 10 ms`: the frame for
 * `t` belongs to the step that ended at `t`, which flew the previous input.
 */

import { STILL_AIR, type Atmosphere } from '../core/atmosphere';
import type { Aircraft } from '../core/aircraft';
import { NEUTRAL_CONTROLS, type ControlInputs } from '../core/forces';
import { FIXED_STEP_SECONDS, step, type FlightState } from '../core/simulation';
import {
  TIME_TOLERANCE_SECONDS,
  createTelemetryRecorder,
  type TelemetryFrame,
} from './telemetry';

/** One instruction: the stick from this simulated instant on. */
export interface InputScriptEntry {
  /** Simulated seconds since the clock of the initial state when this applies. */
  readonly atSeconds: number;
  /** The stick and throttle that take effect here. */
  readonly controls: ControlInputs;
}

/**
 * An ordered list of instructions. Ordered by simulated time, non-decreasing:
 * a later entry overrides an earlier one, and a time after the replay ends is
 * simply never reached. The empty script is legal and means "hands off".
 */
export type InputScript = readonly InputScriptEntry[];

/** What to replay. */
export interface ReplayOptions {
  readonly aircraft: Aircraft;
  /** The state the flight starts from; its `time` is the clock the script uses. */
  readonly initial: FlightState;
  readonly script: InputScript;
  /** How much simulated time to fly. Rounded to the core's fixed step. */
  readonly durationSeconds: number;
  /** The air to fly in; still air if omitted. Gusts follow simulated time only. */
  readonly atmosphere?: Atmosphere;
  /**
   * Called with every telemetry sample as it is recorded, oldest first. A
   * read-only observation point: it cannot change the trajectory, so two replays
   * with the same recorder still produce identical samples.
   */
  readonly onSample?: (frame: TelemetryFrame) => void;
}

/** What a replay produced. */
export interface ReplayResult {
  /** The state after the last step. */
  readonly finalState: FlightState;
  /** The recorder's retained 5 s window at the end, oldest first. */
  readonly frames: readonly TelemetryFrame[];
  /** How many fixed steps were taken: `round(durationSeconds / 1/250)`. */
  readonly steps: number;
}

/** Refuse a script whose times are not simulated seconds, in order. */
function assertOrdered(script: InputScript): void {
  let previous = Number.NEGATIVE_INFINITY;
  for (let index = 0; index < script.length; index += 1) {
    const entry = script[index];
    if (entry === undefined) {
      continue;
    }
    if (!Number.isFinite(entry.atSeconds) || entry.atSeconds < 0) {
      throw new Error(
        `Input script entry ${index} has an invalid time ${entry.atSeconds}; ` +
          'script times are simulated seconds from the initial state and cannot be negative.',
      );
    }
    if (entry.atSeconds < previous) {
      throw new Error(
        `Input script entry ${index} is at ${entry.atSeconds} s, before entry ` +
          `${index - 1} at ${previous} s; the script must be ordered by simulated time.`,
      );
    }
    previous = entry.atSeconds;
  }
}

/** The last entry at or before `time`, or neutral controls if there is none. */
function resolve(script: InputScript, time: number): ControlInputs {
  let resolved = NEUTRAL_CONTROLS;
  for (const entry of script) {
    if (entry.atSeconds <= time + TIME_TOLERANCE_SECONDS) {
      resolved = entry.controls;
    } else {
      break;
    }
  }
  return resolved;
}

/**
 * Fly the script from the initial state in still air (or the air given) and
 * return the final state plus the retained telemetry window. Pure: the initial
 * state and the script are never mutated, and the same arguments always give
 * bit-identical frames and states.
 */
export function replay(options: ReplayOptions): ReplayResult {
  const { aircraft, initial, script, durationSeconds } = options;
  const atmosphere = options.atmosphere ?? STILL_AIR;
  const onSample = options.onSample;

  if (!Number.isFinite(durationSeconds) || durationSeconds < 0) {
    throw new Error(`Replay duration must be a non-negative number of seconds, got ${durationSeconds}.`);
  }
  assertOrdered(script);

  const steps = Math.round(durationSeconds / FIXED_STEP_SECONDS);
  const recorder = createTelemetryRecorder({ aircraft, atmosphere });

  let current = initial;
  let cursor = 0;
  let applied: ControlInputs = NEUTRAL_CONTROLS;

  const advanceCursor = (time: number): void => {
    while (cursor < script.length) {
      const entry = script[cursor];
      if (entry === undefined || entry.atSeconds > time + TIME_TOLERANCE_SECONDS) {
        break;
      }
      applied = entry.controls;
      cursor += 1;
    }
  };

  advanceCursor(current.time);
  recorder.observe(current, applied);
  // The buffer reports the same `size()` once it is full, so the newest stamp is
  // what tells a newly recorded sample apart from the one already emitted.
  let lastSampledTime = Number.NEGATIVE_INFINITY;
  const emitSample = (): void => {
    if (onSample === undefined) {
      return;
    }
    const frame = recorder.latest();
    if (frame === undefined || frame.time <= lastSampledTime) {
      return;
    }
    lastSampledTime = frame.time;
    onSample(frame);
  };
  emitSample();

  for (let index = 0; index < steps; index += 1) {
    advanceCursor(current.time);
    current = step(aircraft, current, applied, atmosphere);
    recorder.observe(current, applied);
    emitSample();
  }

  return { finalState: current, frames: recorder.frames(), steps };
}
