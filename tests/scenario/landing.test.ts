import { describe, expect, it } from 'vitest';

import { dragForce } from '../../src/core/aero';
import { thrustForce } from '../../src/core/forces';
import { vec3 } from '../../src/core/frames';
import { G } from '../../src/core/units';
import {
  STEPS_PER_SECOND,
  airspeed,
  climbRateOf,
  controls,
  derivedStallSpeedMs,
  fly,
  loadAircraft,
  lowestClearance,
  pitchOf,
  restHeightOf,
  trimmedState,
} from './harness';

const aircraft = loadAircraft();
const weight = aircraft.mass.allUpMass * G;
const mass = aircraft.mass.allUpMass;
const stallSpeedMs = derivedStallSpeedMs(aircraft);
const DEGREES = 180 / Math.PI;

/** The approach is established 55 m up: 25 s of settling and 40 m to spare. */
const APPROACH_ALTITUDE_M = 55;
/** Long enough for the phugoid the trim entry starts: the glide scenario's own 30 s, minus a margin. */
const APPROACH_SETTLE_SECONDS = 25;
/** The flare: elevator pulled at one metre above the strip. */
const FLARE_HEIGHT_M = 1.0;
/**
 * A wheel within a tenth of a millimetre of the strip is touching it: the rigid
 * contact lands the point exactly on the plane, so what is left after the first
 * contact step is rounding, not an approach.
 */
const TOUCHDOWN_CLEARANCE_M = 1e-4;
/** How far a wheel has to come back up to call the touchdown a bounce: a millimetre. */
const BOUNCE_HEIGHT_M = 0.001;

/** Height of the lowest wheel above the plane, metres. */
function heightAboveGround(state: { position: { z: number } }): number {
  return -state.position.z - restHeightOf(aircraft);
}

interface Glide {
  readonly elevator: number;
  readonly airspeedMs: number;
  readonly sinkRateMs: number;
  readonly glideRatio: number;
}

/** One glide at a held elevator, motor off: which speed the approach is flown at. */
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
  return {
    elevator,
    airspeedMs: speedSum / count,
    sinkRateMs: heightLost / 10,
    glideRatio: (state.position.x - xAtWindowStart) / heightLost,
  };
}

/** The elevator positions a pilot would try between a shallow and a steep glide. */
const GLIDE_SWEEP = [0.4, 0.5, 0.6, 0.7, 0.8, 0.9];
const BEST_GLIDE = GLIDE_SWEEP.map(glideAt).reduce((best, next) =>
  next.glideRatio > best.glideRatio ? next : best,
);

/** The approach is the best glide the airframe has, which is what §7.5 measures. */
const APPROACH_ELEVATOR = BEST_GLIDE.elevator;
/** The flare positions a pilot would try, from a gentle round-out to a hard pull. */
const FLARE_SWEEP = [0.4, 0.5, 0.6, 0.7, 0.8, 0.9];

interface Landing {
  /** Airspeed held on the settled approach, m/s. */
  readonly approachSpeedMs: number;
  /** Sink rate on the settled approach, m/s, positive down. */
  readonly approachSinkMs: number;
  /** The elevator the flare held, or null when the approach was flown to the ground. */
  readonly flareElevator: number | null;
  /** Seconds from the flare to the wheels touching. */
  readonly flareSeconds: number;
  /** Sink rate the wheels met, m/s, positive down: the approach the contact stopped. */
  readonly touchdownSinkMs: number;
  /** Airspeed the wheels met, m/s. */
  readonly touchdownSpeedMs: number;
  /** Pitch attitude at touchdown, degrees, nose up positive. */
  readonly touchdownPitchDeg: number;
  /** Distance from the touchdown to a full stop on the brakes, metres. */
  readonly rolloutDistanceM: number;
  /** How far any wheel came back off the strip after the first contact, metres. */
  readonly reboundM: number;
  /** The lowest wheel's height once the rollout ended, metres: zero means on the strip. */
  readonly endClearanceM: number;
}

/**
 * One landing: settle an approach at the best-glide elevator with the throttle
 * closed, fly it down to the flare height, flare, touch down, and roll out on
 * full brakes.
 *
 * `flareElevator` null flies the approach all the way to the ground, which is the
 * comparison that says what the flare bought — a landing scenario that only ever
 * flared could not tell a good flare from a good approach.
 */
