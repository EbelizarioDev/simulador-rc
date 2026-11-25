/**
 * The real-time accumulator: real seconds in, whole physics steps out.
 *
 * The viewer may draw at whatever rate the browser gives it; the physics may only
 * advance at the core's own fixed 1/250 s step, because that is the step every
 * scenario, every replay and every calibration number in this repository was
 * measured at. This file is the only arithmetic between the two, and it exists as
 * its own tested unit because every way it goes wrong is invisible in a
 * screenshot: integrating twice in one frame makes the aircraft twitchy,
 * integrating on a leftover fraction makes it slow, and sprinting through a
 * backlog turns a stalled host into a quarter second of flight the pilot never
 * saw.
 *
 * `MAX_FRAME_SECONDS` is the cap on how much real time one frame may credit to the
 * simulation. A host that stalls longer than that — a suspended laptop, a busy CI
 * box — loses simulated time instead of replaying it, which is the honest failure:
 * the clock never runs faster than real time.
 */

import { FIXED_STEP_SECONDS } from '../core/simulation';

/** The most real time one frame may credit to the simulation, seconds. */
export const MAX_FRAME_SECONDS = 0.25;

/** How many steps a frame owes and what is left over. */
export interface StepBudget {
  readonly steps: number;
  readonly remainder: number;
}

/**
 * One frame's worth of whole fixed steps.
 *
 * Pure: the accumulator is handed in and the rest handed back, so the caller owns
 * the state and this cannot grow a second clock of its own. A negative or useless
 * elapsed time is treated as no time at all rather than as time owed.
 */
export function stepBudget(
  elapsedSeconds: number,
  accumulatedSeconds: number,
  stepSeconds: number = FIXED_STEP_SECONDS,
  maxFrameSeconds: number = MAX_FRAME_SECONDS,
): StepBudget {
  const elapsed = Number.isNaN(elapsedSeconds)
    ? 0
    : Math.min(Math.max(elapsedSeconds, 0), maxFrameSeconds);
  const available = Math.max(0, accumulatedSeconds) + elapsed;
  const cap = Math.floor(maxFrameSeconds / stepSeconds);
  const steps = Math.min(Math.floor(available / stepSeconds), cap);
  return { steps, remainder: available - steps * stepSeconds };
}

/** An accumulator that keeps its debt between frames. */
export class FixedStepClock {
  private accumulatedSeconds = 0;

  private readonly stepSeconds: number;

  private readonly maxFrameSeconds: number;

  constructor(
    stepSeconds: number = FIXED_STEP_SECONDS,
    maxFrameSeconds: number = MAX_FRAME_SECONDS,
  ) {
    this.stepSeconds = stepSeconds;
    this.maxFrameSeconds = maxFrameSeconds;
  }

  /** The simulated time owed and not yet paid, in seconds. */
  get accumulated(): number {
    return this.accumulatedSeconds;
  }

  /**
   * Credit `elapsedSeconds` of real time and run every whole step that pays for.
   * Returns how many steps ran, so a caller can report it without counting twice.
   */
  advance(elapsedSeconds: number, runStep: () => void): number {
    const budget = stepBudget(
      elapsedSeconds,
      this.accumulatedSeconds,
      this.stepSeconds,
      this.maxFrameSeconds,
    );
    this.accumulatedSeconds = budget.remainder;
    for (let step = 0; step < budget.steps; step += 1) {
      runStep();
    }
    return budget.steps;
  }

  /** Forget the debt: a reset, or the first frame after a pause. */
  reset(): void {
    this.accumulatedSeconds = 0;
  }
}
