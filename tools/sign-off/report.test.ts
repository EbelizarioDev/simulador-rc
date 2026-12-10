/**
 * `npm run sign-off`: the §7 verification table of
 * `docs/calibration/ranger-v2-1220.md`, measured at the moment it prints.
 *
 * This is a report, not a gate. It flies the model through the same scenario
 * harness the calibration suite uses — `tests/scenario/harness.ts` — and prints,
 * for each §7 item, the number the model predicts, the band that item states
 * and a `PASS`/`MISS` against it. No number is copied out of the document: the
 * prose in §7 and §8 is a reading of these measurements, never their source, so
 * a change to the airframe shows up here as a different number instead of a
 * comment nobody re-reads.
 *
 * Why a second vitest config exists: `node` cannot import `src/**` directly
 * (the sources use extensionless imports) and neither can a plain script, so the
 * table runs under vitest through `vitest.sign-off.config.ts`, which includes
 * only this file. `npm test` keeps its own include (`tests/**`) and does not see
 * this entry.
 *
 * The measurements below repeat the scenario files instead of importing them:
 * a vitest scenario registers its `describe` block on import, so pulling one in
 * would run the suite again inside the report, and the alternative — exporting
 * the measurement from each scenario — would mean editing six files this task
 * does not own. Duplication is the price, and the agreement tests at the bottom
 * pay it: each printed number is asserted against the band the real scenario
 * asserts, so a divergence fails here instead of printing a confident wrong
 * answer at the field.
 */

import { describe, expect, it } from 'vitest';

import { dragForce, liftForce } from '../../src/core/aero';
import { pitchSpeed, wheelbase } from '../../src/core/aircraft';
import { thrustForce } from '../../src/core/forces';
import { quatConjugate, quatMultiply, vec3, type Quat } from '../../src/core/frames';
import { G, SEA_LEVEL_DENSITY } from '../../src/core/units';
import {
  STEPS_PER_SECOND,
  airspeed,
  alphaOf,
  bankAngleOf,
  bankedCruiseState,
  ceilingAlpha,
  climbRateOf,
  controls,
  coordinatedRadiusM,
  derivedStallSpeedMs,
  fly,
  groundedState,
  headingOf,
  loadAircraft,
  lowestClearance,
  mean,
  pitchOf,
  sideslipOf,
  trimmedState,
  trimOf,
  wheelClearances,
  wrapAngle,
} from '../../tests/scenario/harness';

const aircraft = loadAircraft();
const trim = trimOf(aircraft);
const weight = aircraft.mass.allUpMass * G;
const DEGREES = 180 / Math.PI;
const TARGET_BANK_RAD = (30 * Math.PI) / 180;

/** Format a measured number the way the document reads it. */
function fixed(value: number, digits: number): string {
  return value.toFixed(digits);
}

// ---------------------------------------------------------------------------
// 7.1 Hands-off level flight at 50 % throttle (S9)
// ---------------------------------------------------------------------------

interface HandsOffLevel {
  /** Largest height excursion over the thirty seconds, metres. */
  readonly heightDriftM: number;
  /** Largest speed excursion over the thirty seconds, m/s. */
  readonly speedDriftM: number;
}

/**
 * Thirty seconds at half throttle with the sticks centred, from the trim state.
 *
 * The drift is the worst excursion of the whole run, not the endpoint: a phugoid
 * that happened to cross zero at thirty seconds would look level and climb in
 * between, which is not "the airframe is trimmed for this".
 */
function measureHandsOffLevel(): HandsOffLevel {
  const start = trimmedState(aircraft, trim);
  const stick = controls({ throttle: 0.5 });
  let heightDriftM = 0;
  let speedDriftM = 0;

  fly(aircraft, start, () => stick, 30, (_index, current) => {
    heightDriftM = Math.max(
      heightDriftM,
      Math.abs(current.position.z - start.position.z),
    );
    speedDriftM = Math.max(speedDriftM, Math.abs(airspeed(current) - trim.speedMs));
  });

  return { heightDriftM, speedDriftM };
}

// ---------------------------------------------------------------------------
// 7.2 Timed climb to 100 m
// ---------------------------------------------------------------------------

interface Climb {
  readonly climbRateMs: number;
  /** The five seconds before the measured window, so "settled" is visible. */
  readonly previousClimbRateMs: number;
  readonly speedMs: number;
  /** Seconds from the throttle opening to 100 m, at the settled climb rate. */
  readonly timeTo100MSeconds: number;
}

/** Full throttle from the trim state, sticks centred, measured over the last five of thirty seconds. */
function measureClimb(): Climb {
  const windowStart = 25 * STEPS_PER_SECOND;
  let zAtPreviousStart = 0;
  let zAtWindowStart = 0;
  let speedSum = 0;
  let count = 0;

  const state = fly(
    aircraft,
    trimmedState(aircraft),
    () => controls({ throttle: 1 }),
    30,
    (index, current) => {
      if (index === 20 * STEPS_PER_SECOND) {
        zAtPreviousStart = current.position.z;
      }
      if (index === windowStart) {
        zAtWindowStart = current.position.z;
      }
      if (index > windowStart) {
        speedSum += airspeed(current);
        count += 1;
      }
    },
  );

  const climbRateMs = -(state.position.z - zAtWindowStart) / 5;
  return {
    climbRateMs,
    previousClimbRateMs: -(zAtWindowStart - zAtPreviousStart) / 5,
    speedMs: speedSum / count,
    timeTo100MSeconds: 100 / climbRateMs,
  };
}

// ---------------------------------------------------------------------------
// 7.3 Full 360° roll at cruise
// ---------------------------------------------------------------------------

interface Roll {
  /** Seconds from a centred stick to thirty degrees of bank. */
  readonly timeToTargetBankSec: number;
  /** Mean roll rate over the last tenth of a second before the target. */
  readonly settledRollRateDegPerSecond: number;
  /** Body roll rate at the first sample past ninety degrees of bank, °/s. */
  readonly rateAtVerticalDegPerSecond: number;
  /**
   * Seconds for one whole held roll, integrating the body roll rate `p` to 360°:
   * the airframe's rotation about its own longitudinal axis, wings level to wings
   * level, which is the turn the owner times.
   */
  readonly timeFor360Sec: number;
  /** The body roll the airframe had completed when the attitude reading claims 360°, degrees. */
  readonly bodyRollAtAttitude360Deg: number;
  /** The same instant read from the attitude instead of the rate, seconds. */
  readonly timeFor360ByAttitudeSec: number;
}

/**
 * The roll angle the Z-Y-X Euler decomposition of the attitude gives, radians.
 *
 * This is the roll a pilot reads off the wingtip while the nose stays near the
 * horizon, and it is a cross-check here, not the measurement. The extraction is
 * an `atan2` of the quaternion, so it only equals a roll while the relative pitch
 * stays away from ±90°: in a held full-aileron roll the nose drops 83° and the
 * decomposition trades roll for yaw instead of rolling, advancing 9° in one 4 ms
 * step where the airframe rolled half a degree. `measureRoll` reports what this
 * reading claims *and* what the airframe had really rolled at that instant, so
 * the two instruments are reconciled on the row instead of the one that disagrees
 * being quietly dropped.
 */
function rollAngleOf(startAttitude: Quat, attitude: Quat): number {
  const relative = quatMultiply(quatConjugate(startAttitude), attitude);
  return Math.atan2(
    2 * (relative.w * relative.x + relative.y * relative.z),
    1 - 2 * (relative.x * relative.x + relative.y * relative.y),
  );
}

/**
 * Aileron fully over at cruise throttle, the stick held there for the whole roll.
 *
 * Three readings, because they answer different questions. The time to thirty
 * degrees and the rate behind it are what `tests/scenario/bank.test.ts` asserts,
 * so they are what the report has to agree with. The full 360° is the manoeuvre
 * §7.3 asks the owner to time, and it is measured by integrating the body roll
 * rate `p` — the airframe's rotation about its own longitudinal axis — because an
 * attitude reading becomes misleading as pitch approaches vertical. The second
 * instrument is kept beside it so the disagreement is visible. This roll is also
 * not level: the airframe loses 46.58 m and accelerates from 13.56 to 27.68 m/s,
 * so the whole-turn average is higher than the initial rate at cruise.
 */
