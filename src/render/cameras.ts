/**
 * The four cameras.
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
 * - **free**: an orbit rig the user drives with the mouse — left-drag to yaw and
 *   pitch around a focus point, the wheel to change the distance, right-drag to
 *   pan the focus. It is **world referenced**, not bolted to the airframe: the
 *   model's attitude never turns it, so a banked aircraft stays banked in frame.
 *   The focus follows the aircraft's position every frame and the user's pan offset
 *   is carried along with it, so the view keeps up with the model on the keyboard
 *   while the viewpoint stays where the user put it.
 *
 * The free view is the only one with state of its own, and that state is pure
 * numbers (`OrbitRig`): deltas in, deltas out, no DOM and no clock, so
 * `tests/render/cameras.test.ts` can drive it without a browser. `src/app/main.ts`
 * owns the mouse events that feed it, the way it owns the keys.
 *
 * Nothing here reads the aircraft's physics. A camera is a choice of viewpoint,
 * and every one of them looks at the state the core returned.
 */

import { PerspectiveCamera, Quaternion, Vector3 } from 'three';

import { FORWARD, rotateBodyToWorld } from '../core/frames';
import type { FlightState } from '../core/simulation';
import type { AirframeDimensions } from './geometry';
import { attitudeToThree, nedToThree } from './frame';

export type CameraMode = 'chase' | 'cockpit' | 'side' | 'free' | 'pilot-station';

/** The four free-flight views, in the order `C` cycles them. */
export const CAMERA_MODES: readonly CameraMode[] = ['chase', 'cockpit', 'side', 'free'];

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

/** Standing eye height, just behind the central marked pilot station. */
const PILOT_STATION_POSITION = [10, 1.65, -11] as const;

/** Vertical field of view, degrees. Wide enough to keep the strip in frame. */
export const CAMERA_FIELD_OF_VIEW_DEGREES = 55;

/** Near and far planes, metres. The model is 1 m; the field is 4 km. */
export const CAMERA_NEAR_M = 0.05;
export const CAMERA_FAR_M = 4000;

/**
 * How far a free orbit may pitch above or below its focus, radians (85 degrees).
 *
 * The pole is where the orbit has no defined right or left, so a camera that
 * reached it would flip and lose the pan plane. Stopping five degrees short
 * keeps every frame in the orbit well-conditioned.
 */
export const FREE_PITCH_LIMIT_RADIANS = (85 * Math.PI) / 180;

/** The closest and furthest a free orbit may sit from its focus, metres. */
export const FREE_MIN_DISTANCE_M = 0.5;
export const FREE_MAX_DISTANCE_M = 200;

/**
 * One wheel notch's change of distance, as a ratio. Multiplicative rather than a
 * fixed number of metres, so one notch covers the same *fraction* of the view at
 * half a metre as at a hundred: a metre-per-notch zoom is unusable up close and
 * glacial far away.
 */
export const FREE_ZOOM_PER_NOTCH = 1.1;

/** How far one pixel of a free orbit's drag turns it, radians (about 0.29 deg). */
export const FREE_ORBIT_RADIANS_PER_PIXEL = 0.005;

/** World up in three's Y-up frame. */
const WORLD_UP = new Vector3(0, 1, 0);

/** `value` limited to [`min`, `max`]. */
function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * The free view's orbit: a focus point, an angle around it and a distance from it.
 *
 * Pure state and pure arithmetic — every method takes numbers (pixels, notches,
 * a viewport height) and returns nothing, and every number the user sees comes
 * from `CameraRig` asking this object where to put the camera. No DOM, no clock, no
 * `window`, so a test can drive it directly.
 *
 * Signs are "the model follows the cursor", the feel a mouse gives on every 3D
 * viewer: dragging right swings the camera left round the focus (so the aircraft
 * turns with the drag), dragging down lifts the focus (so the aircraft slides down
 * the screen), and the wheel's forward notch comes towards the focus.
 */
