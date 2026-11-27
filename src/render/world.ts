/**
 * The world the aircraft flies in: an RC flying field on a plain, a sky and the light.
 *
 * Field geometry is M2's first acceptance criterion — "a pilot can judge height
 * and distance over the strip; the horizon is never ambiguous" — so everything
 * here earns its place by being a visual cue the eye actually uses:
 *
 * - **the ground plane**, textured with a deterministic noise generated in code
 *   (a `DataTexture`, no canvas, no image file: the repository stays text-only),
 *   so height above the ground is readable everywhere and not only over the strip;
 * - **the strip**, a 180 m x 12 m mown grass runway along the world's +X axis —
 *   which is north, heading 360/000, the same strip the terminal demo uses — with
 *   centreline dashes and threshold bars built as queued geometry. The owner calls
 *   the off-strip ground "el pasto" and lands there, so a grass strip is what his
 *   field has; the asphalt strip is still reachable through `STRIP_SURFACE`, the
 *   way `CABIN_LAYOUT` selects the cabin table (`src/render/geometry.ts`);
 * - **a tree line and scattered clumps**, seeded and instanced, around a cleared
 *   infield: the strip has to sit *in* something or it is a runway in a void;
 * - **a ridge line** of low hills beyond the field, so the horizon has structure
 *   instead of being an edge — and inside the fog's far distance, so its crest
 *   still fades into the sky colour;
 * - **the furniture of a model field**: a wind sock that reads the simulation's
 *   own wind, a perimeter fence, the pit tables and the pilot stations;
 * - **fog into the sky colour**, so the ground fades out instead of ending in a
 *   hard edge: that fade *is* the horizon, and it is what makes a 20-degree
 *   descent look like a 20-degree descent;
 * - **one directional sun plus ambient**, and a shadow. The shadow is the cheapest
 *   honest height cue there is and it is the one a pilot uses to judge a flare.
 *
 * **Nothing here moves the ground.** The core's ground is the plane `z = 0` in NED
 * (`src/core/ground.ts`), which is `y = 0` in three's Y-up world, and the strip
 * and its markings are drawn *exactly* on it: a surface raised by even a centimetre
 * would be a step the contact model does not know about, so the strip is a decal
 * resolved by `polygonOffset` rather than a box on top of the ground
 * (`tests/render/world.test.ts` pins every strip vertex at y = 0).
 *
 * Nothing here reads aircraft state or the clock. The viewer keeps the sun and its
 * shadow box travelling with the model so the shadow stays sharp anywhere over the
 * field, and hands the wind sock the wind the simulation is flying in.
 */

import {
  AmbientLight,
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DataTexture,
  DoubleSide,
  DirectionalLight,
  Float32BufferAttribute,
  Fog,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  Scene,
  SRGBColorSpace,
  Vector3,
} from 'three';

import type { Vec3 } from '../core/frames';

/** The strip: it runs north from the origin, as in `tools/demo/flight.ts`. */
export const STRIP_LENGTH_M = 180;
export const STRIP_WIDTH_M = 12;
/** The strip's southern end, in world x (north is +x). */
export const STRIP_NEAR_X = -30;
/** The strip's northern end: `STRIP_NEAR_X + STRIP_LENGTH_M`, named for the markings. */
export const STRIP_FAR_X = STRIP_NEAR_X + STRIP_LENGTH_M;

/** Which surface the strip is cut in. The owner lands on "el pasto": grass it is. */
export type StripSurface = 'mownGrass' | 'asphalt';

/**
 * The strip's surface, the way `CABIN_LAYOUT` selects the cabin table.
 *
 * **The default is mown grass** (`'mownGrass'`): the owner calls the off-strip
 * ground "el pasto" and lands there, and a grass strip is what a model field has.
 * `'asphalt'` is the slice-1 surface, kept reachable — one constant, no code
 * change — so he can compare the two.
 */
export const STRIP_SURFACE: StripSurface = 'mownGrass';

