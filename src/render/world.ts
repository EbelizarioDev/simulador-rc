/**
 * The world the aircraft flies in: a ground plane, a runway, a sky and the light.
 *
 * Field geometry is M2's first acceptance criterion — "a pilot can judge height
 * and distance over the strip; the horizon is never ambiguous" — so everything
 * here earns its place by being a visual cue the eye actually uses:
 *
 * - **the ground plane**, textured with a deterministic noise generated in code
 *   (a `DataTexture`, no canvas, no image file: the repository stays text-only),
 *   so height above the ground is readable everywhere and not only over the strip;
 * - **the runway**, a 120 m x 6 m strip of asphalt along the world's +X axis —
 *   which is north, heading 360/000, the same strip the terminal demo uses — with
 *   centreline dashes and threshold bars built as queued geometry rather than a
 *   texture;
 * - **fog into the sky colour**, so the ground fades out instead of ending in a
 *   hard edge: that fade *is* the horizon, and it is what makes a 20-degree
 *   descent look like a 20-degree descent;
 * - **one directional sun plus ambient**, and a shadow. The shadow is the cheapest
 *   honest height cue there is and it is the one a pilot uses to judge a flare.
 *
 * Nothing here reads aircraft state. The viewer keeps the sun and its shadow box
 * travelling with the model so the shadow stays sharp anywhere over the field.
 */

import {
  AmbientLight,
  BufferGeometry,
  Color,
  DataTexture,
  DirectionalLight,
  Float32BufferAttribute,
  Fog,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  RepeatWrapping,
  Scene,
  SRGBColorSpace,
} from 'three';

/** The strip: it runs north from the origin, as in `tools/demo/flight.ts`. */
export const RUNWAY_LENGTH_M = 120;
export const RUNWAY_WIDTH_M = 6;
/** The strip's southern end, in world x (north is +x). */
export const RUNWAY_NEAR_X = -15;

/** The sky colour, which is also the fog colour: that is what makes a horizon. */
export const SKY_COLOR = 0xa9c8df;

/** Fog starts and ends here, in metres. A 1.2 m model needs close fog to read. */
export const FOG_NEAR_M = 80;
export const FOG_FAR_M = 900;

/** The sun's direction from the aircraft. It never moves, only follows. */
export const SUN_OFFSET = { x: 40, y: 70, z: 26 } as const;

/**
 * How far the shadow camera sees around the aircraft, in metres. It follows the
 * model, so it only has to hold the 1.2 m airframe and its shadow on the strip:
 * eight metres around the CG is a 2048-texel map at under a centimetre per texel,
 * which is what makes a shadow usable to judge a flare.
 */
export const SHADOW_RADIUS_M = 8;

/** The world: the scene, plus the sun the viewer keeps over the aircraft. */
export interface World {
  readonly scene: Scene;
  readonly sun: DirectionalLight;
}

/**
 * A deterministic grass texture, generated in code.
 *
 * A seeded LCG and not `Math.random`: two runs of the viewer show the same field,
 * which matters the moment anyone compares a screenshot with a flight.
 */
function grassTexture(): DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  let seed = 0x5eed;
  const next = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };
  for (let pixel = 0; pixel < size * size; pixel += 1) {
    const shade = 0.82 + next() * 0.36;
    const offset = pixel * 4;
    data[offset] = Math.round(86 * shade);
    data[offset + 1] = Math.round(112 * shade);
    data[offset + 2] = Math.round(66 * shade);
    data[offset + 3] = 255;
  }
  const texture = new DataTexture(data, size, size);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.repeat.set(400, 400);
  texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** A horizontal rectangle in the world, used for the runway and its markings. */
interface FlatRect {
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
  readonly y: number;
}

/**
 * Flat, upward-facing quads as one geometry.
 *
 * The winding is written out rather than derived: an upward normal in three's
 * Y-up frame means the triangle has to run counter-clockwise seen from above, and
 * a marking that faces down is a marking the camera never sees.
 */
