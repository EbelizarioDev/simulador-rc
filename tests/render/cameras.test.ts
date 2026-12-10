/**
 * The four cameras.
 *
 * Chase, cockpit, a fixed side view, and a free orbit. They are worth testing
 * because each one has a way of being wrong that looks fine in a screenshot: a
 * chase camera in front of the model, a cockpit camera outside the fuselage, a
 * "fixed" side view that quietly follows, and a free camera that is quietly
 * bolted to the airframe instead of the world.
 */

import { Mesh, Scene, Vector3, type BufferGeometry, type Material } from 'three';
import { describe, expect, it } from 'vitest';

import { AIRCRAFT } from '../../src/app/flight';
import {
  FORWARD,
  quatFromAxisAngle,
  rotateBodyToWorld,
  vec3,
} from '../../src/core/frames';
import { initialState } from '../../src/core/simulation';
import { aircraftById } from '../../src/data/aircraft/registry';
import { buildAirframe, disposeAirframe } from '../../src/render/airframe';
import {
  CAMERA_MODES,
  CHASE_BACK_M,
  CHASE_UP_M,
  CameraRig,
  cockpitEye,
  nextCameraMode,
  SIDE_VIEW_POSITION,
} from '../../src/render/cameras';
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
  it('goes chase, cockpit, side, free and back to chase', () => {
    expect(CAMERA_MODES).toEqual(['chase', 'cockpit', 'side', 'free']);
    expect(nextCameraMode('chase')).toBe('cockpit');
    expect(nextCameraMode('cockpit')).toBe('side');
    expect(nextCameraMode('side')).toBe('free');
    expect(nextCameraMode('free')).toBe('chase');

    const rig = new CameraRig(16 / 9, DIMENSIONS);
    expect(rig.mode).toBe('chase');
    expect(rig.cycle()).toBe('cockpit');
    expect(rig.cycle()).toBe('side');
    expect(rig.cycle()).toBe('free');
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

/** A rig in `free`, placed once: the orbit now knows where the aircraft is. */
function enterFree(state: ReturnType<typeof initialState>): CameraRig {
  const rig = new CameraRig(16 / 9, DIMENSIONS);
  rig.cycle();
  rig.cycle();
  rig.cycle(); // free
  rig.update(state, 0.1);
  return rig;
}

/** The camera's own right and up axes: the plane the free view pans in. */
function screenAxes(rig: CameraRig): { forward: Vector3; right: Vector3; up: Vector3 } {
  const forward = new Vector3(0, 0, -1).applyQuaternion(rig.camera.quaternion);
  const right = new Vector3().crossVectors(forward, new Vector3(0, 1, 0)).normalize();
  const up = new Vector3().crossVectors(right, forward).normalize();
  return { forward, right, up };
}

const PITCH_LIMIT_RADIANS = (85 * Math.PI) / 180;

describe('the free camera', () => {
  it('starts from the side view, looking at the aircraft', () => {
    const state = initialState({ position: vec3(4, 2, -12) });
    const rig = enterFree(state);
    expect(rig.camera.position.toArray()).toEqual([...SIDE_VIEW_POSITION]);

    const { forward } = screenAxes(rig);
    const toAircraft = nedToThree(state.position).sub(rig.camera.position).normalize();
    expect(forward.dot(toAircraft)).toBeGreaterThan(0.999999);
  });

  it('yaws about world up, so a level drag keeps the height above the focus', () => {
    const state = initialState({ position: vec3(0, 2, -10) });
    const rig = enterFree(state);
    const focus = nedToThree(state.position);
    const heightBefore = rig.camera.position.y - focus.y;
    const before = rig.camera.position.clone();
    const radiusBefore = rig.camera.position.distanceTo(focus);

    rig.orbitDrag(150, 0);
    rig.update(state, 0.1);

    expect(rig.camera.position.y - focus.y).toBeCloseTo(heightBefore, 9);
    expect(rig.camera.position.distanceTo(focus)).toBeCloseTo(radiusBefore, 9);
    expect(rig.camera.position.distanceTo(before)).toBeGreaterThan(1);

    const { forward } = screenAxes(rig);
    const toFocus = focus.clone().sub(rig.camera.position).normalize();
    expect(forward.dot(toFocus)).toBeGreaterThan(0.999999);
  });

  it('clamps the pitch to 85 degrees at both ends', () => {
    const state = initialState({ position: vec3(0, 2, -10) });
    const rig = enterFree(state);
    const focus = nedToThree(state.position);
    const radius = rig.camera.position.distanceTo(focus);

    rig.orbitDrag(0, 100000);
    rig.update(state, 0.1);
    const overhead = rig.camera.position.clone().sub(focus).normalize();
    expect(overhead.y).toBeCloseTo(Math.sin(PITCH_LIMIT_RADIANS), 9);

    rig.orbitDrag(0, -200000);
    rig.update(state, 0.1);
    const below = rig.camera.position.clone().sub(focus).normalize();
    expect(below.y).toBeCloseTo(-Math.sin(PITCH_LIMIT_RADIANS), 9);

    // Never through the pole: the orbit keeps its radius at the clamp.
    expect(rig.camera.position.distanceTo(focus)).toBeCloseTo(radius, 9);
  });

  it('clamps the wheel to half a metre and two hundred', () => {
    const state = initialState({ position: vec3(0, 2, -10) });
    const rig = enterFree(state);
    const focus = nedToThree(state.position);

    rig.orbitZoom(1000);
    rig.update(state, 0.1);
    expect(rig.camera.position.distanceTo(focus)).toBeCloseTo(0.5, 9);

    rig.orbitZoom(-1000);
    rig.update(state, 0.1);
    expect(rig.camera.position.distanceTo(focus)).toBeCloseTo(200, 9);
  });

  it('zooms by a fraction of the distance, not by a fixed number of metres', () => {
    const state = initialState({ position: vec3(0, 2, -10) });
    const focus = nedToThree(state.position);

    const rig = enterFree(state);
    const start = rig.camera.position.distanceTo(focus);
    rig.orbitZoom(1);
    rig.update(state, 0.1);
    const first = rig.camera.position.distanceTo(focus);
    rig.orbitZoom(1);
    rig.update(state, 0.1);
    const second = rig.camera.position.distanceTo(focus);

    // The same notch is the same *ratio* at whatever distance it is used.
    expect(second / first).toBeCloseTo(first / start, 9);

    const triple = enterFree(state);
    triple.orbitZoom(3);
    triple.update(state, 0.1);
    expect(triple.camera.position.distanceTo(focus) / start).toBeCloseTo(
      (first / start) ** 3,
      9,
    );
  });

  it('pans the focus in the screen plane and keeps that offset with the aircraft', () => {
    const state = initialState({ position: vec3(0, 2, -10) });
    const rig = enterFree(state);
    const before = rig.camera.position.clone();
    const { forward, right, up } = screenAxes(rig);
    const focus = nedToThree(state.position);

    rig.orbitPan(120, 60, 720);
    rig.update(state, 0.1);
    const moved = rig.camera.position.clone().sub(before);
    expect(moved.length()).toBeGreaterThan(0.1);
    expect(moved.dot(forward)).toBeCloseTo(0, 9); // inside the screen plane
    expect(moved.dot(right)).toBeLessThan(0); // the model follows the cursor
    expect(moved.dot(up)).toBeGreaterThan(0); // a downward drag lifts the focus

    // The aircraft is no longer centred: the user panned off it on purpose.
    const after = screenAxes(rig);
    const toAircraft = nedToThree(state.position).sub(rig.camera.position).normalize();
    expect(after.forward.dot(toAircraft)).toBeLessThan(0.9999);

    // The pan offset is rigid with the aircraft: same angles, same distance, and
    // the whole rig slides by exactly the aircraft's own displacement.
    const panned = rig.camera.position.clone();
    const movedState = initialState({ position: vec3(5, 2, -10) });
    rig.update(movedState, 0.1);
    const delta = rig.camera.position.clone().sub(panned);
    expect(delta.x).toBeCloseTo(5, 9);
    expect(delta.y).toBeCloseTo(0, 9);
    expect(delta.z).toBeCloseTo(0, 9);
    // …and the whole rig slid with it: the aircraft keeps the same distance.
    expect(rig.camera.position.distanceTo(nedToThree(movedState.position))).toBeCloseTo(
      panned.distanceTo(focus),
      9,
    );
  });

  it('is world referenced: the aircraft\u2019s attitude does not turn the camera', () => {
    const level = initialState({ position: vec3(0, 2, -10) });
    const rig = enterFree(level);
    rig.update(level, 0.1); // the second placement is the one the orbit derives
    const position = rig.camera.position.clone();
    const quaternion = rig.camera.quaternion.clone();

    const rolled = initialState({
      position: vec3(0, 2, -10),
      attitude: quatFromAxisAngle(vec3(1, 0, 0), 0.7),
    });
    rig.update(rolled, 0.1);
    expect(rig.camera.position.toArray()).toEqual(position.toArray());
    expect(rig.camera.quaternion.toArray()).toEqual(quaternion.toArray());
  });

  it('leaves the other views alone when the mouse is used', () => {
    const state = initialState({ position: vec3(0, 2, -10) });
    const side = new CameraRig(16 / 9, DIMENSIONS);
    side.cycle();
    side.cycle(); // side
    side.update(state, 0.1);
    const position = side.camera.position.clone();
    const quaternion = side.camera.quaternion.clone();

    side.orbitDrag(200, 200);
    side.orbitZoom(3);
    side.orbitPan(200, 200, 720);
    side.update(state, 0.1);
    expect(side.camera.position.toArray()).toEqual(position.toArray());
    expect(side.camera.quaternion.toArray()).toEqual(quaternion.toArray());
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

/**
 * Where each view *listens* from, which is a camera fact and not an audio one.
 *
 * `listenerDistanceTo` is the distance between the listener the rig's placement
 * attributes and the model, and it is what the wind's level is mixed against (S8):
 * one measurement, read after the placement, so no view needs a gain of its own.
 * Pinning it here keeps "the side view is an external ground observer" a camera
 * statement; the audio tests pin what a metre is worth in gain.
 */
describe('the camera reports where it listens from', () => {
  /** A rig settled in `mode`: two hundred frames is long past the chase lag. */
  function settled(mode: (typeof CAMERA_MODES)[number], state: ReturnType<typeof initialState>) {
    const rig = new CameraRig(16 / 9, DIMENSIONS);
    while (rig.mode !== mode) {
      rig.cycle();
    }
    for (let frame = 0; frame < 200; frame += 1) {
      rig.update(state, 0.05);
    }
    return rig;
  }

  it('is the distance from the point each view attributes to its listener', () => {
    const state = initialState({ position: vec3(4, 2, -12) });
    for (const mode of CAMERA_MODES) {
      const rig = settled(mode, state);
      expect(rig.mode).toBe(mode);
      // Three of the four placements are rigid, so the attributed point *is* the
      // placed camera; a settled chase camera is at its station too.
      expect(rig.listenerDistanceTo(state)).toBeCloseTo(
        rig.camera.position.distanceTo(nedToThree(state.position)),
        12,
      );
    }
  });

  it('keeps the chase listener at its station while the camera catches up', () => {
    // The chase camera is a first-order filter of its station, so in flight it
    // trails the model. The listener this view attributes is the station — a visual
    // smoothing constant must not move the wind — while `side` and `free` are rigid
    // and report the placed camera exactly.
    const rig = new CameraRig(16 / 9, DIMENSIONS);
    let state = initialState({ position: vec3(0, 40, 0) });
    for (let frame = 0; frame < 200; frame += 1) {
      rig.update(state, 1 / 60);
    }
    for (let frame = 1; frame <= 180; frame += 1) {
      state = initialState({ position: vec3((20 * frame) / 60, 40, 0) });
      rig.update(state, 1 / 60);
    }

    const model = nedToThree(state.position);
    const attributed = rig.listenerDistanceTo(state);
    const placed = rig.camera.position.distanceTo(model);
    // The station is the standoff and stays there; the camera really did trail.
    expect(attributed).toBeCloseTo(Math.hypot(CHASE_BACK_M, CHASE_UP_M), 9);
    expect(placed).toBeGreaterThan(attributed + 1);
    expect(rig.camera.position.distanceTo(model)).toBeCloseTo(4.7237, 3);

    // The rigid views have no such gap: their reported distance is the camera's.
    for (const mode of ['cockpit', 'side', 'free'] as const) {
      const rigid = settled(mode, state);
      expect(rigid.listenerDistanceTo(state)).toBeCloseTo(
        rigid.camera.position.distanceTo(model),
        12,
      );
    }
  });

  it('reads the station the placement wrote down, without moving the camera', () => {
    const state = initialState({ position: vec3(0, 0, -10) });
    const rig = settled('side', state);
    const position = rig.camera.position.clone();
    const quaternion = rig.camera.quaternion.clone();
    const first = rig.listenerDistanceTo(state);
    expect(rig.listenerDistanceTo(state)).toBe(first);
    expect(rig.camera.position.toArray()).toEqual(position.toArray());
    expect(rig.camera.quaternion.toArray()).toEqual(quaternion.toArray());
    // No placement has happened, so it cannot have moved the rig into a view.
    expect(rig.mode).toBe('side');
  });

  it('hears from each fixed view at that view\'s own declared distance', () => {
    // A level aircraft at the origin, so each number is the view's own geometry.
    const state = initialState({ position: vec3(0, 0, 0) });

    // Chase: behind by CHASE_BACK_M and above by CHASE_UP_M, so the hypotenuse.
    expect(settled('chase', state).listenerDistanceTo(state)).toBeCloseTo(
      Math.hypot(CHASE_BACK_M, CHASE_UP_M),
      9,
    );
    expect(settled('chase', state).listenerDistanceTo(state)).toBeCloseTo(2.563201123595259, 9);

    // Cockpit: the eye inside the canopy, a thirteenth of a metre from the model's
    // own origin — the listener is *at* the model, which is why its wind is full.
    expect(settled('cockpit', state).listenerDistanceTo(state)).toBeCloseTo(
      cockpitEye(DIMENSIONS).length(),
      9,
    );
    expect(settled('cockpit', state).listenerDistanceTo(state)).toBeCloseTo(0.12884472485180914, 9);

    // Side: 20 m up the strip, 1.2 m high, 8 m to the side of the centreline.
    expect(SIDE_VIEW_POSITION).toEqual([20, 1.2, 8]);
    expect(settled('side', state).listenerDistanceTo(state)).toBeCloseTo(
      Math.hypot(20, 1.2, 8),
      9,
    );

    // Free: the orbit opens from the side view, so it starts at the same distance.
    expect(settled('free', state).listenerDistanceTo(state)).toBeCloseTo(
      Math.hypot(20, 1.2, 8),
      9,
    );
  });

  it('follows the free orbit in and out, because the distance is the orbit\'s', () => {
    const state = initialState({ position: vec3(0, 2, -10) });
    const rig = settled('free', state);
    expect(rig.listenerDistanceTo(state)).toBeCloseTo(rig.orbit.distance, 9);
    const before = rig.listenerDistanceTo(state);

    rig.orbitZoom(3);
    rig.update(state, 0.1);
    const closer = rig.listenerDistanceTo(state);
    expect(closer).toBeCloseTo(rig.orbit.distance, 9);
    expect(closer).toBeCloseTo(before / 1.1 ** 3, 9);

    rig.orbitZoom(-6);
    rig.update(state, 0.1);
    const further = rig.listenerDistanceTo(state);
    expect(further).toBeCloseTo(rig.orbit.distance, 9);
    expect(further).toBeGreaterThan(closer);
  });
});

/**
 * Switching airframe in the viewer: the model is rebuilt from the new dimensions
 * and the one it replaces is disposed.
 *
 * The viewer draws one airframe at a time, and that airframe is the one the owner
 * selected, so a switch has to rebuild the mesh from the new data file's own
 * dimensions rather than keep the model it already had. The camera rig is part of
 * the same rebuild: the cockpit eye sits in the greenhouse the dimensions place,
 * and a rig left over from the previous airframe would put the pilot's eye outside
 * the cabin he is sitting in.
 *
 * `src/render/geometry.ts` still draws the Ranger's *shapes* whatever airframe it
 * is handed (T4 owns the Cub's own shapes, and the HUD names the model being
 * drawn); what is pinned here is that the *dimensions* follow the selection and
 * that the replaced model is disposed, not leaked.
 *
 * The gear is drawn for both layouts: `GearDimensions` in `src/render/geometry.ts` is
 * built from `gearStations`, so the third station is named by the layout's role — the
 * `nose` wheel ahead of the CG on a tricycle, the `tail` wheel behind it on a
 * taildragger — with that wheel's own radius and axle drop. A station that cannot be
 * placed throws there, naming the field and the aircraft, instead of emitting `NaN`
 * into the leg and wheel builders; building the **Cub's** model is finite too.
 */
describe('switching airframes rebuilds the model from the new dimensions', () => {
  const RANGER = aircraftById('ranger-v2-1220').aircraft;
  const PA18 = aircraftById('pa18-super-cub-1700').aircraft;

  it('hands the renderer the dimensions of the airframe that is selected', () => {
    const ranger = buildAirframe(RANGER);
    const cub = buildAirframe(PA18);
    expect(ranger.dimensions.wing.span).toBeCloseTo(1.22, 9);
    expect(cub.dimensions.wing.span).toBeCloseTo(1.7, 9);
    expect(cub.dimensions.length).toBeCloseTo(1.136, 9);
    expect(cub.dimensions.wing.area).toBeGreaterThan(ranger.dimensions.wing.area);
    // A rebuild, not a relabelled Ranger: the stations of the two models differ.
    expect(cub.dimensions.noseX).not.toBeCloseTo(ranger.dimensions.noseX, 3);
    expect(cub.dimensions.cabin.frontX).not.toBeCloseTo(ranger.dimensions.cabin.frontX, 3);
    expect(cub.group.name).toBe('airframe');
  });

  it('disposes the model it replaces, once per geometry and material, and unmounts it', () => {
    // The Ranger's shapes, because releasing a model is the same work whatever it
    // was made of, and building the Cub's own report calls the tricycle gear
    // builder with `NaN` stations (see the note on this suite).
    const model = buildAirframe(RANGER);
    const scene = new Scene();
    scene.add(model.group);

    const disposals = new Map<BufferGeometry | Material, number>();
    model.group.traverse((object) => {
      if (!(object instanceof Mesh)) {
        return;
      }
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const disposable of [object.geometry, ...materials]) {
        if (disposals.has(disposable)) {
          continue;
        }
        disposals.set(disposable, 0);
        disposable.addEventListener('dispose', () => {
          disposals.set(disposable, (disposals.get(disposable) ?? 0) + 1);
        });
      }
    });
    expect(disposals.size).toBeGreaterThan(20);

    disposeAirframe(model);
    // Unmounted from the scene, and every geometry and material released exactly
    // once — three disposes a shared tyre geometry once, not once per wheel.
    expect(scene.children).not.toContain(model.group);
    expect(model.group.parent).toBeNull();
    expect([...disposals.values()].filter((count) => count !== 1)).toEqual([]);
  });

  it('seats the cockpit camera in the canopy of the airframe it is handed', () => {
    const rangerDimensions = airframeDimensions(RANGER);
    const cubDimensions = airframeDimensions(PA18);
    const ranger = new CameraRig(1, rangerDimensions);
    const cub = new CameraRig(1, cubDimensions);
    // chase -> cockpit, the cycle's own order.
    ranger.cycle();
    cub.cycle();
    expect(ranger.mode).toBe('cockpit');
    expect(cub.mode).toBe('cockpit');

    const state = initialState({ position: vec3(0, 0, -1) });
    ranger.update(state, 0.1);
    cub.update(state, 0.1);

    // Each eye sits inside its own greenhouse, not the other airframe's.
    for (const [rig, dimensions] of [
      [ranger, rangerDimensions],
      [cub, cubDimensions],
    ] as const) {
      const { canopy } = dimensions;
      expect(rig.camera.position.x).toBeGreaterThan(canopy.stationX - canopy.length / 2);
      expect(rig.camera.position.x).toBeLessThan(canopy.stationX + canopy.length / 2);
    }
    // And they are not the same place, so a switch really re-seats the camera.
    expect(ranger.camera.position.distanceTo(cub.camera.position)).toBeGreaterThan(0.02);
  });
});
