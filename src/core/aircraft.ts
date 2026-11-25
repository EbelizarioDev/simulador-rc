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

export interface ControlSurfaceChords extends Sourced {
  readonly aileron: number;
  readonly elevator: number;
  readonly rudder: number;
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
 * The tricycle gear as geometry and as friction. Signs follow the body frame:
 * X forward, Y right, Z down, so "behind the CG" and "below the CG" are stored
 * as positive magnitudes with a named direction rather than as signed offsets —
 * the one place in this file where a sign cannot be misread.
 *
 * The wheelbase, the contact points, the rest height and the static load split
 * are all derived in `src/core/ground.ts`; they are never stored.
 */
export interface GearParams extends Sourced {
  /** Distance from the CG to the main axle, aft. Positive. */
  readonly mainWheelArmBehindCg: number;
  /** Distance from the CG to the nose axle, forward. Positive. */
  readonly noseWheelArmAheadOfCg: number;
  /** Centreline to a main axle. Positive. */
  readonly halfTrack: number;
  /** Tyre radius: the contact point sits one radius below the axle. */
  readonly wheelRadius: number;
  /** CG to the axle line, downward. The contact points sit one radius below it. */
  readonly axleHeightBelowCg: number;
  /** Tyre friction coefficient, the cap on the force a wheel can transmit. */
  readonly tyreFrictionCoefficient: number;
  /** Rolling resistance as a fraction of the wheel load. */
  readonly rollingResistanceCoefficient: number;
  /** Brake torque per braked (main) wheel. The tyre caps what reaches the strip. */
  readonly brakeTorquePerWheelNm: number;
  /** Stop-to-stop nose-wheel steer angle, radians. */
  readonly steeringLimitRad: number;
}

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

  const aircraft: Aircraft = {
    name,
    geometry: group<Geometry>(record, 'geometry'),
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
    gear: group<GearParams>(record, 'gear'),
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
  const { gear } = aircraft;
  // A tricycle gear is a nose wheel ahead of the CG and the mains behind it. Get
  // that backwards and the airframe would be a taildragger wearing the wrong
  // wheels, so the two arms are checked as signs rather than as magnitudes.
  if (!(gear.mainWheelArmBehindCg > 0) || !(gear.noseWheelArmAheadOfCg > 0)) {
    fail('gear wheel arms must be positive, mains behind the CG and nose ahead of it');
  }
  if (!(gear.halfTrack > 0)) {
    fail('gear halfTrack must be positive');
  }
  if (!(gear.wheelRadius > 0)) {
    fail('gear wheelRadius must be positive');
  }
  if (!(gear.axleHeightBelowCg > 0)) {
    fail('gear axleHeightBelowCg must be positive');
  }
  if (!(gear.tyreFrictionCoefficient > 0) || !(gear.tyreFrictionCoefficient <= 1.5)) {
    fail('gear tyreFrictionCoefficient must be inside 0..1.5');
  }
  if (
    !(gear.rollingResistanceCoefficient >= 0) ||
    !(gear.rollingResistanceCoefficient < gear.tyreFrictionCoefficient)
  ) {
    fail('gear rollingResistanceCoefficient must be non-negative and below the tyre friction');
  }
  if (!(gear.brakeTorquePerWheelNm >= 0)) {
    fail('gear brakeTorquePerWheelNm must be non-negative');
  }
  if (!(gear.steeringLimitRad > 0) || !(gear.steeringLimitRad < Math.PI / 2)) {
    fail('gear steeringLimitRad must be inside 0..pi/2');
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

  return deepFreeze(aircraft);
}

/**
 * Wheelbase in metres: the distance from the nose axle to the main axle, which
 * is the two arms the data file declares. Derived, so it cannot disagree with
 * them, and it is the fulcrum every static load is balanced on.
 */
export function wheelbase(aircraft: Aircraft): number {
  return aircraft.gear.mainWheelArmBehindCg + aircraft.gear.noseWheelArmAheadOfCg;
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
