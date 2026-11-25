/**
 * The core's NED world in three.js's Y-up world.
 *
 * The flight core is NED: +X north, +Y east, +Z **down**, with the attitude as a
 * body-to-world quaternion (see `src/core/units.ts`, pinned by
 * `tests/unit/frames.test.ts`). three.js is Y-up with -Z forward for a camera. The
 * mapping used everywhere in `src/render/` is
 *
 *     (x, y, z)_three = (X, -Z, Y)
 *
 * which is a **rotation** of +90 degrees about three's X axis, not a mirror: it
 * keeps the frame right-handed (north x east is *down* in NED and stays -y, which
 * is down in three), so a cross product, a heading and a torque all survive it. A
 * mirror would flip every sign the model is careful about.
 *
 * Positions and attitudes therefore travel through the *same* turn. Doing one and
 * not the other is the classic renderer bug: the aircraft flies its attitude
 * correctly while sliding backwards over the ground.
 *
 * The same mapping turns the body frame into the airframe's local three axes:
 * +x forward, +y up, +z right. `src/render/geometry.ts` builds every part in that
 * local frame, and `attitudeToThree` is the rotation that carries it into the
 * world — so a child mesh never needs to know about NED at all.
 */

import { Quaternion, Vector3 } from 'three';

import type { Quat, Vec3 } from '../core/frames';

/** +90 degrees about three's X axis: NED into Y-up, as a rotation. */
const FRAME_TURN = new Quaternion(Math.SQRT1_2, 0, 0, Math.SQRT1_2);

/** The inverse turn, allocated once: same rotation, opposite sense. */
const FRAME_TURN_INVERSE = FRAME_TURN.clone().invert();

/** A position or direction in the core's NED axes, in three's Y-up axes. */
export function nedToThree(vector: Vec3): Vector3 {
  return new Vector3(vector.x, -vector.z, vector.y);
}

/**
 * The core's body-to-world attitude, as a three quaternion in three's Y-up world.
 *
 * Conjugation by the frame turn: `q_three = M q_ned M^-1`. It is the same rotation
 * seen from the other frame, so `attitudeToThree(q)` applied to a body axis gives
 * the three-space version of what `rotateBodyToWorld(q, axis)` gives in NED.
 * `tests/render/frame.test.ts` pins exactly that for a set of attitudes.
 */
export function attitudeToThree(attitude: Quat): Quaternion {
  const ned = new Quaternion(attitude.x, attitude.y, attitude.z, attitude.w);
  return FRAME_TURN.clone()
    .multiply(ned)
    .multiply(FRAME_TURN_INVERSE)
    .normalize();
}
