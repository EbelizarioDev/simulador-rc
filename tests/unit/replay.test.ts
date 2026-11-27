import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { describe, expect, it } from 'vitest';

import { STILL_AIR } from '../../src/core/atmosphere';
import { validateAircraft, type Aircraft } from '../../src/core/aircraft';
import {
  NEUTRAL_CONTROLS,
  thrustForce,
  type ControlInputs,
} from '../../src/core/forces';
import { quatFromAxisAngle, vec3 } from '../../src/core/frames';
import { WHEEL_IDS, clearances } from '../../src/core/ground';
import { initialState, type FlightState } from '../../src/core/simulation';
import { trimPoint, type TrimPoint } from '../../src/core/trim';
import {
  TELEMETRY_CAPACITY,
  TELEMETRY_PERIOD_SECONDS,
  TELEMETRY_WINDOW_SECONDS,
  type TelemetryFrame,
} from '../../src/sim/telemetry';
import {
  replay,
  type InputScript,
  type InputScriptEntry,
} from '../../src/sim/replay';

/**
 * The two replay budgets, stated in **calibration units** instead of milliseconds.
 *
 * R3-002, three rounds in. The first guard here was wall clock, and it failed on a
 * loaded host — 4,401 ms for a replay that cost 0.8 s of work. T10 changed it to CPU
 * time on the thread that runs the replay (`process.threadCpuUsage`), so that another
 * worker's CPU stopped being charged to this replay, and it still failed
 * intermittently, because CPU *seconds* are not a fixed unit either: a core under load
 * clocks down, a busy hyperthread sibling halves the instructions it retires, and the
 * same replay that costs 467–502 ms alone read **1,814–2,054 ms** with the suite
 * beside it and **3,739 ms** in one run at load average 8.36 — red against the air
 * budget for code nobody had slowed down.
 *
 * What the guard measures now is a **ratio**: the replay's own thread CPU divided by
 * the CPU of a fixed arithmetic loop measured on the same thread, in the same run,
 * immediately before and after it (`charge` below). One pass of that loop is the unit.
 * Contention inflates both numbers and cancels, and what is left is the thing a budget
 * is for — how much work the replay does.
 *
 * The thresholds are the ones this file has always asserted, re-expressed and not
 * moved:
 *
 * - One calibration pass cost **248.7 ms** on this host, the mean of the ten brackets
 *   measured beside these two replays in the same runs (five solo runs of this file,
 *   226.0–272.0 ms).
 * - Air: **3,000 / 248.7 = 12.06 units**. Taxi: **18,000 / 248.7 = 72.38 units**.
 * - 12.06 units is 3,000 ms of a thread running at this host's speed, which is exactly
 *   what the old assertion said. Nothing was rounded up, and the worst reading taken
 *   with the suite beside it (3.83 units, 2,680.8 ms) leaves **3.1x**, where that same
 *   reading left 1.1x in milliseconds — and the 1,814–2,054 ms the guard saw before
 *   this round left 1.4x.
 *
 * Measured on this host, five runs of this file **alone** (load average 2.1–2.5 on
 * twelve cores): air **435.6–663.2 ms / 1.93–2.68 units**, taxi **5,449.7–7,056.6 ms /
 * 22.9–26.3 units**. Five runs of the whole suite beside it (load average 2.3–8.5): air
 * **1,830.5–2,680.8 ms / 2.61–3.83 units**, taxi **6,426.8–8,145.1 ms / 24.0–28.6
 * units** — all green. The milliseconds moved by up to 4x with the load; the units did
 * not. The residue of about 1.4x on the air case is real, is not caused by the clock,
 * and is stated below.
 *
 * The taxi budget is 72.38 units and not the air case's 12.06 because a step with
 * wheels costs 39 us against 3.1 us in the air: the contact solver sweeps three coupled
 * contacts thirty times. That budget was measured and then stated, never inherited from
 * the air case, and its ratio is derived the same way.
 *
 * What a ratio does **not** catch, said plainly: a slowdown that hits the calibration
 * and the replay equally divides out. That is acceptable here because the calibration
 * is a fixed loop of integer multiplications and one modulo — it is not the model,
 * nothing under `src/` can make it cost more, and a regression in a step, in the contact
 * solver or in the trim solve lands on the replay's side of the division only. What the
 * ratio also does not remove is cache and memory pressure, which the replay pays and the
 * calibration (all registers, no array, no object) does not; that is the ~1.4x residual
 * above, and the reason the margins stay where they are instead of shrinking to nothing.
 *
 * How far the lines actually sit was probed in scratch copies of this tree with this file
 * untouched, per-step work multiplied: **4x trips the taxi** (80.24 units against 72.38) and
 * the air guard needs **10x** (14.36 against 12.06), while T7's regression — the trim solve
 * back on every `aerodynamicMoment` call — is red at **18.7 units**. That is the size of
 * regression these budgets were sized for, and a doubling of the per-step work deliberately
 * fits inside the margin: 2x per step reads 3.67 units on the air replay and 46.6 on the
 * taxi, both green, exactly as it did before this change (the round that introduced the
 * thread reading recorded 838 ms and 11,163 ms for a doubled step). A 6x margin is a 6x
 * margin — a factor that sits inside a budget by construction cannot be made to trip it
 * without moving the budget, and moving it is the change these three rounds refused. The
 * full table is in the T14 entry of `odd/tasks/flight-core.md`.
 */

