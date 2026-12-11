/**
 * Ground contact: an infinite flat plane and three rigid wheels.
 *
 * The owner chose the minimal honest ground model (T6c): one infinite flat plane,
 * three rigid wheels with rolling friction, brakes on the mains and the third
 * wheel steered by the rudder. No suspension, no tyre compliance, no damage and no
 * tipping model. Without it the takeoff run, the rollout and the landing cannot
 * be measured at all, which is why §7.8 of the calibration document has been
 * waiting.
 *
 * **One model, two layouts.** Which wheel is third, which side of the CG each axle
 * sits on and how big each tyre is are data: `gearStations` in `aircraft.ts` turns
 * the airframe's declared layout — a tricycle's nose wheel ahead of the CG and
 * mains behind it, or a taildragger's mains ahead and a small tail wheel behind —
 * into three signed stations, and everything here reads those. So a taildragger's
 * rear wheel steers and its mains brake without this file naming a layout: the
 * steerable wheel is the one its station says steers, and the brake's torque is
 * divided by that wheel's own radius.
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
 *   its two directions are a **tangent basis** built for the plane the tyre is
 *   standing on, so a pitched or banked airframe cannot have its friction push
 *   into the ground or pull away from it. The heading is the wheel's own forward
 *   direction projected into the plane; the lateral direction is then *derived*
 *   from that heading and the normal, `forward x normal`, so the two are
 *   orthogonal by construction. Projecting the body's lateral axis independently
 *   is not the same thing and is not good enough: at 8 degrees of pitch and 6 of
 *   bank the two projections meet 0.83 degrees short of a right angle, and each
 *   impulse then leans on the other axis — measured, 1.4 % of a purely
 *   longitudinal step came out across the tyre. The basis is tangent **except in
 *   the orientation where a projection vanishes** — a 90-degree bank or the nose
 *   straight up, where the wheel's lateral or forward axis has become the normal
 *   itself. `tangentTo` says what happens there: the axis is kept as it is, so
 *   friction does run along the normal in that pose — measured residue 0.20 N s
 *   on a buried main at 3 m/s with the brakes on, bounded by `mu * N` like any
 *   other friction impulse — and the normal impulse re-solved after it is what
 *   keeps the plane constraint satisfied anyway. What that costs is tangency, not
 *   orthogonality: the other axis is perpendicular to the one that was kept.
 *   The whole longitudinal demand —
 *   rolling resistance plus the brake's `torque / radius` — is bounded by the one
 *   `mu * N` cap of that step rather than by two caps added together. The
 *   steering wheel — the nose wheel on a tricycle, the tail wheel on a taildragger
 *   — steers, so its basis rotates by the steer angle and its lateral grip
 *   becomes the yaw moment a pilot feels as steering authority.
 *
 * Three co-planar contacts couple pitch and roll — load one wheel and the other
 * two change — so the impulses are swept a fixed number of times (Gauss-Seidel)
 * instead of solved in one pass. Within a sweep each wheel's normal is solved
 * **twice**: once before its friction, because that load is what the friction cap
 * `mu * N` is computed from, and once after it, because friction moves the
 * contact point along the normal as well as across it, so the plane constraint
 * has to hold at the end of the sweep and not only before the friction. It is
 * deterministic: same state, same inputs, same impulses in the same order, every
 * time.
 *
 * **Inert while airborne.** With every wheel clear of the plane this module
 * returns the motion it was given, untouched, and reports zero load. Nothing is
 * clamped, nudged or re-normalised, so an airborne trajectory is bit-identical to
 * the one the rigid-body integrator produced.
 *
 * **An unbraked tyre holds back rolling resistance, not `mu * N`.** Longitudinal
 * grip is capped by the brake plus rolling resistance, so with the brakes off a
 * tyre resists being dragged along its heading by the rolling-resistance
 * coefficient of its load and nothing more. A parked airframe is therefore not
 * parked: any wind strong enough to make more than that much drag rolls it away —
 * measured, a 10 m/s headwind walks it 78 m in 30 s on this airframe, while full
 * brakes hold it at 0.000 m — and that is the model's honest answer rather than a
 * missing parking brake.
 *
 * **A parked airframe is at rest, not creeping.** Three coplanar contacts cannot
 * place an airframe on a plane exactly: the solve repairs each contact point's
 * height through its normal rate, so the residues the arithmetic leaves — nine
 * nanometres across the mains after a complete stop, measured — come back as
 * *velocity*, and because they straddle the plane in opposite directions the
 * answer is a rocking rather than a sink. A tyre's friction is static below its
 * cap, so a contact set whose points are all inside `REST_SPEED_M` (10 µm/s) is
 * held exactly still: zero velocity, zero rates, the same zero an untouched
 * trajectory has. That is what makes a complete stop a stop, and it is what
 * `forces.ts`'s zero-airspeed guard is written against — see `REST_SPEED_M` for
 * the measurement and for the launch that the missing rule used to grow into.
 *
 * Not modelled, deliberately: the friction circle (lateral and longitudinal
 * demand are each capped by `mu * N`, which over-states what a tyre can do in
 * combination), tyre slip ratio and slip angle, wheel spin-up inertia, and
 * anything that breaks. If a bad input flips the airframe, it flips.
 */

