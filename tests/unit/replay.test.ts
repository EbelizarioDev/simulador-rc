import { readFileSync } from 'node:fs';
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
 * The CPU budget for a ten-minute replay spent on the wheels, milliseconds.
 *
 * R3-002 from the T6c slice-1 review: nothing proved that a replay which spends
 * its time grounded stays inside a budget, and the air budget of 3,000 ms cannot
 * cover it — a step with wheels costs 27-33 us against 1.1-1.3 us in the air,
 * because the contact solver sweeps three coupled contacts thirty times. This
 * budget is measured and then stated, not inherited from the air case.
 *
 * Measured on this host, three runs of the test below **alone**: **6,620 / 7,375 /
 * 7,270 ms** of CPU — 44-49 us per grounded step, against 0.35 s for the same
 * 150,000 steps in the air. With the whole suite running beside it in the same
 * process the same replay read **10,305 ms**, which is the number the budget has
 * to survive, because `process.cpuUsage()` counts the work the process did and
 * not the work this replay did (T10's documented limit).
 *
 * The budget is **18,000 ms**: 1.7x the worst reading observed and 2.4x the
 * solo cost. It is not the air case's 3,000 ms, which would fail a correct
 * implementation every time. What it catches is a slower per-step collapse, not
 * the one T7 fixed, and the measurements say where the line sits. A grounded step
 * costs ~43.6 us against ~1.6 us in the air; putting T7's +35 us of derived work
 * back on every step takes this replay to **12,815 ms**, still inside the 18,000 —
 * that magnitude is the **air** budget's to catch, and it does: the same
 * regression reads **6,838.82 ms** against its 3,000. This line first trips at
 * roughly **77 us of added cost per step**, a total of ~121 us, 2.7-3x the
 * grounded step. So what it catches is a step that loses the airborne rejection
 * outright, or that pays a solve of that size on every step; the cheaper
 * regressions still belong to the guard that can see them.
 */
const GROUNDED_BUDGET_MS = 18_000;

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
    'replays ten minutes of flight in the CPU time its 150,000 steps cost',
    () => {
      const aircraft = load();
      const initial = trimmed(aircraft);
      const stick = trimStick(aircraft);
      const script: InputScript = [
        { atSeconds: 0, controls: stick },
        { atSeconds: 120, controls: { ...stick, elevator: 0.05 } },
        { atSeconds: 300, controls: { ...stick, aileron: 0.2 } },
      ];

      // Measure the work the simulator does, not the time the scheduler refused to
      // give it. `process.cpuUsage()` counts the user + system CPU time the whole
      // Node process spent between the two readings; the scheduler's taste for
      // running something else adds wall clock and nothing here. That difference is
      // what turned this guard red on a host at load average 25–66 on 12 cores —
      // 4,401 ms of wall clock here — while the same file passed alone at 2,350 ms.
      //
      // The scope is the process, not this test: whatever else Vitest runs in the
      // same worker is inside the reading too, so CPU time is far less sensitive to
      // a loaded host than wall clock, and it is not immune to other work sharing
      // this process.
      const startedCpu = process.cpuUsage();
      const result = replay({ aircraft, initial, script, durationSeconds: 600 });
      const spent = process.cpuUsage(startedCpu);
      const cpuMs = (spent.user + spent.system) / 1_000;

      expect(result.steps).toBe(150_000);
      expect(result.finalState.time).toBeCloseTo(600, 6);
      expect(result.frames.length).toBe(TELEMETRY_CAPACITY);

      // M1's criterion is literally this: a ten-minute flight replays in under a
      // second. Ten minutes is 150,000 fixed steps, and the cost that used to sit
      // in each one was the trim solve recomputed inside `aerodynamicMoment` —
      // 34.8 µs of a 36.7 µs step. Derived once per `Aircraft`, the step costs
      // ~2 µs, and this replay takes 0.35 s of wall clock on an idle host.
      //
      // The CPU reading for the same replay measured 0.59–1.66 s over ten runs on
      // this host (load average 1.6–66 on 12 cores), because CPU time counts the
      // work the process did and not the time it sat in a run queue — and still
      // carries anything else running in that process. Wall clock was the wrong
      // instrument for a guard: on the same host it reported 4,401 ms while the file
      // passed alone at 2,350 ms, because the scheduler had withheld four seconds of
      // a 5.5 s run.
      //
      // The budget is 3,000 ms and not the criterion's 1,000 because the reading is
      // per process, not per replay: 1,660 ms of it was already observed before
      // anything was wrong, so a one-second budget would fail a correct
      // implementation on this host. Three seconds is 3x the criterion and 1.8x the
      // worst observed CPU run, and it still fails the regression the criterion is
      // about: put the per-step derived work back and the same replay costs
      // 4.1–5.5 s of CPU, a factor, not milliseconds.
      expect(cpuMs).toBeLessThan(3_000);
    },
    30_000,
  );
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
    const startedCpu = process.cpuUsage();
    const result = replay({
      aircraft,
      initial,
      script,
      durationSeconds: 600,
      onSample: (frame) => {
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
      },
    });
    const spent = process.cpuUsage(startedCpu);
    const cpuMs = (spent.user + spent.system) / 1_000;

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
    expect(cpuMs).toBeLessThan(GROUNDED_BUDGET_MS);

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