/** The limit this guard has always asserted for a ten-minute taxi, milliseconds. */
const GROUNDED_LIMIT_MS = 18_000;

/** The limit it has always asserted for a ten-minute flight in the air, milliseconds. */
const AIR_LIMIT_MS = 3_000;

/**
 * What one calibration pass cost on this host, milliseconds: the divisor behind both
 * thresholds above.
 *
 * 248.7 is the mean of the ten brackets measured beside the two replays across the five
 * solo runs (226.0–272.0 ms). A measured value and not a round number: rounding it up
 * would loosen both budgets, and rounding it down would fail a correct replay. Its spread
 * of ~10 % moves the effective limit by far less than the 3.1x margin.
 */
const CALIBRATION_MS_ON_THIS_HOST = 248.7;

/** A ten-minute taxi, in calibration units: 18,000 ms of this host's speed. */
const GROUNDED_BUDGET_UNITS = GROUNDED_LIMIT_MS / CALIBRATION_MS_ON_THIS_HOST;

/** Ten minutes in the air, in calibration units: 3,000 ms of this host's speed. */
const AIR_BUDGET_UNITS = AIR_LIMIT_MS / CALIBRATION_MS_ON_THIS_HOST;

const RAW = readFileSync(
  new URL('../../src/data/aircraft/ranger-v2-1220.json', import.meta.url),
  'utf8',
);

function load(): Aircraft {
  return validateAircraft(JSON.parse(RAW));
}

function trimOf(aircraft: Aircraft): TrimPoint {
  return trimPoint(aircraft);
}

function trimmed(aircraft: Aircraft): FlightState {
  const trim = trimOf(aircraft);
  return initialState({
    // 4,000 m up: the ten-minute script banks and descends 2,921 m, so it has to
    // start above that. Started at 50 m it touches down and spends the rest of the
    // 600 s rolling, which a step pays for at 27-33 µs (20,000-step runs on this
    // host; 38-46 µs on another) against 1.1-1.3 µs in the air — the cost this
    // test's budget is not for.
    position: vec3(0, 0, -4000),
    velocity: vec3(trim.speedMs, 0, 0),
    attitude: quatFromAxisAngle(vec3(0, 1, 0), trim.alphaRad),
    thrust: thrustForce(aircraft, trim.throttle, trim.speedMs),
  });
}

function trimStick(aircraft: Aircraft): ControlInputs {
  return { ...NEUTRAL_CONTROLS, throttle: trimOf(aircraft).throttle };
}

function at(frames: readonly TelemetryFrame[], index: number): TelemetryFrame {
  const frame = frames[index];
  if (frame === undefined) {
    throw new Error(`no telemetry frame at ${index} (${frames.length} recorded)`);
  }
  return frame;
}

/** One CPU-time reading, in microseconds, in the shape both Node instruments use. */
interface CpuReading {
  readonly user: number;
  readonly system: number;
}

/**
 * Whether this runtime can attribute CPU time to the thread that spent it.
 *
 * `process.threadCpuUsage` arrived in Node 23 and the README supports Node 22.18,
 * so the instrument is chosen at run time rather than assumed. The fallback is
 * documented beside `measureCpu`, because it is a weaker instrument.
 */
