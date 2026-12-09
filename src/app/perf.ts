/**
 * The frame-cadence sampler: the number behind "60 fps", measured or absent.
 *
 * S7 of `odd/tasks/realism-pass.md` is 60 fps at 1080p **on the owner's machine**. Nothing in this
 * repository can take that measurement: the software rasteriser in `tools/fit` shades a picture on
 * the CPU and knows nothing about a display, a compositor or a GPU, and no test in Node has a
 * canvas at all. So this file does the honest half — it measures the one quantity the owner's
 * browser can hand back and this program can read: **the real interval between consecutive
 * animation frames**. That is what a display and a renderer together actually deliver, and it is
 * the only number a browser makes available without a GPU timer extension.
 *
 * Three things it deliberately does **not** claim:
 *
 * - It is not GPU time. A frame interval contains the browser's own work, the compositor, the
 *   display's vertical sync and whatever else the machine was doing. The README says so, and the
 *   HUD row says `p95-equiv` rather than pretending a percentile is a frame rate.
 * - It is not physics-clamped time. The loop's `elapsed` is `Math.min(…, MAX_FRAME_SECONDS)`
 *   (`src/app/loop.ts`), so a 400 ms stall arrives there as 250 ms; measuring that would report a
 *   stall as a good frame. This file takes the host's raw timestamps and compares each interval to
 *   the same declared cap instead — an interval past it invalidates the run rather than being
 *   folded into a mean.
 * - It is not a supported minimum. One run on one machine at one drawing-buffer size is what it
 *   reports, labelled with its aircraft and both resolutions, and no run is generalised past them.
 *
 * **The protocol is declared, not discovered**, so two people measuring the same machine compare
 * the same thing:
 *
 *   1. discard the first 2000 ms (texture upload, shader compile, the PMREM bake),
 *   2. collect the next 6000 ms of frames,
 *   3. finalise on the first frame after start + 8000 ms — that frame's own interval is not part of
 *      the window.
 *
 * An interval is collected when its **end** timestamp falls in `(start + 2000, start + 8000]`, so
 * the window is exactly 6000 ms of frames whatever the frame rate is. The result reports `n`, the
 * mean frame time, nearest-rank `p50`/`p95`/`max` (sorted[ceil(q·n) − 1]), the mean FPS
 * (`1000 / mean`) and the **p95-equivalent** FPS (`1000 / p95`), labelled as such.
 *
 * **A stutter is not an outlier to be dropped.** A non-finite or non-positive interval, an interval
 * past `MAX_FRAME_SECONDS`, and a buffer that could not hold the run all invalidate it and are
 * counted, because the interesting thing about an unmeasured frame rate is usually that it stuttered
 * once. Fewer than 100 samples (a run interrupted before its window ended) invalidates it too. An
 * invalid run reports why, and the numbers it would have reported are not published.
 *
 * Nothing here reads a clock, touches the DOM, or allocates on the sampling path: the times come in
 * from the caller (`src/app/main.ts` passes the `host.now()` it already read for that frame), the
 * intervals live in one preallocated buffer, and only `snapshot()` — called at the HUD's existing
 * 25 Hz — builds an object for the rows.
 */

import type { HudRow } from './hud';
import { MAX_FRAME_SECONDS } from './loop';

/** The key that starts (or restarts) one measurement. It is not a flight control. */
export const PERF_KEY = 'KeyP';

/** Discarded at the start of a run: texture uploads and shader compiles, milliseconds. */
export const WARMUP_MS = 2000;

/** Collected after the warmup, milliseconds. */
export const COLLECT_MS = 6000;

/** The first frame past this ends the run: warmup plus collection, milliseconds. */
export const RUN_MS = WARMUP_MS + COLLECT_MS;

/** The fewest collected intervals a run may publish a number from. */
export const MIN_SAMPLES = 100;

/**
 * The sample buffer's capacity: 8 s at up to 512 frames per second.
 *
 * Preallocated because the sampling path must not allocate. A host that somehow delivers more
 * frames than this inside the collection window invalidates the run instead of dropping the frames
 * it could not hold — a mean over the frames that happened to fit would be a lie about the rate.
 */
export const SAMPLE_CAPACITY = 4096;

/**
 * The longest interval a display can be credited with, milliseconds: the loop's own frame cap.
 * Longer than that is a stall the rest of the program already refuses to integrate (`loop.ts`), so
 * it is not a frame this instrument may average.
 */