function land(flareElevator: number | null, flareHeightM = FLARE_HEIGHT_M): Landing {
  const approachStick = controls({ throttle: 0, elevator: APPROACH_ELEVATOR });
  let state = {
    ...trimmedState(aircraft),
    position: vec3(0, 0, -APPROACH_ALTITUDE_M),
  };
  let speedSum = 0;
  let sinkSum = 0;
  let count = 0;
  const settleSteps = APPROACH_SETTLE_SECONDS * STEPS_PER_SECOND;
  state = fly(aircraft, state, () => approachStick, APPROACH_SETTLE_SECONDS, (index, current) => {
    if (index > settleSteps - 5 * STEPS_PER_SECOND) {
      speedSum += airspeed(current);
      sinkSum += -climbRateOf(current);
      count += 1;
    }
  });
  const approachSpeedMs = speedSum / count;
  const approachSinkMs = sinkSum / count;

  // Down to the flare, in fifth-of-a-second slices, so the flare starts at a
  // known height and the descent is still the approach's.
  let flareStart = 0;
  while (flareElevator !== null && heightAboveGround(state) > flareHeightM) {
    state = fly(aircraft, state, () => approachStick, 0.2);
    flareStart += 0.2;
  }

  // Flare and touchdown, one fixed step at a time, so the contact step is the
  // one whose *input* state is the touchdown: the sink rate, the speed and the
  // attitude belong to the approach the wheels met, and the contact solver has
  // already stopped that approach by the time the step returns.
  let touchdown = state;
  let flareSeconds = 0;
  // Two hundred seconds of steps: the unflared approach has the whole 50 m to
  // come down from at about 1 m/s, and a loop that gave up earlier would call a
  // still-airborne state a touchdown — which is what it did before this bound.
  for (let index = 1; index <= 200 * STEPS_PER_SECOND; index += 1) {
    touchdown = state;
    state = fly(
      aircraft,
      state,
      () => controls({ throttle: 0, elevator: flareElevator ?? APPROACH_ELEVATOR }),
      1 / STEPS_PER_SECOND,
    );
    flareSeconds = index / STEPS_PER_SECOND;
    if (lowestClearance(aircraft, state) < TOUCHDOWN_CLEARANCE_M) {
      break;
    }
  }

  const touchdownX = state.position.x;
  let reboundM = 0;
  for (let slice = 0; slice < 60 && airspeed(state) >= 0.02; slice += 1) {
    state = fly(
      aircraft,
      state,
      () => controls(),
      0.5,
      (_index, current) => {
        reboundM = Math.max(reboundM, lowestClearance(aircraft, current));
      },
      1,
    );
  }

  return {
    approachSpeedMs,
    approachSinkMs,
    flareElevator,
    flareSeconds: flareElevator === null ? 0 : flareSeconds,
    touchdownSinkMs: -climbRateOf(touchdown),
    touchdownSpeedMs: airspeed(touchdown),
    touchdownPitchDeg: pitchOf(touchdown) * DEGREES,
    rolloutDistanceM: state.position.x - touchdownX,
    reboundM,
    endClearanceM: lowestClearance(aircraft, state),
  };
}

/** The landing: best-glide approach, the solved flare at one metre, brakes at touchdown. */
const FLARE = solveFlare();
const FLARE_ELEVATOR = FLARE.elevator;
const LANDING = FLARE.landing;
/** The same approach flown to the ground with no flare at all, for comparison. */
const NO_FLARE = land(null);

/**
 * The flare is solved for the airframe, the way the approach elevator is: sweep
 * the stick a pilot would try and keep the one that leaves the wheels with the
 * least sink, because arresting the descent is what a flare is for.
 *
 * It used to be a fixed 0.85, chosen by hand against the textbook elevator
 * effectiveness. That number is a stick position in a scenario, not a property of
 * the airframe, so when the elevator's authority rises the same input over-rotates
 * and the wheels meet the strip harder: at 0.70 the fixed 0.85 sinks 2.212 m/s,
 * twice the 1.0 m/s limit, and the solved flare is 0.50 at 0.432 m/s. The limit is
 * untouched; the open-loop input is what is solved.
 */
function solveFlare(): { elevator: number; landing: Landing } {
  const attempts = FLARE_SWEEP.map((elevator) => ({ elevator, landing: land(elevator) }));
  return attempts.reduce((best, next) =>
    next.landing.touchdownSinkMs < best.landing.touchdownSinkMs ? next : best,
  );
}

