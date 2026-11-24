import { describe, expect, it } from 'vitest';

import {
  DOWN,
  FORWARD,
  RIGHT,
  add,
  angleOfAttack,
  cross,
  dot,
  magnitude,
  normalize,
  quatFromAxisAngle,
  quatIdentity,
  quatMultiply,
  quatNormalize,
  rotateBodyToWorld,
  rotateWorldToBody,
  sideslipAngle,
  sub,
  vec3,
  type Quat,
  type Vec3,
} from '../../src/core/frames';

const TOLERANCE = 1e-12;

function expectVecClose(actual: Vec3, expected: Vec3, digits = 12): void {
  expect(actual.x).toBeCloseTo(expected.x, digits);
  expect(actual.y).toBeCloseTo(expected.y, digits);
  expect(actual.z).toBeCloseTo(expected.z, digits);
}

describe('frames — handedness', () => {
  it('is right-handed: forward x right = down, and the cycle closes', () => {
    // Body frame: X forward, Y right, Z down — right-handed because X x Y = Z.
    expectVecClose(cross(FORWARD, RIGHT), DOWN, 15);
    expectVecClose(cross(RIGHT, DOWN), FORWARD, 15);
    expectVecClose(cross(DOWN, FORWARD), RIGHT, 15);

    // Reversing the operand order must flip the sign: nobody can flip an axis
    // and still pass this test.
    expectVecClose(cross(RIGHT, FORWARD), vec3(0, 0, -1), 15);

    // The three body axes are unit length and mutually orthogonal.
    for (const axis of [FORWARD, RIGHT, DOWN]) {
      expect(magnitude(axis)).toBeCloseTo(1, 15);
      expect(dot(axis, axis)).toBeCloseTo(1, 15);
    }
    expect(dot(FORWARD, RIGHT)).toBeCloseTo(0, 15);
    expect(dot(RIGHT, DOWN)).toBeCloseTo(0, 15);
    expect(dot(DOWN, FORWARD)).toBeCloseTo(0, 15);
  });
});

describe('angle of attack — alpha = atan2(w, u), positive nose-up', () => {
  it('is zero when the body velocity is straight along the nose', () => {
    expect(angleOfAttack(vec3(10, 0, 0))).toBe(0);
  });

  it('is positive when velocity has a downward body component (sinking below the flight path)', () => {
    // w > 0 means the relative wind comes from below: the nose is above the
    // flight path, which is positive alpha.
    expect(angleOfAttack(vec3(10, 0, 1))).toBeGreaterThan(0);
  });

  it('is negative when velocity has an upward body component (climbing relative to the flight path)', () => {
    // w < 0 means the nose is below the flight path: negative alpha.
    expect(angleOfAttack(vec3(10, 0, -1))).toBeLessThan(0);
    expect(angleOfAttack(vec3(10, 0, -1))).toBeCloseTo(-Math.atan2(1, 10), 15);
  });

  it('matches the 3-4-5 triangle exactly in radians', () => {
    // u = 4, w = 3 => |V| = 5, alpha = atan2(3, 4) = 36.869897... deg.
    const alpha = angleOfAttack(vec3(4, 0, 3));
    expect(alpha).toBeCloseTo(0.6435011087932844, 12);
    expect(alpha).toBeCloseTo(Math.atan2(3, 4), 15);
    expect(Math.sin(alpha)).toBeCloseTo(3 / 5, 15);
    expect(Math.cos(alpha)).toBeCloseTo(4 / 5, 15);
  });

  it('is insensitive to the lateral component (sideslip does not leak into alpha)', () => {
    expect(angleOfAttack(vec3(4, 3, 3))).toBeCloseTo(angleOfAttack(vec3(4, 0, 3)), 15);
  });
});

describe('sideslip — beta = asin(v / |V|), positive to the right', () => {
  it('is positive when the velocity points to the right (v > 0)', () => {
    const beta = sideslipAngle(vec3(10, 1, 0));
    expect(beta).toBeGreaterThan(0);
    // Documented meaning: the velocity has a component toward the right wing.
    expect(Math.sin(beta)).toBeCloseTo(1 / Math.hypot(10, 1), 15);
  });

  it('is symmetric and negative when the velocity points to the left (v < 0)', () => {
    expect(sideslipAngle(vec3(10, -1, 0))).toBeLessThan(0);
    expect(sideslipAngle(vec3(10, -1, 0))).toBeCloseTo(
      -sideslipAngle(vec3(10, 1, 0)),
      15,
    );
  });

  it('matches the 3-4-5 triangle exactly in radians', () => {
    // u = 3, v = 4 => |V| = 5, beta = asin(4/5) = 53.130102... deg.
    const beta = sideslipAngle(vec3(3, 4, 0));
    expect(beta).toBeCloseTo(0.9272952180016123, 12);
    expect(beta).toBeCloseTo(Math.asin(4 / 5), 15);
  });

  it('is zero when there is no lateral velocity', () => {
    expect(sideslipAngle(vec3(12, 0, 2))).toBe(0);
  });
});