export class OrbitRig {
  /** Angle about world up: the camera's bearing from the focus, radians. */
  yaw = 0;

  /** Angle above the focus's horizon, radians, clamped to ±85 degrees. */
  pitch = 0;

  /** How far the camera sits from the focus, metres. */
  distance = 20;

  /** Where the user has slid the focus away from the aircraft, metres, world axes. */
  readonly pan = new Vector3();

  private readonly forward = new Vector3();

  private readonly right = new Vector3();

  private readonly up = new Vector3();

  /** The unit vector from the focus towards the camera, written into `out`. */
  direction(out: Vector3): Vector3 {
    const horizontal = Math.cos(this.pitch);
    return out.set(
      horizontal * Math.sin(this.yaw),
      Math.sin(this.pitch),
      horizontal * Math.cos(this.yaw),
    );
  }

  /** The camera's own right and up axes, in world space, from the angles alone. */
  screenAxes(right: Vector3, up: Vector3): void {
    this.direction(this.forward).negate(); // the camera looks in at the focus
    right.crossVectors(this.forward, WORLD_UP).normalize();
    up.crossVectors(right, this.forward).normalize();
  }

  /** Yaw and pitch from a left-button drag, in screen pixels. */
  drag(deltaXPixels: number, deltaYPixels: number): void {
    this.yaw -= deltaXPixels * FREE_ORBIT_RADIANS_PER_PIXEL;
    this.pitch = clamp(
      this.pitch + deltaYPixels * FREE_ORBIT_RADIANS_PER_PIXEL,
      -FREE_PITCH_LIMIT_RADIANS,
      FREE_PITCH_LIMIT_RADIANS,
    );
  }

  /**
   * Change the distance as the wheel does. Positive `notches` travel towards the
   * focus (the wheel's forward roll) and the change is multiplicative, then
   * clamped to [0.5 m, 200 m].
   */
  zoom(notches: number): void {
    this.distance = clamp(
      this.distance * FREE_ZOOM_PER_NOTCH ** -notches,
      FREE_MIN_DISTANCE_M,
      FREE_MAX_DISTANCE_M,
    );
  }

  /**
   * Slide the focus in the camera's own screen plane, in screen pixels.
   *
   * The metres-per-pixel scale comes from the distance and the field of view over
   * the viewport's height, so a drag moves the same fraction of the screen however
   * far the orbit sits from its focus.
   */
  panByPixels(deltaXPixels: number, deltaYPixels: number, viewportHeightPixels: number): void {
    if (!(viewportHeightPixels > 0)) {
      return;
    }
    const visibleHeightM =
      2 * this.distance * Math.tan(((CAMERA_FIELD_OF_VIEW_DEGREES / 2) * Math.PI) / 180);
    const metresPerPixel = visibleHeightM / viewportHeightPixels;
    this.screenAxes(this.right, this.up);
    this.pan
      .addScaledVector(this.right, -deltaXPixels * metresPerPixel)
      .addScaledVector(this.up, deltaYPixels * metresPerPixel);
  }

  /**
   * Adopt a starting camera position around `focus`, as the angles that put the
   * camera exactly there. Used once, when `free` is first selected: the view opens
   * from the fixed side view instead of teleporting to nowhere, and the pan offset
   * starts at zero.
   */
  snapFrom(cameraPosition: Vector3, focus: Vector3): void {
    const offset = cameraPosition.clone().sub(focus);
    const distance = offset.length();
    this.pan.set(0, 0, 0);
    if (!(distance > 1e-9)) {
      this.yaw = 0;
      this.pitch = 0;
      this.distance = FREE_MIN_DISTANCE_M;
      return;
    }
    this.pitch = clamp(
      Math.asin(clamp(offset.y / distance, -1, 1)),
      -FREE_PITCH_LIMIT_RADIANS,
      FREE_PITCH_LIMIT_RADIANS,
    );
    this.yaw = Math.atan2(offset.x, offset.z);
    this.distance = clamp(distance, FREE_MIN_DISTANCE_M, FREE_MAX_DISTANCE_M);
  }