/** The one material a surface is drawn with, per `StripSurface`. */
export interface StripSurfaceStyle {
  /** Flat colour; white for the mown surface, whose colour lives in its texture. */
  readonly color: number;
  readonly roughness: number;
  /** True when the surface carries the generated mowing texture. */
  readonly mown: boolean;
}

/**
 * The two surfaces. Mown grass is lighter and banded, asphalt is flat grey: the
 * mown/rough contrast against the pasture is what carries the strip on grass,
 * where paint cannot.
 */
export const STRIP_SURFACES: Record<StripSurface, StripSurfaceStyle> = {
  mownGrass: { color: 0xffffff, roughness: 1, mown: true },
  asphalt: { color: 0x53565c, roughness: 0.95, mown: false },
};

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

/**
 * The cleared infield: no tree stands inside it. Half-width is across the strip
 * (world z), the margin is beyond each threshold (world x), and together they are
 * the open ground a pilot needs for a circuit and a bad landing.
 */
export const INFIELD_HALF_WIDTH_M = 80;
export const INFIELD_MARGIN_M = 30;

/** The ridge line: a ring of low hills centred on the middle of the field. */
export const RIDGE_HEIGHT_M = 70;
/** Where the hills meet the plain, and where their crest stands, in metres. */
export const RIDGE_INNER_RADIUS_M = 420;
export const RIDGE_CREST_RADIUS_M = 760;
/** Enough segments for a skyline, few enough that the ring is 192 triangles. */
const RIDGE_SEGMENTS = 96;

/** The seed the whole field is drawn from. No `Math.random` anywhere below. */
export const TREE_SEED = 0x5eedf13d;

/** A tree's height above the ground, in metres: a model field's tree line. */
const TREE_HEIGHT_MIN_M = 7;
const TREE_HEIGHT_MAX_M = 13;

/** The perimeter fence, just outside the cleared infield. */
const FENCE_NEAR_X = STRIP_NEAR_X - 60;
const FENCE_FAR_X = STRIP_FAR_X + 80;
const FENCE_HALF_WIDTH_M = INFIELD_HALF_WIDTH_M + 12;
const FENCE_HEIGHT_M = 1.2;
const FENCE_POST_SPACING_M = 7;

/** How fast the air has to blow for the wind sock to fly straight out, m/s. */
export const WIND_SOCK_FULL_SPEED_M = 6;
/** Below this the sock is limp and keeps the direction last set. */
const WIND_SOCK_STILL_AIR_M = 0.3;
const WIND_SOCK_POLE_M = 5;
const WIND_SOCK_LENGTH_M = 1.8;

/** The world: the scene, plus the sun the viewer keeps over the aircraft. */
export interface World {
  readonly scene: Scene;
  readonly sun: DirectionalLight;
  readonly windSock: WindSock;
}

/** The wind sock: the field's own instrument, reading the air the core flies. */
export interface WindSock {
  /** The pivot at the top of the pole; its yaw is the wind's direction. */
  readonly pivot: Object3D;
  /** The sock itself; `rotation.z` is its droop below horizontal. */
  readonly sock: Object3D;
  /**
   * Point the sock downwind from the core's own wind, in NED metres per second.
   * Zero leaves it limp; `WIND_SOCK_FULL_SPEED_M` or more lifts it horizontal.
   */
  setWind(wind: Vec3): void;
}

/** What the field is built with. The surface defaults to `STRIP_SURFACE`. */
export interface WorldOptions {
  readonly surface?: StripSurface;
}

/** The middle of the strip, in world x: what the ridge and the clumps are laid out around. */
const FIELD_CENTRE_X = STRIP_NEAR_X + STRIP_LENGTH_M / 2;

