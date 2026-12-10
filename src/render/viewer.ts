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
 * height cue on a flare anywhere along a 180 m strip.
 *
 * **The light is a gradient and the picture has a curve.** The scene's environment is
 * a sky/ground gradient generated in code and baked by `PMREMGenerator` — there is no
 * HDRI and no fetched image, which is the airfield's own rule — and its mean radiance
 * is published as an ambient light beside it, so the software instrument in `tools/fit`
 * can shade an airframe with the same fill without a GPU. The renderer then writes the
 * frame through ACES filmic tone mapping at a declared exposure into sRGB, and both
 * numbers live in `world.ts` so the browser and the instrument cannot drift apart.
 *
 * The wind sock is the field's own instrument, so it is told the air the model is
 * flying in — `windAt(simulated time)`, the same wind the core integrates — and not
 * a number the renderer invents. It is refreshed twice a second rather than every
 * frame: a sock is a visual average, and the per-frame path then allocates nothing.
 */

import {
  ACESFilmicToneMapping,
  PCFSoftShadowMap,
  PMREMGenerator,
  SRGBColorSpace,
  WebGLRenderer,
  type DirectionalLight,
  type Scene,
  type Texture,
} from 'three';

import { STILL_AIR, type Atmosphere } from '../core/atmosphere';
import type { Aircraft } from '../core/aircraft';
import { hasCriticalDamage, type DamageState } from '../core/damage';
import { NEUTRAL_CONTROLS, type ControlInputs } from '../core/forces';
import type { FlightState } from '../core/simulation';
import { buildAirframe, disposeAirframe, type AirframeModel } from './airframe';
import { CameraRig, type CameraMode } from './cameras';
import {
  SUN_OFFSET,
  TONE_MAPPING_EXPOSURE,
  applyEnvironment,
  buildWorld,
  type WindSock,
} from './world';

/** How often the wind sock is told the wind, in simulated seconds. */
const WIND_SOCK_PERIOD_SECONDS = 0.5;

/** The air a viewer flies in when nobody has handed it one: still air, always. */
const STILL_AIR_AT_ALL_TIMES = (): Atmosphere => STILL_AIR;

/** The whole view, ready to be called once per animation frame. */
export class Viewer {
  readonly renderer: WebGLRenderer;

  readonly scene: Scene;

  /** The camera rig over the model on the screen; rebuilt with it by `setAircraft`. */
  cameras: CameraRig;

  /** The model on the screen. Replaced, and the old one disposed, by `setAircraft`. */
  airframe: AirframeModel;

  /** The baked environment map the scene's materials sample, kept so it can be disposed. */
  readonly environment: Texture;

  private readonly sun: DirectionalLight;

  private readonly windSock: WindSock;

  /**
   * The air the model is flying in, so the sock can show it.
   *
   * A provider and not a value: the browser switches the wind on and off while it
   * flies (`G`), and a sock built with the air it happened to start in would lie the
   * moment that key is pressed. It defaults to still air, which is the honest
   * reading when nobody has handed the viewer an atmosphere; the browser hands it
   * `() => flight.atmosphere` from `src/app/main.ts`, pinned by
   * `tests/render/world.test.ts` › "the browser hands the viewer the live air".
   */
  private readonly air: () => Atmosphere;

  /** Simulated seconds since the sock was last told the wind. */
  private windElapsed = WIND_SOCK_PERIOD_SECONDS;

  /**
   * The stick the model draws with, allocated once.
   *
   * `render` accepts either the whole stick the core was handed — which is what
   * `src/app/main.ts` passes now, so the ailerons, the elevator, the rudder and the
   * nose wheel follow the pilot in the browser — or a bare throttle, for a caller
   * that has nothing but a lever. A bare throttle is written into this object, so
   * the fallback costs no allocation on the per-frame path either, and
   * `tests/render/airframe.test.ts` pins that `main.ts` keeps passing the whole
   * stick (`odd/tasks/airframe-fidelity.md`, L4).
   */
  private readonly stick: {
    aileron: number;
    elevator: number;
    rudder: number;
    throttle: number;
    flap: number;
  } = {
    aileron: NEUTRAL_CONTROLS.aileron,
    elevator: NEUTRAL_CONTROLS.elevator,
    rudder: NEUTRAL_CONTROLS.rudder,
    throttle: NEUTRAL_CONTROLS.throttle,
    // A caller with only a throttle has no flap lever, and a closed lever is a clean wing.
    flap: 0,
  };

