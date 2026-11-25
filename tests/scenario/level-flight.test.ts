import { describe, expect, it } from 'vitest';

import { dragForce, liftForce } from '../../src/core/aero';
import { pitchSpeed } from '../../src/core/aircraft';
import { thrustForce } from '../../src/core/forces';
import { G, SEA_LEVEL_DENSITY } from '../../src/core/units';
import {
  STEPS_PER_SECOND,
  airspeed,
  alphaOf,
  controls,
  fly,
  loadAircraft,
  mean,
  trimmedState,
  trimOf,
} from './harness';

const aircraft = loadAircraft();
const trim = trimOf(aircraft);
const weight = aircraft.mass.allUpMass * G;

/** Long enough for the phugoid to die: ten seconds after this, the path is straight. */
const SETTLE_SECONDS = 20;
/** The window the number is measured over, so "sustained" means ten seconds of it. */
const WINDOW_SECONDS = 10;

interface LevelMeasurement {
  /** The elevator held, -1..1, up positive. */
  readonly elevator: number;
  /** Mean airspeed over the measurement window, m/s. */
  readonly airspeedMs: number;
  /** Mean climb rate over the window, m/s, positive up. */
  readonly climbRateMs: number;
  /** Height gained across the whole window: what "holds altitude" has to mean. */
  readonly altitudeDriftM: number;
  /** Speed difference between the second half of the window and the first. */
  readonly speedDriftMs: number;
  /** Thrust along the flight path, `T cos alpha`, in newtons. */
  readonly thrustAlongPathN: number;
  /** Drag along the flight path, in newtons. */
  readonly dragN: number;
  /** Lift plus the thrust component across the path: the force carrying the weight. */
  readonly liftSupportN: number;
}

/**
 * One full-throttle flight with the elevator held where the pilot put it,
 * measured over the last ten seconds.
 *
 * The throttle is the only thing that changes between attempts: the elevator is
 * a constant, so what the aircraft does is settle into the steady path that
 * stick buys, not chase a scripted attitude.
 */
function levelAttempt(elevator: number): LevelMeasurement {
  const windowStart = SETTLE_SECONDS * STEPS_PER_SECOND;
  const windowMiddle = windowStart + (WINDOW_SECONDS / 2) * STEPS_PER_SECOND;
  let zAtWindowStart = 0;
  const early: number[] = [];
  const late: number[] = [];

  const state = fly(
    aircraft,
    trimmedState(aircraft),
    () => controls({ throttle: 1, elevator }),
    SETTLE_SECONDS + WINDOW_SECONDS,
    (index, current) => {
      if (index === windowStart) {
        zAtWindowStart = current.position.z;
      }
      if (index > windowStart) {
        (index <= windowMiddle ? early : late).push(airspeed(current));
      }
    },
  );

  const alpha = alphaOf(state);
  const speed = airspeed(state);
  const thrust = thrustForce(aircraft, 1, speed);
  const heightGained = -(state.position.z - zAtWindowStart);

  return {
    elevator,
    airspeedMs: mean([...early, ...late]),
    climbRateMs: heightGained / WINDOW_SECONDS,
    altitudeDriftM: heightGained,
    speedDriftMs: mean(late) - mean(early),
    // Along the flight path: thrust acts along body X, which at angle of attack
    // alpha sits alpha above the path, so the thrust that fights the drag is
    // `T cos alpha`. In steady level flight those two are equal and opposite.
    thrustAlongPathN: thrust * Math.cos(alpha),
    dragN: dragForce(aircraft, alpha, speed),
    liftSupportN: liftForce(aircraft, alpha, speed) + thrust * Math.sin(alpha),
  };
}

/**
 * Elevator positions that bracket the level path at full throttle: `-0.1` (a
 * little forward of centre, the aircraft still climbs) and `-0.2` (well forward,
 * it sinks). A pilot finds the same bracket by pushing until the nose comes down.
 */
const CLIMBING_ELEVATOR = -0.1;
const SINKING_ELEVATOR = -0.2;
/** Halvings: 0.1 / 2^9 leaves the elevator inside 0.0002 of the level position. */
const BISECTION_STEPS = 9;

/** The elevator that holds altitude at full throttle, by bisection on the climb rate. */
function findLevelElevator(): number {
  let sinks = SINKING_ELEVATOR;
  let climbs = CLIMBING_ELEVATOR;
  for (let step = 0; step < BISECTION_STEPS; step += 1) {
    const middle = (sinks + climbs) / 2;
    if (levelAttempt(middle).climbRateMs < 0) {
      sinks = middle;
    } else {
      climbs = middle;
    }
  }
  return (sinks + climbs) / 2;
}

/**
 * Drag in level flight at a chosen speed: the angle of attack that carries the
 * weight there, and what that angle costs.
 *
 * The thrust's own share of the lift is left out on purpose — at the speeds in
 * this scenario it is well under a percent of the weight — so this is the drag an
 * airframe of this mass must pay to hold a given speed level, independent of the
 * motor.
 */
