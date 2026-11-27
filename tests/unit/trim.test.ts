import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
  dragCoefficient,
  dynamicPressure,
  liftCoefficient,
} from '../../src/core/aero';
import {
  deriveAll,
  pitchSpeed,
  tailSlipstreamFactor,
  thrustAvailableNewtons,
  thrustMoment,
  validateAircraft,
  weight,
  type Aircraft,
} from '../../src/core/aircraft';
import {
  tailPitchStiffnessPerRad,
  wingPitchStiffnessPerRad,
} from '../../src/core/derivatives';
import {
  NEUTRAL_CONTROLS,
  aerodynamicMoment,
  thrustForce,
} from '../../src/core/forces';
import { vec3 } from '../../src/core/frames';
import { trimPoint, zeroLiftPitchMoment } from '../../src/core/trim';
import { SEA_LEVEL_DENSITY } from '../../src/core/units';

const RAW = readFileSync(
  new URL('../../src/data/aircraft/ranger-v2-1220.json', import.meta.url),
  'utf8',
);

/** The second airframe: the one with the flap group (S4, F2). */
const TAILDRAGGER_RAW = readFileSync(
  new URL('../../src/data/aircraft/pa18-super-cub-1700.json', import.meta.url),
  'utf8',
);

function load(): Aircraft {
  return validateAircraft(JSON.parse(RAW));
}

function loadFlapped(): Aircraft {
  return validateAircraft(JSON.parse(TAILDRAGGER_RAW));
}

/** The same airframe with a different nominal CG, in metres from the leading edge. */
function withCgMeters(meters: number): Aircraft {
  const raw = JSON.parse(RAW) as {
    mass: { cgFromLeadingEdge: { nominal: number } };
  };
  raw.mass.cgFromLeadingEdge.nominal = meters;
  return validateAircraft(raw);
}

/** The same airframe flown heavier, in kilograms. */
function withAllUpMass(kilograms: number): Aircraft {
  const raw = JSON.parse(RAW) as { mass: { allUpMass: number } };
  raw.mass.allUpMass = kilograms;
  return validateAircraft(raw);
}

/** u = q S: dynamic pressure times the wing area, the whole longitudinal state. */
function dynamicPressureArea(aircraft: Aircraft, speedMs: number): number {
  return dynamicPressure(SEA_LEVEL_DENSITY, speedMs) * aircraft.geometry.wingArea;
}

/** Drag at u = q S and a lift coefficient, through the airframe's own polar. */
function drag(aircraft: Aircraft, u: number, liftCoefficient: number): number {
  return u * dragCoefficient(aircraft, liftCoefficient);
}

