/**
 * The field the aircraft flies over: does it read as a place, and does it lie?
 *
 * Slice 3 of M2 (`odd/tasks/scene-terrain.md`) turns the world into an RC flying
 * field. The claims that can be measured here are the ones the field must not get
 * wrong: the same field on every build (S4), the declared strip dimensions and
 * the surface default (S2, S3), the trees staying out of the cleared infield (S4),
 * the ground the wheels touch staying exactly the core's own plane with no raised
 * strip under it (S7), the ridge staying inside the fog so the horizon has
 * structure and no hard edge (S5), the wind sock reading the live wind (S6), and
 * the scene's draw calls and triangles held under a ceiling (S9).
 *
 * What no test can judge is whether it looks like a model field; that is the
 * owner's call in the browser (T8).
 */

import { readFileSync } from 'node:fs';

import {
  Box3,
  Color,
  Fog,
  InstancedMesh,
  Matrix4,
  Quaternion,
  Vector3,
  type DataTexture,
  type Mesh,
  type MeshStandardMaterial,
} from 'three';
import { describe, expect, it } from 'vitest';

import { AIRCRAFT, stripState } from '../../src/app/flight';
import { vec3 } from '../../src/core/frames';
import { contactOffsets, WHEEL_IDS } from '../../src/core/ground';
import { attitudeToThree, nedToThree } from '../../src/render/frame';
import {
  FOG_FAR_M,
  FOG_NEAR_M,
  INFIELD_HALF_WIDTH_M,
  INFIELD_MARGIN_M,
  RIDGE_HEIGHT_M,
  SKY_COLOR,
  STRIP_LENGTH_M,
  STRIP_NEAR_X,
  STRIP_SURFACE,
  STRIP_SURFACES,
  STRIP_WIDTH_M,
  WIND_SOCK_FULL_SPEED_M,
  buildWorld,
  sceneBudget,
  type World,
} from '../../src/render/world';

/** A mesh by name, or a failure that says which one is missing. */
function mesh(world: World, name: string): Mesh {
  const found = world.scene.getObjectByName(name);
  expect(found, `${name} is missing`).toBeDefined();
  return found as Mesh;
}

/** A named `InstancedMesh`, with its instance count checked by the caller. */
function instanced(world: World, name: string): InstancedMesh {
  const found = mesh(world, name);
  expect(found, `${name} is not instanced`).toBeInstanceOf(InstancedMesh);
  return found as InstancedMesh;
}

/** Every vertex of a mesh in world space. The scene is static, so this is exact. */
function worldVertices(meshUnderTest: Mesh): Vector3[] {
  meshUnderTest.updateMatrixWorld(true);
  const attribute = meshUnderTest.geometry.getAttribute('position');
  const points: Vector3[] = [];
  for (let index = 0; index < attribute.count; index += 1) {
    points.push(
      new Vector3().fromBufferAttribute(attribute, index).applyMatrix4(meshUnderTest.matrixWorld),
    );
  }
  return points;
}

/**
 * Everything that makes one field the same field as another: the geometry of
 * every mesh, the instances of every instanced mesh, the colours, and the pixels
 * of every generated texture. Two builds must agree on all of it.
 */
function fieldSignature(scene: World['scene']): string {
  const parts: unknown[] = [];
  const meshes: Mesh[] = [];
  scene.traverse((object) => {
    if ((object as Mesh).isMesh === true) {
      meshes.push(object as Mesh);
    }
  });
  for (const entry of meshes) {
    const material = entry.material as MeshStandardMaterial;
    const instance = entry as InstancedMesh;
    const map = material.map as DataTexture | null;
    parts.push({
      name: entry.name,
      vertices: Array.from(entry.geometry.getAttribute('position').array as Float32Array),
      instanced: instance.isInstancedMesh === true ? Array.from(instance.instanceMatrix.array) : null,
      color: material.color.getHex(),
      texture: map === null ? null : Array.from(map.image.data as Uint8Array),
      at: [entry.position.x, entry.position.y, entry.position.z],
    });
  }
  return JSON.stringify(parts);
}

