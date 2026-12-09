/**
 * The frame-cadence sampler: the number behind "60 fps", measured against a declared protocol.
 *
 * S7 of `odd/tasks/realism-pass.md` is 60 fps at 1080p on the owner's machine. No test in this
 * repository can take that measurement, and this file does not pretend to: it drives the sampler
 * with **synthetic timestamps** and pins what the sampler is allowed to claim once a real browser
 * hands it real frames. Every case below is a way a frame-rate claim goes wrong without anyone
 * lying on purpose — a warmup that leaks a texture upload into the numbers, a percentile that is
 * really an interpolated median, a stutter quietly dropped as an "outlier", a result that keeps a
 * label from the aircraft before last.
 *
 * The rules are read through the public surface only: `start`, `sample`, `cancel`, `snapshot` and
 * the HUD rows. Nothing here reaches into the sampler's buffer, and every time is injected, so the
 * whole protocol is tested without a clock, a browser or a GPU.
 */

import { describe, expect, it } from 'vitest';

import { MAX_FRAME_SECONDS } from '../../src/app/loop';
import {
  CANCEL_TEXT,
  FrameSampler,
  MAX_INTERVAL_MS,
  MIN_SAMPLES,
  RUN_MS,
  SAMPLE_CAPACITY,
  WARMUP_MS,
  perfRows,
  type FrameSize,
  type FrameStats,
  type PerfSnapshot,
} from '../../src/app/perf';

/** The labels the registry names the two aircraft with (`src/data/aircraft/registry.ts`). */
const RANGER = 'Ranger V2 1220';
const CUB = 'PA-18 Super Cub 1700';

/**
 * A laptop whose CSS viewport is 1536 x 864 and whose WebGL buffer is 1920 x 1080: the two are
 * different on purpose, because a device pixel ratio between them is exactly what the owner has to
 * be able to see when he sets the buffer to 1080p.
 */
const SIZE: FrameSize = {
  cssWidth: 1536,
  cssHeight: 864,
  bufferWidth: 1920,
  bufferHeight: 1080,
};

/** How many frames the warmup helper emits. */
const WARMUP_FRAMES = 50;

/** Frame timestamps from consecutive intervals, as a host clock would hand them in. */
function stamps(intervals: readonly number[], startMs = 0): number[] {
  const list: number[] = [];
  let time = startMs;
  for (const interval of intervals) {
    time += interval;
    list.push(time);
  }
  return list;
}

/** `count` copies of one interval. */
function repeats(count: number, value: number): number[] {
  return Array.from({ length: count }, () => value);
}

/** The warmup: 50 frames of 40 ms, ending exactly on the 2000 ms boundary it must not cross. */
function warmup(): number[] {
  return repeats(WARMUP_FRAMES, 40);
}

/**
 * What the declared window stores, stated independently of the implementation: an interval is
 * collected when its **end** timestamp falls in `(2000, 8000]` and it is one a display can have
 * produced. Intervals the sampler rejects are counted as interruptions, never stored.
 */
function expectedSamples(intervals: readonly number[]): number {
  return stamps(intervals).filter((time, index) => {
    const interval = intervals[index] as number;
    const collected = time > WARMUP_MS && time <= RUN_MS;
    const displayable =
      Number.isFinite(interval) && interval > 0 && interval <= MAX_INTERVAL_MS;
    return collected && displayable;
  }).length;
}

/** Drive a whole run from an interval list and hand back the final snapshot. */
function drive(
  intervals: readonly number[],
  aircraft: string = RANGER,
  size: FrameSize = SIZE,
): PerfSnapshot {
  const sampler = new FrameSampler();
  sampler.start(0, aircraft, size);
  for (const stamp of stamps(intervals)) {
    sampler.sample(stamp);
  }
  return sampler.snapshot();
}

/** The statistics of a run that must have completed. */
function statsOf(snapshot: PerfSnapshot): FrameStats {
  expect(snapshot.phase, 'the run did not complete').toBe('completed');
  if (snapshot.phase !== 'completed') {
    throw new Error('the run did not complete');
  }
  return snapshot.stats;
}