/**
 * A deterministic PRNG (mulberry32), seeded.
 *
 * A seeded generator and not `Math.random`: two runs of the viewer show the same
 * field, which matters the moment anyone compares a screenshot with a flight. The
 * local copy lives here rather than being imported from `src/core/atmosphere.ts`,
 * whose generator is private, and `tests/render/architecture.test.ts` fails if
 * `Math.random` ever appears under `src/render/`.
 */
function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The rough pasture: a deterministic noise generated in code.
 *
 * The same seeded LCG the strip has always had, kept a little darker than the mown
 * strip so the mown/rough contrast reads from the air.
 */
function pastureTexture(): DataTexture {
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

/**
 * The mown strip: lighter grass in mowing bands, generated in code.
 *
 * The bands run along the strip (mowing passes follow the runway), two per four
 * metre tile, so a landing looks like a landing on a cut strip and not on a slab.
 * The UVs of the strip geometry are world metres, so `repeat` is one tile over
 * `MOWN_TILE_M` metres.
 */
const MOWN_TILE_M = 4;
const MOWN_BANDS = 2;

function mownTexture(): DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  const next = createRandom(TREE_SEED);
  for (let row = 0; row < size; row += 1) {
    const band = Math.floor((row / size) * MOWN_BANDS) % 2;
    const bandShade = band === 0 ? 1 : 0.9;
    for (let column = 0; column < size; column += 1) {
      const shade = bandShade * (0.97 + next() * 0.06);
      const offset = (row * size + column) * 4;
      data[offset] = Math.round(118 * shade);
      data[offset + 1] = Math.round(146 * shade);
      data[offset + 2] = Math.round(84 * shade);
      data[offset + 3] = 255;
    }
  }
  const texture = new DataTexture(data, size, size);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.repeat.set(1 / MOWN_TILE_M, 1 / MOWN_TILE_M);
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
 * Flat, upward-facing quads as one geometry, with world-metre UVs.
 *
 * The winding is written out rather than derived: an upward normal in three's
 * Y-up frame means the triangle has to run counter-clockwise seen from above, and
 * a marking that faces down is a marking the camera never sees. The UVs are the
 * quad's own world coordinates in metres, so a repeating texture on the strip
 * follows the strip's real size instead of stretching with each rectangle.
 */
function flatRects(rects: readonly FlatRect[]): BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const quad = (x: number, y: number, z: number): void => {
    positions.push(x, y, z);
    uvs.push(x, z);
  };
  for (const rect of rects) {
    // Counter-clockwise seen from above (+y): (x0,z1) -> (x1,z1) -> (x1,z0).
    quad(rect.x0, rect.y, rect.z1);
    quad(rect.x1, rect.y, rect.z1);
    quad(rect.x1, rect.y, rect.z0);
    quad(rect.x0, rect.y, rect.z1);
    quad(rect.x1, rect.y, rect.z0);
    quad(rect.x0, rect.y, rect.z0);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  return geometry;
}

/** One box in the world: its centre and its full sizes. */
interface Box {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
}

/**
 * Many boxes as one geometry: the fence rails, a pit table, the posts.
 *
 * A unit cube, copied per box into a flat position list, so a piece of furniture
 * is one draw call however many boxes it is made of. Non-indexed vertices keep a
 * flat normal per face (`computeVertexNormals` averages nothing that is shared).
 */
function boxes(list: readonly Box[]): BufferGeometry {
  const unit = new BoxGeometry(1, 1, 1).toNonIndexed();
  const source = unit.getAttribute('position').array as Float32Array;
  const positions: number[] = [];
  for (const box of list) {
    for (let vertex = 0; vertex < source.length; vertex += 3) {
      positions.push(
        (source[vertex] ?? 0) * box.sx + box.x,
        (source[vertex + 1] ?? 0) * box.sy + box.y,
        (source[vertex + 2] ?? 0) * box.sz + box.z,
      );
    }
  }
  unit.dispose();
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  return geometry;
}

/** The surface and its paint: centreline dashes, edge lines and threshold bars. */
function strip(): { ground: BufferGeometry; markings: BufferGeometry } {
  const far = STRIP_FAR_X;
  const ground = flatRects([
    {
      x0: STRIP_NEAR_X,
      x1: far,
      z0: -STRIP_WIDTH_M / 2,
      z1: STRIP_WIDTH_M / 2,
      y: 0,
    },
  ]);

  const paint: FlatRect[] = [];
  // Edge lines, half a metre inside each side: the strip's width, made readable.
  for (const side of [-1, 1]) {
    paint.push({
      x0: STRIP_NEAR_X + 2,
      x1: far - 2,
      z0: side * (STRIP_WIDTH_M / 2 - 0.5) - 0.09,
      z1: side * (STRIP_WIDTH_M / 2 - 0.5) + 0.09,
      y: 0,
    });
  }
  // Centreline dashes: 4 m of paint every 12 m, the length a strip is painted in.
  for (let x = STRIP_NEAR_X + 10; x < far - 10; x += 12) {
    paint.push({ x0: x, x1: x + 4, z0: -0.15, z1: 0.15, y: 0 });
  }
  // Threshold bars at both ends: four each, either side of the centreline.
  for (const end of [STRIP_NEAR_X + 3, far - 3]) {
    for (const side of [-1, 1]) {
      for (const lane of [1.1, 2.2]) {
        paint.push({
          x0: end - 0.75,
          x1: end + 0.75,
          z0: side * lane - 0.18,
          z1: side * lane + 0.18,
          y: 0,
        });
      }
    }
  }

  return { ground, markings: flatRects(paint) };
}

/** One tree, before it is an instance: where it stands and how big it is. */
interface Tree {
  readonly x: number;
  readonly z: number;
  /** Height of the tree above the ground, metres. */
  readonly height: number;
  /** Where the trunk ends and the crown begins, metres. */
  readonly trunk: number;
  /** Crown radius, metres. */
  readonly crown: number;
  /** Its own turn about the vertical, radians: no two crowns are lined up. */
  readonly turn: number;
  /** 0-1, the tint between two greens. */
  readonly tint: number;
}

/** True where the field is cleared: the open ground the strip sits in. */
function insideInfield(x: number, z: number): boolean {
  return (
    x > STRIP_NEAR_X - INFIELD_MARGIN_M &&
    x < STRIP_FAR_X + INFIELD_MARGIN_M &&
    Math.abs(z) < INFIELD_HALF_WIDTH_M
  );
}

/**
 * The field's trees: a tree line round the cleared infield and scattered clumps
 * beyond it, from a seeded generator.
 *
 * The tree line is two rows just outside the fence, on both sides and round both
 * ends, so the field is enclosed. The clumps are put on a ring around the field
 * centre, and *every* candidate is rejected inside the infield, which is the one
 * invariant `tests/render/world.test.ts` measures: no trunk may stand where an
 * aeroplane might land short.
 */
function fieldTrees(): Tree[] {
  const random = createRandom(TREE_SEED);
  const trees: Tree[] = [];
  const plant = (x: number, z: number): void => {
    if (insideInfield(x, z)) {
      return;
    }
    const height = TREE_HEIGHT_MIN_M + random() * (TREE_HEIGHT_MAX_M - TREE_HEIGHT_MIN_M);
    trees.push({
      x,
      z,
      height,
      trunk: height * (0.32 + random() * 0.12),
      crown: height * (0.3 + random() * 0.1),
      turn: random() * Math.PI * 2,
      tint: random(),
    });
  };

  // The tree line: two rows behind the fence, on both sides and round both ends.
  const jitter = 3;
  for (let row = 0; row < 2; row += 1) {
    const offset = FENCE_HALF_WIDTH_M + 8 + row * 16;
    for (let x = FENCE_NEAR_X - 40; x <= FENCE_FAR_X + 40; x += 8) {
      for (const side of [-1, 1]) {
        plant(x + (random() - 0.5) * jitter * 2, side * offset + (random() - 0.5) * jitter * 2);
      }
    }
  }
  for (const end of [FENCE_NEAR_X - 20, FENCE_FAR_X + 20]) {
    for (let z = -FENCE_HALF_WIDTH_M - 8; z <= FENCE_HALF_WIDTH_M + 8; z += 8) {
      plant(end + (random() - 0.5) * jitter * 2, z + (random() - 0.5) * jitter * 2);
    }
  }

  // Scattered clumps on a ring beyond the infield: woods, not a wall of trees.
  for (let clump = 0; clump < 26; clump += 1) {
    const angle = random() * Math.PI * 2;
    const radius = 190 + random() * 170;
    const centreX = FIELD_CENTRE_X + Math.cos(angle) * radius;
    const centreZ = Math.sin(angle) * radius;
    const count = 3 + Math.floor(random() * 5);
    for (let tree = 0; tree < count; tree += 1) {
      plant(centreX + (random() - 0.5) * 26, centreZ + (random() - 0.5) * 26);
    }
  }

  return trees;
}

/** The two instanced tree meshes: trunks and crowns, two draw calls for the wood. */
function treeMeshes(trees: readonly Tree[]): { trunks: InstancedMesh; canopies: InstancedMesh } {
  const trunk = new CylinderGeometry(0.16, 0.24, 1, 5, 1);
  trunk.translate(0, 0.5, 0);
  const trunks = new InstancedMesh(
    trunk,
    new MeshStandardMaterial({ color: 0x5b4632, roughness: 1, metalness: 0 }),
    trees.length,
  );
  const canopies = new InstancedMesh(
    new IcosahedronGeometry(1, 0),
    new MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 }),
    trees.length,
  );

  const matrix = new Matrix4();
  const position = new Vector3();
  const turn = new Quaternion();
  const scale = new Vector3();
  const axis = new Vector3(0, 1, 0);
  const dark = new Color(0x486433);
  const light = new Color(0x6c8a45);
  const tint = new Color();

  for (let index = 0; index < trees.length; index += 1) {
    const tree = trees[index] as Tree;
    // The trunk: thin, shortened by the crown it carries.
    turn.setFromAxisAngle(axis, tree.turn);
    position.set(tree.x, 0, tree.z);
    scale.set(tree.crown * 0.35, tree.trunk + tree.crown * 0.4, tree.crown * 0.35);
    matrix.compose(position, turn, scale);
    trunks.setMatrixAt(index, matrix);

    // The crown: a low-poly ball, its base inside the trunk's top.
    position.set(tree.x, tree.trunk + tree.crown * 0.75, tree.z);
    scale.set(tree.crown, tree.crown * 1.15, tree.crown);
    matrix.compose(position, turn, scale);
    canopies.setMatrixAt(index, matrix);
    canopies.setColorAt(index, tint.copy(dark).lerp(light, tree.tint));
  }
  trunks.instanceMatrix.needsUpdate = true;
  canopies.instanceMatrix.needsUpdate = true;
  if (canopies.instanceColor !== null) {
    canopies.instanceColor.needsUpdate = true;
  }
  trunks.name = 'treeTrunks';
  canopies.name = 'treeCanopies';
  return { trunks, canopies };
}