export const MAX_INTERVAL_MS = MAX_FRAME_SECONDS * 1000;

/** Why a run in flight was dropped: the three things the page can do to the view mid-run. */
export type CancelReason = 'resize' | 'aircraft' | 'reset';

/** How a cancellation reads in the HUD. */
export const CANCEL_TEXT: Readonly<Record<CancelReason, string>> = {
  resize: 'window resized',
  aircraft: 'aircraft switched',
  reset: 'flight reset',
};

/**
 * What was on the screen when the run started, injected by the page.
 *
 * `cssWidth`/`cssHeight` are the CSS viewport; `bufferWidth`/`bufferHeight` are the canvas'
 * backing store, which is the WebGL drawing buffer and already includes the device pixel ratio.
 * The two are reported side by side because "1080p" is a claim about the **buffer**, and a window
 * 1536 px wide with a 1.25 ratio is 1920 texels wide and nothing on screen says so.
 */
export interface FrameSize {
  readonly cssWidth: number;
  readonly cssHeight: number;
  readonly bufferWidth: number;
  readonly bufferHeight: number;
}

/** What a completed run measured. */
export interface FrameStats {
  /** Collected frame intervals. */
  readonly samples: number;
  /** Mean interval, milliseconds: `1000 / meanFps`. */
  readonly meanFrameMs: number;
  /** Nearest rank, `sorted[ceil(0.5 n) - 1]`, milliseconds. */
  readonly p50FrameMs: number;
  /** Nearest rank, `sorted[ceil(0.95 n) - 1]`, milliseconds. */
  readonly p95FrameMs: number;
  /** The slowest collected interval, milliseconds. */
  readonly maxFrameMs: number;
  /** `1000 / meanFrameMs`. */
  readonly meanFps: number;
  /** `1000 / p95FrameMs`: a p95 equivalent, not a frame rate anybody observed. */
  readonly p95Fps: number;
}

/** Everything the rows and the tests read. */
export type PerfSnapshot =
  | { readonly phase: 'idle' }
  | {
      readonly phase: 'sampling';
      readonly aircraft: string;
      readonly size: FrameSize;
      /** Real milliseconds since the run started, clamped to the run length. */
      readonly elapsedMs: number;
      readonly samples: number;
      readonly interruptions: number;
    }
  | {
      readonly phase: 'completed';
      readonly aircraft: string;
      readonly size: FrameSize;
      readonly stats: FrameStats;
      readonly interruptions: number;
    }
  | {
      readonly phase: 'invalid';
      readonly aircraft: string;
      readonly size: FrameSize;
      readonly samples: number;
      readonly interruptions: number;
      /** Why no number is published, in the order the rules are checked. */
      readonly problems: readonly string[];
    }
  | {
      readonly phase: 'cancelled';
      readonly aircraft: string;
      readonly size: FrameSize;
      readonly samples: number;
      readonly reason: CancelReason;
    };

/** A percentage rank by nearest rank: `sorted[ceil(fraction * n) - 1]`. */
function nearestRank(sorted: Float64Array, fraction: number): number {
  const rank = Math.ceil(fraction * sorted.length);
  return sorted[Math.max(0, rank - 1)] as number;
}

/** `1 sample` / `2 samples`, so the HUD reads like a sentence. */
function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

/** Milliseconds to two decimals: the resolution a 60 Hz display is judged at. */
function millis(value: number): string {
  return `${value.toFixed(2)} ms`;
}

/** A rate to one decimal, always as a rate. */
function perSecond(value: number): string {
  return `${value.toFixed(1)} fps`;
}

/** A viewport in pixels, or `--` where the host could not report one. */
function pixels(width: number, height: number): string {
  return Number.isFinite(width) && Number.isFinite(height)
    ? `${Math.round(width)} x ${Math.round(height)}`
    : '-- x --';
}

/**
 * The sampler: one run at a time, one preallocated buffer, no clock of its own.
 *
 * `start` is `P`, `sample` is the existing frame, `cancel` is a resize, an aircraft change or a
 * reset, and `snapshot` is what `perfRows` turns into the HUD's three rows. A run that completes
 * stays visible until the next `P`; a cancelled one says why until then as well.
 */
export class FrameSampler {
  /** The collected intervals, preallocated: the sampling path allocates nothing. */
  private readonly intervals = new Float64Array(SAMPLE_CAPACITY);