/** The rows as the overlay would show them, one `label | value` line each. */
function rowText(snapshot: PerfSnapshot): string {
  return perfRows(snapshot)
    .map((row) => `${row.label} | ${row.value}`)
    .join('\n');
}

/** A snapshot that must be the run in flight, narrowed so its counters can be read. */
function samplingOf(snapshot: PerfSnapshot): Extract<PerfSnapshot, { phase: 'sampling' }> {
  expect(snapshot.phase, 'the run is not in flight').toBe('sampling');
  if (snapshot.phase !== 'sampling') {
    throw new Error('the run is not in flight');
  }
  return snapshot;
}

/** A snapshot that must be a refused run, with the reasons it was refused. */
function invalidOf(snapshot: PerfSnapshot): Extract<PerfSnapshot, { phase: 'invalid' }> {
  expect(snapshot.phase, 'the run was not refused').toBe('invalid');
  if (snapshot.phase !== 'invalid') {
    throw new Error('the run was not refused');
  }
  return snapshot;
}

/** A snapshot that must be a dropped run, with its reason. */
function cancelledOf(snapshot: PerfSnapshot): Extract<PerfSnapshot, { phase: 'cancelled' }> {
  expect(snapshot.phase, 'the run was not cancelled').toBe('cancelled');
  if (snapshot.phase !== 'cancelled') {
    throw new Error('the run was not cancelled');
  }
  return snapshot;
}

describe('the declared measurement protocol', () => {
  it('is 2000 ms of warmup, 6000 ms of collection, and a finalise after 8000', () => {
    expect(WARMUP_MS).toBe(2000);
    expect(RUN_MS).toBe(8000);
    // One clamped frame of the loop is the stutter threshold, not a second number written here.
    expect(MAX_INTERVAL_MS).toBe(MAX_FRAME_SECONDS * 1000);
    expect(MIN_SAMPLES).toBe(100);
  });

  it('discards the warmup and collects exactly the next 6000 ms', () => {
    // 50 frames of 40 ms are the warmup; the next 300 frames of 20 ms end exactly on 8000.
    const intervals = [...warmup(), ...repeats(300, 20), 60];
    const all = stamps(intervals);
    const sampler = new FrameSampler();
    sampler.start(0, RANGER, SIZE);
    for (const stamp of all.slice(0, -1)) {
      sampler.sample(stamp);
    }

    // The frame that lands exactly on 8000 is still collected...
    const running = samplingOf(sampler.snapshot());
    expect(running.samples).toBe(300);

    // ...and the first one after it finalises the run.
    sampler.sample(all[all.length - 1] as number);
    const stats = statsOf(sampler.snapshot());
    expect(stats.samples).toBe(300);
    expect(stats.samples).toBe(expectedSamples(intervals));
    // The warmup's 40 ms frames are gone: the mean is the collected frames' own.
    expect(stats.meanFrameMs).toBeCloseTo(20, 12);
    expect(stats.maxFrameMs).toBeCloseTo(20, 12);
  });

  it('does not finalise on a run that has not reached its window end', () => {
    const sampler = new FrameSampler();
    sampler.start(0, RANGER, SIZE);
    for (const stamp of stamps([...warmup(), ...repeats(300, 20)])) {
      sampler.sample(stamp);
    }
    const running = samplingOf(sampler.snapshot());
    expect(running.samples).toBe(300);
  });

  it('reports nearest-rank percentiles, the mean frame time, and both FPS figures', () => {
    // 200 collected frames summing to exactly 6000 ms: 100 x 24, 90 x 32, 10 x 72.
    // Sorted, the lower median is index 99 (24 ms) and p95 is index 189 (32 ms), so an
    // interpolated percentile would report 28 and ~33.6 instead.
    const intervals = [
      ...warmup(),
      ...repeats(100, 24),
      ...repeats(90, 32),
      ...repeats(10, 72),
      60,
    ];
    const stats = statsOf(drive(intervals));

    expect(stats.samples).toBe(200);
    expect(stats.samples).toBe(expectedSamples(intervals));
    expect(stats.meanFrameMs).toBeCloseTo(30, 12);
    expect(stats.p50FrameMs).toBeCloseTo(24, 12);
    expect(stats.p95FrameMs).toBeCloseTo(32, 12);
    expect(stats.maxFrameMs).toBeCloseTo(72, 12);
    // 1000 / mean and 1000 / p95, each from the number it names, and they are different.
    expect(stats.meanFps).toBeCloseTo(1000 / 30, 12);
    expect(stats.p95Fps).toBeCloseTo(1000 / 32, 12);
    expect(stats.meanFps).not.toBeCloseTo(stats.p95Fps, 3);
  });

  it('uses ceil(q * n) - 1 for a nearest rank, on a small sorted set', () => {
    // One flat set: every percentile is the frame time and no arithmetic can drift.
    const flat = statsOf(drive([...warmup(), ...repeats(200, 30), 60]));
    expect(flat.samples).toBe(200);
    expect(flat.p50FrameMs).toBeCloseTo(30, 12);
    expect(flat.p95FrameMs).toBeCloseTo(30, 12);

    // 100 x 10 + 90 x 30 + 10 x 230 = 6000, so the ranks are index 99 and index 189: an
    // interpolated median would report 20 and a linear p95 would report 40.
    const skewed = statsOf(
      drive([...warmup(), ...repeats(100, 10), ...repeats(90, 30), ...repeats(10, 230), 60]),
    );
    expect(skewed.samples).toBe(200);
    expect(skewed.p50FrameMs).toBeCloseTo(10, 12);
    expect(skewed.p95FrameMs).toBeCloseTo(30, 12);
    expect(skewed.maxFrameMs).toBeCloseTo(230, 12);
  });
});

