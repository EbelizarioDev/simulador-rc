/**
 * The aircraft contract: parameters as data, every derived quantity computed.
 *
 * Shape follows `docs/plan.md` §3.1. Provenance follows `docs/adr/0004`: a group
 * is `published`, `derived` or `estimated`, and an estimate must state the
 * assumption it rests on and what would settle it. A derived quantity is never
 * stored — it is computed from geometry and mass, so it cannot contradict them.
 *
 * Nothing here touches the DOM, a renderer or the clock.
 */

import { cross, vec3, type Vec3 } from './frames';
import { G, SEA_LEVEL_DENSITY } from './units';

export type Provenance = 'published' | 'derived' | 'estimated';

export interface Sourced {
  readonly provenance: Provenance;
  /** Required when `provenance` is `estimated`: what the number rests on. */
  readonly assumption?: string;
}

export interface Geometry extends Sourced {
  readonly wingspan: number;
  readonly wingArea: number;
  readonly overallLength: number;
  readonly horizontalTailSpan: number;
  readonly horizontalTailArea: number;
  readonly verticalTailArea: number;
}

export interface TailGeometry extends Sourced {
  readonly horizontalTailMomentArm: number;
  readonly verticalTailMomentArm: number;
}

export interface CgRange {
  readonly min: number;
  readonly max: number;
  readonly nominal: number;
}

export interface MassProperties extends Sourced {
  readonly allUpMass: number;
  readonly cgFromLeadingEdge: CgRange;
}

export interface PointMass {
  readonly label: string;
  readonly mass: number;
  /** Offset from the CG in body axes: x forward, y right, z down. */
  readonly offset: Vec3;
}

export interface PointMassSet extends Sourced {
  readonly items: readonly PointMass[];
}

export interface LiftParams extends Sourced {
  readonly cl0: number;
  readonly clAlphaPerRad: number;
  readonly clMax: number;
  readonly alphaStall: number;
  readonly postStallSlopePerRad: number;
}

export interface DragParams extends Sourced {
  readonly cd0: number;
  readonly oswaldEfficiency: number;
}

export interface LateralParams extends Sourced {
  readonly clBetaPerRad: number;
  readonly cnBetaPerRad: number;
  readonly rollDampingPerRad: number;
  readonly pitchDampingPerRad: number;
  readonly yawDampingPerRad: number;
}

export type ControlChannel = 'aileron' | 'elevator' | 'rudder';
export type ControlRate = 'low' | 'high';

/**
 * The flap stops the model exposes: the settings a pilot selects, never a dial.
 *
 * They are a closed set on purpose. A data file that invents a third setting
 * would be asking the model to fly a configuration nothing else knows how to
 * name, so `validateAircraft` rejects it instead of carrying it along.
 */
export type FlapSetting = 'takeoff' | 'landing';

/** The settings every flap group must declare, in the order they are checked. */
export const FLAP_SETTINGS: readonly FlapSetting[] = ['takeoff', 'landing'];

export interface ControlSurfaceChords extends Sourced {
  readonly aileron: number;
  readonly elevator: number;
  readonly rudder: number;
}

/**
 * The flap group: an **optional capability**, not a fourth control channel.
 *
 * `ControlChannel` stays the three surfaces the pilot deflects with a stick, and
 * the flaps live beside it in their own typed group, because the two aircraft
 * this repository flies differ here: the Ranger has no flaps, and a fourth
 * mandatory channel would force its data file to declare a surface that is not
 * on the airframe. An airframe without the group simply has no flaps, and the
 * accessors read a clean wing off it.
 *
 * The group is geometry, not coefficients: the chord the flap is cut to, the
 * fraction of the semi-span it covers and the throw of each setting it exposes.
 * Every increment the flight model applies is derived from those three things in
 * `src/core/aero.ts`, so no flap coefficient is ever written into `lift` or
 * `drag`.
 */
export interface FlapParams extends Sourced {
  /** Chord of the flap at the flapped station, metres. */
  readonly controlSurfaceChordM: number;
  /** Fraction of the semi-span the flaps cover, (0, 1]. */
  readonly spanwiseFraction: number;
  /**
   * Linear trailing-edge throw of each setting the pilot can select, millimetres.
   * The longest of them is the group's maximum, and a lever position of 1 asks
   * for it; nothing stores that maximum a second time.
   */
  readonly settingsMm: Readonly<Record<FlapSetting, number>>;
}

export interface ControlParams extends Sourced {
  /** Linear throw at the trailing edge, published by the manual's dual-rate table. */
  readonly maxDeflectionMm: Readonly<
    Record<ControlChannel, Readonly<Record<ControlRate, number>>>
  >;
  /** The rate the owner actually flies each surface at. */
  readonly flownRate: Readonly<Record<ControlChannel, ControlRate>>;
  /** Estimated: turns a published millimetre throw into an angle. */
  readonly controlSurfaceChordM: ControlSurfaceChords;
  /**
   * The flap group, when the airframe has flaps at all. Absent means the aircraft
   * declares none — and then the only position it will fly is 0, because a silent
   * ignore is worse than a failure (F2).
   */
  readonly flaps?: FlapParams;
}

export interface ThrustParams extends Sourced {
  /** Owner-bounded: close to 1:1 but the model cannot hover, so strictly below 1. */
  readonly thrustToWeightRatio: number;
  readonly responseTimeConstantSeconds: number;
  /**
   * Throttle at which the airframe flies level with the sticks centred.
   * Owner-reported: "at 50 % throttle the Ranger flies completely level,
   * neither climbing nor sinking" (S9). The trim solve is built around it.
   */
  readonly cruiseThrottleFraction: number;
  /**
   * Static full-throttle rpm of the power system. Multiplied by the prop pitch it
   * gives the pitch speed, and its reciprocal is the thrust falloff: the two are
   * derived, never written down, so a different prop cannot silently keep the old
   * falloff with it.
   */
  readonly designRpm: number;
}

export interface PropParams extends Sourced {
  readonly diameter: number;
  readonly pitch: number;
  readonly blades: number;
}

/**
 * The propeller slipstream, as a model rather than as a factor.
 *
 * The group carries no number on purpose: every quantity the wake needs is
 * either the thrust the motor is making at this instant, the disc area from
 * `prop.diameter`, the airspeed, or geometry the file already declares. A
 * `factor` field here would be the only hand-written thing in the chain, so
 * there is none. The assumption states the two choices that remain.
 */
export type SlipstreamParams = Sourced;

/**
 * Which arrangement the three wheels are in. The data states it and everything
 * else about the gear is derived from it.
 *
 * - `tricycle`: a nose wheel ahead of the CG, the mains behind it.
 * - `taildragger`: the mains ahead of the CG, a small tail wheel behind it.
 */
export type GearLayout = 'tricycle' | 'taildragger';

