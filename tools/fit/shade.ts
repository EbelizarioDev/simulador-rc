/**
 * A shaded picture of the built model, with no GPU and no dependency.
 *
 * `odd/tasks/realism-pass.md` S4 asks for a software rasteriser, and the reason is the one the
 * silhouette instrument already answered for shape: the owner's "se ve mal" is a real observation,
 * and the only way to act on it is to turn it into numbers. A browser screenshot cannot be committed,
 * diffed or compared by a test; a buffer can. So this file draws the airframe the way the viewer's
 * triangles would be drawn — a z-buffered raster of the model's own triangles, one directional light
 * and an ambient fill, no fragment of it on a GPU — and returns the raw linear RGB, the depth and the
 * coverage. `quality.ts` turns that into a hash and a set of statistics; nothing here decides whether
 * the picture is *good*.
 *
 * Three decisions are written down because they change what the numbers mean:
 *
 * - **The same model, the same parts, the same frame as the silhouette.** The airframe is built with
 *   `buildAirframe`, every part's triangles are transformed by that part's own `matrixWorld` exactly
 *   as `silhouette.ts` does, and the parts the silhouette projects are drawn
 *   (`SILHOUETTE_GROUPS` of `SILHOUETTE_SHAPES.airframe`: the hull, the wing, the tailplane, the fin
 *   and the struts), plus the painted checker block — a marking that lies inside the wing's own
 *   outline, so drawing it cannot change the mask's coverage. Wheels, gear legs, the propeller and
 *   the external hardware are outside, because
 *   the drawing's curves are: an image that included them could not be laid over the traced
 *   three-view at all. The orthographic views are therefore *the same raster* the mask fills — the
 *   same one-pixel-per-millimetre grid, the same half-open edge test, the same frame taken from the
 *   mask itself — so a coverage pixel is a mask pixel and `tests/presentation.test.ts` holds the two
 *   to an IoU of exactly 1.
 * - **The drawing's frame, not the model's, for the two orthographic views.** `x` is metres aft of
 *   the spinner tip (`noseX - vertex.x`), `y` is up from the thrust line on the side view and out
 *   from the centreline on the plan view. A picture in two origins could not be compared with the
 *   reference or with the mask.
 * - **The light is the viewer's, the numbers are not.** One key directional light along
 *   `SUN_OFFSET` from `src/render/world.ts`, plus an ambient fill, and the same Lambert response
 *   three applies to a `MeshStandardMaterial`: `albedo / π` times the irradiance sum. The albedo is
 *   the material's own colour, the geometry's per-vertex `color` where the airframe paints one, and —
 *   since `T4` — the material's `map` sampled bilinearly through the geometry's `uv` (sRGB decoded to
 *   linear first). A material without a `map` takes the pre-`T4` path exactly: no uv read, no
 *   multiply. Values are **linear**, before any tone mapping or output encoding: that is the stage
 *   the viewer's own numbers live at.
 *
 * The sun's *direction* is imported from the world; its colour and intensity are not exported there
 * (`buildWorld` holds them as literals) and this instrument may not edit `src/`, so they are declared
 * below beside a note saying exactly which values they mirror. A round that changes the world's light
 * has to change these two lines, and `tests/presentation.test.ts` fails on the golden hash until it
 * does.
 *
 * The pilot view is the perspective one: the airframe's own pilot eye — the point
 * `CameraRig.placeCockpit` puts the cockpit camera at — looking at the model `distanceM` ahead, at the
 * viewer's own field of view. It is the frame S2's legibility condition is written in ("a 30 m, el
 * modelo se distingue de su propia sombra"), and it deliberately has no mask: a perspective image has
 * no drawing frame, and the `Mask` reads are world reads.
 */

import { Color, Matrix3, Matrix4, PerspectiveCamera, SRGBColorSpace, type BufferGeometry, type Texture } from 'three';

import type { Aircraft } from '../../src/core/aircraft';
import { buildAirframe, type AirframeModel } from '../../src/render/airframe';
import { CAMERA_FAR_M, CAMERA_FIELD_OF_VIEW_DEGREES, CAMERA_NEAR_M } from '../../src/render/cameras';
import { SUN_OFFSET } from '../../src/render/world';
import { GREY, createCanvas, encodePng, setPixel } from './png';
import {
  DEFAULT_PX_PER_METRE,
  SILHOUETTE_GROUPS,
  SILHOUETTE_SHAPES,
  buildSilhouettes,
  maskFrom,
  type Mask,
} from './silhouette';