/** The mean of a texture's green channel, 0-255. */
function meanGreen(texture: DataTexture): number {
  const data = texture.image.data as Uint8Array;
  let total = 0;
  for (let pixel = 0; pixel < data.length / 4; pixel += 1) {
    total += data[pixel * 4 + 1] ?? 0;
  }
  return total / (data.length / 4);
}

describe('the field is the same field on every run', () => {
  it('builds two identical fields: geometry, instances, colours and textures', () => {
    const first = fieldSignature(buildWorld().scene);
    const second = fieldSignature(buildWorld().scene);
    expect(second).toBe(first);
    // A signature of nothing would pass the comparison above, so demand a field.
    expect(first.length).toBeGreaterThan(10_000);
  });
});

describe('the strip is a real runway at declared dimensions', () => {
  it('measures its length and width from the exported constants', () => {
    expect(STRIP_LENGTH_M).toBeGreaterThanOrEqual(150);
    expect(STRIP_WIDTH_M).toBeGreaterThanOrEqual(10);

    const strip = mesh(buildWorld(), 'strip');
    strip.geometry.computeBoundingBox();
    const box = strip.geometry.boundingBox as Box3;
    expect(box.max.x - box.min.x).toBeCloseTo(STRIP_LENGTH_M, 6);
    expect(box.max.z - box.min.z).toBeCloseTo(STRIP_WIDTH_M, 6);
    // The strip starts where the constant says, so the markings and the surface
    // cannot drift apart.
    expect(box.min.x).toBeCloseTo(STRIP_NEAR_X, 6);
  });

  it('keeps the centreline and the threshold markings legible', () => {
    const markings = mesh(buildWorld(), 'stripMarkings');
    // One quad per mark, two triangles each: nothing so coarse that the paint
    // reads as a smear, and nothing so fine that it costs a texture.
    const triangles = markings.geometry.getAttribute('position').count / 3;
    expect(triangles).toBeGreaterThanOrEqual(40);
    expect(triangles).toBeLessThan(400);
    const box = new Box3().setFromObject(markings);
    // The paint stays inside the strip, or it is not on the runway.
    expect(box.min.z).toBeGreaterThanOrEqual(-STRIP_WIDTH_M / 2 - 1e-6);
    expect(box.max.z).toBeLessThanOrEqual(STRIP_WIDTH_M / 2 + 1e-6);
  });

  it('is mown grass by default, with the asphalt strip behind the switch', () => {
    expect(STRIP_SURFACE).toBe('mownGrass');
    expect(Object.keys(STRIP_SURFACES)).toEqual(['mownGrass', 'asphalt']);

    const grass = buildWorld();
    const mown = mesh(grass, 'strip').material as MeshStandardMaterial;
    const pasture = mesh(grass, 'ground').material as MeshStandardMaterial;
    expect(mown.map, 'the mown strip has no generated texture').not.toBeNull();
    // The mown/rough contrast is the cue paint cannot give on grass.
    expect(meanGreen(mown.map as DataTexture)).toBeGreaterThan(
      meanGreen(pasture.map as DataTexture) + 10,
    );

    const asphalt = buildWorld({ surface: 'asphalt' });
    const hard = mesh(asphalt, 'strip').material as MeshStandardMaterial;
    expect(hard.map).toBeNull();
    expect(hard.color.getHex()).toBe(STRIP_SURFACES.asphalt.color);
    // The switch changes the surface, not the runway: same dimensions.
    const grassBox = new Box3().setFromObject(mesh(grass, 'strip'));
    const asphaltBox = new Box3().setFromObject(mesh(asphalt, 'strip'));
    expect(asphaltBox.max.x - asphaltBox.min.x).toBeCloseTo(
      grassBox.max.x - grassBox.min.x,
      6,
    );
  });
});