/**
 * The gear as geometry and as friction, for both layouts this repository flies.
 *
 * Signs are stated once and never hidden. Every arm below is a **positive
 * magnitude whose name says which side of the CG its axle is on**, and `layout`
 * says which pair of names the airframe uses, so a reader never has to remember
 * that a number in a field named "behind" means ahead. Nothing is stored as a
 * negative distance in a field that says the opposite: a taildragger's mains are
 * under `mainWheelArmAheadOfCg` and its tail wheel under
 * `tailWheelArmBehindCg`, a tricycle's under `mainWheelArmBehindCg` and
 * `noseWheelArmAheadOfCg`.
 *
 * The arm a layout does not have is **`NaN`**, written by `validateAircraft`,
 * never by a data file. Zero would be a real station (an axle over the CG) and a
 * negative would read as the opposite direction, so `NaN` is the one value that
 * cannot be mistaken for an arm: code that asks the wrong layout for an arm gets
 * "not a number" instead of a plausible lie.
 *
 * `gearStations` is the one place that turns the pair into signed body-axis
 * offsets, and the contact names, which wheels brake and which wheel steers all
 * follow from `layout`: the two mains brake on both layouts, and the *third*
 * wheel — the nose wheel on a tricycle, the tail wheel on a taildragger — is the
 * one the rudder pedal steers.
 *
 * The wheelbase, the contact points, the rest height, the resting attitude and
 * the static load split are all derived; they are never stored.
 *
 * **Two vertical stations, not one — the taildragger's stance lives here.** How far
 * below the CG each axle hangs is as much a station as how far forward or aft it
 * sits, and a taildragger's two pairs are not on one line: its tail wheel rides a
 * short leg near the CG where its mains ride a tall one. `axleHeightBelowCg` is the
 * **mains'** drop and `tailWheelAxleHeightBelowCg` the tail wheel's, optional and
 * defaulting to the mains' value so a file that means "one axle line" says nothing.
 * The difference stands the airframe nose-up: with both axles on one drop the two
 * drops cancel out of `restingPitchRad` and the only thing tilting the airframe is
 * the difference between the two tyre radii — 4.4112 deg on the PA-18, a Super Cub
 * sitting almost level, which reads as an inverted tricycle on the strip. With the
 * tail wheel's own 0.037 m against the mains' 0.120 m the same airframe sits at
 * 10.4776 deg, which is where a real one sits three-point.
 *
 * A tricycle has one axle line and no tail wheel, so it carries no
 * `tailWheelAxleHeightBelowCg`: the field is `NaN` there, exactly as the other
 * layout's arms are, and its nose wheel keeps the mains' drop because on a tricycle
 * it is the same gear.
 */
export interface GearParams extends Sourced {
  /** `tricycle` or `taildragger`. The pair of arms below that applies. */
  readonly layout: GearLayout;
  /** Tricycle: distance from the CG to the main axle, aft. Positive. NaN otherwise. */
  readonly mainWheelArmBehindCg: number;
  /** Tricycle: distance from the CG to the nose axle, forward. Positive. NaN otherwise. */
  readonly noseWheelArmAheadOfCg: number;
  /** Taildragger: distance from the CG to the main axle, forward. Positive. NaN otherwise. */
  readonly mainWheelArmAheadOfCg: number;
  /** Taildragger: distance from the CG to the tail-wheel axle, aft. Positive. NaN otherwise. */
  readonly tailWheelArmBehindCg: number;
  /** Main tyre radius: the main contact sits one radius below the axle. */
  readonly wheelRadius: number;
  /** Taildragger: the tail wheel's own, smaller radius. NaN on a tricycle. */
  readonly tailWheelRadius: number;
  /** Centreline to a main axle. Positive. */
  readonly halfTrack: number;
  /** CG to the *mains'* axle line, downward. The main contact points sit one main tyre radius
   * below it. */
  readonly axleHeightBelowCg: number;
  /** Taildragger: CG to the *tail wheel's* axle line, downward — its own vertical station, a short
   * leg beside the tall main gear. Positive, defaults to `axleHeightBelowCg` when absent, `NaN` on
   * a tricycle. */
  readonly tailWheelAxleHeightBelowCg: number;
  /** Tyre friction coefficient, the cap on the force a wheel can transmit. */
  readonly tyreFrictionCoefficient: number;
  /** Rolling resistance as a fraction of the wheel load. */
  readonly rollingResistanceCoefficient: number;
  /** Brake torque per braked (main) wheel. The tyre caps what reaches the strip. */
  readonly brakeTorquePerWheelNm: number;
  /** Stop-to-stop steer angle of the wheel the pedal turns, radians. */
  readonly steeringLimitRad: number;
}

/**
 * The wheels a gear can have: two mains, and whichever third wheel the layout
 * puts at the front (`nose`) or the back (`tail`).
 */
export type WheelId = 'mainLeft' | 'mainRight' | 'nose' | 'tail';

/**
 * One wheel of the gear, with every sign stated once.
 *
 * This is the shape the contact model, the static load split and the tests read:
 * `armX` is a **signed** body-axis offset, positive ahead of the CG, so a
 * tricycle's mains are negative and a taildragger's positive and no caller has to
 * know which layout it is looking at to add them up. `braked` and `steers` say
 * what the wheel does, and they are derived from the layout rather than from the
 * wheel's name.
 */
export interface WheelStation {
  readonly id: WheelId;
  /** Body x of the axle from the CG. Positive is ahead of the CG. */
  readonly armX: number;
  /** Body y of the axle from the CG. Positive is right. The third wheel is on 0. */
  readonly armY: number;
  /** Body z of the axle from the CG. Positive is down. */
  readonly axleDrop: number;
  /** Tyre radius: the contact point is this far below the axle. */
  readonly tyreRadius: number;
  /** True when this wheel carries a brake. The two mains do, on both layouts. */
  readonly braked: boolean;
  /** True when the rudder pedal steers it: the third wheel, front or back. */
  readonly steers: boolean;
}

/** The three wheels, in the fixed order the solver visits them. */
export type GearStations = readonly [WheelStation, WheelStation, WheelStation];

/**
 * The estimated factors the stability and control derivatives are built from.
 * The derivatives themselves are never stored: `src/core/derivatives.ts` derives
 * them from these factors and the airframe's own geometry.
 */
export interface DerivativeFactors extends Sourced {
  /** Tail lift-curve slope, per radian. */
  readonly tailLiftSlopePerRad: number;
  /**
   * Aerodynamic centre of the whole aircraft, as a fraction of the mean chord
   * from the leading edge. It is the point the wing's lift acts at, and the CG
   * measured against it is what sets the wing's own share of pitch stiffness.
   * The classic quarter chord is an estimate, not a measurement.
   */
  readonly aerodynamicCentreFraction: number;
  /** 1 - dEpsilon/dAlpha: how much of the tail's angle of attack downwash removes. */
  readonly downwashReduction: number;
  /** Elevator effectiveness tau, the fraction of its angle the tail sees. */
  readonly elevatorEffectiveness: number;
  /** Aileron effectiveness tau. */
  readonly aileronEffectiveness: number;
  /** Rudder effectiveness tau. */
  readonly rudderEffectiveness: number;
  /** Effective aileron moment arm as a fraction of the semi-span. */
  readonly aileronSpanFraction: number;
  /** Side force per radian of sideslip, CY_beta. Negative: wind from the right pushes left. */
  readonly sideForcePerRad: number;
}