/**
 * Where the sink rate band comes from: §3 states the sink at best glide is about
 * 1.0 m/s, and a touchdown that sinks more than the approach did is a flare that
 * gave altitude away rather than one that arrested the descent. Provisional —
 * §3's own sink figure is derived, not measured.
 */
const TOUCHDOWN_SINK_MIN_MS = 0;
const TOUCHDOWN_SINK_MAX_MS = 1;

/**
 * Where the speed band comes from: §3's stall speed is 7.3 m/s plus or minus 0.5,
 * so anything at or under the derived 1 g stall speed is a landing below the
 * speed the wing can fly at, and anything above the approach speed was not an
 * approach. Provisional — the stall speed is derived arithmetic and the approach
 * speed is the model's own best glide.
 */
const TOUCHDOWN_SPEED_MIN_MS = stallSpeedMs;
const TOUCHDOWN_SPEED_MAX_MS = BEST_GLIDE.airspeedMs;

/**
 * Where the attitude band comes from: the lift curve at the measured touchdown
 * speed. At that speed the wing carries the weight at `CL = W / (q S)`, the angle
 * of attack that needs is `(CL - cl0) / cl_alpha`, and the attitude is that angle
 * less the descent angle — so the band is the lift curve's own answer plus or
 * minus two degrees, which is this check's own width and not a target from
 * anywhere. Provisional.
 */
function attitudeCarryingWeightDeg(speedMs: number): number {
  const liftCoef =
    weight / (0.5 * 1.225 * aircraft.geometry.wingArea * speedMs * speedMs);
  const alpha = (liftCoef - aircraft.lift.cl0) / aircraft.lift.clAlphaPerRad;
  const descentAngle = Math.asin(
    Math.min(1, LANDING.touchdownSinkMs / speedMs),
  );
  return (alpha - descentAngle) * DEGREES;
}

const DERIVED_ATTITUDE_DEG = attitudeCarryingWeightDeg(LANDING.touchdownSpeedMs);
const DERIVED_ATTITUDE_MIN_DEG = DERIVED_ATTITUDE_DEG - 2;
const DERIVED_ATTITUDE_MAX_DEG = DERIVED_ATTITUDE_DEG + 2;

/** The brake's own force at both mains, newtons: `torque / radius`, twice. */
const BRAKE_FORCE_N =
  (2 * aircraft.gear.brakeTorquePerWheelNm) / aircraft.gear.wheelRadius;

/**
 * The rollout distance the brakes predict, metres: `∫ v dv / a(v)` from the
 * touchdown speed to rest, with `a = (brake + rolling resistance + drag) / m`.
 *
 * The brake makes 2.86 N at the two contact patches and the tyre could hold
 * 6.4 N, so it is the brake that limits the stop and not the grip — the same
 * check the gear's own data records. Provisional: the derived distance assumes
 * the brake is applied at the instant of touchdown and the airframe stays at the
 * attitude it landed at.
 */
function derivedRolloutDistanceM(touchdownSpeedMs: number): number {
  const rollingResistance = aircraft.gear.rollingResistanceCoefficient * weight;
  const intervals = 2000;
  let distance = 0;
  for (let index = 0; index < intervals; index += 1) {
    const low = (touchdownSpeedMs * index) / intervals;
    const high = (touchdownSpeedMs * (index + 1)) / intervals;
    const middle = (low + high) / 2;
    const deceleration =
      (BRAKE_FORCE_N + rollingResistance + dragForce(aircraft, 0, middle)) / mass;
    distance += (middle / deceleration) * (high - low);
  }
  return distance;
}

const DERIVED_ROLLOUT_M = derivedRolloutDistanceM(LANDING.touchdownSpeedMs);
/**
 * Plus or minus a fifth: the derivation is an estimate built on estimated gear data.
 *
 * It is back to a fifth from the "+a fifth on the short side, +a third on the long one" the
 * 0.094 m mains' arm forced. That arm put 43.9 % of the weight on the nose, so the mains
 * unloaded under braking and the measured roll-out ran 25 % past the derivation (11.77 m
 * against 9.39 m). With the mains 0.023 m behind the CG the brake loads the nose instead
 * (16.1 % static), the mains keep their grip, and the roll-out is 9.81 m against a 9.39 m
 * derivation — 4.5 %, inside the original band.
 */
