import { inertiaTensor, maxStaticThrust, meanChord, tailHardPoint, thrustAxisOffset, type Aircraft } from './aircraft';
import { STILL_AIR, type Atmosphere } from './atmosphere';
import type { ControlInputs } from './forces';
import { add, cross, dot, magnitude, normalize, rotateBodyToWorld, rotateWorldToBody, scale, vec3, type Vec3 } from './frames';
import { contactOffsets, GROUND_PLANE_Z, type GroundMotion } from './ground';
import { solveInertia } from './rigid-body';
import { FIXED_STEP_SECONDS, step, type FlightState } from './simulation';
import zones from '../data/damage/zones.json' with { type: 'json' };

export type DamageZone = keyof typeof zones;
/** Immutable per-flight severity: zero is intact, one is destroyed. */
export type DamageState = Readonly<Record<DamageZone, number>>;

export interface ImpactEvent {
  readonly zone: DamageZone;
  /** Estimated normal contact energy, joules. */
  readonly energyJ: number;
  /** World NED contact position, metres, projected onto the strip. */
  readonly point: Vec3;
}

export interface DamageStep {
  readonly state: FlightState;
  readonly damage: DamageState;
  readonly impacts: readonly ImpactEvent[];
}

export function createDamageState(): DamageState {
  return Object.freeze({ wing: 0, gear: 0, propeller: 0, motorMount: 0, tail: 0 });
}

/** Energy above one threshold is cumulative; two thresholds in one hit destroy an intact zone. */
export function recordImpact(
  damage: DamageState,
  zone: DamageZone,
  energyJ: number,
  thresholdScale = 1,
): DamageState {
  const threshold = zones[zone].thresholdJ * thresholdScale;
  if (!Number.isFinite(threshold) || threshold <= 0 || !Number.isFinite(energyJ) || energyJ <= threshold || damage[zone] === 1) {
    return damage;
  }
  const severity = Math.min(1, damage[zone] + (energyJ - threshold) / threshold);
  return Object.freeze({ ...damage, [zone]: severity });
}

export function hasCriticalDamage(damage: DamageState): boolean {
  return Object.keys(zones).some((key) => {
    const zone = key as DamageZone;
    return zones[zone].critical && damage[zone] >= 1;
  });
}

export function hasLostPropeller(damage: DamageState): boolean {
  return damage.propeller >= 1;
}

function powerFraction(damage: DamageState): number {
  return (1 - damage.propeller * zones.propeller.degradation.thrustLoss) *
    (1 - damage.motorMount * zones.motorMount.degradation.thrustLoss);
}

// Stable derived instances let the core's trim memo survive subsequent steps with the same damage.
const degraded = new WeakMap<Aircraft, WeakMap<DamageState, Aircraft>>();

