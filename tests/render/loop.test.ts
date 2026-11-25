/**
 * The real-time accumulator.
 *
 * The viewer is allowed to draw at whatever rate the browser gives it, and the
 * physics is not: one physics path, at the core's own fixed 1/250 s step. This
 * is the only arithmetic between the two, and it is worth pinning because every
 * way it goes wrong is invisible in a screenshot — integrating twice in one frame
 * makes the aircraft twitchy, integrating on a leftover fraction makes it slow,
 * and sprinting through a backlog makes a stall on the host come back as a
 * quarter second of flight the pilot never saw.
 */

import { describe, expect, it } from 'vitest';

import { FIXED_STEP_SECONDS } from '../../src/core/simulation';
import { FixedStepClock, MAX_FRAME_SECONDS, stepBudget } from '../../src/app/loop';

describe('the fixed step budget', () => {
  it('pays whole steps and keeps the fraction for the next frame', () => {
    const budget = stepBudget(0.01, 0);
    expect(budget.steps).toBe(2);
    expect(budget.remainder).toBeCloseTo(0.002, 12);
  });

  it('never runs a step before its time has arrived', () => {
    const budget = stepBudget(FIXED_STEP_SECONDS * 0.99, 0);
    expect(budget.steps).toBe(0);
    expect(budget.remainder).toBeCloseTo(FIXED_STEP_SECONDS * 0.99, 12);
  });

  it('carries a remainder across a frame boundary', () => {
    const budget = stepBudget(0.001, FIXED_STEP_SECONDS - 0.0005);
    expect(budget.steps).toBe(1);
    expect(budget.remainder).toBeCloseTo(0.0005, 12);
  });

  it('drops a backlog instead of sprinting through it', () => {
    const budget = stepBudget(10, 0);
    expect(budget.steps).toBe(Math.floor(MAX_FRAME_SECONDS / FIXED_STEP_SECONDS));
    expect(budget.remainder).toBeLessThan(FIXED_STEP_SECONDS);
  });

  it('treats a negative or useless elapsed time as no time at all', () => {
    expect(stepBudget(-1, 0).steps).toBe(0);
    expect(stepBudget(Number.NaN, 0).steps).toBe(0);
    expect(stepBudget(Number.POSITIVE_INFINITY, 0).steps).toBe(
      Math.floor(MAX_FRAME_SECONDS / FIXED_STEP_SECONDS),
    );
  });
});

describe('the clock the viewer drives', () => {
  it('keeps one accumulator across many frames', () => {
    const clock = new FixedStepClock();
    let steps = 0;
    for (let frame = 0; frame < 100; frame += 1) {
      steps += clock.advance(0.001, () => undefined);
    }
    expect(steps).toBe(25);
    expect(clock.accumulated).toBeCloseTo(0, 12);
  });

  it('starts clean after a reset', () => {
    const clock = new FixedStepClock();
    clock.advance(0.003, () => undefined);
    expect(clock.accumulated).toBeGreaterThan(0);
    clock.reset();
    expect(clock.accumulated).toBe(0);
  });

  it('runs the step callback exactly as many times as it reports', () => {
    const clock = new FixedStepClock();
    let calls = 0;
    const steps = clock.advance(0.021, () => {
      calls += 1;
    });
    expect(calls).toBe(steps);
    expect(steps).toBe(5);
  });
});