/**
 * The tail hard point: the one place the aft fuselage reaches the strip with no wheel under it.
 *
 * An **optional capability**, the same shape the flap group established, because the two airframes
 * this repository flies differ here: the Ranger's aft fuselage is the lowest thing behind its mains,
 * while the PA-18 already stands its tail on a tail wheel, so a hard point there would be a second
 * contact on a point that is not the lowest thing back there — the owner's «Solo el Ranger»
 * (`odd/tasks/polish-delivery.md` S10). Absent means **no hard point**: not a point at the CG, not
 * the tail wheel's station, and nothing the solver invents, because a silent stand-in is worse than
 * a failure (F2).
 *
 * The group is a point, its provenance and nothing else. Every consequence — the tail-touch
 * attitude, the clearance above the strip, the load the point carries — is arithmetic on that
 * point in `src/core/ground.ts`, so none of them is stored. The point is in **body axes**, the frame
 * every other offset in this model uses: `x` forward, `y` right, `z` down, from the CG.
 *
 * The contact it drives is frictionless on purpose, and that is a modelling decision rather than an
 * omission: there is no measured skid under the aft fuselage, so a friction coefficient there would
 * be a number nobody has taken. The point bears load and nothing else. See the group's own
 * `assumption` in the data file for how it was derived and what would replace it.
 */
export interface TailHardPoint extends Sourced {
  /** Body-axis offset of the contact point from the CG: x forward, y right, z down. */
  readonly offset: Vec3;
}

export interface Aircraft {
  readonly name: string;
  readonly geometry: Geometry;
  readonly tailGeometry: TailGeometry;
  readonly mass: MassProperties;
  readonly pointMasses: PointMassSet;
  readonly lift: LiftParams;
  readonly drag: DragParams;
  readonly lateral: LateralParams;
  readonly control: ControlParams;
  readonly thrust: ThrustParams;
  readonly prop: PropParams;
  readonly slipstream: SlipstreamParams;
  readonly gear: GearParams;
  /**
   * The aft-fuselage contact point, when the airframe declares one. Absent means the airframe has
   * no such contact, which is a fact about the airframe and not a missing value.
   */
  readonly tailHardPoint?: TailHardPoint;
  readonly derivatives: DerivativeFactors;
}

export interface InertiaTensor {
  readonly ixx: number;
  readonly iyy: number;
  readonly izz: number;
  readonly ixy: number;
  readonly ixz: number;
  readonly iyz: number;
  readonly iyx: number;
  readonly izx: number;
  readonly izy: number;
}

export interface Derived {
  /** b^2 / S */
  readonly aspectRatio: number;
  /** S / b */
  readonly meanChord: number;
  /** m / S, kg/m^2 */
  readonly wingLoading: number;
  /** W = m g, newtons */
  readonly weightNewtons: number;
  /** CG position as a percentage of the mean aerodynamic chord. */
  readonly cgPercentMac: number;
  /** k in CD = CD0 + k CL^2 */
  readonly inducedDragFactor: number;
  /** sqrt(2W / (rho S CLmax)), m/s */
  readonly stallSpeed: number;
  /** Static thrust in newtons, bounded above by weight. */
  readonly maxStaticThrustNewtons: number;
  /** Deflection angle in radians at the rate the owner flies. */
  readonly flownDeflectionRad: Readonly<Record<ControlChannel, number>>;
  readonly inertia: InertiaTensor;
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
  'tailHardPoint',
  'derivatives',
] as const;

const PROVENANCES: readonly Provenance[] = ['published', 'derived', 'estimated'];

function fail(message: string): never {
  throw new Error(`invalid aircraft parameters: ${message}`);
}

function group<T extends Sourced>(raw: Record<string, unknown>, name: string): T {
  const value = raw[name] as (T & Record<string, unknown>) | undefined;
  if (value === undefined || value === null || typeof value !== 'object') {
    fail(`missing group "${name}"`);
  }
  if (!PROVENANCES.includes(value.provenance)) {
    fail(`group "${name}" has an invalid or missing provenance`);
  }
  if (value.provenance === 'estimated' && !value.assumption) {
    fail(`group "${name}" is estimated but states no assumption`);
  }
  return value;
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value as object)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

/**
 * Validate a parsed parameter payload and freeze it. Throws with a message that
 * names the offending group, so a broken data file fails at load, not in flight.
 */
export function validateAircraft(raw: unknown): Aircraft {
  if (typeof raw !== 'object' || raw === null) {
    fail('payload is not an object');
  }
  const record = raw as Record<string, unknown>;
  const name = typeof record.name === 'string' ? record.name : 'unnamed aircraft';
  // Read once: the optional tail hard point is checked against the airframe's own length, so it
  // must be the same geometry object the aircraft carries.
  const geometry = group<Geometry>(record, 'geometry');

  const aircraft: Aircraft = {
    name,
    geometry,
    tailGeometry: group<TailGeometry>(record, 'tailGeometry'),
    mass: group<MassProperties>(record, 'mass'),
    pointMasses: group<PointMassSet>(record, 'pointMasses'),
    lift: group<LiftParams>(record, 'lift'),
    drag: group<DragParams>(record, 'drag'),
    lateral: group<LateralParams>(record, 'lateral'),
    control: group<ControlParams>(record, 'control'),
    thrust: group<ThrustParams>(record, 'thrust'),
    prop: group<PropParams>(record, 'prop'),
    slipstream: group<SlipstreamParams>(record, 'slipstream'),
    gear: normaliseGear(record),
    ...optionalTailHardPoint(record, geometry),
    derivatives: group<DerivativeFactors>(record, 'derivatives'),
  };

  for (const key of Object.keys(record)) {
    if (key !== 'name' && key !== 'notes' && !(GROUPS as readonly string[]).includes(key)) {
      fail(`unknown top-level key "${key}"`);
    }
  }

  if (!(aircraft.geometry.wingspan > 0) || !(aircraft.geometry.wingArea > 0)) {
    fail('wingspan and wingArea must be positive');
  }
  if (!(aircraft.mass.allUpMass > 0)) {
    fail('allUpMass must be positive');
  }
  if (aircraft.pointMasses.items.length === 0) {
    fail('pointMasses must not be empty');
  }
  // The thrust acts at the powerplant's own station, so the distribution has to
  // name it: a file without a motor would put the thrust line on the CG and
  // silently drop the moment it makes.
  if (!aircraft.pointMasses.items.some((item) => item.label === MOTOR_POINT_MASS_LABEL)) {
    fail(`pointMasses must carry a "${MOTOR_POINT_MASS_LABEL}" station for the thrust line`);
  }
  if (!(aircraft.thrust.designRpm > 0)) {
    fail('propulsion designRpm must be positive');
  }
  const cruiseThrottle = aircraft.thrust.cruiseThrottleFraction;
  if (!(cruiseThrottle > 0) || !(cruiseThrottle <= 1)) {
    fail('thrust cruiseThrottleFraction must be inside 0..1');
  }
  const aerodynamicCentre = aircraft.derivatives.aerodynamicCentreFraction;
  if (!(aerodynamicCentre > 0) || !(aerodynamicCentre < 1)) {
    fail('derivatives aerodynamicCentreFraction must be inside the chord');
  }
  if (!(aircraft.prop.pitch > 0)) {
    fail('propeller pitch must be positive');
  }
  for (const channel of ['aileron', 'elevator', 'rudder'] as const) {
    if (!aircraft.control.maxDeflectionMm[channel]) {
      fail(`control throws missing for "${channel}"`);
    }
    if (!aircraft.control.flownRate[channel]) {
      fail(`flownRate missing for "${channel}"`);
    }
    if (!(aircraft.control.controlSurfaceChordM[channel] > 0)) {
      fail(`controlSurfaceChordM must be positive for "${channel}"`);
    }
  }
  if (aircraft.control.flaps !== undefined) {
    validateFlapGroup(
      aircraft.control.flaps as unknown as Record<string, unknown>,
      aircraft.geometry,
    );
  }

  return deepFreeze(aircraft);
}

