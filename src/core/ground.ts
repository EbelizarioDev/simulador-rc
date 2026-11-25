/**
 * Ground contact: an infinite flat plane and three rigid wheels.
 *
 * The owner chose the minimal honest ground model (T6c): one infinite flat plane,
 * three rigid wheels with rolling friction, brakes on the mains and a nose wheel
 * steered by the rudder. No suspension, no tyre compliance, no damage and no
 * tipping model. Without it the takeoff run, the rollout and the landing cannot
 * be measured at all, which is why §7.8 of the calibration document has been
 * waiting.
 *
 * Frames (see `units.ts`): the world frame is NED, so the ground is the plane
 * `z = 0`, altitude is `-z`, and "height above the plane" below is `-z` of the
 * contact point. The body frame is X forward, Y right, Z down.
 *
 * **Rigid wheels mean velocity-level contact, not springs.** A stiff spring is
 * how a game gets a wheel; it is also how it gets a wheel that sinks, bounces and
 * jitters, none of which can be compared against the owner's strip. Every step
 * is therefore resolved as an impulse:
 *
 * - The normal impulse is **unilateral**: it can only push. A wheel bearing no
 *   load gets no friction either, because the friction cap is `mu * N` and `N` is
 *   that same impulse. Restitution is zero, so a wheel that arrives at the plane
 *   stops there instead of giving the approach back.
 * - The impulse is chosen so that the contact point ends the step exactly *on*
 *   the plane: the allowed approach rate is `height / dt`, so a wheel one
 *   millimetre up may still fall that millimetre this step and no further. That
 *   is what makes the wheel rigid rather than springy — it never penetrates, so
 *   there is nothing to repair afterwards.
 * - Coulomb friction at each wheel only ever cancels slip, never creates it, and
 *   is capped by `mu * N` of the same step. Rolling resistance opposes the wheel's
 *   own forward slip up to a small fraction of that cap; the brake asks for
 *   `torque / radius` and the tyre caps it. The nose wheel steers, so its friction
 *   axes rotate by the steer angle and its lateral grip becomes the yaw moment a
 *   pilot feels as nosewheel authority.
 *
 * Three co-planar contacts couple pitch and roll — load one wheel and the other
 * two change — so the impulses are swept a fixed number of times (Gauss-Seidel)
 * instead of solved in one pass. It is deterministic: same state, same inputs,
 * same impulses in the same order, every time.
 *
 * **Inert while airborne.** With every wheel clear of the plane this module
 * returns the motion it was given, untouched, and reports zero load. Nothing is
 * clamped, nudged or re-normalised, so an airborne trajectory is bit-identical to
 * the one the rigid-body integrator produced.
 *
 * Not modelled, deliberately: the friction circle (lateral and longitudinal
 * demand are each capped by `mu * N`, which over-states what a tyre can do in
 * combination), tyre slip ratio and slip angle, wheel spin-up inertia, and
 * anything that breaks. If a bad input flips the airframe, it flips.
 */

import { inertiaTensor, weight, wheelbase, type Aircraft } from './aircraft';
import {
  FORWARD,
  RIGHT,
  add,
  cross,
  dot,
  rotateBodyToWorld,
  rotateWorldToBody,
  scale,
  vec3,
  type Quat,
  type Vec3,
} from './frames';
import { solveInertia } from './rigid-body';

/** The ground: the plane `z = 0` in NED. Height above it is `-z`. */
export const GROUND_PLANE_Z = 0;

/** The three wheels, in the fixed order the solver visits them. */
export type WheelId = 'mainLeft' | 'mainRight' | 'nose';

/** Fixed order, so a step is reproducible down to the order of its arithmetic. */
export const WHEEL_IDS: readonly WheelId[] = ['mainLeft', 'mainRight', 'nose'];

/** Which wheels carry a brake. A tricycle brakes on the mains. */
const BRAKED: readonly WheelId[] = ['mainLeft', 'mainRight'];

