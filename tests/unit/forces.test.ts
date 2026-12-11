import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
  dragCoefficient,
  dynamicPressure,
  flapPitchMomentIncrement,
  longitudinalForce,
} from '../../src/core/aero';
import {
  deriveAll,
  flownDeflectionRad,
  meanChord,
  tailSlipstreamFactor,
  thrustMoment,
  validateAircraft,
  weight,
  type Aircraft,
} from '../../src/core/aircraft';
import {
  stabilityDerivatives,
  tailPitchStiffnessPerRad,
  wingPitchStiffnessPerRad,
} from '../../src/core/derivatives';
import {
  NEUTRAL_CONTROLS,
  aerodynamicForce,
  aerodynamicMoment,
  sideForce,
  thrustForce,
  thrustResponseRate,
  type ControlInputs,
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

/** Body velocity from an angle of attack and a sideslip, both in radians. */
function velocity(alphaRad: number, betaRad: number, speed: number) {
  return vec3(
    speed * Math.cos(alphaRad) * Math.cos(betaRad),
    speed * Math.sin(betaRad),
    speed * Math.sin(alphaRad) * Math.cos(betaRad),
  );
}

const STILL = vec3(0, 0, 0);
const SPEED = 12;

function controls(overrides: Partial<ControlInputs> = {}): ControlInputs {
  return { ...NEUTRAL_CONTROLS, ...overrides };
}

describe('side force from sideslip', () => {
  it('is zero when the aircraft flies straight into its own nose', () => {
    const aircraft = load();
    expect(sideForce(aircraft, velocity(0.05, 0, SPEED))).toBeCloseTo(0, 12);
  });

  it('pushes away from the slip: wind from the right pushes left', () => {
    const aircraft = load();
    // CY_beta is declared negative in the data file, so a positive sideslip
    // (velocity toward the right wing) has to produce a negative body Y force.
    expect(aircraft.derivatives.sideForcePerRad).toBeLessThan(0);
    expect(sideForce(aircraft, velocity(0, 0.1, SPEED))).toBeLessThan(0);
  });

  it('grows with dynamic pressure, so four times at twice the speed', () => {
    const aircraft = load();
    const slow = sideForce(aircraft, velocity(0, 0.1, SPEED));
    const fast = sideForce(aircraft, velocity(0, 0.1, 2 * SPEED));
    expect(fast / slow).toBeCloseTo(4, 9);
  });

  it('is zero at zero airspeed, not NaN', () => {
    const aircraft = load();
    expect(sideForce(aircraft, STILL)).toBe(0);
  });
});

describe('aerodynamic force assembly', () => {
  it('reduces to the longitudinal force when there is no sideslip', () => {
    const aircraft = load();
    const alpha = 0.12;
    const assembled = aerodynamicForce(aircraft, velocity(alpha, 0, SPEED));
    const longitudinal = longitudinalForce(aircraft, alpha, SPEED);
    expect(assembled.x).toBeCloseTo(longitudinal.x, 12);
    expect(assembled.y).toBeCloseTo(0, 12);
    expect(assembled.z).toBeCloseTo(longitudinal.z, 12);
  });

  it('carries the side force on Y and leaves the longitudinal part untouched', () => {
    const aircraft = load();
    const alpha = 0.12;
    const beta = 0.08;
    const assembled = aerodynamicForce(aircraft, velocity(alpha, beta, SPEED));
    const longitudinal = longitudinalForce(aircraft, alpha, SPEED);
    expect(assembled.x).toBeCloseTo(longitudinal.x, 12);
    expect(assembled.z).toBeCloseTo(longitudinal.z, 12);
    expect(assembled.y).toBeCloseTo(
      sideForce(aircraft, velocity(alpha, beta, SPEED)),
      12,
    );
    expect(assembled.y).toBeLessThan(0);
  });

  it('is zero at zero airspeed', () => {
    const aircraft = load();
    const force = aerodynamicForce(aircraft, STILL);
    expect(force.x).toBe(0);
    expect(force.y).toBe(0);
    expect(force.z).toBe(0);
  });
});

describe('aerodynamic moments', () => {
  it('pitches the nose down at a positive angle of attack, because the aircraft is stable', () => {
    const aircraft = load();
    const moment = aerodynamicMoment(aircraft, velocity(0.15, 0, SPEED), STILL, controls());
    expect(stabilityDerivatives(aircraft).pitchStiffnessPerRad).toBeLessThan(0);
    expect(moment.y).toBeLessThan(0);
  });

  it('pitches the nose up when the pilot pulls', () => {
    const aircraft = load();
    const moment = aerodynamicMoment(aircraft, velocity(0, 0, SPEED), STILL, controls({ elevator: 1 }));
    expect(moment.y).toBeGreaterThan(0);
  });

  it('rolls right when the pilot moves the stick right', () => {
    const aircraft = load();
    const moment = aerodynamicMoment(aircraft, velocity(0, 0, SPEED), STILL, controls({ aileron: 1 }));
    expect(moment.x).toBeGreaterThan(0);
  });

  it('yaws right when the pilot steps on the right pedal', () => {
    const aircraft = load();
    const moment = aerodynamicMoment(aircraft, velocity(0, 0, SPEED), STILL, controls({ rudder: 1 }));
    expect(moment.z).toBeGreaterThan(0);
  });

  it('gives exactly the flown-rate deflection at full stick', () => {
    const aircraft = load();
    const speed = SPEED;
    const q = dynamicPressure(SEA_LEVEL_DENSITY, speed);
    const derivatives = stabilityDerivatives(aircraft);
    const { wingArea, wingspan } = aircraft.geometry;
    const chord = meanChord(aircraft);
    const cm0 = zeroLiftPitchMoment(aircraft);

    const moment = aerodynamicMoment(aircraft, velocity(0, 0, speed), STILL, controls({ elevator: 1}));
    const expected =
      q * wingArea * chord *
      (cm0 + derivatives.elevatorPitchPerRad * flownDeflectionRad(aircraft, 'elevator'));
    expect(moment.y).toBeCloseTo(expected, 9);

    const aileron = aerodynamicMoment(aircraft, velocity(0, 0, speed), STILL, controls({ aileron: 1 }));
    expect(aileron.x).toBeCloseTo(
      q * wingArea * wingspan * derivatives.aileronRollPerRad *
        flownDeflectionRad(aircraft, 'aileron'),
      9,
    );

    const rudder = aerodynamicMoment(aircraft, velocity(0, 0, speed), STILL, controls({ rudder: 1 }));
    expect(rudder.z).toBeCloseTo(
      q * wingArea * wingspan * derivatives.rudderYawPerRad *
        flownDeflectionRad(aircraft, 'rudder'),
      9,
    );
  });

  it('clamps control inputs into the +-1 stick range', () => {
    const aircraft = load();
    const full = aerodynamicMoment(aircraft, velocity(0, 0, SPEED), STILL, controls({ elevator: 1 }));
    const beyond = aerodynamicMoment(aircraft, velocity(0, 0, SPEED), STILL, controls({ elevator: 2.5 }));
    expect(beyond.y).toBeCloseTo(full.y, 12);
  });

  it('rolls away from the slip and weathercocks into it', () => {
    const aircraft = load();
    // Cl_beta < 0 and Cn_beta > 0 in the data file: a slip to the right drops
    // the left wing and swings the nose back into the wind.
    expect(aircraft.lateral.clBetaPerRad).toBeLessThan(0);
    expect(aircraft.lateral.cnBetaPerRad).toBeGreaterThan(0);
    const moment = aerodynamicMoment(aircraft, velocity(0, 0.1, SPEED), STILL, controls());
    expect(moment.x).toBeLessThan(0);
    expect(moment.z).toBeGreaterThan(0);
  });

  it('damps each axis against its own rate', () => {
    const aircraft = load();
    const level = velocity(0, 0, SPEED);
    const rolling = aerodynamicMoment(aircraft, level, vec3(2, 0, 0), controls());
    const pitching = aerodynamicMoment(aircraft, level, vec3(0, 2, 0), controls());
    const yawing = aerodynamicMoment(aircraft, level, vec3(0, 0, 2), controls());
    expect(rolling.x).toBeLessThan(0);
    expect(pitching.y).toBeLessThan(0);
    expect(yawing.z).toBeLessThan(0);
  });

  it('damps harder at higher airspeed', () => {
    const aircraft = load();
    // Sampled at the trim angle and at the trim throttle, and the static moment is
    // *subtracted* rather than assumed away: with the powerplant in the model the
    // tail's stiffness depends on the slipstream, so the two speeds do not see the
    // same static moment. What is left is the damping alone,
    // `0.25 rho V S c^2 C_q`, and that is linear in the airspeed.
    const trim = trimPoint(aircraft);
    const rates = vec3(0, 1, 0);
    const dampingAt = (speed: number): number => {
      const thrust = thrustForce(aircraft, trim.throttle, speed);
      const level = velocity(trim.alphaRad, 0, speed);
      const still = aerodynamicMoment(
        aircraft,
        level,
        STILL,
        controls(),
        SEA_LEVEL_DENSITY,
        thrust,
      );
      const damped = aerodynamicMoment(
        aircraft,
        level,
        rates,
        controls(),
        SEA_LEVEL_DENSITY,
        thrust,
      );
      return damped.y - still.y;
    };
    const slow = dampingAt(SPEED);
    const fast = dampingAt(2 * SPEED);
    expect(Math.abs(fast)).toBeGreaterThan(Math.abs(slow));
    expect(fast / slow).toBeCloseTo(2, 9);
  });

  it('is zero at zero airspeed and zero rates, not NaN', () => {
    const aircraft = load();
    const moment = aerodynamicMoment(aircraft, STILL, STILL, controls());
    expect(moment.x).toBe(0);
    expect(moment.y).toBe(0);
    expect(moment.z).toBe(0);
  });
});

/**
 * The zero-lift pitching moment is what lets the airframe sit at a positive
 * angle of attack with the sticks centred, which is the owner's S9 requirement.
 * Its sign is pinned here as well as its magnitude, because a sign error would
 * turn the trim point into an anti-trim point.
 */
describe('the zero-lift pitching moment in the assembled moment', () => {
  it('leaves no pitching moment at the trim angle with the sticks centred', () => {
    const aircraft = load();
    const trim = trimPoint(aircraft);
    const thrust = thrustForce(aircraft, trim.throttle, trim.speedMs);
    const moment = aerodynamicMoment(
      aircraft,
      velocity(trim.alphaRad, 0, trim.speedMs),
      STILL,
      controls(),
      SEA_LEVEL_DENSITY,
      thrust,
    );
    // The aerodynamic moment plus the thrust line's: `Cm0` is derived for exactly
    // this condition, so the airframe the owner flies sits here with the motor at
    // the throttle the trim point costs and the sticks centred.
    expect(moment.y + thrustMoment(aircraft, thrust).y).toBeCloseTo(0, 12);
  });

  it('pitches the nose up at zero angle of attack, by q S c Cm0', () => {
    const aircraft = load();
    const q = dynamicPressure(SEA_LEVEL_DENSITY, SPEED);
    const moment = aerodynamicMoment(aircraft, velocity(0, 0, SPEED), STILL, controls());

    expect(zeroLiftPitchMoment(aircraft)).toBeGreaterThan(0);
    expect(moment.y).toBeCloseTo(
      q * aircraft.geometry.wingArea * meanChord(aircraft) * zeroLiftPitchMoment(aircraft),
      12,
    );
    expect(moment.y).toBeGreaterThan(0);
  });

  it('keeps the signs the pilot feels around the trim angle', () => {
    const aircraft = load();
    const trim = trimPoint(aircraft);
    const trimmed = velocity(trim.alphaRad, 0, trim.speedMs);

    // Nose up means more angle of attack, and the aircraft answers nose down.
    const bumped = aerodynamicMoment(
      aircraft,
      velocity(trim.alphaRad + 0.05, 0, trim.speedMs),
      STILL,
      controls(),
    );
    expect(bumped.y).toBeLessThan(0);

    // Pulling the elevator still adds nose-up moment on top of the trim.
    const pulled = aerodynamicMoment(aircraft, trimmed, STILL, controls({ elevator: 1 }));
    expect(pulled.y).toBeGreaterThan(0);
  });
});

/**
 * The powerplant's two moments, in the moment the integrator uses: the slipstream
 * over the tail (it raises the elevator's power and the tail's stiffness) and the
 * thrust line sitting above the CG (it pitches the nose down). Both are derived
 * from the thrust the motor is making, and neither exists with the motor off.
 */
describe('the propeller slipstream over the tail', () => {
  it('raises the elevator power by the tail dynamic pressure the motor makes', () => {
    const aircraft = load();
    const speed = 7.3;
    const thrust = thrustForce(aircraft, 1, speed);
    const q = dynamicPressure(SEA_LEVEL_DENSITY, speed);
    const qSc = q * aircraft.geometry.wingArea * meanChord(aircraft);
    const derivatives = stabilityDerivatives(aircraft);
    const factor = tailSlipstreamFactor(aircraft, thrust, speed);
    const elevator = flownDeflectionRad(aircraft, 'elevator');

    const powered = aerodynamicMoment(
      aircraft,
      velocity(0, 0, speed),
      STILL,
      controls({ elevator: 1 }),
      SEA_LEVEL_DENSITY,
      thrust,
    );
    // At zero angle of attack the tail's stiffness contributes nothing, so what is
    // left is `Cm0` plus the elevator's power, and the second one is scaled by the
    // dynamic pressure behind the disc.
    expect(powered.y).toBeCloseTo(
      qSc *
        (zeroLiftPitchMoment(aircraft) +
          factor * derivatives.elevatorPitchPerRad * elevator),
      9,
    );
    expect(factor).toBeGreaterThan(2.8);
    const unpowered = aerodynamicMoment(
      aircraft,
      velocity(0, 0, speed),
      STILL,
      controls({ elevator: 1 }),
    );
    // Measured: 0.8208 N m with the motor at full power against 0.3128 without it,
    // 2.62 times the pitch authority the takeoff was missing. Both figures are
    // `Cm_δe`'s share and `Cm_δe` derives from A11's elevator effectiveness, so
    // T4's fit (0.5 -> 0.70) moved them by 37 % and 32 % from the 0.5999 and
    // 0.2370 they were; the ratio moved with them, 2.53 -> 2.62, because the
    // slipstream multiplies the elevator term and not `Cm0`.
    //
    // The nose wheel is what it has to clear: it carries 1.72 N at the 0.12 m arm
    // ahead of the CG, so its nose-down moment is 0.206 N m, and the powered figure
    // now clears it four times over where it cleared it three. The strip measures
    // the consequence — the nose wheel leaves at 8.50 m/s with the stick on the
    // stop and the airframe is off at 9.76 m/s on the pilot's half stick, against
    // 8.53 and 10.91 m/s at the textbook effectiveness
    // (`tests/scenario/takeoff.test.ts`). The 0.810 N m this comment used to quote
    // as the nose-wheel threshold is superseded: the measured rotation comes from
    // the strip scenario, not from a moment quoted here.
    expect(powered.y).toBeCloseTo(0.8208, 4);
    expect(unpowered.y).toBeCloseTo(0.3128, 4);
    expect(powered.y / unpowered.y).toBeCloseTo(2.62, 2);
  });

  it('stiffens the tail and leaves the wing share alone', () => {
    const aircraft = load();
    const speed = 10;
    const thrust = thrustForce(aircraft, 1, speed);
    const alpha = 0.1;
    const q = dynamicPressure(SEA_LEVEL_DENSITY, speed);
    const qSc = q * aircraft.geometry.wingArea * meanChord(aircraft);
    // The disc meets the axial component of the airspeed, which is what the moment
    // assembly uses and what the factor has to be asked for.
    const factor = tailSlipstreamFactor(aircraft, thrust, speed * Math.cos(alpha));

    const powered = aerodynamicMoment(
      aircraft,
      velocity(alpha, 0, speed),
      STILL,
      controls(),
      SEA_LEVEL_DENSITY,
      thrust,
    );
    expect(powered.y).toBeCloseTo(
      qSc *
        (zeroLiftPitchMoment(aircraft) +
          wingPitchStiffnessPerRad(aircraft) * alpha +
          factor * tailPitchStiffnessPerRad(aircraft) * alpha),
      9,
    );
    // A blown tail is a stiffer tail, so at a positive angle of attack it pushes
    // the nose down harder than the same tail in still air.
    const unpowered = aerodynamicMoment(
      aircraft,
      velocity(alpha, 0, speed),
      STILL,
      controls(),
    );
    expect(powered.y).toBeLessThan(unpowered.y);
  });

  it('is exactly the airframe of old with the throttle closed', () => {
    const aircraft = load();
    const derivatives = stabilityDerivatives(aircraft);
    const elevator = flownDeflectionRad(aircraft, 'elevator');
    const speed = 11;
    const alpha = 0.06;
    const q = dynamicPressure(SEA_LEVEL_DENSITY, speed);
    const qSc = q * aircraft.geometry.wingArea * meanChord(aircraft);

    // No thrust argument at all: the moment has to be the power-off one, to the
    // last asserted digit, with the tail's stiffness and the elevator both back at
    // freestream dynamic pressure.
    const moment = aerodynamicMoment(
      aircraft,
      velocity(alpha, 0, speed),
      STILL,
      controls({ elevator: 0.4 }),
    );
    expect(moment.y).toBeCloseTo(
      qSc *
        (zeroLiftPitchMoment(aircraft) +
          derivatives.pitchStiffnessPerRad * alpha +
          derivatives.elevatorPitchPerRad * elevator * 0.4),
      12,
    );
    expect(
      aerodynamicMoment(
        aircraft,
        velocity(alpha, 0, speed),
        STILL,
        controls({ elevator: 0.4 }),
        SEA_LEVEL_DENSITY,
        0,
      ),
    ).toEqual(moment);
  });
});

/** The drag of level flight at a speed: the lift it needs, and what that costs. */function levelFlightDrag(aircraft: Aircraft, speed: number): number {
  const area = aircraft.geometry.wingArea;
  const q = dynamicPressure(SEA_LEVEL_DENSITY, speed);
  const liftCoef = weight(aircraft) / (q * area);
  return q * area * dragCoefficient(aircraft, liftCoef);
}

describe('the airframe can fly on its motor', () => {
  it('out-thrusts the drag of level flight from just above the stall to cruise', () => {
    const aircraft = load();
    const stall = deriveAll(aircraft).stallSpeed;
    for (const speed of [stall, stall * 1.2, stall * 1.6, 12, 14]) {
      expect(thrustForce(aircraft, 1, speed)).toBeGreaterThan(
        levelFlightDrag(aircraft, speed),
      );
    }
  });

  it('runs out of thrust past the pitch speed, because a propeller cannot reach it', () => {
    const aircraft = load();
    expect(thrustForce(aircraft, 1, 25)).toBe(0);
    expect(levelFlightDrag(aircraft, 15)).toBeGreaterThan(0);
  });
});

describe('thrust', () => {
  it('is zero with the throttle closed', () => {
    const aircraft = load();
    expect(thrustForce(aircraft, 0, 0)).toBe(0);
  });

  it('gives the static thrust of the airframe at full throttle and no airspeed', () => {
    const aircraft = load();
    expect(thrustForce(aircraft, 1, 0)).toBeCloseTo(aircraft.thrust.thrustToWeightRatio * weight(aircraft), 9);
  });

  it('cannot hover at full throttle, which is what the owner reported', () => {
    const aircraft = load();
    expect(thrustForce(aircraft, 1, 0)).toBeLessThan(weight(aircraft));
  });

  it('loses thrust as the airspeed rises and never goes negative', () => {
    const aircraft = load();
    const atRest = thrustForce(aircraft, 1, 0);
    const moving = thrustForce(aircraft, 1, 10);
    expect(moving).toBeLessThan(atRest);
    expect(thrustForce(aircraft, 1, 1000)).toBe(0);
  });

  it('clamps the throttle into 0..1', () => {
    const aircraft = load();
    expect(thrustForce(aircraft, 2, 0)).toBeCloseTo(thrustForce(aircraft, 1, 0), 12);
    expect(thrustForce(aircraft, -1, 0)).toBe(0);
  });

  it('lags toward the commanded thrust with the airframe time constant', () => {
    const aircraft = load();
    const commanded = thrustForce(aircraft, 1, 0);
    const tau = aircraft.thrust.responseTimeConstantSeconds;
    expect(thrustResponseRate(aircraft, 0, commanded)).toBeCloseTo(commanded / tau, 9);
    expect(thrustResponseRate(aircraft, commanded, commanded)).toBe(0);
    // A motor spooling down is a negative rate, not a clamped zero.
    expect(thrustResponseRate(aircraft, commanded, 0)).toBeCloseTo(-commanded / tau, 9);
  });
});

/**
 * The flap position on the pilot's stick, and the moment it makes.
 *
 * The stick carries four axes here: three surfaces and a flap lever that is 0 on
 * an airframe with no flaps. The flap's own increment is built from its geometry
 * in `aero.ts`; this file pins that it reaches the assembled moment and force,
 * with its sign, and that an airframe which declares no flaps refuses one.
 */
describe('the flap lever reaches the assembled forces', () => {
  it('carries a flap position on the stick, closed by default', () => {
    expect(NEUTRAL_CONTROLS.flap).toBe(0);
    expect(controls().flap).toBe(0);
  });

  it("pitches the nose down with the flaps down, by the flap's own moment", () => {
    const aircraft = loadFlapped();
    const speed = 12;
    const alpha = 0.05;
    const clean = aerodynamicMoment(aircraft, velocity(alpha, 0, speed), STILL, controls());
    const flapped = aerodynamicMoment(
      aircraft,
      velocity(alpha, 0, speed),
      STILL,
      controls({ flap: 1 }),
    );
    expect(flapped.y).toBeLessThan(clean.y);
    const q = dynamicPressure(SEA_LEVEL_DENSITY, speed);
    expect(flapped.y - clean.y).toBeCloseTo(
      q *
        aircraft.geometry.wingArea *
        meanChord(aircraft) *
        flapPitchMomentIncrement(aircraft, 1),
      9,
    );
    expect(flapPitchMomentIncrement(aircraft, 1)).toBeLessThan(0);
    // Half the throw is not half the moment — the increments are geometry, not a
    // dial — but it is strictly between a closed flap and a full one.
    const half = aerodynamicMoment(
      aircraft,
      velocity(alpha, 0, speed),
      STILL,
      controls({ flap: 0.5 }),
    );
    expect(half.y).toBeLessThan(clean.y);
    expect(half.y).toBeGreaterThan(flapped.y);
  });

  it('leaves the moment exactly as it was with the flap lever closed', () => {
    const aircraft = load();
    const state = velocity(0.07, 0.02, 11);
    const withoutKey = aerodynamicMoment(aircraft, state, STILL, controls());
    const withKey = aerodynamicMoment(
      aircraft,
      state,
      STILL,
      { ...controls(), flap: 0 },
    );
    expect(withKey).toEqual(withoutKey);
  });

  it('refuses flaps on an airframe that declares none, at any airspeed', () => {
    const aircraft = load();
    expect(() =>
      aerodynamicMoment(aircraft, velocity(0.05, 0, SPEED), STILL, controls({ flap: 1 })),
    ).toThrow(/declares no flaps/);
    expect(() =>
      aerodynamicForce(aircraft, STILL, SEA_LEVEL_DENSITY, 1),
    ).toThrow(/declares no flaps/);
    expect(() =>
      aerodynamicForce(aircraft, velocity(0.05, 0, SPEED), SEA_LEVEL_DENSITY, 1),
    ).toThrow(/declares no flaps/);
  });

  it('lifts more and drags more through the assembled force at full flaps', () => {
    const aircraft = loadFlapped();
    const alpha = 0.08;
    const clean = aerodynamicForce(aircraft, velocity(alpha, 0, 11), SEA_LEVEL_DENSITY, 0);
    const flapped = aerodynamicForce(aircraft, velocity(alpha, 0, 11), SEA_LEVEL_DENSITY, 1);
    // Lift is along body -Z, drag against the path: the assembled Y stays zero and
    // the two longitudinal components move in the flap direction.
    expect(flapped.y).toBeCloseTo(0, 12);
    expect(-flapped.z).toBeGreaterThan(-clean.z);
    expect(-flapped.x).toBeGreaterThan(-clean.x);
  });
});