const DERIVED_ROLLOUT_MIN_M = 0.8 * DERIVED_ROLLOUT_M;
const DERIVED_ROLLOUT_MAX_M = 1.2 * DERIVED_ROLLOUT_M;

/**
 * The contact-level braking measurement from `tests/unit/ground.test.ts`: the
 * same airframe from 6 m/s with full brakes stops in 5.968 m. Repeated here as a
 * number so the airframe-level rollout can be compared with it, and asserted
 * there as well — if the contact-level distance moved, this comparison's comment
 * would be stale and the test below fails with it.
 */
const CONTACT_LEVEL_STOP_FROM_6_MS_M = 5.968;

/**
 * Landing: the sink rate, the speed and the attitude the wheels meet, and the
 * rollout to a stop on the brakes.
 *
 * §3 has no landing target either, so every band here is derived and provisional,
 * and the derivations are written beside them: the sink band from §3's own
 * best-glide sink, the speed band from §3's stall speed and the approach speed,
 * the attitude band from the lift curve, and the rollout from the brake's force
 * against mass and rolling resistance. The numbers are reported as measured.
 */
describe('landing from a best-glide approach', () => {
  it('touches down at 0.43 m/s of sink and 8.72 m/s, inside the derived bands', () => {
    expect(LANDING.approachSpeedMs).toBeGreaterThan(8.5);
    expect(LANDING.approachSpeedMs).toBeLessThan(9.4);
    expect(LANDING.approachSinkMs).toBeGreaterThan(0.85);
    expect(LANDING.approachSinkMs).toBeLessThan(1.1);

    expect(LANDING.touchdownSinkMs).toBeGreaterThan(TOUCHDOWN_SINK_MIN_MS);
    expect(LANDING.touchdownSinkMs).toBeLessThan(TOUCHDOWN_SINK_MAX_MS);
    expect(LANDING.touchdownSpeedMs).toBeGreaterThan(TOUCHDOWN_SPEED_MIN_MS);
    expect(LANDING.touchdownSpeedMs).toBeLessThan(TOUCHDOWN_SPEED_MAX_MS);
    // Measured through the solved flare (0.50), so the report can print it instead
    // of a band's centre. It was 0.61 m/s at 7.63 m/s with the fixed 0.85 flare at
    // the textbook elevator effectiveness, and 0.44 at 8.34 before T13. The
    // approach it comes from is unchanged in shape: the best glide is 9.31 : 1 at
    // 9.23 m/s and the wheels meet 0.43 m/s after a 1.26 s flare, still above the
    // 1 g stall. Nothing was loosened to get here: the same fixed 0.85 flare now
    // sinks 2.212 m/s, and the input is what moved.
    expect(LANDING.touchdownSinkMs).toBeGreaterThan(0.42);
    expect(LANDING.touchdownSinkMs).toBeLessThan(0.44);
    expect(LANDING.touchdownSpeedMs).toBeGreaterThan(8.65);
    expect(LANDING.touchdownSpeedMs).toBeLessThan(8.8);

    // The flare is solved, not picked: 0.50 of travel leaves the least sink of the
    // sweep. And the input that was fixed before T4 no longer meets the limit it
    // was fixed against — 2.21 m/s — which is why it is solved per airframe now.
    expect(FLARE_ELEVATOR).toBeCloseTo(0.5, 2);
    expect(land(0.85).touchdownSinkMs).toBeGreaterThan(TOUCHDOWN_SINK_MAX_MS);
  });

  it('holds the attitude the lift curve asks for at the speed the wheels met', () => {
    // The band is the lift curve's answer at the measured touchdown speed, plus
    // or minus two degrees: a cross-check that the airframe arrived at the
    // touchdown speed with the attitude that speed needs, not a target.
    // Measured 5.47 deg at the 8.72 m/s the wheels met (it was 7.29 at 7.63 and
    // 6.85 at 8.34): the solved flare arrives faster, so it needs less attitude to
    // carry the weight, which is the lift curve doing exactly what this
    // cross-check exists to watch.
    expect(DERIVED_ATTITUDE_DEG).toBeGreaterThan(5.4);
    expect(DERIVED_ATTITUDE_DEG).toBeLessThan(5.6);
    expect(LANDING.touchdownPitchDeg).toBeGreaterThan(DERIVED_ATTITUDE_MIN_DEG);
    expect(LANDING.touchdownPitchDeg).toBeLessThan(DERIVED_ATTITUDE_MAX_DEG);
    // Nose up at touchdown, not on the nose wheel.
    expect(LANDING.touchdownPitchDeg).toBeGreaterThan(5);
  });

  it('rolls out to a stop in the distance the brakes predict, and agrees with the contact-level stop', () => {
    expect(DERIVED_ROLLOUT_M).toBeGreaterThan(9);
    expect(DERIVED_ROLLOUT_M).toBeLessThan(13);
    expect(LANDING.rolloutDistanceM).toBeGreaterThan(DERIVED_ROLLOUT_MIN_M);
    expect(LANDING.rolloutDistanceM).toBeLessThan(DERIVED_ROLLOUT_MAX_M);

    // The contact-level test stops from 6 m/s in 5.968 m. Stopping distance grows
    // with the square of the speed, so the same brake from this touchdown speed
    // is that distance times (v / 6)^2 — and the airframe-level rollout is that
    // number to a couple of per cent. The two measurements agree; where they do
    // not, it is the speed they were taken at and not the brake.
    const scaledContactLevel =
      CONTACT_LEVEL_STOP_FROM_6_MS_M * (LANDING.touchdownSpeedMs / 6) ** 2;
    // With the mains 0.023 m behind the CG the airframe-level rollout agrees with the
    // contact-level scaling: 12.83 m against 12.60 m, 1.8 %. Through the solved flare
    // the wheels now meet at 8.72 m/s instead of 7.63, so both distances grew with the
    // speed and the agreement between them did not move. It was 22 % with the 0.094 m
    // arm (11.77 m against 9.64 m), where the mains unloaded under the brake.
    expect(LANDING.rolloutDistanceM / scaledContactLevel).toBeGreaterThan(0.95);
    expect(LANDING.rolloutDistanceM / scaledContactLevel).toBeLessThan(1.05);
    // And it is the brake that does most of it: 5.97 m of the stop is the
    // contact-level brake from 6 m/s, and the rest is the extra speed.
  });

  it('does not bounce: the rebound after touchdown is micrometres', () => {
    // Restitution is zero by construction (T6c), so a touchdown that rebounded
    // would be a defect in the contact solve and not a result. Measured, the
    // wheel comes back up 4.2e-6 m — rounding — and never a millimetre.
    expect(LANDING.reboundM).toBeGreaterThanOrEqual(0);
    expect(LANDING.reboundM).toBeLessThan(BOUNCE_HEIGHT_M);
    expect(LANDING.reboundM).toBeLessThan(1e-4);
  });

  it('flares the sink out of the approach: the wheels meet half the approach sink', () => {
    // What the flare bought, measured against the same approach flown to the
    // ground. Without a flare the wheels meet the approach's own sink; with it,
    // about half, which is the whole point of the manoeuvre.
    expect(NO_FLARE.touchdownSinkMs).toBeGreaterThan(LANDING.touchdownSinkMs);
    // Measured 0.446 of it: the solved flare takes 55 % of the approach sink out,
    // where the fixed 0.85 at the textbook effectiveness took 39 %. The rule is the
    // ratio, not the number.
    expect(LANDING.touchdownSinkMs / NO_FLARE.touchdownSinkMs).toBeGreaterThan(0.4);
    expect(LANDING.touchdownSinkMs / NO_FLARE.touchdownSinkMs).toBeLessThan(0.65);
    expect(LANDING.flareSeconds).toBeGreaterThan(1);
    expect(LANDING.flareSeconds).toBeLessThan(2.5);
    // The flare does not stall it: the wing is still flying at touchdown.
    expect(LANDING.touchdownSpeedMs).toBeGreaterThan(stallSpeedMs);
  });

  it('ends the rollout on all three wheels, at rest, with none of them below the strip', () => {
    // A landing is over when the airframe is rolling on the strip, not when it
    // first touches: the wheels are at the plane and none has sunk through it.
    expect(Math.abs(LANDING.endClearanceM)).toBeLessThan(TOUCHDOWN_CLEARANCE_M);
    expect(LANDING.endClearanceM).toBeGreaterThan(-TOUCHDOWN_CLEARANCE_M);
  });
});
