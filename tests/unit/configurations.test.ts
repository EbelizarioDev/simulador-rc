import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
  aspectRatio,
  deriveAll,
  gearStations,
  inertiaTensor,
  stallSpeed,
  steeringSign,
  validateAircraft,
  wheelIds,
  wheelbase,
  wingLoading,
  type Aircraft,
} from '../../src/core/aircraft';
import { restingPitchRad, staticWheelLoads } from '../../src/core/ground';
import { thrustForce, thrustResponseRate } from '../../src/core/forces';
import {
  AXES,
  CONFIGURATIONS,
  CONFIGURATION_ENTRIES,
  DEFAULT_CONFIGURATION,
  DEFAULT_CONFIGURATION_ID,
  aircraftForConfiguration,
  configurationById,
  configurationEntry,
  CREATABLE_PATHS,
  damageThresholdProxyForConfiguration,
  derivedValuesForConfiguration,
  loadConfigurations,
} from '../../src/data/config';
import { AIRCRAFT_REGISTRY } from '../../src/data/aircraft/registry';
import { controls, fly, groundedState, STEPS_PER_SECOND } from '../scenario/harness';

const RAW = {
  structure: readFileSync(
    new URL('../../src/data/config/structure.json', import.meta.url),
    'utf8',
  ),
  power: readFileSync(new URL('../../src/data/config/power.json', import.meta.url), 'utf8'),
  gear: readFileSync(new URL('../../src/data/config/gear.json', import.meta.url), 'utf8'),
};

const BASE_RAW = readFileSync(
  new URL('../../src/data/aircraft/ranger-v2-1220.json', import.meta.url),
  'utf8',
);

const PA18_RAW = readFileSync(
  new URL('../../src/data/aircraft/pa18-super-cub-1700.json', import.meta.url),
  'utf8',
);

/** The owner's airframe as its own file validates it: the base every delta lands on. */
function baseAircraft(): Aircraft {
  return validateAircraft(JSON.parse(BASE_RAW));
}

/**
 * One axis file, mutable, for the refusal cases.
 *
 * The shipped data is the default; a test patches one field of one delta and
 * hands the mutated axis back to the loader, so every refusal below is the
 * loader's own rule firing on a file shaped exactly like a real one.
 */
type MutableAxis = {
  axis: string;
  label: string;
  question: string;
  note?: string;
  items: MutableItem[];
};

type MutableItem = {
  id: string;
  label: string;
  summary: string;
  assumption?: string;
  deltas: MutableDelta[];
  damageThresholdProxy?: {
    value: number;
    rationale: string;
    provisional?: boolean;
    basis?: string;
  };
  unmodelled?: { what: string; why: string }[];
};

type MutableDelta = {
  path: string;
  op: string;
  value?: unknown;
  create?: boolean;
  rationale?: string;
  provisional?: boolean;
  basis?: string;
};

function axisRaw(name: 'structure' | 'power' | 'gear'): MutableAxis {
  return JSON.parse(RAW[name]) as MutableAxis;
}

function itemOf(axis: MutableAxis, id: string): MutableItem {
  const item = axis.items.find((candidate) => candidate.id === id);
  if (item === undefined) {
    throw new Error(`test fixture has no item "${id}" in axis "${axis.axis}"`);
  }
  return item;
}

function deltaOf(axis: MutableAxis, itemId: string, path: string): MutableDelta {
  const delta = itemOf(axis, itemId).deltas.find((candidate) => candidate.path === path);
  if (delta === undefined) {
    throw new Error(`test fixture has no delta "${path}" on "${axis.axis}/${itemId}"`);
  }
  return delta;
}

/** Load all three axis files through the public loader, with a patch applied first. */
function loadWith(
  patch: (axes: { structure: MutableAxis; power: MutableAxis; gear: MutableAxis }) => void,
) {
  const axes = {
    structure: axisRaw('structure'),
    power: axisRaw('power'),
    gear: axisRaw('gear'),
  };
  patch(axes);
  return loadConfigurations([axes.structure, axes.power, axes.gear], JSON.parse(BASE_RAW));
}

const DEFAULTS = { structure: 'foam', power: 'electric', gear: 'tricycle' } as const;

/**
 * The eight flights a configuration has to be distinguishable in, for the frozen
 * default: it IS the base airframe, so it is the base airframe's own trajectory.
 */
const TAKEOFF_STICK = () => controls({ throttle: 1, elevator: 0.5 });
const TAKEOFF_SECONDS = 5;

/** The derived quantities the contract publishes, and nothing else. */
const PUBLISHED_DERIVED = ['aspectRatio', 'inertia', 'stallSpeed', 'wingLoading'];

/**
 * The eight configurations are **generated** from three axis files (S2).
 *
 * `docs/plan.md` §3.2 declares three free axes with two items each and says the
 * eight combinations are generated, not authored; the default (foam / electric /
 * tricycle) is a named constant because grading depends on it. So the properties
 * that matter are the shape of the generated set — eight, no more, unique stable
 * ids, one named default — and not a hand-written list of eight aircraft.
 */
