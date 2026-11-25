/**
 * The three cameras.
 *
 * Chase, cockpit and a fixed side view. They are worth testing because each one
 * has a way of being wrong that looks fine in a screenshot: a chase camera in
 * front of the model, a cockpit camera outside the fuselage, a "fixed" side view
 * that quietly follows.
 */

import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';

import { AIRCRAFT } from '../../src/app/flight';
import {
  FORWARD,
  quatFromAxisAngle,
  rotateBodyToWorld,
  vec3,
} from '../../src/core/frames';
import { initialState } from '../../src/core/simulation';
import { CameraRig, nextCameraMode } from '../../src/render/cameras';
import { attitudeToThree, nedToThree } from '../../src/render/frame';
import { airframeDimensions } from '../../src/render/geometry';

const DIMENSIONS = airframeDimensions(AIRCRAFT);

/** Run the rig long enough that its smoothing has converged. */
function settle(rig: CameraRig, state: ReturnType<typeof initialState>): void {
  for (let frame = 0; frame < 200; frame += 1) {
    rig.update(state, 0.05);
  }
}

describe('cycling the camera', () => {
  it('goes chase, cockpit, side and back to chase', () => {
    expect(nextCameraMode('chase')).toBe('cockpit');
    expect(nextCameraMode('cockpit')).toBe('side');
    expect(nextCameraMode('side')).toBe('chase');

    const rig = new CameraRig(16 / 9, DIMENSIONS);
    expect(rig.mode).toBe('chase');
    expect(rig.cycle()).toBe('cockpit');
    expect(rig.cycle()).toBe('side');
    expect(rig.cycle()).toBe('chase');
  });
});

describe('the chase camera', () => {
  it('sits behind and above the aircraft and looks at it', () => {
    const rig = new CameraRig(16 / 9, DIMENSIONS);
    const state = initialState({ position: vec3(10, 2, -25) });
    settle(rig, state);

    const aircraft = nedToThree(state.position);
    const offset = rig.camera.position.clone().sub(aircraft);
    expect(offset.y).toBeGreaterThan(0.2); // above the model
    expect(offset.x).toBeLessThan(0); // level, so the nose is +x: behind it
    const distance = offset.length();
    expect(distance).toBeGreaterThan(1.5);
    expect(distance).toBeLessThan(6);

    const forward = new Vector3(0, 0, -1).applyQuaternion(rig.camera.quaternion);
    const toAircraft = aircraft.clone().sub(rig.camera.position).normalize();
    expect(forward.dot(toAircraft)).toBeGreaterThan(0.99);
  });

  it('stays behind the nose when the aircraft turns', () => {
    const rig = new CameraRig(16 / 9, DIMENSIONS);
    const state = initialState({
      position: vec3(0, 0, -20),
      attitude: quatFromAxisAngle(vec3(0, 0, 1), Math.PI / 2), // nose east
    });
    settle(rig, state);
    const offset = rig.camera.position.clone().sub(nedToThree(state.position));
    const nose = nedToThree(rotateBodyToWorld(state.attitude, FORWARD));
    // Behind is the opposite of the horizontal nose direction: east is +z, so the
    // camera sits to the west of the aircraft.
    expect(offset.z).toBeLessThan(0);
    expect(nose.z).toBeGreaterThan(0.99);
  });
});

describe('the cockpit camera', () => {
  it('sits inside the fuselage and looks along the nose', () => {
    const rig = new CameraRig(16 / 9, DIMENSIONS);
    rig.cycle(); // cockpit
    const attitude = quatFromAxisAngle(vec3(0, 1, 0), 0.2);
    const state = initialState({ position: vec3(0, 0, -40), attitude });
    rig.update(state, 0.1);

    // Into the aircraft's own axes: x forward, y up, z right.
    const local = rig.camera.position
      .clone()
      .sub(nedToThree(state.position))
      .applyQuaternion(attitudeToThree(state.attitude).invert());
    expect(Math.abs(local.x)).toBeLessThan(DIMENSIONS.length / 2);
    expect(Math.abs(local.y)).toBeLessThan(DIMENSIONS.fuselageHeight);
    expect(Math.abs(local.z)).toBeLessThan(DIMENSIONS.fuselageWidth);

    const forward = new Vector3(0, 0, -1).applyQuaternion(rig.camera.quaternion);
    const nose = nedToThree(rotateBodyToWorld(state.attitude, FORWARD));
    expect(forward.dot(nose)).toBeGreaterThan(0.999999);
  });

  it('banks with the aircraft, because it is bolted to it', () => {
    const rig = new CameraRig(16 / 9, DIMENSIONS);
    rig.cycle();
    const level = initialState({ position: vec3(0, 0, -40) });
    rig.update(level, 0.1);
    const levelUp = new Vector3(0, 1, 0).applyQuaternion(rig.camera.quaternion);

    const banked = initialState({
      position: vec3(0, 0, -40),
      attitude: quatFromAxisAngle(vec3(1, 0, 0), 0.5),
    });
    rig.update(banked, 0.1);
    const bankedUp = new Vector3(0, 1, 0).applyQuaternion(rig.camera.quaternion);
    expect(levelUp.y).toBeCloseTo(1, 12);
    expect(bankedUp.y).toBeLessThan(0.95);
  });
});

describe('the fixed side view', () => {
  it('does not move when the aircraft does, and keeps it in frame', () => {
    const rig = new CameraRig(16 / 9, DIMENSIONS);
    rig.cycle();
    rig.cycle(); // side
    const first = initialState({ position: vec3(0, 0, -1) });
    rig.update(first, 0.1);
    const position = rig.camera.position.clone();

    const second = initialState({ position: vec3(30, 3, -8) });
    rig.update(second, 0.1);
    expect(rig.camera.position.toArray()).toEqual(position.toArray());

    const forward = new Vector3(0, 0, -1).applyQuaternion(rig.camera.quaternion);
    const toAircraft = nedToThree(second.position)
      .sub(rig.camera.position)
      .normalize();
    expect(forward.dot(toAircraft)).toBeGreaterThan(0.999);
  });

  it('stands off to the side of the strip, not on the centreline', () => {
    const rig = new CameraRig(16 / 9, DIMENSIONS);
    rig.cycle();
    rig.cycle();
    rig.update(initialState({ position: vec3(0, 0, -1) }), 0.1);
    // North is +x and east is +z in three's frame; the strip runs along x.
    expect(Math.abs(rig.camera.position.z)).toBeGreaterThan(4);
  });
});
