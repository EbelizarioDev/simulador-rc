/**
 * Inverted flight: the reproduction for `odd/tasks/ranger-aerobatics.md` S4 / T3.
 *
 * Nothing here tunes the airframe. Every number is what the shipped stock
 * low-rate Ranger does when the keyboard flies it through `Pilot` → `AppFlight`,
 * the same path `tests/scenario/keyboard-loop.test.ts` uses, plus the model
 * arithmetic that says *why*.
 *
 * The measurements are recorded as descriptive assertions with the measured
 * value in the comment beside them, and the two things the owner says his model
 * does (S4: «si es capaz de volar invertido sin problema, incluso puede hacer un
 * loop invertido», «Bastante, pero se mantiene», «Desde invertido, empujando»)
 * are the only cases written as `it.fails`. A green suite therefore means "the
 * reproduction is still accurate", not "the Ranger can fly inverted".
 *
 * Where a measurement depends on how the roll-in went, the comment says so: the
 * aileron-effectiveness calibration is being changed in the airframe file by
 * another task, and only the roll-in transient depends on it. The moment budget,
 * the lift curve and the stabilized-entry flights do not.
 */

import { describe, expect, it } from 'vitest';

import { AIRCRAFT, AppFlight } from '../../src/app/flight';
import { Pilot } from '../../src/app/input';
import { liftCoefficient } from '../../src/core/aero';
import {
  flownDeflectionRad,
  meanChord,
  thrustAvailableNewtons,
  type Aircraft,
} from '../../src/core/aircraft';
import { stabilityDerivatives } from '../../src/core/derivatives';
import { aerodynamicMoment } from '../../src/core/forces';
import {
  quatFromAxisAngle,
  quatMultiply,
  rotateBodyToWorld,
  vec3,
} from '../../src/core/frames';
import { FIXED_STEP_SECONDS, initialState, type FlightState } from '../../src/core/simulation';
import { trimPoint, zeroLiftPitchMoment } from '../../src/core/trim';
import {
  airspeed,
  alphaOf,
  bankAngleOf,
  climbRateOf,
  derivedStallSpeedMs,
  trimmedState,
  wrapAngle,
} from './harness';

const DEGREES = 180 / Math.PI;
const G = 9.81;
const DENSITY = 1.225;
const TRIM_SPEED = trimPoint(AIRCRAFT).speedMs;

function weightN(aircraft: Aircraft = AIRCRAFT): number {
  return aircraft.mass.allUpMass * G;
}

/** The lift coefficient a level flight at this speed and attitude needs. */
function levelLiftCoefficient(speed: number, aircraft: Aircraft = AIRCRAFT): number {
  return (
    -weightN(aircraft) /
    (0.5 * DENSITY * speed * speed * aircraft.geometry.wingArea)
  );
}

/** The alpha the attached lift law needs for that coefficient. */
function alphaForLift(coefficient: number, aircraft: Aircraft = AIRCRAFT): number {
  return (coefficient - aircraft.lift.cl0) / aircraft.lift.clAlphaPerRad;
}

/** Pitch moment, N m about body +Y, at a speed, alpha, stick and throttle. */
function pitchMoment(
  aircraft: Aircraft,
  speed: number,
  alphaRad: number,
  elevator: number,
  throttle: number,
): number {
  return aerodynamicMoment(
    aircraft,
    vec3(speed * Math.cos(alphaRad), 0, speed * Math.sin(alphaRad)),
    vec3(0, 0, 0),
    { aileron: 0, elevator, rudder: 0, throttle },
    DENSITY,
    thrustAvailableNewtons(aircraft, throttle, speed),
  ).y;
}

/**
 * The stick fraction that trims an inverted level flight at this speed, solved
 * from the moment balance and extrapolated past the stop: a value below -1 is a
 * push the low-rate elevator cannot reach.
 */
function pushDemand(
  speed: number,
  throttle: number,
  aircraft: Aircraft = AIRCRAFT,
): number {
  const alpha = alphaForLift(levelLiftCoefficient(speed, aircraft), aircraft);
  const centred = pitchMoment(aircraft, speed, alpha, 0, throttle);
  const full = pitchMoment(aircraft, speed, alpha, -1, throttle);
  return -centred / (centred - full);
}