describe('what makes a run unmeasurable', () => {
  it('invalidates on a zero or a negative interval, and counts it', () => {
    for (const [name, bad] of [
      ['zero', 0],
      ['negative', -20],
    ] as const) {
      const intervals = [...warmup(), ...repeats(300, 20), 60];
      intervals[WARMUP_FRAMES + 10] = bad;
      const snapshot = invalidOf(drive(intervals));
      expect(snapshot.interruptions, name).toBe(1);
      expect(snapshot.samples, name).toBe(expectedSamples(intervals));
      expect(snapshot.problems.join('; '), name).toBe('1 unusable interval');
    }
  });

  it('counts a frame whose timestamp is not a number, and keeps measuring from the last good one', () => {
    const sampler = new FrameSampler();
    sampler.start(0, RANGER, SIZE);
    for (const stamp of stamps(warmup())) {
      sampler.sample(stamp);
    }
    let time = WARMUP_MS;
    for (let frame = 0; frame < 300; frame += 1) {
      time += 20;
      sampler.sample(time);
      if (frame === 10) {
        // A host that hands back a broken clock: one unusable frame, and the next good
        // timestamp still measures the interval it really spans.
        sampler.sample(Number.NaN);
      }
    }
    sampler.sample(time + 60);
    const snapshot = invalidOf(sampler.snapshot());
    expect(snapshot.interruptions).toBe(1);
    expect(snapshot.samples).toBe(300);
    expect(snapshot.problems.join('; ')).toBe('1 unusable interval');
  });

  it('accepts a frame of exactly 250 ms and refuses one past it', () => {
    // 250 + 230 x 25 = 6000: one frame at the loop's own clamp, and the rest fast.
    const atLimit = statsOf(drive([...warmup(), 250, ...repeats(230, 25), 60]));
    expect(atLimit.samples).toBe(231);
    expect(atLimit.maxFrameMs).toBeCloseTo(250, 12);

    const past = invalidOf(drive([...warmup(), 251, ...repeats(230, 25), 60]));
    expect(past.interruptions).toBe(1);
    expect(past.problems.join('; ')).toBe('1 interval over 250 ms');
  });

  it('counts every stutter rather than dropping the worst intervals', () => {
    const intervals = [...warmup(), 400, 30, 400, ...repeats(230, 25), 60];
    const snapshot = invalidOf(drive(intervals));
    expect(snapshot.interruptions).toBe(2);
    expect(snapshot.problems.join('; ')).toBe('2 intervals over 250 ms');
  });

  it('refuses a run of fewer than 100 samples and accepts exactly 100', () => {
    const short = invalidOf(drive([...warmup(), ...repeats(99, 60), 100]));
    expect(short.samples).toBe(99);
    expect(short.interruptions).toBe(0);
    expect(short.problems.join('; ')).toBe('fewer than 100 samples');

    const enough = statsOf(drive([...warmup(), ...repeats(100, 60), 60]));
    expect(enough.samples).toBe(100);
    expect(enough.meanFrameMs).toBeCloseTo(60, 12);
  });

  it('names a buffer that filled up instead of dropping the frames past it', () => {
    // 1 ms frames: the collection window wants 6000 of them and the buffer holds 4096.
    const snapshot = invalidOf(drive([...warmup(), ...repeats(6100, 1), 60]));
    expect(snapshot.samples).toBe(SAMPLE_CAPACITY);
    expect(snapshot.problems.join('; ')).toBe(`buffer full at ${SAMPLE_CAPACITY} samples`);
  });
});