/**
 * Check the optional flap group against its own geometry and the wing it is cut
 * into.
 *
 * The group used to be carried by the data file and ignored by the core —
 * measured in F2: `'flaps' in control` was true and the accessors never read it —
 * and an ignored flap group is worse than a rejected one, because the airframe
 * flies clean and nobody notices. So every rule here names the field it refuses:
 * a chord that is not positive or not inside the wing's local chord, a spanwise
 * fraction outside (0, 1], a throw outside (0, 90] degrees, a throw that does not
 * rise through `FLAP_SETTINGS`, an unknown setting or a missing one is a load
 * error.
 *
 * The ordering rule is the one the lever's ratchet needs. Both ratchets step the
 * flap position by taking the first stop above the one they are on, which is only
 * correct while the stops ascend, and the stop list is the settings themselves:
 * `FLAP_SETTINGS` is the declared order, so a group whose throws do not strictly
 * rise through it is refused here instead of producing a list that jumps to the
 * longest stop and never reaches a shorter declared setting. Sorting the list in
 * the ratchets would hide a data file that lies, and a fallback there would fly a
 * stop list no file declares. Equal throws are refused too: two settings at one
 * angle are one setting pretending to be two, and the ratchet would stop twice on
 * the same deflection.
 *
 * The "local chord" is the mean chord: this schema carries no taper, so a wing
 * is `S / b` wide at every station and a flap longer than that is not a flap.
 */
function validateFlapGroup(
  flaps: Record<string, unknown>,
  geometry: Geometry,
): void {
  if (flaps === null || typeof flaps !== 'object') {
    fail('control flaps must be a group with a chord, a spanwise fraction and its settings');
  }
  if (!PROVENANCES.includes(flaps.provenance as Provenance)) {
    fail('control flaps group has an invalid or missing provenance');
  }
  if (flaps.provenance === 'estimated' && !flaps.assumption) {
    fail('control flaps group is estimated but states no assumption');
  }

  const chord = flaps.controlSurfaceChordM;
  if (!isPositive(chord)) {
    fail('control flaps controlSurfaceChordM must be positive');
  }
  const localChord = geometry.wingArea / geometry.wingspan;
  if (!(chord < localChord)) {
    fail("control flaps controlSurfaceChordM must be less than the wing's local chord");
  }

  const spanwise = flaps.spanwiseFraction;
  if (typeof spanwise !== 'number' || !(spanwise > 0) || !(spanwise <= 1)) {
    fail('control flaps spanwiseFraction must be inside (0, 1]');
  }

  const settings = flaps.settingsMm;
  if (settings === null || typeof settings !== 'object') {
    fail('control flaps settingsMm must declare the "takeoff" setting');
  }
  const declared = settings as Record<string, unknown>;
  for (const key of Object.keys(declared)) {
    if (!FLAP_SETTINGS.includes(key as FlapSetting)) {
      fail(`control flaps setting "${key}" is unknown`);
    }
  }
  // The previous setting in the declared order, once it has been validated.
  let previous: { readonly setting: FlapSetting; readonly millimetres: number } | undefined;
  for (const setting of FLAP_SETTINGS) {
    if (!(setting in declared)) {
      fail(`control flaps settingsMm must declare the "${setting}" setting`);
    }
    const millimetres = declared[setting];
    if (typeof millimetres !== 'number' || !(millimetres > 0)) {
      fail(`control flaps setting "${setting}" throw must be positive`);
    }
    // A throw as long as the chord is 90 degrees, the closed end of the interval;
    // past it `asin` has no angle to give and the flap would be folded back.
    if (!(millimetres / 1000 <= chord)) {
      fail(`control flaps setting "${setting}" deflection must be inside (0, 90] degrees`);
    }
    // The stops the lever steps through are these throws, so they have to rise in
    // the order the lever steps them. Checked one pair at a time against the
    // previous setting, so the message names both settings and the direction.
    if (previous !== undefined && !(millimetres > previous.millimetres)) {
      fail(
        `control flaps setting "${previous.setting}" throw ${previous.millimetres} mm must be shorter than ` +
          `the "${setting}" throw ${millimetres} mm; the settings must rise in the declared order ` +
          `(${FLAP_SETTINGS.join(', ')}), because the lever steps clean, each setting in turn, and back`,
      );
    }
    previous = { setting, millimetres };
  }
}

/** A number that is present and positive, as the gear's own guards require. */
function isPositive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/**
 * Read the **optional** tail hard point: an airframe without one gets no key at all.
 *
 * Spreading `{}` for the absent case rather than writing `undefined` keeps the key off the loaded
 * object entirely, which is what makes `aircraft.tailHardPoint === undefined` a statement about the
 * airframe instead of about a field somebody remembered to fill. Every rule below refuses by name,
 * so a file cannot carry a hard point that is not one: no provenance, no assumption on an estimate,
 * no point, a coordinate that is not a number, a point ahead of the CG (a contact in front of the
 * fulcrum would rotate the airframe the wrong way), or a station further aft than the airframe is
 * long (nothing on the aeroplane is there).
 */
