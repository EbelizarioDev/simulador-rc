import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
  bestGlideRatio,
  dragCoefficient,
  dragCoefficientAtAlpha,
  dragForce,
  dynamicPressure,
  flapDragIncrement,
  flapLiftIncrement,
  flapPitchMomentIncrement,
  liftCoefficient,
  liftForce,
  longitudinalForce,
} from '../../src/core/aero';
import {
  flapChordFraction,
  flapEffectiveness,
  inducedDragFactor,
  validateAircraft,
  weight,
  type Aircraft,
} from '../../src/core/aircraft';
import { stallSpeed } from '../../src/core/aircraft';
import { SEA_LEVEL_DENSITY } from '../../src/core/units';

const RAW = readFileSync(
  new URL('../../src/data/aircraft/ranger-v2-1220.json', import.meta.url),
  'utf8',
);

/** The second airframe: the one with flaps (S4, F2). */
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

/** The same PA-18 with one flap-group field replaced, to read the relation itself. */
function withFlaps(
  patch: (flaps: Record<string, unknown>) => void,
): Aircraft {
  const raw = JSON.parse(TAILDRAGGER_RAW) as {
    control: { flaps: Record<string, unknown> };
  };
  patch(raw.control.flaps);
  return validateAircraft(raw);
}

/** The angle where the linear lift law first reaches CL_max. */
function ceilingAlpha(aircraft: Aircraft): number {
  return (aircraft.lift.clMax - aircraft.lift.cl0) / aircraft.lift.clAlphaPerRad;
}

describe('lift curve in the attached region', () => {
  it('gives CL0 at zero alpha, because the section is cambered', () => {
    const aircraft = load();
    expect(liftCoefficient(aircraft, 0)).toBeCloseTo(aircraft.lift.cl0, 12);
    expect(liftCoefficient(aircraft, 0)).toBeGreaterThan(0);
  });

  it('rises at CL_alpha per radian below the stall', () => {
    const aircraft = load();
    const slope =
      (liftCoefficient(aircraft, 0.1) - liftCoefficient(aircraft, 0.05)) / 0.05;
    expect(slope).toBeCloseTo(aircraft.lift.clAlphaPerRad, 9);
  });

  it('reaches CL_max at the angle the linear law predicts', () => {
    const aircraft = load();
    expect(ceilingAlpha(aircraft)).toBeLessThan(aircraft.lift.alphaStall);
    expect(liftCoefficient(aircraft, ceilingAlpha(aircraft))).toBeCloseTo(
      aircraft.lift.clMax,
      12,
    );
  });

  it('never exceeds CL_max anywhere in the attached region', () => {
    const aircraft = load();
    const alphaStall = aircraft.lift.alphaStall;
    for (let alpha = -alphaStall; alpha <= alphaStall; alpha += 0.001) {
      expect(Math.abs(liftCoefficient(aircraft, alpha))).toBeLessThanOrEqual(
        aircraft.lift.clMax + 1e-12,
      );
    }
  });

  it('holds CL_max from the ceiling angle up to the declared stall angle', () => {
    const aircraft = load();
    const ceiling = ceilingAlpha(aircraft);
    const midpoint = (ceiling + aircraft.lift.alphaStall) / 2;
    expect(liftCoefficient(aircraft, midpoint)).toBeCloseTo(aircraft.lift.clMax, 12);
    expect(liftCoefficient(aircraft, aircraft.lift.alphaStall)).toBeCloseTo(
      aircraft.lift.clMax,
      12,
    );
  });
});

describe('lift curve past the stall', () => {
  it('drops at the declared post-stall slope just past alpha_stall', () => {
    const aircraft = load();
    const alphaStall = aircraft.lift.alphaStall;
    const delta = 1e-4;
    const slope =
      (liftCoefficient(aircraft, alphaStall + delta) -
        liftCoefficient(aircraft, alphaStall)) /
      delta;
    expect(slope).toBeCloseTo(aircraft.lift.postStallSlopePerRad, 4);
  });

  it('decreases monotonically from the stall to the flat-plate limit', () => {
    const aircraft = load();
    let previous = liftCoefficient(aircraft, aircraft.lift.alphaStall);
    for (let alpha = aircraft.lift.alphaStall + 0.005; alpha <= 1.5; alpha += 0.005) {
      const current = liftCoefficient(aircraft, alpha);
      expect(current).toBeLessThanOrEqual(previous + 1e-12);
      previous = current;
    }
  });

  it('stops at zero rather than going negative in a deep stall', () => {
    const aircraft = load();
    // The decay reaches zero at alpha_stall + CL_max / |slope| = 1.323 rad.
    expect(liftCoefficient(aircraft, 1.4)).toBe(0);
    expect(liftCoefficient(aircraft, Math.PI / 2)).toBe(0);
  });
});