/** Normal load at each wheel, newtons. Never negative: a wheel cannot pull. */
export interface WheelLoads {
  readonly mainLeft: number;
  readonly mainRight: number;
  readonly nose: number;
}

/** No load anywhere: the answer while airborne. */
export const NO_LOADS: WheelLoads = { mainLeft: 0, mainRight: 0, nose: 0 };

/** What the contact solver needs to know about how the airframe is moving. */
export interface GroundMotion {
  readonly position: Vec3;
  readonly velocity: Vec3;
  readonly attitude: Quat;
  readonly rates: Vec3;
}

/** The ground's own two inputs, which are not on the pilot's stick. */
export interface GroundInputs {
  /** Rudder pedal, -1..+1. The nose wheel steers with it. */
  readonly rudder: number;
  /** Wheel brake, 0 = rolling free, 1 = full pedal. The mains only. */
  readonly brakes: number;
}

/** Hands off, feet off: the ground state a rolling airframe is in by itself. */
export const ROLLING_FREE: GroundInputs = { rudder: 0, brakes: 0 };

/** What one step of ground contact did. */
export interface GroundContact {
  /** Velocity after the contact impulses, in world (NED) axes. */
  readonly velocity: Vec3;
  /** Body rates after the contact impulses, rad/s. */
  readonly rates: Vec3;
  /** Normal load at each wheel over this step, newtons. */
  readonly loads: WheelLoads;
  /** False when no wheel is touching: the airframe is flying, not rolling. */
  readonly inContact: boolean;
}

/** Up, in world axes. NED puts it at -Z. */
const UP: Vec3 = vec3(0, 0, -1);

/**
 * How far below the plane a wheel may be and still count as contact.
 *
 * It bounds nothing physical — the solver stops the approach before the position
 * moves, so the deepest penetration it produces is 7.1e-5 m, the integrator's
 * second-order error while the attitude rotates, measured with full elevator from
 * 7 m/s at 0.8 throttle: the airframe is still on its wheels when a main dips
 * lowest at 0.79 s and lifts off at 1.9 s, and that case is the last row of the
 * sweep in `ground.test.ts`. It bounds *broken input*: an airframe whose contact
 * points are inside the ground is not landing, it was spawned there, and the
 * plane is not a safety net that shoots it back out. Five millimetres is seventy
 * times that worst case and a thirty-eighth of the gear's own height.
 */
const CONTACT_ENVELOPE_M = 0.005;

/**
 * Gauss-Seidel sweeps per step. Three contacts on one rigid body are coupled
 * through pitch and roll, so one pass leaves a residual rate and the loads do not
 * even sum to the weight. The residual falls by three orders per ten sweeps:
 * measured over a ten-second rest, ten sweeps drift 8.9e-6 m, twenty 2.6e-9 m and
 * thirty 7.7e-13 m, with the attitude exactly unchanged. Thirty is the last of
 * those, and a grounded step still costs ~27-33 us over 20,000-step runs on this
 * host (38-46 us measured independently on another), which no scenario notices:
 * a step taken in the air is 1.1-1.3 us, because the airborne rejection below
 * means it never runs a sweep at all.
 */
const CONTACT_SWEEPS = 30;

/** A unit direction with the answer to "what does a unit impulse along it do?". */
interface Response {
  readonly direction: Vec3;
  /** Velocity change per unit impulse, m/s per N s. */
  readonly linear: Vec3;
  /** Angular-rate change per unit impulse. */
  readonly angular: Vec3;
  /** Effective inverse mass along `direction`: d(rate)/d(impulse). */
  readonly inverseMass: number;
}