/** The alpha a held stick settles at, from the same moment balance. */
function equilibriumAlpha(
  aircraft: Aircraft,
  speed: number,
  elevator: number,
  throttle: number,
): number {
  let low = -0.6;
  let high = 0.6;
  for (let i = 0; i < 80; i += 1) {
    const middle = 0.5 * (low + high);
    // The moment falls as alpha grows, so a positive moment wants more alpha.
    if (pitchMoment(aircraft, speed, middle, elevator, throttle) > 0) low = middle;
    else high = middle;
  }
  return 0.5 * (low + high);
}

/** An inverted, level, flight-path-aligned state at a stated alpha. */
function invertedState(speed: number, alphaRad: number, throttle: number): FlightState {
  const attitude = quatMultiply(
    quatFromAxisAngle(vec3(0, 1, 0), alphaRad),
    quatFromAxisAngle(vec3(1, 0, 0), Math.PI),
  );
  const along = vec3(speed * Math.cos(alphaRad), 0, speed * Math.sin(alphaRad));
  return initialState({
    position: vec3(0, 0, -400),
    velocity: rotateBodyToWorld(attitude, along),
    attitude,
    thrust: thrustAvailableNewtons(AIRCRAFT, throttle, speed),
  });
}

/** Half throttle by ten notches, then hands-off level cruise, as the loop test does. */
function cruise(aircraft: Aircraft = AIRCRAFT) {
  const flight = new AppFlight(false, aircraft);
  const pilot = new Pilot(aircraft);
  for (let notch = 0; notch < 10; notch += 1) {
    pilot.press('KeyW');
    pilot.release('KeyW');
  }
  flight.state = trimmedState(aircraft);
  const advance = () => {
    pilot.tick(FIXED_STEP_SECONDS);
    flight.controls = pilot.controls();
    flight.brakes = pilot.brakes;
    flight.stepOnce();
  };
  for (let step = 0; step < 250; step += 1) advance();
  return { flight, pilot, advance };
}

type Scenario = ReturnType<typeof cruise>;

/** Roll inverted with the keyboard: right aileron until the body has rolled 180 deg. */
function rollInverted(scenario: Scenario) {
  const { flight, pilot, advance } = scenario;
  const start = flight.state;
  pilot.press('ArrowRight');
  let bodyRoll = 0;
  let seconds = 0;
  for (let step = 1; step <= 4 / FIXED_STEP_SECONDS; step += 1) {
    advance();
    bodyRoll += flight.state.rates.x * FIXED_STEP_SECONDS;
    seconds = step * FIXED_STEP_SECONDS;
    if (Math.abs(bodyRoll) >= Math.PI) break;
  }
  pilot.release('ArrowRight');
  return {
    seconds,
    bodyRoll,
    bankDegrees: bankAngleOf(flight.state) * DEGREES,
    altitudeChange: flight.state.position.z - start.position.z,
    entrySpeed: airspeed(flight.state),
  };
}

/** The keyboard's own throttle lever, notched to a target. */
function setThrottle(pilot: Pilot, target: number): void {
  for (let notch = 0; notch < 40; notch += 1) {
    if (Math.abs(pilot.throttle - target) < 0.0251) break;
    const key = pilot.throttle < target ? 'KeyW' : 'KeyS';
    pilot.press(key);
    pilot.release(key);
  }
}

interface HoldOptions {
  /** Stick position, -1 = full push. Ignored when `keyboardPush` is set. */
  elevator: number;
  throttle: number;
  seconds: number;
  /** Hold ArrowUp, the keyboard's only push: a digital -1, like the loop key. */
  keyboardPush?: boolean;
  entry?: FlightState;
  start?: Scenario;
}