const PER_THREAD_CPU = typeof process.threadCpuUsage === 'function';

/** CPU time used by now, or by now less the time `previous` was taken. */
function cpuReading(previous?: CpuReading): CpuReading {
  return PER_THREAD_CPU ? process.threadCpuUsage(previous) : process.cpuUsage(previous);
}

/**
 * Run `work` and report the milliseconds of CPU it cost, with its result.
 *
 * This is the guard's one instrument, read by `charge` for the work and for the
 * calibration beside it, so the two budget tests and the test that pins the instrument
 * all measure the same way. What it counts is the CPU time of
 * the thread that runs the fixed steps: no waiting in a run queue (that is wall
 * clock, which a parallel suite makes meaningless) and no work on any other
 * thread. On a runtime without `process.threadCpuUsage` it falls back to the
 * process-wide reading, which also carries whatever else the process was doing —
 * the inflation R3-002 is about, and the reason the fallback is a documented
 * step down rather than the default.
 */
function measureCpu<T>(work: () => T): { readonly value: T; readonly cpuMs: number } {
  const started = cpuReading();
  const value = work();
  const spent = cpuReading(started);
  return { value, cpuMs: (spent.user + spent.system) / 1_000 };
}

/**
 * Steps in one calibration pass: the fixed workload every budget is divided by.
 *
 * CPU seconds are not a stable unit on this host. Reading them per thread removed
 * the neighbours inside the process, and what it did not remove is the speed of
 * the core the thread runs on: at twelve files in twelve workers the same air
 * replay reads 467–502 ms alone and 1,814–2,054 ms with the suite beside it, and
 * one run at load average 8.36 read **3,739 ms** against a 3,000 ms budget for a
 * replay nobody had slowed down. A saturated core clocks down and a busy
 * hyperthread sibling halves the instructions it retires, and both of those inflate
 * CPU *seconds* — the same work costs more of them.
 *
 * A ratio does not inflate. Measuring the host's current speed beside the replay, on
 * the same thread and in the same run, and dividing by it moves both numbers
 * together, so the assertion is "this replay costs about this many calibration
 * passes" and contention cancels. 20,000,000 steps costs about 249 ms here, so the
 * one-millisecond grain of `process.threadCpuUsage` is 0.4 % of a single reading; a
 * shorter pass would spend a measurable share of its own reading on that grain.
 */
const CALIBRATION_STEPS = 20_000_000;

/**
 * Steps in the pass run before anything is timed, so the loop is already compiled.
 *
 * Without it the first calibration pays V8's first pass over the loop and reads
 * high, which is the direction that would loosen a budget instead of tightening it.
 */
const CALIBRATION_WARMUP_STEPS = 1_000_000;

/**
 * One pass of the calibration loop, and the state it must end in.
 *
 * The loop is deliberately dull and allocation-free: a 32-bit LCG step whose state
 * stays under 2^53, one multiply, one modulo and one increment per iteration, no
 * array, no object, no property load, nothing to allocate and nothing to cache. So
 * what it samples is the core itself — its frequency and how much of its retire
 * width the sibling hyperthread is taking — rather than the cache the replay also
 * depends on.
 *
 * Its cost varies with the host — that is the point — and its output does not:
 * `calibrationPass(n)` ends on `CALIBRATION_SINK` for the fixed n below, every time,
 * which is what makes a shortened or elided loop a failing test rather than a
 * silently cheaper unit.
 */
function calibrationPass(steps: number): number {
  let state = 1;
  for (let index = 0; index < steps; index += 1) {
    state = (state * 48_271) % 2_147_483_647;
  }
  return state;
}

/** Where a full calibration pass must end: the proof that the loop really ran. */
const CALIBRATION_SINK = 66_941_813;

/** One measurement in calibration units, with what it took to get there. */
interface Charge<T> {
  /** What the charged work returned. */
  readonly value: T;
  /** This thread's user + system CPU while the work ran, milliseconds. */
  readonly cpuMs: number;
  /** This thread's CPU for one calibration pass beside the work, milliseconds. */
  readonly calibrationMs: number;
  /** The measurement: `cpuMs / calibrationMs`, the unit both budgets are stated in. */
  readonly units: number;
}

