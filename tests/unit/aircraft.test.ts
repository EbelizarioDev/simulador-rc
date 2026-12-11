import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
  aspectRatio,
  inducedVelocityMs,
  pitchSpeed,
  propellerDiscAreaM2,
  tailSlipstreamFactor,
  thrustAxisOffset,
  thrustFalloffPerMetre,
  thrustMoment,
  cgPercentMac,
  wheelbase,
  deriveAll,
  FLAP_SETTINGS,
  flapChordFraction,
  flapDeflectionRad,
  flapEffectiveness,
  flapPosition,
  flapSettingPosition,
  flownDeflectionRad,
  hasFlaps,
  inducedDragFactor,
  inertiaTensor,
  maxFlapDeflectionMm,
  maxStaticThrust,
  meanChord,
  gearStations,
  validateAircraft,
  wheelIds,
  wingLoading,
  weight,
  type Aircraft,
} from '../../src/core/aircraft';
import { vec3 } from '../../src/core/frames';
import { NEUTRAL_CONTROLS } from '../../src/core/forces';
import { restingPitchRad, staticWheelLoads } from '../../src/core/ground';
import {
  AIRCRAFT_REGISTRY,
  aircraftById,
  aircraftLabel,
  loadRegistry,
  nextAircraft,
  shapesSource,
} from '../../src/data/aircraft/registry';
import { AppFlight } from '../../src/app/flight';
import { hudRows } from '../../src/app/hud';
import { Pilot as AppPilot } from '../../src/app/input';
import { DemoFlight } from '../../tools/demo/flight';
import { renderScreen } from '../../tools/demo/hud';
import { Pilot as DemoPilot } from '../../tools/demo/input';
import { scriptedControls } from '../../tools/demo/smoke';
import { G, SEA_LEVEL_DENSITY } from '../../src/core/units';

const RAW = readFileSync(
  new URL('../../src/data/aircraft/ranger-v2-1220.json', import.meta.url),
  'utf8',
);

/** The second airframe: the taildragger this schema could not describe (F3). */
const TAILDRAGGER_RAW = readFileSync(
  new URL('../../src/data/aircraft/pa18-super-cub-1700.json', import.meta.url),
  'utf8',
);

function load(): Aircraft {
  return validateAircraft(JSON.parse(RAW));
}

function loadTaildragger(): Aircraft {
  return validateAircraft(JSON.parse(TAILDRAGGER_RAW));
}

const GROUPS = [
  'geometry',
  'tailGeometry',
  'mass',
  'pointMasses',
  'lift',
  'drag',
  'lateral',
  'control',
  'thrust',
  'prop',
  'slipstream',
  'gear',
  'derivatives',
] as const;

const DERIVED_KEYS = [
  'aspectRatio',
  'meanChord',
  'wingLoading',
  'cgPercentMac',
  'inducedDragFactor',
  'stallSpeed',
  'weight',
  'inertia',
  'maxStaticThrustNewtons',
  'maxDeflectionRad',
  'pitchStiffnessPerRad',
  'elevatorPitchPerRad',
  'aileronRollPerRad',
  'rudderYawPerRad',
  'wingPitchStiffnessPerRad',
  'cm0',
  'zeroLiftPitchMoment',
  'trimSpeedMs',
  'trimAlphaRad',
  'staticMarginPercent',
  'wheelbase',
  'restHeight',
  'contactOffsets',
  'staticWheelLoads',
  'propellerDiscAreaM2',
  'inducedVelocityMs',
  'tailSlipstreamFactor',
  'thrustAxisOffset',
  'thrustMoment',
];

/**
 * The guard: no derived quantity may appear as a key, at the top level or inside
 * any parameter group. A hand-typed copy of a derived number is a second source
 * of truth that no test can keep in step, so the whole point of the guard is that
 * the names it forbids are the names the code exports — a name nothing exports
 * protects nothing, and the test below proves the guard bites on the one that
 * does.
 */
function expectNoDerivedKeys(raw: Record<string, unknown>): void {
  for (const key of DERIVED_KEYS) {
    expect(Object.keys(raw), `derived key ${key} typed by hand`).not.toContain(key);
    for (const group of GROUPS) {
      expect(Object.keys(raw[group] as object)).not.toContain(key);
    }
  }
}

describe('ranger parameters', () => {
  it('exposes every parameter group with a valid provenance', () => {
    const raw = JSON.parse(RAW) as Record<string, unknown>;
    for (const group of GROUPS) {
      const value = raw[group] as { provenance?: string } | undefined;
      expect(value, `missing group ${group}`).toBeDefined();
      expect(
        ['published', 'derived', 'estimated'],
        `bad provenance in ${group}`,
      ).toContain(value?.provenance);
    }
  });

  it('marks every estimated group with a stated assumption', () => {
    const raw = JSON.parse(RAW) as Record<string, { provenance?: string; assumption?: string }>;
    for (const group of GROUPS) {
      if (raw[group]?.provenance === 'estimated') {
        expect(raw[group]?.assumption, `no assumption for ${group}`).toBeTruthy();
      }
    }
  });

  it('never stores a derived quantity as a key', () => {
    expectNoDerivedKeys(JSON.parse(RAW) as Record<string, unknown>);
  });

  it('catches a payload that stores the contact geometry by hand', () => {
    const raw = JSON.parse(RAW) as Record<string, Record<string, unknown>>;
    expect(() => expectNoDerivedKeys(raw)).not.toThrow();

    // The guard is only a guard if it forbids the name the code actually
    // exports, so here is that name stored the two ways a hand-typed copy would
    // arrive: as a top-level key, and inside the group it would plausibly live
    // in. `contactOffsets` is the ground module's derived contact geometry — the
    // arm-and-radius result no data file may restate.
    expect(() => expectNoDerivedKeys({ ...raw, contactOffsets: {} })).toThrow(
      /contactOffsets/,
    );
    expect(() =>
      expectNoDerivedKeys({ ...raw, gear: { ...raw.gear, contactOffsets: {} } }),
    ).toThrow();
  });

  it('rejects a payload without provenance', () => {
    const raw = JSON.parse(RAW) as { geometry: { provenance?: string } };
    delete raw.geometry.provenance;
    expect(() => validateAircraft(raw)).toThrow(/provenance/i);
  });
});

describe('derived values match the calibration document', () => {
  it('aspect ratio is 5.86', () => {
    expect(aspectRatio(load())).toBeCloseTo(5.86, 2);
  });

  it('mean chord is 0.208 m', () => {
    expect(meanChord(load())).toBeCloseTo(0.208, 3);
  });

  it('wing loading is 4.29 kg/m2 on the owner 3S 2200 pack', () => {
    expect(wingLoading(load())).toBeCloseTo(4.29, 2);
  });

  it('all-up weight is 1.090 kg times g', () => {
    const aircraft = load();
    expect(aircraft.mass.allUpMass).toBeCloseTo(1.09, 6);
    expect(deriveAll(aircraft).weightNewtons).toBeCloseTo(1.09 * G, 6);
  });

  it('stall speed is 7.27 m/s at CL_max 1.3', () => {
    expect(deriveAll(load()).stallSpeed).toBeCloseTo(7.27, 1);
  });

  it('static thrust stays below weight, because the model cannot hover', () => {
    const aircraft = load();
    expect(maxStaticThrust(aircraft)).toBeLessThan(weight(aircraft));
    expect(maxStaticThrust(aircraft)).toBeGreaterThan(0.85 * weight(aircraft));
  });

  it('uses the manual throws at the rates the owner flies', () => {
    const aircraft = load();
    expect(aircraft.control.maxDeflectionMm.aileron).toEqual({ low: 8, high: 10 });
    expect(aircraft.control.maxDeflectionMm.elevator).toEqual({ low: 10, high: 15 });
    expect(aircraft.control.maxDeflectionMm.rudder).toEqual({ low: 12, high: 15 });
    expect(aircraft.control.flownRate).toEqual({
      aileron: 'low',
      elevator: 'low',
      rudder: 'high',
    });
  });

  it('derives deflection angles from throws and surface chords', () => {
    const aircraft = load();
    // 8 mm over a 55 mm aileron chord, 10 mm over 60 mm, 15 mm over 70 mm
    expect(flownDeflectionRad(aircraft, 'aileron')).toBeCloseTo(Math.asin(8 / 55), 6);
    expect(flownDeflectionRad(aircraft, 'elevator')).toBeCloseTo(Math.asin(10 / 60), 6);
    expect(flownDeflectionRad(aircraft, 'rudder')).toBeCloseTo(Math.asin(15 / 70), 6);
  });

  it('maps the published CG range onto 24.0 % to 28.8 % MAC', () => {
    const aircraft = load();
    expect(cgPercentMac(aircraft, 0.05)).toBeCloseTo(24.0, 1);
    expect(cgPercentMac(aircraft, 0.06)).toBeCloseTo(28.8, 1);
    expect(cgPercentMac(aircraft)).toBeCloseTo(26.4, 1);
  });

  it('derives the induced drag factor from aspect ratio and Oswald efficiency', () => {
    const aircraft = load();
    const ar = aspectRatio(aircraft);
    expect(inducedDragFactor(aircraft)).toBeCloseTo(
      1 / (Math.PI * ar * aircraft.drag.oswaldEfficiency),
      9,
    );
  });
});

