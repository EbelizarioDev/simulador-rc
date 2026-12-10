/**
 * Inverted flight: the reproduction for `odd/tasks/ranger-aerobatics.md` S4 / T3.
 *
 * Nothing here tunes the airframe. Every number is what the shipped stock
 * low-rate Ranger does when the keyboard flies it through `Pilot` → `AppFlight`,
 * the same path `tests/scenario/keyboard-loop.test.ts` uses, plus the model
 * arithmetic that says *why*.
 *
 * The measurements are recorded as descriptive assertions with the measured
 * value in the comment beside them. The two things the owner says his model does
 * (S4: «si es capaz de volar invertido sin problema, incluso puede hacer un loop
 * invertido», «Bastante, pero se mantiene», «Desde invertido, empujando») were the
 * only cases written as `it.fails` while the airframe could not do them. T4 fitted
 * A11's elevator effectiveness to 0.70 — the smallest value at which the outside
 * loop closes — and they are real assertions now: a green suite means the model
 * reproduces the owner's three inverted-flight observations.
 *
 * The before/after record is kept: the descriptive numbers say what the value was
 * at the textbook 0.5 estimate, and the diagnostic at the bottom flies both values
 * side by side, because the value is fitted to the owner's qualitative answers and
 * not measured.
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
    /** Airspeed at the highest point of the path: the slowest state of the loop. */
    apexSpeed: airspeed(top),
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
    // 60 mm elevator chord, and Cm_de is 0.9173/rad on a Cm_alpha of -0.7225. The
    // throw did not move with T4; only A11's effectiveness did (0.5 -> 0.7), and
    // Cm_de moved with it from 0.6552.
    expect(deflection).toBeCloseTo(0.167448, 6);
    expect(deflection * DEGREES).toBeCloseTo(9.594, 3);
    expect(derivatives.pitchStiffnessPerRad).toBeCloseTo(-0.7225, 4);
    expect(derivatives.elevatorPitchPerRad).toBeCloseTo(0.917326, 6);

    // Cm0 is solved from the upright trim, so the centred stick sits at
    // alpha_trim = +1.556 deg: the push has to undo that bias before it can
    // reach an inverted alpha at all.
    expect(trim.speedMs).toBeCloseTo(13.561235, 6);
    expect(trim.alphaRad * DEGREES).toBeCloseTo(1.556, 3);
    expect(trim.liftCoefficient).toBeCloseTo(0.372242, 6);
    expect(zeroLiftPitchMoment(AIRCRAFT)).toBeCloseTo(0.027591, 6);

    // Inverted level flight at the trim speed needs 80 % of the low-rate throw at
    // full throttle and 82 % at cruise (it was 113 % and 114 %, past the stop; the
    // negative sign is the core's push). The whole throw holds it from 13.6 m/s up.
    expect(pushDemand(TRIM_SPEED, 1)).toBeCloseTo(-0.8038, 5);
    expect(pushDemand(TRIM_SPEED, 0.5)).toBeCloseTo(-0.81561, 5);
    expect(pushDemand(16, 1)).toBeCloseTo(-0.70745, 5);
    expect(pushDemand(18, 1)).toBeCloseTo(-0.65829, 5);
    expect(pushDemand(21.5, 1)).toBeCloseTo(-0.59636, 5);

    // Held at the stop, the airframe settles at -10.29 deg at the trim speed,
    // CL -0.558 against the -0.374 the height needs: it climbs with the stop in,
    // and neither the throw nor the negative stall is the limit any more — the
    // alpha is 75 % of the -13.751 deg stall and the CL 67 % of the -0.83 ceiling.
    const settled = equilibriumAlpha(AIRCRAFT, TRIM_SPEED, -1, 1);
    expect(settled * DEGREES).toBeCloseTo(-10.2872, 3);
    expect(liftCoefficient(AIRCRAFT, settled)).toBeCloseTo(-0.558, 4);
    expect(levelLiftCoefficient(TRIM_SPEED)).toBeCloseTo(-0.37373, 5);
    expect(Math.abs(liftCoefficient(AIRCRAFT, settled))).toBeGreaterThan(
      Math.abs(levelLiftCoefficient(TRIM_SPEED)),
    );
    expect(Math.abs(settled) / AIRCRAFT.lift.alphaStall).toBeLessThan(0.76);
    expect(Math.abs(liftCoefficient(AIRCRAFT, settled)) / 0.83).toBeLessThan(0.68);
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
    // climb -2.479 m/s (49.58 m lost), alpha -8.59 deg [-11.19, -0.37],
    // 16.55 m/s [6.40, 22.90]: the roll-in's dive is still not recovered, but it
    // loses 49.58 m where the textbook 0.5 lost 68.12.
    // (Aileron effectiveness 0.40 gives -2.724 m/s, 0.75 gives -1.909 m/s.)
    expect(hold.stickPosition).toBe(-1);
    expect(hold.throttle).toBeCloseTo(1, 8);
    expect(hold.meanClimb).toBeLessThan(-1);
    expect(hold.meanAlphaDegrees).toBeGreaterThan(-8.7);
    expect(hold.meanAlphaDegrees).toBeLessThan(-8.4);
    expect(hold.minAlphaDegrees).toBeGreaterThan(-11.3);
    expect(hold.crashed).toBe(false);
  });

  it('holds inverted level flight with four fifths of the push, not the whole stop', () => {
    // Started from a stabilized inverted entry at 14.91 m/s, so the measurement
    // belongs to the hold and not to a roll-in transient.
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

    // Full throttle and the stick on the stop: it climbs 3.322 m/s at alpha
    // -11.80 deg, because the stop is a fifth more push than the trim needs.
    const full = at(-1, 1);
    expect(full.meanClimb).toBeCloseTo(3.322, 2);
    expect(full.meanAlphaDegrees).toBeCloseTo(-11.8, 1);

    // Cruise throttle and 80 % of the push: the height is held — 0.051 m/s of mean
    // climb, 1.02 m gained in twenty seconds at 13.50 m/s, alpha -8.06 deg and
    // CL -0.383 against the -0.377 the height needs. This is the owner's
    // «Bastante, pero se mantiene»: a big push, well short of the stop.
    const eighty = at(-0.8, 0.5);
    expect(eighty.meanClimb).toBeCloseTo(0.051, 2);
    expect(eighty.meanAlphaDegrees).toBeCloseTo(-8.06, 2);
    expect(Math.abs(eighty.meanClimb)).toBeLessThan(0.25);

    // Ten per cent less stick and it sinks 1.82 m/s: the margin is real but
    // small, which is why the push the owner describes is «bastante».
    const seventy = at(-0.7, 0.5);
    expect(seventy.meanClimb).toBeCloseTo(-1.821, 2);
    expect(seventy.meanAlphaDegrees).toBeCloseTo(-6.53, 2);

    // The negative stall is closer than it was at the stop, but still not the
    // limit of the hold: -8.06 deg of a -13.751 deg stall and CL -0.383 of -0.83.
    expect(Math.abs(eighty.meanAlphaDegrees) / (AIRCRAFT.lift.alphaStall * DEGREES))
      .toBeLessThan(0.6);
    expect(Math.abs(eighty.meanLiftCoefficient) / 0.83).toBeLessThan(0.47);
  });

  it('records the sixty second inverted holds', () => {
    const keyboard = holdInverted({ elevator: 0, throttle: 1, seconds: 60, keyboardPush: true });
    // Roll-in entry, keyboard push, full throttle: 188.72 m lost in a minute,
    // mean climb -3.145 m/s, alpha -8.29 deg, 17.59 m/s. It was 278.52 m and
    // -4.642 m/s: the dive is 90 m shallower and still not held.
    expect(keyboard.meanClimb).toBeLessThan(-1);
    expect(keyboard.altitudeChange).toBeLessThan(-150);

    // A stabilized inverted entry at 14.91 m/s settles at alpha -10.91 deg
    // [-14.92, -8.00], 11.57 m/s and climbs 1.433 m/s: the model sustains inverted
    // flight with the stop held. It was -7.22 deg and 1.012 m/s, and the alpha now
    // dips 1.17 deg past the -13.751 deg negative stall at the bottom of the
    // phugoid — the stop is more push than a steady hold needs, which is exactly
    // why the owner holds «bastante» and not everything.
    const speed = 14.91;
    const stabilized = holdInverted({
      elevator: 0,
      throttle: 1,
      seconds: 60,
      keyboardPush: true,
      entry: invertedState(speed, equilibriumAlpha(AIRCRAFT, speed, -1, 1), 1),
      start: cruise(),
    });
    expect(stabilized.meanAlphaDegrees).toBeCloseTo(-10.905, 2);
    expect(stabilized.minAlphaDegrees).toBeCloseTo(-14.92, 2);
    expect(stabilized.maxAlphaDegrees).toBeCloseTo(-8, 2);
    expect(stabilized.meanSpeed).toBeCloseTo(11.565, 2);
    expect(stabilized.meanClimb).toBeCloseTo(1.433, 2);
    expect(stabilized.altitudeChange).toBeCloseTo(86, 1);
    // Measured, not wished away: the stop takes the wing past its negative stall
    // angle at the bottom of the phugoid.
    expect(stabilized.minAlphaDegrees).toBeLessThan(-AIRCRAFT.lift.alphaStall * DEGREES);
  });

  it('closes the outside loop entered inverted level flight', () => {
    const speed = 18;
    const entryAt = () => invertedState(speed, equilibriumAlpha(AIRCRAFT, speed, -1, 1), 1);
    const stick = pushLoop({ throttle: 1, seconds: 20, keyboard: false, entry: entryAt() });
    const keyboard = pushLoop({ throttle: 1, seconds: 20, keyboard: true, entry: entryAt() });
    // The keyboard's ArrowUp and the stick API's -1 are the same command.
    expect(keyboard).toEqual(stick);
    // From a stabilized inverted level entry at 18 m/s, full push and full
    // throttle: the path sweeps a full turn in 8.02 s, 28.18 m of height, 21.87 m/s
    // top speed, and it exits 5.16 m higher than it entered. It used to sweep
    // 20.3 deg, settle 17.78 m up and never close.
    expect(stick.closedAt).toBeCloseTo(8.016, 1);
    expect(stick.pathSweepDegrees).toBeCloseTo(360.13, 0);
    expect(stick.verticalExtent).toBeCloseTo(28.18, 1);
    expect(stick.topSpeed).toBeCloseTo(21.87, 1);
    // It hangs on the top: the apex is 2.66 m/s and the alpha reaches -19.12 deg,
    // past the negative stall, so the loop is flown through a stalled top rather
    // than round a circle.
    expect(stick.apexSpeed).toBeCloseTo(2.66, 1);
    expect(stick.minAlphaDegrees).toBeCloseTo(-19.12, 1);
    expect(stick.exitHeightDelta).toBeCloseTo(-5.16, 1);
    expect(stick.crashedAt).toBeUndefined();

    // Cruise throttle: 58.4 deg of sweep, 25.85 m of height, top speed 18.14 m/s,
    // ending 23.87 m higher. The loop needs the power.
    const lean = pushLoop({ throttle: 0.5, seconds: 20, keyboard: true, entry: entryAt() });
    expect(lean.pathSweepDegrees).toBeCloseTo(58.4, 0);
    expect(lean.topSpeed).toBeCloseTo(18.14, 1);
    expect(lean.exitHeightDelta).toBeCloseTo(23.87, 1);
    expect(lean.closedAt).toBeUndefined();
  });

  it('records the loop the keyboard roll-in gives', () => {
    const full = pushLoop({ throttle: 1, seconds: 20, keyboard: true });
    // Rolled in with the keyboard rather than placed inverted: the entry is a
    // 14.29 m/s descent at 17.97 m/s, and the push now overpowers it. The path
    // runs 123.2 deg forward before it reverses through the back of the loop (the
    // net sweep is -849.7 deg over the twenty seconds), 59.16 m of height and
    // 22.90 m/s of top speed. At the textbook 0.5 the same entry swept a clean
    // 77.3 deg and lost 68.12 m; the extra authority turns it into a stalled
    // tumble, which is recorded rather than tuned away. Bounds, not pins: the
    // roll-in depends on aileron effectiveness.
    expect(full.roll).toBeDefined();
    expect(full.closedAt).toBeUndefined();
    expect(full.pathSweepDegrees).toBeGreaterThan(90);
    expect(full.pathSweepDegrees).toBeLessThan(160);
    expect(full.verticalExtent).toBeGreaterThan(40);
    expect(full.topSpeed).toBeGreaterThan(20);
    expect(full.crashedAt).toBeUndefined();

    // At cruise throttle it does close, slowly and from the same tumble: 18.28 s,
    // 51.09 m of height, 20.93 m/s top speed. Before T4 this loop never closed at
    // any throttle from this entry.
    const lean = pushLoop({ throttle: 0.5, seconds: 20, keyboard: true });
    expect(lean.closedAt).toBeCloseTo(18.284, 1);
    expect(lean.verticalExtent).toBeCloseTo(51.09, 1);
    expect(lean.topSpeed).toBeCloseTo(20.93, 1);
  });

  // OWNER TARGET (S4): «Bastante, pero se mantiene» — the push needed to hold
  // inverted level flight has to fit inside the low-rate throw at the speed the
  // airframe cruises at, and it has to be a *partial* push, not the whole stop.
  // It fitted at neither end before T4: the demand was 113-114 % of the stop.
  it('OWNER TARGET S4: the push that holds inverted level flight is a partial one', () => {
    const full = -pushDemand(TRIM_SPEED, 1);
    const cruise = -pushDemand(TRIM_SPEED, 0.5);
    expect(full).toBeCloseTo(0.8038, 4);
    expect(cruise).toBeCloseTo(0.81561, 4);
    expect(full).toBeLessThanOrEqual(1);
    expect(cruise).toBeLessThanOrEqual(1);
    // «Bastante»: a fifth of the throw is still in hand above it, and it is a big
    // push to hold, so the owner's words describe this number and not a trimmed
    // hands-off cruise.
    expect(cruise).toBeGreaterThan(0.75);
    expect(1 - cruise).toBeGreaterThan(0.15);
  });

  // OWNER TARGET (S4): «incluso puede hacer un loop invertido… Desde invertido,
  // empujando» — the outside loop closes from an inverted level entry.
  it('OWNER TARGET S4: the outside loop closes from inverted level flight', () => {
    const speed = 18;
    const result = pushLoop({
      throttle: 1,
      seconds: 20,
      keyboard: true,
      entry: invertedState(speed, equilibriumAlpha(AIRCRAFT, speed, -1, 1), 1),
    });
    expect(result.closedAt).toBeDefined();
    expect(result.pathSweepDegrees).toBeCloseTo(360.13, 0);
    expect(result.verticalExtent).toBeLessThan(40);
    expect(result.crashedAt).toBeUndefined();
  });

  // The before/after record for the fitted value. 0.70 is not a measurement of
  // the owner's airframe: it is the smallest elevator effectiveness at which the
  // outside loop closes with the shipped low-rate throw, fitted to three
  // qualitative owner observations. At the textbook A11 estimate of 0.5 the two
  // owner targets above are unreachable, and this flies both values side by side
  // so the coefficient can be re-read against the airframe file.
  it('records what the fitted elevator effectiveness changed from the textbook estimate', () => {
    const withEffectiveness = (value: number): Aircraft => ({
      ...AIRCRAFT,
      derivatives: { ...AIRCRAFT.derivatives, elevatorEffectiveness: value },
    });

    // The inverted push at the trim speed: 113 % of the stop at 0.5, 80 % at 0.7.
    expect(pushDemand(TRIM_SPEED, 1, withEffectiveness(0.5))).toBeCloseTo(-1.12532, 4);
    expect(pushDemand(TRIM_SPEED, 1, withEffectiveness(0.7))).toBeCloseTo(-0.8038, 4);
    expect(equilibriumAlpha(withEffectiveness(0.5), TRIM_SPEED, -1, 1) * DEGREES)
      .toBeCloseTo(-6.8714, 3);
    expect(equilibriumAlpha(withEffectiveness(0.7), TRIM_SPEED, -1, 1) * DEGREES)
      .toBeCloseTo(-10.2872, 3);

    // The outside loop from an inverted level entry at 18 m/s, swept across the
    // coefficient: it does not close at 0.5 (20.3 deg), 0.6 (50.7 deg), 0.65
    // (66.5 deg) or 0.69 (84.5 deg). Bisecting the coefficient puts the closure
    // threshold at 0.69785, and 0.70 — the value the airframe file carries —
    // closes it in 8.016 s over 28.18 m. The airframe file keeps two decimals, so
    // 0.70 is the smallest value it can carry that closes the loop.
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
    const at05 = loopAt(0.5);
    expect(at05.closedAt).toBeUndefined();
    expect(at05.sweepDegrees).toBeCloseTo(20.3, 0);
    const at06 = loopAt(0.6);
    expect(at06.closedAt).toBeUndefined();
    expect(at06.sweepDegrees).toBeCloseTo(50.7, 0);
    const at065 = loopAt(0.65);
    expect(at065.closedAt).toBeUndefined();
    expect(at065.sweepDegrees).toBeCloseTo(66.5, 0);
    const at069 = loopAt(0.69);
    expect(at069.closedAt).toBeUndefined();
    expect(at069.sweepDegrees).toBeCloseTo(84.5, 0);
    const at07 = loopAt(0.7);
    expect(at07.closedAt).toBeDefined();
    expect(at07.closedAt!).toBeCloseTo(8.016, 1);
    expect(at07.extent).toBeCloseTo(28.18, 1);
    expect(at07.topSpeed).toBeCloseTo(21.87, 1);

    // Trim and stall are untouched, because neither solve reads the elevator:
    // the trim point, Cm0 and the 1 g stall speed are bit-for-bit the shipped
    // ones, since the lift curve and the drag polar are not part of the change.
    for (const value of [0.5, 0.7]) {
      const aircraft = withEffectiveness(value);
      expect(trimPoint(aircraft).speedMs).toBe(trimPoint(AIRCRAFT).speedMs);
      expect(trimPoint(aircraft).alphaRad).toBe(trimPoint(AIRCRAFT).alphaRad);
      expect(trimPoint(aircraft).liftCoefficient).toBe(trimPoint(AIRCRAFT).liftCoefficient);
      expect(derivedStallSpeedMs(aircraft)).toBe(derivedStallSpeedMs(AIRCRAFT));
    }

    // What does move is elevator pitch authority, at every speed: the moment of
    // a full low-rate throw is 0.2879 N m at 9 m/s at the textbook 0.5 and 40 %
    // more at the shipped 0.7. Rotation, the flare and the landing all read that
    // number, which is where the landing's fixed-input regression came from.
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
