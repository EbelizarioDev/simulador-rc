/**
 * Turbulence as a measurement: how far a gust ensemble scatters the flight path.
 *
 * S6 of `odd/tasks/realism-pass.md` says gusts enter as **declared, reproducible
 * day data — intensity measured by trajectory dispersion — never as an "effects"
 * dial**. This file is that measurement, and nothing else: it adds no production
 * behaviour, no coefficient and no dial. The gust field is the core's own
 * (`gustyAir`), the trajectory is the core's own (`step`), and the only thing
 * declared here is a measurement configuration.
 *
 * **The configuration.** No `fly` helper is used, because the harness flies every
 * scenario in still air (`tests/scenario/harness.ts`: "Nothing here steers the
 * aircraft"). Widening that shared behaviour would change the setup of every
 * other scenario, so the loop below is local and steps the public interface:
 *
 * - **Initial state.** The trim state — level path, nose up by the trim angle,
 *   motor already at the thrust that trim costs — the same start every air
 *   scenario uses, so what is measured belongs to the air and not to an entry
 *   manoeuvre.
 * - **Controls.** Held fixed for the whole run: the trim throttle with the sticks
 *   centred. No pilot, no feedback loop, no re-trim: these are open-loop
 *   trajectories, which is what "dispersion" can be measured on without smuggling
 *   a control law into the statistic.
 * - **Day.** The steady wind and the gust RMS the program itself declares for its
 *   windy day (`src/app/flight.ts` and `tools/demo/flight.ts`, `WIND_MEAN` and
 *   `WIND_TURBULENCE`): 2.5 m/s toward +Y and 1.5 m/s RMS per axis. They are
 *   repeated here rather than imported because the scenario suite flies the core,
 *   not the app, and **they are not changed by this file** — a declared day is a
 *   datum, not a tuning knob.
 * - **Ensemble.** Twelve fixed seeds, `GUST_SEEDS` below. The mean wind and the
 *   gust RMS are identical for every seed; the seed fixes only the phases and
 *   frequencies, so the ensemble is twelve draws of *the same declared day*.
 * - **Horizon.** 20 s, sampled every 0.5 s: 40 fixed simulated times
 *   `t = 0.5 … 20 s`. `t = 0` is excluded because every run starts from the same
 *   state and would only dilute the RMS with a zero.
 *
 * **The statistic, exactly.** For seed `s`, its **radial separation** is
 * `sqrt(mean_k |p_s(t_k) - p_mean(t_k)|^2)` — the RMS distance, over the 40 sample
 * times, between that seed's position and the position of the constant-mean-wind
 * trajectory (the same air with `turbulence: 0`, which is the declared day's mean
 * and nothing else). The **ensemble RMS radial distance** is
 * `sqrt(mean_s separation_s^2)`, i.e. the same number pooled over the ensemble.
 * The **terminal endpoint dispersion** is `sqrt(mean_s |p_s(T) - mean_s p_s(T)|^2)`
 * at `T = 20 s`: how far the endpoints are spread about their own centroid, which
 * is the statistic that does not depend on the reference path at all.
 *
 * **Why the numbers are large, stated rather than tuned.** This is open-loop
 * flight in gusty air: a gust leaves the airframe in a shallow bank, the bank turns
 * the path slowly, and the headings accumulated by 20 s are what the terminal
 * dispersion mostly measures. It is also why the pin is a **horizon-dependent**
 * number, and why the growth at 5, 10, 15 and 20 s is pinned with it instead of
 * quoting only the last one.
 */

import { describe, expect, it } from 'vitest';

import { STILL_AIR, constantWind, gustyAir, type Atmosphere } from '../../src/core/atmosphere';
import { magnitude, sub, vec3, type Vec3 } from '../../src/core/frames';
import { FIXED_STEP_SECONDS, step } from '../../src/core/simulation';
import { controls, loadAircraft, trimOf, trimmedState } from './harness';

const aircraft = loadAircraft();
const TRIM = trimOf(aircraft);

/** The declared day: the same steady wind and gust RMS the program offers. */
const WIND_MEAN: Vec3 = vec3(0, 2.5, 0);
const DAY_TURBULENCE = 1.5;
/** A rougher day, to show the measurement answers to the declared intensity. */
const STRONG_TURBULENCE = 3;