function optionalTailHardPoint(
  raw: Record<string, unknown>,
  geometry: Geometry,
): { readonly tailHardPoint?: TailHardPoint } {
  const value = raw.tailHardPoint;
  if (value === undefined) {
    return {};
  }
  if (value === null || typeof value !== 'object') {
    fail('tailHardPoint must be a group with an offset and a provenance');
  }
  const declared = value as Record<string, unknown> & Sourced;
  if (!PROVENANCES.includes(declared.provenance)) {
    fail('group "tailHardPoint" has an invalid or missing provenance');
  }
  if (declared.provenance === 'estimated' && !declared.assumption) {
    fail('group "tailHardPoint" is estimated but states no assumption');
  }
  const offset = declared.offset;
  if (offset === null || typeof offset !== 'object') {
    fail('tailHardPoint offset must be a point in body axes');
  }
  const point = offset as Record<string, unknown>;
  for (const axis of ['x', 'y', 'z'] as const) {
    const coordinate = point[axis];
    if (typeof coordinate !== 'number' || !Number.isFinite(coordinate)) {
      fail(`tailHardPoint offset.${axis} must be a finite number`);
    }
  }
  const x = point.x as number;
  const y = point.y as number;
  const z = point.z as number;
  if (!(x < 0)) {
    fail('tailHardPoint offset.x must be behind the CG (x is forward)');
  }
  if (!(Math.abs(x) <= geometry.overallLength)) {
    fail("tailHardPoint offset.x must lie inside the airframe's own length");
  }
  return {
    tailHardPoint: {
      provenance: declared.provenance,
      ...(declared.assumption === undefined ? {} : { assumption: declared.assumption }),
      offset: vec3(x, y, z),
    },
  };
}

/** The two layouts a gear can be in, as a type guard over the parsed payload. */
function isGearLayout(value: unknown): value is GearLayout {
  return value === 'tricycle' || value === 'taildragger';
}

/**
 * Read the gear group, check it against its own `layout`, and hand back the one
 * object every caller sees: the layout's pair of arms filled in, the other pair
 * `NaN`, and every magnitude checked once.
 *
 * The layout decides which arms the file must carry, so a file cannot smuggle a
 * taildragger in through the tricycle's names (or the reverse): carrying the
 * other layout's station is an error, not an ignored key.
 */
function normaliseGear(raw: Record<string, unknown>): GearParams {
  const gear = group<Sourced & Record<string, unknown>>(raw, 'gear');
  const declared = gear.layout;
  if (!isGearLayout(declared)) {
    fail('gear layout must be "tricycle" or "taildragger"');
  }
  const layout: GearLayout = declared;

  const mains = layout === 'tricycle' ? gear.mainWheelArmBehindCg : gear.mainWheelArmAheadOfCg;
  const third = layout === 'tricycle' ? gear.noseWheelArmAheadOfCg : gear.tailWheelArmBehindCg;
  if (!isPositive(mains) || !isPositive(third)) {
    fail(
      layout === 'tricycle'
        ? 'gear wheel arms must be positive, mains behind the CG and nose ahead of it'
        : 'gear wheel arms must be positive, mains ahead of the CG and tail wheel behind it',
    );
  }
  if (layout === 'tricycle') {
    for (const key of [
      'mainWheelArmAheadOfCg',
      'tailWheelArmBehindCg',
      'tailWheelRadius',
      'tailWheelAxleHeightBelowCg',
    ]) {
      if (gear[key] !== undefined) {
        fail('a tricycle gear has a nose wheel ahead of the CG, not a tail wheel');
      }
    }
  } else {
    for (const key of ['mainWheelArmBehindCg', 'noseWheelArmAheadOfCg']) {
      if (gear[key] !== undefined) {
        fail('a taildragger gear has a tail wheel behind the CG, not a nose wheel');
      }
    }
  }

  const wheelRadius = gear.wheelRadius;
  const halfTrack = gear.halfTrack;
  const axleHeightBelowCg = gear.axleHeightBelowCg;
  const tyreFrictionCoefficient = gear.tyreFrictionCoefficient;
  const rollingResistanceCoefficient = gear.rollingResistanceCoefficient;
  const brakeTorquePerWheelNm = gear.brakeTorquePerWheelNm;
  const steeringLimitRad = gear.steeringLimitRad;

  if (!isPositive(halfTrack)) {
    fail('gear halfTrack must be positive');
  }
  if (!isPositive(wheelRadius)) {
    fail('gear wheelRadius must be positive');
  }
  if (!isPositive(axleHeightBelowCg)) {
    fail('gear axleHeightBelowCg must be positive');
  }
  if (!isPositive(tyreFrictionCoefficient) || !(tyreFrictionCoefficient <= 1.5)) {
    fail('gear tyreFrictionCoefficient must be inside 0..1.5');
  }
  if (
    typeof rollingResistanceCoefficient !== 'number' ||
    !(rollingResistanceCoefficient >= 0) ||
    !(rollingResistanceCoefficient < tyreFrictionCoefficient)
  ) {
    fail('gear rollingResistanceCoefficient must be non-negative and below the tyre friction');
  }
  if (typeof brakeTorquePerWheelNm !== 'number' || !(brakeTorquePerWheelNm >= 0)) {
    fail('gear brakeTorquePerWheelNm must be non-negative');
  }
  if (!isPositive(steeringLimitRad) || !(steeringLimitRad < Math.PI / 2)) {
    fail('gear steeringLimitRad must be inside 0..pi/2');
  }
  let tailWheelRadius = Number.NaN;
  if (layout === 'taildragger') {
    const radius = gear.tailWheelRadius;
    if (!isPositive(radius)) {
      fail('gear tailWheelRadius must be positive');
    }
    tailWheelRadius = radius;
  }
  // The tail wheel's own vertical station, or — when a taildragger's file states none — the
  // common axle line, which is the reading every file had before this field existed. A value that
  // is there has to be a real distance: zero would put the axle on the CG and a negative one above
  // it, so both are refused rather than quietly treated as the default.
  let tailWheelAxleHeightBelowCg = Number.NaN;
  if (layout === 'taildragger') {
    const drop =
      gear.tailWheelAxleHeightBelowCg === undefined
        ? axleHeightBelowCg
        : gear.tailWheelAxleHeightBelowCg;
    if (!isPositive(drop)) {
      fail('gear tailWheelAxleHeightBelowCg must be positive');
    }
    tailWheelAxleHeightBelowCg = drop;
  }

  // The raw group is carried through (it holds the provenance, the assumption and
  // any documented extra sub-group such as the Ranger's own `noseGearBox`), with
  // the layout's arms stated and the other layout's arms `NaN`.
  return Object.assign({}, gear, {
    layout,
    mainWheelArmBehindCg: layout === 'tricycle' ? mains : Number.NaN,
    noseWheelArmAheadOfCg: layout === 'tricycle' ? third : Number.NaN,
    mainWheelArmAheadOfCg: layout === 'taildragger' ? mains : Number.NaN,
    tailWheelArmBehindCg: layout === 'taildragger' ? third : Number.NaN,
    wheelRadius,
    tailWheelRadius,
    halfTrack,
    axleHeightBelowCg,
    tailWheelAxleHeightBelowCg,
    tyreFrictionCoefficient,
    rollingResistanceCoefficient,
    brakeTorquePerWheelNm,
    steeringLimitRad,
  });
}