/**
 * Run `work` and charge it in calibration units, with its result.
 *
 * This is the one place either budget reads a clock, and the only difference from
 * `measureCpu` alone is that the host's current speed is measured around it: one
 * calibration pass before the work, one after, averaged, and the work divided by
 * that. Both ends are priced because a taxi takes 6–10 s of this thread's CPU, long
 * enough for the host to change speed while it runs; the mean prices the window
 * instead of one of its corners.
 *
 * What this does **not** catch is a slowdown that hits the calibration and the replay
 * equally, because it divides by it — a change that makes every arithmetic loop on
 * this host slower lands in both terms and cancels. That is acceptable here and only
 * here: the calibration is a fixed loop of multiplications and one modulo, not the
 * model, so nothing a replay does — a step function, the contact solver, the trim
 * solve — can make the calibration cost more. A regression in the replay's own work
 * shows up as more units, and that is what both budgets are for.
 */
function charge<T>(work: () => T): Charge<T> {
  calibrationPass(CALIBRATION_WARMUP_STEPS);
  const before = measureCpu(() => calibrationPass(CALIBRATION_STEPS)).cpuMs;
  const { value, cpuMs } = measureCpu(work);
  const after = measureCpu(() => calibrationPass(CALIBRATION_STEPS)).cpuMs;
  const calibrationMs = (before + after) / 2;
  return { value, cpuMs, calibrationMs, units: cpuMs / calibrationMs };
}

/**
 * A sibling thread that spends `workerData.milliseconds` of its own CPU and says so.
 *
 * The burn is counted in CPU rather than in wall clock, so a loaded host can only
 * make it last longer, never make it smaller — which is what lets the test assert
 * that the burn really happened. The shared flag goes 1 when the burn starts and 2
 * when it ends, so a test can hold it open across a whole CPU reading without
 * polling a clock from the thread that is measuring. `Atomics.wait` is how the
 * measuring thread stays out of the way while the other one burns: blocked is not
 * CPU time.
 */
const BURNER_SOURCE = `
const { workerData } = require('node:worker_threads');
const flag = new Int32Array(workerData.sab);
const started = process.threadCpuUsage();
let x = 1;
Atomics.store(flag, 0, 1);
Atomics.notify(flag, 0);
for (;;) {
  for (let index = 0; index < 10_000; index += 1) {
    x += Math.sqrt(index);
  }
  const spent = process.threadCpuUsage(started);
  if ((spent.user + spent.system) / 1_000 >= workerData.milliseconds) {
    break;
  }
}
if (x < 0) {
  throw new Error('unreachable');
}
Atomics.store(flag, 0, 2);
Atomics.notify(flag, 0);
`;

/** Block this thread until the shared flag holds `value`, or fail the test. */
function awaitFlag(flag: Int32Array, value: number): void {
  const deadline = Date.now() + 20_000;
  while (Atomics.load(flag, 0) !== value) {
    if (Date.now() > deadline) {
      throw new Error(`the burner never reached flag ${value}`);
    }
    Atomics.wait(flag, 0, Atomics.load(flag, 0), 5);
  }
}

/** The isolation test below is only meaningful where CPU can be read per thread. */
const itThreadCpu: typeof it = PER_THREAD_CPU ? it : (it.skip as typeof it);