describe('the eight configurations are generated, not authored', () => {
  it('lists the three axes in the order the default is named in', () => {
    // The default reads "foam / electric / tricycle", so that is the order the axes
    // are enumerated in: the id and the label are the selection, in plan order.
    expect(AXES.map((axis) => axis.id)).toEqual(['structure', 'power', 'gear']);
    expect(AXES.map((axis) => axis.items.map((item) => item.id))).toEqual([
      ['foam', 'balsa'],
      ['electric', 'nitro'],
      ['tricycle', 'conventional'],
    ]);
    for (const axis of AXES) {
      expect(axis.label.length).toBeGreaterThan(0);
      expect(axis.question.length).toBeGreaterThan(0);
    }
  });

  it('generates the eight combinations of the three axes and no more', () => {
    const expected: string[] = [];
    for (const structure of ['foam', 'balsa']) {
      for (const power of ['electric', 'nitro']) {
        for (const gear of ['tricycle', 'conventional']) {
          expected.push(`${structure}-${power}-${gear}`);
        }
      }
    }
    expect(CONFIGURATIONS).toHaveLength(8);
    expect(CONFIGURATIONS.map((configuration) => configuration.id)).toEqual(expected);
    // Every combination is present exactly once: the id is the selection, so a
    // duplicate would be two configurations pretending to be one.
    expect(new Set(CONFIGURATIONS.map((configuration) => configuration.id)).size).toBe(8);
    expect(CONFIGURATIONS.map((configuration) => configuration.selection)).toEqual(
      expected.map((id) => {
        const [structure, power, gear] = id.split('-') as [string, string, string];
        return { structure, power, gear };
      }),
    );
  });

  it('gives every configuration a human-readable label built from its items', () => {
    for (const configuration of CONFIGURATIONS) {
      const labels = (['structure', 'power', 'gear'] as const).map((axis) => {
        const value = configuration.selection[axis];
        const label = AXES.find((candidate) => candidate.id === axis)?.items.find(
          (item) => item.id === value,
        )?.label;
        return label;
      });
      expect(configuration.label).toBe(labels.join(' / '));
    }
    expect(CONFIGURATIONS.map((configuration) => configuration.label)).toEqual([
      'Foam / Electric / Tricycle',
      'Foam / Electric / Conventional',
      'Foam / Nitro / Tricycle',
      'Foam / Nitro / Conventional',
      'Balsa / Electric / Tricycle',
      'Balsa / Electric / Conventional',
      'Balsa / Nitro / Tricycle',
      'Balsa / Nitro / Conventional',
    ]);
  });

  it('names the default configuration as foam / electric / tricycle', () => {
    expect(DEFAULT_CONFIGURATION_ID).toBe('foam-electric-tricycle');
    expect(DEFAULT_CONFIGURATION.selection).toEqual(DEFAULTS);
    expect(DEFAULT_CONFIGURATION.id).toBe(DEFAULT_CONFIGURATION_ID);
    // The named constant is one of the generated configurations, not a ninth one
    // kept in step by hand: identity, so a selector can compare the objects.
    expect(CONFIGURATIONS).toContain(DEFAULT_CONFIGURATION);
    expect(configurationById(DEFAULT_CONFIGURATION_ID)).toBe(DEFAULT_CONFIGURATION);
  });

  it('refuses an id nobody generated, and says which ones exist', () => {
    expect(() => configurationById('balsa-nitro-taildragger')).toThrow(
      'unknown configuration id "balsa-nitro-taildragger"',
    );
    expect(() => configurationById('balsa-nitro-taildragger')).toThrow(
      /foam-electric-tricycle, foam-electric-conventional, /,
    );
  });

  it('builds and validates all eight airframes once, at load', () => {
    expect(CONFIGURATION_ENTRIES).toHaveLength(8);
    for (const entry of CONFIGURATION_ENTRIES) {
      // Handed out by identity, so a scenario and a HUD fly the same frozen object.
      expect(configurationEntry(entry.configuration.id)).toBe(entry);
      expect(aircraftForConfiguration(entry.configuration)).toBe(entry.aircraft);
      expect(Object.isFrozen(entry.aircraft)).toBe(true);
      expect(entry.aircraft.name).toBe(baseAircraft().name);
      // The validated Aircraft carries the core's own groups and no derived key.
      expect(Object.keys(entry.aircraft)).toEqual(Object.keys(baseAircraft()));
    }
  });
});

/**
 * The default configuration **is** the base trainer (S2, ADR-0004).
 *
 * ADR-0004: "the default configuration used for grading is exactly this airframe
 * (foam, electric, tricycle), so the aircraft that grades lessons is the aircraft
 * the owner can compare against." That only holds if the three default items
 * contribute no delta at all and the layered payload comes back as the Ranger's
 * own airframe — same parameters, same derived values, same trajectory.
 */