/** Always derive from the pristine configured airframe, never from a previous degraded copy. */
export function degradedAircraft(aircraft: Aircraft, damage: DamageState): Aircraft {
  if (
    damage.wing === 0 &&
    damage.gear === 0 &&
    damage.propeller === 0 &&
    damage.motorMount === 0 &&
    damage.tail === 0
  ) {
    return aircraft;
  }
  let byDamage = degraded.get(aircraft);
  const cached = byDamage?.get(damage);
  if (cached !== undefined) return cached;

  const lift = 1 - damage.wing * zones.wing.degradation.liftLoss;
  const result: Aircraft = Object.freeze({
    ...aircraft,
    lift: Object.freeze({
      ...aircraft.lift,
      cl0: aircraft.lift.cl0 * lift,
      clAlphaPerRad: aircraft.lift.clAlphaPerRad * lift,
      clMax: aircraft.lift.clMax * lift,
      postStallSlopePerRad: aircraft.lift.postStallSlopePerRad * lift,
    }),
    drag: Object.freeze({ ...aircraft.drag, cd0: aircraft.drag.cd0 + damage.wing * zones.wing.degradation.extraCd0 }),
    thrust: Object.freeze({ ...aircraft.thrust, thrustToWeightRatio: aircraft.thrust.thrustToWeightRatio * powerFraction(damage) }),
    gear: Object.freeze({
      ...aircraft.gear,
      rollingResistanceCoefficient: aircraft.gear.rollingResistanceCoefficient + damage.gear * zones.gear.degradation.extraRollingResistance,
      steeringLimitRad: aircraft.gear.steeringLimitRad * (1 - damage.gear * zones.gear.degradation.steeringLoss),
    }),
    // The fifth zone's whole delta: a bent elevator and rudder hinge line costs **control
    // effectiveness**, the two factors `derivatives.ts` builds `Cm_delta_e` and `Cn_delta_r`
    // from. Nothing else moves — the mass distribution, the wings, the gear, the powerplant —
    // which is plan R5's «parameter deltas only, per flight, no debris» spent honestly: a
    // damaged tail makes the aeroplane harder to rotate and to hold straight, and it does not
    // turn into a different aeroplane. The untouched object is carried by reference when the
    // tail is intact, so the four zones the model had before produce exactly the airframe they
    // produced before.
    derivatives:
      damage.tail === 0
        ? aircraft.derivatives
        : Object.freeze({
            ...aircraft.derivatives,
            elevatorEffectiveness:
              aircraft.derivatives.elevatorEffectiveness *
              (1 - damage.tail * zones.tail.degradation.elevatorLoss),
            rudderEffectiveness:
              aircraft.derivatives.rudderEffectiveness *
              (1 - damage.tail * zones.tail.degradation.rudderLoss),
          }),
  });

  if (Object.isFrozen(aircraft) && Object.isFrozen(damage)) {
    if (byDamage === undefined) {
      byDamage = new WeakMap();
      degraded.set(aircraft, byDamage);
    }
    byDamage.set(damage, result);
  }
  return result;
}

// The pitch-moment calibration uses powered trim. For a dead-stick step keep
// the airframe's nominal thrust data for that calibration, not for propulsion.
const deadStickAirframes = new WeakMap<Aircraft, Aircraft>();

function deadStickAirframe(aircraft: Aircraft, effective: Aircraft): Aircraft {
  let result = deadStickAirframes.get(effective);
  if (result === undefined) {
    result = Object.freeze({ ...effective, thrust: aircraft.thrust });
    deadStickAirframes.set(effective, result);
  }
  return result;
}

function capThrust(aircraft: Aircraft, damage: DamageState, state: FlightState): FlightState {
  const fraction = powerFraction(damage);
  if (fraction === 1) return state;
  const thrust = fraction === 0 ? 0 : Math.min(state.thrust, maxStaticThrust(aircraft) * fraction);
  return thrust === state.thrust ? state : { ...state, thrust };
}

const UP = vec3(0, 0, -1);
const DOWN = vec3(0, 0, 1);
const NEW_CONTACT_CLEARANCE_M = 1e-6;
// Provisional collision proxies: use a rear tip station (CG behind LE), a swept prop
// disc, and a spinner tip a third of a radius ahead of it. Not a render mesh.
const TIP_CHORD_FRACTION = 0.75;
const SPINNER_LENGTH_PER_RADIUS = 0.33;
// The wheel solver lands using a linearized clearance, so its integrated pose can retain
// small second-order clearance errors. This tolerance is for recording wheel hits only.
const WHEEL_CLEARANCE_TOLERANCE_M = 0.001;

function pointAt(motion: GroundMotion, offset: Vec3): Vec3 {
  return add(motion.position, rotateBodyToWorld(motion.attitude, offset));
}

function onPlane(point: Vec3): Vec3 {
  return vec3(point.x, point.y, GROUND_PLANE_Z);
}

function approachSpeed(motion: GroundMotion, offset: Vec3): number {
  return motion.velocity.z + rotateBodyToWorld(motion.attitude, cross(motion.rates, offset)).z;
}

function normalResponse(aircraft: Aircraft, motion: GroundMotion, offset: Vec3) {
  const upBody = rotateWorldToBody(motion.attitude, UP);
  const arm = cross(offset, upBody);
  const angular = solveInertia(inertiaTensor(aircraft), arm);
  return { angular, inverseMass: 1 / aircraft.mass.allUpMass + dot(angular, arm) };
}

/**
 * Score the strongest hit of one kind of ground contact: the wheels' tyres, or the tail's own point.
 *
 * For a contact that reached the plane, estimate the normal approach energy lost between step
 * samples. This does not distinguish load sharing, friction or aerodynamic changes from the contact
 * impulse. `zone` names which contact is being scored, and its threshold is the one that applies —
 * the wheels' and the tail's are separate provisional numbers, so the same reading scales two
 * different structures.
 */