import {
  gearStations,
  inertiaTensor,
  steeringSign,
  tailHardPoint,
  weight,
  wheelbase,
  type Aircraft,
  type WheelId,
} from './aircraft';

export type { WheelId };
import {
  FORWARD,
  RIGHT,
  add,
  cross,
  dot,
  magnitude,
  rotateBodyToWorld,
  rotateWorldToBody,
  scale,
  sub,
  vec3,
  type Quat,
  type Vec3,
} from './frames';
import { solveInertia } from './rigid-body';

/** The ground: the plane `z = 0` in NED. Height above it is `-z`. */
export const GROUND_PLANE_Z = 0;

/**
 * The three wheel ids of a tricycle, in the solver's fixed order.
 *
 * This is not the airframe's list. That is `wheelIds(aircraft)` in `aircraft.ts`,
 * derived from the gear layout, and it is what the contact solver, the HUD, the
 * terminal demo and every other layout-aware caller asks — a taildragger's third
 * wheel is a `tail`, not a `nose`, and its stations come from the layout rather
 * than from this constant. Nothing under `src/` reads this one any more (the HUD
 * asked the airframe since odd/tasks/pa18-super-cub.md, T5); what it still names
 * is the trio the unit tests iterate when they mean the Ranger's three wheels, so
 * it stays exported for them and for a caller that has already established the
 * layout is a tricycle.
 */
export const WHEEL_IDS: readonly WheelId[] = ['mainLeft', 'mainRight', 'nose'];

/**
 * Normal load at each wheel, newtons. Never negative: a wheel cannot pull.
 *
 * The record always carries every `WheelId`, so a caller may index it by any of
 * them; the third wheel an airframe does not have — `nose` on a taildragger,
 * `tail` on a tricycle — carries exactly zero, because a wheel that is not there
 * holds up nothing.
 */
export type WheelLoads = Readonly<Record<WheelId, number>>;

/** No load anywhere: the answer while airborne, frozen because it is shared. */
export const NO_LOADS: WheelLoads = Object.freeze({
  mainLeft: 0,
  mainRight: 0,
  nose: 0,
  tail: 0,
});

/** What the contact solver needs to know about how the airframe is moving. */
export interface GroundMotion {
  readonly position: Vec3;
  readonly velocity: Vec3;
  readonly attitude: Quat;
  readonly rates: Vec3;
}

/** The ground's own two inputs, which are not on the pilot's stick. */
export interface GroundInputs {
  /** Rudder pedal, -1..+1. The airframe's steering wheel — `steerAngle` says which. */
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
  /**
   * Normal load the **tail hard point** carried over this step, newtons; zero on an airframe that
   * declares none.
   *
   * Reported beside `loads` rather than inside it, and that is a contract, not a preference: a hard
   * point is not a wheel. It has no tyre, no brake, no steer angle and no rolling direction, so it
   * has no `WheelId`, and putting it in `WheelLoads` would make every reader of the three-wheel
   * report — the HUD's gear row, `staticWheelLoads`' analytic answer, `WHEEL_IDS`, the whole ground
   * suite — ask which of its four keys is the odd one out. It is a fourth **contact** on the strip
   * and a separate number.
   */
  readonly tailLoad: number;
  /** False when no wheel is touching: the airframe is flying, not rolling. */
  readonly inContact: boolean;
}

/** Up, in world axes. NED puts it at -Z. */
const UP: Vec3 = vec3(0, 0, -1);

/**
 * How far below the plane a wheel may be and still count as contact.
 *
 * It is the boundary of what the solver will **touch**, and it is not a physical
 * penetration limit. The solver stops the approach before the position moves, so
 * the deepest penetration one step produces is 7.1e-5 m, the integrator's
 * second-order error while the attitude rotates, measured with full elevator from
 * 7 m/s at 0.8 throttle: the airframe is still on its wheels when a main dips
 * lowest at 0.79 s and lifts off at 1.9 s, and that case is the last row of the
 * sweep in `ground.test.ts`. Five millimetres is seventy times that worst case
 * and a thirty-eighth of the gear's own height.
 *
 * A wheel deeper than this is **skipped, not solved**, and a tumbling airframe
 * reaches that state from dynamics alone — no hand-written initial condition
 * needed. Measured, full elevator at 25 m/s with full throttle, starting on its
 * wheels: it tumbles, and 4117 of its 5000 steps have a wheel deeper than 5 mm,
 * the deepest 0.394 m below the plane, at 45.8 degrees of pitch. Rotation is what
 * does it: at those rates a step turns the airframe far enough that the contact
 * point moves centimetres between steps, which the velocity-level solve, taken
 * at the attitude the step started from, does not see. From there the wheels are
 * outside the envelope and get no impulse at all, so the plane is not a safety
 * net that shoots a broken airframe back out — not for one that was spawned
 * inside the ground, and not for one that tumbled its way there.
 */