describe('lift curve at negative alpha', () => {
  it('follows the same linear law, so camber keeps CL positive at small negative alpha', () => {
    const aircraft = load();
    expect(liftCoefficient(aircraft, -0.05)).toBeCloseTo(
      aircraft.lift.cl0 - aircraft.lift.clAlphaPerRad * 0.05,
      12,
    );
    expect(liftCoefficient(aircraft, -0.05)).toBeGreaterThan(0);
  });

  it('stays negative and bounded past the negative stall', () => {
    const aircraft = load();
    expect(liftCoefficient(aircraft, -0.5)).toBeLessThan(0);
    expect(liftCoefficient(aircraft, -0.5)).toBeGreaterThan(-aircraft.lift.clMax);
    expect(liftCoefficient(aircraft, -1.4)).toBe(0);
  });

  it('never leaves the CL_max envelope in either direction', () => {
    const aircraft = load();
    for (let alpha = -1.6; alpha <= 1.6; alpha += 0.002) {
      expect(Math.abs(liftCoefficient(aircraft, alpha))).toBeLessThanOrEqual(
        aircraft.lift.clMax + 1e-12,
      );
    }
  });
});

describe('drag polar', () => {
  it('is CD0 at zero lift and adds the induced term', () => {
    const aircraft = load();
    expect(dragCoefficient(aircraft, 0)).toBeCloseTo(aircraft.drag.cd0, 12);
    const cl = 0.9;
    expect(dragCoefficient(aircraft, cl)).toBeCloseTo(
      aircraft.drag.cd0 + inducedDragFactor(aircraft) * cl * cl,
      12,
    );
  });

  it('grows with either sign of lift', () => {
    const aircraft = load();
    expect(dragCoefficient(aircraft, 1.0)).toBeGreaterThan(
      dragCoefficient(aircraft, 0.5),
    );
    expect(dragCoefficient(aircraft, -1.0)).toBeCloseTo(
      dragCoefficient(aircraft, 1.0),
      12,
    );
  });

  it('follows the lift curve through alpha', () => {
    const aircraft = load();
    const alpha = 0.15;
    expect(dragCoefficientAtAlpha(aircraft, alpha)).toBeCloseTo(
      dragCoefficient(aircraft, liftCoefficient(aircraft, alpha)),
      12,
    );
  });

  it('gives the ~9:1 glide ratio the calibration document targets', () => {
    const aircraft = load();
    const k = inducedDragFactor(aircraft);
    const optimum = 1 / (2 * Math.sqrt(aircraft.drag.cd0 * k));
    expect(bestGlideRatio(aircraft)).toBeCloseTo(optimum, 12);
    expect(bestGlideRatio(aircraft)).toBeGreaterThan(8.5);
    expect(bestGlideRatio(aircraft)).toBeLessThan(10);
  });
});