describe('the default configuration is the base trainer, bit for bit', () => {
  it('builds into exactly the airframe the Ranger file validates to', () => {
    const configured = aircraftForConfiguration(DEFAULT_CONFIGURATION);
    expect(configured).toEqual(baseAircraft());
    expect(deriveAll(configured)).toEqual(deriveAll(baseAircraft()));
  });

  it('flies the same trajectory as the base trainer, step for step', () => {
    const base = baseAircraft();
    const configured = aircraftForConfiguration(DEFAULT_CONFIGURATION);
    const baseFlight = fly(
      base,
      groundedState(base, 0, 1),
      TAKEOFF_STICK,
      TAKEOFF_SECONDS,
    );
    const configuredFlight = fly(
      configured,
      groundedState(configured, 0, 1),
      TAKEOFF_STICK,
      TAKEOFF_SECONDS,
    );
    // `toEqual` on the whole state, not a tolerance: the same parameters produce
    // the same arithmetic, so any difference would be a delta that leaked in.
    expect(configuredFlight).toEqual(baseFlight);
    expect(Math.round(TAKEOFF_SECONDS * STEPS_PER_SECOND)).toBeGreaterThan(0);
  });

  it('does not touch the base payload, however many configurations are built', () => {
    const payload = JSON.parse(BASE_RAW) as Record<string, unknown>;
    const before = JSON.stringify(payload);
    const model = loadConfigurations(
      [axisRaw('structure'), axisRaw('power'), axisRaw('gear')],
      payload,
    );
    expect(model.entries).toHaveLength(8);
    expect(JSON.stringify(payload)).toBe(before);
  });

  it('keeps the two real aircraft exactly as their own files validate', () => {
    expect(AIRCRAFT_REGISTRY.map((entry) => entry.id)).toEqual([
      'ranger-v2-1220',
      'pa18-super-cub-1700',
    ]);
    const [ranger, pa18] = AIRCRAFT_REGISTRY;
    expect(ranger?.aircraft).toEqual(validateAircraft(JSON.parse(BASE_RAW)));
    expect(pa18?.aircraft).toEqual(validateAircraft(JSON.parse(PA18_RAW)));
    // And the base trainer's own numbers are the ones the calibration document
    // pins, so a delta layer that rewrote them would fail here as well.
    const base = baseAircraft();
    expect(base.mass.allUpMass).toBeCloseTo(1.09, 12);
    expect(base.drag.cd0).toBeCloseTo(0.04, 12);
    expect(base.gear.layout).toBe('tricycle');
    expect(base.gear.mainWheelArmBehindCg).toBeCloseTo(0.023, 12);
    expect(base.gear.noseWheelArmAheadOfCg).toBeCloseTo(0.12, 12);
  });
});

/**
 * Each axis item contributes **deltas**, never a separate aircraft (S3).
 *
 * So the test is not "the file says balsa" but "the built airframe's own
 * parameters, stations and derivations moved": conventional gear changes the
 * layout, the stations, which wheel steers and which way the pedal yaws the nose;
 * nitro changes the thrust response the core integrates; balsa changes the mass
 * distribution and the zero-lift drag.
 */