function measureRoll(): Roll {
  const rolling = controls({ aileron: 1, throttle: trim.throttle });
  const start = trimmedState(aircraft, trim);
  let timeToTargetBankSec = 0;
  let bodyRollRad = 0;
  let attitudeRollRad = 0;
  let previousAttitudeRollRad = 0;
  let timeFor360Sec = 0;
  let timeFor360ByAttitudeSec = 0;
  let bodyRollAtAttitude360Deg = 0;
  let rateAtVerticalDegPerSecond = 0;
  const rates: number[] = [];

  fly(aircraft, start, () => rolling, 6, (index, current) => {
    bodyRollRad += Math.abs(current.rates.x) / STEPS_PER_SECOND;
    if (timeFor360Sec === 0 && bodyRollRad >= 2 * Math.PI) {
      timeFor360Sec = index / STEPS_PER_SECOND;
    }
    const attitudeRoll = rollAngleOf(start.attitude, current.attitude);
    attitudeRollRad += Math.abs(wrapAngle(attitudeRoll - previousAttitudeRollRad));
    previousAttitudeRollRad = attitudeRoll;
    if (timeFor360ByAttitudeSec === 0 && attitudeRollRad >= 2 * Math.PI) {
      timeFor360ByAttitudeSec = index / STEPS_PER_SECOND;
      bodyRollAtAttitude360Deg = bodyRollRad * DEGREES;
    }
    if (rateAtVerticalDegPerSecond === 0 && Math.abs(bankAngleOf(current)) >= Math.PI / 2) {
      rateAtVerticalDegPerSecond = Math.abs(current.rates.x) * DEGREES;
    }
    if (timeToTargetBankSec === 0) {
      if (Math.abs(bankAngleOf(current)) < TARGET_BANK_RAD) {
        rates.push(current.rates.x);
        if (rates.length > 25) {
          rates.shift();
        }
      } else {
        timeToTargetBankSec = index / STEPS_PER_SECOND;
      }
    }
  });

  return {
    timeToTargetBankSec,
    settledRollRateDegPerSecond: mean(rates.slice(-25)) * DEGREES,
    rateAtVerticalDegPerSecond,
    timeFor360Sec,
    bodyRollAtAttitude360Deg,
    timeFor360ByAttitudeSec,
  };
}

// ---------------------------------------------------------------------------
// 7.4 Sustained 30° bank turn, and the hands-off spiral
// ---------------------------------------------------------------------------

interface Turn {
  readonly bankDeg: number;
  readonly airspeedMs: number;
  /** The radius the flight path actually swept. */
  readonly radiusM: number;
  readonly coordinatedRadiusM: number;
  readonly sideslipDeg: number;
  /** Seconds per full circle at the measured turn rate. */
  readonly circleSeconds: number;
}

/** A value held inside `+-limit`: a stick position, or an integral of one. */
function clampTo(value: number, limit: number): number {
  return Math.min(limit, Math.max(-limit, value));
}

/**
 * A held thirty-degree turn at cruise, flown the way a pilot flies it: the
 * aileron holds the bank, the elevator holds the height, both proportional loops
 * with a little integral, and the rudder stays centred.
 *
 * The loop is not decoration. Once the lateral set is coherent, the aileron's
 * steady roll moment is what balances `Cl_beta * beta` in the turn, so a
 * hand-picked aileron fraction only holds thirty degrees of bank at one
 * particular sideslip; the bank has to be flown. Same constants as
 * `tests/scenario/bank.test.ts`, so the numbers can be compared to it.
 */
function measureTurn(): Turn {
  const step = 1 / STEPS_PER_SECOND;
  const holdBankRad = (30.5 * Math.PI) / 180;
  const entry = trimmedState(aircraft, trim);
  let bankIntegral = 0;
  let climbIntegral = 0;
  let headings = 0;
  let speeds = 0;
  let banks = 0;
  let sideslips = 0;
  let count = 0;
  let previousHeading = headingOf(entry);

  fly(
    aircraft,
    entry,
    (_index, current) => {
      const bank = bankAngleOf(current);
      bankIntegral = clampTo(bankIntegral + (holdBankRad - bank) * step, 0.5);
      const aileron = clampTo(3 * (holdBankRad - bank) + 0.5 * bankIntegral, 1);
      const climb = climbRateOf(current);
      climbIntegral = clampTo(climbIntegral - climb * step, 0.5);
      const elevator = Math.min(1, Math.max(0, 0.15 + 0.35 * climbIntegral - 0.5 * climb));
      return controls({ aileron, elevator, throttle: trim.throttle });
    },
    20,
    (index, current) => {
      const heading = headingOf(current);
      if (index > 10 * STEPS_PER_SECOND) {
        headings += wrapAngle(heading - previousHeading);
        speeds += airspeed(current);
        banks += bankAngleOf(current);
        sideslips += sideslipOf(current);
        count += 1;
      }
      previousHeading = heading;
    },
  );

  const meanSpeed = speeds / count;
  const turnRate = headings / count / step;
  const meanBank = banks / count;

  return {
    bankDeg: meanBank * DEGREES,
    airspeedMs: meanSpeed,
    radiusM: Math.abs(meanSpeed / turnRate),
    coordinatedRadiusM: coordinatedRadiusM(meanBank, meanSpeed),
    sideslipDeg: (sideslips / count) * DEGREES,
    circleSeconds: (2 * Math.PI) / Math.abs(turnRate),
  };
}

interface Spiral {
  readonly entryBankDeg: number;
  readonly endBankDeg: number;
  readonly maxBankDeg: number;
  /** Largest rise between consecutive samples, degrees: zero means it only rolled out. */
  readonly worstRiseDeg: number;
  readonly heightLossM: number;
  readonly endSpeedMs: number;
}

/** Samples of the bank angle, every tenth of a second of the ten measured. */
const SPIRAL_SAMPLE_STEPS = Math.round(STEPS_PER_SECOND / 10);

/**
 * Banked thirty degrees at cruise, then nothing: the state is built rather than
 * flown into, and the sticks are centred for ten seconds, so what happens is the
 * airframe's and not a roll-in's.
 */
function measureSpiral(): Spiral {
  const entry = bankedCruiseState(aircraft, TARGET_BANK_RAD, trim);
  const stick = controls({ throttle: trim.throttle });
  const entryAltitudeM = -entry.position.z;
  const entryBankDeg = Math.abs(bankAngleOf(entry)) * DEGREES;
  let previousBankDeg = entryBankDeg;
  let maxBankDeg = entryBankDeg;
  let worstRiseDeg = 0;

  const state = fly(aircraft, entry, () => stick, 10, (index, current) => {
    if (index % SPIRAL_SAMPLE_STEPS !== 0) {
      return;
    }
    const bankDeg = Math.abs(bankAngleOf(current)) * DEGREES;
    maxBankDeg = Math.max(maxBankDeg, bankDeg);
    worstRiseDeg = Math.max(worstRiseDeg, bankDeg - previousBankDeg);
    previousBankDeg = bankDeg;
  });

  return {
    entryBankDeg,
    endBankDeg: Math.abs(bankAngleOf(state)) * DEGREES,
    maxBankDeg,
    worstRiseDeg,
    heightLossM: entryAltitudeM - -state.position.z,
    endSpeedMs: airspeed(state),
  };
}

// ---------------------------------------------------------------------------
// 7.5 Best glide with the throttle cut
// ---------------------------------------------------------------------------

interface Glide {
  readonly elevator: number;
  readonly airspeedMs: number;
  readonly sinkRateMs: number;
  readonly glideRatio: number;
}

/** One glide, motor off, elevator held where the pilot put it, measured over ten seconds after settling. */
function glideAt(elevator: number): Glide {
  const windowStart = 30 * STEPS_PER_SECOND;
  let zAtWindowStart = 0;
  let xAtWindowStart = 0;
  let speedSum = 0;
  let count = 0;

  const state = fly(
    aircraft,
    trimmedState(aircraft),
    () => controls({ throttle: 0, elevator }),
    40,
    (index, current) => {
      if (index === windowStart) {
        zAtWindowStart = current.position.z;
        xAtWindowStart = current.position.x;
      }
      if (index > windowStart) {
        speedSum += airspeed(current);
        count += 1;
      }
    },
  );

  const heightLost = state.position.z - zAtWindowStart;
  const distance = state.position.x - xAtWindowStart;
  return {
    elevator,
    airspeedMs: speedSum / count,
    sinkRateMs: heightLost / 10,
    glideRatio: distance / heightLost,
  };
}

