/**
 * Vectors, quaternions and frame conversions for the flight core.
 *
 * Conventions (authoritative statement in `src/core/units.ts`, pinned by
 * `tests/unit/frames.test.ts`):
 *
 * - World frame NED: +X north, +Y east, +Z down.
 * - Body frame: +X forward, +Y right, +Z down; right-handed, X x Y = Z.
 * - A `Quat` is the rotation that takes a body-frame vector into the world
 *   frame: `rotateBodyToWorld(q, vBody)` == `q * vBody * q^-1`.
 * - alpha = atan2(w, u) and beta = asin(v / |V|) over the body velocity, so
 *   positive alpha is nose-up and positive beta is velocity toward +Y (right).
 * - Rotation about +Y takes +X toward -Z, i.e. positive pitch is nose-up.
 */

/** A 3-vector in either the world (NED) or the body frame. */
export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * A rotation quaternion, assumed unit length at every use site.
 * Applies as body -> world.
 */
export interface Quat {
  readonly w: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Body +X (forward) — equals world north at zero attitude. */
export const FORWARD: Vec3 = { x: 1, y: 0, z: 0 };

/** Body +Y (right) — equals world east at zero attitude. */
export const RIGHT: Vec3 = { x: 0, y: 1, z: 0 };

/** Body +Z (down) — equals world down at zero attitude. */
export const DOWN: Vec3 = { x: 0, y: 0, z: 1 };

/** Speeds below this (m/s) are treated as zero airspeed for angle purposes. */
const MIN_AIRSPEED = 1e-9;

/** Build a `Vec3`. */
export function vec3(x: number, y: number, z: number): Vec3 {
  return { x, y, z };
}

/** Component-wise sum. */
export function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

/** Component-wise difference (`a - b`). */
export function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

/** Scalar multiplication. */
export function scale(v: Vec3, factor: number): Vec3 {
  return { x: v.x * factor, y: v.y * factor, z: v.z * factor };
}

/** Dot product. */
export function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

/** Right-handed cross product (`a x b`). */
export function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

/** Euclidean length. */
export function magnitude(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

/**
 * Unit vector in the same direction. A zero vector normalises to the zero
 * vector rather than producing NaNs.
 */
export function normalize(v: Vec3): Vec3 {
  const length = magnitude(v);
  if (length === 0) {
    return { x: 0, y: 0, z: 0 };
  }
  return scale(v, 1 / length);
}

/** The identity rotation (zero attitude against NED). */
export function quatIdentity(): Quat {
  return { w: 1, x: 0, y: 0, z: 0 };
}

/**
 * Quaternion for a right-handed rotation of `angle` radians about `axis`.
 * The axis is normalised first; a zero axis yields the identity rotation.
 */
export function quatFromAxisAngle(axis: Vec3, angle: number): Quat {
  const unitAxis = normalize(axis);
  if (magnitude(unitAxis) === 0) {
    return quatIdentity();
  }
  const half = angle / 2;
  const sinHalf = Math.sin(half);
  return {
    w: Math.cos(half),
    x: unitAxis.x * sinHalf,
    y: unitAxis.y * sinHalf,
    z: unitAxis.z * sinHalf,
  };
}

/** Hamilton product: `(a * b)` applies `b` first, then `a`. */
export function quatMultiply(a: Quat, b: Quat): Quat {
  return {
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  };
}

/** Unit-length copy of `q`; a zero quaternion normalises to identity. */
export function quatNormalize(q: Quat): Quat {
  const length = Math.hypot(q.w, q.x, q.y, q.z);
  if (length === 0) {
    return quatIdentity();
  }
  return {
    w: q.w / length,
    x: q.x / length,
    y: q.y / length,
    z: q.z / length,
  };
}

/** Conjugate; for a unit quaternion this is the inverse rotation. */
export function quatConjugate(q: Quat): Quat {
  return { w: q.w, x: -q.x, y: -q.y, z: -q.z };
}

function rotate(q: Quat, v: Vec3): Vec3 {
  // v' = v + 2 * w * (qv x v) + 2 * (qv x (qv x v))
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return {
    x: v.x + q.w * tx + (q.y * tz - q.z * ty),
    y: v.y + q.w * ty + (q.z * tx - q.x * tz),
    z: v.z + q.w * tz + (q.x * ty - q.y * tx),
  };
}

/** Rotate a body-frame vector into the world (NED) frame. */
export function rotateBodyToWorld(q: Quat, vBody: Vec3): Vec3 {
  return rotate(q, vBody);
}

/** Rotate a world (NED) vector into the body frame. */
export function rotateWorldToBody(q: Quat, vWorld: Vec3): Vec3 {
  return rotate(quatConjugate(q), vWorld);
}

/**
 * Angle of attack from the body-frame velocity, in radians:
 * `atan2(w, u)`, positive when the nose is above the flight path.
 * Zero airspeed returns 0, never NaN.
 */
export function angleOfAttack(velocityBody: Vec3): number {
  const speed = magnitude(velocityBody);
  if (speed < MIN_AIRSPEED) {
    return 0;
  }
  return Math.atan2(velocityBody.z, velocityBody.x);
}

/**
 * Sideslip angle from the body-frame velocity, in radians:
 * `asin(v / |V|)`, positive when the velocity has a component toward the right
 * wing (+Y). Zero airspeed returns 0, never NaN.
 */
export function sideslipAngle(velocityBody: Vec3): number {
  const speed = magnitude(velocityBody);
  if (speed < MIN_AIRSPEED) {
    return 0;
  }
  const ratio = Math.min(1, Math.max(-1, velocityBody.y / speed));
  return Math.asin(ratio);
}