describe('each axis’s deltas reach the built airframe', () => {
  it('moves the gear from a nose wheel to a tail wheel, through the core’s own layout', () => {
    const conventional = aircraftForConfiguration(
      configurationById('foam-electric-conventional'),
    );
    expect(conventional.gear.layout).toBe('taildragger');
    // The stations are the core's `taildragger` pair, written under their own names.
    expect(conventional.gear.mainWheelArmAheadOfCg).toBeCloseTo(0.075, 12);
    expect(conventional.gear.tailWheelArmBehindCg).toBeCloseTo(0.567, 12);
    expect(conventional.gear.tailWheelRadius).toBeCloseTo(0.02, 12);
    expect(conventional.gear.tailWheelAxleHeightBelowCg).toBeCloseTo(0.032, 12);
    // The tricycle's names are absent, not negative: the loader refuses a file
    // that carries the other layout's station, so the deltas remove them.
    expect(Number.isNaN(conventional.gear.mainWheelArmBehindCg)).toBe(true);
    expect(Number.isNaN(conventional.gear.noseWheelArmAheadOfCg)).toBe(true);
    // The measured nose gear unit belonged to the nose wheel and is gone with it.
    expect(
      (conventional.gear as unknown as Record<string, unknown>).noseGearBox,
    ).toBeUndefined();

    // Ground handling follows the station, not a stored convention: the third
    // wheel is at the back, so the pedal linkage reverses to keep a right pedal a
    // right turn, and the tail wheel is the one that steers.
    expect(wheelIds(conventional)).toEqual(['mainLeft', 'mainRight', 'tail']);
    expect(steeringSign(conventional)).toBe(-1);
    expect(gearStations(conventional)[0]?.armX).toBeGreaterThan(0);
    expect(wheelbase(conventional)).toBeCloseTo(0.642, 12);
    // A conventional gear stands nose-up on its short tail leg, and the load it
    // carries is the arms' arithmetic: ~14 % of the weight, where a tricycle
    // carries it on the nose ahead of the mains.
    const degrees = (restingPitchRad(conventional) * 180) / Math.PI;
    expect(degrees).toBeGreaterThan(5);
    expect(degrees).toBeLessThan(12);
    const loads = staticWheelLoads(conventional);
    const total = loads.mainLeft + loads.mainRight + loads.tail;
    expect(loads.tail / total).toBeGreaterThan(0.1);
    expect(loads.tail / total).toBeLessThan(0.18);

    // ...and the tricycle item leaves the base gear exactly where the file has it.
    const tricycle = aircraftForConfiguration(DEFAULT_CONFIGURATION);
    expect(tricycle.gear.layout).toBe('tricycle');
    expect(tricycle.gear.mainWheelArmBehindCg).toBeCloseTo(0.023, 12);
    expect(tricycle.gear.noseWheelArmAheadOfCg).toBeCloseTo(0.12, 12);
    expect(wheelIds(tricycle)).toEqual(['mainLeft', 'mainRight', 'nose']);
    expect(steeringSign(tricycle)).toBe(1);
  });

  it('lags the nitro engine’s thrust and leaves the electric one the base’s own spool', () => {
    const base = baseAircraft();
    const electric = aircraftForConfiguration(DEFAULT_CONFIGURATION);
    const nitro = aircraftForConfiguration(configurationById('foam-nitro-tricycle'));

    expect(electric.thrust.responseTimeConstantSeconds).toBe(
      base.thrust.responseTimeConstantSeconds,
    );
    expect(nitro.thrust.responseTimeConstantSeconds).toBeCloseTo(0.25, 12);
    // The core integrates the lag with this constant (forces.ts), so the delta
    // reaches flight through the seam that already exists rather than a new one.
    expect(thrustResponseRate(electric, 0, 10)).toBeCloseTo(
      10 / base.thrust.responseTimeConstantSeconds,
      9,
    );
    expect(thrustResponseRate(nitro, 0, 10)).toBeCloseTo(10 / 0.25, 9);
    expect(thrustResponseRate(nitro, 0, 10)).toBeLessThan(
      thrustResponseRate(electric, 0, 10),
    );
    // Nothing else about the powerplant moved: the same static thrust, the same
    // prop, the same falloff — no invented number beside the one the plan names.
    expect(thrustForce(nitro, 1, 0)).toBeCloseTo(thrustForce(base, 1, 0), 12);
    expect(nitro.prop).toEqual(base.prop);
    expect(nitro.mass).toEqual(base.mass);
    expect(nitro.pointMasses).toEqual(base.pointMasses);
  });

  it('makes the balsa airframe lighter and smoother, and keeps the distribution honest', () => {
    const base = baseAircraft();
    const foam = aircraftForConfiguration(DEFAULT_CONFIGURATION);
    const balsa = aircraftForConfiguration(configurationById('balsa-electric-tricycle'));

    // 1.090 kg x 0.88, and 0.040 x 0.90: the file's factors, on the airframe's own
    // parameters, not a mass or a CD0 typed for a second aircraft.
    expect(balsa.mass.allUpMass).toBeCloseTo(1.09 * 0.88, 12);
    expect(balsa.drag.cd0).toBeCloseTo(0.04 * 0.9, 12);
    expect(foam.mass.allUpMass).toBe(base.mass.allUpMass);
    expect(foam.drag.cd0).toBe(base.drag.cd0);

    // The all-up mass and the point-mass distribution are one airframe: inertia is
    // derived from the items, so scaling one and not the other would make the
    // distribution contradict the total (checked by the loader as well).
    const total = balsa.pointMasses.items.reduce((sum, item) => sum + item.mass, 0);
    expect(total).toBeCloseTo(balsa.mass.allUpMass, 9);
    for (const [index, item] of balsa.pointMasses.items.entries()) {
      expect(item.mass).toBeCloseTo((base.pointMasses.items[index]?.mass ?? 0) * 0.88, 12);
      expect(item.offset).toEqual(base.pointMasses.items[index]?.offset);
    }
    // Geometry and gear are untouched by a structural delta.
    expect(balsa.geometry).toEqual(base.geometry);
    expect(balsa.gear).toEqual(base.gear);

    // The damage threshold is the structure axis's proxy for M5.
    expect(damageThresholdProxyForConfiguration(configurationById('foam-electric-tricycle'))).toBe(1);
    expect(damageThresholdProxyForConfiguration(configurationById('balsa-electric-tricycle'))).toBe(0.7);
  });

  it('states each item’s own assumption on every group it touches, and only those', () => {
    const base = baseAircraft();
    const balsa = aircraftForConfiguration(configurationById('balsa-electric-tricycle'));
    const balsaItem = itemOf(axisRaw('structure'), 'balsa');
    const note = balsaItem.assumption ?? '';
    expect(note.length).toBeGreaterThan(0);
    for (const group of ['mass', 'pointMasses', 'drag'] as const) {
      // The base file's own provenance is kept and the delta is stated after it.
      expect(balsa[group].assumption).toContain(base[group].assumption ?? '');
      expect(balsa[group].assumption).toContain(note);
    }
    // A group the item does not touch keeps its base note, byte for byte.
    expect(balsa.geometry.assumption).toBe(base.geometry.assumption);
    expect(balsa.gear.assumption).toBe(base.gear.assumption);
  });

  it('records the deltas the core has no seam for instead of forcing them', () => {
    const nitro = itemOf(axisRaw('power'), 'nitro');
    const unmodelled = nitro.unmodelled ?? [];
    expect(unmodelled.length).toBe(2);
    expect(unmodelled.map((entry) => entry.what).join(' ')).toMatch(/fuel burn/i);
    expect(unmodelled.map((entry) => entry.what).join(' ')).toMatch(/CG/i);
    for (const entry of unmodelled) {
      expect(entry.why.length).toBeGreaterThan(0);
    }
    // And the airframe confirms it: no mass decrease and no CG travel was faked
    // into the parameters to stand in for the missing system.
    const nitroAircraft = aircraftForConfiguration(configurationById('foam-nitro-tricycle'));
    expect(nitroAircraft.mass).toEqual(baseAircraft().mass);
    expect(nitroAircraft.pointMasses).toEqual(baseAircraft().pointMasses);

    // The stiffness the plan names for balsa is the same kind of gap: a rigid-body
    // model has no aeroelastic state for it to move.
    const balsaUnmodelled = itemOf(axisRaw('structure'), 'balsa').unmodelled ?? [];
    expect(balsaUnmodelled.map((entry) => entry.what).join(' ')).toMatch(/stiff/i);
  });
});

/**
 * The delta files are data, so they are validated like data: loudly, at load, by
 * name. A malformed axis file, a delta with no stated reason, or a provisional
 * number with no basis is an error, not something to ignore — the owner's numbers
 * are not to be tuned silently, and a refusal nobody can read is no better.
 */