describe('one run at a time', () => {
  it('takes a fresh run from P while sampling, forgetting the first one', () => {
    const sampler = new FrameSampler();
    sampler.start(0, RANGER, SIZE);
    for (const stamp of stamps([...warmup(), ...repeats(20, 20)])) {
      sampler.sample(stamp);
    }
    const before = samplingOf(sampler.snapshot());
    expect(before.samples).toBe(20);

    // P again, one second later: the counts start from zero and the window from the new start.
    sampler.start(3000, RANGER, SIZE);
    const restarted = samplingOf(sampler.snapshot());
    expect(restarted.samples).toBe(0);
    expect(restarted.interruptions).toBe(0);
    expect(restarted.elapsedMs).toBe(0);
  });

  it('measures a second run from its own frames only', () => {
    const sampler = new FrameSampler();
    sampler.start(0, RANGER, SIZE);
    for (const stamp of stamps([...warmup(), ...repeats(300, 32), 60])) {
      sampler.sample(stamp);
    }
    expect(statsOf(sampler.snapshot()).meanFrameMs).toBeCloseTo(32, 12);

    sampler.start(10_000, CUB, SIZE);
    for (const stamp of stamps([...warmup(), ...repeats(300, 20), 60], 10_000)) {
      sampler.sample(stamp);
    }
    const second = sampler.snapshot();
    const stats = statsOf(second);
    expect(stats.samples).toBe(300);
    expect(stats.meanFrameMs).toBeCloseTo(20, 12);
    expect(stats.maxFrameMs).toBeCloseTo(20, 12);
    expect(second.phase === 'completed' ? second.aircraft : '').toBe(CUB);
  });

  it('cancels an in-flight run on a resize, an aircraft switch or a reset', () => {
    for (const reason of ['resize', 'aircraft', 'reset'] as const) {
      const sampler = new FrameSampler();
      sampler.start(0, RANGER, SIZE);
      for (const stamp of stamps([...warmup(), ...repeats(5, 20)])) {
        sampler.sample(stamp);
      }
      sampler.cancel(reason);

      const snapshot = cancelledOf(sampler.snapshot());
      expect(snapshot.reason, reason).toBe(reason);
      expect(snapshot.samples, reason).toBe(5);
      expect(rowText(snapshot)).toContain(`cancelled: ${CANCEL_TEXT[reason]}`);

      // A cancelled run is over: later frames cannot revive it or change what it says.
      sampler.sample(4000);
      expect(sampler.snapshot()).toEqual(snapshot);
    }
  });

  it('leaves a completed result visible and labelled until the next P', () => {
    const sampler = new FrameSampler();
    sampler.start(0, CUB, SIZE);
    for (const stamp of stamps([...warmup(), ...repeats(300, 20), 60])) {
      sampler.sample(stamp);
    }
    const completed = sampler.snapshot();
    expect(statsOf(completed).samples).toBe(300);

    // M after the run: nothing in flight to cancel, so the completed result stays.
    sampler.cancel('aircraft');
    const after = sampler.snapshot();
    expect(after.phase).toBe('completed');
    expect(after.phase === 'completed' ? after.aircraft : '').toBe(CUB);
    expect(rowText(after)).toContain(`done   ${CUB}`);
    expect(rowText(after)).toBe(rowText(completed));

    // And P replaces it with a run of its own.
    sampler.start(20_000, RANGER, SIZE);
    expect(sampler.snapshot().phase).toBe('sampling');
  });

  it('ignores a frame before a run has started', () => {
    const sampler = new FrameSampler();
    sampler.sample(16);
    expect(sampler.snapshot()).toEqual({ phase: 'idle' });
    expect(perfRows(sampler.snapshot())).toEqual([]);
  });
});