const CONTACT_ENVELOPE_M = 0.005;

/**
 * The speed below which a grounded contact is at rest, m/s: ten micrometres per
 * second, a centimetre every quarter of an hour.
 *
 * Three coplanar contacts cannot place an airframe on the plane exactly. The
 * solve drives each contact point's normal rate to `-height / dt`, so the height
 * it is repairing is *gone* at the end of the step, but the arithmetic cannot put
 * all three heights at zero at once: measured after a complete stop on the strip,
 * a main sits 3.3e-9 m above the plane and the other 4.1e-9 m below it. Those nine
 * nanometres are not a gap and not a sink — nobody's strip is flat to nine
 * nanometres — but the repair turns them into **velocity**: `4.1e-9 / 0.004` is
 * 1.03e-6 m/s, and because the two mains straddle the plane in opposite
 * directions the pair of repairs is a *rocking*, not a sink. Measured on the step
 * after the airframe above came to rest: roll rate -7.27e-6 rad/s and a CG
 * velocity of (1.0e-7, -9.65e-7, -8.5e-8) m/s, with all three contact points at
 * rest — their tangential slips are 2.2e-9 to 9.0e-9 m/s, so the tyres see no
 * slip and nothing in the friction damps the rocking. It persists: each step's
 * heights straddle the plane again and each step repairs them by rocking.
 *
 * That is the seed the launch in `tests/scenario/rollout.test.ts` grows from, and
 * the physical rule it breaks is simpler than the arithmetic: a parked airframe
 * is **at rest**, because a tyre's friction is static below its cap. It is not
 * "at rest to within a micrometre per second, rocking". So when every wheel in
 * the contact set is on the plane and its contact point is inside this speed, the
 * solve reports zero velocity and zero rates — the same zero an untouched
 * trajectory has, which is what lets `forces.ts`'s own zero-airspeed guard do its
 * job. Ten micrometres per second is picked from both sides of the gap it closes:
 * a thousand times the rocking the repair manufactures (1.03e-6 m/s) and a
 * thousandth of the slowest motion this model is asked to resolve — the
 * 1.5 m/s walking pace of §7.8's steering and the 3 m/s taxi every rollout
 * starts from. Measured on the stop above: the airframe settles to exactly
 * (0, 0, 0) with p = q = r = 0, its pitch stays 0.00 degrees, and a 0.191
 * throttle then accelerates it along the grass to 3.499 m/s in 2.8 s with no
 * climb at all — against 16.7 m/s of climb and 90 degrees of pitch before it.
 */
const REST_SPEED_M = 1e-5;

/**
 * Gauss-Seidel sweeps per step. Three contacts on one rigid body are coupled
 * through pitch and roll, so one pass leaves a residual rate and the loads do not
 * even sum to the weight. The residual falls by about five orders per ten sweeps:
 * measured over a ten-second rest, ten sweeps drift 2.97e-4 m and rotate the
 * airframe 6.08e-4 rad, and from twenty sweeps up the resting rule above holds the
 * airframe at **exactly** (0, 0, 0) — zero drift and zero rotation to the last
 * digit, because the residual is inside `REST_SPEED_M` and a parked airframe is at
 * rest rather than creeping. Twenty is that point and thirty is a sweep count that
 * studies past it: below twenty the unconverged residual is larger than the
 * resting resolution and the airframe creeps. A grounded step still costs
 * ~27-33 us over 20,000-step runs on this host (38-46 us measured independently on
 * another), which no scenario notices: a step taken in the air is 1.1-1.3 us,
 * because the airborne rejection below means it never runs a sweep at all.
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
interface NormalContact {
  /** Body offset from the CG to the contact point. */
  readonly offset: Vec3;
  /** Height above the plane, metres. Negative means below it. */
  readonly height: number;
  readonly normal: Response;
  /** Accumulated normal impulse this step. Clamped, never merely incremented. */
  normalImpulse: number;
}