describe('the axis files are validated at load', () => {
  it('refuses a malformed axis file, naming what is wrong with it', () => {
    expect(() => loadConfigurations(['not an axis'], JSON.parse(BASE_RAW))).toThrow(
      'invalid configuration data: axis file 1 is not an object',
    );
    expect(() =>
      loadConfigurations([{ axis: 'materials', label: 'x', question: 'y', items: [] }], JSON.parse(BASE_RAW)),
    ).toThrow('invalid configuration data: unknown axis "materials"; the axes are structure, power, gear');
    expect(() =>
      loadConfigurations([axisRaw('structure'), axisRaw('power'), { ...axisRaw('gear'), label: '' }], JSON.parse(BASE_RAW)),
    ).toThrow('invalid configuration data: axis "gear" has no label');
  });

  it('refuses a file with the wrong number of items, a repeat, or an unknown item id', () => {
    const gear = axisRaw('gear');
    gear.items.pop();
    expect(() => loadConfigurations([axisRaw('structure'), axisRaw('power'), gear], JSON.parse(BASE_RAW))).toThrow(
      'invalid configuration data: axis "gear" declares 1 item; an axis has exactly two',
    );

    const three = axisRaw('gear');
    three.items.push({ ...itemOf(three, 'tricycle'), id: 'conventional' });
    expect(() => loadConfigurations([axisRaw('structure'), axisRaw('power'), three], JSON.parse(BASE_RAW))).toThrow(
      'invalid configuration data: axis "gear" declares 3 items; an axis has exactly two',
    );

    const repeated = axisRaw('gear');
    repeated.items[1] = { ...itemOf(repeated, 'tricycle') };
    expect(() => loadConfigurations([axisRaw('structure'), axisRaw('power'), repeated], JSON.parse(BASE_RAW))).toThrow(
      'invalid configuration data: axis "gear" declares item id "tricycle" twice',
    );

    const unknown = axisRaw('gear');
    unknown.items[1] = { ...itemOf(unknown, 'conventional'), id: 'wheelbarrow' };
    expect(() => loadConfigurations([axisRaw('structure'), axisRaw('power'), unknown], JSON.parse(BASE_RAW))).toThrow(
      'invalid configuration data: axis "gear" item id "wheelbarrow" is not one this axis has; the gear items are tricycle, conventional',
    );
  });

  it('refuses an item with no label or summary, or an unknown key on it', () => {
    expect(() =>
      loadWith((axes) => {
        itemOf(axes.gear, 'tricycle').label = '';
      }),
    ).toThrow('invalid configuration data: axis "gear" item "tricycle" has no label');

    expect(() =>
      loadWith((axes) => {
        itemOf(axes.power, 'nitro').summary = '';
      }),
    ).toThrow('invalid configuration data: axis "power" item "nitro" has no summary');

    expect(() =>
      loadWith((axes) => {
        (itemOf(axes.gear, 'tricycle') as unknown as Record<string, unknown>).icon = 'wheel';
      }),
    ).toThrow('invalid configuration data: axis "gear" item "tricycle" has an unknown key "icon"');

    expect(() =>
      loadWith((axes) => {
        (axes.gear as unknown as Record<string, unknown>).colour = 'red';
      }),
    ).toThrow('invalid configuration data: axis "gear" has an unknown key "colour"');
  });

  it('refuses an axis that is missing or declared twice', () => {
    expect(() => loadConfigurations([axisRaw('structure'), axisRaw('power')], JSON.parse(BASE_RAW))).toThrow(
      'invalid configuration data: axis "gear" is missing; a configuration needs all three axes (structure, power, gear)',
    );
    expect(() =>
      loadConfigurations(
        [axisRaw('structure'), axisRaw('power'), axisRaw('gear'), axisRaw('gear')],
        JSON.parse(BASE_RAW),
      ),
    ).toThrow('invalid configuration data: axis "gear" is declared twice');
  });

  it('refuses a delta with no path, a malformed path, or an unknown op', () => {
    expect(() =>
      loadWith((axes) => {
        (itemOf(axes.power, 'nitro').deltas[0] as unknown as Record<string, unknown>).path = undefined;
      }),
    ).toThrow('invalid configuration data: axis "power" item "nitro" delta 1 has no path');

    expect(() =>
      loadWith((axes) => {
        deltaOf(axes.power, 'nitro', 'thrust.responseTimeConstantSeconds').path = 'gear..layout';
      }),
    ).toThrow(
      'invalid configuration data: axis "power" item "nitro" delta path "gear..layout" is malformed',
    );

    expect(() =>
      loadWith((axes) => {
        deltaOf(axes.power, 'nitro', 'thrust.responseTimeConstantSeconds').op = 'divide';
      }),
    ).toThrow(
      'invalid configuration data: axis "power" item "nitro" delta "thrust.responseTimeConstantSeconds" has an unknown op "divide"; the ops are set, add, multiply, remove',
    );
  });

  it('refuses a value that is not the op’s to take', () => {
    expect(() =>
      loadWith((axes) => {
        deltaOf(axes.power, 'nitro', 'thrust.responseTimeConstantSeconds').value = undefined;
      }),
    ).toThrow(
      'invalid configuration data: axis "power" item "nitro" delta "thrust.responseTimeConstantSeconds" has no value',
    );

    expect(() =>
      loadWith((axes) => {
        const delta = deltaOf(axes.power, 'nitro', 'thrust.responseTimeConstantSeconds');
        delta.op = 'add';
        delta.value = 'slow';
      }),
    ).toThrow(
      'invalid configuration data: axis "power" item "nitro" delta "thrust.responseTimeConstantSeconds" needs a finite number, got "slow"',
    );

    for (const factor of [0, -1]) {
      expect(() =>
        loadWith((axes) => {
          const delta = deltaOf(axes.structure, 'balsa', 'drag.cd0');
          delta.op = 'multiply';
          delta.value = factor;
        }),
      ).toThrow(
        `invalid configuration data: axis "structure" item "balsa" delta "drag.cd0" multiplies by ${factor}; a factor must be positive and finite`,
      );
    }

    expect(() =>
      loadWith((axes) => {
        const delta = deltaOf(axes.gear, 'conventional', 'gear.noseWheelArmAheadOfCg');
        delta.value = 0.12;
      }),
    ).toThrow(
      'invalid configuration data: axis "gear" item "conventional" delta "gear.noseWheelArmAheadOfCg" removes a parameter and cannot carry a value',
    );
  });

  it('refuses a delta with no rationale, an unknown key, or a provisional number with no basis', () => {
    expect(() =>
      loadWith((axes) => {
        delete deltaOf(axes.power, 'nitro', 'thrust.responseTimeConstantSeconds').rationale;
      }),
    ).toThrow(
      'invalid configuration data: axis "power" item "nitro" delta "thrust.responseTimeConstantSeconds" has no rationale',
    );

    expect(() =>
      loadWith((axes) => {
        (deltaOf(axes.power, 'nitro', 'thrust.responseTimeConstantSeconds') as unknown as Record<string, unknown>).comment = 'because';
      }),
    ).toThrow(
      'invalid configuration data: axis "power" item "nitro" delta "thrust.responseTimeConstantSeconds" has an unknown key "comment"',
    );

    expect(() =>
      loadWith((axes) => {
        const delta = deltaOf(axes.power, 'nitro', 'thrust.responseTimeConstantSeconds');
        delta.provisional = true;
        delete delta.basis;
      }),
    ).toThrow(
      'invalid configuration data: axis "power" item "nitro" delta "thrust.responseTimeConstantSeconds" is provisional but states no basis',
    );
  });

  it('refuses an item that changes a number without saying where it came from', () => {
    expect(() =>
      loadWith((axes) => {
        delete itemOf(axes.structure, 'balsa').assumption;
      }),
    ).toThrow(
      'invalid configuration data: axis "structure" item "balsa" declares deltas but no assumption',
    );
  });

  it('lets a delta create only a gear layout’s own station, and only with set', () => {
    // The one case a delta may add a key is a layout swap: the tricycle does not
    // declare the taildragger's arms. Anything else is a typo pretending to be a
    // parameter the core would never read.
    expect(() =>
      loadWith((axes) => {
        const delta = deltaOf(axes.structure, 'balsa', 'drag.cd0');
        delta.path = 'drag.cdO';
        delta.op = 'set';
        delta.create = true;
      }),
    ).toThrow(
      'invalid configuration data: axis "structure" item "balsa" delta "drag.cdO" cannot be created; a configuration may only create a gear layout\'s own stations (gear.mainWheelArmAheadOfCg, gear.tailWheelArmBehindCg, gear.tailWheelRadius, gear.tailWheelAxleHeightBelowCg)',
    );

    expect(() =>
      loadWith((axes) => {
        deltaOf(axes.gear, 'conventional', 'gear.tailWheelRadius').op = 'multiply';
      }),
    ).toThrow(
      'invalid configuration data: axis "gear" item "conventional" delta "gear.tailWheelRadius" creates a parameter, which only the "set" op can do',
    );

    expect(() =>
      loadWith((axes) => {
        const delta = deltaOf(axes.gear, 'conventional', 'gear.tailWheelRadius') as unknown as Record<
          string,
          unknown
        >;
        delta.create = 'yes';
      }),
    ).toThrow(
      'invalid configuration data: axis "gear" item "conventional" delta "gear.tailWheelRadius" create must be a boolean when it is there',
    );

    // And the shipped file is what uses it: the four stations the base tricycle
    // does not carry are declared as creations, not as existing parameters.
    const gear = axisRaw('gear');
    const created = itemOf(gear, 'conventional').deltas.filter((delta) => delta.create === true);
    expect(created.map((delta) => delta.path)).toEqual(CREATABLE_PATHS);
  });

  it('refuses a damage proxy that is not a positive, reasoned, placed number', () => {
    expect(() =>
      loadWith((axes) => {
        (itemOf(axes.structure, 'balsa') as unknown as Record<string, unknown>).damageThresholdProxy = 0.7;
      }),
    ).toThrow(
      'invalid configuration data: axis "structure" item "balsa" damageThresholdProxy must be an object with a value and a rationale',
    );

    expect(() =>
      loadWith((axes) => {
        const proxy = itemOf(axes.structure, 'balsa').damageThresholdProxy;
        if (proxy) proxy.value = -1;
      }),
    ).toThrow(
      'invalid configuration data: axis "structure" item "balsa" damageThresholdProxy value -1 must be positive',
    );

    expect(() =>
      loadWith((axes) => {
        const proxy = itemOf(axes.structure, 'balsa').damageThresholdProxy;
        if (proxy) proxy.rationale = '';
      }),
    ).toThrow(
      'invalid configuration data: axis "structure" item "balsa" damageThresholdProxy has no rationale',
    );

    expect(() =>
      loadWith((axes) => {
        const proxy = itemOf(axes.structure, 'balsa').damageThresholdProxy;
        if (proxy) {
          proxy.provisional = true;
          delete proxy.basis;
        }
      }),
    ).toThrow(
      'invalid configuration data: axis "structure" item "balsa" damageThresholdProxy is provisional but states no basis',
    );

    // The threshold is a structure property, and it has one source: an axis that
    // is not the structure axis cannot declare one.
    expect(() =>
      loadWith((axes) => {
        (itemOf(axes.power, 'nitro') as unknown as Record<string, unknown>).damageThresholdProxy = {
          value: 1,
          rationale: 'because',
        };
      }),
    ).toThrow(
      'invalid configuration data: axis "power" item "nitro" declares a damageThresholdProxy; the threshold is the structure axis’s',
    );

    expect(() =>
      loadWith((axes) => {
        delete itemOf(axes.structure, 'foam').damageThresholdProxy;
      }),
    ).toThrow(
      'invalid configuration data: axis "structure" item "foam" must declare a damageThresholdProxy',
    );
  });

  it('refuses an unmodelled entry that states no what or no why', () => {
    expect(() =>
      loadWith((axes) => {
        const entries = itemOf(axes.power, 'nitro').unmodelled;
        if (entries) entries[0] = { what: '', why: 'no seam' };
      }),
    ).toThrow('invalid configuration data: axis "power" item "nitro" unmodelled 1 has no what');

    expect(() =>
      loadWith((axes) => {
        const entries = itemOf(axes.power, 'nitro').unmodelled;
        if (entries) entries[1] = { what: 'fuel burn', why: '' };
      }),
    ).toThrow('invalid configuration data: axis "power" item "nitro" unmodelled 2 has no why');
  });
});