/**
 * The three wheel stations, with signed arms, derived from the layout.
 *
 * This is the one place the gear's two pairs of names become signed body-axis
 * offsets: `armX` is positive ahead of the CG for every layout, so the static
 * load split, the contact points, the resting attitude and the brake arm all add
 * up the same way whether the third wheel is at the front or the back.
 *
 * The roles follow the layout too, never a wheel's name: the two mains brake, and
 * the third station — `nose` on a tricycle, `tail` on a taildragger — is the one
 * the pedal steers.
 */
export function gearStations(aircraft: Aircraft): GearStations {
  const gear = aircraft.gear;
  const tricycle = gear.layout === 'tricycle';
  const mainArmX = tricycle ? -gear.mainWheelArmBehindCg : gear.mainWheelArmAheadOfCg;
  const thirdArmX = tricycle ? gear.noseWheelArmAheadOfCg : -gear.tailWheelArmBehindCg;
  const thirdRadius = tricycle ? gear.wheelRadius : gear.tailWheelRadius;
  const main = (armY: number): WheelStation => ({
    id: armY < 0 ? 'mainLeft' : 'mainRight',
    armX: mainArmX,
    armY,
    axleDrop: gear.axleHeightBelowCg,
    tyreRadius: gear.wheelRadius,
    braked: true,
    steers: false,
  });
  return [
    main(-gear.halfTrack),
    main(gear.halfTrack),
    {
      id: tricycle ? 'nose' : 'tail',
      armX: thirdArmX,
      armY: 0,
      // The third wheel's own vertical station: a tricycle's nose wheel is on the same gear as its
      // mains, while a taildragger's tail wheel rides a short leg of its own. That difference is
      // what stands the airframe nose-up — the two drops no longer cancel in `restingPitchRad`.
      axleDrop: tricycle ? gear.axleHeightBelowCg : gear.tailWheelAxleHeightBelowCg,
      tyreRadius: thirdRadius,
      braked: false,
      steers: true,
    },
  ];
}

/**
 * The wheels this airframe has, in the solver's fixed order: the two mains and
 * the third station the layout names.
 */
export function wheelIds(aircraft: Aircraft): readonly WheelId[] {
  return gearStations(aircraft).map((station) => station.id);
}

/**
 * Wheelbase in metres: the distance between the main axle line and the third
 * wheel's, which is the two signed arms the layout declares. Derived, so it
 * cannot disagree with them, and it is the fulcrum every static load is balanced
 * on. Positive by construction: the third station is always on the far side of
 * the CG from the mains, which is what either layout means.
 */
export function wheelbase(aircraft: Aircraft): number {
  const [main, , third] = gearStations(aircraft);
  return Math.abs(main.armX - third.armX);
}

/**
 * The sign a positive pedal puts on the steering wheel's own angle.
 *
 * A pedal is a pedal: pressing the right one has to take the nose right on both
 * layouts. On a tricycle the nose wheel is ahead of the CG, so it is turned right
 * — `+1`. A tail wheel is behind the CG, and a wheel turned right back there
 * takes the tail right and the **nose left**, so the linkage turns it the other
 * way and a right pedal still yaws the nose right — `-1`. Read from the wheel's
 * own signed station rather than from what it is called.
 */
export function steeringSign(aircraft: Aircraft): 1 | -1 {
  const [, , third] = gearStations(aircraft);
  return third.armX > 0 ? 1 : -1;
}

/**
 * The tail hard point of an airframe that declares one, or `undefined`.
 *
 * Its two readers are `src/core/ground.ts`, which turns the point into the fourth contact of the
 * strip, and `src/core/damage.ts`, which scores a strike at the same point. An airframe without one
 * has no fourth contact and no fifth damage zone, which is the PA-18: its tail already rests on a
 * tail wheel («Solo el Ranger»).
 */
export function tailHardPoint(aircraft: Aircraft): TailHardPoint | undefined {
  return aircraft.tailHardPoint;
}

/** b^2 / S */
export function aspectRatio(aircraft: Aircraft): number {
  const { wingspan, wingArea } = aircraft.geometry;
  return (wingspan * wingspan) / wingArea;
}

/** S / b */
export function meanChord(aircraft: Aircraft): number {
  const { wingspan, wingArea } = aircraft.geometry;
  return wingArea / wingspan;
}

/** m / S in kg/m^2 */
export function wingLoading(aircraft: Aircraft): number {
  return aircraft.mass.allUpMass / aircraft.geometry.wingArea;
}

/** Weight in newtons. */
export function weight(aircraft: Aircraft): number {
  return aircraft.mass.allUpMass * G;
}

/**
 * CG position as a percentage of the mean chord.
 * `cgMeters` defaults to the nominal published position.
 */
export function cgPercentMac(aircraft: Aircraft, cgMeters?: number): number {
  const cg = cgMeters ?? aircraft.mass.cgFromLeadingEdge.nominal;
  return (cg / meanChord(aircraft)) * 100;
}

/** k in CD = CD0 + k CL^2, with k = 1 / (pi AR e). */
export function inducedDragFactor(aircraft: Aircraft): number {
  return 1 / (Math.PI * aspectRatio(aircraft) * aircraft.drag.oswaldEfficiency);
}

/**
 * Stall speed in m/s: sqrt(2W / (rho S CLmax)) at sea level.
 * Only as good as CLmax, which is an estimate until M0 measures it.
 */
export function stallSpeed(aircraft: Aircraft): number {
  const denominator =
    SEA_LEVEL_DENSITY * aircraft.geometry.wingArea * aircraft.lift.clMax;
  return Math.sqrt((2 * weight(aircraft)) / denominator);
}

/** Static thrust in newtons. */
export function maxStaticThrust(aircraft: Aircraft): number {
  return aircraft.thrust.thrustToWeightRatio * weight(aircraft);
}

/**
 * The label the point-mass distribution gives the powerplant. It is the station
 * the thrust acts at, so the thrust line is read off the same data the inertia
 * tensor is built from instead of being typed as an offset of its own.
 */
const MOTOR_POINT_MASS_LABEL = 'motor';

/**
 * The point the thrust acts at, as an offset from the CG in body axes.
 *
 * A tractor motor sits ahead of and above the CG — `x` positive, `z` negative
 * with Z down — so a thrust along +X there makes a moment `r x F` that is not
 * only a force through the centre of gravity. The offset is the motor's own
 * point mass, never a pair of numbers written here: move the motor in the
 * distribution and the moment moves with it.
 */