const GLIDE_SWEEP = [0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9];

/** The elevator positions a pilot would try between a shallow and a steep glide, best ratio kept. */
function measureGlide(): { best: Glide; handsOff: Glide; tooFast: Glide; tooSlow: Glide } {
  const attempts = GLIDE_SWEEP.map(glideAt);
  const best = attempts.reduce((one, next) =>
    next.glideRatio > one.glideRatio ? next : one,
  );
  return { best, handsOff: glideAt(0), tooFast: glideAt(0.2), tooSlow: glideAt(1) };
}

// ---------------------------------------------------------------------------
// 7.6 Stall, and which wing drops
// ---------------------------------------------------------------------------

interface Stall {
  readonly minSpeedMs: number;
  readonly maxAlphaRad: number;
  /** Speed at which the lift curve first ran out, or null if it never did. */
  readonly crossingSpeedMs: number | null;
  /** Body pitch rate a fifth of a second after the wing gave up, nose-down negative. */
  readonly pitchRateAfterCrossing: number | null;
}

/** Motor off from the trim state, with the elevator where the pilot holds it. */
function measureStall(elevator: number): Stall {
  let minSpeedMs = Number.POSITIVE_INFINITY;
  let maxAlphaRad = Number.NEGATIVE_INFINITY;
  let crossingSpeedMs: number | null = null;
  let crossingIndex = -1;
  let pitchRateAfterCrossing: number | null = null;

  fly(
    aircraft,
    trimmedState(aircraft),
    () => controls({ throttle: 0, elevator }),
    30,
    (index, current) => {
      const speed = airspeed(current);
      const alpha = alphaOf(current);
      minSpeedMs = Math.min(minSpeedMs, speed);
      maxAlphaRad = Math.max(maxAlphaRad, alpha);
      if (crossingSpeedMs === null && alpha >= CEILING_ALPHA) {
        crossingSpeedMs = speed;
        crossingIndex = index;
      }
      if (crossingIndex > 0 && index === crossingIndex + STEPS_PER_SECOND / 5) {
        pitchRateAfterCrossing = current.rates.y;
      }
    },
  );

  return { minSpeedMs, maxAlphaRad, crossingSpeedMs, pitchRateAfterCrossing };
}

// ---------------------------------------------------------------------------
// 7.7 Maximum level speed at full throttle
// ---------------------------------------------------------------------------

/** Long enough for the phugoid to die: ten seconds after this, the path is straight. */
const SETTLE_SECONDS = 20;
/** The window the number is measured over, so "sustained" means ten seconds of it. */
const WINDOW_SECONDS = 10;
/** Halvings: 0.1 / 2^9 leaves the elevator inside 0.0002 of the level position. */
const BISECTION_STEPS = 9;

interface Level {
  readonly elevator: number;
  readonly airspeedMs: number;
  readonly climbRateMs: number;
  readonly altitudeDriftM: number;
  readonly speedDriftMs: number;
  /** Thrust along the flight path, `T cos alpha`, in newtons. */
  readonly thrustAlongPathN: number;
  readonly dragN: number;
  readonly liftSupportN: number;
}

/** One full-throttle flight with the elevator held where the pilot put it, measured over the last ten seconds. */
function levelAttempt(elevator: number): Level {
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
    thrustAlongPathN: thrust * Math.cos(alpha),
    dragN: dragForce(aircraft, alpha, speed),
    liftSupportN: liftForce(aircraft, alpha, speed) + thrust * Math.sin(alpha),
  };
}