/** The height of the ridge at an angle round the field, metres. Deterministic. */
function ridgeHeight(angle: number): number {
  const wave =
    0.62 +
    0.22 * Math.sin(2 * angle + 1.1) +
    0.13 * Math.sin(5 * angle + 0.4) +
    0.09 * Math.sin(9 * angle + 2.2);
  // Never a notch down to nothing: a ridge line, not a saw blade.
  return RIDGE_HEIGHT_M * Math.max(0.4, wave);
}

/**
 * The distant relief: a ring of low hills from the plain up to an undulating crest.
 *
 * Its farthest vertex is inside `FOG_FAR_M` by construction (`RIDGE_CREST_RADIUS_M`),
 * so the ridge can never draw a hard edge past the fog: its crest is already more
 * than four fifths sky colour, and the ground behind it is gone entirely.
 */
function ridge(): BufferGeometry {
  const positions: number[] = [];
  for (let segment = 0; segment < RIDGE_SEGMENTS; segment += 1) {
    const a0 = (segment / RIDGE_SEGMENTS) * Math.PI * 2;
    const a1 = ((segment + 1) / RIDGE_SEGMENTS) * Math.PI * 2;
    const inner = (angle: number): [number, number, number] => [
      FIELD_CENTRE_X + Math.cos(angle) * RIDGE_INNER_RADIUS_M,
      0,
      Math.sin(angle) * RIDGE_INNER_RADIUS_M,
    ];
    const crest = (angle: number): [number, number, number] => [
      FIELD_CENTRE_X + Math.cos(angle) * RIDGE_CREST_RADIUS_M,
      ridgeHeight(angle),
      Math.sin(angle) * RIDGE_CREST_RADIUS_M,
    ];
    const p0 = inner(a0);
    const p1 = inner(a1);
    const c0 = crest(a0);
    const c1 = crest(a1);
    // Wound so the slope faces the field (the normal points inward and up).
    positions.push(...p0, ...c1, ...c0, ...p0, ...p1, ...c1);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  return geometry;
}

/** The perimeter fence: its posts as instances, its rails as one merged mesh. */
function fence(): { posts: InstancedMesh; rails: BufferGeometry } {
  const places: { x: number; z: number }[] = [];
  for (let x = FENCE_NEAR_X; x <= FENCE_FAR_X; x += FENCE_POST_SPACING_M) {
    for (const side of [-1, 1]) {
      places.push({ x, z: side * FENCE_HALF_WIDTH_M });
    }
  }
  for (let z = -FENCE_HALF_WIDTH_M; z <= FENCE_HALF_WIDTH_M; z += FENCE_POST_SPACING_M) {
    for (const end of [FENCE_NEAR_X, FENCE_FAR_X]) {
      places.push({ x: end, z });
    }
  }
  const post = new BoxGeometry(0.07, FENCE_HEIGHT_M, 0.07);
  const posts = new InstancedMesh(
    post,
    new MeshStandardMaterial({ color: 0x8a8272, roughness: 1, metalness: 0 }),
    places.length,
  );
  const matrix = new Matrix4();
  for (let index = 0; index < places.length; index += 1) {
    const place = places[index] as { x: number; z: number };
    matrix.makeTranslation(place.x, FENCE_HEIGHT_M / 2, place.z);
    posts.setMatrixAt(index, matrix);
  }
  posts.instanceMatrix.needsUpdate = true;
  posts.name = 'fencePosts';

  const spanX = FENCE_FAR_X - FENCE_NEAR_X;
  const spanZ = FENCE_HALF_WIDTH_M * 2;
  const rails: Box[] = [];
  for (const height of [0.55, 1.05]) {
    for (const side of [-1, 1]) {
      rails.push({
        x: (FENCE_NEAR_X + FENCE_FAR_X) / 2,
        y: height,
        z: side * FENCE_HALF_WIDTH_M,
        sx: spanX,
        sy: 0.04,
        sz: 0.04,
      });
    }
    for (const end of [FENCE_NEAR_X, FENCE_FAR_X]) {
      rails.push({ x: end, y: height, z: 0, sx: 0.04, sy: 0.04, sz: spanZ });
    }
  }
  return { posts, rails: boxes(rails) };
}

/** The pit area: three tables with their benches, on the strip's west side. */
function pitTables(): BufferGeometry {
  const list: Box[] = [];
  for (let table = 0; table < 3; table += 1) {
    const x = STRIP_NEAR_X + 26 + table * 11;
    const z = -26;
    list.push({ x, y: 0.78, z, sx: 2.6, sy: 0.08, sz: 0.9 });
    for (const side of [-1, 1]) {
      list.push({ x, y: 0.47, z: z + side * 0.78, sx: 2.6, sy: 0.06, sz: 0.3 });
    }
    for (const dx of [-1.1, 1.1]) {
      for (const dz of [-0.35, 0.35]) {
        list.push({ x: x + dx, y: 0.39, z: z + dz, sx: 0.08, sy: 0.78, sz: 0.08 });
      }
    }
  }
  return boxes(list);
}

/** Where a flyer stands: a low block along the strip's west edge. */
const PILOT_STATION_OFFSETS_M: readonly number[] = [16, 28, 40, 52, 64];

function pilotStations(): { mesh: InstancedMesh } {
  const geometry = new BoxGeometry(1.8, 0.35, 0.9);
  const mesh = new InstancedMesh(
    geometry,
    new MeshStandardMaterial({ color: 0x9c8f74, roughness: 1, metalness: 0 }),
    PILOT_STATION_OFFSETS_M.length,
  );
  const matrix = new Matrix4();
  for (let index = 0; index < PILOT_STATION_OFFSETS_M.length; index += 1) {
    const x = STRIP_NEAR_X + (PILOT_STATION_OFFSETS_M[index] as number);
    matrix.makeTranslation(x, 0.175, -(STRIP_WIDTH_M / 2 + 4));
    mesh.setMatrixAt(index, matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.name = 'pilotStations';
  return { mesh };
}

/**
 * The wind sock: a pole, and an open sock that points downwind and lifts with the
 * wind's speed.
 *
 * It reads the *live* wind — `setWind` takes the core's NED wind vector, so the
 * viewer can hand it `windAt(simulated time)` and the sock shows the air the model
 * is actually flying in. Calm hangs it; `WIND_SOCK_FULL_SPEED_M` flies it straight
 * out. The yaw is kept while the air is still, so a calm sock does not spin.
 */
function windSock(): { pole: Mesh; sock: WindSock } {
  const poleGeometry = new CylinderGeometry(0.055, 0.08, WIND_SOCK_POLE_M, 6, 1);
  poleGeometry.translate(0, WIND_SOCK_POLE_M / 2, 0);
  const pole = new Mesh(
    poleGeometry,
    new MeshStandardMaterial({ color: 0xb4b7bc, roughness: 0.6, metalness: 0.2 }),
  );
  pole.name = 'windSockPole';
  const poleAt = new Vector3(STRIP_NEAR_X + 12, 0, -(STRIP_WIDTH_M / 2 + 16));
  pole.position.copy(poleAt);

  const pivot = new Object3D();
  pivot.name = 'windSockPivot';
  pivot.position.set(poleAt.x, WIND_SOCK_POLE_M, poleAt.z);

  // A tapered, open tube along +X: the mouth at the pivot, the tip outboard.
  const sockGeometry = new CylinderGeometry(0.12, 0.32, WIND_SOCK_LENGTH_M, 8, 1, true);
  sockGeometry.rotateZ(-Math.PI / 2);
  sockGeometry.translate(WIND_SOCK_LENGTH_M / 2, 0, 0);
  const sock = new Mesh(
    sockGeometry,
    new MeshStandardMaterial({
      color: 0xdd6a2c,
      roughness: 0.95,
      metalness: 0,
      side: DoubleSide, // an open tube seen from the mouth is still a sock
    }),
  );
  sock.name = 'windSock';
  pivot.add(sock);

  const setWind = (wind: Vec3): void => {
    // NED into three's axes is (X, -Z, Y), so the horizontal wind is (x, y) NED
    // and a wind blowing east is world +Z (`src/render/frame.ts`). No allocation:
    // the sock is told the wind, it does not keep a copy of it.
    const speed = Math.hypot(wind.x, wind.y);
    if (speed > WIND_SOCK_STILL_AIR_M) {
      // Local +X under a yaw of theta is (cos, 0, -sin), so theta = atan2(-east, north).
      pivot.rotation.y = Math.atan2(-wind.y, wind.x);
    }
    const lift = Math.min(1, speed / WIND_SOCK_FULL_SPEED_M);
    sock.rotation.z = -(Math.PI / 2) * (1 - lift);
  };
  setWind({ x: 0, y: 0, z: 0 });

  return { pole, sock: { pivot, sock, setWind } };
}

/**
 * The scene's cost, the way the renderer pays it: one draw call per visible mesh
 * (an `InstancedMesh` is still one) and the triangles it draws.
 *
 * It exists so the budget can be an asserted ceiling rather than a paragraph:
 * `tests/render/world.test.ts` builds the field and holds it under both numbers.
 */
export function sceneBudget(scene: Scene): { drawCalls: number; triangles: number } {
  let drawCalls = 0;
  let triangles = 0;
  scene.traverseVisible((object) => {
    if ((object as Mesh).isMesh !== true) {
      return;
    }
    const mesh = object as Mesh;
    const geometry = mesh.geometry;
    const positions = geometry.getAttribute('position');
    if (positions === undefined) {
      return;
    }
    const vertices = geometry.index === null ? positions.count : geometry.index.count;
    const instance = mesh as InstancedMesh;
    const copies = instance.isInstancedMesh === true ? instance.count : 1;
    drawCalls += 1;
    triangles += (vertices / 3) * copies;
  });
  return { drawCalls, triangles };
}

/** Build the whole world: ground, strip, trees, ridge, furniture, sky, fog and light. */
export function buildWorld(options: WorldOptions = {}): World {
  const surface = options.surface ?? STRIP_SURFACE;
  const scene = new Scene();
  scene.background = new Color(SKY_COLOR);
  scene.fog = new Fog(SKY_COLOR, FOG_NEAR_M, FOG_FAR_M);

  const ground = new Mesh(
    new PlaneGeometry(4000, 4000),
    new MeshStandardMaterial({ map: pastureTexture(), roughness: 1, metalness: 0 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  ground.name = 'ground';
  scene.add(ground);

  const { ground: surfaceGeometry, markings } = strip();
  const style = STRIP_SURFACES[surface];
  const runway = new Mesh(
    surfaceGeometry,
    new MeshStandardMaterial({
      color: style.color,
      map: style.mown ? mownTexture() : null,
      roughness: style.roughness,
      metalness: 0,
      // A decal on the contact plane, not a box on top of it: the depth offset is
      // what keeps the strip from z-fighting without lifting a surface the core's
      // contact model does not know about.
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  runway.receiveShadow = true;
  runway.name = 'strip';
  const paint = new Mesh(
    markings,
    new MeshStandardMaterial({
      color: 0xe9e7dd,
      roughness: 0.9,
      metalness: 0,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    }),
  );
  paint.receiveShadow = true;
  paint.name = 'stripMarkings';
  scene.add(runway, paint);

  const trees = fieldTrees();
  const { trunks, canopies } = treeMeshes(trees);
  scene.add(trunks, canopies);

  const hills = new Mesh(
    ridge(),
    new MeshStandardMaterial({ color: 0x6d7f66, roughness: 1, metalness: 0 }),
  );
  hills.name = 'ridge';
  scene.add(hills);

  const { posts, rails } = fence();
  const railMesh = new Mesh(
    rails,
    new MeshStandardMaterial({ color: 0x8a8272, roughness: 1, metalness: 0 }),
  );
  railMesh.name = 'fenceRails';
  scene.add(posts, railMesh);

  const tables = new Mesh(
    pitTables(),
    new MeshStandardMaterial({ color: 0x8c7a5c, roughness: 1, metalness: 0 }),
  );
  tables.name = 'pitTables';
  scene.add(tables);

  const { mesh: stations } = pilotStations();
  scene.add(stations);

  const { pole, sock } = windSock();
  scene.add(pole, sock.pivot);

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

  return { scene, sun, windSock: sock };
}