/** The fixed ensemble: twelve seeds of one declared day. */
const GUST_SEEDS: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

/** The simulated window and the fixed times it is sampled at. */
const HORIZON_SECONDS = 20;
const SAMPLE_SECONDS = 0.5;
const SAMPLE_COUNT = Math.round(HORIZON_SECONDS / SAMPLE_SECONDS);
const HORIZON_STEPS = Math.round(HORIZON_SECONDS / FIXED_STEP_SECONDS);
const STEPS_PER_SAMPLE = Math.round(SAMPLE_SECONDS / FIXED_STEP_SECONDS);

/**
 * One trajectory, sampled at the fixed times.
 *
 * Copied out of the state as plain numbers: the state is a value, and keeping a
 * reference to it would tie the sample to whatever the integrator does next.
 */
function trace(air: Atmosphere): readonly Vec3[] {
  let state = trimmedState(aircraft);
  const stick = controls({ throttle: TRIM.throttle });
  const samples: Vec3[] = [];
  for (let index = 1; index <= HORIZON_STEPS; index += 1) {
    state = step(aircraft, state, stick, air);
    if (index % STEPS_PER_SAMPLE === 0) {
      samples.push({ ...state.position });
    }
  }
  return samples;
}

/** The first `seconds` of a trace, as the sample times up to that instant. */
function upTo(samples: readonly Vec3[], seconds: number): readonly Vec3[] {
  return samples.slice(0, Math.round(seconds / SAMPLE_SECONDS));
}

/** RMS radial distance between two traces over the samples they share. */
function rmsRadialM(a: readonly Vec3[], b: readonly Vec3[]): number {
  let total = 0;
  for (let index = 0; index < a.length; index += 1) {
    total += magnitude(sub(a[index] as Vec3, b[index] as Vec3)) ** 2;
  }
  return Math.sqrt(total / a.length);
}

/** The centroid of a set of positions. */
function centroid(points: readonly Vec3[]): Vec3 {
  const sum = points.reduce(
    (total, point) => vec3(total.x + point.x, total.y + point.y, total.z + point.z),
    vec3(0, 0, 0),
  );
  return vec3(sum.x / points.length, sum.y / points.length, sum.z / points.length);
}

interface Dispersion {
  /** Per-seed RMS radial distance from the constant-mean-wind trajectory, metres. */
  readonly perSeedM: readonly number[];
  /** The same number pooled over the ensemble, metres. */
  readonly ensembleRmsM: number;
  /** RMS distance of the terminal endpoints about their own centroid, metres. */
  readonly terminalSpreadM: number;
}

/** The ensemble of one declared gust RMS: twelve seeds of the same day, flown once. */
function tracesOf(turbulence: number): readonly (readonly Vec3[])[] {
  return GUST_SEEDS.map((seed) => trace(gustyAir({ seed, mean: WIND_MEAN, turbulence })));
}

/** The dispersion of a flown ensemble, measured over `seconds` of the horizon. */
function dispersionOf(
  runs: readonly (readonly Vec3[])[],
  seconds = HORIZON_SECONDS,
): Dispersion {
  const reference = upTo(referenceTrace, seconds);
  const windows = runs.map((run) => upTo(run, seconds));
  const perSeedM = windows.map((window) => rmsRadialM(window, reference));
  const endpoints = windows.map((window) => window[window.length - 1] as Vec3);
  const centre = centroid(endpoints);
  return {
    perSeedM,
    ensembleRmsM: Math.sqrt(
      perSeedM.reduce((total, value) => total + value * value, 0) / perSeedM.length,
    ),
    terminalSpreadM: Math.sqrt(
      endpoints.reduce((total, point) => total + magnitude(sub(point, centre)) ** 2, 0) /
        endpoints.length,
    ),
  };
}

/** The declared day's mean wind, with no gusts: the trajectory the seeds are compared against. */
const referenceTrace = trace(constantWind(WIND_MEAN));
/** The same air with no wind at all, for the baseline comparison. */
const stillTrace = trace(STILL_AIR);

const DAY_RUNS = tracesOf(DAY_TURBULENCE);
const DAY = dispersionOf(DAY_RUNS);
const STRONG = dispersionOf(tracesOf(STRONG_TURBULENCE));
const ZERO = dispersionOf(tracesOf(0));

