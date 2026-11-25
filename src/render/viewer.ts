/**
 * The viewer: one WebGL renderer, one scene, one airframe, one camera rig.
 *
 * This is the only file in `src/render/` that needs a browser. Everything it
 * draws comes from the modules beside it — the world from `world.ts`, the model
 * from `airframe.ts`, the viewpoint from `cameras.ts` — so the parts that can be
 * measured are measurable in Node and only the plumbing lives here.
 *
 * The sun and its shadow box travel with the aircraft: the direction never
 * changes (it is still one directional light), but the shadow map stays sharp
 * wherever the model is over the field, which is what makes the shadow usable as a
 * height cue on a flare anywhere along a 120 m strip.
 */

import { PCFSoftShadowMap, WebGLRenderer, type DirectionalLight, type Scene } from 'three';

import type { Aircraft } from '../core/aircraft';
import type { FlightState } from '../core/simulation';
import { buildAirframe, type AirframeModel } from './airframe';
import { CameraRig, type CameraMode } from './cameras';
import { SUN_OFFSET, buildWorld } from './world';

/** The whole view, ready to be called once per animation frame. */
export class Viewer {
  readonly renderer: WebGLRenderer;

  readonly scene: Scene;

  readonly cameras: CameraRig;

  readonly airframe: AirframeModel;

  private readonly sun: DirectionalLight;

  constructor(canvas: HTMLCanvasElement, aircraft: Aircraft) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFSoftShadowMap;

    const world = buildWorld();
    this.scene = world.scene;
    this.sun = world.sun;

    this.airframe = buildAirframe(aircraft);
    this.scene.add(this.airframe.group);

    this.cameras = new CameraRig(1, this.airframe.dimensions);
    this.resize(canvas.clientWidth || 1280, canvas.clientHeight || 720);
  }

  /** Follow the canvas size. The CSS keeps the canvas full-screen. */
  resize(width: number, height: number): void {
    this.renderer.setSize(width, height, false);
    this.cameras.setAspect(width / height);
  }

  cycleCamera(): CameraMode {
    return this.cameras.cycle();
  }

  /** Draw one frame from the core's state. `dt` is real seconds since the last. */
  render(state: FlightState, dt: number, throttle: number): void {
    this.airframe.update(state, dt, throttle);
    this.cameras.update(state, dt);

    const { position } = this.airframe.group;
    this.sun.position.set(
      position.x + SUN_OFFSET.x,
      position.y + SUN_OFFSET.y,
      position.z + SUN_OFFSET.z,
    );
    this.sun.target.position.copy(position);
    this.sun.target.updateMatrixWorld();

    this.renderer.render(this.scene, this.cameras.camera);
  }
}