function holdInverted(options: HoldOptions) {
  const scenario = options.start ?? cruise();
  const { flight, pilot } = scenario;
  const roll = options.start === undefined ? rollInverted(scenario) : undefined;
  setThrottle(pilot, options.throttle);
  if (options.entry !== undefined) flight.state = options.entry;
  if (options.keyboardPush === true) pilot.press('ArrowUp');
  else pilot.setStick('elevator', options.elevator);
  const stickPosition = pilot.controls().elevator;
  const entryHeight = flight.state.position.z;
  const samples: { alpha: number; speed: number; climb: number }[] = [];
  let highest = entryHeight;
  let lowest = entryHeight;
  let crashed = false;
  for (let step = 1; step <= options.seconds / FIXED_STEP_SECONDS; step += 1) {
    pilot.tick(FIXED_STEP_SECONDS);
    flight.controls = pilot.controls();
    flight.brakes = pilot.brakes;
    flight.stepOnce();
    const state = flight.state;
    samples.push({
      alpha: alphaOf(state) * DEGREES,
      speed: airspeed(state),
      climb: climbRateOf(state),
    });
    highest = Math.min(highest, state.position.z);
    lowest = Math.max(lowest, state.position.z);
    if (flight.crashed) {
      crashed = true;
      break;
    }
  }
  if (options.keyboardPush === true) pilot.release('ArrowUp');
  else pilot.setStick('elevator', 0);
  const mean = (pick: (s: (typeof samples)[number]) => number) =>
    samples.reduce((total, s) => total + pick(s), 0) / samples.length;
  const meanAlpha = mean((s) => s.alpha) / DEGREES;
  const meanSpeed = mean((s) => s.speed);
  return {
    roll,
    stickPosition,
    throttle: pilot.throttle,
    meanClimb: mean((s) => s.climb),
    meanAlphaDegrees: meanAlpha * DEGREES,
    minAlphaDegrees: Math.min(...samples.map((s) => s.alpha)),
    maxAlphaDegrees: Math.max(...samples.map((s) => s.alpha)),
    meanSpeed,
    minSpeed: Math.min(...samples.map((s) => s.speed)),
    maxSpeed: Math.max(...samples.map((s) => s.speed)),
    meanLiftCoefficient: liftCoefficient(AIRCRAFT, meanAlpha),
    requiredLiftCoefficient: levelLiftCoefficient(meanSpeed),
    // Positive when the aircraft gained height: the world frame's +Z is down.
    altitudeChange: entryHeight - flight.state.position.z,
    heightBand: lowest - highest,
    releasedElevator: pilot.controls().elevator,
    crashed,
  };
}

interface LoopOptions {
  throttle: number;
  seconds: number;
  /** Full push from the keyboard (ArrowUp) or the same position from the stick API. */
  keyboard?: boolean;
  entry?: FlightState;
}

/** Push through a full outside loop from an inverted entry, measuring the path. */
function pushLoop(options: LoopOptions) {
  const scenario = cruise();
  const { flight, pilot, advance } = scenario;
  const roll = options.entry === undefined ? rollInverted(scenario) : undefined;
  setThrottle(pilot, options.throttle);
  if (options.entry !== undefined) flight.state = options.entry;
  if (options.keyboard === true) pilot.press('ArrowUp');
  else pilot.setStick('elevator', -1);
  const entry = flight.state;
  let sweep = 0;
  let maxSweep = 0;
  let closedAt: number | undefined;
  let topSpeed = 0;
  let top = entry;
  let bottom = entry;
  let minAlpha = 99;
  let maxAlpha = -99;
  let crashedAt: number | undefined;
  for (let step = 1; step <= options.seconds / FIXED_STEP_SECONDS; step += 1) {
    const previous = flight.state;
    advance();
    const state = flight.state;
    sweep += wrapAngle(
      Math.atan2(-state.velocity.z, state.velocity.x) -
        Math.atan2(-previous.velocity.z, previous.velocity.x),
    );
    maxSweep = Math.max(maxSweep, sweep);
    topSpeed = Math.max(topSpeed, airspeed(state));
    if (state.position.z < top.position.z) top = state;
    if (state.position.z > bottom.position.z) bottom = state;
    minAlpha = Math.min(minAlpha, alphaOf(state) * DEGREES);
    maxAlpha = Math.max(maxAlpha, alphaOf(state) * DEGREES);
    if (maxSweep >= 2 * Math.PI && closedAt === undefined) {
      closedAt = step * FIXED_STEP_SECONDS;
      break;
    }
    if (flight.crashed) {
      crashedAt = step * FIXED_STEP_SECONDS;
      break;
    }
  }
  if (options.keyboard === true) pilot.release('ArrowUp');
  else pilot.setStick('elevator', 0);
  return {
    roll,
    throttle: pilot.throttle,
    entrySpeed: airspeed(entry),
    closedAt,
    pathSweepDegrees: maxSweep * DEGREES,
    verticalExtent: bottom.position.z - top.position.z,
    topSpeed,
    minAlphaDegrees: minAlpha,
    maxAlphaDegrees: maxAlpha,
    exitHeightDelta: entry.position.z - flight.state.position.z,
    crashedAt,
  };
}