describe('the inputs the trim solve needs', () => {
  it('cruises at the throttle the owner flies level at', () => {
    const aircraft = load();
    const raw = JSON.parse(RAW) as {
      thrust: { provenance: string; assumption: string };
    };

    expect(aircraft.thrust.cruiseThrottleFraction).toBe(0.5);
    expect(raw.thrust.provenance).toBe('estimated');
    expect(raw.thrust.assumption).toMatch(/50 ?%/);
  });

  it('places the aerodynamic centre at the quarter chord, as an estimate', () => {
    const aircraft = load();
    const raw = JSON.parse(RAW) as {
      derivatives: { provenance: string; assumption: string };
    };

    expect(aircraft.derivatives.aerodynamicCentreFraction).toBe(0.25);
    expect(raw.derivatives.provenance).toBe('estimated');
    expect(raw.derivatives.assumption).toBeTruthy();
  });

  it('rejects a cruise throttle fraction outside the lever', () => {
    for (const bad of [0, -0.5, 1.5]) {
      const raw = JSON.parse(RAW) as { thrust: { cruiseThrottleFraction: number } };
      raw.thrust.cruiseThrottleFraction = bad;
      expect(() => validateAircraft(raw)).toThrow(/cruiseThrottleFraction/);
    }
  });

  it('rejects an aerodynamic centre that is not on the chord', () => {
    for (const bad of [0, -0.25, 1.2]) {
      const raw = JSON.parse(RAW) as {
        derivatives: { aerodynamicCentreFraction: number };
      };
      raw.derivatives.aerodynamicCentreFraction = bad;
      expect(() => validateAircraft(raw)).toThrow(/aerodynamicCentreFraction/);
    }
  });
});

/**
 * The gear is geometry as data and every consequence of it derived: where the
 * contact points are, how high the CG sits and how the weight divides between
 * the wheels all follow from the wheel stations, so none of them is stored.
 */
describe('the gear', () => {
  it('is estimated from the photographs and the airframe it copies', () => {
    const aircraft = load();
    const raw = JSON.parse(RAW) as { gear: { provenance: string; assumption: string } };

    expect(aircraft.gear.provenance).toBe('estimated');
    expect(raw.gear.assumption).toMatch(/Cessna 152/);
    expect(raw.gear.assumption).toMatch(/Settled/);
  });

  it('keeps the mains behind the CG and the nose ahead of it', () => {
    const aircraft = load();
    expect(aircraft.gear.mainWheelArmBehindCg).toBeGreaterThan(0);
    expect(aircraft.gear.noseWheelArmAheadOfCg).toBeGreaterThan(0);
    // The CG sits between the axles and nearer the mains, which is what a tricycle gear is:
    // 0.094 m behind it to the mains against 0.120 m ahead of it to the nose. The old check was
    // `mainArm < noseArm / 2` — the Cessna 152's 17 % split — and the owner's nose-wheel
    // placement (0.12 m, odd/tasks/airframe-fidelity.md L15) cannot satisfy it: the only arm
    // that could was 0.456 m, which put the axle 0.125 m ahead of the spinner. The property
    // kept is that the CG is between the axles and closer to the mains; the split it produces
    // (43.9 % on the nose) is asserted in tests/unit/ground.test.ts and reported to the owner.
    expect(aircraft.gear.mainWheelArmBehindCg).toBeLessThan(aircraft.gear.noseWheelArmAheadOfCg);
  });

  it('states the static load split its own arms produce, and the tricycle range it misses', () => {
    // The fact the data states: the split is the arms' arithmetic and nothing else.
    // nose = mainArm / wheelbase, each main = the rest.
    const aircraft = load();
    const loads = staticWheelLoads(aircraft);
    const wheelbase = aircraft.gear.mainWheelArmBehindCg + aircraft.gear.noseWheelArmAheadOfCg;
    const noseShare = aircraft.gear.mainWheelArmBehindCg / wheelbase;
    // The factory lateral reference (`/tmp/avifconvert/ranger-lateral-2.png`) puts the mains just
    // behind the CG, and with the nose at 0.12 m that is ≈16 % on the nose: inside the 12–20 % a
    // tricycle of this size carries. Asserted as a range, not a point.
    expect(noseShare).toBeGreaterThan(0.12);
    expect(noseShare).toBeLessThan(0.2);
    expect(loads.nose / (loads.nose + loads.mainLeft + loads.mainRight)).toBeCloseTo(noseShare, 9);
    expect(loads.mainLeft).toBeCloseTo(loads.mainRight, 9);
    // The owner's question this test exists to keep visible: a tricycle of this size carries
    // 12–20 % on the nose (the Cessna 152: 17 %), and these arms give 43.9 %. It is the arms'
    // arithmetic, not a bug, so the test states the fact and the conflict rather than a band the
    // geometry cannot meet: with the mains' 0.094 m the nose arm would have to be ≈0.493 m (the
    // visible nose is 0.331 m, so impossible), and with the owner's 0.12 m nose arm the mains
    // would have to be ≈0.023 m behind the CG. The tape measure decides; see
    // odd/tasks/airframe-fidelity.md L15 and L16.
    // The reference's mains' arm: 0.023 m gives 16.1 % with the nose at 0.12 m.
    expect(aircraft.gear.mainWheelArmBehindCg).toBeCloseTo(0.023, 3);
    expect(noseShare).toBeCloseTo(0.161, 2);
    expect(loads.nose).toBeLessThan(loads.mainLeft);
    expect(loads.nose).toBeLessThan(loads.mainRight);
  });

  it('derives the wheelbase from the two arms instead of storing it', () => {
    const aircraft = load();
    expect(wheelbase(aircraft)).toBeCloseTo(
      aircraft.gear.mainWheelArmBehindCg + aircraft.gear.noseWheelArmAheadOfCg,
      12,
    );
    // 0.143 m under a 0.947 m airframe: 15 %, from 0.550 m and 58 % before the owner's nose
    // placement, and 0.214 m before the factory lateral reference moved the mains. The derivation
    // is the property; the number is the data's, and the floor moved with it.
    expect(wheelbase(aircraft)).toBeCloseTo(0.143, 6);
    expect(wheelbase(aircraft)).toBeGreaterThan(0.1 * aircraft.geometry.overallLength);
  });

  it('rejects a gear that is not a tricycle, or a lever with no centre', () => {
    const ahead = JSON.parse(RAW) as { gear: { mainWheelArmBehindCg: number } };
    ahead.gear.mainWheelArmBehindCg = -0.094;
    expect(() => validateAircraft(ahead)).toThrow(/wheel arms/);

    const steers = JSON.parse(RAW) as { gear: { steeringLimitRad: number } };
    steers.gear.steeringLimitRad = 0;
    expect(() => validateAircraft(steers)).toThrow(/steeringLimitRad/);

    const sticky = JSON.parse(RAW) as {
      gear: { rollingResistanceCoefficient: number; tyreFrictionCoefficient: number };
    };
    sticky.gear.rollingResistanceCoefficient = 0.9;
    sticky.gear.tyreFrictionCoefficient = 0.6;
    expect(() => validateAircraft(sticky)).toThrow(/rollingResistanceCoefficient/);
  });

  it('is a required group, not an optional one', () => {
    const raw = JSON.parse(RAW) as Record<string, unknown>;
    delete raw.gear;
    expect(() => validateAircraft(raw)).toThrow(/gear/);
  });
});

/**
 * The second airframe's gear (F3): one core, two layouts.
 *
 * The shape the data carries is the same on both: every arm is a positive
 * magnitude whose *name* states which side of the CG its axle is on, and a
 * `layout` marker says which pair of names the airframe uses. Nothing is stored
 * as a negative distance in a field that means its opposite, and the arm a
 * layout does not have is `NaN` rather than a zero or a sign that could be
 * mistaken for a station. `gearStations` is the one place that turns the pair
 * into signed body-axis offsets, and the contact names, the brakes and the
 * steering all follow from the layout.
 */