describe('the three rows the HUD gains', () => {
  it('adds none at all until a run, a result or a cancellation exists', () => {
    expect(perfRows({ phase: 'idle' })).toEqual([]);
  });

  it('says what is being measured, at which resolutions, and for how long', () => {
    const sampler = new FrameSampler();
    sampler.start(0, RANGER, SIZE);
    for (const stamp of stamps([...warmup(), ...repeats(10, 20)])) {
      sampler.sample(stamp);
    }
    expect(perfRows(sampler.snapshot())).toEqual([
      { label: 'Frame test', value: `sampling 8 s of frame time   ${RANGER}   2.2 / 8.0 s` },
      { label: 'Frame size', value: '1536 x 864 CSS   1920 x 1080 drawing buffer' },
      { label: 'Frame time', value: 'n 10   0 interruptions   P restarts' },
    ]);
  });

  it('reports n, mean, p50, p95, max, both FPS figures and the interruption count', () => {
    const intervals = [
      ...warmup(),
      ...repeats(100, 24),
      ...repeats(90, 32),
      ...repeats(10, 72),
      60,
    ];
    expect(perfRows(drive(intervals, CUB))).toEqual([
      { label: 'Frame test', value: `done   ${CUB}` },
      { label: 'Frame size', value: '1536 x 864 CSS   1920 x 1080 drawing buffer' },
      {
        label: 'Frame time',
        value:
          'n 200   mean 30.00 ms   p50 24.00   p95 32.00   max 72.00 ms   ' +
          'mean 33.3 fps   p95-equiv 31.3 fps   0 interruptions',
      },
    ]);
  });

  it('says why an invalid run was not measured', () => {
    expect(perfRows(drive([...warmup(), ...repeats(99, 60), 100]))).toEqual([
      { label: 'Frame test', value: `invalid   ${RANGER}` },
      { label: 'Frame size', value: '1536 x 864 CSS   1920 x 1080 drawing buffer' },
      { label: 'Frame time', value: 'n 99   fewer than 100 samples   0 interruptions' },
    ]);

    const stuttered = invalidOf(drive([...warmup(), 400, ...repeats(230, 25), 60]));
    expect(perfRows(stuttered)[2]?.value).toBe(
      `n ${stuttered.samples}   1 interval over 250 ms   1 interruption`,
    );

    const unusable = invalidOf(drive([...warmup(), ...repeats(240, 25), 60].fill(0, 60, 61)));
    expect(perfRows(unusable)[2]?.value).toBe(
      `n ${unusable.samples}   1 unusable interval   1 interruption`,
    );
  });

  it('names a cancelled run and its reason, and still shows both resolutions', () => {
    const sampler = new FrameSampler();
    sampler.start(0, RANGER, SIZE);
    for (const stamp of stamps([...warmup(), ...repeats(5, 20)])) {
      sampler.sample(stamp);
    }
    sampler.cancel('resize');
    expect(perfRows(sampler.snapshot())).toEqual([
      { label: 'Frame test', value: `cancelled: window resized   ${RANGER}` },
      { label: 'Frame size', value: '1536 x 864 CSS   1920 x 1080 drawing buffer' },
      { label: 'Frame time', value: 'n 5   run discarded   P restarts' },
    ]);
  });

  it('shows `--` for a dimension a host could not report', () => {
    const sampler = new FrameSampler();
    sampler.start(0, RANGER, {
      cssWidth: Number.NaN,
      cssHeight: Number.NaN,
      bufferWidth: 1920,
      bufferHeight: 1080,
    });
    expect(perfRows(sampler.snapshot())[1]?.value).toBe(
      '-- x -- CSS   1920 x 1080 drawing buffer',
    );
  });
});