export function thrustAxisOffset(aircraft: Aircraft): Vec3 {
  const motor = aircraft.pointMasses.items.find(
    (item) => item.label === MOTOR_POINT_MASS_LABEL,
  );
  if (motor === undefined) {
    fail(`pointMasses must carry a "${MOTOR_POINT_MASS_LABEL}" station for the thrust line`);
  }
  return motor.offset;
}

/**
 * The moment the thrust makes about the CG, in body axes: `r x F` with
 * `F = (T, 0, 0)`. For the Ranger's motor 2 cm above the CG that is
 * `y = -0.02 T`, nose-down, which is the term the model used to omit.
 * A motor that is not running makes no moment at all, exactly.
 */
export function thrustMoment(aircraft: Aircraft, thrustNewtons: number): Vec3 {
  if (thrustNewtons === 0) {
    return vec3(0, 0, 0);
  }
  return cross(thrustAxisOffset(aircraft), vec3(thrustNewtons, 0, 0));
}

/** Propeller disc area in square metres: `pi D^2 / 4`. */
export function propellerDiscAreaM2(aircraft: Aircraft): number {
  const radius = 0.5 * aircraft.prop.diameter;
  return Math.PI * radius * radius;
}

/**
 * Induced velocity at the propeller disc, by axial momentum theory.
 *
 * An actuator disc doing work on the air it passes adds a uniform velocity `v_i`
 * at the disc and `2 v_i` far downstream, and the thrust is the rate of change
 * of momentum through it:
 *
 *   `T = 2 rho A v_i (V + v_i)`
 *
 * which is a quadratic in `v_i` with one positive root:
 *
 *   `v_i = (sqrt(V^2 + 2 T / (rho A)) - V) / 2`
 *
 * `V` is the freestream along the propeller's own axis. A motor making no thrust
 * moves no air (`v_i = 0`), and so does one in vacuum: a propeller with no air
 * to accelerate is not a propeller.
 */
export function inducedVelocityMs(
  aircraft: Aircraft,
  thrustNewtons: number,
  axialSpeedMs: number,
  density: number = SEA_LEVEL_DENSITY,
): number {
  if (!(thrustNewtons > 0) || !(density > 0)) {
    return 0;
  }
  const area = propellerDiscAreaM2(aircraft);
  if (!(area > 0)) {
    return 0;
  }
  const speed = axialSpeedMs > 0 ? axialSpeedMs : 0;
  const discriminant = speed * speed + (2 * thrustNewtons) / (density * area);
  return 0.5 * (Math.sqrt(discriminant) - speed);
}

/**
 * The dynamic pressure the horizontal tail sees, as a multiple of the
 * freestream's: the term this model was missing entirely.
 *
 * Three pieces, each derived:
 *
 * 1. The axial velocity in the far wake is `V + 2 v_i`, the induced velocity
 *    doubled, which is the classic actuator-disc result. The tail sits
 *    `motor.x + horizontalTailMomentArm` behind the disc — 1.03 m, four disc
 *    diameters on the Ranger — so the far field is the right reading of it, and
 *    `tests/unit/aircraft.test.ts` pins that the station is beyond three
 *    diameters so the assumption cannot drift silently.
 * 2. The tube contracts: the mass flow it carries is `A (V + v_i)`, so at the
 *    far wake its area is `A (V + v_i) / (V + 2 v_i)`. That is a consequence of
 *    continuity, not a contraction factor somebody chose.
 * 3. The tailplane is `horizontalTailSpan` wide and the tube crosses it at that
 *    contracted diameter, so `min(1, d_tube / span)` of the span sits inside the
 *    stream. The rest of the tail sees the freestream. Averaging the two over
 *    the span is the one remaining modelling choice, stated as such.
 *
 * The result is `(1 - f) + f (V + 2 v_i)^2 / V^2`: for the Ranger at 7.3 m/s with
 * the motor at full power that is about 4, so a full pull on the stick has about
 * four times the pitch authority it had with the slipstream missing. With the
 * thrust at zero it returns exactly 1 — a closed throttle moves no air, and the
 * flying tail is the plain one — and in vacuum it returns 1 as well.
 */
export function tailSlipstreamFactor(
  aircraft: Aircraft,
  thrustNewtons: number,
  axialSpeedMs: number,
  density: number = SEA_LEVEL_DENSITY,
): number {
  if (!(thrustNewtons > 0) || !(density > 0)) {
    return 1;
  }
  const speed = axialSpeedMs > 0 ? axialSpeedMs : 0;
  if (!(speed > 0)) {
    return 1;
  }
  const induced = inducedVelocityMs(aircraft, thrustNewtons, speed, density);
  const wakeSpeed = speed + 2 * induced;
  const tubeAreaRatio = (speed + induced) / wakeSpeed;
  const tubeDiameter = aircraft.prop.diameter * Math.sqrt(tubeAreaRatio);
  const immersed = Math.min(
    1,
    tubeDiameter / aircraft.geometry.horizontalTailSpan,
  );
  const wakeRatio = wakeSpeed / speed;
  return 1 - immersed + immersed * wakeRatio * wakeRatio;
}

/**
 * Pitch speed in m/s: the speed at which the propeller's blade pitch is exactly
 * used up, `pitch * rpm / 60`. Above it a propeller accelerates air backwards
 * faster than the aircraft flies forward, so it stops making thrust.
 */
export function pitchSpeed(aircraft: Aircraft): number {
  return aircraft.prop.pitch * (aircraft.thrust.designRpm / 60);
}

/**
 * Thrust lost per metre per second of airspeed, `1 / pitch speed`.
 *
 * A propeller unloads roughly linearly from its static thrust to nothing at the
 * pitch speed. The coefficient used to be a hand-written estimate of 0.35, which
 * put that zero at 2.86 m/s — below the airframe's own stall speed, so the model
 * could not hold level flight at any speed at all. Deriving it instead keeps the
 * power system and the prop in agreement.
 */
export function thrustFalloffPerMetre(aircraft: Aircraft): number {
  return 1 / pitchSpeed(aircraft);
}

/**
 * Thrust available from the powerplant at a throttle setting and an airspeed,
 * before the motor's spool-up lag.
 *
 * A propeller unloads as it starts moving through its own slipstream, so the
 * available thrust falls linearly with airspeed, reaching zero at the blade's
 * pitch speed and never going negative: a stopped propeller is a drag problem
 * for the airframe model, not a negative thrust. Both ends are airframe data,
 * not tuning knobs. The throttle is taken as already clamped into 0..1 — that
 * clamp belongs to the control layer, not to the airframe.
 */
export function thrustAvailableNewtons(
  aircraft: Aircraft,
  throttle: number,
  speedMs: number,
): number {
  if (!(throttle > 0)) {
    return 0;
  }
  const speed = speedMs > 0 ? speedMs : 0;
  const available = Math.max(0, 1 - thrustFalloffPerMetre(aircraft) * speed);
  return maxStaticThrust(aircraft) * throttle * available;
}

