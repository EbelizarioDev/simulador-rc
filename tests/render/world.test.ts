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
 * Since T5 it also pins the light, because the light became a measurement: the
 * sky/ground gradient generated in code and the ambient that agrees with it, the
 * ACES curve and exposure the whole picture is written through (asserted against
 * three's own shader source, numerically), and the shadow map's texel size against
 * the pilot frame's own pixel at 30 m.
 *
 * What no test can judge is whether it looks like a model field; that is the
 * owner's call in the browser (T8).
 */

import { readFileSync } from 'node:fs';

import {
  AmbientLight,
  Box3,
  Color,
  DataTexture,
  EquirectangularReflectionMapping,
  Fog,
  InstancedMesh,
  Matrix4,
  Quaternion,
  SRGBColorSpace,
  Scene,
  Vector3,
  type Mesh,
  type MeshStandardMaterial,
  type Texture,
} from 'three';
import { describe, expect, it } from 'vitest';

import { AIRCRAFT, stripState } from '../../src/app/flight';
import { vec3 } from '../../src/core/frames';
import { contactOffsets, WHEEL_IDS } from '../../src/core/ground';
import { CAMERA_FIELD_OF_VIEW_DEGREES } from '../../src/render/cameras';
import { attitudeToThree, nedToThree } from '../../src/render/frame';
import { DEFAULT_PILOT_DISTANCE_M, PILOT_VIEW_HEIGHT_PX } from '../../tools/fit/shade';
import {
  AMBIENT_IRRADIANCE,
  ENVIRONMENT_BANDS,
  ENVIRONMENT_HEIGHT_PX,
  ENVIRONMENT_INTENSITY,
  ENVIRONMENT_WIDTH_PX,
  FILL_IRRADIANCE,
  FOG_FAR_M,
  FOG_NEAR_M,
  INFIELD_HALF_WIDTH_M,
  INFIELD_MARGIN_M,
  PASTURE_BASE_COLOR,
  RIDGE_HEIGHT_M,
  SHADOW_MAP_SIZE_PX,
  SHADOW_RADIUS_M,
  SKY_COLOR,
  STRIP_LENGTH_M,
  STRIP_NEAR_X,
  STRIP_SURFACE,
  STRIP_SURFACES,
  STRIP_WIDTH_M,
  SUN_OFFSET,
  TONE_MAPPING_EXPOSURE,
  WIND_SOCK_FULL_SPEED_M,
  applyEnvironment,
  buildWorld,
  encodeSrgb,
  environmentTexture,
  sceneBudget,
  toneMap,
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

describe('the light is a gradient generated in code', () => {
  it('paints a sky above the field and the ground below it, and no file is fetched', () => {
    const texture = environmentTexture();
    const image = texture.image as { data: Uint8Array; width: number; height: number };
    expect(image.width).toBe(ENVIRONMENT_WIDTH_PX);
    expect(image.height).toBe(ENVIRONMENT_HEIGHT_PX);
    // A lat-long map, wrapped around the scene horizontally and read as sRGB: the one form
    // `PMREMGenerator` bakes without a picture or a fetch.
    expect(texture.mapping).toBe(EquirectangularReflectionMapping);
    expect(texture.colorSpace).toBe(SRGBColorSpace);
    const row = (index: number): readonly [number, number, number] => {
      const offset = index * image.width * 4;
      return [
        (image.data[offset] as number) / 255,
        (image.data[offset + 1] as number) / 255,
        (image.data[offset + 2] as number) / 255,
      ];
    };
    const luminance = (rgb: readonly [number, number, number]): number =>
      0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
    const zenith = row(0);
    const horizon = row(ENVIRONMENT_HEIGHT_PX / 2 - 1);
    const ground = row(ENVIRONMENT_HEIGHT_PX - 1);
    // The gradient has the shape of a sky: the zenith is the bluest, the horizon the brightest, and
    // the field below it is dark and green — that contrast is what a metal has to reflect.
    expect(zenith[2]).toBeGreaterThan(zenith[1]);
    expect(zenith[1]).toBeGreaterThan(zenith[0]);
    expect(luminance(horizon)).toBeGreaterThan(luminance(zenith));
    expect(luminance(ground)).toBeLessThan(luminance(horizon) / 2);
    expect(ground[1]).toBeGreaterThan(ground[2]);
    expect(ground[1]).toBeGreaterThan(ground[0]);
    expect(luminance(zenith)).toBeGreaterThan(luminance(ground));

    // Every row's radiance is one of the three declared bands interpolated by elevation, so the
    // texture is a rendering of the published colours and not a second, hand-tuned table. The lower
    // hemisphere's *mean* leans blue because the band just under the horizon is the brightest row
    // there is — that is the integral, not a mistake — so the ordering asserted is the one that has
    // to hold: the sky's band is bluer and brighter than the field's, and the mean sits between.
    expect(ENVIRONMENT_BANDS.ground.r).toBeLessThan(ENVIRONMENT_BANDS.mean.r);
    expect(ENVIRONMENT_BANDS.ground.b).toBeLessThan(ENVIRONMENT_BANDS.mean.b);
    expect(ENVIRONMENT_BANDS.sky.b).toBeGreaterThan(ENVIRONMENT_BANDS.sky.r);
    expect(ENVIRONMENT_BANDS.sky.r).toBeGreaterThan(ENVIRONMENT_BANDS.ground.r);
    expect(ENVIRONMENT_BANDS.sky.g).toBeGreaterThan(ENVIRONMENT_BANDS.ground.g);

    // Nothing here is fetched, drawn from a canvas or embedded as a data URL: the environment is
    // code, which is the airfield's own rule and the reason the architecture guard can stay strict.
    const source = readFileSync(new URL('../../src/render/world.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/TextureLoader|fetch\(|data:image|https?:\/\//);
  });

  it('publishes the ambient that agrees with the environment, and the fill it adds up to', () => {
    const world = buildWorld();
    const ambient = world.scene.getObjectByName('skyFill');
    expect(ambient, 'the scene has no diffuse fill').toBeInstanceOf(AmbientLight);
    const fill = ambient as AmbientLight;
    // The ambient **is** the gradient's mean radiance, not a second colour chosen by hand: one
    // derivation feeds both, which is what makes the software instrument's constant honest.
    expect(fill.color.r * fill.intensity).toBeCloseTo(AMBIENT_IRRADIANCE.r, 12);
    expect(fill.color.g * fill.intensity).toBeCloseTo(AMBIENT_IRRADIANCE.g, 12);
    expect(fill.color.b * fill.intensity).toBeCloseTo(AMBIENT_IRRADIANCE.b, 12);
    // The ambient is the gradient's own mean radiance delivered as irradiance (`pi` times the mean
    // radiance, which is what a uniform sphere of that radiance puts on a surface): one derivation
    // feeds the texture, the light and the instrument, so there is no second colour to drift.
    expect(AMBIENT_IRRADIANCE.r).toBeCloseTo(Math.PI * ENVIRONMENT_BANDS.mean.r, 12);
    expect(AMBIENT_IRRADIANCE.g).toBeCloseTo(Math.PI * ENVIRONMENT_BANDS.mean.g, 12);
    expect(AMBIENT_IRRADIANCE.b).toBeCloseTo(Math.PI * ENVIRONMENT_BANDS.mean.b, 12);
    // The fill a surface shades with is the ambient **and** the environment map, which supplies the
    // same diffuse term in the browser plus the specular reflection: two terms, one published sum.
    expect(FILL_IRRADIANCE.r).toBeCloseTo(AMBIENT_IRRADIANCE.r * 2, 12);
    expect(FILL_IRRADIANCE.g).toBeCloseTo(AMBIENT_IRRADIANCE.g * 2, 12);
    expect(FILL_IRRADIANCE.b).toBeCloseTo(AMBIENT_IRRADIANCE.b * 2, 12);
    // A fill, not a key light: it may not out-shine the sun, or the field has no shadow left.
    const fillLuminance =
      0.2126 * FILL_IRRADIANCE.r + 0.7152 * FILL_IRRADIANCE.g + 0.0722 * FILL_IRRADIANCE.b;
    expect(fillLuminance).toBeLessThan(world.sun.intensity);
    // And the grass the field is drawn with is the grass the instrument shades with.
    expect(PASTURE_BASE_COLOR).toBe(0x567042);
  });

  it('bakes the gradient into the scene environment, through one call', () => {
    const scene = new Scene();
    const baked = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    let bakedFrom: Texture | null = null;
    const attached = applyEnvironment(scene, {
      fromEquirectangular: (source: Texture) => {
        bakedFrom = source;
        return { texture: baked };
      },
    });
    expect(attached).toBe(baked);
    expect(scene.environment).toBe(baked);
    expect(scene.environmentIntensity).toBe(ENVIRONMENT_INTENSITY);
    // The generator is handed the generated gradient and nothing else: an environment map cannot
    // enter this scene from a file.
    const source = bakedFrom as Texture | null;
    expect(source).not.toBeNull();
    expect((source as Texture).mapping).toBe(EquirectangularReflectionMapping);
    expect((source as Texture).isTexture).toBe(true);
  });
});

describe('the picture is tone mapped by one curve, shared with the instrument', () => {
  /**
   * three's own ACES operator, read out of the installed package's shader chunk.
   *
   * The browser tone maps with `ACESFilmicToneMapping`, which is GLSL compiled into every material
   * three builds; the software instrument in `tools/fit` has to apply the same curve in TypeScript
   * because it draws no triangles on a GPU. Two implementations of one operator is exactly how a
   * golden drifts away from the picture the owner looks at, so the agreement is asserted on the
   * numbers: this reads three's matrices and coefficients out of the shader and evaluates them.
   */
  function threeAces(): (r: number, g: number, b: number) => readonly [number, number, number] {
    const source = readFileSync(
      new URL(
        '../../node_modules/three/src/renderers/shaders/ShaderChunk/tonemapping_pars_fragment.glsl.js',
        import.meta.url,
      ),
      'utf8',
    );
    const numbers = (start: string, end: string): number[] => {
      const from = source.indexOf(start);
      expect(from, `${start} is in three's tone mapping chunk`).toBeGreaterThanOrEqual(0);
      const to = source.indexOf(end, from);
      expect(to).toBeGreaterThan(from);
      return [...source.slice(from, to).matchAll(/-?\d+\.\d+/g)].map((one) => Number(one[0]));
    };
    // GLSL's `mat3(c0, c1, c2)` is three **columns** of three numbers, so the first three are the
    // first column — reading them as a row would transpose the matrix and silently change the
    // picture's hue.
    const input = numbers('ACESInputMat = mat3(', '\n\t);');
    const output = numbers('ACESOutputMat = mat3(', '\n\t);');
    const fit = numbers('vec3 RRTAndODTFit( vec3 v ) {', 'return a / b;');
    expect(input.length).toBe(9);
    expect(output.length).toBe(9);
    expect(fit.length).toBe(5);
    // three scales the exposure by 1/0.6 before the curve; the shared implementation has to as well.
    expect(source).toMatch(/toneMappingExposure \/ 0\.6/);
    const scale = TONE_MAPPING_EXPOSURE / 0.6;
    const fitOf = (v: number): number =>
      (v * (v + (fit[0] as number)) - Math.abs(fit[1] as number)) /
      (v * ((fit[2] as number) * v + (fit[3] as number)) + (fit[4] as number));
    const clamp = (value: number): number => Math.min(1, Math.max(0, value));
    return (r, g, b) => {
      const x = r * scale;
      const y = g * scale;
      const z = b * scale;
      const ix = (input[0] as number) * x + (input[3] as number) * y + (input[6] as number) * z;
      const iy = (input[1] as number) * x + (input[4] as number) * y + (input[7] as number) * z;
      const iz = (input[2] as number) * x + (input[5] as number) * y + (input[8] as number) * z;
      const fx = fitOf(ix);
      const fy = fitOf(iy);
      const fz = fitOf(iz);
      return [
        clamp((output[0] as number) * fx + (output[3] as number) * fy + (output[6] as number) * fz),
        clamp((output[1] as number) * fx + (output[4] as number) * fy + (output[7] as number) * fz),
        clamp((output[2] as number) * fx + (output[5] as number) * fy + (output[8] as number) * fz),
      ];
    };
  }

  it('matches three\'s ACES curve and its exposure, channel by channel', () => {
    const three = threeAces();
    const out = { r: 0, g: 0, b: 0 };
    const probes: readonly (readonly [number, number, number])[] = [
      [0, 0, 0],
      [0.02, 0.05, 0.11],
      [0.18, 0.18, 0.18],
      [0.35, 0.02, 0.03],
      [0.62, 0.58, 0.12],
      [0.9, 0.95, 0.85],
      [2.4, 2.4, 2.4],
    ];
    for (const probe of probes) {
      const theirs = three(probe[0], probe[1], probe[2]);
      toneMap(probe[0], probe[1], probe[2], out);
      expect(out.r, `red at ${probe.join(',')}`).toBeCloseTo(theirs[0], 9);
      expect(out.g, `green at ${probe.join(',')}`).toBeCloseTo(theirs[1], 9);
      expect(out.b, `blue at ${probe.join(',')}`).toBeCloseTo(theirs[2], 9);
    }
    // The curve clamps rather than wrapping: a screenshot cannot hold more than white, and a
    // highlight the model clips is a highlight that stopped being measurable. ACES approaches white
    // rather than jumping to it, so the probe is far outside the frame's own range.
    toneMap(12, 12, 12, out);
    expect(out.r).toBeGreaterThan(0.95);
    expect(out.r).toBeLessThan(1);
    toneMap(1000, 1000, 1000, out);
    expect(out.r).toBe(1);
    expect(out.g).toBe(1);
    expect(out.b).toBe(1);
    // The declared exposure is the picture's calibration: it is a number a round can move, and a
    // test that read it from a screenshot instead would not be a pin.
    expect(TONE_MAPPING_EXPOSURE).toBeGreaterThan(0);
    expect(TONE_MAPPING_EXPOSURE).toBeLessThan(2);
  });

  it('encodes to sRGB with the same transfer function the renderer writes', () => {
    // Three points of the standard curve, one on each side of its linear segment.
    expect(encodeSrgb(0)).toBe(0);
    expect(encodeSrgb(1)).toBeCloseTo(1, 9);
    expect(encodeSrgb(0.0031308)).toBeCloseTo(0.0031308 * 12.92, 9);
    expect(encodeSrgb(0.18)).toBeCloseTo(0.4613561, 6);
    expect(encodeSrgb(0.5)).toBeCloseTo(0.7353569, 6);
    expect(encodeSrgb(-1)).toBe(0);
    expect(encodeSrgb(4)).toBe(1);
    // The curve is the inverse of the decode the rasteriser applies to a texture, so a texel round
    // trips through the two unchanged.
    const decode = (value: number): number =>
      value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    for (const value of [0.01, 0.08, 0.3, 0.77]) {
      expect(decode(encodeSrgb(value))).toBeCloseTo(value, 9);
    }
  });
});

describe('the shadow is crisp enough to be a height cue', () => {
  it('puts a near shadow texel under the model, on a surface that receives it', () => {
    const world = buildWorld();
    expect(world.sun.castShadow).toBe(true);
    expect(world.sun.shadow.mapSize.x).toBe(SHADOW_MAP_SIZE_PX);
    expect(world.sun.shadow.mapSize.y).toBe(SHADOW_MAP_SIZE_PX);
    // The shadow box follows the model, so its texel size is the whole of S2's contact condition:
    // eight metres around the model on a 2048-texel map is under a centimetre a texel, which is
    // finer than the eye's own pixel at the 30 m pilot distance (~29 mm at 1080 rows, 55 degrees).
    // The comparison is against the *picture's* own pixel: the instrument's declared frame (1080
    // rows), field of view and pilot distance, imported rather than restated, so a frame that grew
    // finer or a shadow map that grew coarser cannot drift apart silently.
    const footprintM =
      (2 * DEFAULT_PILOT_DISTANCE_M * Math.tan((CAMERA_FIELD_OF_VIEW_DEGREES * Math.PI) / 360)) /
      PILOT_VIEW_HEIGHT_PX;
    expect(footprintM).toBeCloseTo(0.0289, 3);
    const texelM = (2 * SHADOW_RADIUS_M) / SHADOW_MAP_SIZE_PX;
    expect(texelM).toBeCloseTo(0.0078125, 12);
    expect(texelM).toBeLessThan(0.01);
    // 3.7 shadow texels to the eye's pixel: a shadow edge cannot be softer than the map it was drawn
    // into, and a map finer than the display is a shadow that reads as attached.
    expect(texelM * 3).toBeLessThan(footprintM);
    expect(world.sun.shadow.camera.far).toBeGreaterThan(
      Math.hypot(SUN_OFFSET.x, SUN_OFFSET.y, SUN_OFFSET.z),
    );
    // A shadow has to land on something: the ground and the strip receive it, and the model casts
    // it. Nothing in the field is a shadow caster, so the cost stays where it was.
    for (const name of ['ground', 'strip', 'stripMarkings']) {
      expect(mesh(world, name).receiveShadow, `${name} does not receive the shadow`).toBe(true);
    }
    // The bias is a normal offset first: a coarse map with a depth-only bias slides the shadow off
    // the wing, and a shadow that has left the model is not a contact cue.
    expect(world.sun.shadow.normalBias).toBeGreaterThan(0);
    expect(Math.abs(world.sun.shadow.bias)).toBeLessThan(0.001);
    // The cost ceiling S7 is written against is unchanged: this round adds light, not geometry.
    const budget = sceneBudget(world.scene);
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