describe('degenerate zero airspeed', () => {
  it('returns alpha = 0 and beta = 0, never NaN', () => {
    const alpha = angleOfAttack(vec3(0, 0, 0));
    const beta = sideslipAngle(vec3(0, 0, 0));

    expect(alpha).toBe(0);
    expect(beta).toBe(0);
    expect(Number.isNaN(alpha)).toBe(false);
    expect(Number.isNaN(beta)).toBe(false);
    expect(Number.isFinite(alpha)).toBe(true);
    expect(Number.isFinite(beta)).toBe(true);
  });
});

describe('rotation about +Y is nose-up positive', () => {
  it('takes the body forward vector toward -Z (up)', () => {
    const noseUp = quatFromAxisAngle(RIGHT, Math.PI / 2);
    const rotated = rotateBodyToWorld(noseUp, FORWARD);

    expect(rotated.z).toBeLessThan(0);
    expectVecClose(rotated, vec3(0, 0, -1));

    // A positive rotation about +Y is a nose-up pitch: with Z down, up is -Z.
    expect(rotated.z).toBeCloseTo(-1, 15);
  });

  it('leaves the pitch axis itself untouched', () => {
    const noseUp = quatFromAxisAngle(RIGHT, 0.37);
    expectVecClose(rotateBodyToWorld(noseUp, RIGHT), RIGHT);
  });
});

describe('world <-> body round trip', () => {
  const cases: ReadonlyArray<readonly [string, Quat]> = [
    ['identity', quatIdentity()],
    ['90 degree yaw', quatFromAxisAngle(DOWN, Math.PI / 2)],
    [
      'arbitrary rotation',
      quatFromAxisAngle(normalize(vec3(1, 2, 3)), 0.7),
    ],
  ];

  const sampleVectors: ReadonlyArray<Vec3> = [
    vec3(1, 0, 0),
    vec3(0, -1, 0),
    vec3(3, -2, 5),
    vec3(-0.25, 0.5, -0.75),
  ];

  for (const [name, q] of cases) {
    it(`returns the original body vector for ${name}`, () => {
      for (const vBody of sampleVectors) {
        const vWorld = rotateBodyToWorld(q, vBody);
        const back = rotateWorldToBody(q, vWorld);
        const delta = magnitude(sub(back, vBody));
        expect(delta).toBeLessThanOrEqual(TOLERANCE);
      }
    });

    it(`returns the original world vector for ${name}`, () => {
      for (const vWorld of sampleVectors) {
        const vBody = rotateWorldToBody(q, vWorld);
        const back = rotateBodyToWorld(q, vBody);
        const delta = magnitude(sub(back, vWorld));
        expect(delta).toBeLessThanOrEqual(TOLERANCE);
      }
    });

    it(`preserves vector length for ${name}`, () => {
      for (const vBody of sampleVectors) {
        const vWorld = rotateBodyToWorld(q, vBody);
        expect(magnitude(vWorld)).toBeCloseTo(magnitude(vBody), 12);
      }
    });
  }

  it('applies the identity quaternion unchanged', () => {
    const v = vec3(1.5, -2.5, 3.5);
    expectVecClose(rotateBodyToWorld(quatIdentity(), v), v);
    expectVecClose(rotateWorldToBody(quatIdentity(), v), v);
  });

  it('a rotated quaternion stays unit length', () => {
    const arbitrary = quatFromAxisAngle(normalize(vec3(1, 2, 3)), 0.7);
    const yaw = quatFromAxisAngle(DOWN, Math.PI / 2);
    const composed = quatMultiply(arbitrary, yaw);

    const length = Math.hypot(composed.w, composed.x, composed.y, composed.z);
    expect(length).toBeCloseTo(1, 12);

    // Even after explicit renormalisation the quaternion must be unchanged.
    const normalized = quatNormalize(composed);
    expect(normalized.w).toBeCloseTo(composed.w, 12);
    expect(normalized.x).toBeCloseTo(composed.x, 12);
    expect(normalized.y).toBeCloseTo(composed.y, 12);
    expect(normalized.z).toBeCloseTo(composed.z, 12);
  });

  it('add, sub and normalize keep the vector algebra consistent', () => {
    const a = vec3(1, 2, 3);
    const b = vec3(-4, 5, 0.5);
    expectVecClose(add(a, b), vec3(-3, 7, 3.5));
    expectVecClose(sub(a, b), vec3(5, -3, 2.5));
    expect(magnitude(normalize(a))).toBeCloseTo(1, 15);
  });
});