/**
 * Deflection angle from a published linear throw and an estimated surface chord:
 * `asin(throw / chord)`. The chord is an estimate, so the angle inherits that.
 */
export function deflectionRad(
  aircraft: Aircraft,
  channel: ControlChannel,
  rate: ControlRate,
): number {
  const millimetres = aircraft.control.maxDeflectionMm[channel][rate];
  const chord = aircraft.control.controlSurfaceChordM[channel];
  return Math.asin(Math.min(1, millimetres / 1000 / chord));
}

/** Deflection angle at the rate the owner actually flies each surface. */
export function flownDeflectionRad(
  aircraft: Aircraft,
  channel: ControlChannel,
): number {
  return deflectionRad(aircraft, channel, aircraft.control.flownRate[channel]);
}

/** True when the airframe declares a flap group at all. */
export function hasFlaps(aircraft: Aircraft): boolean {
  return aircraft.control.flaps !== undefined;
}

/**
 * The flap position the airframe will actually fly, from what a pilot asked for:
 * a lever in 0..1, where 0 is clean and 1 is the group's longest setting.
 *
 * A finite lever clamps, the way every lever in this model does. A lever the core
 * cannot place is **not** clamped to clean: `NaN` and both infinities are refused
 * by name, because a flap that silently reads as shut is the same invisible ignore
 * F2 recorded — the deflection, the increments and the HUD would all say clean
 * about a position nobody could place. The one thing it will not do is pretend: a
 * non-zero position asked of an airframe that declares no flaps is an error with
 * the field in it too.
 */
export function flapPosition(aircraft: Aircraft, requested: number): number {
  if (!Number.isFinite(requested)) {
    fail(`control flaps position ${requested} must be a finite number in 0..1`);
  }
  const position = Math.min(1, Math.max(0, requested));
  if (position !== 0 && aircraft.control.flaps === undefined) {
    fail(
      `control flaps position ${position} was requested on an aircraft that declares no flaps`,
    );
  }
  return position;
}

/**
 * The longest throw any setting selects, in millimetres: the group's maximum
 * deflection.
 *
 * Derived from the settings rather than stored beside them, so a file cannot say
 * its maximum is one number and its settings another. Zero on an airframe with no
 * flaps, which is the closed lever.
 */
export function maxFlapDeflectionMm(aircraft: Aircraft): number {
  const flaps = aircraft.control.flaps;
  if (flaps === undefined) {
    return 0;
  }
  return Math.max(
    ...FLAP_SETTINGS.map((setting) => flaps.settingsMm[setting]),
  );
}

/**
 * Where a named setting sits in the lever's own travel, 0..1: the PA-18's 20 mm
 * takeoff stop is 0.5 of its 40 mm landing stop.
 */
export function flapSettingPosition(
  aircraft: Aircraft,
  setting: FlapSetting,
): number {
  const flaps = aircraft.control.flaps;
  if (flaps === undefined) {
    fail('control flaps setting was requested on an aircraft that declares no flaps');
  }
  return flaps.settingsMm[setting] / maxFlapDeflectionMm(aircraft);
}

/**
 * Flap chord as a fraction of the wing's local chord at the flapped station,
 * `c'/c`. Zero on an airframe with no flaps: a clean wing has no flapped panel.
 */
export function flapChordFraction(aircraft: Aircraft): number {
  const flaps = aircraft.control.flaps;
  if (flaps === undefined) {
    return 0;
  }
  return flaps.controlSurfaceChordM / meanChord(aircraft);
}

/**
 * Plain-flap effectiveness `tau` of the flap chord ratio, the classic
 * DATCOM/Roskam two-dimensional result:
 *
 *   `theta = acos(2 c'/c - 1)`, `tau = 1 - (theta - sin theta) / pi`
 *
 * It runs from 0 for a flap of no chord to 1 for a full-chord one, and it is the
 * share of the flap's angle the wing actually sees. It is geometry only: no
 * coefficient is chosen here. Zero on an airframe with no flaps.
 */
export function flapEffectiveness(aircraft: Aircraft): number {
  if (aircraft.control.flaps === undefined) {
    return 0;
  }
  const theta = Math.acos(2 * flapChordFraction(aircraft) - 1);
  return 1 - (theta - Math.sin(theta)) / Math.PI;
}

/**
 * The flap's deflection angle in radians at a lever position, `asin(throw / c')`
 * with the throw scaled to the group's longest setting.
 *
 * A closed lever is exactly 0 rad, and an airframe with no flaps cannot be asked
 * for anything else. The throw itself comes from the settings the file declares,
 * and the chord that turns it into an angle is the flap's own.
 */
export function flapDeflectionRad(aircraft: Aircraft, requested: number): number {
  const position = flapPosition(aircraft, requested);
  const flaps = aircraft.control.flaps;
  if (flaps === undefined || position === 0) {
    return 0;
  }
  const millimetres = maxFlapDeflectionMm(aircraft) * position;
  return Math.asin(
    Math.min(1, millimetres / 1000 / flaps.controlSurfaceChordM),
  );
}

/**
 * Inertia tensor about the CG from the declared point-mass distribution.
 * Off-diagonal terms are the negated products of inertia, so the returned
 * object is symmetric by construction.
 */
export function inertiaTensor(aircraft: Aircraft): InertiaTensor {
  let ixx = 0;
  let iyy = 0;
  let izz = 0;
  let ixy = 0;
  let ixz = 0;
  let iyz = 0;

  for (const { mass, offset } of aircraft.pointMasses.items) {
    ixx += mass * (offset.y * offset.y + offset.z * offset.z);
    iyy += mass * (offset.x * offset.x + offset.z * offset.z);
    izz += mass * (offset.x * offset.x + offset.y * offset.y);
    ixy -= mass * offset.x * offset.y;
    ixz -= mass * offset.x * offset.z;
    iyz -= mass * offset.y * offset.z;
  }

  return { ixx, iyy, izz, ixy, ixz, iyz, iyx: ixy, izx: ixz, izy: iyz };
}

/** Every derived quantity, recomputed on each call so no caller can corrupt it. */
export function deriveAll(aircraft: Aircraft): Derived {
  return {
    aspectRatio: aspectRatio(aircraft),
    meanChord: meanChord(aircraft),
    wingLoading: wingLoading(aircraft),
    weightNewtons: weight(aircraft),
    cgPercentMac: cgPercentMac(aircraft),
    inducedDragFactor: inducedDragFactor(aircraft),
    stallSpeed: stallSpeed(aircraft),
    maxStaticThrustNewtons: maxStaticThrust(aircraft),
    flownDeflectionRad: {
      aileron: flownDeflectionRad(aircraft, 'aileron'),
      elevator: flownDeflectionRad(aircraft, 'elevator'),
      rudder: flownDeflectionRad(aircraft, 'rudder'),
    },
    inertia: inertiaTensor(aircraft),
  };
}
