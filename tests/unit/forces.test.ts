import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { dragCoefficient, dynamicPressure, longitudinalForce } from '../../src/core/aero';
import {
  deriveAll,
  flownDeflectionRad,
  meanChord,
  validateAircraft,
  weight,
  type Aircraft,
} from '../../src/core/aircraft';
import { stabilityDerivatives } from '../../src/core/derivatives';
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

function load(): Aircraft {
  return validateAircraft(JSON.parse(RAW));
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
    // Sampled at the trim angle, where the static pitch moment is zero, so what
    // is left is the damping of the pitch rate alone, 0.25 rho V S c^2 C_q, and
    // that grows linearly with the airspeed.
    const alpha = trimPoint(aircraft).alphaRad;
    const rates = vec3(0, 1, 0);
    const slow = aerodynamicMoment(aircraft, velocity(alpha, 0, SPEED), rates, controls());
    const fast = aerodynamicMoment(aircraft, velocity(alpha, 0, 2 * SPEED), rates, controls());
    expect(Math.abs(fast.y)).toBeGreaterThan(Math.abs(slow.y));
    expect(fast.y / slow.y).toBeCloseTo(2, 9);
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
    const moment = aerodynamicMoment(
      aircraft,
      velocity(trim.alphaRad, 0, trim.speedMs),
      STILL,
      controls(),
    );
    expect(moment.y).toBeCloseTo(0, 12);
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

/** The drag of level flight at a speed: the lift it needs, and what that costs. */
function levelFlightDrag(aircraft: Aircraft, speed: number): number {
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
