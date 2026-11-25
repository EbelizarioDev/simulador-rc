/**
 * The aircraft as a scene object: named parts, materials, and the state → mesh
 * transform.
 *
 * There is exactly **one** animation path in this file, and it is the last part of
 * it: the propeller spins at the airframe's own design rpm times the throttle and
 * the wheels turn at the ground speed over the tyre radius. The airframe's
 * attitude and position are copied from `FlightState` and from nothing else, which
 * is S2's honesty requirement made structural: if the model rotates late and flat
 * on takeoff — the known MISS of `docs/calibration/ranger-v2-1220.md` §7.8 — the
 * mesh shows it rotating late and flat, and there is no place here to add a
 * nose-up flourish that would hide it.
 *
 * Materials are plain, untextured colours: the shapes carry the model, and a
 * texture would be a binary asset in a repository that stays text-only.
 */

import {
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  type BufferGeometry,
  type Material,
} from 'three';

import type { Aircraft } from '../core/aircraft';
import type { FlightState } from '../core/simulation';
import {
  airframeDimensions,
  canopyGeometry,
  finGeometry,
  fuselageGeometry,
  gearLegGeometry,
  propellerDiscGeometry,
  propellerGeometry,
  tailplaneGeometry,
  wheelGeometry,
  wingGeometry,
  type AirframeDimensions,
} from './geometry';
import { attitudeToThree, nedToThree } from './frame';

/** The named parts a test — and a reader — can look up by name. */
export type AirframePartName =
  | 'fuselage'
  | 'wing'
  | 'tailplane'
  | 'fin'
  | 'canopy'
  | 'propellerDisc';

/** The three wheels, named the way the ground model names them. */
export type WheelName = 'mainLeft' | 'mainRight' | 'nose';

/** The assembled model and the two controls it has over itself. */
export interface AirframeModel {
  readonly group: Group;
  readonly dimensions: AirframeDimensions;
  readonly parts: Readonly<Record<AirframePartName, Mesh>>;
  readonly wheels: Readonly<Record<WheelName, Mesh>>;
  /** The rotating assembly: hub and blades, at the propeller's station. */
  readonly propeller: Group;
  /**
   * Place the model from the core's state and spin what spins.
   * `dt` is the real time since the last call; `throttle` is the stick's lever.
   */
  update(state: FlightState, dt: number, throttle: number): void;
}

/** The trainer's livery: white foam, a red fin, a dark canopy, black rubber. */
interface Livery {
  readonly fuselage: Material;
  readonly wing: Material;
  readonly tailplane: Material;
  readonly fin: Material;
  readonly canopy: Material;
  readonly propeller: Material;
  readonly disc: Material;
  readonly tyre: Material;
  readonly leg: Material;
}

function livery(): Livery {
  return {
    fuselage: new MeshStandardMaterial({ color: 0xf2f1ea, roughness: 0.55, metalness: 0 }),
    wing: new MeshStandardMaterial({ color: 0xf7f6f0, roughness: 0.5, metalness: 0 }),
    tailplane: new MeshStandardMaterial({ color: 0xf7f6f0, roughness: 0.5, metalness: 0 }),
    fin: new MeshStandardMaterial({ color: 0xd93b2b, roughness: 0.5, metalness: 0 }),
    canopy: new MeshStandardMaterial({
      color: 0x2a3d4d,
      roughness: 0.15,
      metalness: 0.1,
      transparent: true,
      opacity: 0.65,
    }),
    propeller: new MeshStandardMaterial({ color: 0x1b1b1e, roughness: 0.6, metalness: 0 }),
    disc: new MeshStandardMaterial({
      color: 0xdfe6ea,
      roughness: 1,
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
      side: DoubleSide,
    }),
    tyre: new MeshStandardMaterial({ color: 0x191919, roughness: 0.95, metalness: 0 }),
    leg: new MeshStandardMaterial({ color: 0x9aa2a8, roughness: 0.4, metalness: 0.6 }),
  };
}

function mesh(geometry: BufferGeometry, material: Material): Mesh {
  const part = new Mesh(geometry, material);
  part.castShadow = true;
  part.receiveShadow = true;
  return part;
}