/** One wheel's geometry and state for this step. */
interface WheelContact {
  readonly id: WheelId;
  /** Body offset from the CG to the contact point: fixed, because the wheel is. */
  readonly offset: Vec3;
  /** Height above the plane, metres. Negative means below it. */
  readonly height: number;
  readonly normal: Response;
  /** Along the wheel's own rolling direction. */
  readonly heading: Response;
  /** Across it: the direction a rolling tyre refuses to travel. */
  readonly lateral: Response;
  /** What the brake can ask the tyre for, newtons. Zero on an unbraked wheel. */
  readonly brakeForce: number;
  /** Accumulated impulses this step. Clamped, never merely incremented. */
  normalImpulse: number;
  forwardImpulse: number;
  lateralImpulse: number;
}

/** A pedal or lever held inside its range; a broken input is centred. */
function clamp(value: number, low: number, high: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(high, Math.max(low, value));
}

/**
 * The three contact points in body axes: the axle plus one radius straight down.
 *
 * Because the wheels are rigid, a contact point does not move relative to the
 * airframe — no suspension travel, no tyre deflection, no tilt with the body. That
 * is the whole geometry the model needs: three fixed points, and the plane.
 */
export function contactOffsets(
  aircraft: Aircraft,
): Readonly<Record<WheelId, Vec3>> {
  const gear = aircraft.gear;
  const below = gear.axleHeightBelowCg + gear.wheelRadius;
  return {
    mainLeft: vec3(-gear.mainWheelArmBehindCg, -gear.halfTrack, below),
    mainRight: vec3(-gear.mainWheelArmBehindCg, gear.halfTrack, below),
    nose: vec3(gear.noseWheelArmAheadOfCg, 0, below),
  };
}

/**
 * Height of each contact point above the plane, in metres. Negative means the
 * point is below it — which, for a rigid wheel, is a state the solver never
 * produces and only a hand-written initial condition can create.
 */
export function clearances(
  aircraft: Aircraft,
  motion: GroundMotion,
): Record<WheelId, number> {
  const offsets = contactOffsets(aircraft);
  const heights = {} as Record<WheelId, number>;
  for (const id of WHEEL_IDS) {
    const world = add(motion.position, rotateBodyToWorld(motion.attitude, offsets[id]));
    heights[id] = GROUND_PLANE_Z - world.z;
  }
  return heights;
}

/**
 * CG height above the plane with all three wheels resting on it: the axle drop
 * plus one tyre radius. Derived, so levelling the gear is a data change and not a
 * second number to keep in step.
 */
export function restHeight(aircraft: Aircraft): number {
  return aircraft.gear.axleHeightBelowCg + aircraft.gear.wheelRadius;
}

/**
 * Nose-wheel steer angle in radians, positive to the right. The pedal is held
 * inside +-1 the same way `forces.ts` holds the stick, and the linkage's stop is
 * the airframe's own limit rather than a number the caller can exceed.
 */
export function steerAngle(aircraft: Aircraft, rudder: number): number {
  return clamp(rudder, -1, 1) * aircraft.gear.steeringLimitRad;
}

/**
 * Static load split from the wheel arms alone.
 *
 * The CG is the fulcrum on the wheelbase, so the nose carries
 * `mainArm / wheelbase` of the weight and the two mains the rest, half each:
 * 0.094 / 0.550 = 17.1 % on the nose, 41.5 % on each main. That is the Cessna
 * 152's own split, and the reason a tricycle gear exists — the nose wheel is
 * deliberately the light one, so it can steer without carrying the aeroplane.
 *
 * An analytic answer, used to check the solver's; the loads a step reports come
 * from the impulses, not from this.
 */
export function staticWheelLoads(aircraft: Aircraft): WheelLoads {
  const total = weight(aircraft);
  const nose = (total * aircraft.gear.mainWheelArmBehindCg) / wheelbase(aircraft);
  const main = (total - nose) / 2;
  return { mainLeft: main, mainRight: main, nose };
}

/** What a unit impulse along `direction` at `offset` does to the rigid body. */
function response(
  tensor: ReturnType<typeof inertiaTensor>,
  inverseMass: number,
  offset: Vec3,
  direction: Vec3,
): Response {
  const angular = solveInertia(tensor, cross(offset, direction));
  return {
    direction,
    linear: scale(direction, inverseMass),
    angular,
    inverseMass: inverseMass + dot(direction, cross(angular, offset)),
  };
}