  /** Put `camera` where the orbit says, looking in at `focus`. */
  place(camera: PerspectiveCamera, focus: Vector3): void {
    this.direction(this.forward);
    camera.position.copy(focus).addScaledVector(this.forward, this.distance);
    camera.lookAt(focus);
  }
}

/**
 * The pilot's eye in the model's own frame, metres: the point the cockpit camera is
 * placed at, derived from the canopy the dimensions declare.
 *
 * Exported because the software instrument in `tools/fit` draws the 30 m view from the
 * same station S2's legibility condition is written about, and a second derivation of
 * "where the pilot's eye is" would be a second answer. The eye sits a quarter of the
 * canopy's length forward of its centre and 45 % of its height above it, which is
 * where a seated pilot's eye is in a greenhouse of that size.
 */
export function cockpitEye(dimensions: AirframeDimensions): Vector3 {
  const { canopy } = dimensions;
  return new Vector3(
    canopy.stationX - canopy.length * 0.25,
    canopy.centreY + canopy.height * 0.45,
    0,
  );
}

/**
 * A camera's forward axis is -Z, and the airframe's nose is +X, so the cockpit
 * camera is the airframe's own attitude turned a quarter turn about +Y.
 */
const EYE_ROTATION = new Quaternion().setFromAxisAngle(
  new Vector3(0, 1, 0),
  -Math.PI / 2,
);

/** A camera rig over an airframe: one camera, four ways of placing it. */
export class CameraRig {
  readonly camera: PerspectiveCamera;

  private currentMode: CameraMode = 'chase';

  /** False until the first placement, so a mode switch does not fly in. */
  private placed = false;

  /**
   * The free view's orbit, exposed because it is pure state: the host only feeds
   * it mouse deltas, and the tests drive it directly.
   */
  readonly orbit = new OrbitRig();

  /** False until `free` has been entered once, so its opening snap happens once. */
  private orbitReady = false;

  private readonly dimensions: AirframeDimensions;

  private readonly startPosition = new Vector3();

  private readonly focus = new Vector3();