/** The elevator that holds altitude at full throttle, by bisection on the climb rate. */
function findLevelElevator(): number {
  let sinks = -0.2;
  let climbs = -0.1;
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

/** Drag in level flight at a chosen speed, with the thrust's own lift share left out. */
function levelDragAt(speedMs: number): number {
  const liftCoef =
    weight / (0.5 * SEA_LEVEL_DENSITY * aircraft.geometry.wingArea * speedMs * speedMs);
  const alpha = (liftCoef - aircraft.lift.cl0) / aircraft.lift.clAlphaPerRad;
  return dragForce(aircraft, alpha, speedMs);
}

/** The top of the envelope, found the way a pilot finds it: push until the nose stops coming up. */
function measureMaxLevelSpeed(): { level: Level; pulled: Level; pushed: Level } {
  const level = levelAttempt(findLevelElevator());
  return {
    level,
    pulled: levelAttempt(level.elevator + 0.05),
    pushed: levelAttempt(level.elevator - 0.05),
  };
}

const CEILING_ALPHA = ceilingAlpha(aircraft);
const STALL_G_SPEED = derivedStallSpeedMs(aircraft);

// ---------------------------------------------------------------------------
// 7.8 Takeoff run, rotation, nosewheel authority, and the landing
// ---------------------------------------------------------------------------

/**
 * The strip rows, repeated here the way every other row is: the same airframe,
 * the same sticks and the same readings as `tests/scenario/takeoff.test.ts`,
 * `landing.test.ts` and `rollout.test.ts`, flown again so the table prints what
 * the model does now. The agreement tests at the bottom check each number against
 * the window the real scenario asserts.
 *
 * Bands: §3 has no target for anything on the strip, so all of them are derived
 * here from the parts §3 and §4 do state — the lift-off speed from the stall speed
 * and a stated multiple, the run from §4's thrust against mass, rolling
 * resistance and drag, the attitude from the lift curve, the touchdown sink from
 * §3's own best-glide sink, and the turn radius from the gear's geometry. They are
 * provisional, invented to calibrate against, and the table marks them `prov.`
 * for exactly that reason: the owner's §7.8 measurement replaces them.
 */

/** Degrees per radian, for the attitudes the strip is read in. */
const DEG = 180 / Math.PI;
/** The multiple of the 1 g stall speed a trainer rotates out at: see takeoff.test.ts. */
const LIFTOFF_MULTIPLE_MIN = 1.15;
const LIFTOFF_MULTIPLE_MAX = 1.25;
const LIFTOFF_SPEED_MIN_MS = LIFTOFF_MULTIPLE_MIN * STALL_G_SPEED;
const LIFTOFF_SPEED_MAX_MS = LIFTOFF_MULTIPLE_MAX * STALL_G_SPEED;
/** The pilot's rotation: pull at the bottom of the band and hold half the elevator. */
const ROTATION_ELEVATOR = 0.5;
const LIFTOFF_CLEARANCE_M = 0.001;
/** The flare is pulled at one metre above the strip. */
const FLARE_HEIGHT_M = 1;
/** The flare positions the landing scenario sweeps, from a gentle round-out to a hard pull. */
const FLARE_SWEEP = [0.4, 0.5, 0.6, 0.7, 0.8, 0.9];

/** The weight and the rolling resistance, from the gear's own data, newtons. */
const WEIGHT_N = aircraft.mass.allUpMass * G;
const ROLLING_RESISTANCE_N = aircraft.gear.rollingResistanceCoefficient * WEIGHT_N;

/** Acceleration along the strip at `speedMs`, m/s^2: §4's thrust less resistance and drag. */
function groundAcceleration(speedMs: number): number {
  return (
    (thrustForce(aircraft, 1, speedMs) - ROLLING_RESISTANCE_N - dragForce(aircraft, 0, speedMs)) /
    aircraft.mass.allUpMass
  );
}

/** `∫ v dv / a(v)`: the ground run §4's thrust against mass predicts, metres. */
function derivedGroundRunM(speedMs: number): number {
  const intervals = 2000;
  let distance = 0;
  for (let index = 0; index < intervals; index += 1) {
    const low = (speedMs * index) / intervals;
    const high = (speedMs * (index + 1)) / intervals;
    const middle = (low + high) / 2;
    distance += (middle / groundAcceleration(middle)) * (high - low);
  }
  return distance;
}

/** The attitude at which the wing carries the weight at `speedMs`, degrees. */
function attitudeCarryingWeightDeg(speedMs: number): number {
  const liftCoef =
    WEIGHT_N / (0.5 * SEA_LEVEL_DENSITY * aircraft.geometry.wingArea * speedMs * speedMs);
  return ((liftCoef - aircraft.lift.cl0) / aircraft.lift.clAlphaPerRad) * DEG;
}

interface Takeoff {
  readonly distanceM: number;
  /** Distance covered when the nose wheel first left the plane, metres; null if it never did. */
  readonly noseUpDistanceM: number | null;
  /** Lift-off distance minus the nose-up distance: the strip spent rotating, metres. */
  readonly rotationDistanceM: number | null;
  readonly timeS: number;
  readonly speedMs: number;
  readonly pitchDeg: number;
  readonly climbRate5sMs: number;
}

/** Full throttle from rest, elevator neutral until rotation, then half up, held five seconds. */
function measureTakeoff(): Takeoff {
  let liftOffIndex = -1;
  let noseUpDistanceM: number | null = null;
  let distanceM = 0;
  let speedMs = 0;
  let pitchDeg = 0;
  let climbRate5sMs = Number.NaN;

  fly(
    aircraft,
    groundedState(aircraft),
    (_index, current) =>
      controls({
        throttle: 1,
        elevator: airspeed(current) >= LIFTOFF_SPEED_MIN_MS ? ROTATION_ELEVATOR : 0,
      }),
    30,
    (index, current) => {
      const nose = wheelClearances(aircraft, current).nose;
      if (noseUpDistanceM === null && nose > LIFTOFF_CLEARANCE_M) {
        noseUpDistanceM = current.position.x;
      }
      if (liftOffIndex < 0 && lowestClearance(aircraft, current) > LIFTOFF_CLEARANCE_M) {
        liftOffIndex = index;
        distanceM = current.position.x;
        speedMs = airspeed(current);
        pitchDeg = pitchOf(current) * DEG;
      }
      if (liftOffIndex > 0 && index === liftOffIndex + 5 * STEPS_PER_SECOND) {
        climbRate5sMs = climbRateOf(current);
      }
    },
  );

  return {
    distanceM,
    noseUpDistanceM,
    rotationDistanceM: noseUpDistanceM === null ? null : distanceM - noseUpDistanceM,
    timeS: liftOffIndex / STEPS_PER_SECOND,
    speedMs,
    pitchDeg,
    climbRate5sMs,
  };
}

interface Landing {
  /** The elevator the solved flare held, -1..1, up positive. */
  readonly flareElevator: number;
  readonly sinkMs: number;
  readonly speedMs: number;
  readonly pitchDeg: number;
  readonly rolloutM: number;
}

/**
 * Best-glide approach with the throttle cut, the solved flare at one metre, brakes at touchdown.
 *
 * The approach elevator is `GLIDE.best.elevator` and not the 0.7 it used to be
 * hard-coded to: 0.7 was the *old* airframe's best glide, and when T13 moved `Cm0`
 * the best glide became 0.6. A hard-coded 0.7 kept flying an approach the landing
 * scenario no longer flies, and the two measurements drifted 0.5 m/s apart — which
 * is exactly what the agreement test at the bottom exists to catch. T4 moved it
 * again, to 0.40, for the same reason: it is solved from the sweep, never stored.
 *
 * The flare is solved the same way the landing scenario solves it (`FLARE_SWEEP`,
 * least sink) instead of the fixed 0.85: with the fitted elevator authority that
 * input over-rotates and sinks 2.212 m/s, past the 1.0 m/s limit.
 */
function measureLanding(flare: number | null): Landing {
  const approachStick = controls({ throttle: 0, elevator: GLIDE.best.elevator });
  let state = { ...trimmedState(aircraft), position: vec3(0, 0, -55) };
  state = fly(aircraft, state, () => approachStick, 25);
  while (flare !== null && -state.position.z - 0.133 > FLARE_HEIGHT_M) {
    state = fly(aircraft, state, () => approachStick, 0.2);
  }

  let touchdown = state;
  for (let index = 1; index <= 200 * STEPS_PER_SECOND; index += 1) {
    touchdown = state;
    state = fly(
      aircraft,
      state,
      () => controls({ throttle: 0, elevator: flare ?? GLIDE.best.elevator }),
      1 / STEPS_PER_SECOND,
    );
    if (lowestClearance(aircraft, state) < 1e-4) {
      break;
    }
  }

  const touchdownX = state.position.x;
  for (let slice = 0; slice < 60 && airspeed(state) >= 0.02; slice += 1) {
    state = fly(aircraft, state, () => controls(), 0.5, undefined, 1);
  }

  return {
    flareElevator: flare ?? GLIDE.best.elevator,
    sinkMs: -climbRateOf(touchdown),
    speedMs: airspeed(touchdown),
    pitchDeg: pitchOf(touchdown) * DEG,
    rolloutM: state.position.x - touchdownX,
  };
}

interface Nosewheel {
  /** Radius of the CG path at walking pace with full pedal, metres. */
  readonly radiusM: number;
  /** The pedal that corrects a stated 0.2 m / 3 degree entry at taxi speed. */
  readonly pedalAtTaxi: number;
  /** The same at 8 m/s. */
  readonly pedalAtSpeed: number;
}

/** The pedal loop and the full-pedal turn, exactly as `tests/scenario/rollout.test.ts` flies them. */
function measureNosewheel(): Nosewheel {
  const clampTo = (value: number, limit: number): number =>
    Math.min(limit, Math.max(-limit, value));
  const correction = (speedMs: number): number => {
    const entry = (3 * Math.PI) / 180;
    let state = groundedState(aircraft, speedMs);
    state = {
      ...state,
      position: vec3(0, 0.2, state.position.z),
      velocity: vec3(speedMs * Math.cos(entry), speedMs * Math.sin(entry), 0),
      attitude: { w: Math.cos(entry / 2), x: 0, y: 0, z: Math.sin(entry / 2) },
    };
    let peak = 0;
    for (let index = 0; index < 8 * STEPS_PER_SECOND; index += 1) {
      const offset = state.position.y;
      const heading = wrapAngle(headingOf(state));
      const pedal = clampTo(-(2 * offset + 1.5 * heading + 0.3 * state.rates.z), 1);
      peak = Math.max(peak, Math.abs(pedal));
      state = fly(
        aircraft,
        state,
        () => controls({ throttle: 0, rudder: pedal }),
        1 / STEPS_PER_SECOND,
      );
    }
    return peak;
  };

  const speedMs = 1.5;
  let state = groundedState(aircraft, speedMs);
  const hold = (): number => clampTo(0.4 + 1.2 * (speedMs - airspeed(state)), 1);
  for (let index = 0; index < 2 * STEPS_PER_SECOND; index += 1) {
    state = fly(aircraft, state, () => controls({ throttle: hold(), rudder: 1 }), 1 / STEPS_PER_SECOND);
  }
  let yaw = 0;
  let speed = 0;
  let previous = headingOf(state);
  const measureSteps = 2 * STEPS_PER_SECOND;
  for (let index = 0; index < measureSteps; index += 1) {
    state = fly(aircraft, state, () => controls({ throttle: hold(), rudder: 1 }), 1 / STEPS_PER_SECOND);
    const heading = headingOf(state);
    yaw += wrapAngle(heading - previous);
    speed += airspeed(state);
    previous = heading;
  }
  const yawRate = yaw / measureSteps / (1 / STEPS_PER_SECOND);

  return {
    radiusM: speed / measureSteps / Math.abs(yawRate),
    pedalAtTaxi: correction(3),
    pedalAtSpeed: correction(8),
  };
}

/** The linkage's own radius: `wheelbase / tan(steer limit)`, metres. */
const KINEMATIC_TURN_RADIUS_M = wheelbase(aircraft) / Math.tan(aircraft.gear.steeringLimitRad);

// ---------------------------------------------------------------------------
// The measurements, flown once on load: every table row reads these.
// ---------------------------------------------------------------------------

const HANDS_OFF = measureHandsOffLevel();
const CLIMB = measureClimb();
const ROLL = measureRoll();
const TURN = measureTurn();
const SPIRAL = measureSpiral();
const GLIDE = measureGlide();
const STALL = measureStall(1);
const GLIDE_CENTRED = measureStall(0);
const MAX_SPEED = measureMaxLevelSpeed();
const TAKEOFF = measureTakeoff();
/** The landing through the solved flare: the stick that leaves the wheels with the least sink. */
const LANDING = FLARE_SWEEP.map((flare) => measureLanding(flare)).reduce((best, next) =>
  next.sinkMs < best.sinkMs ? next : best,
);
const NOSEWHEEL = measureNosewheel();

/** The ground-run band §4 predicts for the derived lift-off band, metres. */
const DERIVED_RUN_MIN_M = derivedGroundRunM(LIFTOFF_SPEED_MIN_MS);
const DERIVED_RUN_MAX_M = derivedGroundRunM(LIFTOFF_SPEED_MAX_MS);
/** The attitude the same band implies, degrees: higher at the slow end. */
const DERIVED_ATTITUDE_MIN_DEG = attitudeCarryingWeightDeg(LIFTOFF_SPEED_MAX_MS);
const DERIVED_ATTITUDE_MAX_DEG = attitudeCarryingWeightDeg(LIFTOFF_SPEED_MIN_MS);
/** The linkage's radius band: the geometry plus or minus five per cent. */
const DERIVED_TURN_MIN_M = 0.95 * KINEMATIC_TURN_RADIUS_M;
const DERIVED_TURN_MAX_M = 1.05 * KINEMATIC_TURN_RADIUS_M;
/** The touchdown sink band: no more than §3's own sink at best glide. */
const DERIVED_SINK_MAX_MS = 1;

/** A band as the table reads it: two rounded ends and the unit, no space before a degree sign. */
function bandOf(low: number, high: number, unit: string, digits = 1): string {
  const gap = unit.startsWith('°') ? '' : ' ';
  return `${fixed(low, digits)}–${fixed(high, digits)}${gap}${unit}`;
}


// ---------------------------------------------------------------------------
// The table
// ---------------------------------------------------------------------------

type Verdict = 'PASS' | 'MISS' | '—';

interface Row {
  readonly id: string;
  readonly manoeuvre: string;
  readonly model: string;
  readonly band: string;
  readonly verdict: Verdict;
}

/** Fixed column widths, so the table stays inside a terminal. */
const COLUMNS = {
  id: 3,
  manoeuvre: 36,
  model: 30,
  band: 20,
  verdict: 9,
} as const;

/**
 * Items whose targets are still invented, and say so in the table. §7.3's band
 * and §7.4's band and spiral were written by the author of the calibration
 * document to have something to calibrate against; no measurement of the real
 * Ranger supports either yet. The marker is not tidiness: the owner reads this
 * at the field, and a number in a band means nothing if the band is a guess.
 */
const PROVISIONAL = '· prov.';

/** PASS inside the band, MISS outside it. A report has no third verdict. */
function verdictOf(inside: boolean): Verdict {
  return inside ? 'PASS' : 'MISS';
}

function inside(value: number, min: number, max: number): boolean {
  return value >= min && value <= max;
}

const ROWS: readonly Row[] = [
  {
    id: '7.1',
    manoeuvre: 'Nivel manos fuera, 50 % de gas, 30 s',
    model: `${fixed(HANDS_OFF.heightDriftM, 5)} m · ${fixed(HANDS_OFF.speedDriftM, 5)} m/s`,
    band: '±0.05 m · ±0.05 m/s',
    verdict: verdictOf(
      inside(HANDS_OFF.heightDriftM, -0.05, 0.05) &&
        inside(HANDS_OFF.speedDriftM, -0.05, 0.05),
    ),
  },
  {
    id: '7.2',
    manoeuvre: 'Ascenso a fondo hasta 100 m',
    model: `${fixed(CLIMB.climbRateMs, 2)} m/s a ${fixed(CLIMB.speedMs, 2)} m/s · 100 m en ${fixed(CLIMB.timeTo100MSeconds, 1)} s`,
    band: '51–54 s',
    verdict: verdictOf(inside(CLIMB.timeTo100MSeconds, 51, 54)),
  },
  {
    id: '7.3',
    manoeuvre: '360° de alabeo a crucero',
    model: `tasa del cuerpo integrada, ${fixed(ROLL.timeFor360Sec, 2)} s · ${fixed(
      360 / ROLL.timeFor360Sec,
      1,
    )} °/s medios`,
    // 360/130 to 360/90: §3's roll-rate target turned into a time, never the
    // model's own number turned into its own band.
    band: `2.8–4.0 s ${PROVISIONAL}`,
    verdict: verdictOf(inside(ROLL.timeFor360Sec, 2.8, 4.0)),
  },
  {
    id: '7.4',
    manoeuvre: 'Viraje 30° y espiral manos fuera',
    model: `${fixed(TURN.sideslipDeg, 2)}° · ${fixed(TURN.radiusM, 2)} m · ${fixed(TURN.circleSeconds, 2)} s/vuelta · espiral ${fixed(SPIRAL.endBankDeg, 2)}° a 10 s`,
    band: `1–3° · 30–32 m · 3–12° a 10 s ${PROVISIONAL}`,
    verdict: verdictOf(
      inside(TURN.sideslipDeg, 1, 3) &&
        inside(TURN.radiusM, 30, 32) &&
        inside(SPIRAL.endBankDeg, 3, 12),
    ),
  },
  {
    id: '7.5',
    manoeuvre: 'Mejor planeo, motor corto',
    model: `${fixed(GLIDE.best.glideRatio, 2)} : 1 a ${fixed(GLIDE.best.airspeedMs, 2)} m/s · ${fixed(GLIDE.best.sinkRateMs, 2)} m/s de descenso · ${fixed(GLIDE.handsOff.glideRatio, 2)} : 1 manos fuera`,
    band: '9 : 1 ± 1.5',
    verdict: verdictOf(inside(GLIDE.best.glideRatio, 7.5, 10.5)),
  },
  {
    id: '7.6',
    manoeuvre: 'Pérdida a motor corto, tirón a fondo',
    // 6.27 m/s con la autoridad de ascensor ajustada por T4 (0.70): 5.71 con la
    // estimación de libro 0.5. La banda de §3 no se movió, así que la fila pasa de
    // PASS a MISS: el tirón a fondo rota el avión más rápido y llega al techo de
    // sustentación con más velocidad todavía.
    model: `${fixed(STALL.crossingSpeedMs ?? Number.NaN, 2)} m/s · el ala no cae, sin término asimétrico`,
    band: '5.4–5.9 m/s',
    verdict: verdictOf(inside(STALL.crossingSpeedMs ?? Number.NaN, 5.4, 5.9)),
  },
  {
    id: '7.7',
    manoeuvre: 'Velocidad máxima nivelada, a fondo',
    model: `${fixed(MAX_SPEED.level.airspeedMs, 2)} m/s (${fixed(MAX_SPEED.level.airspeedMs * 3.6, 1)} km/h)`,
    band: '15.6–15.8 m/s',
    verdict: verdictOf(inside(MAX_SPEED.level.airspeedMs, 15.6, 15.8)),
  },
  {
    id: '7.8',
    manoeuvre: 'Despegue, rotación, rueda de nariz, aterrizaje',
    model:
      `despegue ${fixed(TAKEOFF.distanceM, 1)} m, ${fixed(TAKEOFF.timeS, 2)} s, ${fixed(TAKEOFF.speedMs, 2)} m/s, ${fixed(TAKEOFF.pitchDeg, 2)}°` +
      (TAKEOFF.rotationDistanceM === null
        ? ''
        : `, nariz arriba ${fixed(TAKEOFF.noseUpDistanceM as number, 2)} m y rotación ${fixed(TAKEOFF.rotationDistanceM, 2)} m`) +
      `, +${fixed(TAKEOFF.climbRate5sMs, 2)} m/s a 5 s` +
      ` · aterrizaje ${fixed(LANDING.sinkMs, 2)} m/s a ${fixed(LANDING.speedMs, 2)} m/s, ${fixed(LANDING.pitchDeg, 2)}°, ${fixed(LANDING.rolloutM, 2)} m, flare ${fixed(LANDING.flareElevator, 2)}` +
      ` · giro ${fixed(NOSEWHEEL.radiusM, 2)} m, pedal ${fixed(NOSEWHEEL.pedalAtTaxi, 2)} / ${fixed(NOSEWHEEL.pedalAtSpeed, 2)}`,
    band:
      `despegue ${bandOf(DERIVED_RUN_MIN_M, DERIVED_RUN_MAX_M, 'm')}, ${bandOf(LIFTOFF_SPEED_MIN_MS, LIFTOFF_SPEED_MAX_MS, 'm/s', 2)}, ${bandOf(DERIVED_ATTITUDE_MIN_DEG, DERIVED_ATTITUDE_MAX_DEG, '°')}` +
      ` · aterrizaje 0–${fixed(DERIVED_SINK_MAX_MS, 1)} m/s · giro ${bandOf(DERIVED_TURN_MIN_M, DERIVED_TURN_MAX_M, 'm', 2)} ${PROVISIONAL}`,
    verdict: verdictOf(
      inside(TAKEOFF.distanceM, DERIVED_RUN_MIN_M, DERIVED_RUN_MAX_M) &&
        inside(TAKEOFF.speedMs, LIFTOFF_SPEED_MIN_MS, LIFTOFF_SPEED_MAX_MS) &&
        inside(TAKEOFF.pitchDeg, DERIVED_ATTITUDE_MIN_DEG, DERIVED_ATTITUDE_MAX_DEG) &&
        inside(LANDING.sinkMs, 0, DERIVED_SINK_MAX_MS) &&
        inside(NOSEWHEEL.radiusM, DERIVED_TURN_MIN_M, DERIVED_TURN_MAX_M),
    ),
  },
];

/** Break a cell into lines that fit its column, so no row runs off the terminal. */
function wrapCell(text: string, width: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    if (line === '') {
      line = word;
    } else if (line.length + 1 + word.length <= width) {
      line = `${line} ${word}`;
    } else {
      lines.push(line);
      line = word;
    }
  }
  lines.push(line);
  return lines;
}

