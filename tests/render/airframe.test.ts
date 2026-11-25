/**
 * The assembled aircraft mesh: what the viewer actually hangs in the scene.
 *
 * The geometry tests measure the shapes; this one measures the model as the
 * viewer uses it — named parts, the wheels where the gear data puts them, the CG
 * at the height that leaves all three tyres on the strip, and the attitude taken
 * from the core's state and from nothing else. The last point is S2's honesty
 * requirement: if the airframe rotates late and flat on takeoff, the mesh must
 * show it rotating late and flat, so there is no second animation path here to
 * add one.
 */

import { Box3, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';

import { AIRCRAFT, stripState } from '../../src/app/flight';
import { restHeight } from '../../src/core/ground';
import {
  FORWARD,
  RIGHT,
  quatFromAxisAngle,
  quatMultiply,
  rotateBodyToWorld,
  vec3,
} from '../../src/core/frames';
import { initialState } from '../../src/core/simulation';
import { buildAirframe } from '../../src/render/airframe';
import { airframeDimensions } from '../../src/render/geometry';
import { attitudeToThree, nedToThree } from '../../src/render/frame';

const DIMENSIONS = airframeDimensions(AIRCRAFT);

describe('the assembled airframe', () => {
  const model = buildAirframe(AIRCRAFT);

  it('is made of the parts a pilot would name: fuselage, wing, tail, fin, canopy, prop, wheels', () => {
    for (const name of [
      'fuselage',
      'wing',
      'tailplane',
      'fin',
      'canopy',
      'propellerDisc',
    ] as const) {
      expect(model.parts[name]).toBeDefined();
      expect(model.group.children).toContain(model.parts[name]);
    }
    for (const wheel of ['mainLeft', 'mainRight', 'nose'] as const) {
      expect(model.wheels[wheel]).toBeDefined();
      expect(model.group.children).toContain(model.wheels[wheel]);
    }
  });

  it('is as long as the published overall length, measured as one object', () => {
    model.update(initialState(), 0, 0);
    const box = new Box3().setFromObject(model.group);
    expect(box.max.x - box.min.x).toBeCloseTo(AIRCRAFT.geometry.overallLength, 5);
    expect(box.max.z - box.min.z).toBeCloseTo(AIRCRAFT.geometry.wingspan, 5);
  });

  it('puts the three tyres on the strip when the core says it is standing on it', () => {
    const state = stripState(AIRCRAFT);
    model.update(state, 0, 0);
    expect(model.group.position.y).toBeCloseTo(restHeight(AIRCRAFT), 9);
    const box = new Box3().setFromObject(model.group);
    // The lowest point of the whole model is the bottom of a tyre, on the plane.
    expect(box.min.y).toBeCloseTo(0, 6);
  });

  it('stands the mains at twice the half-track and the nose wheel ahead of them', () => {
    model.update(stripState(AIRCRAFT), 0, 0);
    const left = model.wheels.mainLeft.position;
    const right = model.wheels.mainRight.position;
    const nose = model.wheels.nose.position;
    expect(Math.abs(left.z - right.z)).toBeCloseTo(2 * AIRCRAFT.gear.halfTrack, 12);
    expect(nose.x - left.x).toBeCloseTo(
      AIRCRAFT.gear.noseWheelArmAheadOfCg + AIRCRAFT.gear.mainWheelArmBehindCg,
      12,
    );
    expect(nose.z).toBe(0);
    for (const wheel of [left, right, nose]) {
      expect(wheel.y).toBeCloseTo(-AIRCRAFT.gear.axleHeightBelowCg, 12);
    }
  });

  it('takes its attitude from the state, not from an animation', () => {
    const attitude = quatMultiply(
      quatFromAxisAngle(vec3(0, 1, 0), 0.25),
      quatFromAxisAngle(vec3(1, 0, 0), -0.15),
    );
    model.update(initialState({ position: vec3(3, 4, -12), attitude }), 0, 0);
    expect(model.group.position.toArray()).toEqual([
      nedToThree(vec3(3, 4, -12)).x,
      nedToThree(vec3(3, 4, -12)).y,
      nedToThree(vec3(3, 4, -12)).z,
    ]);
    const nose = new Vector3(1, 0, 0).applyQuaternion(model.group.quaternion);
    const expectedNose = nedToThree(rotateBodyToWorld(attitude, FORWARD));
    expect(nose.x).toBeCloseTo(expectedNose.x, 12);
    expect(nose.y).toBeCloseTo(expectedNose.y, 12);
    expect(nose.z).toBeCloseTo(expectedNose.z, 12);
    const right = new Vector3(0, 0, 1).applyQuaternion(model.group.quaternion);
    const expectedRight = nedToThree(rotateBodyToWorld(attitude, RIGHT));
    expect(right.x).toBeCloseTo(expectedRight.x, 12);
    expect(right.z).toBeCloseTo(expectedRight.z, 12);
  });

  it('turns the propeller at the design rpm and the wheels at the ground speed', () => {
    model.update(initialState({ velocity: vec3(5, 0, 0) }), 0.1, 0);
    expect(model.propeller.rotation.x).toBe(0);
    const wheelBefore = model.wheels.mainLeft.rotation.z;
    model.update(initialState({ velocity: vec3(5, 0, 0) }), 0.1, 1);
    // 9000 rpm is 150 revolutions per second, over a tenth of a second: 15 turns.
    expect(Math.abs(model.propeller.rotation.x)).toBeCloseTo(
      2 * Math.PI * (AIRCRAFT.thrust.designRpm / 60) * 0.1,
      6,
    );
    // A wheel of radius r rolling at v turns v / r radians per second.
    const wheelDelta = model.wheels.mainLeft.rotation.z - wheelBefore;
    expect(Math.abs(wheelDelta)).toBeCloseTo((5 / AIRCRAFT.gear.wheelRadius) * 0.1, 6);
  });

  it('does not distort the dimensions it was built with', () => {
    expect(model.dimensions.length).toBe(DIMENSIONS.length);
    expect(model.group.scale.toArray()).toEqual([1, 1, 1]);
  });
});