/**
 * A delta names a §3.1 parameter or it is refused, and the airframe that comes out
 * is one the core's own loader accepts.
 *
 * This is the layering rule: the configuration layer is not a second, laxer gate.
 * A delta that names no parameter, a group instead of a parameter, or a value of
 * the wrong type is a load error with the path in it; a payload the core refuses
 * comes back with the configuration id in front of the core's own message.
 */
describe('the deltas name real parameters, and the result is the loader’s airframe', () => {
  it('refuses a path that names no parameter group, no parameter, or a group', () => {
    expect(() =>
      loadWith((axes) => {
        deltaOf(axes.structure, 'balsa', 'drag.cd0').path = 'material.cd0';
      }),
    ).toThrow(
      'configuration "balsa-electric-tricycle": delta path "material.cd0" is not a parameter group',
    );

    expect(() =>
      loadWith((axes) => {
        deltaOf(axes.structure, 'balsa', 'drag.cd0').path = 'drag.cdO';
      }),
    ).toThrow(
      'configuration "balsa-electric-tricycle": delta path "drag.cdO" names no parameter in "drag"',
    );

    expect(() =>
      loadWith((axes) => {
        const delta = deltaOf(axes.structure, 'balsa', 'drag.cd0');
        delta.path = 'mass.cgFromLeadingEdge';
        delta.op = 'set';
        delta.value = 0.06;
      }),
    ).toThrow(
      'configuration "balsa-electric-tricycle": delta path "mass.cgFromLeadingEdge" is a group and a delta applies to one parameter',
    );

    expect(() =>
      loadWith((axes) => {
        deltaOf(axes.structure, 'balsa', 'pointMasses.items[].mass').path = 'pointMasses.items.mass';
      }),
    ).toThrow(
      'configuration "balsa-electric-tricycle": delta path "pointMasses.items.mass" walks the array "items" without []',
    );

    expect(() =>
      loadWith((axes) => {
        const delta = deltaOf(axes.structure, 'balsa', 'drag.cd0');
        delta.op = 'remove';
        delete delta.value;
        delta.path = 'gear.noseWheelArmBehindCg';
      }),
    ).toThrow(
      'configuration "balsa-electric-tricycle": delta path "gear.noseWheelArmBehindCg" is not on this airframe and cannot be removed',
    );

    expect(() =>
      loadWith((axes) => {
        const delta = deltaOf(axes.structure, 'balsa', 'drag.cd0');
        delta.op = 'set';
        delta.value = 'smooth';
      }),
    ).toThrow(
      'configuration "balsa-electric-tricycle": delta path "drag.cd0" holds a number and cannot be set to "smooth"',
    );
  });

  it('refuses a configuration that builds an impossible airframe, naming the number', () => {
    expect(() =>
      loadWith((axes) => {
        const delta = deltaOf(axes.structure, 'balsa', 'mass.allUpMass');
        delta.op = 'set';
        delta.value = -1.09;
      }),
    ).toThrow(
      'configuration "balsa-electric-tricycle" has an all-up mass of -1.0900 kg; mass must be positive',
    );

    expect(() =>
      loadWith((axes) => {
        const delta = deltaOf(axes.structure, 'balsa', 'drag.cd0');
        delta.op = 'add';
        delta.value = -0.05;
      }),
    ).toThrow(
      'configuration "balsa-electric-tricycle" has a zero-lift drag coefficient of -0.0100; CD0 cannot be negative',
    );

    expect(() =>
      loadWith((axes) => {
        deltaOf(axes.structure, 'balsa', 'pointMasses.items[].mass').value = 0.5;
      }),
    ).toThrow(
      'configuration "balsa-electric-tricycle" declares point masses that sum to 0.5450 kg against an all-up mass of 0.9592 kg',
    );
  });

  it('carries the core’s own refusal, with the configuration in front of it', () => {
    expect(() =>
      loadWith((axes) => {
        const delta = deltaOf(axes.power, 'nitro', 'thrust.responseTimeConstantSeconds');
        delta.path = 'thrust.cruiseThrottleFraction';
        delta.op = 'set';
        delta.value = 2;
      }),
    ).toThrow(
      'configuration "foam-nitro-tricycle" produces an aircraft the loader refuses: invalid aircraft parameters: thrust cruiseThrottleFraction must be inside 0..1',
    );
  });
});