describe('the trim point', () => {
  it('trims inside attached flow, above the stall speed', () => {
    const aircraft = load();
    const trim = trimPoint(aircraft);

    expect(trim.alphaRad).toBeGreaterThan(0);
    expect(trim.alphaRad).toBeLessThan(aircraft.lift.alphaStall);
    expect(trim.liftCoefficient).toBeLessThanOrEqual(aircraft.lift.clMax);
    expect(trim.speedMs).toBeGreaterThan(deriveAll(aircraft).stallSpeed);
  });

  it('balances thrust along the flight path and lift plus thrust tilt across it', () => {
    const aircraft = load();
    const trim = trimPoint(aircraft);
    const u = dynamicPressureArea(aircraft, trim.speedMs);
    const thrust = thrustForce(aircraft, trim.throttle, trim.speedMs);

    // Thrust acts along body X, which at the trim angle sits alpha above the
    // flight path: along the path only its cosine pays for the drag...
    expect(thrust * Math.cos(trim.alphaRad)).toBeCloseTo(
      drag(aircraft, u, trim.liftCoefficient),
      9,
    );
    // ...and across the path the wing carries what its sine does not. Balancing
    // lift against weight alone would leave that component climbing the model.
    expect(
      u * trim.liftCoefficient + thrust * Math.sin(trim.alphaRad),
    ).toBeCloseTo(weight(aircraft), 9);
    expect(u * trim.liftCoefficient).toBeLessThan(weight(aircraft));
  });

  it('reports the lift coefficient the attached-flow law gives at the trim angle', () => {
    const aircraft = load();
    const trim = trimPoint(aircraft);

    expect(trim.liftCoefficient).toBeCloseTo(
      aircraft.lift.cl0 + aircraft.lift.clAlphaPerRad * trim.alphaRad,
      12,
    );
  });

  it('flies level at the cruise throttle the calibration document records', () => {
    const aircraft = load();
    const trim = trimPoint(aircraft);
    const u = dynamicPressureArea(aircraft, trim.speedMs);

    expect(trim.throttle).toBe(0.5);
    // u* ~ 28.61 m^2/s^2 * Pa, V* ~ 13.56 m/s, CL* ~ 0.3722, alpha* ~ 1.56 deg.
    expect(u).toBeCloseTo(28.61, 2);
    expect(trim.speedMs).toBeCloseTo(13.56, 2);
    expect(trim.liftCoefficient).toBeCloseTo(0.3722, 3);
    expect(trim.alphaRad).toBeCloseTo(0.02716, 4);
  });

  it('solves to the same numbers every time, with no tolerance to tune', () => {
    const first = trimPoint(load());
    const second = trimPoint(load());
    expect(second).toEqual(first);
  });

  it('solves once per airframe and never answers for another one', () => {
    const aircraft = load();
    const first = trimPoint(aircraft);

    // The same instance is answered from its own memo instead of re-bisecting:
    // identity is the observable proof that no 64-halving solve ran again, which
    // is what keeps a fixed step off the trim solve's cost.
    expect(trimPoint(aircraft)).toBe(first);

    // A different airframe is a different key, so its answer is its own and the
    // first airframe's memo is untouched: a heavier Ranger trims faster, and
    // neither number drifts when the other is asked for.
    const heavier = withAllUpMass(1.2);
    const other = trimPoint(heavier);
    expect(other).not.toBe(first);
    expect(other.speedMs).toBeGreaterThan(first.speedMs);
    expect(trimPoint(aircraft)).toBe(first);
    expect(trimPoint(aircraft).speedMs).toBe(first.speedMs);
    expect(trimPoint(heavier)).toBe(other);
  });

  it('hands out a trim point that a caller cannot corrupt for everyone else', () => {
    const aircraft = load();
    const trim = trimPoint(aircraft);
    const { speedMs, alphaRad, liftCoefficient } = trim;

    // The memo hands the *same* object back on every step instead of copying it,
    // so that object has to be immutable. `readonly` is erased at run time: without
    // the freeze, one caller writing to what it was given would be editing every
    // later step's trim inside the core, and no type would have complained.
    expect(Object.isFrozen(trim)).toBe(true);

    // Both ways in are refused, by the engine and not by luck: a plain assignment
    // (this file is a module, so it runs strict like every `src/**` file) and a
    // redefinition both throw.
    expect(() => {
      (trim as { speedMs: number }).speedMs = 999;
    }).toThrow();
    expect(() =>
      Object.defineProperty(trim, 'speedMs', { value: 999, writable: true }),
    ).toThrow();

    // And the airframe's memo still holds the airframe's own numbers, so a write
    // that somehow got past the freeze would still be visible here.
    const again = trimPoint(aircraft);
    expect(again).toBe(trim);
    expect(again.speedMs).toBe(speedMs);
    expect(again.alphaRad).toBe(alphaRad);
    expect(again.liftCoefficient).toBe(liftCoefficient);
    expect(Object.isFrozen(again)).toBe(true);
  });

  it('costs the airframe its own cruise throttle, which is not an argument', () => {
    // The throttle a trim point costs is airframe data, not a parameter: a
    // caller that flies it at another setting is asking a different question.
    expect(trimPoint(load()).throttle).toBe(load().thrust.cruiseThrottleFraction);
  });
});