function flatRects(rects: readonly FlatRect[]): BufferGeometry {
  const positions: number[] = [];
  for (const rect of rects) {
    // Counter-clockwise seen from above (+y): (x0,z1) -> (x1,z1) -> (x1,z0).
    positions.push(
      rect.x0, rect.y, rect.z1,
      rect.x1, rect.y, rect.z1,
      rect.x1, rect.y, rect.z0,
      rect.x0, rect.y, rect.z1,
      rect.x1, rect.y, rect.z0,
      rect.x0, rect.y, rect.z0,
    );
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  return geometry;
}

/** The asphalt and its paint: centreline dashes, edge lines and threshold bars. */
function runway(): { asphalt: BufferGeometry; markings: BufferGeometry } {
  const far = RUNWAY_NEAR_X + RUNWAY_LENGTH_M;
  const asphalt = flatRects([
    {
      x0: RUNWAY_NEAR_X,
      x1: far,
      z0: -RUNWAY_WIDTH_M / 2,
      z1: RUNWAY_WIDTH_M / 2,
      y: 0.01,
    },
  ]);

  const paint: FlatRect[] = [];
  // Edge lines, a hand's width inside each side.
  for (const side of [-1, 1]) {
    paint.push({
      x0: RUNWAY_NEAR_X + 1,
      x1: far - 1,
      z0: side * (RUNWAY_WIDTH_M / 2 - 0.25) - 0.06,
      z1: side * (RUNWAY_WIDTH_M / 2 - 0.25) + 0.06,
      y: 0.02,
    });
  }
  // Centreline dashes: 3 m of paint every 9 m, the length a strip is painted in.
  for (let x = RUNWAY_NEAR_X + 6; x < far - 6; x += 9) {
    paint.push({ x0: x, x1: x + 3, z0: -0.08, z1: 0.08, y: 0.02 });
  }
  // Threshold bars at both ends: four each, either side of the centreline.
  for (const end of [RUNWAY_NEAR_X + 2, far - 2]) {
    for (const side of [-1, 1]) {
      for (const lane of [0.7, 1.5]) {
        paint.push({
          x0: end - 0.6,
          x1: end + 0.6,
          z0: side * lane - 0.18,
          z1: side * lane + 0.18,
          y: 0.02,
        });
      }
    }
  }

  return { asphalt, markings: flatRects(paint) };
}

/** Build the whole world: ground, strip, sky, fog and light. */
export function buildWorld(): World {
  const scene = new Scene();
  scene.background = new Color(SKY_COLOR);
  scene.fog = new Fog(SKY_COLOR, FOG_NEAR_M, FOG_FAR_M);

  const ground = new Mesh(
    new PlaneGeometry(4000, 4000),
    new MeshStandardMaterial({ map: grassTexture(), roughness: 1, metalness: 0 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  ground.name = 'ground';
  scene.add(ground);

  const { asphalt, markings } = runway();
  const strip = new Mesh(
    asphalt,
    new MeshStandardMaterial({ color: 0x53565c, roughness: 0.95, metalness: 0 }),
  );
  strip.receiveShadow = true;
  strip.name = 'runway';
  const paint = new Mesh(
    markings,
    new MeshStandardMaterial({ color: 0xe9e7dd, roughness: 0.9, metalness: 0 }),
  );
  paint.receiveShadow = true;
  paint.name = 'runwayMarkings';
  scene.add(strip, paint);

  scene.add(new AmbientLight(0xbcd4e6, 1.15));

  const sun = new DirectionalLight(0xfff3e2, 2.6);
  sun.position.set(SUN_OFFSET.x, SUN_OFFSET.y, SUN_OFFSET.z);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -SHADOW_RADIUS_M;
  sun.shadow.camera.right = SHADOW_RADIUS_M;
  sun.shadow.camera.top = SHADOW_RADIUS_M;
  sun.shadow.camera.bottom = -SHADOW_RADIUS_M;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 400;
  // The bounds above are set once, so the projection has to be told about them;
  // three does not watch the orthographic box for changes.
  sun.shadow.camera.updateProjectionMatrix();
  // Normal offset rather than a large depth bias: it keeps the shadow attached to
  // the wing instead of sliding it off the model, which a coarse map needs.
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);
  scene.add(sun.target);

  return { scene, sun };
}