describe('replay from an input script', () => {
  it('starts where it was told to and steps the core at its own fixed step', () => {
    const aircraft = load();
    const initial = trimmed(aircraft);
    const script: InputScript = [{ atSeconds: 0, controls: trimStick(aircraft) }];
    const result = replay({ aircraft, initial, script, durationSeconds: 2 });

    expect(result.steps).toBe(500);
    expect(at(result.frames, 0).time).toBe(0);
    expect(at(result.frames, 0).position).toEqual(initial.position);
    expect(result.finalState.time).toBeCloseTo(2, 9);
  });

  it('is pure: the same script twice gives identical samples and trajectory', () => {
    const aircraft = load();
    const initial = trimmed(aircraft);
    const stick = trimStick(aircraft);
    const script: InputScript = [
      { atSeconds: 0, controls: stick },
      { atSeconds: 1.5, controls: { ...stick, elevator: 0.35 } },
      { atSeconds: 3, controls: { ...stick, aileron: -0.4 } },
      { atSeconds: 4.5, controls: { ...stick, rudder: 0.6, throttle: 0.8 } },
    ];

    const collect = (): {
      sampled: TelemetryFrame[];
      window: readonly TelemetryFrame[];
      finalState: FlightState;
    } => {
      const sampled: TelemetryFrame[] = [];
      const result = replay({
        aircraft,
        initial,
        script,
        durationSeconds: 6,
        atmosphere: STILL_AIR,
        onSample: (frame) => sampled.push(frame),
      });
      return { sampled, window: result.frames, finalState: result.finalState };
    };

    const first = collect();
    const second = collect();

    // The purity contract is the retained 5 s window plus the final trajectory,
    // not the whole six-second trace: `frames` is the same ring buffer the live
    // recorder hands out (`S6`: 5 s at 100 Hz), and it is the only thing a
    // diagnosis is allowed to see. It holds the last 500 boundaries, 1.01 s to
    // 6.00 s, so it is a window and not the trace.
    expect(first.window.length).toBe(TELEMETRY_CAPACITY);
    expect(at(first.window, 0).time).toBeCloseTo(
      6 - TELEMETRY_WINDOW_SECONDS + TELEMETRY_PERIOD_SECONDS,
      9,
    );
    expect(at(first.window, first.window.length - 1).time).toBeCloseTo(6, 9);
    // Every boundary over the six seconds was sampled, one per 10 ms: 601 of
    // them, which is what makes the window above a truncation and not a loss.
    expect(first.sampled.length).toBe(6 * 100 + 1);
    expect(second.sampled).toEqual(first.sampled);
    expect(second.window).toEqual(first.window);
    expect(second.finalState).toEqual(first.finalState);
  });

  it('hands every sample to onSample, not just the ones the window still holds', () => {
    const aircraft = load();
    const stick = trimStick(aircraft);
    const sampled: TelemetryFrame[] = [];
    const result = replay({
      aircraft,
      initial: trimmed(aircraft),
      script: [{ atSeconds: 0, controls: stick }],
      durationSeconds: 6,
      onSample: (frame) => sampled.push(frame),
    });

    // 601 boundaries over six seconds against a 500-frame ring: a consumer of
    // `onSample` sees the whole trace even though `frames` keeps only 5 s.
    expect(sampled.length).toBe(6 * 100 + 1);
    expect(sampled.map((frame) => frame.time)).toEqual(
      sampled.map((_, index) => index / 100),
    );
    expect(sampled.slice(-result.frames.length)).toEqual(result.frames);

    // The callback is an observation point, not an input: passing one cannot move
    // the flight, so the same replay without it lands in the same place.
    const withoutCallback = replay({
      aircraft,
      initial: trimmed(aircraft),
      script: [{ atSeconds: 0, controls: stick }],
      durationSeconds: 6,
    });
    expect(result.frames).toEqual(withoutCallback.frames);
    expect(result.finalState).toEqual(withoutCallback.finalState);
  });

  it('applies each input from the simulated time it names, within one sample', () => {
    const aircraft = load();
    const initial = trimmed(aircraft);
    const stick = trimStick(aircraft);
    const script: InputScript = [
      { atSeconds: 0, controls: stick },
      { atSeconds: 2, controls: { ...stick, aileron: 0.5 } },
      { atSeconds: 3, controls: stick },
    ];
    const result = replay({ aircraft, initial, script, durationSeconds: 4 });
    const frames = result.frames;

    expect(at(frames, 0).channels.aileron).toBe(0);
    expect(at(frames, 0).rates.x).toBe(0);

    const firstRolling = frames.findIndex((frame) => frame.channels.aileron !== 0);
    expect(firstRolling).toBeGreaterThan(-1);
    const rolling = at(frames, firstRolling);
    expect(rolling.time).toBeGreaterThanOrEqual(2);
    expect(rolling.time).toBeLessThanOrEqual(2 + TELEMETRY_PERIOD_SECONDS + 1e-9);
    for (const frame of frames.slice(0, firstRolling)) {
      expect(frame.channels.aileron).toBe(0);
    }

    // The aileron is actually flying the aircraft by half a second later.
    const halfLater = at(frames, Math.min(firstRolling + 50, frames.length - 1));
    expect(Math.abs(halfLater.rates.x)).toBeGreaterThan(0.05);

    const released = frames.findIndex((frame) => frame.time > 3 && frame.channels.aileron === 0);
    expect(released).toBeGreaterThan(-1);
    expect(at(frames, released).time).toBeLessThanOrEqual(3 + TELEMETRY_PERIOD_SECONDS + 1e-9);
  });

  it('rejects a script that is not ordered by simulated time', () => {
    const aircraft = load();
    const script: InputScript = [
      { atSeconds: 1, controls: NEUTRAL_CONTROLS },
      { atSeconds: 0.5, controls: NEUTRAL_CONTROLS },
    ];
    expect(() =>
      replay({ aircraft, initial: trimmed(aircraft), script, durationSeconds: 2 }),
    ).toThrow(/ordered/);
  });

  it(
    'replays ten minutes of flight in the CPU time its 150,000 steps cost on this thread',
    () => {
      const aircraft = load();
      const initial = trimmed(aircraft);
      const stick = trimStick(aircraft);
      const script: InputScript = [
        { atSeconds: 0, controls: stick },
        { atSeconds: 120, controls: { ...stick, elevator: 0.05 } },
        { atSeconds: 300, controls: { ...stick, aileron: 0.2 } },
      ];

      // Measure the work the fixed steps cost, not the time the world took to run them
      // or the speed the world was running at. `charge` reads this thread's user +
      // system CPU around the replay through `process.threadCpuUsage()`, and divides it
      // by a calibration pass measured on the same thread just before and just after:
      // `units` is how many calibration passes this replay cost.
      //
      // Both halves were needed, and both are R3-002. CPU time instead of wall clock
      // stopped the guard from reading the scheduler. The thread instead of the process
      // stopped it from reading the other threads of the worker: at twelve files in
      // twelve forked workers the process-wide reading reported 2,304–4,741 ms for a
      // replay that costs 467–502 ms alone, and one of those runs was red for code
      // nobody had slowed down. The calibration stopped it from reading the host's
      // clocks: with twelve busy cores this same replay reads 1,830–2,681 ms of CPU and
      // 2.61–3.83 units, and only the second number is a statement about the replay.
      const { value: result, units } = charge(() =>
        replay({ aircraft, initial, script, durationSeconds: 600 }),
      );

      expect(result.steps).toBe(150_000);
      expect(result.finalState.time).toBeCloseTo(600, 6);
      expect(result.frames.length).toBe(TELEMETRY_CAPACITY);

      // M1's criterion is literally this: a ten-minute flight replays in under a
      // second. Ten minutes is 150,000 fixed steps; the cost that used to sit in each
      // one was the trim solve recomputed inside `aerodynamicMoment` — 34.8 µs of a
      // 36.7 µs step — and derived once per `Aircraft`, the step costs ~3 µs. This
      // replay is 1.93–2.68 units alone, which is 435–663 ms of thread CPU and 0.35 s
      // of wall clock on an idle host (recorded, not asserted).
      //
      // The budget is 12.06 units — 3,000 ms of this host's speed, the number this
      // assertion has always carried — and not the criterion's 1,000 ms, because the
      // reading is a thread and not the replay: the test's own work and the JIT are in
      // it, and a replay whose work costs 467–502 ms reads 1,830–2,681 ms of CPU with
      // twelve workers beside it. `charge` is what keeps that inflation out of the
      // verdict; the measured range is in the budget docblock above.
      //
      // It still fails the regression the criterion is about: with T7's per-step solve
      // put back in a scratch copy of this tree, this file untouched, the same replay
      // reads 4,642 ms of thread CPU, which is 18.7 units against 12.06. It does not
      // fail a 2x per-step workload (3.7 units, green) and never did: the budget is
      // about six times what this replay costs, before and after the ratio.
      expect(units).toBeLessThan(AIR_BUDGET_UNITS);
    },
    30_000,
  );
});