  /**
   * The point this rig's placement *attributes* to the listener, in three's frame:
   * where the view places its listener, which is the camera's own position in every
   * fixed view and the station the chase camera is catching up to. See
   * `listenerDistanceTo` for why the lag is not part of the listening point.
   */
  private readonly station = new Vector3();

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
    return this.currentMode;
  }

  setMode(mode: CameraMode): void {
    this.currentMode = mode;
    this.placed = false;
  }

  /** The next ordinary view in the cycle, with the placement re-snapped. */
  cycle(): CameraMode {
    this.setMode(nextCameraMode(this.mode));
    return this.mode;
  }

  /**
   * Yaw and pitch the free orbit by a left-button drag, in screen pixels. A drag in
   * any other view is ignored, so the free orbit cannot drift unseen.
   */
  orbitDrag(deltaXPixels: number, deltaYPixels: number): void {
    if (this.mode === 'free') {
      this.orbit.drag(deltaXPixels, deltaYPixels);
    }
  }

  /** Zoom the free orbit by a signed number of wheel notches. Ignored elsewhere. */
  orbitZoom(notches: number): void {
    if (this.mode === 'free') {
      this.orbit.zoom(notches);
    }
  }

  /**
   * Pan the free orbit's focus by a right-button drag, in screen pixels, inside a
   * viewport `viewportHeightPixels` tall. Ignored outside the free view.
   */
  orbitPan(deltaXPixels: number, deltaYPixels: number, viewportHeightPixels: number): void {
    if (this.mode === 'free') {
      this.orbit.panByPixels(deltaXPixels, deltaYPixels, viewportHeightPixels);
    }
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /**
   * How far the listener sits from the model, metres: the distance from the point
   * this view's placement attributes to its listener to the aircraft's position.
   *
   * This is the number the wind's level is mixed against (S8: present in the
   * following view, reduced in the lateral/ground-pilot view), and it is deliberately
   * a *measurement* rather than a mode: the chase camera's station is 2.5632 m behind
   * and above the model, the cockpit camera's is inside the canopy 0.13 m from the
   * model's own origin, the fixed side camera's is 8.1-21.6 m from an aircraft on the
   * strip, and the free view's is whatever the owner's zoom and pan have made of it.
   * The gain itself is not decided here — `src/core/audio.ts` owns what a metre is
   * worth — and `src/app/main.ts` reads this after `viewer.render` has placed the
   * camera for the frame.
   *
   * **The chase view's station, not its smoothed position.** That camera is a
   * first-order filter of its station (`CHASE_LAG_SECONDS`), so in flight it trails
   * the model: at 20 m/s the camera sits 4.7 m away while its station is still 2.56 m.
   * A visual smoothing constant must not decide a level — the owner accepted the
   * wind in this view as it is, and a lag changed for the picture's sake would move
   * the sound with it — so the following view's listener is attributed to its station
   * and is at full wind at every speed, while `side` and `free` report the placed
   * camera exactly, because those placements are rigid and their distance *is* the
   * viewpoint. The transient this excludes is under a metre and the audio's own 80 ms
   * envelope is longer than it lasts.
   *
   * Read after the placement, never before: before the frame's `update` the station is
   * still the previous frame's, which on a camera change is a different view's. The
   * aircraft's position is converted with the module's own `nedToThree`, so there is
   * no second frame mapping anywhere.
   */
  listenerDistanceTo(state: FlightState): number {
    return this.station.distanceTo(nedToThree(state.position));
  }

  /** Place the camera for this state. `dt` is real seconds since the last frame. */
  update(state: FlightState, dt: number): void {
    if (this.mode === 'cockpit') {
      this.placeCockpit(state);
    } else if (this.mode === 'side' || this.mode === 'pilot-station') {
      this.placeObserver(state, this.mode === 'side' ? SIDE_VIEW_POSITION : PILOT_STATION_POSITION);
    } else if (this.mode === 'free') {
      this.placeFree(state);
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

    // The station this view attributes to its listener: the offset the camera is
    // catching up to, not the smoothed position it is at this frame.
    this.station.copy(desired);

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
    const eye = cockpitEye(this.dimensions);
    const attitude = attitudeToThree(state.attitude);
    this.camera.position
      .copy(eye)
      .applyQuaternion(attitude)
      .add(nedToThree(state.position));
    this.camera.quaternion.copy(attitude).multiply(EYE_ROTATION);
    this.station.copy(this.camera.position);
    this.placed = true;
  }

  private placeObserver(state: FlightState, position: readonly [number, number, number]): void {
    this.camera.position.set(...position);
    this.camera.lookAt(nedToThree(state.position));
    this.station.copy(this.camera.position);
    this.placed = true;
  }

  /**
   * The free view: the user's orbit around a focus that rides with the aircraft.
   *
   * The first placement opens from the fixed side view looking at the aircraft —
   * entering `free` is then a change of control, not a teleport — and it is exact,
   * with no blend: an orbit is rigid, so the model moving never pulls the rig in.
   * Later entries into `free` keep the orbit the user left, pan offset and all.
   */
  private placeFree(state: FlightState): void {
    const aircraft = nedToThree(state.position);
    if (!this.orbitReady) {
      this.startPosition.set(...SIDE_VIEW_POSITION);
      this.orbit.snapFrom(this.startPosition, aircraft);
      this.orbitReady = true;
      this.camera.position.copy(this.startPosition);
      this.camera.lookAt(aircraft);
    } else {
      // The pan offset is in world axes and stays with the aircraft, so the focus
      // is the model's position plus it — never rotated by the airframe.
      this.focus.copy(aircraft).add(this.orbit.pan);
      this.orbit.place(this.camera, this.focus);
    }
    this.station.copy(this.camera.position);
    this.placed = true;
  }
}