/** Build the whole airframe from the airframe's own data file. */
export function buildAirframe(aircraft: Aircraft): AirframeModel {
  const dimensions = airframeDimensions(aircraft);
  const materials = livery();
  const group = new Group();
  group.name = 'airframe';

  const fuselage = mesh(fuselageGeometry(dimensions), materials.fuselage);
  fuselage.name = 'fuselage';
  const wing = mesh(wingGeometry(dimensions), materials.wing);
  wing.name = 'wing';
  const tailplane = mesh(tailplaneGeometry(dimensions), materials.tailplane);
  tailplane.name = 'tailplane';
  const fin = mesh(finGeometry(dimensions), materials.fin);
  fin.name = 'fin';
  const canopy = mesh(canopyGeometry(dimensions), materials.canopy);
  canopy.name = 'canopy';
  const propellerDisc = mesh(
    propellerDiscGeometry(dimensions.propeller),
    materials.disc,
  );
  propellerDisc.name = 'propellerDisc';
  propellerDisc.position.set(dimensions.propeller.stationX, 0, 0);
  propellerDisc.castShadow = false;

  const legs = new Mesh(gearLegGeometry(dimensions), materials.leg);
  legs.name = 'gearLegs';
  legs.castShadow = true;

  const propeller = new Group();
  propeller.name = 'propeller';
  propeller.position.set(dimensions.propeller.stationX, 0, 0);
  const blades = new Mesh(propellerGeometry(dimensions.propeller), materials.propeller);
  blades.castShadow = true;
  propeller.add(blades);

  const parts: Record<AirframePartName, Mesh> = {
    fuselage,
    wing,
    tailplane,
    fin,
    canopy,
    propellerDisc,
  };

  const wheelMeshes: Record<WheelName, Mesh> = {
    mainLeft: mesh(wheelGeometry(dimensions.gear), materials.tyre),
    mainRight: mesh(wheelGeometry(dimensions.gear), materials.tyre),
    nose: mesh(wheelGeometry(dimensions.gear), materials.tyre),
  };
  const wheelStations: Record<WheelName, readonly [number, number, number]> = {
    mainLeft: [dimensions.gear.mainStationX, dimensions.gear.axleY, -dimensions.gear.halfTrack],
    mainRight: [dimensions.gear.mainStationX, dimensions.gear.axleY, dimensions.gear.halfTrack],
    nose: [dimensions.gear.noseStationX, dimensions.gear.axleY, 0],
  };
  for (const name of ['mainLeft', 'mainRight', 'nose'] as const) {
    const wheel = wheelMeshes[name];
    wheel.name = `wheel-${name}`;
    wheel.position.set(...wheelStations[name]);
  }

  group.add(fuselage, wing, tailplane, fin, canopy, propellerDisc, legs, propeller);
  group.add(wheelMeshes.mainLeft, wheelMeshes.mainRight, wheelMeshes.nose);

  let wheelAngle = 0;
  let propellerAngle = 0;

  return {
    group,
    dimensions,
    parts,
    wheels: wheelMeshes,
    propeller,
    update(state: FlightState, dt: number, throttle: number): void {
      group.position.copy(nedToThree(state.position));
      group.quaternion.copy(attitudeToThree(state.attitude));

      if (!(dt > 0)) {
        return;
      }
      // The propeller turns at the airframe's own design rpm, so a throttle
      // change is the only thing that changes it — no invented idle, no blur.
      const revolutionsPerSecond = (aircraft.thrust.designRpm / 60) * throttle;
      propellerAngle -= 2 * Math.PI * revolutionsPerSecond * dt;
      propeller.rotation.x = propellerAngle;

      // A tyre on the ground turns at the ground speed over its own radius.
      const groundSpeed = Math.hypot(state.velocity.x, state.velocity.y);
      wheelAngle -= (groundSpeed / dimensions.gear.wheelRadius) * dt;
      for (const name of ['mainLeft', 'mainRight', 'nose'] as const) {
        wheelMeshes[name].rotation.z = wheelAngle;
      }
    },
  };
}