interface WheelContact extends NormalContact {
  readonly id: WheelId;
  /** Along the wheel's own rolling direction, tangent to the contact plane. */
  readonly heading: Response;
  /** Across it, also tangent: the direction a rolling tyre refuses to travel. */
  readonly lateral: Response;
  /** What the brake can ask the tyre for, newtons. Zero on an unbraked wheel. */
  readonly brakeForce: number;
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
 * The pitch the airframe rests at, radians, nose-up positive.
 *
 * A wheel pair whose contacts hang at different depths below the CG cannot lie on one plane at zero
 * pitch: the main contact hangs `axleDrop + wheelRadius` below the CG and the third wheel's
 * `axleDrop + tailWheelRadius`, so the airframe has to rotate until both reach the plane. Solving
 * `h + x sin(t) - z cos(t) = 0` for the two stations gives
 *
 *   `tan(t) = (z_main - z_third) / (x_main - x_third)`
 *
 * with the *signed* arms `gearStations` hands out — 0.1424 / 0.77 = 10.48 deg nose-up on the PA-18,
 * and exactly zero on a tricycle, whose third tyre is one radius with one axle drop and whose arms
 * are equal and opposite. Nothing here is typed for a layout: the same expression gives a level
 * tricycle and a nose-up taildragger from the stations alone.
 *
 * **Both drops matter, and only one of them used to exist.** `z_main - z_third` is
 * `(axleDrop_main - axleDrop_third) + (wheelRadius - tailWheelRadius)`: the two vertical stations
 * *and* the two tyre sizes. When one `axleHeightBelowCg` served all three wheels the first bracket
 * cancelled and 4.41 deg of tyre-size difference was the whole of a taildragger's stance — a Super
 * Cub sitting almost level, read by the owner as an inverted tricycle. The tail wheel's own axle
 * drop is what carries the other 9.9 deg.
 */
export function restingPitchRad(aircraft: Aircraft): number {
  const [main, , third] = gearStations(aircraft);
  const mainDrop = main.axleDrop + main.tyreRadius;
  const thirdDrop = third.axleDrop + third.tyreRadius;
  // `atan`, not `atan2`: the ratio already carries both signs, and a tricycle's
  // arm difference is negative (the third wheel is *ahead* of the mains), which
  // `atan2` would answer with pi — an upside-down airframe instead of a level one.
  return Math.atan((mainDrop - thirdDrop) / (main.armX - third.armX));
}

/**
 * CG height above the plane with all three wheels resting on it.
 *
 * The main contact point, projected by the resting pitch: at rest the airframe is
 * `restingPitchRad` nose-up, so the contact that hangs lowest at zero pitch comes
 * up by `-armX sin(t)`. On a tricycle the pitch is exactly zero and this is the
 * axle drop plus one tyre radius, unchanged; on a taildragger it is 0.1797 m
 * rather than the 0.1994 m of a level airframe, because sitting nose-up drops the
 * CG — and it read 0.1919 m at the 4.4112 deg stance the tail wheel's own axle
 * drop replaced. Derived from the same stations as the pitch, so the two cannot
 * drift apart.
 */
export function restHeight(aircraft: Aircraft): number {
  const [main] = gearStations(aircraft);
  const pitch = restingPitchRad(aircraft);
  return -main.armX * Math.sin(pitch) + (main.axleDrop + main.tyreRadius) * Math.cos(pitch);
}

/**
 * Height of one contact point above the plane, metres. Negative means the point
 * is below it. The one definition of that expression: `clearances` reports it for
 * the three points and the solver asks for the same number per wheel, so the
 * public answer and the solver's answer cannot drift apart.
 */
function pointClearance(position: Vec3, attitude: Quat, offset: Vec3): number {
  return GROUND_PLANE_Z - (position.z + rotateBodyToWorld(attitude, offset).z);
}

/**
 * The tail hard point in body axes, when the airframe declares one.
 *
 * Read straight off the airframe data (`src/core/aircraft.ts`), never derived here: the point is the
 * one thing about that contact the file states, and everything else about it — the attitude at
 * which it reaches the strip, its clearance, the load it carries — is arithmetic below.
 */
export function tailContactOffset(aircraft: Aircraft): Vec3 | undefined {
  return tailHardPoint(aircraft)?.offset;
}

/**
 * Height of the tail hard point above the plane, metres; `NaN` on an airframe that declares none.
 *
 * The companion of `clearances`, which answers for the three wheels. A hard point is not a wheel, so
 * it is not in that record; an airframe that has no tail contact has no height to report, and `NaN`
 * is what keeps "no such point" from ever reading as "on the plane".
 */
export function tailClearance(aircraft: Aircraft, motion: GroundMotion): number {
  const offset = tailContactOffset(aircraft);
  return offset === undefined
    ? Number.NaN
    : pointClearance(motion.position, motion.attitude, offset);
}

/**
 * A wheel this airframe does not have. `NaN`, not a station: a point that is not
 * a point cannot be mistaken for the CG, for the other layout's wheel or for a
 * plausible arm, and nothing in the solver ever iterates it.
 */
const NO_SUCH_WHEEL: Vec3 = vec3(Number.NaN, Number.NaN, Number.NaN);

/**
 * The three contact points in body axes: the signed station, one radius straight
 * down from its axle.
 *
 * Because the wheels are rigid, a contact point does not move relative to the
 * airframe — no suspension travel, no tyre deflection, no tilt with the body. That
 * is the whole geometry the model needs: three fixed points, and the plane. The
 * points come from `gearStations`, so a taildragger's mains are ahead of the CG
 * and its tail wheel is behind it without a sign appearing here.
 *
 * The record is keyed by every `WheelId` so a caller may index it by any of them;
 * the third wheel this airframe does not have is `NaN`.
 */
export function contactOffsets(
  aircraft: Aircraft,
): Readonly<Record<WheelId, Vec3>> {
  const offsets: Record<WheelId, Vec3> = {
    mainLeft: NO_SUCH_WHEEL,
    mainRight: NO_SUCH_WHEEL,
    nose: NO_SUCH_WHEEL,
    tail: NO_SUCH_WHEEL,
  };
  for (const station of gearStations(aircraft)) {
    offsets[station.id] = vec3(
      station.armX,
      station.armY,
      station.axleDrop + station.tyreRadius,
    );
  }
  return offsets;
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
  const heights: Record<WheelId, number> = {
    mainLeft: Number.NaN,
    mainRight: Number.NaN,
    nose: Number.NaN,
    tail: Number.NaN,
  };
  for (const station of gearStations(aircraft)) {
    heights[station.id] = pointClearance(
      motion.position,
      motion.attitude,
      offsets[station.id],
    );
  }
  return heights;
}

/**
 * The steering wheel's own angle in radians: which wheel, and which way round it
 * turns, follow the layout.
 *
 * The pedal is held inside +-1 the same way `forces.ts` holds the stick, and the
 * linkage's stop is the airframe's own limit rather than a number the caller can
 * exceed. Which wheel the pedal is on is the airframe's third station — the nose
 * wheel ahead of the CG on a tricycle, the tail wheel behind it on a taildragger —
 * and `steeringSign` carries the one consequence: a wheel turned right ahead of
 * the CG takes the nose right, and the same wheel turned right behind the CG takes
 * the tail right and the nose left. So the sign is negative on a taildragger and a
 * right pedal still yaws the nose right, which is what `tests/unit/ground.test.ts`
 * measures on both layouts.
 */
export function steerAngle(aircraft: Aircraft, rudder: number): number {
  return clamp(rudder, -1, 1) * aircraft.gear.steeringLimitRad * steeringSign(aircraft);
}

/**
 * Static load split from the wheel stations alone.
 *
 * The CG is a fulcrum: with the two mains carrying `2m` and the third wheel `t`,
 * `2m + t = W`, and the normal forces are vertical, so each one's moment about the
 * CG's pitch axis is its **horizontal** distance from the CG times its load:
 *
 *   `2m d_main + t d_third = 0`, `d_i = armX_i cos(t) + (axleDrop + tyreRadius_i) sin(t)`
 *
 * with `t` the resting pitch from `restingPitchRad` — the airframe rests on a
 * plane, so its contacts are rotated by that much. Substituting `2m = W - t` gives
 * `t = W d_main / (d_main - d_third)`: the arm on the far side divided by the
 * horizontal wheelbase, one expression for both layouts because both arms are
 * signed.
 *
 * On a tricycle the pitch is exactly zero, so `d` *is* `armX` and nothing about
 * the Ranger moves: -0.023 / (-0.023 - 0.12) = 16.1 % on the nose and 42.0 % on
 * each main, the light steering wheel a tricycle is built around. On the PA-18 the
 * arms alone give 0.09 / 0.77 = 11.7 % on the tail wheel, and its 10.48 deg of
 * nose-up rest attitude moves the horizontal arms to 0.12476 m and -0.65830 m, so
 * the resting split is 15.9 % on the tail and 42.0 % on each main. The difference
 * is the pitch, not a second model: both numbers come from the same stations, and
 * the arm ratio is the level-attitude answer. That 15.9 % is 2.3 points above the
 * 13.6 % the airframe gave when its tail wheel still borrowed the mains' axle drop
 * and it sat at 4.41 deg; with a fixed pair of arms the share rises monotonically
 * with nose-up pitch, so a 10-11 deg stance at this airframe's arms and both axle drops gives about
 * 15.74-16.14 %: 0.15741 at 10 deg, 0.16142 at 11 deg.
 *
 * An analytic answer, used to check the solver's; the loads a step reports come
 * from the impulses, not from this.
 */
export function staticWheelLoads(aircraft: Aircraft): WheelLoads {
  const [main, , third] = gearStations(aircraft);
  const pitch = restingPitchRad(aircraft);
  const sin = Math.sin(pitch);
  const cos = Math.cos(pitch);
  const mainArm = main.armX * cos + (main.axleDrop + main.tyreRadius) * sin;
  const thirdArm = third.armX * cos + (third.axleDrop + third.tyreRadius) * sin;
  const total = weight(aircraft);
  const thirdLoad = (total * mainArm) / (mainArm - thirdArm);
  const eachMain = (total - thirdLoad) / 2;
  const loads: Record<WheelId, number> = {
    mainLeft: eachMain,
    mainRight: eachMain,
    nose: 0,
    tail: 0,
  };
  loads[third.id] = thirdLoad;
  return loads;
}

/** The part of `direction` the plane leaves: zero when the axis *is* the normal. */
function planePart(normal: Vec3, direction: Vec3): Vec3 {
  return sub(direction, scale(normal, dot(direction, normal)));
}

/**
 * `planePart(direction)` normalised: `direction` with its component along `normal`
 * removed, unit length. A `direction` the plane leaves nothing of comes back as it
 * is, which the end of this comment documents.
 *
 * This is how a tyre's heading is derived, and it is not decoration: the plane a
 * wheel stands on is orthogonal to the contact normal, and that is the only plane
 * a rolling tyre can act in — there is a pose with no axis left in it, handled at
 * the end of this comment. The body axes of a pitched or banked airframe are *not*
 * tangent to it — at 5 degrees of pitch the forward axis already dips in by
 * sin(5 deg) — so friction handed the body axes would push the contact point into
 * the plane (or lift it off) and make the plane answer with load the weight and
 * the geometry never asked for. Projecting keeps the convention (body X is still
 * the wheel's forward direction) while keeping the force where a tyre can put it.
 *
 * Only one axis is derived this way. The other is `tyreAxes`' own cross product,
 * because two independent projections are tangent but *not* orthogonal.
 *
 * The degenerate case is a wheel whose axis is parallel to the normal, a 90-degree
 * bank or a wingtip scrape: the projection vanishes and there is no rolling
 * direction left. The direction is returned unchanged so the arithmetic stays
 * finite. Friction then runs along the normal — it cannot be made tangent, because
 * the wheel has no tangent axis to roll on — and the plane's answer to it is the
 * normal impulse that is re-solved after the friction, which is what keeps the
 * contact on the plane instead of letting the wheel be pushed through it or off
 * it. `tests/unit/ground.test.ts` pins that pose: the constraint holds, the loads
 * stay finite, and the momentum carried along the normal is bounded by the same
 * `mu * N` cap rather than zero.
 */
function tangentTo(normal: Vec3, direction: Vec3): Vec3 {
  const projected = planePart(normal, direction);
  const length = magnitude(projected);
  return length < 1e-9 ? direction : scale(projected, 1 / length);
}

/** The two directions one tyre acts along, in body axes. */
interface TyreAxes {
  /** Along the wheel's own run, tangent to the plane. */
  readonly forward: Vec3;
  /** Across it, also tangent, and orthogonal to `forward` by construction. */
  readonly lateral: Vec3;
}

/**
 * One wheel's heading and lateral directions: a tangent basis, not two projections.
 *
 * The heading is the wheel's own forward projected into the plane, as `tangentTo`
 * derives it. The lateral direction is then *derived* from that heading and the
 * normal — `forward x normal` — which is perpendicular to both by construction.
 * Projecting the body's lateral axis independently is not the same thing: the two
 * projections are tangent but their angle is not a right angle, so each impulse
 * leans on the other axis, which is a tyre that drags sideways while it is only
 * rolling. Measured at 8 degrees of pitch and 6 of bank, the two projections met
 * 0.83 degrees short, and a step whose sliding was purely longitudinal came out
 * 1.4 % across the tyre.
 *
 * The handedness is the one that keeps the existing sign conventions: at zero
 * attitude `forward x normal` is exactly the body's RIGHT, and for the steering
 * wheel exactly the steered lateral, so a right pedal still yaws the nose right — the
 * same direction `stabilityDerivatives(aircraft).rudderYawPerRad > 0` pins for the
 * rudder itself.
 *
 * Where an axis' projection onto the plane vanishes the existing rule applies, per
 * axis: that axis is kept as it is. It costs **tangency, not orthogonality**. The
 * two inputs are perpendicular to each other, so if one of them *is* the normal the
 * other one lies in the plane and does not degenerate: the kept axis meets the
 * derived one at exactly a right angle. Scanned over every pitch-and-bank cell
 * from -100 to +100 degrees at 5 and 10 degree steps, for the mains and for the
 * steered third wheel, 4244 bases including 128 that take the fallback and every
 * 90/90 pose: no basis is further than 2.2e-16 from perpendicular. What the
 * fallback does cost is this: the kept axis runs along the **normal**, so that
 * tyre's friction has a component along it, bounded by `mu * N` like any other
 * friction impulse, and the normal impulse re-solved after the friction is what
 * keeps the plane constraint. Which axis is the kept one depends on the pose — 90
 * degrees of bank keeps the lateral axis, because the right wing *is* the normal;
 * 90 degrees of pitch keeps the heading, because the nose *is* the normal. The
 * pose is reachable, not a hand-written state: measured, full elevator at 16 m/s
 * with full throttle reaches 89.98 degrees of pitch with the wheels 2.7 mm below
 * the plane and still touching, so an ordinary ground run gets within a fiftieth
 * of a degree of it — the fallback itself needs the exactly degenerate normal,
 * which a discrete trajectory steps past rather than lands on.
 */
function tyreAxes(normal: Vec3, forwardDir: Vec3, lateralDir: Vec3): TyreAxes {
  const forward = tangentTo(normal, forwardDir);
  const derived = cross(forward, normal);
  const length = magnitude(derived);
  // Two ways to have no cross product to take, and both keep the axis as it is
  // (`tangentTo`'s rule) instead of inventing a direction: the plane left nothing
  // of the lateral axis, or it left nothing of the heading the lateral would be
  // derived from. The result is still perpendicular — the kept axis *is* the
  // normal and the other one lies in the plane — but it is not tangent to the
  // plane, which is the cost documented above.
  if (magnitude(planePart(normal, lateralDir)) < 1e-9 || length < 1e-9) {
    return { forward, lateral: tangentTo(normal, lateralDir) };
  }
  return { forward, lateral: scale(derived, 1 / length) };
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
 * The largest distance from the CG to a **contact point** for this airframe: how far
 * the ground machinery reaches.
 *
 * Only used to reject the airborne case, and computed from the data rather than by
 * iterating the contact points, so the rejection costs no allocation: a step taken
 * at altitude is the common case for every scenario and every test in this
 * repository, and it must not pay for the ground it is not touching. It covers the
 * gear **and the tail hard point** when there is one — a tail strike with the wheels
 * a hand's width up is exactly the case the gears' own reach would have declared
 * airborne.
 */
function contactReach(aircraft: Aircraft): number {
  let reach = 0;
  for (const station of gearStations(aircraft)) {
    const below = station.axleDrop + station.tyreRadius;
    reach = Math.max(
      reach,
      Math.sqrt(
        station.armX * station.armX + station.armY * station.armY + below * below,
      ),
    );
  }
  const tail = tailContactOffset(aircraft);
  if (tail !== undefined) {
    reach = Math.max(reach, magnitude(tail));
  }
  return reach;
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
    tailLoad: 0,
    inContact: false,
  });