function contactImpact(
  aircraft: Aircraft,
  zone: DamageZone,
  offsets: readonly Vec3[],
  before: FlightState,
  after: FlightState,
  thresholdScale: number,
): ImpactEvent | undefined {
  const threshold = zones[zone].thresholdJ * thresholdScale;
  let hardest: ImpactEvent | undefined;
  for (const offset of offsets) {
    const point = pointAt(after, offset);
    if (Math.abs(point.z - GROUND_PLANE_Z) > WHEEL_CLEARANCE_TOLERANCE_M) continue;
    const incoming = Math.max(0, approachSpeed(before, offset));
    const remaining = Math.max(0, approachSpeed(after, offset));
    const speedSquaredLost = incoming ** 2 - remaining ** 2;
    if (0.5 * speedSquaredLost * aircraft.mass.allUpMass <= threshold) continue;
    const { inverseMass } = normalResponse(aircraft, before, offset);
    const energyJ = 0.5 * speedSquaredLost / inverseMass;
    if (energyJ > threshold && (hardest === undefined || energyJ > hardest.energyJ)) {
      hardest = { zone, energyJ, point: onPlane(point) };
    }
  }
  return hardest;
}

/**
 * Score just the strongest wheel hit, on the gear's zone.
 */
function wheelImpact(
  aircraft: Aircraft,
  offsets: readonly Vec3[],
  before: FlightState,
  after: FlightState,
  thresholdScale: number,
): ImpactEvent | undefined {
  return contactImpact(aircraft, 'gear', offsets, before, after, thresholdScale);
}

/**
 * The structural stations: the points the model hits the strip with that no wheel and no ground
 * contact of their own resolves.
 *
 * The tail is deliberately **not** here. An airframe that declares a tail hard point has that
 * contact solved by `ground.ts`, with the wheels, inside `step` — so an impulse here would push the
 * same point twice, and the approach it would score has already been taken away by the time this
 * list is sampled. Its strike is scored the way the gear's is, from the two steps (see
 * `contactImpact`), at the same point in the data. What is left below are the proxies that have no
 * contact of their own: the wing tips, the spinner tip and the swept prop disc. Fuselage strikes
 * other than the declared tail point are still not resolved.
 */
type StructuralZone = Exclude<DamageZone, 'gear' | 'tail'>;
interface Station {
  readonly zone: StructuralZone;
  readonly offset: Vec3;
}

function structuralStations(aircraft: Aircraft, motion: GroundMotion, motor: Vec3): readonly Station[] {
  const radius = aircraft.prop.diameter / 2;
  const down = rotateWorldToBody(motion.attitude, DOWN);
  const rim = scale(normalize(vec3(0, down.y, down.z)), radius);
  const tipX = aircraft.mass.cgFromLeadingEdge.nominal - TIP_CHORD_FRACTION * meanChord(aircraft);
  const halfSpan = aircraft.geometry.wingspan / 2;
  return [
    { zone: 'wing', offset: vec3(tipX, -halfSpan, 0) },
    { zone: 'wing', offset: vec3(tipX, halfSpan, 0) },
    { zone: 'motorMount', offset: add(motor, vec3(SPINNER_LENGTH_PER_RADIUS * radius, 0, 0)) },
    { zone: 'propeller', offset: add(motor, rim) },
  ];
}

/**
 * Opt-in fixed step; ordinary `step` is unchanged. Use the pristine configured
 * aircraft and the last returned damage, or `createDamageState()` on a new flight.
 * `thresholdScale` accepts the configuration's existing material proxy (default foam).
 * The caller owns critical-flight termination, per-frame event aggregation and reset.
 *
 * Split solve: wheels **and the declared tail hard point** are still solved by `step`. Structural
 * contacts are sampled at the resulting pose (not continuous collision detection), with a fixed
 * ordering for ties. A frictionless, zero-restitution point impulse removes normal approach
 * and transfers torque through the full inertia tensor. Plane projection removes
 * any positional overlap without adding energy. Coupled contacts, blade phase, fuselage strikes at
 * any point other than a declared tail hard point, and aerostructural failure are not resolved in
 * this provisional model.
 */