/** One printed row, which may occupy several lines when a cell is longer than its column. */
function renderRow(cells: readonly string[]): string[] {
  const widths = [
    COLUMNS.id,
    COLUMNS.manoeuvre,
    COLUMNS.model,
    COLUMNS.band,
    COLUMNS.verdict,
  ];
  const wrapped = cells.map((cell, index) => wrapCell(cell, widths[index] ?? 0));
  const height = Math.max(...wrapped.map((lines) => lines.length));
  const rendered: string[] = [];
  for (let line = 0; line < height; line += 1) {
    const text = wrapped
      .map((lines, index) => (lines[line] ?? '').padEnd(widths[index] ?? 0))
      .join('  ')
      .trimEnd();
    rendered.push(text);
  }
  return rendered;
}

/** A row as the cells the renderer takes, so the header and the table share one path. */
function cellsOf(row: Row): string[] {
  return [row.id, row.manoeuvre, row.model, row.band, row.verdict];
}

/** The whole report: title, table, and the two things a reader has to know to read it. */
function reportText(): string {
  const header = ['ID', 'Maniobra', 'Modelo predice', 'Banda', 'Veredicto'];
  const separator = [
    '-'.repeat(COLUMNS.id),
    '-'.repeat(COLUMNS.manoeuvre),
    '-'.repeat(COLUMNS.model),
    '-'.repeat(COLUMNS.band),
    '-'.repeat(COLUMNS.verdict),
  ].join('  ');

  const lines: string[] = [
    'Sign-off del modelo contra docs/calibration/ranger-v2-1220.md §7',
    'Números medidos ahora mismo por el arnés de escenarios (tests/scenario/harness.ts),',
    'en aire quieto desde el estado de recorte. Ninguno se copia del documento.',
    '',
    ...renderRow(header),
    separator,
    ...ROWS.flatMap((row) => renderRow(cellsOf(row))),
    '',
    'prov. = objetivo provisional, inventado para calibrar: nadie lo midió en el avión real.',
    '7.3 mide una vuelta completa sobre el eje longitudinal del avión, que es lo que el dueño',
    `cronometra: integra la tasa de alabeo del cuerpo (p), ${fixed(ROLL.timeFor360Sec, 2)} s por vuelta. Leída desde la`,
    `actitud, la misma vuelta da ${fixed(ROLL.timeFor360ByAttitudeSec, 2)} s, y esa lectura no sirve: con la nariz baja,`,
    `la extracción de Euler deja de medir un alabeo —dice 360° con ${fixed(ROLL.bodyRollAtAttitude360Deg, 0)}° de vuelo real—;`,
    'con otro cabeceo la misma extracción erraba hacia el otro lado, así que el instrumento no es',
    'fiable en ninguna dirección y por eso la fila usa la tasa del cuerpo.',
    'PASS/MISS compara el número medido con la banda que §7 declara, no con el avión: contra el',
    'avión compara el dueño, con las mediciones de §7.',
    'ASUMIDO — provisional, no medido: §3 lleva las nueve filas de pista que ganó con la reescritura de',
    '§7.8, y son derivadas, no medidas, con esa misma marca; la banda de 7.8 se califica contra ellas.',
    'Carrera 6.1–7.6 m: §4, empuje estático 0.93 W descargando lineal hasta la velocidad de',
    'paso, contra masa, resistencia a la rodadura 0.03 W y arrastre a alfa cero, integrado hasta la',
    'velocidad de despegue derivada. Esa velocidad 8.4–9.1 m/s es 1.15–1.25 × la pérdida de §3 (CL 0.98–0.83',
    'de CL_max), y la actitud 7.4–9.3° es la curva de sustentación a esas velocidades. Aterrizaje 0–1.0 m/s:',
    'el hundimiento máximo es el de §3 en mejor planeo, porque un flare que hunde más no frenó nada.',
    'Giro 0.37–0.41 m: batalla / tan(20°) de la geometría del tren (0.143 / tan 20° = 0.392 m), ±5 %.',
    'Ninguna de estas bandas es una medición del Ranger del dueño, y por eso 7.8 va con prov.:',
    'su §7.8 es el que las reemplaza.',
    'Un MISS no es un fallo del comando: esto es un informe, sale con 0, y el MISS es la',
    'información que el dueño lleva al campo.',
  ];
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// The report prints, and the agreement it owes the suite
// ---------------------------------------------------------------------------

describe('sign-off report', () => {
  it('prints the §7 table', () => {
    console.log(`\n${reportText()}\n`);
    expect(ROWS).toHaveLength(8);
  });

  it('covers 7.1 to 7.8 in order, with 7.8 measured from the strip and the provisional rows marked', () => {
    expect(ROWS.map((row) => row.id)).toEqual([
      '7.1',
      '7.2',
      '7.3',
      '7.4',
      '7.5',
      '7.6',
      '7.7',
      '7.8',
    ]);
    // 7.8 is no longer a placeholder: it prints numbers this run produced, from
    // the same harness, and it carries its derived-band marker.
    expect(ROWS[7]?.model).not.toContain('NOT MEASURABLE');
    expect(ROWS[7]?.model).toContain('despegue');
    expect(ROWS[7]?.model).toContain('aterrizaje');
    expect(ROWS[7]?.model).toContain(fixed(TAKEOFF.distanceM, 1));
    expect(ROWS[7]?.band).toContain('prov.');
    expect(ROWS[7]?.verdict).not.toBe('—');
    for (const id of ['7.3', '7.4', '7.8']) {
      expect(ROWS.find((row) => row.id === id)?.band).toContain('prov.');
    }
    // Every row carries a number this run produced, not prose from §7.
    for (const row of ROWS) {
      expect(row.verdict).not.toBe('—');
    }
  });

  it('stays inside a readable terminal width', () => {
    const widest = Math.max(...reportText().split('\n').map((line) => line.length));
    expect(widest).toBeLessThanOrEqual(110);
  });

  // Each test below is the agreement with the scenario that measures the same
  // thing: the printed number must sit in the band that scenario asserts, so a
  // report that drifts away from the suite fails here instead of reading well at
  // the field. The bands here are the scenarios', not §7's prose.
  it('agrees with the suite: 7.1 drift under 5 cm and 5 cm/s', () => {
    expect(HANDS_OFF.heightDriftM).toBeLessThan(0.05);
    expect(HANDS_OFF.speedDriftM).toBeLessThan(0.05);
  });

  // Measured 1.48 m/s at 14.03 m/s, against 1.89 at 13.47 before T13: the
  // slipstream over the tail stiffens the pitch axis in the climb too, so the
  // airframe trims at 1.21 deg instead of 1.56 deg and has to fly faster, where
  // the propeller's linear unloading leaves it less excess thrust. The band is the
  // scenario's, not a target.
  it('agrees with the suite: 7.2 climbs 1.45–1.50 m/s at 13.9–14.2 m/s, settled', () => {
    expect(CLIMB.climbRateMs).toBeGreaterThan(1.45);
    expect(CLIMB.climbRateMs).toBeLessThan(1.5);
    expect(CLIMB.speedMs).toBeGreaterThan(13.9);
    expect(CLIMB.speedMs).toBeLessThan(14.2);
    expect(Math.abs(CLIMB.previousClimbRateMs - CLIMB.climbRateMs)).toBeLessThan(0.02);
  });

  it('agrees with the suite: 7.3 thirty degrees of bank in 0.34–0.36 s at 89–92 °/s', () => {
    // A11 0.40 → 0.57: 0.496 → 0.348 s; 60.90 → 90.33 °/s.
    expect(ROLL.timeToTargetBankSec).toBeGreaterThan(0.34);
    expect(ROLL.timeToTargetBankSec).toBeLessThan(0.36);
    expect(ROLL.settledRollRateDegPerSecond).toBeGreaterThan(89);
    expect(ROLL.settledRollRateDegPerSecond).toBeLessThan(92);
  });

  // 7.3 is the one row whose figure the document itself carried wrong, so the
  // report owns the definition: one full turn about the airframe's longitudinal
  // axis, which is the body roll rate integrated and not the attitude.
  it('measures the whole roll about the body axis, at about three seconds', () => {
    // The owner's approximate count: «unos 3 segundos». 0.55 gives 3.100 s, 0.57 gives
    // 3.012 s and 0.58 gives 2.968 s, so 0.57 is the nearest hundredth to the count.
    expect(ROLL.timeFor360Sec).toBeGreaterThan(3);
    expect(ROLL.timeFor360Sec).toBeLessThan(3.03);
    expect(360 / ROLL.timeFor360Sec).toBeGreaterThan(118);
    expect(360 / ROLL.timeFor360Sec).toBeLessThan(121);
    expect(ROLL.timeFor360Sec).toBeGreaterThan(ROLL.timeToTargetBankSec);
    // 67.89 → 93.30 °/s with the wing vertical: the same 42.5 % step in Cl_da.
    expect(ROLL.rateAtVerticalDegPerSecond).toBeGreaterThan(92);
    expect(ROLL.rateAtVerticalDegPerSecond).toBeLessThan(95);
  });

  it('shows the attitude reading disagreeing with the body rate, and by how much', () => {
    // The attitude extraction is the Z-Y-X Euler roll, which stops being a roll
    // when the nose pitches far down. Which way it fails depends on the pitch the
    // roll reaches, and that is why the row integrates the body rate instead of
    // trusting either reading: with the old pitch behaviour it ran **ahead** (360°
    // at 262° of real roll, 3.28 s against 4.01). The 0.40 baseline lagged
    // (439°, 4.592 s against 4.032). At 0.41 it still lagged (371°, 4.028 s against
    // 3.948); at 0.57 it runs **ahead** again (310°, 2.716 s against 3.012), because the
    // faster roll reaches a different pitch before the decomposition folds. The
    // direction is pinned as measured, not as a previous note remembered.
    expect(ROLL.timeFor360ByAttitudeSec).toBeLessThan(ROLL.timeFor360Sec);
    expect(ROLL.bodyRollAtAttitude360Deg).toBeGreaterThan(300);
    expect(ROLL.bodyRollAtAttitude360Deg).toBeLessThan(320);
  });

  it('prints 7.3 against §3\u2019s own rate, not the retired 5.4–5.9 s band', () => {
    const row = ROWS.find((candidate) => candidate.id === '7.3');
    expect(row?.band).toBe(`2.8–4.0 s ${PROVISIONAL}`);
    expect(row?.model).toContain('cuerpo');
    expect(row?.model).toContain(`${fixed(ROLL.timeFor360Sec, 2)} s`);
    // 4.032 s was outside the same band; 3.012 s is inside without rounding.
    expect(row?.verdict).toBe('PASS');
  });

  it('agrees with the suite: 7.4 a 29–32° turn on a 30–32 m radius near the ball', () => {
    expect(TURN.bankDeg).toBeGreaterThan(29);
    expect(TURN.bankDeg).toBeLessThan(32);
    expect(TURN.airspeedMs).toBeGreaterThan(12.8);
    expect(TURN.airspeedMs).toBeLessThan(13.7);
    expect(TURN.sideslipDeg).toBeGreaterThan(1);
    expect(TURN.sideslipDeg).toBeLessThan(3);
    expect(TURN.radiusM).toBeGreaterThan(30);
    expect(TURN.radiusM).toBeLessThan(32);
    expect(TURN.radiusM / TURN.coordinatedRadiusM).toBeGreaterThan(1);
    expect(TURN.radiusM / TURN.coordinatedRadiusM).toBeLessThan(1.05);
  });

  it('agrees with the suite: 7.4 rolls out of the bank and never steepens it', () => {
    expect(SPIRAL.entryBankDeg).toBeGreaterThan(29);
    expect(SPIRAL.entryBankDeg).toBeLessThan(31);
    expect(SPIRAL.maxBankDeg).toBeLessThan(SPIRAL.entryBankDeg + 0.1);
    expect(SPIRAL.worstRiseDeg).toBeLessThan(0.1);
    expect(SPIRAL.endBankDeg).toBeGreaterThan(3);
    expect(SPIRAL.endBankDeg).toBeLessThan(12);
    expect(SPIRAL.heightLossM).toBeLessThan(15);
    expect(SPIRAL.endSpeedMs).toBeGreaterThan(12);
  });

  it('agrees with the suite: 7.5 best glide 8.5–9.6 : 1 in the 8.5–9.4 m/s band', () => {
    expect(GLIDE.best.airspeedMs).toBeGreaterThan(8.5);
    expect(GLIDE.best.airspeedMs).toBeLessThan(9.4);
    expect(GLIDE.best.sinkRateMs).toBeGreaterThan(0.85);
    expect(GLIDE.best.sinkRateMs).toBeLessThan(1.1);
    expect(GLIDE.best.glideRatio).toBeGreaterThan(8.5);
    expect(GLIDE.best.glideRatio).toBeLessThan(9.6);
    // Measured 7.97 : 1 hands off and 9.36 : 1 held, so the ratio is 1.17 against
    // the 1.26 it was: `Cm0` moved the hands-off trim (T13) and the best glide did
    // not move with it.
    expect(GLIDE.handsOff.glideRatio).toBeGreaterThan(7.9);
    expect(GLIDE.handsOff.glideRatio).toBeLessThan(8.1);
    expect(GLIDE.best.glideRatio / GLIDE.handsOff.glideRatio).toBeGreaterThan(1.15);
    expect(GLIDE.best.glideRatio / GLIDE.handsOff.glideRatio).toBeLessThan(1.25);
    expect(GLIDE.tooFast.airspeedMs).toBeGreaterThan(GLIDE.best.airspeedMs);
    expect(GLIDE.tooFast.glideRatio).toBeLessThan(GLIDE.best.glideRatio);
    expect(GLIDE.tooSlow.airspeedMs).toBeLessThan(GLIDE.best.airspeedMs);
    expect(GLIDE.tooSlow.glideRatio).toBeLessThan(GLIDE.best.glideRatio);
  });

  it('agrees with the suite: 7.6 the lift ceiling below the 1 g stall speed', () => {
    expect(STALL.crossingSpeedMs).not.toBeNull();
    // 6.27 m/s, from 5.71: still below the 1 g stall speed, but 0.37 m/s above the
    // 5.9 m/s top of the table's band, so 7.6 is a MISS now. Recorded here as the
    // number and the verdict it produces rather than widening the band.
    expect(STALL.crossingSpeedMs as number).toBeGreaterThan(6.2);
    expect(STALL.crossingSpeedMs as number).toBeLessThan(6.35);
    expect(STALL.crossingSpeedMs as number).toBeLessThan(STALL_G_SPEED);
    expect(ROWS.find((row) => row.id === '7.6')?.verdict).toBe('MISS');
    expect(STALL.maxAlphaRad).toBeGreaterThanOrEqual(CEILING_ALPHA);
    expect(GLIDE_CENTRED.crossingSpeedMs).toBeNull();
    expect(GLIDE_CENTRED.maxAlphaRad).toBeLessThan(CEILING_ALPHA);
  });

  it('agrees with the suite: 7.7 level at 15.6–15.8 m/s with thrust equal to drag', () => {
    expect(Math.abs(MAX_SPEED.level.climbRateMs)).toBeLessThan(0.01);
    expect(Math.abs(MAX_SPEED.level.altitudeDriftM)).toBeLessThan(0.05);
    expect(Math.abs(MAX_SPEED.level.speedDriftMs)).toBeLessThan(0.02);
    expect(MAX_SPEED.level.airspeedMs).toBeGreaterThan(15.6);
    expect(MAX_SPEED.level.airspeedMs).toBeLessThan(15.8);
    expect(MAX_SPEED.level.thrustAlongPathN / MAX_SPEED.level.dragN).toBeGreaterThan(0.99);
    expect(MAX_SPEED.level.thrustAlongPathN / MAX_SPEED.level.dragN).toBeLessThan(1.01);
    expect(Math.abs(MAX_SPEED.level.liftSupportN / weight - 1)).toBeLessThan(0.002);
    expect(MAX_SPEED.pulled.climbRateMs).toBeGreaterThan(0.3);
    expect(MAX_SPEED.pushed.climbRateMs).toBeLessThan(-0.5);
    expect(MAX_SPEED.level.airspeedMs).toBeLessThan(pitchSpeed(aircraft));
    expect(thrustForce(aircraft, 1, 17)).toBeLessThan(0.6 * levelDragAt(17));
  });

  it('agrees with the suite: 7.8 the takeoff run and rotation `tests/scenario/takeoff.test.ts` measures', () => {
    // Measured 9.23 m, 1.656 s, 9.76 m/s and 6.65 deg with the fitted elevator authority
    // (0.70) on the factory lateral reference's mains' arm (0.023 m behind the CG), where
    // it was 12.88 m, 2.008 s, 10.91 m/s and 4.48 deg at the textbook 0.5. Still 1.21x
    // the derived run, which is the row's MISS.
    expect(TAKEOFF.distanceM).toBeGreaterThan(9.1);
    expect(TAKEOFF.distanceM).toBeLessThan(9.4);
    expect(TAKEOFF.timeS).toBeGreaterThan(1.6);
    expect(TAKEOFF.timeS).toBeLessThan(1.7);
    expect(TAKEOFF.speedMs).toBeGreaterThan(9.7);
    expect(TAKEOFF.speedMs).toBeLessThan(9.85);
    expect(TAKEOFF.pitchDeg).toBeGreaterThan(6.6);
    expect(TAKEOFF.pitchDeg).toBeLessThan(6.75);
    // The rotation distance, mirrored from the scenario and printed in the row:
    // the nose wheel is off 6.46 m into the 9.23 m run and the mains follow 2.77 m
    // later. Rotation is lift-off distance minus nose-up distance, and both halves
    // of it are the harness' own numbers, not a second measurement.
    expect(TAKEOFF.noseUpDistanceM as number).toBeGreaterThan(6.43);
    expect(TAKEOFF.noseUpDistanceM as number).toBeLessThan(6.48);
    expect(TAKEOFF.rotationDistanceM as number).toBeCloseTo(
      TAKEOFF.distanceM - (TAKEOFF.noseUpDistanceM as number),
      12,
    );
    expect(TAKEOFF.rotationDistanceM as number).toBeGreaterThan(2.74);
    expect(TAKEOFF.rotationDistanceM as number).toBeLessThan(2.79);
    expect(ROWS[7]?.model).toContain('rotación 2.77 m');
    expect(TAKEOFF.climbRate5sMs).toBeGreaterThan(0);
    expect(TAKEOFF.climbRate5sMs).toBeLessThan(TAKEOFF.speedMs);
    // The row's MISS: the airframe leaves the strip above the derived band, so
    // the verdict is MISS while the landing and the nosewheel row are inside
    // theirs.— the row is one verdict over five numbers, and one MISS is enough.
    expect(TAKEOFF.speedMs).toBeGreaterThan(LIFTOFF_SPEED_MAX_MS);
    expect(ROWS[7]?.verdict).toBe('MISS');
    expect(ROWS[7]?.band).toBe(
      `despegue ${bandOf(DERIVED_RUN_MIN_M, DERIVED_RUN_MAX_M, 'm')}, ${bandOf(LIFTOFF_SPEED_MIN_MS, LIFTOFF_SPEED_MAX_MS, 'm/s', 2)}, ${bandOf(DERIVED_ATTITUDE_MIN_DEG, DERIVED_ATTITUDE_MAX_DEG, '°')}` +
        ` · aterrizaje 0–${fixed(DERIVED_SINK_MAX_MS, 1)} m/s · giro ${bandOf(DERIVED_TURN_MIN_M, DERIVED_TURN_MAX_M, 'm', 2)} ${PROVISIONAL}`,
    );
  });

  it('agrees with the suite: 7.8 the landing `tests/scenario/landing.test.ts` measures', () => {
    // Measured 0.43 m/s of sink at 8.72 m/s through the solved 0.50 flare, against
    // 0.61 at 7.63 with the fixed 0.85: the fixed input over-rotated once the
    // elevator's authority rose, so the flare is solved (least sink) and the 1.0 m/s
    // limit is untouched.
    expect(LANDING.flareElevator).toBeCloseTo(0.5, 2);
    expect(LANDING.sinkMs).toBeGreaterThan(0.42);
    expect(LANDING.sinkMs).toBeLessThan(0.44);
    expect(LANDING.sinkMs).toBeLessThan(DERIVED_SINK_MAX_MS);
    expect(LANDING.speedMs).toBeGreaterThan(8.65);
    expect(LANDING.speedMs).toBeLessThan(8.8);
    expect(LANDING.speedMs).toBeGreaterThan(STALL_G_SPEED);
    expect(LANDING.pitchDeg).toBeGreaterThan(5);
    expect(LANDING.pitchDeg).toBeLessThan(7);
    // The contact-level stop the rollout scales from: 5.968 m from 6 m/s on the same brake the
    // airframe lands with, so the rollout is that distance at the touchdown speed, ±5 %.
    // 12.83 m against 12.60 m scaled: 1.02, where the 0.094 m arm's load transfer made it 1.22.
    const scaled = 5.968 * (LANDING.speedMs / 6) ** 2;
    expect(LANDING.rolloutM / scaled).toBeGreaterThan(0.95);
    expect(LANDING.rolloutM / scaled).toBeLessThan(1.05);
  });

  it('agrees with the suite: 7.8 the nosewheel authority `tests/scenario/rollout.test.ts` measures', () => {
    // The linkage's own radius is 0.392 m on the data's 0.143 m wheelbase, and the measured
    // turn at walking pace is 0.62 m — 1.59 x it. With the mains 0.023 m behind the CG the
    // nose carries 16.1 % of the weight, so its lateral grip is spent before the linkage reaches
    // its stop: the linkage is the floor, not the number, and the row MISSes its band.
    // It was 1.25 x when the 0.094 m arm carried 43.9 % on the steering wheel over a 0.586 m
    // linkage radius.
    expect(NOSEWHEEL.radiusM / KINEMATIC_TURN_RADIUS_M).toBeGreaterThan(1.5);
    expect(NOSEWHEEL.radiusM / KINEMATIC_TURN_RADIUS_M).toBeLessThan(1.7);
    // The pedal that corrects the same 0.2 m / 3° entry: half the travel at taxi
    // speed, a little more at 8 m/s, less than the linkage's stop either way.
    for (const pedal of [NOSEWHEEL.pedalAtTaxi, NOSEWHEEL.pedalAtSpeed]) {
      expect(pedal).toBeGreaterThan(0.4);
      expect(pedal).toBeLessThan(0.6);
      expect(pedal).toBeLessThan(1);
    }
  });
});