describe('forces', () => {
  it('uses dynamic pressure, wing area and the coefficient', () => {
    const aircraft = load();
    const alpha = 0.12;
    const speed = 12;
    const q = dynamicPressure(SEA_LEVEL_DENSITY, speed);
    expect(q).toBeCloseTo(0.5 * SEA_LEVEL_DENSITY * speed * speed, 12);
    expect(liftForce(aircraft, alpha, speed, SEA_LEVEL_DENSITY)).toBeCloseTo(
      q * aircraft.geometry.wingArea * liftCoefficient(aircraft, alpha),
      12,
    );
    expect(dragForce(aircraft, alpha, speed, SEA_LEVEL_DENSITY)).toBeCloseTo(
      q * aircraft.geometry.wingArea * dragCoefficientAtAlpha(aircraft, alpha),
      12,
    );
  });

  it('holds the aircraft up at the predicted stall speed', () => {
    const aircraft = load();
    const speed = stallSpeed(aircraft);
    expect(
      liftForce(aircraft, aircraft.lift.alphaStall, speed, SEA_LEVEL_DENSITY),
    ).toBeCloseTo(weight(aircraft), 9);
  });

  it('produces no force at zero airspeed', () => {
    const aircraft = load();
    expect(liftForce(aircraft, 0.2, 0, SEA_LEVEL_DENSITY)).toBe(0);
    expect(dragForce(aircraft, 0.2, 0, SEA_LEVEL_DENSITY)).toBe(0);
  });

  it('acts up along -Z and backwards along -X at zero alpha', () => {
    const aircraft = load();
    const force = longitudinalForce(aircraft, 0, 12, SEA_LEVEL_DENSITY);
    expect(force.y).toBe(0);
    expect(force.z).toBeLessThan(0);
    expect(force.x).toBeLessThan(0);
  });

  it('tilts the lift vector forward of the body axis while drag opposes the path', () => {
    const aircraft = load();
    const speed = 12;
    const alpha = 0.2;
    const force = longitudinalForce(aircraft, alpha, speed, SEA_LEVEL_DENSITY);
    const lift = liftForce(aircraft, alpha, speed, SEA_LEVEL_DENSITY);
    const drag = dragForce(aircraft, alpha, speed, SEA_LEVEL_DENSITY);
    expect(force.x).toBeCloseTo(lift * Math.sin(alpha) - drag * Math.cos(alpha), 12);
    expect(force.z).toBeCloseTo(-lift * Math.cos(alpha) - drag * Math.sin(alpha), 12);
  });

  it('keeps lift perpendicular to the flight path at any alpha', () => {
    const aircraft = load();
    const speed = 12;
    // Unit vector along the relative wind in the body plane of symmetry.
    const path = (alpha: number) => ({ x: Math.cos(alpha), z: Math.sin(alpha) });
    for (const alpha of [0, 0.1, -0.15, 0.3, 0.9]) {
      const lift = liftForce(aircraft, alpha, speed, SEA_LEVEL_DENSITY);
      const drag = dragForce(aircraft, alpha, speed, SEA_LEVEL_DENSITY);
      const force = longitudinalForce(aircraft, alpha, speed, SEA_LEVEL_DENSITY);
      // Lift alone is (L sin a, -L cos a); drag alone is (-D cos a, -D sin a).
      const liftX = lift * Math.sin(alpha);
      const liftZ = -lift * Math.cos(alpha);
      const dragX = -drag * Math.cos(alpha);
      const dragZ = -drag * Math.sin(alpha);
      // Perpendicular to the path: the dot product vanishes.
      expect(liftX * path(alpha).x + liftZ * path(alpha).z).toBeCloseTo(0, 9);
      // Anti-parallel to the path: the cross product vanishes and it points back.
      expect(dragX * path(alpha).z - dragZ * path(alpha).x).toBeCloseTo(0, 9);
      expect(dragX * path(alpha).x + dragZ * path(alpha).z).toBeCloseTo(-drag, 9);
      expect(force.x).toBeCloseTo(liftX + dragX, 12);
      expect(force.z).toBeCloseTo(liftZ + dragZ, 12);
    }
  });
});

describe('purity', () => {
  it('is a pure function of its inputs', () => {
    const aircraft = load();
    expect(liftCoefficient(aircraft, 0.13)).toBe(liftCoefficient(aircraft, 0.13));
    expect(longitudinalForce(aircraft, 0.13, 9, SEA_LEVEL_DENSITY)).toEqual(
      longitudinalForce(aircraft, 0.13, 9, SEA_LEVEL_DENSITY),
    );
  });
});

/**
 * The flap increments, derived from the flap's own geometry (F2 closed).
 *
 * Every number below comes from three things the data file already carries — the
 * flap chord at its station, the fraction of the semi-span it covers, and the
 * throw of the selected setting — plus the plain-flap effectiveness relation in
 * `src/core/aero.ts`. Nothing is folded into `lift.cl0`, `lift.clMax` or
 * `drag.cd0`, so an airframe with no flaps is the airframe it always was.
 */