describe('the trees make a field, and stay out of it', () => {
  it('instances hundreds of trees into two draw calls', () => {
    const world = buildWorld();
    const trunks = instanced(world, 'treeTrunks');
    const canopies = instanced(world, 'treeCanopies');
    expect(trunks.count).toBeGreaterThanOrEqual(300);
    expect(canopies.count).toBe(trunks.count);
    // Each instance is a matrix, so the two meshes own the whole forest.
    expect(trunks.instanceMatrix.count).toBe(trunks.count);
  });

  it('leaves the cleared infield clear of every trunk', () => {
    const world = buildWorld();
    const trunks = instanced(world, 'treeTrunks');
    const matrix = new Matrix4();
    const position = new Vector3();
    const rotation = new Quaternion();
    const scale = new Vector3();
    let west = 0;
    let east = 0;
    let pastBothEnds = 0;
    for (let index = 0; index < trunks.count; index += 1) {
      trunks.getMatrixAt(index, matrix);
      matrix.decompose(position, rotation, scale);
      const x = position.x;
      const z = position.z;
      const insideX =
        x > STRIP_NEAR_X - INFIELD_MARGIN_M &&
        x < STRIP_NEAR_X + STRIP_LENGTH_M + INFIELD_MARGIN_M;
      const insideZ = Math.abs(z) < INFIELD_HALF_WIDTH_M;
      expect(insideX && insideZ, `tree ${index} stands in the infield at ${x}, ${z}`).toBe(false);
      if (z <= -INFIELD_HALF_WIDTH_M) {
        west += 1;
      }
      if (z >= INFIELD_HALF_WIDTH_M) {
        east += 1;
      }
      if (!insideX) {
        pastBothEnds += 1;
      }
    }
    // A tree line and not one clump: both sides of the strip and both ends are
    // wooded, so the field is enclosed rather than decorated on one side.
    expect(west).toBeGreaterThan(80);
    expect(east).toBeGreaterThan(80);
    expect(pastBothEnds).toBeGreaterThan(20);
  });
});

describe('the ground is the plane the core flies', () => {
  it('puts all three contact points exactly on the visual ground plane', () => {
    const world = buildWorld();
    const state = stripState(AIRCRAFT);
    const attitude = attitudeToThree(state.attitude);
    const contact = nedToThree(state.position);
    const offsets = contactOffsets(AIRCRAFT);
    for (const id of WHEEL_IDS) {
      const offset = offsets[id];
      const point = new Vector3(offset.x, -offset.z, offset.y)
        .applyQuaternion(attitude)
        .add(contact);
      // The core's plane is `z = 0` in NED; in three that is `y = 0`, and the
      // wheels of a resting airframe land on it to within floating point.
      expect(point.y, `wheel ${id} is not on the plane`).toBeCloseTo(0, 6);
    }
    const ground = mesh(world, 'ground');
    expect(ground.position.y).toBe(0);
    for (const point of worldVertices(ground)) {
      expect(point.y).toBeCloseTo(0, 6);
    }
  });

  it('adds no step under the strip: the surface and its paint sit on the plane', () => {
    const world = buildWorld();
    for (const name of ['strip', 'stripMarkings']) {
      const surface = mesh(world, name);
      for (const point of worldVertices(surface)) {
        expect(point.y, `${name} lifts a surface the contact model does not know`).toBe(0);
      }
    }
  });
});

describe('the horizon has structure and still fades into the sky', () => {
  it('fogs the scene into the sky colour it clears to', () => {
    const world = buildWorld();
    const fog = world.scene.fog as Fog;
    expect(fog).toBeInstanceOf(Fog);
    expect(fog.color.getHex()).toBe(SKY_COLOR);
    expect((world.scene.background as Color).getHex()).toBe(SKY_COLOR);
    expect(FOG_NEAR_M).toBeLessThan(FOG_FAR_M);
  });

  it('keeps the ridge inside the fog, tall enough to read and short of its far distance', () => {
    const ridge = mesh(buildWorld(), 'ridge');
    ridge.geometry.computeBoundingBox();
    const box = ridge.geometry.boundingBox as Box3;
    expect(box.max.y).toBeGreaterThanOrEqual(RIDGE_HEIGHT_M * 0.9);
    let farthest = 0;
    for (const point of worldVertices(ridge)) {
      farthest = Math.max(farthest, Math.hypot(point.x, point.z));
    }
    // Nothing opaque may reach past the fog's far distance, or the horizon grows
    // the hard edge this slice exists to remove.
    expect(farthest).toBeLessThanOrEqual(FOG_FAR_M);
    // And it has to be beyond the tree line, or it is not relief.
    expect(farthest).toBeGreaterThan(INFIELD_HALF_WIDTH_M * 2);
  });
});