describe('the second layout: a taildragger beside the tricycle', () => {
  it('loads the PA-18 with the stations its own file carries', () => {
    // Today`s rejection, for the record: "gear wheel arms must be positive,
    // mains behind the CG and nose ahead of it".
    const aircraft = loadTaildragger();
    expect(aircraft.gear.layout).toBe('taildragger');
    expect(aircraft.gear.mainWheelArmAheadOfCg).toBeCloseTo(0.09, 12);
    expect(aircraft.gear.tailWheelArmBehindCg).toBeCloseTo(0.68, 12);
    expect(aircraft.gear.tailWheelRadius).toBeCloseTo(0.02, 12);
    expect(aircraft.gear.halfTrack).toBeCloseTo(0.175, 12);
    expect(aircraft.gear.wheelRadius).toBeCloseTo(0.0794, 12);
    expect(aircraft.gear.axleHeightBelowCg).toBeCloseTo(0.12, 12);
  });

  it('marks the Ranger a tricycle and leaves its arms exactly where they were', () => {
    const aircraft = load();
    expect(aircraft.gear.layout).toBe('tricycle');
    expect(aircraft.gear.mainWheelArmBehindCg).toBeCloseTo(0.023, 12);
    expect(aircraft.gear.noseWheelArmAheadOfCg).toBeCloseTo(0.12, 12);
  });

  it('reports the arm a layout does not have as NaN, never as zero and never as a sign', () => {
    const tricycle = load();
    for (const arm of [
      'mainWheelArmAheadOfCg',
      'tailWheelArmBehindCg',
      'tailWheelRadius',
    ] as const) {
      // Zero is a real station (an axle over the CG) and a negative would read as
      // the opposite direction, so `NaN` is the one value that cannot be an arm.
      expect(Number.isNaN(tricycle.gear[arm]), `tricycle ${arm}`).toBe(true);
    }
    const taildragger = loadTaildragger();
    for (const arm of ['mainWheelArmBehindCg', 'noseWheelArmAheadOfCg'] as const) {
      expect(Number.isNaN(taildragger.gear[arm]), `taildragger ${arm}`).toBe(true);
    }
  });

  it('rejects a file whose layout and stations disagree, or that states no layout', () => {
    // A taildragger carrying a nose wheel.
    const withNose = JSON.parse(TAILDRAGGER_RAW) as { gear: Record<string, unknown> };
    withNose.gear.noseWheelArmAheadOfCg = 0.7;
    expect(() => validateAircraft(withNose)).toThrow(/nose wheel/);

    // A tricycle carrying a tail wheel.
    const withTail = JSON.parse(RAW) as { gear: Record<string, unknown> };
    withTail.gear.tailWheelArmBehindCg = 0.7;
    expect(() => validateAircraft(withTail)).toThrow(/tail wheel/);

    // No marker at all: the layout is a required part of the gear, not a default.
    const unmarked = JSON.parse(RAW) as { gear: Record<string, unknown> };
    delete unmarked.gear.layout;
    expect(() => validateAircraft(unmarked)).toThrow(/layout/);

    // And a taildragger whose main arm is written with the tricycle's name, which
    // is the lie the sign checks exist to refuse.
    const backwards = JSON.parse(TAILDRAGGER_RAW) as { gear: Record<string, unknown> };
    backwards.gear.mainWheelArmAheadOfCg = -0.09;
    expect(() => validateAircraft(backwards)).toThrow(/wheel arms/);
  });

  /**
   * The third vertical station (finding F5): a tail wheel does not hang as far below the CG as
   * the main gear does.
   *
   * `axleHeightBelowCg` was one number for both axles, so the only thing that tilted a
   * taildragger was the difference between the two **tyre radii** — 4.4112 deg on the PA-18, a
   * Super Cub sitting almost level. A real Super Cub stands at 10-11 deg three-point because its
   * tail wheel rides a short leg at a different height from the tall main gear, which is a
   * vertical station the schema did not carry. `tailWheelAxleHeightBelowCg` is that station, and
   * `axleHeightBelowCg` stays what it always was: the **mains'** axle line.
   */
  it('gives the tail wheel its own vertical station, and the mains theirs', () => {
    const aircraft = loadTaildragger();
    expect(aircraft.gear.axleHeightBelowCg).toBeCloseTo(0.12, 12);
    expect(aircraft.gear.tailWheelAxleHeightBelowCg).toBeCloseTo(0.037, 12);
    // Two stations, and the stations are what the ground model reads: the tail wheel's axle sits
    // 0.037 m below the CG where the mains' sits 0.120 m. The short leg beside the tall gear is
    // the whole reason the airframe stands nose-up.
    const [main, , third] = gearStations(aircraft);
    expect(third.axleDrop).toBeCloseTo(aircraft.gear.tailWheelAxleHeightBelowCg, 12);
    expect(main.axleDrop).toBeCloseTo(aircraft.gear.axleHeightBelowCg, 12);
    expect(third.axleDrop).toBeLessThan(main.axleDrop);
  });

  it('defaults an omitted tail leg to the common axle drop, and refuses one on a tricycle', () => {
    // Absent means "one axle line below the CG for all three wheels", which is the reading every
    // file had before this field existed — so the Ranger and any future tricycle are untouched.
    const omitted = JSON.parse(TAILDRAGGER_RAW) as { gear: Record<string, unknown> };
    delete omitted.gear.tailWheelAxleHeightBelowCg;
    const aircraft = validateAircraft(omitted);
    expect(aircraft.gear.tailWheelAxleHeightBelowCg).toBeCloseTo(
      aircraft.gear.axleHeightBelowCg,
      12,
    );
    expect(gearStations(aircraft)[2].axleDrop).toBeCloseTo(0.12, 12);
    // And the old, level attitude comes back with it: the tyre-radius difference alone, 4.4112 deg.
    expect((restingPitchRad(aircraft) * 180) / Math.PI).toBeCloseTo(4.4112, 3);

    // A tricycle has no tail wheel, so it has no tail leg to place: the field is refused, exactly
    // as the other layout's arms are.
    const tricycle = JSON.parse(RAW) as { gear: Record<string, unknown> };
    tricycle.gear.tailWheelAxleHeightBelowCg = 0.037;
    expect(() => validateAircraft(tricycle)).toThrow(/not a tail wheel/);
  });

  it('rejects a tail leg that is not a positive, finite distance', () => {
    for (const bad of [0, -0.037, Number.NaN, Number.POSITIVE_INFINITY, '0.037']) {
      const raw = JSON.parse(TAILDRAGGER_RAW) as { gear: Record<string, unknown> };
      raw.gear.tailWheelAxleHeightBelowCg = bad;
      expect(
        () => validateAircraft(raw),
        `tailWheelAxleHeightBelowCg ${String(bad)}`,
      ).toThrow(/tailWheelAxleHeightBelowCg/);
    }
  });
});

/**
 * The two effects the model used to be missing, both derived and neither
 * dial-able: the propeller slipstream over the tailplane and the thrust line
 * sitting above the CG. They are what lets the airframe rotate near the stall
 * instead of running the whole strip to 13 m/s.
 */