function levelDragAt(speedMs: number): number {
  const liftCoef =
    weight / (0.5 * SEA_LEVEL_DENSITY * aircraft.geometry.wingArea * speedMs * speedMs);
  const alpha = (liftCoef - aircraft.lift.cl0) / aircraft.lift.clAlphaPerRad;
  return dragForce(aircraft, alpha, speedMs);
}

const LEVEL = levelAttempt(findLevelElevator());
/** A touch more back pressure: the aircraft climbs and slows. */
const PULLED = levelAttempt(LEVEL.elevator + 0.05);
/** A touch more forward pressure: it sinks and speeds up. */
const PUSHED = levelAttempt(LEVEL.elevator - 0.05);

/**
 * Maximum level speed, with the elevator holding altitude at full throttle.
 *
 * §3 asks for about 17 m/s, and the row in §8 has been "not measured" since T6b:
 * the climb scenario measures the climb, not the fastest straight-and-level the
 * airframe can hold, and the climb is flow at whatever attitude the aircraft
 * trims to. Measuring the top speed needs the elevator swept the way the glide
 * scenario sweeps it — here a bisection on the climb rate rather than a fixed
 * list, because the answer is a single elevator position and the number is what
 * that position holds.
 *
 * What the scenario asserts is not just the number. At the level condition, the
 * thrust along the flight path equals the drag (the same balance climb.test.ts
 * uses to explain its climb rate), and the wing plus the thrust's own lift share
 * carries exactly the weight. Both are identities of the settled state: no
 * coefficient is tuned to reach a target, so the gap to 17 m/s stays visible as
 * a measured result instead of disappearing into a data edit.
 */
describe('level flight at full throttle', () => {
  it('holds its altitude, at a speed that is not still drifting', () => {
    expect(Math.abs(LEVEL.climbRateMs)).toBeLessThan(0.01);
    expect(Math.abs(LEVEL.altitudeDriftM)).toBeLessThan(0.05);
    expect(Math.abs(LEVEL.speedDriftMs)).toBeLessThan(0.02);
    expect(LEVEL.airspeedMs).toBeGreaterThan(15.6);
    expect(LEVEL.airspeedMs).toBeLessThan(15.8);
  });

  it('flies at the speed where thrust along the path equals drag', () => {
    // The chord of this scenario: not "the number is 15.7" but "the number is
    // where the motor and the airframe agree" — they land four hundredths of a
    // percent apart.
    expect(LEVEL.thrustAlongPathN / LEVEL.dragN).toBeGreaterThan(0.99);
    expect(LEVEL.thrustAlongPathN / LEVEL.dragN).toBeLessThan(1.01);
    expect(Math.abs(LEVEL.liftSupportN / weight - 1)).toBeLessThan(0.002);
  });

  it('is the fastest level speed there is: pulling climbs, pushing sinks', () => {
    // Every slower speed is behind the stick, and pushing past the level
    // position trades altitude for speed, so this is the top of the envelope and
    // not one point on a flat plateau.
    expect(PULLED.climbRateMs).toBeGreaterThan(0.3);
    expect(PULLED.airspeedMs).toBeLessThan(LEVEL.airspeedMs);
    expect(PUSHED.climbRateMs).toBeLessThan(-0.5);
    expect(PUSHED.airspeedMs).toBeGreaterThan(LEVEL.airspeedMs);
  });

  it('misses the 17 m/s target, and the propeller is why', () => {
    // Full throttle is faster than the 50 % cruise the airframe trims at, and
    // slower than the propeller's own pitch speed, as it must be.
    expect(LEVEL.airspeedMs).toBeGreaterThan(trim.speedMs);
    expect(LEVEL.airspeedMs).toBeLessThan(pitchSpeed(aircraft));

    // The measured top speed is 82 % of pitch speed, which is what §4's rule of
    // thumb ("a propeller delivers roughly 80 % of pitch speed in level flight")
    // describes. The unloading model is therefore behaving, and the gap to 17 m/s
    // is the pitch speed itself: at the target the airframe needs more thrust
    // than this propeller has left there.
    expect(LEVEL.airspeedMs / pitchSpeed(aircraft)).toBeGreaterThan(0.8);
    expect(LEVEL.airspeedMs / pitchSpeed(aircraft)).toBeLessThan(0.85);
    expect(LEVEL.airspeedMs).toBeLessThan(17);
    // And the target is out of this propeller's reach rather than merely above
    // what the elevator sweep found: at 17 m/s the airframe's drag is 1.98 N and
    // the motor makes 1.07 N, a little over half of it.
    expect(thrustForce(aircraft, 1, 17)).toBeLessThan(0.6 * levelDragAt(17));
  });
});