describe('the zero-lift pitching moment', () => {
  it('cancels the whole pitch moment at the trim angle, powerplant included', () => {
    const aircraft = load();
    const trim = trimPoint(aircraft);
    const area = aircraft.geometry.wingArea;
    const chord = area / aircraft.geometry.wingspan;
    const q = dynamicPressure(SEA_LEVEL_DENSITY, trim.speedMs);
    const reference = q * area * chord;
    const thrust = thrustAvailableNewtons(aircraft, trim.throttle, trim.speedMs);
    const slipstream = tailSlipstreamFactor(
      aircraft,
      thrust,
      trim.speedMs * Math.cos(trim.alphaRad),
    );

    // Three terms, all of them derived: the wing's own share, the tail's share
    // seen through the propeller's slipstream, and the moment of a thrust line
    // that does not pass through the CG.
    expect(zeroLiftPitchMoment(aircraft)).toBeCloseTo(
      -(
        wingPitchStiffnessPerRad(aircraft) * trim.alphaRad +
        slipstream * tailPitchStiffnessPerRad(aircraft) * trim.alphaRad +
        thrustMoment(aircraft, thrust).y / reference
      ),
      12,
    );

    // And the assembled moment at that state is zero, which is the condition the
    // owner actually asked for: level, hands off, no trim (S9).
    const moment = aerodynamicMoment(
      aircraft,
      vec3(
        trim.speedMs * Math.cos(trim.alphaRad),
        0,
        trim.speedMs * Math.sin(trim.alphaRad),
      ),
      vec3(0, 0, 0),
      NEUTRAL_CONTROLS,
      SEA_LEVEL_DENSITY,
      thrust,
    );
    expect(moment.y + thrustMoment(aircraft, thrust).y).toBeCloseTo(0, 12);
    expect(thrustForce(aircraft, trim.throttle, trim.speedMs)).toBeCloseTo(
      thrust,
      12,
    );
  });

  it('is nose-up by about three percent of the chord', () => {
    const cm0 = zeroLiftPitchMoment(load());
    expect(cm0).toBeGreaterThan(0.025);
    expect(cm0).toBeLessThan(0.03);
    // It used to be 0.01963, from `-Cm_alpha * alpha_trim` alone. The extra 0.008
    // is what the powerplant costs: a slipstream that stiffens the tail and a
    // thrust line above the CG, both of which have to be cancelled for S9 to hold
    // at half throttle. Neither term exists in the data file as a number.
    expect(cm0).toBeCloseTo(0.02759, 4);
  });

  it('follows the CG position instead of being written down', () => {
    const nominal = zeroLiftPitchMoment(load());
    // CG forward of nominal makes the airframe stiffer, so it needs more
    // nose-up moment to sit at the same trimmed angle; CG aft needs less.
    expect(zeroLiftPitchMoment(withCgMeters(0.05))).toBeGreaterThan(nominal);
    expect(zeroLiftPitchMoment(withCgMeters(0.06))).toBeLessThan(nominal);
  });

  it('is nowhere in the data file as a number', () => {
    const raw = JSON.parse(RAW) as Record<string, Record<string, unknown>>;
    const stored = [...Object.keys(raw), ...Object.values(raw).flatMap((g) => Object.keys(g))];
    for (const key of ['cm0', 'zeroLiftPitchMoment', 'trimAlphaRad', 'trimSpeedMs']) {
      expect(stored).not.toContain(key);
    }
  });
});

/**
 * A flap position and the level-flight balance (S4, S8).
 *
 * The trim point itself stays the airframe's clean one: it is the `Cm0` the
 * flight model applies on every step, and a flap adds a nose-down moment the
 * pilot holds rather than a second trim the airframe remembers. What the flap
 * does change is the balance the trim solve is built on, so this is where a
 * down-flap is measured: the same speed carries the same weight at a lower angle
 * of attack, and the two-equation solve still finds a solution.
 */