describe('the propeller slipstream', () => {
  it('solves the axial momentum theory for the induced velocity', () => {
    const aircraft = load();
    const area = propellerDiscAreaM2(aircraft);
    const thrust = maxStaticThrust(aircraft);

    // The disc is the published propeller and nothing else.
    expect(area).toBeCloseTo(Math.PI * (aircraft.prop.diameter / 2) ** 2, 12);
    expect(area).toBeCloseTo(0.0507, 4);

    // Static, V = 0: `T = 2 rho A v_i^2`, so 9.94 N on a 0.254 m disc is
    // 8.95 m/s of induced velocity and a 17.9 m/s jet.
    const staticInduced = inducedVelocityMs(aircraft, thrust, 0);
    expect(staticInduced).toBeCloseTo(
      Math.sqrt(thrust / (2 * SEA_LEVEL_DENSITY * area)),
      9,
    );
    expect(staticInduced).toBeCloseTo(8.95, 2);

    // In forward flight it is the root of the same equation,
    // `T = 2 rho A v_i (V + v_i)`, and the aircraft's own translation is what
    // slows the jet down.
    const speed = 7.3;
    const induced = inducedVelocityMs(aircraft, thrust, speed);
    expect(2 * SEA_LEVEL_DENSITY * area * induced * (speed + induced)).toBeCloseTo(
      thrust,
      9,
    );
    expect(induced).toBeLessThan(staticInduced);
  });

  it('is exactly the freestream with the motor off, so nothing in the air moved', () => {
    const aircraft = load();
    for (const speed of [0, 3, 7.3, 13.56, 19]) {
      // `toBe`, not `toBeCloseTo`: a closed throttle has to vanish exactly, or a
      // glide would inherit a fraction of a powerplant it does not have.
      expect(tailSlipstreamFactor(aircraft, 0, speed)).toBe(1);
    }
    // And a propeller in vacuum moves no air either.
    expect(tailSlipstreamFactor(aircraft, 5, 8, 0)).toBe(1);
    expect(inducedVelocityMs(aircraft, 5, 8, 0)).toBe(0);
  });

  it('puts more dynamic pressure over the tail the slower the aircraft flies', () => {
    const aircraft = load();
    const thrust = maxStaticThrust(aircraft);
    const slow = tailSlipstreamFactor(aircraft, thrust, 7.3);
    const cruise = tailSlipstreamFactor(aircraft, thrust, 13.56);
    const fast = tailSlipstreamFactor(aircraft, thrust, 18);
    expect(slow).toBeGreaterThan(cruise);
    expect(cruise).toBeGreaterThan(fast);
    expect(fast).toBeGreaterThan(1);
    // About four times the freestream at 7.3 m/s on full power, against 1.9 at
    // cruise: the tail used to see its own airspeed whether the motor was idling
    // or flat out.
    expect(slow).toBeCloseTo(4.02, 1);
    expect(cruise).toBeCloseTo(1.94, 1);
  });

  it('derives the immersed fraction from the contracted tube and the tail span', () => {
    const aircraft = load();
    const speed = 9;
    const thrust = maxStaticThrust(aircraft);
    const induced = inducedVelocityMs(aircraft, thrust, speed);
    const wake = speed + 2 * induced;
    // Continuity: the far wake carries the disc's mass flow, so its area is
    // `A (V + v_i) / (V + 2 v_i)`. The contraction is derived, not chosen.
    const tubeDiameter =
      aircraft.prop.diameter * Math.sqrt((speed + induced) / wake);
    const immersed = Math.min(
      1,
      tubeDiameter / aircraft.geometry.horizontalTailSpan,
    );
    expect(immersed).toBeGreaterThan(0.5);
    expect(immersed).toBeLessThan(0.56);
    expect(tailSlipstreamFactor(aircraft, thrust, speed)).toBeCloseTo(
      1 - immersed + immersed * (wake / speed) ** 2,
      12,
    );
  });

  it('meets the tail where the wake is already fully developed', () => {
    const aircraft = load();
    // The motor station plus the horizontal tail arm is where the tailplane sits
    // behind the disc, and the model reads the far field there. Four diameters is
    // far enough for an actuator-disc wake to have contracted; three is the floor
    // the assumption is allowed to rest on.
    const station =
      thrustAxisOffset(aircraft).x + aircraft.tailGeometry.horizontalTailMomentArm;
    expect(station).toBeCloseTo(1.03, 6);
    expect(station / aircraft.prop.diameter).toBeGreaterThan(3);
  });

  it('is a required group with a stated assumption and no numbers of its own', () => {
    const raw = JSON.parse(RAW) as {
      slipstream: { provenance?: string; assumption?: string };
    };
    expect(raw.slipstream.provenance).toBe('estimated');
    expect(typeof raw.slipstream.assumption).toBe('string');
    // Every number the wake needs is elsewhere in the file or derived, so a
    // stored factor here would be the one hand-written thing in the chain.
    expect(Object.keys(raw.slipstream).sort()).toEqual(['assumption', 'provenance']);
  });
});

describe('the thrust line', () => {
  it('acts at the motor station the point masses already carry', () => {
    const aircraft = load();
    const motor = aircraft.pointMasses.items.find((item) => item.label === 'motor');
    expect(motor).toBeDefined();
    expect(thrustAxisOffset(aircraft)).toEqual(
      (motor as { offset: unknown }).offset,
    );
    // Above the CG: Z points down, so the motor's station is negative.
    expect(thrustAxisOffset(aircraft).z).toBeCloseTo(-0.02, 12);
  });

  it('pitches the nose down when it pulls, by thrust times the offset', () => {
    const aircraft = load();
    const thrust = maxStaticThrust(aircraft);
    const moment = thrustMoment(aircraft, thrust);
    expect(moment.y).toBeCloseTo(thrust * thrustAxisOffset(aircraft).z, 12);
    expect(moment.y).toBeLessThan(0);
    // Linear in the thrust, and exactly nothing from a motor that is not running.
    expect(thrustMoment(aircraft, thrust / 2).y).toBeCloseTo(moment.y / 2, 12);
    expect(thrustMoment(aircraft, 0)).toEqual(vec3(0, 0, 0));
    // The motor is on the centreline and its x station is along the thrust, so
    // the moment is pitch only.
    expect(moment.x).toBeCloseTo(0, 12);
    expect(moment.z).toBeCloseTo(0, 12);
  });

  it('rejects a payload with no motor station, because the thrust line would fall on the CG', () => {
    const raw = JSON.parse(RAW) as { pointMasses: { items: { label: string }[] } };
    raw.pointMasses.items = raw.pointMasses.items.filter(
      (item) => item.label !== 'motor',
    );
    expect(() => validateAircraft(raw)).toThrow(/motor/);
  });
});

describe('inertia tensor', () => {
  it('is symmetric with positive principal moments', () => {
    const tensor = inertiaTensor(load());
    expect(tensor.ixy).toBe(tensor.iyx);
    expect(tensor.ixz).toBe(tensor.izx);
    expect(tensor.iyz).toBe(tensor.izy);
    expect(tensor.ixx).toBeGreaterThan(0);
    expect(tensor.iyy).toBeGreaterThan(0);
    expect(tensor.izz).toBeGreaterThan(0);
  });

  it('orders yaw above pitch above roll, as a wing-span aircraft should', () => {
    const { ixx, iyy, izz } = inertiaTensor(load());
    expect(izz).toBeGreaterThan(iyy);
    expect(iyy).toBeGreaterThan(ixx);
  });

  it('uses the declared point masses, not the all-up mass twice', () => {
    const aircraft = load();
    const total = aircraft.pointMasses.items.reduce((sum, item) => sum + item.mass, 0);
    expect(total).toBeCloseTo(aircraft.mass.allUpMass, 6);
  });
});

describe('purity', () => {
  it('derives the same values twice', () => {
    const aircraft = load();
    expect(deriveAll(aircraft)).toEqual(deriveAll(aircraft));
  });

  it('cannot be corrupted by mutating a returned object', () => {
    const aircraft = load();
    const first = deriveAll(aircraft);
    (first.inertia as { ixx: number }).ixx = 999;
    expect(deriveAll(aircraft).inertia.ixx).not.toBe(999);
  });
});

describe('thrust falls off with the propeller, not with a magic number', () => {
  it('pitch speed is the blade pitch advanced once per revolution at the design rpm', () => {
    const aircraft = load();
    expect(aircraft.prop.pitch).toBeCloseTo(0.127, 6);
    expect(pitchSpeed(aircraft)).toBeCloseTo(
      aircraft.prop.pitch * (aircraft.thrust.designRpm / 60),
      9,
    );
    expect(pitchSpeed(aircraft)).toBeGreaterThan(15);
    expect(pitchSpeed(aircraft)).toBeLessThan(25);
  });

  it('the falloff is the reciprocal of that speed and is never written by hand', () => {
    const aircraft = load();
    expect(thrustFalloffPerMetre(aircraft)).toBeCloseTo(1 / pitchSpeed(aircraft), 12);
    expect(JSON.parse(RAW).thrust.thrustFalloffPerMetrePerSecond).toBeUndefined();
  });

  it('rejects a propeller with no design rpm', () => {
    const raw = JSON.parse(RAW);
    raw.thrust.designRpm = 0;
    expect(() => validateAircraft(raw)).toThrow(/designRpm/);
  });
});

/**
 * The flap channel the Ranger does not have (F2).
 *
 * Flaps are an **optional capability**, not a fourth mandatory channel: the
 * Ranger has no flaps, so a fourth `ControlChannel` would force its data file to
 * declare a surface that is not there. The group is typed and optional, an
 * incomplete or inconsistent group is a load error that names its field and its
 * rule, and the group's own geometry is what every flap increment is derived
 * from — no coefficient of it is written into `lift` or `drag`.
 */