  constructor(
    canvas: HTMLCanvasElement,
    aircraft: Aircraft,
    air: () => Atmosphere = STILL_AIR_AT_ALL_TIMES,
  ) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFSoftShadowMap;
    // **The display transform.** ACES filmic at a declared exposure, written into an sRGB buffer:
    // the curve is `toneMap` in `world.ts`, which the software instrument in `tools/fit` calls, so a
    // golden measures the picture this renderer writes and not a linear buffer nobody displays.
    // `tests/render/world.test.ts` holds the two to three's own shader, numerically.
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = TONE_MAPPING_EXPOSURE;
    this.renderer.outputColorSpace = SRGBColorSpace;

    const world = buildWorld();
    this.scene = world.scene;
    this.sun = world.sun;
    this.windSock = world.windSock;
    this.air = air;

    // **The light.** A sky/ground gradient generated in code, baked into the cube map the standard
    // materials sample, so a metal has something to reflect and a shadow is lit by a sky instead of
    // by a constant. No image, no fetch: the airfield stays code (ADR 0005).
    const pmrem = new PMREMGenerator(this.renderer);
    this.environment = applyEnvironment(this.scene, pmrem);
    pmrem.dispose();

    this.airframe = buildAirframe(aircraft);
    this.scene.add(this.airframe.group);

    this.cameras = new CameraRig(1, this.airframe.dimensions);
    this.resize(canvas.clientWidth || 1280, canvas.clientHeight || 720);
  }

  /**
   * Mount another airframe: rebuild the model from the new dimensions, and dispose
   * the one being replaced.
   *
   * The model is rebuilt rather than rescaled because an airframe's dimensions are
   * its own data file's (`airframeDimensions`): the two aircraft are 1.22 m and
   * 1.70 m apart in span, and a model that kept the old mesh would be drawing an
   * airframe the owner did not select. Every geometry and material of the old model
   * is disposed exactly once, so switching does not leak a mesh per press.
   *
   * The camera rig is rebuilt with it, for the same reason the model is: the
   * cockpit eye sits in the greenhouse the dimensions place, and a rig left over
   * from the previous airframe would look out of a cabin the new model does not
   * have. The view the owner was in is kept, so `C` does not jump when he switches.
   */
  setAircraft(aircraft: Aircraft): void {
    const mode = this.cameras.mode;
    const aspect = this.cameras.camera.aspect;

    disposeAirframe(this.airframe);
    this.airframe = buildAirframe(aircraft);
    this.scene.add(this.airframe.group);

    const cameras = new CameraRig(aspect, this.airframe.dimensions);
    while (cameras.mode !== mode) {
      cameras.cycle();
    }
    this.cameras = cameras;
  }

  /** Follow the canvas size. The CSS keeps the canvas full-screen. */
  resize(width: number, height: number): void {
    this.renderer.setSize(width, height, false);
    this.cameras.setAspect(width / height);
  }

  cycleCamera(): CameraMode {
    return this.cameras.cycle();
  }

  /**
   * Draw one frame from the core's state. `dt` is real seconds since the last.
   *
   * The third argument is the stick the core was handed, or a bare throttle for a
   * caller that only has one; see `stick`.
   */
  render(
    state: FlightState,
    dt: number,
    throttleOrControls: number | ControlInputs,
    damage?: DamageState,
  ): void {
    let controls: ControlInputs;
    if (typeof throttleOrControls === 'number') {
      this.stick.throttle = throttleOrControls;
      this.stick.aileron = NEUTRAL_CONTROLS.aileron;
      this.stick.elevator = NEUTRAL_CONTROLS.elevator;
      this.stick.rudder = NEUTRAL_CONTROLS.rudder;
      // The bare-throttle fallback means a clean wing, on every airframe.
      this.stick.flap = 0;
      controls = this.stick;
    } else {
      controls = throttleOrControls;
    }
    this.airframe.setDamage(damage);
    this.airframe.update(state, damage !== undefined && hasCriticalDamage(damage) ? 0 : dt, controls);
    this.cameras.update(state, dt);

    this.windElapsed += dt;
    if (this.windElapsed >= WIND_SOCK_PERIOD_SECONDS) {
      this.windElapsed = 0;
      this.windSock.setWind(this.air().windAt(state.time));
    }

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