export function stepWithDamage(
  aircraft: Aircraft,
  state: FlightState,
  controls: ControlInputs,
  damage: DamageState,
  atmosphere: Atmosphere = STILL_AIR,
  brakes = 0,
  thresholdScale = 1,
): DamageStep {
  if (!Number.isFinite(thresholdScale) || thresholdScale <= 0) {
    throw new RangeError('damage threshold scale must be positive and finite');
  }
  const effective = degradedAircraft(aircraft, damage);
  const deadStick = powerFraction(damage) === 0;
  const next = step(
    deadStick ? deadStickAirframe(aircraft, effective) : effective,
    capThrust(aircraft, damage, state),
    deadStick ? { ...controls, throttle: 0 } : controls,
    atmosphere,
    brakes,
  );
  const motor = thrustAxisOffset(aircraft);
  const reach = Math.max(aircraft.geometry.wingspan / 2 + meanChord(aircraft), magnitude(motor) + aircraft.prop.diameter / 2);
  // contactOffsets exports a NaN sentinel for the wheel that this layout does not have.
  const wheels = Object.values(contactOffsets(aircraft)).filter((offset) => Number.isFinite(offset.x));
  const wheelReach = Math.max(...wheels.map(magnitude));
  // The tail hard point, when the airframe declares one: it reaches far enough aft that the wheels'
  // own reach is not what decides whether this step is near the strip.
  const tail = tailHardPoint(aircraft)?.offset;
  const groundReach = tail === undefined ? wheelReach : Math.max(wheelReach, magnitude(tail));
  if (next.position.z + Math.max(reach, groundReach) < GROUND_PLANE_Z - WHEEL_CLEARANCE_TOLERANCE_M) {
    return { state: next, damage, impacts: [] };
  }

  let motion = next;
  let accumulated = damage;
  const impacts: ImpactEvent[] = [];
  const gear = wheelImpact(aircraft, wheels, state, next, thresholdScale);
  if (gear !== undefined) {
    impacts.push(gear);
    accumulated = recordImpact(accumulated, gear.zone, gear.energyJ, thresholdScale);
  }
  // The tail strike, scored exactly the way the wheels' is and for the same reason: the contact
  // itself belongs to `ground.ts`, so all that is left to do here is measure what it absorbed. An
  // airframe with no hard point has nothing to score, which is the PA-18. An airframe on its back
  // scores nothing here because the solver gives it no tail contact to absorb.
  if (tail !== undefined) {
    const tailHit = contactImpact(aircraft, 'tail', [tail], state, next, thresholdScale);
    if (tailHit !== undefined) {
      impacts.push(tailHit);
      accumulated = recordImpact(accumulated, tailHit.zone, tailHit.energyJ, thresholdScale);
    }
  }

  let depth = 0;
  for (const { zone, offset } of structuralStations(aircraft, next, motor)) {
    if (zone === 'propeller' && hasLostPropeller(damage)) continue;
    const point = pointAt(next, offset);
    if (point.z < GROUND_PLANE_Z) continue;
    depth = Math.max(depth, point.z - GROUND_PLANE_Z);
    const speed = approachSpeed(motion, offset);
    if (speed <= 0) continue;
    const { angular, inverseMass } = normalResponse(aircraft, motion, offset);
    const impulse = speed / inverseMass;
    const energyJ = 0.5 * impulse * speed;
    const changed = recordImpact(accumulated, zone, energyJ, thresholdScale);
    // A resting contact still supports the model but is not a new impact on each tick.
    if (pointAt(state, offset).z < GROUND_PLANE_Z - NEW_CONTACT_CLEARANCE_M || changed !== accumulated) {
      impacts.push({ zone, energyJ, point: onPlane(point) });
    }
    accumulated = changed;
    motion = {
      ...motion,
      velocity: add(motion.velocity, scale(UP, impulse / aircraft.mass.allUpMass)),
      rates: add(motion.rates, scale(angular, impulse)),
    };
  }
  if (depth > 0) motion = { ...motion, position: add(motion.position, scale(UP, depth)) };
  // A newly damaged prop cannot carry its pre-impact thrust into the next tick.
  return { state: capThrust(aircraft, accumulated, motion), damage: accumulated, impacts };
}