  // An airframe further from the plane than its contact points reach cannot touch it,
  // so this is the whole airborne path: one subtraction and one comparison. Both
  // sides of it matter — above the reach is flight, and below it is a state no step
  // of this model produces.
  if (Math.abs(GROUND_PLANE_Z - motion.position.z) > contactReach(aircraft)) {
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
  // point straight ahead; the steering wheel — whichever station the layout says
  // the pedal is on — points where the pedal put it, which is the whole of the
  // steering model. `tyreAxes` builds both directions as one
  // tangent basis for the plane this step's normal defines, so the tyre resists
  // slip along two perpendicular lines that a tyre can actually act along.
  const steeredHeading = vec3(Math.cos(steer), Math.sin(steer), 0);
  const steeredLateral = vec3(-Math.sin(steer), Math.cos(steer), 0);

  let velocity = rotateWorldToBody(motion.attitude, motion.velocity);
  let rates = motion.rates;

  const wheels: WheelContact[] = [];
  const tensor = inertiaTensor(aircraft);
  const inverseMass = 1 / aircraft.mass.allUpMass;
  for (const station of gearStations(aircraft)) {
    const id = station.id;
    const offset = offsets[id];
    const height = pointClearance(motion.position, motion.attitude, offset);
    if (height < -CONTACT_ENVELOPE_M) {
      // Outside the envelope: not solved, skipped. That is broken initial data or
      // an airframe that tumbled its way here, and the plane is not a safety net
      // that shoots either one back out.
      continue;
    }
    const point = add(velocity, cross(rates, offset));
    // The height this wheel reaches after the step at its current rate. A wheel
    // that clears the plane is not in contact: the impulse only exists for a
    // contact that the step would otherwise create.
    if (height + dt * dot(point, up) > 0) {
      continue;
    }
    // A wheel rolls along its own heading: the steered one where the layout put
    // the pedal, straight ahead for the two mains.
    const axes = tyreAxes(
      up,
      station.steers ? steeredHeading : FORWARD,
      station.steers ? steeredLateral : RIGHT,
    );
    wheels.push({
      id,
      offset,
      height,
      normal: response(tensor, inverseMass, offset, up),
      heading: response(tensor, inverseMass, offset, axes.forward),
      lateral: response(tensor, inverseMass, offset, axes.lateral),
      brakeForce: station.braked ? gear.brakeTorquePerWheelNm / station.tyreRadius : 0,
      normalImpulse: 0,
      forwardImpulse: 0,
      lateralImpulse: 0,
    });
  }

  /**
   * The tail hard point of this step, when the airframe has one and it reaches the
   * plane this step.
   *
   * It is a **normal-only** contact: no tyre, so no heading, no lateral grip, no brake
   * and no steering. That is the frictionless choice the data file states and the
   * reason for it — nothing has measured a skid under the aft fuselage, so a friction
   * coefficient here would be a number nobody has taken. What the point does is the
   * part the geometry supports: it bears load, and it holds the airframe's rotation the
   * way a rigid point does.
   */
  const tailOffset = tailContactOffset(aircraft);
  let tail: NormalContact | undefined;
  // The hard point is the bottom of the tail cap, so it can only meet the strip while the body's
  // down axis points down: rolled or pitched past 90 deg that face looks at the sky, and a
  // one-sided push there would launch an airframe already lying through the plane.
  if (tailOffset !== undefined && rotateBodyToWorld(motion.attitude, vec3(0, 0, 1)).z > 0) {
    const height = pointClearance(motion.position, motion.attitude, tailOffset);
    if (height >= -CONTACT_ENVELOPE_M) {
      const point = add(velocity, cross(rates, tailOffset));
      if (height + dt * dot(point, up) <= 0) {
        tail = {
          offset: tailOffset,
          height,
          normal: response(tensor, inverseMass, tailOffset, up),
          normalImpulse: 0,
        };
      }
    }
  }

  if (wheels.length === 0 && tail === undefined) {
    return flying();
  }

  const push = (along: Response, impulse: number): void => {
    if (impulse === 0) {
      return;
    }
    velocity = add(velocity, scale(along.linear, impulse));
    rates = add(rates, scale(along.angular, impulse));
  };

  // Normal: a unilateral impulse, so the *accumulated* impulse is what is held at
  // or above zero. Clamping only the increment would let each wheel keep what an
  // earlier wheel has already taken away, and the passes would pump momentum into
  // a resting airframe instead of settling it. The allowed approach rate is
  // `height / dt`, so the point lands on the plane and never through it.
  const solveNormal = (contact: NormalContact): void => {
    const before = add(velocity, cross(rates, contact.offset));
    const normalRate = dot(before, contact.normal.direction);
    const allowed = -contact.height / dt;
    const target = contact.normalImpulse + (allowed - normalRate) / contact.normal.inverseMass;
    const normal = Math.max(0, target);
    push(contact.normal, normal - contact.normalImpulse);
    contact.normalImpulse = normal;
  };

  for (let sweep = 0; sweep < CONTACT_SWEEPS; sweep += 1) {
    for (const wheel of wheels) {
      // The first of this wheel's two normal solves: it supplies the load the
      // friction cap below is computed from. The second, after the friction, is
      // at the end of this wheel's turn.
      solveNormal(wheel);

      // Friction, on the load this wheel actually carries this sweep, along two
      // directions tangent to the plane. The whole longitudinal demand is one
      // number — rolling resistance plus what the brake asks for — and the tyre
      // bounds *that* by `mu * N`: bounding the two terms separately would let a
      // braked wheel ask for `mu * N` plus the rolling resistance on top. An
      // unbraked wheel is only slowed by the rolling resistance, which is why it
      // keeps rolling.
      const demand =
        gear.rollingResistanceCoefficient * wheel.normalImpulse +
        wheel.brakeForce * brakes * dt;
      const cap = Math.min(gear.tyreFrictionCoefficient * wheel.normalImpulse, demand);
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

      // Lateral: the tyre's own cap, and nothing else. A rolling tyre refuses to
      // slide sideways; the steering wheel's sideways is rotated by the pedal,
      // which is where steering authority comes from.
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

      // The second of this wheel's two normal solves. The first — at the top of
      // this wheel's turn — is what this sweep's friction cap was computed from:
      // `mu * N` needs a load, and the load is the normal impulse, so the normal
      // has to be solved before the friction can be bounded by it. This solve is
      // the other half: friction moves the contact point along the normal too —
      // it changes both the CG velocity and the rates the point sees — so without
      // it the plane's constraint would only hold *before* the friction, and the
      // wheel would spend the step slightly through the plane or slightly off it
      // depending on which came last. Two solves per wheel per sweep, then, and
      // the sweep count stays what it was; this is not the first solve moved to
      // the end, it is a second one after the friction that needed the first.
      solveNormal(wheel);
    }
    // The tail hard point is solved **after** the wheels, once per sweep, and its
    // single normal solve is all it has: no friction follows it, so it needs no
    // second pass. Sweeping it with the wheels is what makes the two couple — a
    // nose-up rotation pressed onto the tail changes what the mains carry and the
    // reverse — instead of the tail being a correction applied after the fact.
    if (tail !== undefined) {
      solveNormal(tail);
    }
  }

  // A parked airframe is at rest, not creeping. Every contact point is measured
  // once more here: if all three wheels are in the set (so the airframe is on its
  // three points and not pivoting on two) and every one of them is inside
  // `REST_SPEED_M`, the tyres hold it — statically, the way a parked tyre does —
  // and what a resting step reports is exactly the zero an untouched trajectory
  // has. The comment on `REST_SPEED_M` is where the size of it and the nine
  // nanometres of height residue it exists to absorb are written down.
  //
  // The tail hard point is deliberately **not** part of this rule. It is a rule about
  // a parked airframe, and a parked airframe is not standing on its tail: the point
  // is 118 mm above the main contact plane and 0.58 m behind it, so it reaches the
  // strip only in the 11.4-degree pose a pilot is rotating through. Including it would
  // turn the one pose that must stay live — a tail held on the strip mid-rotation —
  // into a frozen one.
  if (wheels.length === gearStations(aircraft).length) {
    let resting = true;
    for (const wheel of wheels) {
      const point = add(velocity, cross(rates, wheel.offset));
      if (magnitude(point) > REST_SPEED_M) {
        resting = false;
        break;
      }
    }
    if (resting) {
      velocity = vec3(0, 0, 0);
      rates = vec3(0, 0, 0);
    }
  }

  const loads: Record<WheelId, number> = { mainLeft: 0, mainRight: 0, nose: 0, tail: 0 };
  for (const wheel of wheels) {
    loads[wheel.id] = wheel.normalImpulse / dt;
  }

  return {
    velocity: rotateBodyToWorld(motion.attitude, velocity),
    rates,
    loads,
    // The hard point's own load, apart from the three wheels: see `GroundContact`.
    tailLoad: tail === undefined ? 0 : tail.normalImpulse / dt,
    inContact: true,
  };
}