/**
 * The largest distance from the CG to a contact point: how far the gear reaches.
 *
 * Only used to reject the airborne case, and computed from the data rather than by
 * iterating the three points, so the rejection costs no allocation: a step taken
 * at altitude is the common case for every scenario and every test in this
 * repository, and it must not pay for the ground it is not touching.
 */
function gearReach(aircraft: Aircraft): number {
  const gear = aircraft.gear;
  const below = gear.axleHeightBelowCg + gear.wheelRadius;
  const main = Math.sqrt(
    gear.mainWheelArmBehindCg * gear.mainWheelArmBehindCg +
      gear.halfTrack * gear.halfTrack +
      below * below,
  );
  const nose = Math.sqrt(
    gear.noseWheelArmAheadOfCg * gear.noseWheelArmAheadOfCg + below * below,
  );
  return Math.max(main, nose);
}

/**
 * Resolve one step of ground contact against the motion handed in.
 *
 * Pure: `motion` and `inputs` are never mutated, and the same arguments always
 * produce the same velocities, rates and loads. When no wheel reaches the plane
 * the motion is returned unchanged, by reference and by value.
 */
export function resolveGround(
  aircraft: Aircraft,
  motion: GroundMotion,
  inputs: GroundInputs,
  dt: number,
): GroundContact {
  /** Flying, not rolling: the motion comes back by reference, untouched. */
  const flying = (): GroundContact => ({
    velocity: motion.velocity,
    rates: motion.rates,
    loads: NO_LOADS,
    inContact: false,
  });

  // An airframe further from the plane than the gear reaches cannot touch it, so
  // this is the whole airborne path: one subtraction and one comparison. Both
  // sides of it matter — above the gear's reach is flight, and below it is a state
  // no step of this model produces.
  if (Math.abs(GROUND_PLANE_Z - motion.position.z) > gearReach(aircraft)) {
    return flying();
  }

  const gear = aircraft.gear;
  const offsets = contactOffsets(aircraft);
  const steer = steerAngle(aircraft, inputs.rudder);
  const brakes = clamp(inputs.brakes, 0, 1);

  // The solver works in the **body** frame, because that is where the inertia
  // tensor and the contact offsets live and where an impulse's angular part is
  // cheap to evaluate. Only the heights are world-frame questions: the plane is a
  // world plane, so "up" is rotated into the body for the normal and for the
  // contact-point rates, and the result is rotated back out at the end.
  const up = rotateWorldToBody(motion.attitude, UP);
  // A wheel rolls along its own heading and refuses to slide across it. The mains
  // point straight ahead; the nose wheel points where the pedal put it, which is
  // the whole of the steering model.
  const steeredHeading = vec3(Math.cos(steer), Math.sin(steer), 0);
  const steeredLateral = vec3(-Math.sin(steer), Math.cos(steer), 0);

  let velocity = rotateWorldToBody(motion.attitude, motion.velocity);
  let rates = motion.rates;

  const wheels: WheelContact[] = [];
  const tensor = inertiaTensor(aircraft);
  const inverseMass = 1 / aircraft.mass.allUpMass;
  for (const id of WHEEL_IDS) {
    const offset = offsets[id];
    const height = GROUND_PLANE_Z - (motion.position.z + rotateBodyToWorld(motion.attitude, offset).z);
    if (height < -CONTACT_ENVELOPE_M) {
      // Buried deeper than the model can produce: broken initial data, not contact.
      continue;
    }
    const point = add(velocity, cross(rates, offset));
    // The height this wheel reaches after the step at its current rate. A wheel
    // that clears the plane is not in contact: the impulse only exists for a
    // contact that the step would otherwise create.
    if (height + dt * dot(point, up) > 0) {
      continue;
    }
    wheels.push({
      id,
      offset,
      height,
      normal: response(tensor, inverseMass, offset, up),
      heading: response(
        tensor,
        inverseMass,
        offset,
        id === 'nose' ? steeredHeading : FORWARD,
      ),
      lateral: response(tensor, inverseMass, offset, id === 'nose' ? steeredLateral : RIGHT),
      brakeForce: BRAKED.includes(id) ? gear.brakeTorquePerWheelNm / gear.wheelRadius : 0,
      normalImpulse: 0,
      forwardImpulse: 0,
      lateralImpulse: 0,
    });
  }

  if (wheels.length === 0) {
    return flying();
  }

  const push = (along: Response, impulse: number): void => {
    if (impulse === 0) {
      return;
    }
    velocity = add(velocity, scale(along.linear, impulse));
    rates = add(rates, scale(along.angular, impulse));
  };

  for (let sweep = 0; sweep < CONTACT_SWEEPS; sweep += 1) {
    for (const wheel of wheels) {
      // Normal: a unilateral impulse, so the *accumulated* impulse is what is held
      // at or above zero. Clamping only the increment would let each wheel keep
      // what an earlier wheel has already taken away, and the passes would pump
      // momentum into a resting airframe instead of settling it. The allowed
      // approach rate is `height / dt`, so the point lands on the plane and never
      // through it.
      const before = add(velocity, cross(rates, wheel.offset));
      const normalRate = dot(before, wheel.normal.direction);
      const allowed = -wheel.height / dt;
      const target = wheel.normalImpulse + (allowed - normalRate) / wheel.normal.inverseMass;
      const normal = Math.max(0, target);
      push(wheel.normal, normal - wheel.normalImpulse);
      wheel.normalImpulse = normal;

      // Friction, on the load this wheel actually carries this step. Rolling
      // resistance and the brake act along the wheel; an unbraked wheel is only
      // slowed by the rolling resistance, which is why it keeps rolling.
      const cap =
        gear.rollingResistanceCoefficient * wheel.normalImpulse +
        Math.min(
          gear.tyreFrictionCoefficient * wheel.normalImpulse,
          wheel.brakeForce * brakes * dt,
        );
      const rolling = add(velocity, cross(rates, wheel.offset));
      const forwardSlip = dot(rolling, wheel.heading.direction);
      const forward = Math.min(
        cap,
        Math.max(
          -cap,
          wheel.forwardImpulse - forwardSlip / wheel.heading.inverseMass,
        ),
      );
      push(wheel.heading, forward - wheel.forwardImpulse);
      wheel.forwardImpulse = forward;

      // Lateral: the same cap, and nothing else. A rolling tyre refuses to slide
      // sideways; the nose wheel's sideways is rotated by the pedal, which is
      // where nosewheel authority comes from.
      const sliding = add(velocity, cross(rates, wheel.offset));
      const sidewaysSlip = dot(sliding, wheel.lateral.direction);
      const lateralCap = gear.tyreFrictionCoefficient * wheel.normalImpulse;
      const lateral = Math.min(
        lateralCap,
        Math.max(
          -lateralCap,
          wheel.lateralImpulse - sidewaysSlip / wheel.lateral.inverseMass,
        ),
      );
      push(wheel.lateral, lateral - wheel.lateralImpulse);
      wheel.lateralImpulse = lateral;
    }
  }

  let mainLeft = 0;
  let mainRight = 0;
  let nose = 0;
  for (const wheel of wheels) {
    const load = wheel.normalImpulse / dt;
    if (wheel.id === 'mainLeft') {
      mainLeft = load;
    } else if (wheel.id === 'mainRight') {
      mainRight = load;
    } else {
      nose = load;
    }
  }

  return {
    velocity: rotateBodyToWorld(motion.attitude, velocity),
    rates,
    loads: { mainLeft, mainRight, nose },
    inContact: true,
  };
}