  private phase: 'idle' | 'sampling' | 'completed' | 'invalid' | 'cancelled' = 'idle';

  private aircraft = '';

  private size: FrameSize = { cssWidth: 0, cssHeight: 0, bufferWidth: 0, bufferHeight: 0 };

  private startMs = 0;

  private lastFrameMs = 0;

  private samples = 0;

  private elapsedMs = 0;

  /** Intervals the run could not use: non-finite, non-positive, or past the frame cap. */
  private interruptions = 0;

  private unusable = 0;

  private stutters = 0;

  /** Frames the buffer could not hold. */
  private overflows = 0;

  private stats: FrameStats | null = null;

  private problems: readonly string[] = [];

  private reason: CancelReason = 'resize';

  /** Start (or restart) a run from `P`, at the host's own timestamp. */
  start(nowMs: number, aircraft: string, size: FrameSize): void {
    this.aircraft = aircraft;
    this.size = size;
    this.startMs = nowMs;
    // The first interval is press-to-frame, which is shorter than a frame; it lands inside the
    // warmup and is discarded with it, so a run never starts on half an interval.
    this.lastFrameMs = nowMs;
    this.samples = 0;
    this.elapsedMs = 0;
    this.interruptions = 0;
    this.unusable = 0;
    this.stutters = 0;
    this.overflows = 0;
    this.stats = null;
    this.problems = [];
    this.phase = 'sampling';
  }

  /**
   * One frame, at the timestamp the host already read for it.
   *
   * The interval is the raw difference between consecutive timestamps — never the loop's clamped
   * `elapsed` — and it is placed in the window by its **end** time.
   */
  sample(nowMs: number): void {
    if (this.phase !== 'sampling') {
      return;
    }
    if (!Number.isFinite(nowMs)) {
      // A frame the host cannot put a time on is a broken measurement, not a fast frame. The last
      // good timestamp stands, so the next interval spans the frames it really spans.
      this.unusable += 1;
      this.interruptions += 1;
      return;
    }

    const interval = nowMs - this.lastFrameMs;
    this.lastFrameMs = nowMs;
    const atMs = nowMs - this.startMs;

    if (atMs > RUN_MS) {
      // The first frame after the window ends finalises it, and its interval is not collected.
      this.finalise();
      return;
    }
    if (atMs <= WARMUP_MS) {
      // The warmup is discarded whole: its intervals are not validated, because the surface is
      // still settling and a stutter there says nothing about the collection window.
      this.elapsedMs = Math.min(Math.max(atMs, 0), RUN_MS);
      return;
    }

    this.elapsedMs = atMs;

    if (interval <= 0) {
      this.unusable += 1;
      this.interruptions += 1;
      return;
    }
    if (interval > MAX_INTERVAL_MS) {
      this.stutters += 1;
      this.interruptions += 1;
      return;
    }
    if (this.samples >= SAMPLE_CAPACITY) {
      this.overflows += 1;
      return;
    }
    this.intervals[this.samples] = interval;
    this.samples += 1;
  }

  /**
   * Drop the run in flight: the window was resized, the aircraft changed, or the flight was reset.
   *
   * A **completed** run is not in flight and is left exactly as it is: `M` after a measurement must
   * not erase the number the owner just took, and it stays labelled with the aircraft it measured.
   */
  cancel(reason: CancelReason): void {
    if (this.phase !== 'sampling') {
      return;
    }
    this.reason = reason;
    this.phase = 'cancelled';
  }

  /** The run as it stands, for the rows. */
  snapshot(): PerfSnapshot {
    switch (this.phase) {
      case 'idle':
        return { phase: 'idle' };
      case 'sampling':
        return {
          phase: 'sampling',
          aircraft: this.aircraft,
          size: this.size,
          elapsedMs: this.elapsedMs,
          samples: this.samples,
          interruptions: this.interruptions,
        };
      case 'completed':
        return {
          phase: 'completed',
          aircraft: this.aircraft,
          size: this.size,
          stats: this.stats as FrameStats,
          interruptions: this.interruptions,
        };
      case 'invalid':
        return {
          phase: 'invalid',
          aircraft: this.aircraft,
          size: this.size,
          samples: this.samples,
          interruptions: this.interruptions,
          problems: this.problems,
        };
      case 'cancelled':
        return {
          phase: 'cancelled',
          aircraft: this.aircraft,
          size: this.size,
          samples: this.samples,
          reason: this.reason,
        };
    }
  }

