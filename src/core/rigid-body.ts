/**
 * Rigid-body rotation helpers: the inertia tensor and the angular equation of
 * motion, `I dOmega/dt = M - Omega x (I Omega)`.
 *
 * The tensor comes from `inertiaTensor(aircraft)` over a point-mass
 * distribution, so it is symmetric by construction but carries small
 * off-diagonal terms — the motor sits ahead of the CG and the pack behind it,
 * which puts a product of inertia on X-Z. Nothing here assumes a diagonal
 * tensor.
 *
 * Nothing here touches the DOM, a renderer or the clock.
 */

import type { InertiaTensor } from './aircraft';
import { cross, sub, vec3, type Vec3 } from './frames';

/** Below this determinant the tensor is treated as singular. */
const MIN_DETERMINANT = 1e-12;

/** `I * v`, with the tensor read as the symmetric matrix it declares. */
export function inertiaProduct(tensor: InertiaTensor, v: Vec3): Vec3 {
  return vec3(
    tensor.ixx * v.x + tensor.ixy * v.y + tensor.ixz * v.z,
    tensor.iyx * v.x + tensor.iyy * v.y + tensor.iyz * v.z,
    tensor.izx * v.x + tensor.izy * v.y + tensor.izz * v.z,
  );
}

/**
 * Solve `I x = rhs` for a symmetric 3x3 tensor, by Cramer's rule.
 * Throws rather than returning infinities: a singular inertia tensor means the
 * parameters are broken, and a silent NaN would surface much later.
 */
export function solveInertia(tensor: InertiaTensor, rhs: Vec3): Vec3 {
  const { ixx: a, ixy: b, ixz: c, iyx: d, iyy: e, iyz: f, izx: g, izy: h, izz: i } = tensor;

  const determinant = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (Math.abs(determinant) < MIN_DETERMINANT) {
    throw new Error('singular inertia tensor: check the point-mass distribution');
  }

  const determinantX = rhs.x * (e * i - f * h) - b * (rhs.y * i - f * rhs.z) + c * (rhs.y * h - e * rhs.z);
  const determinantY = a * (rhs.y * i - f * rhs.z) - rhs.x * (d * i - f * g) + c * (d * rhs.z - rhs.y * g);
  const determinantZ = a * (e * rhs.z - rhs.y * h) - b * (d * rhs.z - rhs.y * g) + rhs.x * (d * h - e * g);

  return vec3(determinantX / determinant, determinantY / determinant, determinantZ / determinant);
}

/**
 * Angular acceleration in the body frame: `I^-1 (M - Omega x I Omega)`.
 * The cross term is what makes a rolling-pitching aircraft yaw, and it is the
 * same term that spoils naive per-axis integrators.
 */
export function angularAcceleration(
  tensor: InertiaTensor,
  moment: Vec3,
  rates: Vec3,
): Vec3 {
  const gyroscopic = cross(rates, inertiaProduct(tensor, rates));
  return solveInertia(tensor, sub(moment, gyroscopic));
}