describe('a flap position and the level-flight balance', () => {
  /** `u CL(alpha) + T sin(alpha) = W`, bisected exactly as the trim solve does. */
  function liftBalanceAlpha(aircraft: Aircraft, u: number, throttle: number, speedMs: number, flap: number): number {
    const thrust = thrustAvailableNewtons(aircraft, throttle, speedMs);
    let low = -aircraft.lift.alphaStall;
    let high = aircraft.lift.alphaStall;
    for (let iteration = 0; iteration < 64; iteration += 1) {
      const middle = 0.5 * (low + high);
      const normal =
        u * liftCoefficient(aircraft, middle, flap) +
        thrust * Math.sin(middle) -
        weight(aircraft);
      if (normal > 0) {
        high = middle;
      } else {
        low = middle;
      }
    }
    return 0.5 * (low + high);
  }

  it('trims level at a lower angle of attack with full flaps at the same speed', () => {
    const aircraft = loadFlapped();
    const trim = trimPoint(aircraft);
    const u = dynamicPressureArea(aircraft, trim.speedMs);
    const clean = liftBalanceAlpha(aircraft, u, trim.throttle, trim.speedMs, 0);
    const flapped = liftBalanceAlpha(aircraft, u, trim.throttle, trim.speedMs, 1);

    expect(flapped).toBeLessThan(clean);
    // Both roots sit inside attached flow, so neither fell off the bracket: the
    // solution exists at the speed the clean airframe trims at.
    expect(Math.abs(clean)).toBeLessThan(aircraft.lift.alphaStall);
    expect(Math.abs(flapped)).toBeLessThan(aircraft.lift.alphaStall);
    // And the wing at the clean trim angle really is carrying more with the flaps
    // down, which is why the nose has to come down to hold the same weight.
    expect(liftCoefficient(aircraft, clean, 1)).toBeGreaterThan(
      liftCoefficient(aircraft, clean, 0),
    );
    // Measured: 3.09 degrees of angle of attack, from the 0.2405 of CL the flaps
    // add at the clean trim's own lift coefficient.
    expect(clean - flapped).toBeCloseTo(0.054, 3);
  });

  it('still has a level-flight solution with full flaps at the cruise throttle', () => {
    const aircraft = loadFlapped();
    const throttle = aircraft.thrust.cruiseThrottleFraction;
    const area = aircraft.geometry.wingArea;
    const speedAt = (u: number): number =>
      Math.sqrt((2 * u) / (SEA_LEVEL_DENSITY * area));

    // The path equation with the same normal equation underneath it, both with
    // the flaps fully down: the solve trim.ts runs, asked a different question.
    const pathAt = (u: number): number => {
      const speed = speedAt(u);
      const thrust = thrustAvailableNewtons(aircraft, throttle, speed);
      const alpha = liftBalanceAlpha(aircraft, u, throttle, speed, 1);
      return (
        thrust * Math.cos(alpha) -
        u * dragCoefficient(aircraft, liftCoefficient(aircraft, alpha, 1), 1)
      );
    };

    let low = weight(aircraft) / aircraft.lift.clMax;
    let high = 0.5 * SEA_LEVEL_DENSITY * area * pitchSpeed(aircraft) ** 2;
    expect(pathAt(low) * pathAt(high)).toBeLessThan(0);
    for (let iteration = 0; iteration < 64; iteration += 1) {
      const middle = 0.5 * (low + high);
      if (pathAt(middle) > 0) {
        low = middle;
      } else {
        high = middle;
      }
    }
    const u = 0.5 * (low + high);
    const speed = speedAt(u);
    const alpha = liftBalanceAlpha(aircraft, u, throttle, speed, 1);

    // A solution exists, it is inside attached flow, and it is a landing approach:
    // slower than the 16.1 m/s the clean airframe trims at, above the clean stall
    // speed, and at a positive angle of attack below the stall.
    expect(Number.isFinite(speed)).toBe(true);
    expect(speed).toBeGreaterThan(deriveAll(aircraft).stallSpeed);
    expect(speed).toBeLessThan(trimPoint(aircraft).speedMs);
    expect(alpha).toBeGreaterThan(0);
    expect(alpha).toBeLessThan(aircraft.lift.alphaStall);
    expect(pathAt(u)).toBeCloseTo(0, 9);
  });
});