describe('gust intensity measured as trajectory dispersion', () => {
  it('separates every seed of the declared day from the constant-mean-wind trajectory', () => {
    // Measured on the whole ensemble, one number per seed, metres. The spread is
    // wide on purpose: a gust's shape, not only its size, decides which way the
    // shallow bank it leaves behind turns the path.
    const expected = [
      3.631576615, 43.483653655, 31.556778483, 21.740961221, 23.993021853, 79.185331202,
      68.643119015, 7.947635657, 3.018915308, 34.848071168, 26.513434596, 24.210045957,
    ];
    expect(DAY.perSeedM).toHaveLength(GUST_SEEDS.length);
    DAY.perSeedM.forEach((value, index) => {
      expect(value).toBeCloseTo(expected[index] as number, 6);
    });
    // Every seed is displaced, and none of them by less than a tenth of a metre:
    // a gust that left the path exactly alone would not be a gust.
    for (const value of DAY.perSeedM) {
      expect(value).toBeGreaterThan(0.1);
    }
    // Pooled over the ensemble: 38.19 m of RMS radial separation.
    expect(DAY.ensembleRmsM).toBeCloseTo(38.194819758, 6);
  });

  it('grows with the window and spreads the terminal endpoints by 78 m at 20 s', () => {
    // The statistic is horizon-dependent, so the horizon is part of the
    // measurement: the same ensemble, widened one window at a time.
    const at = (seconds: number): Dispersion => dispersionOf(DAY_RUNS, seconds);
    const five = at(5);
    const ten = at(10);
    const fifteen = at(15);
    const twenty = at(20);
    expect(five.ensembleRmsM).toBeCloseTo(2.993663785, 6);
    expect(ten.ensembleRmsM).toBeCloseTo(8.973543559, 6);
    expect(fifteen.ensembleRmsM).toBeCloseTo(20.778888606, 6);
    expect(twenty.ensembleRmsM).toBeCloseTo(38.194819758, 6);
    expect(five.terminalSpreadM).toBeCloseTo(4.702567772, 6);
    expect(ten.terminalSpreadM).toBeCloseTo(18.575468375, 6);
    expect(fifteen.terminalSpreadM).toBeCloseTo(43.854094609, 6);
    expect(twenty.terminalSpreadM).toBeCloseTo(78.366640827, 6);
    // Each window adds dispersion; none of them takes it away.
    expect(ten.ensembleRmsM).toBeGreaterThan(five.ensembleRmsM);
    expect(fifteen.ensembleRmsM).toBeGreaterThan(ten.ensembleRmsM);
    expect(twenty.ensembleRmsM).toBeGreaterThan(fifteen.ensembleRmsM);
    expect(ten.terminalSpreadM).toBeGreaterThan(five.terminalSpreadM);
    expect(fifteen.terminalSpreadM).toBeGreaterThan(ten.terminalSpreadM);
    expect(twenty.terminalSpreadM).toBeGreaterThan(fifteen.terminalSpreadM);
    // The terminal figure is the one the ensemble itself owns: at 20 s the
    // endpoints are spread 78.37 m about their own centroid.
    expect(twenty.terminalSpreadM).toBe(DAY.terminalSpreadM);
  });

  it('is not the mean wind: the baseline the ensemble is measured against, and still air', () => {
    // What the declared mean wind alone does to the trajectory over the same
    // window, with no gusts: 18.29 m of RMS radial displacement and 35.02 m of
    // endpoint displacement. That is the day's steady wind, and it is what the
    // gust ensemble's separation is measured *from*, not what it measures.
    const baselineRmsM = rmsRadialM(stillTrace, referenceTrace);
    expect(baselineRmsM).toBeCloseTo(18.285664265, 6);
    const stillEnd = stillTrace[stillTrace.length - 1] as Vec3;
    const referenceEnd = referenceTrace[referenceTrace.length - 1] as Vec3;
    expect(magnitude(sub(stillEnd, referenceEnd))).toBeCloseTo(35.024175634, 6);
    // Still air is not the reference: it is a different trajectory. The check
    // that the baseline is real is that it is neither zero nor equal to the
    // ensemble's own scatter.
    expect(baselineRmsM).toBeGreaterThan(1);
    expect(DAY.ensembleRmsM).toBeGreaterThan(baselineRmsM);
    // And the reference is exactly the mean wind with the gust amplitude at
    // zero, which is what makes "separation from the mean-wind trajectory" a
    // statement about the gusts alone.
    expect(ZERO.ensembleRmsM).toBe(0);
    expect(ZERO.terminalSpreadM).toBe(0);
  });

  it('reports exactly zero dispersion when the declared gust RMS is zero', () => {
    // `turbulence: 0` makes every component's amplitude zero, so the air is the
    // steady wind at every instant and every seed flies the same trajectory: the
    // statistic cannot be an artefact of the ensemble or of the averaging.
    expect(ZERO.perSeedM).toHaveLength(GUST_SEEDS.length);
    for (const value of ZERO.perSeedM) {
      expect(value).toBe(0);
    }
    expect(ZERO.ensembleRmsM).toBe(0);
    expect(ZERO.terminalSpreadM).toBe(0);
  });

  it('measures a rougher declared day as more dispersion', () => {
    // The only input that moved is the declared intensity: 1.5 -> 3.0 m/s RMS
    // per axis. The measurement answers it with 38.19 -> 102.07 m of RMS radial
    // separation and 78.37 -> 144.31 m of terminal spread, so the statistic is
    // monotone in the day's own number rather than in anything this file holds.
    expect(STRONG.ensembleRmsM).toBeCloseTo(102.072702145, 6);
    expect(STRONG.terminalSpreadM).toBeCloseTo(144.306330411, 6);
    expect(STRONG.ensembleRmsM).toBeGreaterThan(DAY.ensembleRmsM);
    expect(STRONG.terminalSpreadM).toBeGreaterThan(DAY.terminalSpreadM);
    // And it is a real response, not one seed carrying the ensemble: the mean
    // per-seed separation moves too.
    const meanOf = (values: readonly number[]): number =>
      values.reduce((total, value) => total + value, 0) / values.length;
    expect(meanOf(STRONG.perSeedM)).toBeGreaterThan(meanOf(DAY.perSeedM));
  });

  it('is exactly repeatable: the same ensemble twice is the same trajectory', () => {
    // No clock, no hidden generator state: the gust field is a function of
    // simulated time and the seed, so a second run reproduces the first to the
    // last bit — the whole trace, not only the statistic.
    const again = tracesOf(DAY_TURBULENCE);
    expect(again).toEqual(DAY_RUNS);
    const repeated = dispersionOf(again);
    expect(repeated.perSeedM).toEqual(DAY.perSeedM);
    expect(repeated.ensembleRmsM).toBe(DAY.ensembleRmsM);
    expect(repeated.terminalSpreadM).toBe(DAY.terminalSpreadM);
  });

  it('draws every seed from the same declared day: same mean wind, same gust level', () => {
    // The ensemble claim, measured on the air itself at the trajectory's own
    // sample times: each seed's time-mean sits on the declared 2.5 m/s toward +Y
    // and each axis carries the declared 1.5 m/s RMS. The bands are the sampling
    // scatter of a 20 s window against a 0.05-1 Hz field, not a tolerance on the
    // generator: the observed means are within 0.24 m/s of the declaration and
    // the observed per-axis RMS between 1.08 and 1.76 m/s.
    for (const seed of GUST_SEEDS) {
      const air = gustyAir({ seed, mean: WIND_MEAN, turbulence: DAY_TURBULENCE });
      const samples: Vec3[] = [];
      for (let index = 1; index <= SAMPLE_COUNT; index += 1) {
        samples.push(air.windAt(index * SAMPLE_SECONDS));
      }
      const centre = centroid(samples);
      expect(magnitude(sub(centre, WIND_MEAN))).toBeLessThan(0.5);
      for (const axis of ['x', 'y', 'z'] as const) {
        const rms = Math.sqrt(
          samples.reduce((total, wind) => total + (wind[axis] - centre[axis]) ** 2, 0) /
            samples.length,
        );
        expect(rms).toBeGreaterThan(0.7 * DAY_TURBULENCE);
        expect(rms).toBeLessThan(1.3 * DAY_TURBULENCE);
      }
    }
  });
});
