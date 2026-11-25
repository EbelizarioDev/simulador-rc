/**
 * The three cameras.
 *
 * - **chase**: behind and above the model, looking at it. The offset is built
 *   from the aircraft's *horizontal* nose direction, so a banked aircraft does not
 *   roll the camera with it — a chase view that banks is unusable for judging an
 *   approach. It lags the model by a fixed time constant, `1 - exp(-dt/tau)`, so
 *   the smoothing is frame-rate independent and does not add a second integrator.
 * - **cockpit**: at the pilot's eye, inside the canopy the geometry module places,
 *   bolted to the airframe. It banks and pitches with the model because a pilot
 *   does.
 * - **side**: a fixed point beside the strip that turns to keep the model in
 *   frame. This is the view for watching a flare: a fixed camera is the only one
 *   where "the nose is still high" and "it is sinking" are both readable at once.
 *
 * Nothing here reads the aircraft's physics. A camera is a choice of viewpoint,
 * and every one of them looks at the state the core returned.
 */

import { PerspectiveCamera, Quaternion, Vector3 } from 'three';

import { FORWARD, rotateBodyToWorld } from '../core/frames';
import type { FlightState } from '../core/simulation';
import type { AirframeDimensions } from './geometry';
import { attitudeToThree, nedToThree } from './frame';

/** The three views, in the order `C` cycles them. */
export type CameraMode = 'chase' | 'cockpit' | 'side';

export const CAMERA_MODES: readonly CameraMode[] = ['chase', 'cockpit', 'side'];

/** The next view after `mode`: the whole of the cycle's behaviour. */
export function nextCameraMode(mode: CameraMode): CameraMode {
  const index = CAMERA_MODES.indexOf(mode);
  return CAMERA_MODES[(index + 1) % CAMERA_MODES.length] as CameraMode;
}

/** How far behind the model the chase camera sits, metres. */
export const CHASE_BACK_M = 2.4;

/** How far above it, metres. */
export const CHASE_UP_M = 0.9;

/** What the chase camera aims at, above the CG, metres. */
export const CHASE_LOOK_UP_M = 0.15;

/** The chase camera's lag, seconds. Short enough to feel attached. */
export const CHASE_LAG_SECONDS = 0.12;

/** The fixed side view: mid-strip, eight metres east of the centreline. */
export const SIDE_VIEW_POSITION: readonly [number, number, number] = [20, 1.2, 8];

/** Vertical field of view, degrees. Wide enough to keep the strip in frame. */
export const CAMERA_FIELD_OF_VIEW_DEGREES = 55;

/** Near and far planes, metres. The model is 1 m; the field is 4 km. */
export const CAMERA_NEAR_M = 0.05;
export const CAMERA_FAR_M = 4000;

/**
 * A camera's forward axis is -Z, and the airframe's nose is +X, so the cockpit
 * camera is the airframe's own attitude turned a quarter turn about +Y.
 */
const EYE_ROTATION = new Quaternion().setFromAxisAngle(
  new Vector3(0, 1, 0),
  -Math.PI / 2,
);

/** A camera rig over an airframe: one camera, three ways of placing it. */
export class CameraRig {
  readonly camera: PerspectiveCamera;

  private index = 0;

  /** False until the first placement, so a mode switch does not fly in. */
  private placed = false;

  private readonly dimensions: AirframeDimensions;

  constructor(aspect: number, dimensions: AirframeDimensions) {
    this.dimensions = dimensions;
    this.camera = new PerspectiveCamera(
      CAMERA_FIELD_OF_VIEW_DEGREES,
      aspect,
      CAMERA_NEAR_M,
      CAMERA_FAR_M,
    );
  }

  get mode(): CameraMode {
    return CAMERA_MODES[this.index] as CameraMode;
  }

  /** The next view in the cycle, with the placement re-snapped. */
  cycle(): CameraMode {
    this.index = (this.index + 1) % CAMERA_MODES.length;
    this.placed = false;
    return this.mode;
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /** Place the camera for this state. `dt` is real seconds since the last frame. */
  update(state: FlightState, dt: number): void {
    if (this.mode === 'cockpit') {
      this.placeCockpit(state);
    } else if (this.mode === 'side') {
      this.placeSide(state);
    } else {
      this.placeChase(state, dt);
    }
  }

  private placeChase(state: FlightState, dt: number): void {
    const aircraft = nedToThree(state.position);
    const nose = nedToThree(rotateBodyToWorld(state.attitude, FORWARD));
    const back = new Vector3(-nose.x, 0, -nose.z);
    if (back.lengthSq() < 1e-9) {
      // Nose straight up or down: there is no horizontal "behind" to sit in, so
      // the camera falls back to the world's -x instead of dividing by zero.
      back.set(-1, 0, 0);
    }
    back.normalize();

    const desired = aircraft.clone().addScaledVector(back, CHASE_BACK_M);
    desired.y = aircraft.y + CHASE_UP_M;

    if (!this.placed || !(dt > 0)) {
      this.camera.position.copy(desired);
      this.placed = true;
    } else {
      const blend = 1 - Math.exp(-dt / CHASE_LAG_SECONDS);
      this.camera.position.lerp(desired, blend);
    }
    this.camera.lookAt(aircraft.x, aircraft.y + CHASE_LOOK_UP_M, aircraft.z);
  }

  private placeCockpit(state: FlightState): void {
    const { canopy } = this.dimensions;
    const eye = new Vector3(
      canopy.stationX - canopy.length * 0.25,
      canopy.centreY + canopy.height * 0.45,
      0,
    );
    const attitude = attitudeToThree(state.attitude);
    this.camera.position
      .copy(eye)
      .applyQuaternion(attitude)
      .add(nedToThree(state.position));
    this.camera.quaternion.copy(attitude).multiply(EYE_ROTATION);
    this.placed = true;
  }

  private placeSide(state: FlightState): void {
    this.camera.position.set(...SIDE_VIEW_POSITION);
    this.camera.lookAt(nedToThree(state.position));
    this.placed = true;
  }
}