/** The views this instrument can draw. */
export type ShadeView = 'side' | 'plan' | 'pilot';

/** All of them, in the order a report or a baseline table lists them. */
export const SHADE_VIEWS: readonly ShadeView[] = ['side', 'plan', 'pilot'];

/** How far the pilot view looks, metres: the distance S2's legibility condition is written at. */
export const DEFAULT_PILOT_DISTANCE_M = 30;

/** The pilot view's image size, pixels. A phone's landscape frame, not a canvas. */
export const DEFAULT_PILOT_WIDTH_PX = 640;
export const DEFAULT_PILOT_HEIGHT_PX = 480;

/**
 * The sun's colour and intensity, and the ambient fill's.
 *
 * These mirror the two lights `buildWorld` adds to the scene (`0xfff3e2` at 2.6 and `0xbcd4e6` at
 * 1.15). They are **not** imported because `src/render/world.ts` exports the direction and not the
 * lights, and this instrument does not edit `src/`: a picture whose light did not match the viewer's
 * would measure a model nobody sees. If the world's light changes, this pair changes with it.
 */
const SUN_COLOUR = new Color(0xfff3e2);
const SUN_INTENSITY = 2.6;
const AMBIENT_COLOUR = new Color(0xbcd4e6);
const AMBIENT_INTENSITY = 1.15;

/** The world's sun direction, unit length: the offset `buildWorld` places the light at, normalised. */
export const SUN_DIRECTION = ((): { readonly x: number; readonly y: number; readonly z: number } => {
  const length = Math.hypot(SUN_OFFSET.x, SUN_OFFSET.y, SUN_OFFSET.z);
  return { x: SUN_OFFSET.x / length, y: SUN_OFFSET.y / length, z: SUN_OFFSET.z / length };
})();

/** `1 / π`: the Lambert BRDF's normaliser, the factor three's standard material divides by. */
const INV_PI = 1 / Math.PI;

