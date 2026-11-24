import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { inertiaTensor, validateAircraft, type Aircraft, type InertiaTensor } from '../../src/core/aircraft';
import { vec3 } from '../../src/core/frames';
import { angularAcceleration, inertiaProduct, solveInertia } from '../../src/core/rigid-body';

const RAW = readFileSync(
  new URL('../../src/data/aircraft/ranger-v2-1220.json', import.meta.url),
  'utf8',
);

function load(): Aircraft {
  return validateAircraft(JSON.parse(RAW));
}

/** A diagonal tensor built from the three principal moments. */
function diagonal(ixx: number, iyy: number, izz: number): InertiaTensor {
  return { ixx, iyy, izz, ixy: 0, iyx: 0, ixz: 0, izx: 0, iyz: 0, izy: 0 };
}

describe('inertia product', () => {
  it('leaves a vector untouched under the identity tensor', () => {
    const product = inertiaProduct(diagonal(1, 1, 1), vec3(2, -3, 0.5));
    expect(product.x).toBeCloseTo(2, 12);
    expect(product.y).toBeCloseTo(-3, 12);
    expect(product.z).toBeCloseTo(0.5, 12);
  });

  it('scales each axis by its own principal moment', () => {
    const product = inertiaProduct(diagonal(2, 4, 8), vec3(1, 1, 1));
    expect(product.x).toBeCloseTo(2, 12);
    expect(product.y).toBeCloseTo(4, 12);
    expect(product.z).toBeCloseTo(8, 12);
  });

  it('mixes axes when the tensor carries a product of inertia', () => {
    // The Ranger's motor sits ahead of the CG and the pack behind it, so the
    // tensor has an X-Z term. A spin about X must then produce a Z component.
    const tensor: InertiaTensor = { ...diagonal(1, 1, 1), ixz: 0.5, izx: 0.5 };
    const product = inertiaProduct(tensor, vec3(1, 0, 0));
    expect(product.x).toBeCloseTo(1, 12);
    expect(product.z).toBeCloseTo(0.5, 12);
  });
});

describe('solving the inertia equation', () => {
  it('divides by the principal moment on a diagonal tensor', () => {
    const solution = solveInertia(diagonal(2, 4, 8), vec3(2, 4, 8));
    expect(solution.x).toBeCloseTo(1, 12);
    expect(solution.y).toBeCloseTo(1, 12);
    expect(solution.z).toBeCloseTo(1, 12);
  });

  it('round-trips the airframe tensor: I (I^-1 v) === v', () => {
    const aircraft = load();
    const tensor = inertiaTensor(aircraft);
    const rhs = vec3(0.3, -1.7, 0.9);
    const solution = solveInertia(tensor, rhs);
    const back = inertiaProduct(tensor, solution);
    expect(back.x).toBeCloseTo(rhs.x, 10);
    expect(back.y).toBeCloseTo(rhs.y, 10);
    expect(back.z).toBeCloseTo(rhs.z, 10);
  });

  it('throws instead of returning infinities when the tensor is singular', () => {
    const singular = diagonal(0, 0, 0);
    expect(() => solveInertia(singular, vec3(1, 1, 1))).toThrow(/singular inertia tensor/);
  });
});

describe('angular acceleration', () => {
  it('is I^-1 M when nothing is spinning', () => {
    const tensor = diagonal(2, 4, 8);
    const acceleration = angularAcceleration(tensor, vec3(2, 4, 8), vec3(0, 0, 0));
    expect(acceleration.x).toBeCloseTo(1, 12);
    expect(acceleration.y).toBeCloseTo(1, 12);
    expect(acceleration.z).toBeCloseTo(1, 12);
  });

  it('leaves a torque-free spin about a principal axis steady', () => {
    const tensor = diagonal(2, 4, 8);
    const acceleration = angularAcceleration(tensor, vec3(0, 0, 0), vec3(0, 3, 0));
    expect(acceleration.x).toBeCloseTo(0, 12);
    expect(acceleration.y).toBeCloseTo(0, 12);
    expect(acceleration.z).toBeCloseTo(0, 12);
  });

  it('couples a combined roll and yaw into pitch, which is the term naive per-axis integrators lose', () => {
    const tensor = diagonal(2, 4, 8);
    const rates = vec3(1, 0, 1);
    // Omega x I Omega = (0, Ixx - Izz, 0) for this state, so pitch is the only axis excited.
    const acceleration = angularAcceleration(tensor, vec3(0, 0, 0), rates);
    expect(acceleration.y).toBeCloseTo(-(2 - 8) / 4, 12);
    expect(acceleration.x).toBeCloseTo(0, 12);
    expect(acceleration.z).toBeCloseTo(0, 12);
  });
});