/**
 * The guard is only worth its budget if it reads the replay and nothing else, so
 * this pins the instrument instead of trusting it.
 *
 * The failure it is about is measurable and was measured: with the process-wide
 * reading the same ten-minute replay reported 2,304–4,741 ms depending on what
 * else the process was doing, against 596 ms alone — a guard whose verdict is
 * decided by its neighbours. The burner below puts a known burn on another thread
 * of the same process and holds it open across the whole reading, so the two
 * instruments disagree by construction rather than by luck.
 *
 * Since the budgets are charged as a ratio, this pins both terms of the division: the
 * burn may not reach the replay's reading, and it may not reach the calibration taken
 * beside it either. Measured here, the sibling in flight takes the calibration bracket
 * to as much as 307 ms where the same bracket reads 226–272 ms without it — that is
 * the hyperthread effect the budget docblock prices in, and it is why the charge is
 * compared against a tenth of a pass rather than against nothing. The charge for this
 * 500-step replay reads 0.007–0.033 units with the burn open, against the 0.25 line.
 */
describe('the CPU a replay is charged for', () => {
  itThreadCpu(
    'charges the replay for its own thread and not for another thread of the process',
    async () => {
      const aircraft = load();
      const stick = trimStick(aircraft);
      const script: InputScript = [{ atSeconds: 0, controls: stick }];
      const burnMs = 400;

      const flag = new Int32Array(new SharedArrayBuffer(4));
      const worker = new Worker(BURNER_SOURCE, {
        eval: true,
        workerData: { sab: flag.buffer, milliseconds: burnMs },
      });
      try {
        awaitFlag(flag, 1);
        const processStarted = process.cpuUsage();
        const charged = charge(() => {
          const replayed = replay({
            aircraft,
            initial: trimmed(aircraft),
            script,
            durationSeconds: 2,
          });
          // Stay in the reading until the burn is over: the point is to make the
          // other thread's CPU land inside this window, and blocking here keeps
          // this thread's own share of that window at nothing.
          awaitFlag(flag, 2);
          return replayed;
        });
        const processSpent = process.cpuUsage(processStarted);
        const processCpuMs = (processSpent.user + processSpent.system) / 1_000;

        expect(charged.value.steps).toBe(500);
        // The burn was real and the window covered it: the process-wide reading is
        // what the budget used to be asserted on, and the other thread dominates it.
        expect(processCpuMs).toBeGreaterThanOrEqual(burnMs / 2);
        // The reading the budget is asserted on did not see a millisecond of it.
        expect(charged.cpuMs).toBeLessThan(burnMs / 2);
        // And in the unit the budgets are written in: this replay costs 0.007–0.033 of
        // a calibration pass, and the burn alone is worth about 1.6 passes, so a charge
        // that had picked up real work from the other thread would land far above 0.25.
        // Measured in a scratch copy with the whole instrument reading the process
        // again: red here at 0.438 — and the absolute check above would have passed at
        // 166.86 < 200 in that same run, so this is the assertion that catches a
        // process-wide instrument. What it does not catch alone is a calibration read
        // process-wide while the work is read per thread — measured at 0.052 units,
        // green — which is why the absolute check above stays rather than being
        // replaced by the ratio.
        expect(charged.units).toBeLessThan(0.25);
      } finally {
        await worker.terminate();
      }
    },
    30_000,
  );
});