describe('the flap lift and drag increments', () => {
  it('is exactly zero at a clean position, and on an airframe with no flaps', () => {
    const aircraft = loadFlapped();
    expect(flapLiftIncrement(aircraft, 0)).toBe(0);
    expect(flapDragIncrement(aircraft, 0)).toBe(0);
    expect(flapPitchMomentIncrement(aircraft, 0)).toBe(0);
    // The clean curve is bit for bit the curve of old.
    expect(liftCoefficient(aircraft, 0.12, 0)).toBe(liftCoefficient(aircraft, 0.12));
    expect(dragCoefficient(aircraft, 0.9, 0)).toBe(dragCoefficient(aircraft, 0.9));
    expect(dragCoefficientAtAlpha(aircraft, 0.12, 0)).toBe(
      dragCoefficientAtAlpha(aircraft, 0.12),
    );
    const ranger = load();
    expect(flapLiftIncrement(ranger, 0)).toBe(0);
    expect(flapDragIncrement(ranger, 0)).toBe(0);
    expect(flapPitchMomentIncrement(ranger, 0)).toBe(0);
  });

  it('lifts more at a fixed angle of attack with full flaps than clean', () => {
    const aircraft = loadFlapped();
    const alpha = 0.08;
    const speed = 11;
    const clean = liftForce(aircraft, alpha, speed, SEA_LEVEL_DENSITY);
    const flapped = liftForce(aircraft, alpha, speed, SEA_LEVEL_DENSITY, 1);
    expect(flapped).toBeGreaterThan(clean);
    expect(liftCoefficient(aircraft, alpha, 1)).toBeCloseTo(
      liftCoefficient(aircraft, alpha) + 0.2405283110610487,
      12,
    );
    expect(flapLiftIncrement(aircraft, 1)).toBeCloseTo(0.2405283110610487, 10);
    expect(flapLiftIncrement(aircraft, 0.5)).toBeCloseTo(0.13380197460472523, 10);
  });

  it('adds drag at the same deflection, and it is more at full flaps than clean', () => {
    const aircraft = loadFlapped();
    const alpha = 0.08;
    const speed = 11;
    expect(flapDragIncrement(aircraft, 1)).toBeCloseTo(0.1674824183219612, 10);
    expect(flapDragIncrement(aircraft, 0.5)).toBeCloseTo(0.039892041431982155, 10);
    expect(dragForce(aircraft, alpha, speed, SEA_LEVEL_DENSITY, 1)).toBeGreaterThan(
      dragForce(aircraft, alpha, speed, SEA_LEVEL_DENSITY),
    );
    expect(
      dragCoefficient(aircraft, 0.9, 1) - dragCoefficient(aircraft, 0.9, 0),
    ).toBeCloseTo(flapDragIncrement(aircraft, 1), 12);
  });

  it('makes a nose-down pitching moment, because the flap acts behind the aerodynamic centre', () => {
    const aircraft = loadFlapped();
    expect(flapPitchMomentIncrement(aircraft, 1)).toBeLessThan(0);
    expect(flapPitchMomentIncrement(aircraft, 1)).toBeCloseTo(-0.14632138922880464, 10);
    expect(flapPitchMomentIncrement(aircraft, 0.5)).toBeCloseTo(-0.08139620121787453, 10);
  });

  it('scales the lift increment with the flapped span fraction', () => {
    const third = withFlaps((flaps) => {
      flaps.spanwiseFraction = 0.2;
    });
    const whole = withFlaps((flaps) => {
      flaps.spanwiseFraction = 0.6;
    });
    expect(flapLiftIncrement(third, 1) * 3).toBeCloseTo(flapLiftIncrement(whole, 1), 12);
  });

  it('scales the lift increment with the flap chord fraction, at one flap angle', () => {
    // The throw is chosen so both chords deflect by the same angle the 40 mm
    // throw makes on the 70 mm chord — asin(4/7) — so only c'/c changes.
    const depth = (chord: number): Aircraft =>
      withFlaps((flaps) => {
        flaps.controlSurfaceChordM = chord;
        const millimetres = 1000 * chord * (4 / 7);
        // The stops must rise (the loader refuses equal throws), and the angle read
        // at lever 1 is still the landing throw's: asin(4/7) on both chords.
        flaps.settingsMm = { takeoff: millimetres / 2, landing: millimetres };
      });
    const narrow = depth(0.05);
    const wide = depth(0.09);
    const expected =
      (flapEffectiveness(wide) * flapChordFraction(wide)) /
      (flapEffectiveness(narrow) * flapChordFraction(narrow));
    expect(expected).toBeGreaterThan(1);
    expect(flapLiftIncrement(wide, 1) / flapLiftIncrement(narrow, 1)).toBeCloseTo(
      expected,
      12,
    );
  });

  it('keeps the declared CL_max as the ceiling, so a flap cannot invent a higher one', () => {
    const aircraft = loadFlapped();
    const alpha = 0.24;
    // 0.25 + 4.4 * 0.24 = 1.306 clean, and 1.306 + 0.2405 would be 1.55: the
    // flapped curve sits on the ceiling the data declares, because the schema
    // carries no flapped CL_max to raise it with.
    expect(liftCoefficient(aircraft, alpha, 0)).toBeLessThan(aircraft.lift.clMax);
    expect(liftCoefficient(aircraft, alpha, 1)).toBe(aircraft.lift.clMax);
  });

  it('refuses a flap position on an airframe that declares no flaps', () => {
    const ranger = load();
    expect(() => liftCoefficient(ranger, 0.1, 1)).toThrow(/declares no flaps/);
    expect(() => dragForce(ranger, 0.1, 11, SEA_LEVEL_DENSITY, 1)).toThrow(
      /declares no flaps/,
    );
  });
});