function pa18WithFlaps(patch: (flaps: Record<string, unknown>) => void): Aircraft {
  const raw = JSON.parse(TAILDRAGGER_RAW) as {
    control: { flaps: Record<string, unknown> };
  };
  patch(raw.control.flaps);
  return validateAircraft(raw);
}

/** The Ranger's payload with its tail hard point patched, for the load-error cases. */
function rangerWithTail(patch: (group: Record<string, unknown>) => void): Aircraft {
  const raw = JSON.parse(RAW) as { tailHardPoint: Record<string, unknown> };
  patch(raw.tailHardPoint);
  return validateAircraft(raw);
}

/**
 * The tail hard point is a second **optional capability**: the aft fuselage is a place the model
 * can hit the strip, and it is on one airframe only.
 *
 * The owner ruled it that way after the browser trial — «Solo el Ranger» — because the PA-18
 * already rests its tail on a tail wheel, and a hard point behind that wheel would be a second
 * contact on a point that is not the lowest thing back there. So absence means **no hard point**:
 * not a point at the CG, not a point at the tail wheel's station, and nothing the solver invents.
 *
 * The group is a point and its provenance and nothing else, because where the point is on a
 * *measured* airframe is one number and every consequence of it — the tail-touch pitch, the
 * clearance, the load — is arithmetic on that number in `ground.ts`. A file that also stored the
 * pitch it touches at would be storing the answer beside the question, which is what the derived
 * key guard in this file exists to refuse.
 */
describe('the tail hard point: an optional capability the core reads', () => {
  it('declares a sourced point behind the CG on the Ranger, and none on the PA-18', () => {
    const ranger = load();
    const point = ranger.tailHardPoint;
    expect(point, 'the Ranger must declare its tail hard point').toBeDefined();
    expect(['published', 'derived', 'estimated']).toContain(point?.provenance);
    if (point?.provenance === 'estimated') {
      expect((point.assumption ?? '').trim().length).toBeGreaterThan(0);
    }
    // A hard point is behind the CG (x negative with x forward) and inside the airframe's own
    // length: the aft fuselage, not the spinner and not a station off the aeroplane.
    expect(point?.offset.x).toBeLessThan(0);
    expect(Math.abs(point?.offset.x ?? Infinity)).toBeLessThanOrEqual(ranger.geometry.overallLength);
    expect(point?.offset.y).toBeCloseTo(0, 9);
    expect(Number.isFinite(point?.offset.z)).toBe(true);

    // «Solo el Ranger»: the Cub's tail already stands on its own wheel.
    expect(loadTaildragger().tailHardPoint).toBeUndefined();
  });

  it('reads the drawn tail tip as its assumption, and to be measured on the airframe', () => {
    const raw = JSON.parse(RAW) as { tailHardPoint: { provenance: string; assumption: string } };
    expect(raw.tailHardPoint.provenance).toBe('estimated');
    // The provenance chain ADR 0004 asks for: where the number came from today, and what would
    // replace it. The drawn tip is `src/render/geometry.ts`'s own tail cap; the test in
    // `tests/render/airframe.test.ts` is what keeps the two agreeing.
    expect(raw.tailHardPoint.assumption).toMatch(/render\/geometry\.ts/);
    expect(raw.tailHardPoint.assumption).toMatch(/measured on the (real )?airframe/i);
  });

  it('is optional: a payload without the group loads as an airframe with no hard point', () => {
    const raw = JSON.parse(RAW) as Record<string, unknown>;
    delete raw.tailHardPoint;
    expect(validateAircraft(raw).tailHardPoint).toBeUndefined();
  });

  it('stores a point and nothing derived from it', () => {
    // The same guard as the top-level one, applied to the optional group: the group may state
    // where the point is, never the contact geometry, the tail-touch pitch or a load.
    const raw = JSON.parse(RAW) as { tailHardPoint: Record<string, unknown> };
    expect(Object.keys(raw.tailHardPoint)).toContain('offset');
    for (const key of DERIVED_KEYS) {
      expect(Object.keys(raw.tailHardPoint), `derived key ${key} typed by hand`).not.toContain(key);
    }
    for (const key of ['contactOffsets', 'tailTouchPitchRad', 'restingPitchRad', 'loads']) {
      expect(Object.keys(raw.tailHardPoint)).not.toContain(key);
    }
  });

  it('rejects a hard point that is not a point behind the CG on this airframe', () => {
    expect(() => rangerWithTail((group) => { delete group.offset; })).toThrow(
      /tailHardPoint/i,
    );
    expect(() =>
      rangerWithTail((group) => { group.offset = { x: 0.1, y: 0, z: 0 }; }),
    ).toThrow(/tailHardPoint/i);
    expect(() =>
      rangerWithTail((group) => { group.offset = { x: -2, y: 0, z: 0 }; }),
    ).toThrow(/tailHardPoint/i);
    expect(() =>
      rangerWithTail((group) => { group.offset = { x: -0.6, y: Number.NaN, z: 0 }; }),
    ).toThrow(/tailHardPoint/i);
    expect(() => rangerWithTail((group) => { delete group.provenance; })).toThrow(/provenance/i);
    expect(() => rangerWithTail((group) => { delete group.assumption; })).toThrow(
      /assumption/i,
    );
  });
});