/**
 * The calibration is the unit both budgets are charged in, so its own shape is
 * asserted: a workload that could be shortened, elided or made to depend on the
 * clock would quietly move every limit derived from it.
 */
describe('the calibration every replay budget is charged against', () => {
  it('runs a fixed workload that always ends in the same place', () => {
    expect(calibrationPass(CALIBRATION_STEPS)).toBe(CALIBRATION_SINK);
    expect(calibrationPass(CALIBRATION_STEPS)).toBe(CALIBRATION_SINK);
  });

  it('charges work by dividing its CPU by the calibration taken beside it', () => {
    // The workload under the meter is one calibration pass measured with the same
    // instrument on the same thread, so it is charged about one unit: a ratio that
    // could not reproduce the pass it is built from would not reproduce today's
    // 3,000 and 18,000 ms limits either. The band is wide because the host's speed
    // can move between the two brackets and the work between them; what it rules
    // out is a charge that is constant, or one that is not a ratio at all.
    const measured = charge(() => calibrationPass(CALIBRATION_STEPS));

    expect(measured.calibrationMs).toBeGreaterThan(0);
    expect(measured.value).toBe(CALIBRATION_SINK);
    expect(measured.units).toBeGreaterThan(0.5);
    expect(measured.units).toBeLessThan(2);
  });
});

