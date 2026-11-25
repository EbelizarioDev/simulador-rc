/**
 * The one thing every renderer gets wrong: the world frame.
 *
 * The core's world is NED (+X north, +Y east, +Z **down**) and three's is Y-up.
 * The mapping `(x, y, z)_three = (X, -Z, Y)` is a 90-degree turn about three's X
 * axis, so it is a rotation and not a handedness change: an attitude quaternion
 * and a position have to travel through the same turn or the aircraft will fly
 * its attitude correctly while sliding backwards along the ground.
 *
 * These tests pin both halves together — the mapping and the attitude — by
 * rotating the body axes through a NED quaternion and through the three
 * quaternion and demanding the same answer in three's frame. Change one and the
 * other has to follow.
 */

import { describe, expect, it } from 'vitest';

import {
  DOWN,
  FORWARD,
  RIGHT,
  quatFromAxisAngle,
  quatMultiply,
  quatNormalize,
  rotateBodyToWorld,
  vec3,
  type Quat,
} from '../../src/core/frames';
import { attitudeToThree, nedToThree } from '../../src/render/frame';

/** A handful of attitudes: level, pitch, bank, yaw, and the three together. */
const ATTITUDES: readonly { name: string; attitude: Quat }[] = [
  { name: 'level', attitude: { w: 1, x: 0, y: 0, z: 0 } },
  { name: 'nose up 10 deg', attitude: quatFromAxisAngle(vec3(0, 1, 0), (10 * Math.PI) / 180) },
  { name: 'banked 30 deg right', attitude: quatFromAxisAngle(vec3(1, 0, 0), (30 * Math.PI) / 180) },
  { name: 'heading 090', attitude: quatFromAxisAngle(vec3(0, 0, 1), -Math.PI / 2) },
  {
    name: 'climbing left turn, banked',
    attitude: quatNormalize(
      quatMultiply(
        quatMultiply(
          quatFromAxisAngle(vec3(0, 0, 1), 0.7),
          quatFromAxisAngle(vec3(0, 1, 0), 0.2),
        ),
        quatFromAxisAngle(vec3(1, 0, 0), -0.5),
      ),
    ),
  },
];

/** Compare a three vector component by component: `-0` is `0` here. */
function expectVector(
  actual: { x: number; y: number; z: number },
  expected: readonly [number, number, number],
): void {
  expect(actual.x).toBeCloseTo(expected[0], 12);
  expect(actual.y).toBeCloseTo(expected[1], 12);
  expect(actual.z).toBeCloseTo(expected[2], 12);
}

describe('the NED world in three Y-up coordinates', () => {
  it('keeps north on +x, puts east on +z and altitude on +y', () => {
    expectVector(nedToThree(vec3(1, 0, 0)), [1, 0, 0]);
    expectVector(nedToThree(vec3(0, 1, 0)), [0, 0, 1]);
    expectVector(nedToThree(vec3(0, 0, 1)), [0, -1, 0]);
  });

  it('turns a NED position with a negative z into a height above the ground', () => {
    // 100 m north, 5 m east, 12 m up: NED z is -12.
    const three = nedToThree(vec3(100, 5, -12));
    expect(three.x).toBe(100);
    expect(three.y).toBe(12);
    expect(three.z).toBe(5);
  });

  it('is a rotation and not a mirror: it keeps a right-handed cross product', () => {
    const north = nedToThree(vec3(1, 0, 0));
    const east = nedToThree(vec3(0, 1, 0));
    // North x east is down in NED, and down is -y in three's Y-up frame.
    expectVector(north.clone().cross(east), [0, -1, 0]);
    // And the world's own basis stays a basis: east x down = north.
    expectVector(east.clone().cross(nedToThree(vec3(0, 0, 1))), [1, 0, 0]);
  });

  for (const { name, attitude } of ATTITUDES) {
    it(`turns the attitude "${name}" so the body axes land where the core puts them`, () => {
      const three = attitudeToThree(attitude);
      for (const axis of [FORWARD, RIGHT, DOWN]) {
        const inThree = nedToThree(rotateBodyToWorld(attitude, axis));
        const rotated = nedToThree(axis).applyQuaternion(three);
        expect(rotated.x).toBeCloseTo(inThree.x, 12);
        expect(rotated.y).toBeCloseTo(inThree.y, 12);
        expect(rotated.z).toBeCloseTo(inThree.z, 12);
      }
    });
  }

  it('turns a rotation about the body Y axis into a nose-up rotation in three', () => {
    const pitchUp = quatFromAxisAngle(vec3(0, 1, 0), (20 * Math.PI) / 180);
    const nose = nedToThree(FORWARD).applyQuaternion(attitudeToThree(pitchUp));
    expect(nose.y).toBeCloseTo(Math.sin((20 * Math.PI) / 180), 12);
    expect(nose.x).toBeCloseTo(Math.cos((20 * Math.PI) / 180), 12);
  });
});