  /** Close the window: publish the statistics, or say why there are none. */
  private finalise(): void {
    const problems: string[] = [];
    if (this.unusable > 0) {
      problems.push(plural(this.unusable, 'unusable interval'));
    }
    if (this.stutters > 0) {
      problems.push(
        `${plural(this.stutters, 'interval')} over ${MAX_INTERVAL_MS} ms`,
      );
    }
    if (this.overflows > 0) {
      problems.push(`buffer full at ${SAMPLE_CAPACITY} samples`);
    }
    if (this.samples < MIN_SAMPLES) {
      problems.push(`fewer than ${MIN_SAMPLES} samples`);
    }
    if (problems.length > 0) {
      this.problems = problems;
      this.stats = null;
      this.phase = 'invalid';
      return;
    }

    // Sorted in place in the buffer: nothing is copied and nothing outlives the run.
    const sorted = this.intervals.subarray(0, this.samples).sort();
    let total = 0;
    for (let index = 0; index < sorted.length; index += 1) {
      total += sorted[index] as number;
    }
    const meanFrameMs = total / this.samples;
    const p95FrameMs = nearestRank(sorted, 0.95);
    this.stats = {
      samples: this.samples,
      meanFrameMs,
      p50FrameMs: nearestRank(sorted, 0.5),
      p95FrameMs,
      maxFrameMs: sorted[this.samples - 1] as number,
      meanFps: 1000 / meanFrameMs,
      p95Fps: 1000 / p95FrameMs,
    };
    this.problems = [];
    this.phase = 'completed';
  }
}

/**
 * The HUD's three rows, and nothing at all until a run, a result or a cancellation exists.
 *
 * The values are short enough for one line each and carry every number the protocol promises: what
 * is being measured and for how long, at which resolutions, and the statistics or the reason there
 * are none. The rows are data — `src/app/main.ts` appends them to the rows `hudRows` already
 * returns, so the overlay gains no code and the page gains no panel.
 */
export function perfRows(snapshot: PerfSnapshot): readonly HudRow[] {
  if (snapshot.phase === 'idle') {
    return [];
  }

  const size = `${pixels(snapshot.size.cssWidth, snapshot.size.cssHeight)} CSS   ${pixels(
    snapshot.size.bufferWidth,
    snapshot.size.bufferHeight,
  )} drawing buffer`;

  switch (snapshot.phase) {
    case 'sampling':
      return [
        {
          label: 'Frame test',
          value: `sampling 8 s of frame time   ${snapshot.aircraft}   ${(
            snapshot.elapsedMs / 1000
          ).toFixed(1)} / ${(RUN_MS / 1000).toFixed(1)} s`,
        },
        { label: 'Frame size', value: size },
        {
          label: 'Frame time',
          value: `n ${snapshot.samples}   ${plural(
            snapshot.interruptions,
            'interruption',
          )}   P restarts`,
        },
      ];
    case 'completed': {
      const stats = snapshot.stats;
      return [
        { label: 'Frame test', value: `done   ${snapshot.aircraft}` },
        { label: 'Frame size', value: size },
        {
          label: 'Frame time',
          value:
            `n ${stats.samples}   mean ${millis(stats.meanFrameMs)}   ` +
            `p50 ${stats.p50FrameMs.toFixed(2)}   p95 ${stats.p95FrameMs.toFixed(2)}   ` +
            `max ${millis(stats.maxFrameMs)}   mean ${perSecond(stats.meanFps)}   ` +
            `p95-equiv ${perSecond(stats.p95Fps)}   ${plural(
              snapshot.interruptions,
              'interruption',
            )}`,
        },
      ];
    }
    case 'invalid':
      return [
        { label: 'Frame test', value: `invalid   ${snapshot.aircraft}` },
        { label: 'Frame size', value: size },
        {
          label: 'Frame time',
          value: `n ${snapshot.samples}   ${snapshot.problems.join(
            '; ',
          )}   ${plural(snapshot.interruptions, 'interruption')}`,
        },
      ];
    case 'cancelled':
      return [
        {
          label: 'Frame test',
          value: `cancelled: ${CANCEL_TEXT[snapshot.reason]}   ${snapshot.aircraft}`,
        },
        { label: 'Frame size', value: size },
        {
          label: 'Frame time',
          value: `n ${snapshot.samples}   run discarded   P restarts`,
        },
      ];
  }
}