/**
 * A ten-minute taxi, as an input script: throttle pulses that keep the airframe
 * rolling at a few metres per second, and the pedal weaving it down the strip.
 *
 * Nothing brakes — a replay has no brake channel — so the pulse has to be short
 * enough that the airframe never reaches the speed at which the wing lifts it
 * off the strip: accelerate for a second and a half, coast for eight and a half,
 * and the same cycle for ten minutes. The test proves the airframe stayed
 * grounded instead of trusting the cycle: every sample's wheels are at the
 * plane.
 */
function taxiScript(aircraft: Aircraft): InputScript {
  const entries: InputScriptEntry[] = [];
  for (let start = 0; start < 600; start += 10) {
    entries.push({
      atSeconds: start,
      controls: { ...NEUTRAL_CONTROLS, throttle: 0.35, rudder: 0.2 },
    });
    entries.push({
      atSeconds: start + 1.5,
      controls: { ...NEUTRAL_CONTROLS, throttle: 0, rudder: 0.2 },
    });
    entries.push({
      atSeconds: start + 5,
      controls: { ...NEUTRAL_CONTROLS, throttle: 0, rudder: -0.2 },
    });
  }
  void aircraft;
  return entries;
}

/** The airframe sitting on the strip at rest, level, pointing down it. */
function onTheStrip(aircraft: Aircraft): FlightState {
  return initialState({
    position: vec3(0, 0, -(aircraft.gear.axleHeightBelowCg + aircraft.gear.wheelRadius)),
  });
}

describe('replay on the wheels', () => {
  it('keeps a ten-minute taxi on its wheels, and replays it inside the grounded budget', () => {
    const aircraft = load();
    const initial = onTheStrip(aircraft);
    const script = taxiScript(aircraft);

    let lowest = Number.POSITIVE_INFINITY;
    let highest = Number.NEGATIVE_INFINITY;
    let fastest = 0;
    let travelled = 0;
    let previous = initial;
    const onSample = (frame: TelemetryFrame): void => {
      // The lowest wheel's height above the plane, from the frame's own
      // attitude and position and the gear's own geometry: a grounded sample
      // has it at the plane, and an airborne one has it above.
      const heights = clearances(aircraft, frame);
      const lowestWheel = Math.min(...WHEEL_IDS.map((id) => heights[id]));
      lowest = Math.min(lowest, lowestWheel);
      highest = Math.max(highest, lowestWheel);
      fastest = Math.max(fastest, Math.hypot(frame.velocity.x, frame.velocity.y));
      travelled += Math.hypot(
        frame.position.x - previous.position.x,
        frame.position.y - previous.position.y,
      );
      previous = frame;
    };
    const { value: result, units } = charge(() =>
      replay({ aircraft, initial, script, durationSeconds: 600, onSample }),
    );

    expect(result.steps).toBe(150_000);
    expect(result.finalState.time).toBeCloseTo(600, 6);
    expect(result.frames.length).toBe(TELEMETRY_CAPACITY);
    // It really taxied: it moved, it never left the strip, and it never got near
    // the speed at which this airframe lifts off hands off.
    // It really taxied: it covered more than a kilometre, it never left the
    // strip, and it never got near the speed at which this airframe lifts off
    // hands off.
    expect(travelled).toBeGreaterThan(1000);
    expect(fastest).toBeGreaterThan(1);
    expect(fastest).toBeLessThan(12);
    expect(lowest).toBeGreaterThan(-1e-3);
    expect(highest).toBeLessThan(1e-3);
    // 22.9–26.3 units alone and 24.0–28.6 with the suite beside it, against the 72.38
    // that the old 18,000 ms comes to at the calibration above. The line, its
    // derivation and the regressions it was probed with are in the budget docblock at
    // the top of this file.
    expect(units).toBeLessThan(GROUNDED_BUDGET_UNITS);
  }, 200_000);
});

describe('the input script shape', () => {
  it('names a time and a stick for every entry', () => {
    const entry: InputScriptEntry = {
      atSeconds: 2.5,
      controls: { aileron: 0, elevator: 0.1, rudder: 0, throttle: 0.5 },
    };
    expect(entry.atSeconds).toBe(2.5);
    expect(entry.controls.elevator).toBe(0.1);
  });
});