describe('inverted flight of the stock low-rate Ranger', () => {
  it('has a negative lift side that is not the limit of inverted flight', () => {
    const { lift } = AIRCRAFT;
    expect(lift.cl0).toBe(0.25);
    expect(lift.clAlphaPerRad).toBe(4.5);
    expect(lift.clMax).toBe(1.3);
    expect(lift.alphaStall).toBe(0.24);

    // The declared stall angle is symmetric, so it is 13.751 deg each way, but
    // the cambered lift law is not: max lift is 1.3 and the negative ceiling is
    // only 0.83, reached exactly at -alphaStall. Past it the magnitude decays.
    expect(lift.alphaStall * DEGREES).toBeCloseTo(13.751, 3);
    expect(liftCoefficient(AIRCRAFT, lift.alphaStall)).toBeCloseTo(1.3, 12);
    expect(liftCoefficient(AIRCRAFT, -lift.alphaStall)).toBeCloseTo(-0.83, 12);
    expect(liftCoefficient(AIRCRAFT, -30 / DEGREES)).toBeCloseTo(-0.4897, 4);
    expect(liftCoefficient(AIRCRAFT, -40 / DEGREES)).toBeCloseTo(-0.2802, 4);

    // A wing carrying the weight on -0.83 could fly inverted level from 9.10 m/s.
    let minimumInvertedSpeed = 0;
    let clMin = 0;
    for (let degrees = -80; degrees <= 0; degrees += 0.01) {
      const cl = liftCoefficient(AIRCRAFT, degrees / DEGREES);
      if (cl < clMin) {
        clMin = cl;
        minimumInvertedSpeed = Math.sqrt(
          (2 * weightN()) / (DENSITY * AIRCRAFT.geometry.wingArea * -cl),
        );
      }
    }
    expect(clMin).toBeCloseTo(-0.83, 3);
    expect(minimumInvertedSpeed).toBeCloseTo(9.0999, 3);
    // Inverted level flight at the trim speed needs only CL -0.374: the wing has
    // 2.2 times the negative lift the manoeuvre asks for.
    expect(-0.83 / levelLiftCoefficient(TRIM_SPEED)).toBeCloseTo(2.2207, 3);
  });

  it('runs out of pitch authority before it runs out of negative lift', () => {
    const derivatives = stabilityDerivatives(AIRCRAFT);
    const trim = trimPoint(AIRCRAFT);
    const deflection = flownDeflectionRad(AIRCRAFT, 'elevator');

    // The estimates the moment comes from: the low-rate throw is 9.594 deg of a
    // 60 mm elevator chord, and Cm_de is 0.6552/rad on a Cm_alpha of -0.7225.
    expect(deflection).toBeCloseTo(0.167448, 6);
    expect(deflection * DEGREES).toBeCloseTo(9.594, 3);
    expect(derivatives.pitchStiffnessPerRad).toBeCloseTo(-0.7225, 4);
    expect(derivatives.elevatorPitchPerRad).toBeCloseTo(0.6552, 4);

    // Cm0 is solved from the upright trim, so the centred stick sits at
    // alpha_trim = +1.556 deg: the push has to undo that bias before it can
    // reach an inverted alpha at all.
    expect(trim.speedMs).toBeCloseTo(13.561235, 6);
    expect(trim.alphaRad * DEGREES).toBeCloseTo(1.556, 3);
    expect(trim.liftCoefficient).toBeCloseTo(0.372242, 6);
    expect(zeroLiftPitchMoment(AIRCRAFT)).toBeCloseTo(0.027591, 6);

    // Inverted level flight at the trim speed needs 113 % of the low-rate throw
    // at full throttle and 114 % at cruise: the demand is past the stop (the
    // negative sign is the core's push). It fits only above ~15.8 m/s, and only
    // just.
    expect(pushDemand(TRIM_SPEED, 1)).toBeCloseTo(-1.12532, 5);
    expect(pushDemand(TRIM_SPEED, 0.5)).toBeCloseTo(-1.14186, 5);
    expect(pushDemand(16, 1)).toBeCloseTo(-0.99043, 5);
    expect(pushDemand(18, 1)).toBeCloseTo(-0.9216, 5);
    expect(pushDemand(21.5, 1)).toBeCloseTo(-0.8349, 5);

    // Held at the stop, the airframe settles at -6.87 deg at the trim speed,
    // CL -0.290 against the -0.374 the height needs: it cannot hold it.
    const settled = equilibriumAlpha(AIRCRAFT, TRIM_SPEED, -1, 1);
    expect(settled * DEGREES).toBeCloseTo(-6.8714, 3);
    expect(liftCoefficient(AIRCRAFT, settled)).toBeCloseTo(-0.2897, 4);
    expect(levelLiftCoefficient(TRIM_SPEED)).toBeCloseTo(-0.37373, 5);
    expect(Math.abs(liftCoefficient(AIRCRAFT, settled))).toBeLessThan(
      Math.abs(levelLiftCoefficient(TRIM_SPEED)),
    );
  });

  it('rolls inverted with the keyboard and sinks from the entry it makes', () => {
    const hold = holdInverted({ elevator: 0, throttle: 1, seconds: 20, keyboardPush: true });
    // Roll-in measured: 1.852 s to 180 deg of body roll, 168.8 deg of bank, the
    // nose 8.24 m above where it started, rolled out at 17.97 m/s. These depend
    // on how the roll itself went (aileron effectiveness 0.40 -> 2.564 s,
    // 0.75 -> 1.432 s), so they are bounded rather than pinned.
    expect(hold.roll).toBeDefined();
    expect(hold.roll!.bodyRoll).toBeGreaterThanOrEqual(Math.PI);
    expect(hold.roll!.seconds).toBeLessThan(4);
    expect(Math.abs(hold.roll!.bankDegrees)).toBeGreaterThan(90);
    expect(hold.releasedElevator).toBe(0);

    // ArrowUp is the keyboard's whole push: the core is handed -1, not a
    // fraction. Twenty seconds at full throttle and full push measured mean
    // climb -3.406 m/s (68.12 m lost), alpha -6.31 deg [-7.67, -0.35],
    // 18.46 m/s [12.92, 24.17]: the roll-in's dive is not recovered.
    // (Aileron effectiveness 0.40 gives -4.605 m/s, 0.75 gives -1.882 m/s.)
    expect(hold.stickPosition).toBe(-1);
    expect(hold.throttle).toBeCloseTo(1, 8);
    expect(hold.meanClimb).toBeLessThan(-1);
    expect(hold.meanAlphaDegrees).toBeGreaterThan(-7.2);
    expect(hold.meanAlphaDegrees).toBeLessThan(-5.2);
    expect(hold.minAlphaDegrees).toBeGreaterThan(-9);
    expect(hold.crashed).toBe(false);
  });

  it('holds inverted only with the push almost at the stop and full throttle', () => {
    // Started from a stabilized inverted level entry at 14.91 m/s, so the
    // measurement belongs to the hold and not to a roll-in transient.
    const entryFor = (speed: number, throttle: number) =>
      invertedState(speed, equilibriumAlpha(AIRCRAFT, speed, -1, 1), throttle);
    const at = (elevator: number, throttle: number) =>
      holdInverted({
        elevator,
        throttle,
        seconds: 20,
        entry: entryFor(14.91, throttle),
        start: cruise(),
      });

    // Measured at full throttle: push -1.00 climbs 0.694 m/s (alpha -7.12 deg,
    // 14.91 m/s, CL -0.310), push -0.97 sinks only 0.202 m/s (alpha -6.70 deg,
    // 15.80 m/s, CL -0.276), push -0.90 sinks 3.654 m/s. So the height is held
    // by 97 % of the throw at 15.8 m/s and there is no margin above it.
    const full = at(-1, 1);
    const nearly = at(-0.97, 1);
    const generous = at(-0.9, 1);
    expect(full.meanClimb).toBeCloseTo(0.694, 2);
    expect(full.meanAlphaDegrees).toBeCloseTo(-7.12, 2);
    expect(nearly.meanClimb).toBeCloseTo(-0.202, 2);
    expect(nearly.meanAlphaDegrees).toBeCloseTo(-6.70, 2);
    expect(Math.abs(nearly.meanClimb)).toBeLessThan(0.5);
    expect(generous.meanClimb).toBeCloseTo(-3.654, 2);

    // At cruise throttle nothing holds it: full push sinks 1.305 m/s.
    const lean = at(-1, 0.5);
    expect(lean.meanClimb).toBeCloseTo(-1.305, 2);
    expect(lean.meanAlphaDegrees).toBeCloseTo(-6.76, 2);

    // The negative stall is nowhere in sight: -6.70 deg of a -13.751 deg stall
    // and CL -0.276 of a -0.83 ceiling.
    expect(Math.abs(nearly.meanAlphaDegrees) / (AIRCRAFT.lift.alphaStall * DEGREES))
      .toBeLessThan(0.55);
    expect(Math.abs(nearly.meanLiftCoefficient) / 0.83).toBeLessThan(0.4);
  });

  it('records the sixty second inverted holds', () => {
    const keyboard = holdInverted({ elevator: 0, throttle: 1, seconds: 60, keyboardPush: true });
    // Roll-in entry, keyboard push, full throttle: 278.52 m lost in a minute,
    // mean climb -4.642 m/s, alpha -6.02 deg, 19.65 m/s. The height is not held.
    expect(keyboard.meanClimb).toBeLessThan(-1);
    expect(keyboard.altitudeChange).toBeLessThan(-200);

    // A stabilized inverted entry at 14.91 m/s settles at alpha -7.22 deg
    // [-7.36, -6.53], 14.58 m/s [14.09, 17.19] and climbs 1.012 m/s: the model
    // can sustain inverted flight, but only at the elevator stop, only with the
    // stick held there, and only as a slow climb it has no trim to remove.
    const speed = 14.91;
    const stabilized = holdInverted({
      elevator: 0,
      throttle: 1,
      seconds: 60,
      keyboardPush: true,
      entry: invertedState(speed, equilibriumAlpha(AIRCRAFT, speed, -1, 1), 1),
      start: cruise(),
    });
    expect(stabilized.meanAlphaDegrees).toBeCloseTo(-7.22, 2);
    expect(stabilized.minAlphaDegrees).toBeCloseTo(-7.36, 2);
    expect(stabilized.maxAlphaDegrees).toBeCloseTo(-6.53, 2);
    expect(stabilized.meanSpeed).toBeCloseTo(14.58, 2);
    expect(stabilized.meanClimb).toBeCloseTo(1.012, 2);
    expect(stabilized.altitudeChange).toBeCloseTo(60.75, 1);
  });

  it('does not close an outside loop entered inverted', () => {
    const speed = 18;
    const entry = invertedState(speed, equilibriumAlpha(AIRCRAFT, speed, -1, 1), 1);
    const stick = pushLoop({ throttle: 1, seconds: 20, keyboard: false, entry });
    const keyboard = pushLoop({ throttle: 1, seconds: 20, keyboard: true, entry });
    // The keyboard's ArrowUp and the stick API's -1 are the same command.
    expect(keyboard).toEqual(stick);
    // From a stabilized inverted level entry at 18 m/s, full push and full
    // throttle: 20.3 deg of path sweep, 22.22 m of arc, top speed 18.17 m/s,
    // alpha never below -7.7 deg. It climbs 17.78 m and settles instead of
    // looping: the push that holds inverted level flight has nothing left over.
    expect(stick.pathSweepDegrees).toBeCloseTo(20.3, 0);
    expect(stick.verticalExtent).toBeCloseTo(22.22, 1);
    expect(stick.topSpeed).toBeCloseTo(18.17, 1);
    expect(stick.minAlphaDegrees).toBeGreaterThan(-8);
    expect(stick.exitHeightDelta).toBeCloseTo(17.78, 1);
    expect(stick.closedAt).toBeUndefined();
    expect(stick.crashedAt).toBeUndefined();

    // Cruise throttle: 13.5 deg of sweep, 21.72 m of sink, top speed 18.09 m/s.
    const lean = pushLoop({ throttle: 0.5, seconds: 20, keyboard: true, entry });
    expect(lean.pathSweepDegrees).toBeCloseTo(13.5, 0);
    expect(lean.topSpeed).toBeCloseTo(18.09, 1);
    expect(lean.exitHeightDelta).toBeCloseTo(-21.72, 1);
    expect(lean.closedAt).toBeUndefined();
  });

  it('records the loop the keyboard roll-in gives', () => {
    const full = pushLoop({ throttle: 1, seconds: 20, keyboard: true });
    // Rolled in with the keyboard rather than placed inverted: the entry is a
    // 14.3 m/s descent at 17.97 m/s, and the push recovers it into a 77.3 deg
    // sweep, 68.12 m of arc, 24.17 m/s top speed, ending 68 m lower.
    // Bounds, not pins: the roll-in depends on aileron effectiveness.
    expect(full.roll).toBeDefined();
    expect(full.pathSweepDegrees).toBeGreaterThan(50);
    expect(full.pathSweepDegrees).toBeLessThan(120);
    expect(full.verticalExtent).toBeGreaterThan(40);
    expect(full.topSpeed).toBeGreaterThan(20);
    expect(full.closedAt).toBeUndefined();
    expect(full.crashedAt).toBeUndefined();

    // Cruise throttle gives the same 75.5 deg and 24.18 m/s.
    const lean = pushLoop({ throttle: 0.5, seconds: 20, keyboard: true });
    expect(lean.pathSweepDegrees).toBeGreaterThan(45);
    expect(lean.pathSweepDegrees).toBeLessThan(120);
    expect(lean.topSpeed).toBeGreaterThan(20);
    expect(lean.closedAt).toBeUndefined();
  });

  // OWNER TARGET (S4): «Bastante, pero se mantiene» — the push needed to hold
  // inverted level flight should fit inside the low-rate throw at the speed the
  // airframe cruises at. It does not: the demand is 113-114 % of the stop.
  it.fails('OWNER TARGET S4: the push that holds inverted level flight fits the throw', () => {
    expect(-pushDemand(TRIM_SPEED, 1)).toBeLessThanOrEqual(1);
    expect(-pushDemand(TRIM_SPEED, 0.5)).toBeLessThanOrEqual(1);
  });

  // OWNER TARGET (S4): «incluso puede hacer un loop invertido… Desde invertido,
  // empujando» — the outside loop should close. It sweeps 20.3 deg.
  it.fails('OWNER TARGET S4: the outside loop closes from inverted level flight', () => {
    const speed = 18;
    const result = pushLoop({
      throttle: 1,
      seconds: 20,
      keyboard: true,
      entry: invertedState(speed, equilibriumAlpha(AIRCRAFT, speed, -1, 1), 1),
    });
    expect(result.closedAt).toBeDefined();
  });

  // Diagnostic only, never shipped: what a raised elevator effectiveness would
  // do. The airframe file is not touched by this task, and `ranger-aerobatics`
  // already records that 0.6 regresses the landing.
  it('records what more elevator effectiveness would change', () => {
    const withEffectiveness = (value: number): Aircraft => ({
      ...AIRCRAFT,
      derivatives: { ...AIRCRAFT.derivatives, elevatorEffectiveness: value },
    });

    // 0.57 is the smallest value that brings the inverted demand inside the
    // throw (0.987 at full throttle); 0.6 gives margin (0.938).
    expect(pushDemand(TRIM_SPEED, 1, withEffectiveness(0.57))).toBeCloseTo(-0.9871, 4);
    expect(pushDemand(TRIM_SPEED, 1, withEffectiveness(0.6))).toBeCloseTo(-0.9378, 4);
    expect(equilibriumAlpha(withEffectiveness(0.6), TRIM_SPEED, -1, 1) * DEGREES)
      .toBeCloseTo(-8.58, 2);

    // The outside loop still does not close at 0.6 (50.7 deg) or 0.65
    // (66.5 deg) from an inverted level entry at 18 m/s, and only closes at 0.7:
    // 8.016 s, 28.18 m of arc, 21.87 m/s top speed.
    const loopAt = (value: number) => {
      const aircraft = withEffectiveness(value);
      const speed = 18;
      const alpha = equilibriumAlpha(aircraft, speed, -1, 1);
      const entry = invertedState(speed, alpha, 1);
      const scenario = cruise(aircraft);
      scenario.flight.state = entry;
      setThrottle(scenario.pilot, 1);
      scenario.pilot.press('ArrowUp');
      let sweep = 0;
      let maxSweep = 0;
      let closedAt: number | undefined;
      let topSpeed = 0;
      let top = entry;
      let bottom = entry;
      for (let step = 1; step <= 20 / FIXED_STEP_SECONDS; step += 1) {
        const previous = scenario.flight.state;
        scenario.advance();
        const state = scenario.flight.state;
        sweep += wrapAngle(
          Math.atan2(-state.velocity.z, state.velocity.x) -
            Math.atan2(-previous.velocity.z, previous.velocity.x),
        );
        maxSweep = Math.max(maxSweep, sweep);
        topSpeed = Math.max(topSpeed, airspeed(state));
        if (state.position.z < top.position.z) top = state;
        if (state.position.z > bottom.position.z) bottom = state;
        if (maxSweep >= 2 * Math.PI && closedAt === undefined) {
          closedAt = step * FIXED_STEP_SECONDS;
          break;
        }
        if (scenario.flight.crashed) break;
      }
      scenario.pilot.release('ArrowUp');
      return {
        sweepDegrees: maxSweep * DEGREES,
        closedAt,
        topSpeed,
        extent: bottom.position.z - top.position.z,
      };
    };
    const at06 = loopAt(0.6);
    expect(at06.closedAt).toBeUndefined();
    expect(at06.sweepDegrees).toBeCloseTo(50.7, 0);
    const at065 = loopAt(0.65);
    expect(at065.closedAt).toBeUndefined();
    expect(at065.sweepDegrees).toBeCloseTo(66.5, 0);
    const at07 = loopAt(0.7);
    expect(at07.closedAt).toBeDefined();
    expect(at07.closedAt!).toBeCloseTo(8.016, 1);
    expect(at07.extent).toBeCloseTo(28.18, 1);
    expect(at07.topSpeed).toBeCloseTo(21.87, 1);

    // Trim and stall are untouched, because neither solve reads the elevator:
    // the trim point, Cm0 and the 1 g stall speed are bit-for-bit the shipped
    // ones, since the lift curve and the drag polar are not part of the change.
    for (const value of [0.57, 0.6, 0.7]) {
      const aircraft = withEffectiveness(value);
      expect(trimPoint(aircraft).speedMs).toBe(trimPoint(AIRCRAFT).speedMs);
      expect(trimPoint(aircraft).alphaRad).toBe(trimPoint(AIRCRAFT).alphaRad);
      expect(trimPoint(aircraft).liftCoefficient).toBe(trimPoint(AIRCRAFT).liftCoefficient);
      expect(derivedStallSpeedMs(aircraft)).toBe(derivedStallSpeedMs(AIRCRAFT));
    }

    // What does move is elevator pitch authority, at every speed: the moment of
    // a full low-rate throw is 0.2879 N m at 9 m/s shipped and 20 % / 40 % more
    // at 0.6 / 0.7. Rotation, the flare and the landing all read that number.
    const authority = (value: number, speed: number) => {
      const aircraft = withEffectiveness(value);
      return (
        0.5 * DENSITY * speed * speed * aircraft.geometry.wingArea * meanChord(aircraft) *
        stabilityDerivatives(aircraft).elevatorPitchPerRad *
        flownDeflectionRad(aircraft, 'elevator')
      );
    };
    const base9 = authority(0.5, 9);
    expect(base9).toBeCloseTo(0.28786, 5);
    expect(authority(0.6, 9) / base9).toBeCloseTo(1.2, 3);
    expect(authority(0.7, 9) / base9).toBeCloseTo(1.4, 3);
  });
});