/**
 * The lock on the derived increments: recompute them by hand from the raw JSON.
 *
 * The increments above exist so that no flap coefficient is ever stored, and this
 * is the test that keeps them derived: every constant is read out of
 * `TAILDRAGGER_RAW` — the flap chord, the wing area and span, the spanwise
 * fraction, both throws, the lift slope and the aerodynamic centre — and the
 * arithmetic is written out again here from the relation in the docblock above.
 * Nothing is read from the accessors under test, so a coefficient typed into the
 * data file, or a scaling constant added to the code, moves one side of these
 * equalities and not the other: that is a dial, and this test says no.
 */
describe('the increments recomputed by hand from the raw JSON', () => {
  it('equals the hand arithmetic at both declared settings', () => {
    const raw = JSON.parse(TAILDRAGGER_RAW) as {
      geometry: { wingspan: number; wingArea: number };
      lift: { clAlphaPerRad: number };
      derivatives: { aerodynamicCentreFraction: number };
      control: {
        flaps: {
          controlSurfaceChordM: number;
          spanwiseFraction: number;
          settingsMm: Record<string, number>;
        };
      };
    };
    const aircraft = loadFlapped();
    const flaps = raw.control.flaps;
    // Both settings the file declares, read off the file itself.
    expect(Object.keys(flaps.settingsMm).sort()).toEqual(['landing', 'takeoff']);

    const cPrime = flaps.controlSurfaceChordM;
    const chord = raw.geometry.wingArea / raw.geometry.wingspan;
    const fraction = flaps.spanwiseFraction;
    const theta = Math.acos((2 * cPrime) / chord - 1);
    const tau = 1 - (theta - Math.sin(theta)) / Math.PI;
    const centre = raw.derivatives.aerodynamicCentreFraction;
    const longest = Math.max(...Object.values(flaps.settingsMm));

    for (const [setting, millimetres] of Object.entries(flaps.settingsMm)) {
      const delta = Math.asin(millimetres / 1000 / cPrime);
      const cn = raw.lift.clAlphaPerRad * tau * delta;
      const dCL = cn * fraction * (cPrime / chord) * Math.cos(delta);
      const dCD = cn * fraction * (cPrime / chord) * Math.sin(delta);
      const dCm =
        -cn * fraction * (cPrime / chord) * Math.cos(delta) *
        (1 - cPrime / (2 * chord) - centre);
      const lever = millimetres / longest;

      expect(flapLiftIncrement(aircraft, lever), `dCL ${setting}`).toBeCloseTo(dCL, 12);
      expect(flapDragIncrement(aircraft, lever), `dCD ${setting}`).toBeCloseTo(dCD, 12);
      expect(flapPitchMomentIncrement(aircraft, lever), `dCm ${setting}`).toBeCloseTo(
        dCm,
        12,
      );
    }
  });
});