describe('the flap group: an optional capability the core reads', () => {
  it('loads the PA-18 flap group with its chord, span fraction and settings', () => {
    const aircraft = loadTaildragger();
    expect(hasFlaps(aircraft)).toBe(true);
    expect(aircraft.control.flaps?.controlSurfaceChordM).toBeCloseTo(0.07, 12);
    expect(aircraft.control.flaps?.spanwiseFraction).toBeCloseTo(0.6, 12);
    expect(aircraft.control.flaps?.settingsMm).toEqual({ takeoff: 20, landing: 40 });
  });

  it('is optional: the Ranger declares none and keeps exactly three channels', () => {
    const aircraft = load();
    expect(aircraft.control.flaps).toBeUndefined();
    expect(hasFlaps(aircraft)).toBe(false);
    // A fourth mandatory channel would force this airframe to declare a surface it
    // does not have, so `ControlChannel` stays the three moving surfaces.
    expect(Object.keys(deriveAll(aircraft).flownDeflectionRad)).toEqual([
      'aileron',
      'elevator',
      'rudder',
    ]);
    // And every flap accessor reads a clean wing off an airframe that has none.
    expect(maxFlapDeflectionMm(aircraft)).toBe(0);
    expect(flapChordFraction(aircraft)).toBe(0);
    expect(flapEffectiveness(aircraft)).toBe(0);
    expect(flapDeflectionRad(aircraft, 0)).toBe(0);
  });

  it('derives the flap deflection from its chord and the plate effectiveness', () => {
    const aircraft = loadTaildragger();
    // 40 mm over a 70 mm chord is 34.8499 degrees; 20 mm is 16.6015 degrees.
    expect(flapDeflectionRad(aircraft, 1)).toBeCloseTo(0.6082455789102096, 12);
    expect(flapDeflectionRad(aircraft, 0.5)).toBeCloseTo(0.28975170143604745, 12);
    // A closed flap is exactly zero angular deflection, not a small one.
    expect(flapDeflectionRad(aircraft, 0)).toBe(0);
    expect(flapChordFraction(aircraft)).toBeCloseTo(0.07 / (0.42 / 1.7), 12);
    // theta = arccos(2 c'/c - 1), tau = 1 - (theta - sin theta) / pi.
    expect(flapEffectiveness(aircraft)).toBeCloseTo(0.6442088890198013, 12);
  });

  it('exposes its settings as positions of the full throw', () => {
    const aircraft = loadTaildragger();
    expect(maxFlapDeflectionMm(aircraft)).toBe(40);
    expect(flapSettingPosition(aircraft, 'takeoff')).toBe(0.5);
    expect(flapSettingPosition(aircraft, 'landing')).toBe(1);
  });

  it('refuses a flap position on an airframe that declares no flaps', () => {
    const aircraft = load();
    expect(flapPosition(aircraft, 0)).toBe(0);
    expect(() => flapPosition(aircraft, 0.5)).toThrow(
      /control flaps position 0.5 was requested on an aircraft that declares no flaps/,
    );
    // A non-finite lever is not read as clean either, and that refusal comes
    // before the airframe is asked anything (the test below holds both aircraft).
    expect(() => flapPosition(aircraft, Number.NaN)).toThrow(
      /must be a finite number in 0\.\.1/,
    );
  });

  it('refuses a lever the core cannot place, instead of rounding it to clean', () => {
    // The same silent-quietness class as F2: a lever the core cannot place must be
    // named, never rounded to a clean wing. The refusal is at the one accessor
    // every flap reader goes through, so the deflection and the increments that
    // build on it cannot be handed a broken lever either.
    for (const aircraft of [load(), loadTaildragger()]) {
      for (const bad of [
        Number.NaN,
        Number.POSITIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
      ]) {
        expect(() => flapPosition(aircraft, bad)).toThrow(
          `control flaps position ${bad} must be a finite number in 0..1`,
        );
        expect(() => flapDeflectionRad(aircraft, bad)).toThrow(
          /must be a finite number in 0\.\.1/,
        );
      }
    }
    // A finite lever outside the travel still clamps: the refusal is about a
    // number that cannot be placed, not about one that is merely past the stop.
    const aircraft = loadTaildragger();
    expect(flapPosition(aircraft, 2)).toBe(1);
    expect(flapPosition(aircraft, -1)).toBe(0);
  });

  it('holds a flap position inside the group the airframe declares', () => {
    const aircraft = loadTaildragger();
    expect(flapPosition(aircraft, 0.25)).toBe(0.25);
    expect(flapPosition(aircraft, 2)).toBe(1);
    expect(flapPosition(aircraft, -1)).toBe(0);
  });

  it('rejects a flap chord that is not positive, or not inside the wing chord', () => {
    for (const bad of [0, -0.07]) {
      expect(() =>
        pa18WithFlaps((flaps) => {
          flaps.controlSurfaceChordM = bad;
        }),
      ).toThrow(/control flaps controlSurfaceChordM must be positive/);
    }
    // The mean chord is 0.247 m, which is the local chord at the flapped station
    // of a rectangular wing: a flap cannot be the whole chord.
    expect(() =>
      pa18WithFlaps((flaps) => {
        flaps.controlSurfaceChordM = 0.3;
      }),
    ).toThrow(/control flaps controlSurfaceChordM must be less than the wing's local chord/);
  });

  it('rejects a spanwise fraction outside (0, 1]', () => {
    for (const bad of [0, -0.2, 1.2, undefined]) {
      expect(() =>
        pa18WithFlaps((flaps) => {
          flaps.spanwiseFraction = bad;
        }),
      ).toThrow(/control flaps spanwiseFraction must be inside \(0, 1\]/);
    }
  });

  it('rejects a deflection outside (0, 90 degrees]', () => {
    for (const bad of [0, -10, undefined]) {
      expect(() =>
        pa18WithFlaps((flaps) => {
          flaps.settingsMm = { takeoff: bad, landing: 40 };
        }),
      ).toThrow(/control flaps setting "takeoff" throw must be positive/);
    }
    // 70 mm on a 70 mm chord is exactly 90 degrees, which is the closed end of
    // the interval; one millimetre past it is not an angle at all.
    expect(() =>
      pa18WithFlaps((flaps) => {
        flaps.settingsMm = { takeoff: 20, landing: 70 };
      }),
    ).not.toThrow();
    expect(() =>
      pa18WithFlaps((flaps) => {
        flaps.settingsMm = { takeoff: 20, landing: 80 };
      }),
    ).toThrow(/control flaps setting "landing" deflection must be inside \(0, 90\] degrees/);
  });

  it('rejects an unknown setting and an incomplete one', () => {
    expect(() =>
      pa18WithFlaps((flaps) => {
        flaps.settingsMm = { takeoff: 20, landing: 40, cruise: 10 };
      }),
    ).toThrow(/control flaps setting "cruise" is unknown/);

    expect(() =>
      pa18WithFlaps((flaps) => {
        flaps.settingsMm = { takeoff: 20 };
      }),
    ).toThrow(/control flaps settingsMm must declare the "landing" setting/);

    expect(() =>
      pa18WithFlaps((flaps) => {
        delete flaps.settingsMm;
      }),
    ).toThrow(/control flaps settingsMm must declare the "takeoff" setting/);

    // The sub-group keeps the same provenance convention as every other group.
    expect(() =>
      pa18WithFlaps((flaps) => {
        delete flaps.provenance;
      }),
    ).toThrow(/control flaps group has an invalid or missing provenance/);
  });

  it('states that the channel is read now, and keeps its placeholder labels', () => {
    const raw = JSON.parse(TAILDRAGGER_RAW) as {
      notes: string;
      control: {
        flaps: { provenance: string; assumption: string } & Record<string, unknown>;
      };
      lift: { assumption: string };
    };
    expect(raw.control.flaps.provenance).toBe('estimated');
    expect(raw.control.flaps.assumption).toMatch(/PLACEHOLDER/);
    expect(raw.control.flaps.assumption).toMatch(/F2 closed/);
    expect(raw.control.flaps.assumption).toMatch(/read/);
    // The lift curve is still the clean wing: the flap increment is derived from
    // this group, not folded into the file's own coefficients.
    expect(raw.lift.assumption).not.toMatch(/does not exist yet/);
    expect(raw.notes).not.toMatch(/accessors do not read/);
    // And no tunable was added to make the increments look right: chord, span
    // fraction and the settings, and nothing else.
    expect(Object.keys(raw.control.flaps).sort()).toEqual([
      'assumption',
      'controlSurfaceChordM',
      'provenance',
      'settingsMm',
      'spanwiseFraction',
    ]);
  });

  it('is not a gate on an airframe that has no flaps at all', () => {
    // The Ranger's `control` group carries no `flaps` key, and nothing here added
    // one: the capability is declared by the data, never by the schema.
    const raw = JSON.parse(RAW) as { control: Record<string, unknown> };
    expect(raw.control.flaps).toBeUndefined();
  });
});

/**
 * The lever the readers hand the accessor, and why the new refusal cannot fire in
 * normal flight.
 *
 * `src/app/readings.ts`, `src/app/hud.ts`, `tools/demo/hud.ts` and
 * `tools/demo/smoke.ts` all reach `flapPosition` with a pilot's lever — the
 * `readings.controls.flap` the two HUDs read, or a stop their own pilot took off
 * the airframe. A refusal on a non-finite lever is only honest if those paths
 * never produce one, so each is asserted here rather than assumed: both pilots
 * produce a finite lever at every stop of both airframes, and both HUDs render a
 * flaps-down frame without throwing.
 */
describe('the lever the readers hand the flap accessor', () => {
  it('is finite at every stop of both pilots, on both airframes', () => {
    for (const aircraft of [load(), loadTaildragger()]) {
      const appPilot = new AppPilot(aircraft);
      const demoPilot = new DemoPilot(aircraft);
      // Four presses walk every stop and come back round to clean, on either
      // airframe's lever: one stop on the Ranger, three on the PA-18.
      for (let press = 0; press < 4; press += 1) {
        // The browser springs nothing back but drops a repeated key, so each step
        // of the ratchet is a press and a release; the terminal has no release.
        appPilot.press('KeyF');
        appPilot.release('KeyF');
        demoPilot.apply({ kind: 'flap' });
        const appLever = appPilot.controls().flap;
        const demoLever = demoPilot.controls().flap;
        expect(Number.isFinite(appLever as number), `app lever ${appLever}`).toBe(true);
        expect(Number.isFinite(demoLever as number), `demo lever ${demoLever}`).toBe(
          true,
        );
        // The two edges carry the same lever, because both read their stops off
        // the airframe they were handed.
        expect(appLever).toBe(demoLever);
      }
      appPilot.centre();
      demoPilot.centre();
      expect(appPilot.controls().flap).toBe(0);
      expect(demoPilot.controls().flap).toBe(0);
    }
  });

  it('is finite in a flaps-down flight, and both HUDs render the frame', () => {
    const aircraft = loadTaildragger();
    const lever = flapPosition(aircraft, 1);

    const appFlight = new AppFlight(false, aircraft);
    appFlight.controls = { ...NEUTRAL_CONTROLS, flap: lever };
    appFlight.stepOnce();
    const appReadings = appFlight.readings();
    expect(Number.isFinite(appReadings.controls.flap as number)).toBe(true);
    const flapRow = hudRows(appReadings, 'chase', aircraft).find(
      (row) => row.label === 'Flaps',
    );
    // The row is the setting the airframe's own data names, at the deflection its
    // own chord and throw give: the reader that clamps went through the refusal.
    expect(flapRow?.value).toMatch(/^landing/);

    const demoFlight = new DemoFlight(false, aircraft);
    demoFlight.controls = { ...NEUTRAL_CONTROLS, flap: lever };
    demoFlight.stepOnce();
    const demoReadings = demoFlight.readings();
    expect(Number.isFinite(demoReadings.controls.flap as number)).toBe(true);
    expect(renderScreen(demoFlight, false)).toMatch(/FLAPS landing/);

    // The scripted smoke run holds whatever lever it is given, and its only caller
    // leaves it at the default: a finite clean position.
    const scripted = scriptedControls(demoReadings);
    expect(Number.isFinite(scripted.flap as number)).toBe(true);
    expect(scripted.flap).toBe(0);
  });
});

/**
 * The registry: the one place that lists the aircraft the project can fly.
 *
 * The owner picks which model he flies (S6), so the airframe has to be a value the
 * simulation, the renderer and both edges of the app are handed, not the
 * module-level constant every one of them read before. The registry is keyed by a
 * stable id, loads each file through `validateAircraft` — the loader the app
 * already uses — and refuses a file that fails instead of skipping it: a selector
 * that silently offered one model fewer would be a lie about what can be flown.
 */
describe('the aircraft registry', () => {
  it('lists both airframes by a stable id, loaded through the loader the app uses', () => {
    expect(AIRCRAFT_REGISTRY.map((entry) => entry.id)).toEqual([
      'ranger-v2-1220',
      'pa18-super-cub-1700',
    ]);
    // Each entry is the validated, frozen object the loader produces from that
    // file: the registry carries no second copy of any number.
    const ranger = aircraftById('ranger-v2-1220');
    expect(ranger.aircraft).toEqual(load());
    expect(Object.isFrozen(ranger.aircraft)).toBe(true);
    expect(ranger.aircraft.gear.layout).toBe('tricycle');
    const pa18 = aircraftById('pa18-super-cub-1700');
    expect(pa18.aircraft).toEqual(loadTaildragger());
    expect(pa18.aircraft.gear.layout).toBe('taildragger');
  });

  it('refuses an aircraft id nobody registered, and says which ones it has', () => {
    expect(() => aircraftById('pa18-super-cub-1800')).toThrow(
      /unknown aircraft id "pa18-super-cub-1800"/,
    );
    expect(() => aircraftById('pa18-super-cub-1800')).toThrow(
      /ranger-v2-1220, pa18-super-cub-1700/,
    );
  });

  it('fails loudly on a file that does not validate, instead of skipping the entry', () => {
    expect(() =>
      loadRegistry([{ id: 'broken', label: 'Broken', payload: {} }]),
    ).toThrow(/invalid aircraft parameters: missing group "geometry"/);
  });

  it('walks to the next airframe and back round the registry, for the selector key', () => {
    const ranger = aircraftById('ranger-v2-1220');
    const pa18 = nextAircraft(ranger);
    expect(pa18.id).toBe('pa18-super-cub-1700');
    expect(nextAircraft(pa18).id).toBe('ranger-v2-1220');
  });

  it('names the airframe in words, and falls back to its own name when it is not one of ours', () => {
    expect(aircraftLabel(aircraftById('ranger-v2-1220').aircraft)).toBe('Ranger V2 1220');
    expect(aircraftLabel(aircraftById('pa18-super-cub-1700').aircraft)).toBe(
      'PA-18 Super Cub 1700',
    );
    // A copy re-validated by a test or a scenario is recognised by the name it
    // carries, so an owner-read label does not depend on object identity.
    expect(aircraftLabel(load())).toBe('Ranger V2 1220');
    // An airframe from nowhere keeps its own name rather than inventing one.
    const stranger = { ...load(), name: 'hand-built test airframe' };
    expect(aircraftLabel(stranger)).toBe('hand-built test airframe');
  });

  it('names the airframe whose shapes the renderer draws, and it is still the Ranger', () => {
    // `src/render/geometry.ts` draws one set of shapes — the Ranger's — whatever
    // airframe it is handed, until T4 builds the Cub from its three-view. The
    // viewer says so on the HUD, and the fact it says comes from here.
    expect(shapesSource().id).toBe('ranger-v2-1220');
    expect(shapesSource().label).toBe('Ranger V2 1220');
  });
});

/**
 * The wheels an airframe has, which every reader has to ask it for.
 *
 * L3 generalised the gear to two layouts; this is the half the app was still
 * missing. `readings.ts` walked the tricycle's three ids, so a taildragger's own
 * wheel was never read and its height above the strip came out `NaN`. The reading
 * side of that regression is pinned in `tests/render/readings.test.ts`; the
 * accessor every reader asks is pinned here.
 */
describe('the wheels an airframe actually has', () => {
  it('gives the tricycle a nose wheel and the taildragger a tail wheel', () => {
    expect(wheelIds(load())).toEqual(['mainLeft', 'mainRight', 'nose']);
    expect(wheelIds(loadTaildragger())).toEqual(['mainLeft', 'mainRight', 'tail']);
  });
});

/**
 * The tail the owner's **three-view** measures.
 *
 * `L14` of `odd/tasks/pa18-super-cub.md` records the ruling this suite pins. Two of the owner's
 * drawings carry the tail, and they disagree: `Reference/Super_Cub.dwg` — an AutoCAD AC1014
 * structure-and-parts layout with no dimension text at all (one MTEXT, a title block whose SCALE is
 * the placeholder `1:1`, not one DIMENSION entity) — measures the stabiliser at 0.432 m of span and
 * 0.0402 m² of area and the fin at 0.031 m², as a 65 % fill of outlined boxes; and
 * `Reference/piper_pa_18_super_cub.jpg` is a genuine three-view, traced into
 * `tools/fit/pa18-reference.json`. **The three-view governs**: it draws the outline, an outline is
 * what an area is, and a box fill that dimensions nothing does not. So the DWG's three figures are
 * history, and the numbers below are the traced outlines' own areas carried onto FMS's published
 * span and length. The three published figures beside them are still published.
 *
 * The trace's own measures: the top view is scaled by the published span (560.59 px/m) and its
 * longitudinal stations carried onto the published length by 1.0338 (that view draws the aircraft
 * 1.0988 m long against 1.136 m); the side view is scaled by the published length (596.83 px/m).
 */
describe("the tail the owner's three-view measures", () => {
  const drawing = () =>
    JSON.parse(TAILDRAGGER_RAW) as {
      geometry: {
        provenance?: string;
        assumption?: string;
        wingspan: number;
        wingArea: number;
        overallLength: number;
        horizontalTailSpan: number;
        horizontalTailArea: number;
        verticalTailArea: number;
      };
    };

  it('carries the tail at the proportion the traced outline draws', () => {
    const { geometry } = drawing();
    // The stabiliser spans 2 x 0.22833 m of the top view's 1.700 m: 0.2686 of the span.
    expect(geometry.horizontalTailSpan / geometry.wingspan).toBeCloseTo(0.268647, 5);
    // Its planform encloses 0.067998 m² of the 0.420 m² wing, carried onto the published length.
    expect(geometry.horizontalTailArea / geometry.wingArea).toBeCloseTo(0.067998 / 0.42, 6);
    // ...and the metres that follows from the published 1.700 m span and 0.420 m².
    expect(geometry.horizontalTailSpan).toBeCloseTo(0.4567, 4);
    expect(geometry.horizontalTailArea).toBeCloseTo(0.067998, 5);
    expect(geometry.verticalTailArea).toBeCloseTo(0.022344, 5);
    // The span and the area are one planform, not two numbers: 0.1489 m of mean chord, over the
    // 0.4567 m span, is the stabiliser's aspect ratio of 3.07 — a number the DWG's box fill put at
    // 4.65 and the tail lift slope's 3.5 was solved near.
    const tailChord = geometry.horizontalTailArea / geometry.horizontalTailSpan;
    expect(tailChord).toBeCloseTo(0.1489, 4);
    expect(geometry.horizontalTailSpan / tailChord).toBeCloseTo(3.07, 2);
    // The fin's own outline: 0.022344 m² over its 0.1534 m height is a 0.1456 m mean chord.
    expect(geometry.verticalTailArea / 0.1534).toBeCloseTo(0.1456, 3);
  });

  it('keeps the three published figures exactly as FMS publishes them', () => {
    const { geometry } = drawing();
    expect(geometry.wingspan).toBeCloseTo(1.7, 12);
    expect(geometry.wingArea).toBeCloseTo(0.42, 12);
    expect(geometry.overallLength).toBeCloseTo(1.136, 12);
  });

  it('labels the mixed group with its weakest member and says which three are published', () => {
    const { geometry } = drawing();
    // F1: `Geometry` carries one provenance for six numbers, three of them
    // published and three of them not, so the group takes the conservative label —
    // and then has to say so, and name what came from where.
    expect(geometry.provenance).toBe('estimated');
    const assumption = geometry.assumption ?? '';
    // The source that governs, and the one it superseded, both by name.
    expect(assumption).toMatch(/piper_pa_18_super_cub\.jpg/);
    expect(assumption).toMatch(/pa18-reference\.json/);
    expect(assumption).toMatch(/Super_Cub\.dwg/);
    expect(assumption).toMatch(/AC1014/);
    // The ruling, in the file itself: the three-view governs because the DWG dimensions nothing.
    expect(assumption).toMatch(/SUPERSEDES/);
    expect(assumption).toMatch(/no dimension/i);
    // Both drawings' figures, old beside new, so the supersession is auditable rather than claimed.
    expect(assumption).toMatch(/0\.432/);
    expect(assumption).toMatch(/0\.0402/);
    expect(assumption).toMatch(/0\.031/);
    expect(assumption).toMatch(/0\.4567/);
    expect(assumption).toMatch(/0\.067998/);
    expect(assumption).toMatch(/0\.022344/);
    // The three-view's own calibration, by value: one published figure per view and the carry
    // between them.
    expect(assumption).toMatch(/596\.83/);
    expect(assumption).toMatch(/560\.59/);
    expect(assumption).toMatch(/1\.0338/);
    // ...and the three published figures it is mixed with.
    expect(assumption).toMatch(/1\.700/);
    expect(assumption).toMatch(/0\.420/);
    expect(assumption).toMatch(/1\.136/);
  });

  it('states an assumption for every group it labels estimated', () => {
    const raw = JSON.parse(TAILDRAGGER_RAW) as Record<
      string,
      { provenance?: string; assumption?: string } | undefined
    >;
    for (const group of GROUPS) {
      const value = raw[group];
      expect(value, `missing group ${group}`).toBeDefined();
      expect(['published', 'derived', 'estimated'], `bad provenance in ${group}`).toContain(
        value?.provenance,
      );
      if (value?.provenance === 'estimated') {
        expect((value.assumption ?? '').trim().length, `no assumption for ${group}`).toBeGreaterThan(
          0,
        );
      }
    }
  });

  it('still passes the loader with the drawing on it', () => {
    expect(() => validateAircraft(JSON.parse(TAILDRAGGER_RAW))).not.toThrow();
    const aircraft = loadTaildragger();
    // The loader carries the measured figures through unchanged: no normalisation
    // rewrites the tail behind the file.
    expect(aircraft.geometry.horizontalTailSpan).toBe(drawing().geometry.horizontalTailSpan);
    expect(aircraft.geometry.horizontalTailArea).toBe(drawing().geometry.horizontalTailArea);
    expect(aircraft.geometry.verticalTailArea).toBe(drawing().geometry.verticalTailArea);
  });
});

/**
 * The stop list the lever steps through has to rise (R4-FLAP-ORDER).
 *
 * Both ratchets — `src/app/input.ts` and `tools/demo/input.ts` — step the flap
 * lever by taking the first stop above the one they are on. That is only correct
 * while the list ascends, and nothing guaranteed it: the loader accepted any
 * positive throw per setting, so a file with takeoff above landing produced
 * `[0, 1, 0.5]` and the lever jumped to the longest stop and back to clean,
 * silently never reaching the shorter setting the aircraft declares.
 *
 * The guarantee belongs at the loader, not in the two ratchets. `FLAP_SETTINGS`
 * is the declared order and a group whose throws do not strictly rise through it
 * is refused by name. A sort here would hide a data file that lies; equal throws
 * are refused too, because two settings at one angle are one setting pretending
 * to be two and the ratchet would stop twice on the same deflection.
 */
describe('the flap settings rise in the declared order', () => {
  /**
   * One press per stop: clean, then every declared setting in the declared order,
   * then back to clean. Read off `controls()`, the lever the core is handed, on
   * both public pilots rather than on the ratchet helpers.
   */
  function walkFlaps(aircraft: Aircraft): { app: number[]; demo: number[] } {
    const stopCount = FLAP_SETTINGS.length + 1;
    const appPilot = new AppPilot(aircraft);
    const app: number[] = [appPilot.controls().flap ?? 0];
    const demoPilot = new DemoPilot(aircraft);
    const demo: number[] = [demoPilot.controls().flap ?? 0];
    for (let press = 0; press < stopCount; press += 1) {
      // The browser springs nothing back but drops a repeated key, so a ratchet
      // step is a press and a release; the terminal has no release.
      appPilot.press('KeyF');
      appPilot.release('KeyF');
      app.push(appPilot.controls().flap ?? 0);
      demoPilot.apply({ kind: 'flap' });
      demo.push(demoPilot.controls().flap ?? 0);
    }
    return { app, demo };
  }

  function expectEveryStopReached(
    aircraft: Aircraft,
    seen: readonly number[],
    label: string,
  ): void {
    const stops = [0, ...FLAP_SETTINGS.map((setting) => flapSettingPosition(aircraft, setting))];
    // Clean, then each setting in the declared order, then clean again.
    expect(seen, label).toEqual([...stops, 0]);
    for (const setting of FLAP_SETTINGS) {
      expect(seen, `${label} never reached ${setting}`).toContain(
        flapSettingPosition(aircraft, setting),
      );
    }
  }

  it('loads the PA-18 file, whose throws rise from takeoff to landing', () => {
    expect(() => validateAircraft(JSON.parse(TAILDRAGGER_RAW))).not.toThrow();
    const aircraft = loadTaildragger();
    const throws = FLAP_SETTINGS.map(
      (setting) => aircraft.control.flaps?.settingsMm[setting],
    );
    expect(throws).toEqual([20, 40]);
    // Strictly ascending in the declared order, which is what makes the lever's
    // own stops ascend too.
    expect(flapSettingPosition(aircraft, 'takeoff')).toBe(0.5);
    expect(flapSettingPosition(aircraft, 'landing')).toBe(1);
  });

  it('steps both pilots through every declared PA-18 stop and back to clean', () => {
    const aircraft = loadTaildragger();
    const { app, demo } = walkFlaps(aircraft);
    // Clean, takeoff, landing, clean — no stop skipped, none out of order.
    expectEveryStopReached(aircraft, app, 'the browser pilot');
    expectEveryStopReached(aircraft, demo, 'the terminal pilot');
  });

  it('steps both pilots through an artificial stop list that is correctly ordered', () => {
    // A group nobody flies, so the assertion is not the shipped numbers: 12 mm of
    // takeoff over a 36 mm landing are a third and the whole of the lever. It is
    // ordered, so it loads and the lever steps both stops.
    const aircraft = pa18WithFlaps((flaps) => {
      flaps.settingsMm = { takeoff: 12, landing: 36 };
    });
    expect(maxFlapDeflectionMm(aircraft)).toBe(36);
    expect(flapSettingPosition(aircraft, 'takeoff')).toBeCloseTo(1 / 3, 12);
    expect(flapSettingPosition(aircraft, 'landing')).toBe(1);
    const { app, demo } = walkFlaps(aircraft);
    expectEveryStopReached(aircraft, app, 'the browser pilot');
    expectEveryStopReached(aircraft, demo, 'the terminal pilot');
  });

  it('refuses a flap group whose takeoff throw is above its landing throw', () => {
    // The defect itself, refused at the loader: this file would give the lever
    // the stop list `[0, 1, 0.4]`, which jumps to the longest stop and back to
    // clean without ever stopping on the landing setting.
    expect(() =>
      pa18WithFlaps((flaps) => {
        flaps.settingsMm = { takeoff: 60, landing: 40 };
      }),
    ).toThrow(
      'control flaps setting "takeoff" throw 60 mm must be shorter than the "landing" throw 40 mm',
    );
    // The message names the order it enforces, so the direction is not a guess.
    expect(() =>
      pa18WithFlaps((flaps) => {
        flaps.settingsMm = { takeoff: 60, landing: 40 };
      }),
    ).toThrow(/must rise in the declared order \(takeoff, landing\)/);
  });

  it('refuses two settings declared at the same throw', () => {
    // Equal throws are one setting pretending to be two: the lever would stop
    // twice on the same deflection, so they are refused as well as descending
    // ones. The message still names both settings and which way the order runs.
    for (const same of [20, 40]) {
      expect(() =>
        pa18WithFlaps((flaps) => {
          flaps.settingsMm = { takeoff: same, landing: same };
        }),
      ).toThrow(
        `control flaps setting "takeoff" throw ${same} mm must be shorter than the "landing" throw ${same} mm`,
      );
    }
  });
});