describe('the field is furnished', () => {
  it('has a wind sock, a fence, pit tables and the pilot stations to be seen from', () => {
    const world = buildWorld();
    const poles = mesh(world, 'windSockPole');
    expect(poles.geometry.getAttribute('position').count).toBeGreaterThan(0);
    expect(mesh(world, 'windSock')).toBeDefined();
    expect(mesh(world, 'fenceRails').geometry.getAttribute('position').count).toBeGreaterThan(0);
    expect(instanced(world, 'fencePosts').count).toBeGreaterThan(80);
    expect(mesh(world, 'pitTables').geometry.getAttribute('position').count).toBeGreaterThan(0);
    expect(instanced(world, 'pilotStations').count).toBeGreaterThanOrEqual(3);
    // Every piece of furniture stands on the ground, not floating over it.
    for (const name of ['windSockPole', 'fencePosts', 'pitTables', 'pilotStations']) {
      const box = new Box3().setFromObject(mesh(world, name));
      expect(box.min.y, `${name} floats`).toBeCloseTo(0, 6);
    }
  });

  it('points the wind sock downwind and lifts it with the wind', () => {
    const world = buildWorld();
    // Still air: the sock hangs, the way a real one hangs.
    world.windSock.setWind(vec3(0, 0, 0));
    expect(world.windSock.sock.rotation.z).toBeCloseTo(-Math.PI / 2, 6);

    // Half the full speed: half raised, still downwind.
    world.windSock.setWind(vec3(0, WIND_SOCK_FULL_SPEED_M / 2, 0));
    expect(world.windSock.sock.rotation.z).toBeCloseTo(-Math.PI / 4, 6);

    // A wind from the west, blowing east (NED +Y): the sock's own +X points the
    // way the air is going, in the renderer's axes.
    world.windSock.setWind(vec3(0, WIND_SOCK_FULL_SPEED_M, 0));
    expect(world.windSock.sock.rotation.z).toBeCloseTo(0, 6);
    const downwind = nedToThree(vec3(0, 1, 0));
    const axis = new Vector3(1, 0, 0).applyEuler(world.windSock.pivot.rotation);
    expect(axis.x).toBeCloseTo(downwind.x, 6);
    expect(axis.z).toBeCloseTo(downwind.z, 6);
  });
});

describe('the field costs what a field should cost', () => {
  it('holds the scene under its draw-call and triangle ceiling', () => {
    const budget = sceneBudget(buildWorld().scene);
    expect(budget.drawCalls).toBeLessThanOrEqual(16);
    expect(budget.triangles).toBeLessThanOrEqual(40_000);
  });
});

/**
 * The browser's own line, the way `tests/render/airframe.test.ts` pins the stick.
 *
 * `Viewer` takes the air the model is flying in as a provider (`() => Atmosphere`)
 * so the wind sock can show the live wind, and it falls back to still air for a
 * caller that has none. A fallback is also a way to lose the feature silently: the
 * field would look finished while the sock hung limp through a wind toggle. A test
 * cannot mount the viewer in Node — `WebGLRenderer` needs a canvas and a context —
 * so the wiring is pinned at the call site.
 */
describe('the browser hands the viewer the live air', () => {
  it('constructs the viewer with the flight atmosphere provider, not a snapshot', () => {
    const source = readFileSync(new URL('../../src/app/main.ts', import.meta.url), 'utf8');
    const call = /new Viewer\(([\s\S]*?)\);/.exec(source);
    expect(call, 'main.ts no longer constructs a Viewer').not.toBeNull();
    const args = (call as RegExpExecArray)[1] as string;

    expect(args).toMatch(/flight\.aircraft/);
    // A provider, so a wind toggle while flying reaches the sock.
    expect(args).toMatch(/\(\s*\)\s*=>\s*flight\.atmosphere/);
    // A snapshot (`flight.atmosphere`) would leave the sock on the air it started in.
    expect(args).not.toMatch(/,\s*flight\.atmosphere\s*,?\s*$/);
  });
});