/** What one corner of a triangle contributes: where it is, how it faces, and what it is painted. */
interface Corner {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  /** The livery atlas coordinate, only meaningful when the triangle's material has a `map`. */
  readonly u: number;
  readonly v: number;
  /** Linear albedo, already the material's colour times the geometry's vertex colour. */
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

/** A material's `map` as the rasteriser can read it: its pixels, already in the texture's own order. */
interface MapPixels {
  readonly data: ArrayLike<number>;
  readonly width: number;
  readonly height: number;
  /** 3 for RGB, 4 for RGBA. */
  readonly channels: 3 | 4;
  /** Whether the stored values are sRGB and have to be decoded to linear light before shading. */
  readonly srgb: boolean;
}

interface ShadeTriangle {
  /** The part the triangle belongs to, so a report can say what was drawn. */
  readonly part: string;
  readonly corners: readonly [Corner, Corner, Corner];
  /** The material's livery map, when it has one; `undefined` is the untextured path. */
  readonly map: MapPixels | undefined;
  /** Whether this triangle is part of the measured silhouette, or paint laid on top of it. */
  readonly silhouette: boolean;
}

/** A corner after projection: where it lands and how far away it is. */
interface Projected {
  x: number;
  y: number;
  /** Metres along the view axis; smaller is nearer. */
  depth: number;
  /** `1 / w` for a perspective projection, `1` for an orthographic one. */
  invW: number;
  /** True when the corner is at or behind the eye, so its triangle cannot be drawn. */
  behind: boolean;
}

/**
 * The 2-D space a triangle is rasterised in.
 *
 * The two orthographic views rasterise in the drawing's own frame — metres, `x` aft of the nose to
 * the right and `y` up — which is exactly the space `silhouette.ts` fills its masks in. The pilot
 * view has no such frame, so it rasterises in image pixels with the top row first.
 */
interface Raster {
  readonly width: number;
  readonly height: number;
  /** The raster coordinate of a column's left edge, or a row's top edge, in this space's units. */
  readonly columnOf: (x: number) => number;
  readonly rowOf: (y: number) => number;
  /** The raster coordinate of a pixel's centre. */
  readonly centreX: (column: number) => number;
  readonly centreY: (row: number) => number;
  /** Below this area, in this space's units squared, a triangle has no area and fills nothing. */
  readonly areaFloor: number;
}

/** Where a view's triangles are projected to, and the raster they are filled into. */
interface Placement {
  readonly raster: Raster;
  readonly perspective: boolean;
  /** Project a model-space point into the raster's space. */
  readonly project: (x: number, y: number, z: number, out: Projected) => void;
}

export interface ShadeOptions {
  /** Pixels per metre of the two orthographic views. One pixel per millimetre at the default. */
  readonly pxPerMetre?: number;
  /** How far the pilot view looks, metres. */
  readonly distanceM?: number;
  /** The pilot view's image size, pixels. */
  readonly widthPx?: number;
  readonly heightPx?: number;
}

export interface ShadedImage {
  /** The airframe's own name, so a golden says which model it belongs to. */
  readonly aircraft: string;
  readonly view: ShadeView;
  readonly width: number;
  readonly height: number;
  /** Local `x` of the spinner, metres: the drawing frame's origin, for `shadedPixel`. */
  readonly noseX: number;
  /** Linear RGB, three floats per pixel, top row first, before any tone mapping. */
  readonly rgb: Float32Array;
  /** Metres along the view axis, smaller is nearer; `Infinity` where no triangle was drawn. */
  readonly depth: Float32Array;
  /** `1` where a triangle was drawn, in image order, so a coverage count is a sum. */
  readonly coverage: Uint8Array;
  /**
   * The same coverage as the silhouette instrument's mask, in the drawing's frame.
   *
   * Absent on the pilot view: a perspective image has no world frame, and answering `topAt` from
   * pixel coordinates would be answering a different question. `coverage` carries the pixels either
   * way.
   */
  readonly mask?: Mask;
  /** The parts drawn, in the model's own traversal order. */
  readonly parts: readonly string[];
  /** Triangles submitted to the rasteriser: the silhouette's own parts plus the painted details. */
  readonly triangles: number;
}

/** A mesh as this file reads it: three's `Mesh`, structurally, so no import of the class is needed. */
interface ModelMesh {
  readonly isMesh?: boolean;
  readonly name: string;
  readonly geometry?: BufferGeometry;
  readonly matrixWorld: Matrix4;
  readonly material?: ModelMaterial | readonly ModelMaterial[];
}

/** The two material fields the shading needs: the base colour, whether vertices tint it, and its map. */
interface ModelMaterial {
  readonly color?: Color;
  readonly vertexColors?: boolean;
  readonly map?: Texture | null;
}

/**
 * The painted detail geometry the picture draws on top of the structural parts.
 *
 * `wingTipCheckers` is a marking, not a structure: the silhouette does not project it (it lies
 * inside the wing's own outline), so adding it to the raster cannot change the mask's coverage —
 * `tests/presentation.test.ts` still holds the two to an IoU of 1. It is drawn because `T4`'s paint
 * has to be visible to the instrument: a checkerboard that only the browser could see would be a
 * claim, not a measurement.
 */
const PAINTED_DETAIL_PARTS: readonly string[] = ['wingTipCheckers'];

/** The part names `SILHOUETTE_SHAPES.airframe` selects, and the union with the painted details. */
function airframeParts(): {
  readonly names: ReadonlySet<string>;
  readonly silhouette: ReadonlySet<string>;
} {
  const silhouette = new Set<string>();
  for (const family of SILHOUETTE_SHAPES.airframe) {
    for (const name of SILHOUETTE_GROUPS[family]) {
      silhouette.add(name);
    }
  }
  const names = new Set(silhouette);
  for (const name of PAINTED_DETAIL_PARTS) {
    names.add(name);
  }
  return { names, silhouette };
}

/** The material a mesh draws with, when it draws with one. */
function materialOf(mesh: ModelMesh): ModelMaterial | undefined {
  const material = mesh.material;
  if (material === undefined) {
    return undefined;
  }
  return Array.isArray(material) ? material[0] : (material as ModelMaterial);
}

/**
 * A material's `map` as pixels, when it has any.
 *
 * The airframe's textures are `DataTexture`s under Node (`airframe.ts` paints the same raster the
 * versioned PNG encodes, so the software rasteriser needs no decoder) and file-loaded `Texture`s in a
 * browser. Only the first route is read here: `shade.ts` is a Node instrument. A texture whose image
 * has not arrived — which is what a file-loaded one looks like before its `onLoad` — is reported as
 * absent, so `fill` falls back to the vertex-colour path rather than shading against nothing.
 */
function mapPixelsOf(map: Texture | null | undefined): MapPixels | undefined {
  if (map === null || map === undefined) {
    return undefined;
  }
  const source = map.source as unknown as
    | { readonly data?: { readonly data?: ArrayLike<number>; readonly width?: number; readonly height?: number } }
    | undefined;
  const image = (map.image ?? source?.data) as unknown as
    | { readonly data?: ArrayLike<number>; readonly width?: number; readonly height?: number }
    | undefined;
  const data = image?.data;
  const width = image?.width;
  const height = image?.height;
  if (data === undefined || width === undefined || height === undefined) {
    return undefined;
  }
  const channels = data.length / (width * height);
  if ((channels !== 3 && channels !== 4) || width <= 0 || height <= 0) {
    return undefined;
  }
  return {
    data,
    width,
    height,
    channels,
    srgb: map.colorSpace === SRGBColorSpace,
  };
}

/**
 * Every triangle of the airframe the silhouette projects, with its world transform applied.
 *
 * The traversal is `silhouette.ts`'s: the group's matrices are updated once, each mesh is looked up by
 * the name `buildAirframe` gave it, and each corner is transformed by that mesh's own `matrixWorld`
 * by hand (no `Vector3`, no allocation per vertex). The extras are what a picture needs and a mask
 * does not — the normal, turned by the same transform's normal matrix, the albedo, the material's
 * colour times the geometry's per-vertex `color` where the material reads it, and the `uv` the
 * material's `map` is sampled through.
 */
function collectTriangles(
  model: AirframeModel,
  names: ReadonlySet<string>,
  silhouette: ReadonlySet<string>,
): { triangles: ShadeTriangle[]; parts: string[] } {
  model.group.updateMatrixWorld(true);
  const triangles: ShadeTriangle[] = [];
  const parts: string[] = [];

  model.group.traverse((object) => {
    const mesh = object as unknown as ModelMesh;
    if (mesh.isMesh !== true || mesh.geometry === undefined || !names.has(mesh.name)) {
      return;
    }
    const geometry = mesh.geometry;
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    const colour = geometry.getAttribute('color');
    const uv = geometry.getAttribute('uv');
    const index = geometry.getIndex();
    const material = materialOf(mesh);
    const base = material?.color;
    const tinted = material?.vertexColors === true && colour !== undefined;
    const map = mapPixelsOf(material?.map);

    const m = mesh.matrixWorld.elements;
    const n = new Matrix3().getNormalMatrix(mesh.matrixWorld).elements;
    const vertices = index === null ? position.count : index.count;
    parts.push(mesh.name);

    for (let vertex = 0; vertex + 2 < vertices; vertex += 3) {
      const corners: Corner[] = [];
      for (let one = 0; one < 3; one += 1) {
        const at = index === null ? vertex + one : index.getX(vertex + one);
        const x = position.getX(at);
        const y = position.getY(at);
        const z = position.getZ(at);
        // The stored normal is what the renderer shades with, so it is what a picture of the model
        // must use: the geometry is flat today and a finishing round will make it smooth, and the
        // measurement has to follow the change instead of averaging it away.
        const localX = normal === undefined ? 0 : normal.getX(at);
        const localY = normal === undefined ? 1 : normal.getY(at);
        const localZ = normal === undefined ? 0 : normal.getZ(at);
        const wx = (n[0] as number) * localX + (n[3] as number) * localY + (n[6] as number) * localZ;
        const wy = (n[1] as number) * localX + (n[4] as number) * localY + (n[7] as number) * localZ;
        const wz = (n[2] as number) * localX + (n[5] as number) * localY + (n[8] as number) * localZ;
        const length = Math.hypot(wx, wy, wz);
        const unit = length > 0 ? 1 / length : 0;
        const r = base === undefined ? 1 : base.r;
        const g = base === undefined ? 1 : base.g;
        const b = base === undefined ? 1 : base.b;
        corners.push({
          x: (m[0] as number) * x + (m[4] as number) * y + (m[8] as number) * z + (m[12] as number),
          y: (m[1] as number) * x + (m[5] as number) * y + (m[9] as number) * z + (m[13] as number),
          z: (m[2] as number) * x + (m[6] as number) * y + (m[10] as number) * z + (m[14] as number),
          nx: wx * unit,
          ny: wy * unit,
          nz: wz * unit,
          u: uv === undefined || map === undefined ? 0 : uv.getX(at),
          v: uv === undefined || map === undefined ? 0 : uv.getY(at),
          // The airframe's paint: the material's colour, the geometry's vertex tint where the
          // material reads one, and — below — the livery map's own texel at this corner's `uv`.
          r: tinted ? r * colour.getX(at) : r,
          g: tinted ? g * colour.getY(at) : g,
          b: tinted ? b * colour.getZ(at) : b,
        });
      }
      triangles.push({
        part: mesh.name,
        corners: [corners[0] as Corner, corners[1] as Corner, corners[2] as Corner],
        map,
        silhouette: silhouette.has(mesh.name),
      });
    }
  });

  return { triangles, parts };
}

/** A raster over the drawing's frame, from a mask that already owns that frame. */
function drawingRaster(mask: Mask): Raster {
  const { width, height, minX, maxY, pxPerMetre } = mask;
  return {
    width,
    height,
    columnOf: (x) => (x - minX) * pxPerMetre,
    rowOf: (y) => (maxY - y) * pxPerMetre,
    centreX: (column) => minX + (column + 0.5) / pxPerMetre,
    centreY: (row) => maxY - (row + 0.5) / pxPerMetre,
    // The same floor `silhouette.ts` uses, in metres squared: a triangle that thin fills no pixel of
    // the mask either, and the two must not disagree about a sliver.
    areaFloor: 1e-12,
  };
}

/** A raster in image pixels, with the top row first. */
function pixelRaster(width: number, height: number): Raster {
  return {
    width,
    height,
    columnOf: (x) => x,
    rowOf: (y) => y,
    centreX: (column) => column + 0.5,
    centreY: (row) => row + 0.5,
    areaFloor: 1e-12,
  };
}

/** Where a mask's frame puts a model point: the drawing's two axes and a depth out of the page. */
function drawingPlacement(mask: Mask, view: 'side' | 'plan', noseX: number): Placement {
  const raster = drawingRaster(mask);
  return {
    raster,
    perspective: false,
    project: (x, y, z, out) => {
      out.x = noseX - x;
      // The side view looks at the aircraft's right side (`+z`), the plan view from above (`+y`):
      // in both, the axis out of the page is the third one, and nearer is a larger value on it.
      out.y = view === 'side' ? y : z;
      out.depth = view === 'side' ? -z : -y;
      out.invW = 1;
      out.behind = false;
    },
  };
}

/**
 * The pilot's eye, in the model's own frame: the point `CameraRig.placeCockpit` puts the camera at.
 *
 * Re-derived here from the same dimensions (`canopy.stationX - canopy.length * 0.25`,
 * `canopy.centreY + canopy.height * 0.45`) because that placement is private to `CameraRig`; the
 * numbers are `cameras.ts`'s, not this file's.
 */
function pilotEye(model: AirframeModel): { readonly x: number; readonly y: number; readonly z: number } {
  const { canopy } = model.dimensions;
  return {
    x: canopy.stationX - canopy.length * 0.25,
    y: canopy.centreY + canopy.height * 0.45,
    z: 0,
  };
}

/** The perspective view from the pilot's station, looking at the model `distanceM` ahead. */
function pilotPlacement(
  model: AirframeModel,
  distanceM: number,
  width: number,
  height: number,
): Placement {
  const eye = pilotEye(model);
  const camera = new PerspectiveCamera(
    CAMERA_FIELD_OF_VIEW_DEGREES,
    width / height,
    CAMERA_NEAR_M,
    CAMERA_FAR_M,
  );
  // Back along the pilot's own forward axis (`+x` is the nose) and aimed at the model's centre, so
  // the picture is what the pilot's station sees of an aircraft `distanceM` away.
  camera.position.set(eye.x - distanceM, eye.y, eye.z);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
  const projection = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const e = projection.elements;

  return {
    raster: pixelRaster(width, height),
    perspective: true,
    project: (x, y, z, out) => {
      const w = (e[3] as number) * x + (e[7] as number) * y + (e[11] as number) * z + (e[15] as number);
      if (!(w > CAMERA_NEAR_M)) {
        // A triangle with a corner at or behind the near plane is dropped, not clipped: at 30 m
        // nothing is, and this instrument is not a renderer.
        out.behind = true;
        return;
      }
      const cx = (e[0] as number) * x + (e[4] as number) * y + (e[8] as number) * z + (e[12] as number);
      const cy = (e[1] as number) * x + (e[5] as number) * y + (e[9] as number) * z + (e[13] as number);
      out.x = (cx / w / 2 + 0.5) * width;
      out.y = (0.5 - cy / w / 2) * height;
      out.depth = w;
      out.invW = 1 / w;
      out.behind = false;
    },
  };
}

/** One channel's irradiance, from the world's sun and the scene's fill. */
function irradiance(nx: number, ny: number, nz: number): { readonly r: number; readonly g: number; readonly b: number } {
  const lambert = Math.max(
    0,
    nx * SUN_DIRECTION.x + ny * SUN_DIRECTION.y + nz * SUN_DIRECTION.z,
  );
  const sun = SUN_INTENSITY * lambert;
  return {
    r: AMBIENT_COLOUR.r * AMBIENT_INTENSITY + SUN_COLOUR.r * sun,
    g: AMBIENT_COLOUR.g * AMBIENT_INTENSITY + SUN_COLOUR.g * sun,
    b: AMBIENT_COLOUR.b * AMBIENT_INTENSITY + SUN_COLOUR.b * sun,
  };
}

/** One channel of sRGB to linear light, by the standard transfer function. */
function srgbToLinear(value: number): number {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

/**
 * Bilinear sample of a material's map, with the texture's repeat on both axes.
 *
 * Three's `map` is sampled linearly between the four texels around a `uv`, after decoding the stored
 * sRGB values to linear light; this is that, written out so the instrument's albedo is the renderer's.
 * The wrap is the atlas' declared one: the hull's circumference is the texture's vertical axis and
 * the seam triangles were unwrapped to `v > 1` by `geometry.ts`, so a sample at `v = 1.01` has to read
 * row 1 and not a clamped stripe. The result is written into `out` to keep the inner loop allocation
 * free.
 */
function sampleMap(
  map: MapPixels,
  u: number,
  v: number,
  out: [number, number, number],
): void {
  const { data, width, height, channels } = map;
  // `u * width - 0.5` names a texel centre at an integer coordinate, which is the convention a GPU
  // sampler uses; the four neighbours are then the texels around the sample.
  const x = u * width - 0.5;
  const y = v * height - 0.5;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const wrap = (value: number, size: number): number => {
    const wrapped = value % size;
    return wrapped < 0 ? wrapped + size : wrapped;
  };
  let r = 0;
  let g = 0;
  let b = 0;
  for (let row = 0; row < 2; row += 1) {
    const weightY = row === 0 ? 1 - fy : fy;
    const py = wrap(y0 + row, height);
    for (let column = 0; column < 2; column += 1) {
      const weightX = column === 0 ? 1 - fx : fx;
      const px = wrap(x0 + column, width);
      const weight = weightX * weightY;
      const offset = (py * width + px) * channels;
      r += weight * (data[offset] as number);
      g += weight * (data[offset + 1] as number);
      b += weight * (data[offset + 2] as number);
    }
  }
  r /= 255;
  g /= 255;
  b /= 255;
  out[0] = map.srgb ? srgbToLinear(r) : r;
  out[1] = map.srgb ? srgbToLinear(g) : g;
  out[2] = map.srgb ? srgbToLinear(b) : b;
}

/**
 * Fill `rgb`, `depth` and `coverage` from the triangles, in the view's raster space.
 *
 * The edge test is `silhouette.ts`'s, on pixel centres, so an orthographic image covers exactly the
 * mask's pixels. The depth test is a plain z-buffer, nearer wins, and the first triangle to claim a
 * pixel at a given depth keeps it: the raster is a function of the triangle order and nothing else,
 * which is what makes two runs byte-identical.
 *
 * The albedo is the material's colour times the vertex tint, and — **only when the material carries a
 * `map`** — the bilinear texel at the interpolated `uv`. A material without one takes exactly the
 * arithmetic T1 pinned: no uv read, no multiply, no changed float.
 */
function fill(
  triangles: readonly ShadeTriangle[],
  placement: Placement,
  rgb: Float32Array,
  depth: Float32Array,
  coverage: Uint8Array,
): void {
  const { raster, perspective, project } = placement;
  const { width, height } = raster;
  const corners: [Projected, Projected, Projected] = [
    { x: 0, y: 0, depth: 0, invW: 1, behind: false },
    { x: 0, y: 0, depth: 0, invW: 1, behind: false },
    { x: 0, y: 0, depth: 0, invW: 1, behind: false },
  ];
  const texel: [number, number, number] = [1, 1, 1];

  for (const triangle of triangles) {
    let behind = false;
    for (let one = 0; one < 3; one += 1) {
      const corner = triangle.corners[one] as Corner;
      const out = corners[one] as Projected;
      project(corner.x, corner.y, corner.z, out);
      behind = behind || out.behind;
    }
    if (behind) {
      continue;
    }
    const a = corners[0];
    const b = corners[1];
    const c = corners[2];
    const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    if (!(Math.abs(area) > raster.areaFloor)) {
      continue;
    }
    const invArea = 1 / area;
    const firstColumn = Math.max(0, Math.floor(raster.columnOf(Math.min(a.x, b.x, c.x))));
    const lastColumn = Math.min(width - 1, Math.ceil(raster.columnOf(Math.max(a.x, b.x, c.x))));
    const firstRow = Math.max(0, Math.floor(raster.rowOf(Math.max(a.y, b.y, c.y))));
    const lastRow = Math.min(height - 1, Math.ceil(raster.rowOf(Math.min(a.y, b.y, c.y))));

    const c0 = triangle.corners[0];
    const c1 = triangle.corners[1];
    const c2 = triangle.corners[2];

    for (let row = firstRow; row <= lastRow; row += 1) {
      const py = raster.centreY(row);
      for (let column = firstColumn; column <= lastColumn; column += 1) {
        const px = raster.centreX(column);
        // Half-open edge tests, so a shared edge is filled by exactly one triangle.
        const w0 = ((b.x - px) * (c.y - py) - (b.y - py) * (c.x - px)) * invArea;
        const w1 = ((c.x - px) * (a.y - py) - (c.y - py) * (a.x - px)) * invArea;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) {
          continue;
        }
        const offset = row * width + column;
        let here: number;
        let wa: number;
        let wb: number;
        let wc: number;
        if (perspective) {
          // Perspective-correct: interpolation is linear in `1 / w`, not in screen space.
          wa = w0 * a.invW;
          wb = w1 * b.invW;
          wc = w2 * c.invW;
          const total = wa + wb + wc;
          if (!(total > 0)) {
            continue;
          }
          here = 1 / total;
          wa /= total;
          wb /= total;
          wc /= total;
        } else {
          wa = w0;
          wb = w1;
          wc = w2;
          here = w0 * a.depth + w1 * b.depth + w2 * c.depth;
        }
        if (!(here < (depth[offset] as number))) {
          continue;
        }
        depth[offset] = here;
        // A painted detail writes colour and depth but not coverage: the mask is the silhouette's,
        // and a checker that pokes a proud half-millimetre past the wing's outline must not enlarge
        // the shape the drawing is measured against.
        if (triangle.silhouette) {
          coverage[offset] = 1;
        }

        let nx = wa * c0.nx + wb * c1.nx + wc * c2.nx;
        let ny = wa * c0.ny + wb * c1.ny + wc * c2.ny;
        let nz = wa * c0.nz + wb * c1.nz + wc * c2.nz;
        const length = Math.hypot(nx, ny, nz);
        if (length > 0) {
          nx /= length;
          ny /= length;
          nz /= length;
        }
        const light = irradiance(nx, ny, nz);
        const pixel = offset * 3;
        let albedoR = wa * c0.r + wb * c1.r + wc * c2.r;
        let albedoG = wa * c0.g + wb * c1.g + wc * c2.g;
        let albedoB = wa * c0.b + wb * c1.b + wc * c2.b;
        if (triangle.map !== undefined) {
          sampleMap(
            triangle.map,
            wa * c0.u + wb * c1.u + wc * c2.u,
            wa * c0.v + wb * c1.v + wc * c2.v,
            texel,
          );
          albedoR *= texel[0];
          albedoG *= texel[1];
          albedoB *= texel[2];
        }
        rgb[pixel] = albedoR * light.r * INV_PI;
        rgb[pixel + 1] = albedoG * light.g * INV_PI;
        rgb[pixel + 2] = albedoB * light.b * INV_PI;
      }
    }
  }
}

/**
 * Draw one view of one aircraft.
 *
 * Deterministic by construction: the triangle order is the model's own traversal order, the light and
 * the ambient fill are module constants, and no step reads a clock, a random number or the
 * environment. The same aircraft and view are therefore the same bytes, which is what lets
 * `quality.ts` publish a hash.
 */
export function shade(aircraft: Aircraft, view: ShadeView, options: ShadeOptions = {}): ShadedImage {
  const model = buildAirframe(aircraft);
  const parts = airframeParts();
  const { triangles, parts: drawnParts } = collectTriangles(model, parts.names, parts.silhouette);

  let placement: Placement;
  let mask: Mask | undefined;
  if (view === 'pilot') {
    placement = pilotPlacement(
      model,
      options.distanceM ?? DEFAULT_PILOT_DISTANCE_M,
      options.widthPx ?? DEFAULT_PILOT_WIDTH_PX,
      options.heightPx ?? DEFAULT_PILOT_HEIGHT_PX,
    );
  } else {
    // The frame is the mask's own, taken from the silhouette instrument rather than recomputed: two
    // frame derivations are two chances to disagree about where a millimetre of the drawing starts.
    const silhouettes = buildSilhouettes(aircraft, {
      pxPerMetre: options.pxPerMetre ?? DEFAULT_PX_PER_METRE,
    });
    mask = silhouettes[view].airframe;
    placement = drawingPlacement(mask, view, model.dimensions.noseX);
  }

  const { width, height } = placement.raster;
  const rgb = new Float32Array(width * height * 3);
  const depth = new Float32Array(width * height).fill(Infinity);
  const coverage = new Uint8Array(width * height);

  fill(triangles, placement, rgb, depth, coverage);

  return {
    aircraft: aircraft.name,
    view,
    width,
    height,
    noseX: model.dimensions.noseX,
    rgb,
    depth,
    coverage,
    ...(mask === undefined ? {} : { mask: maskFrom({ ...mask, data: coverage }) }),
    parts: drawnParts,
    triangles: triangles.length,
  };
}

/**
 * The linear colour one model point renders as, in a drawing-frame view.
 *
 * The orthographic views are the silhouette's own raster, so a model `x` (metres aft of the spinner
 * is `noseX - x`) and a vertical coordinate (`y` on the side view, `z` on the plan view) name exactly
 * one pixel. This is how the livery assertion in `tests/presentation.test.ts` samples a marking "on
 * the model" instead of at a hand-picked pixel: the station is the scheme's, and the pixel follows.
 *
 * `null` when the point is off the image, uncovered, or in the pilot view, which has no world frame.
 */
export function shadedPixel(
  image: ShadedImage,
  modelX: number,
  modelVertical: number,
): { readonly r: number; readonly g: number; readonly b: number; readonly luminance: number } | null {
  const mask = image.mask;
  if (mask === undefined) {
    return null;
  }
  const column = Math.floor((image.noseX - modelX - mask.minX) * mask.pxPerMetre);
  const row = Math.floor((mask.maxY - modelVertical) * mask.pxPerMetre);
  if (column < 0 || row < 0 || column >= image.width || row >= image.height) {
    return null;
  }
  const offset = row * image.width + column;
  if (image.coverage[offset] !== 1) {
    return null;
  }
  const pixel = offset * 3;
  const r = image.rgb[pixel] as number;
  const g = image.rgb[pixel + 1] as number;
  const b = image.rgb[pixel + 2] as number;
  return { r, g, b, luminance: 0.2126 * r + 0.7152 * g + 0.0722 * b };
}

/** Linear light to one 8-bit sRGB channel, by the standard transfer function. */
function encodeChannel(linear: number): number {
  const value = Math.max(0, Math.min(1, linear));
  const encoded = value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055;
  return Math.round(encoded * 255);
}

/**
 * The image as a PNG, for a human to look at.
 *
 * Inspection only, never a committed artefact: the golden is a hash, and a binary image beside it
 * would be a second source of truth nobody can diff. (The versioned livery PNGs are assets, not
 * evidence: their bytes are asserted against a fresh generation, not against a picture a human
 * approved.) The pixels are encoded to sRGB because that is what a viewer expects; the buffer the
 * golden hashes stays linear.
 */
export function shadedPng(image: ShadedImage): Buffer {
  const canvas = createCanvas(image.width, image.height, GREY);
  for (let offset = 0; offset < image.coverage.length; offset += 1) {
    if (image.coverage[offset] !== 1) {
      continue;
    }
    const pixel = offset * 3;
    setPixel(canvas, offset % image.width, Math.floor(offset / image.width), [
      encodeChannel(image.rgb[pixel] as number),
      encodeChannel(image.rgb[pixel + 1] as number),
      encodeChannel(image.rgb[pixel + 2] as number),
    ]);
  }
  return encodePng(canvas);
}