/**
 * Derived values are published from the **final** parameters (S4).
 *
 * "Derived at load time: wing loading, aspect ratio, stall speed, inertia from a
 * point-mass distribution. Never typed in by hand — derived values cannot
 * contradict geometry." So the fixture here is not a constant: every published
 * value is compared against the core function that computes it from the built
 * airframe, and a delta on a derived name is refused because a derived value is
 * not a parameter to set.
 */
describe('the published derived values come from the final airframe', () => {
  it('publishes wing loading, aspect ratio, stall speed and inertia, and nothing else', () => {
    for (const entry of CONFIGURATION_ENTRIES) {
      const aircraft = entry.aircraft;
      expect(Object.keys(entry.derived).sort()).toEqual(PUBLISHED_DERIVED);
      expect(entry.derived.wingLoading).toBe(wingLoading(aircraft));
      expect(entry.derived.aspectRatio).toBe(aspectRatio(aircraft));
      expect(entry.derived.stallSpeed).toBe(stallSpeed(aircraft));
      expect(entry.derived.inertia).toEqual(inertiaTensor(aircraft));
      expect(derivedValuesForConfiguration(entry.configuration)).toBe(entry.derived);
      // Recomputed from base + deltas, so it cannot be the base's number twice.
      expect(entry.derived.wingLoading).toBe(aircraft.mass.allUpMass / aircraft.geometry.wingArea);
    }
  });

  it('moves the derived values with the delta that moved the parameters', () => {
    const foam = derivedValuesForConfiguration(configurationById('foam-electric-tricycle'));
    const balsa = derivedValuesForConfiguration(configurationById('balsa-electric-tricycle'));
    // 0.88 of the mass over the same wing: a lighter wing loading and a slower stall.
    expect(balsa.wingLoading).toBeCloseTo(foam.wingLoading * 0.88, 12);
    expect(balsa.stallSpeed).toBeCloseTo(foam.stallSpeed * Math.sqrt(0.88), 12);
    expect(balsa.stallSpeed).toBeLessThan(foam.stallSpeed);
    // The wing did not change, so neither did the aspect ratio.
    expect(balsa.aspectRatio).toBe(foam.aspectRatio);
    // Inertia is the point-mass distribution's own product: the same offsets, 0.88
    // of every mass, so every principal moment scales with it.
    expect(balsa.inertia.ixx).toBeCloseTo(foam.inertia.ixx * 0.88, 12);
    expect(balsa.inertia.izz).toBeCloseTo(foam.inertia.izz * 0.88, 12);
  });

  it('cannot be corrupted by mutating a returned value, because the entry is shared', () => {
    // The entry is built once and handed to every caller, so a mutable inertia
    // tensor would be a number a HUD could change for the flight that follows.
    const entry = configurationEntry('foam-electric-tricycle');
    const derived = derivedValuesForConfiguration(entry.configuration);
    expect(Object.isFrozen(derived)).toBe(true);
    expect(Object.isFrozen(derived.inertia)).toBe(true);
    expect(() => {
      (derived.inertia as { ixx: number }).ixx = 999;
    }).toThrow(TypeError);
    expect(derivedValuesForConfiguration(entry.configuration).inertia.ixx).not.toBe(999);
  });

  it('refuses a derived quantity typed into a delta file, because it is not a parameter', () => {
    // Nothing in the shipped data names a derived quantity...
    for (const name of ['structure', 'power', 'gear'] as const) {
      const raw = axisRaw(name);
      for (const item of raw.items) {
        for (const delta of item.deltas) {
          for (const derived of PUBLISHED_DERIVED) {
            expect(delta.path, `${name}/${item.id}/${delta.path}`).not.toContain(derived);
          }
        }
      }
    }
    // ...and a file that tried would be refused by the same rule as any other path.
    expect(() =>
      loadWith((axes) => {
        deltaOf(axes.structure, 'balsa', 'drag.cd0').path = 'wingLoading';
      }),
    ).toThrow(
      'configuration "balsa-electric-tricycle": delta path "wingLoading" is not a parameter group',
    );

    // The layered payload carries no derived key either, at the top level or in a
    // group: a stored copy would be a second source of truth no test could keep
    // in step with the geometry.
    const payload = JSON.parse(JSON.stringify(baseAircraft())) as Record<string, unknown>;
    for (const derived of ['wingLoading', 'aspectRatio', 'stallSpeed', 'inertia', 'meanChord']) {
      expect(Object.keys(payload)).not.toContain(derived);
      for (const group of Object.keys(payload)) {
        const value = payload[group];
        if (typeof value === 'object' && value !== null) {
          expect(Object.keys(value)).not.toContain(derived);
        }
      }
    }
  });
});
