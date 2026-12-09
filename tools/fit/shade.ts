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

import {
  Color,
  Matrix3,
  Matrix4,
  PerspectiveCamera,
  SRGBColorSpace,
  Vector3,
  type BufferGeometry,
  type Texture,
} from 'three';

import type { Aircraft } from '../../src/core/aircraft';
import { buildAirframe, type AirframeModel } from '../../src/render/airframe';
import { CAMERA_FAR_M, CAMERA_FIELD_OF_VIEW_DEGREES, CAMERA_NEAR_M } from '../../src/render/cameras';
import {
  FILL_IRRADIANCE,
  FOG_FAR_M,
  FOG_NEAR_M,
  PASTURE_BASE_COLOR,
  SKY_COLOR,
  SUN_COLOUR_HEX,
  SUN_INTENSITY,
  SUN_OFFSET,
  environmentFacing,
  encodeSrgb,
  toneMap,
  type LinearRgb,
} from '../../src/render/world';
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

/**
 * The pilot view's frame: 1920 x 1080, the picture the owner actually looks at.
 *
 * `L7` drew it at 640 x 480 and found the model covering 22 and 6 pixels at 30 m — a
 * whole wing row either happens to be sampled or it does not, which is not a picture
 * a legibility condition can be read off. The frame is declared here because the
 * numbers S2 is judged by are numbers of *this* frame.
 */
export const PILOT_VIEW_WIDTH_PX = 1920;
export const PILOT_VIEW_HEIGHT_PX = 1080;

/**
 * The pilot view's supersample factor, declared: `n` means `n x n` sub-pixel samples a
 * pixel, averaged. Two is 4 samples a pixel — enough that a 30 m silhouette stops
 * depending on which rows happen to be sampled, without turning a 2 MP frame into a
 * 33 MP one.
 */
export const PILOT_SUPERSAMPLE = 2;

/**
 * The pilot's eye height above the ground, metres: a standing adult's.
 *
 * `T1` drew this view from the model's **own** cockpit eye — `cockpitEye`, 0.10 m above the ground on
 * the Ranger — and `L11` records what that costs: from a tenth of a metre the ground plane is
 * edge-on, so the model's own shadow is a band 0.08 px tall and the half of S2's sentence that names
 * "su propia sombra" cannot be measured at all. A pilot looking at his model from 30 m is a person
 * standing beside the strip, not a camera inside the canopy, so the eye is a person's: 1.6 m above
 * the ground, 30 m aft of the model along the thrust line, looking at it. The station is declared
 * here because every number S2 is judged by is a number of *this* viewpoint.
 */
export const PILOT_EYE_HEIGHT_M = 1.6;

/**
 * The pilot station's azimuth off the model's thrust line, degrees.
 *
 * A pilot does not stand on the centreline: the field's own stations are beside the strip
 * (`pilotStations` in `world.ts`), and the sun comes from the model's `+z` side, so a camera dead aft
 * would photograph the aircraft's shadowed side — a silhouette against grass, which is exactly the
 * picture the owner says he cannot read a difference in. Twenty-five degrees puts the rear and one
 * flank in view, with the flank the sun lights, at the same 30 m. It is declared here, and
 * `tests/presentation.test.ts` also holds the *dead-aft, backlit* reading to the same floor, so the
 * station cannot be chosen to flatter the model.
 */
export const PILOT_STATION_AZIMUTH_DEG = 25;

/**
 * A part drawn at or below this opacity is not drawn at all.
 *
 * The rasteriser is opaque: it has a z-buffer and no blending, so a 12 %-opaque
 * propeller disc would be a grey slab in front of the propeller — a picture of
 * something the eye does not see. Above this the part is drawn as if opaque, which is
 * right for the canopy's 97 %.
 */
export const TRANSPARENT_SKIP_OPACITY = 0.5;

/**
 * The sun and the fill, imported from the world.
 *
 * `T5` moved both into `src/render/world.ts` — the sun's colour and intensity, and the environment's
 * fill as `FILL_IRRADIANCE` — so the instrument and the viewer shade with one set of lights and not
 * with a mirrored pair of literals that can drift. A picture whose light did not match the viewer's
 * would be a measurement of a model nobody sees.
 */
const SUN_COLOUR = new Color(SUN_COLOUR_HEX);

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
  /**
   * The material's metalness, from the mesh's own `MeshStandardMaterial`.
   *
   * A metal does not scatter light: it reflects the environment. `L6` recorded that the hubs, the
   * legs and the hardware "read as flat grey-black because there is nothing to reflect", and a
   * rasteriser that ignored `metalness` would keep measuring that grey-black however good the scene's
   * environment became.
   */
  readonly metalness: number;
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
 * view has no such frame, so it rasterises in image pixels with the top row first, and its pixel
 * centres carry the sub-pixel offset of the sample being drawn.
 */
interface Raster {
  readonly width: number;
  readonly height: number;
  /** The raster coordinate of a column's left edge, or a row's top edge, in this space's units. */
  readonly columnOf: (x: number) => number;
  readonly rowOf: (y: number) => number;
  /** The raster coordinate of a pixel's centre, displaced by the current sub-pixel sample. */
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

/** The buffers one frame is drawn into, before the sub-samples are averaged. */
interface Target {
  readonly width: number;
  readonly height: number;
  /** Linear light: the radiance the surface reflects, before any tone mapping. */
  readonly rgb: Float32Array;
  /** The picture as displayed: the tone curve and the sRGB encode, three per pixel. */
  readonly display: Float32Array;
  /** Metres along the view axis; `Infinity` where nothing has been drawn. */
  readonly depth: Float32Array;
  /** `1` where a triangle was drawn, so a coverage count is a sum. */
  readonly coverage: Uint8Array;
}

export interface ShadeOptions {
  /** Pixels per metre of the two orthographic views. One pixel per millimetre at the default. */
  readonly pxPerMetre?: number;
  /** How far the pilot view looks, metres. */
  readonly distanceM?: number;
  /** The pilot view's image size, pixels. */
  readonly widthPx?: number;
  readonly heightPx?: number;
  /** The pilot station's azimuth off the thrust line, degrees. Defaults to the declared station. */
  readonly azimuthDeg?: number;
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
  /**
   * The same pixels **as displayed**: `toneMap` then `encodeSrgb`, exactly the curve the renderer
   * writes its frame through, three floats per pixel in 0..1. This is the buffer a screenshot of the
   * browser would carry (to 8 bits), which is why the legibility statistics are taken from it.
   */
  readonly display: Float32Array;
  /** Metres along the view axis, smaller is nearer; `Infinity` where no model triangle was drawn. */
  readonly depth: Float32Array;
  /** `1` where the model covers at least half of a pixel, in image order, so a count is a sum. */
  readonly coverage: Uint8Array;
  /**
   * How much of each pixel the model covers, 0..1: `1 / supersample²` a sub-sample. The fractional
   * reading is what makes the 30 m number stable — at that distance a single sample per pixel either
   * catches a wing row or misses it.
   */
  readonly fractionalCoverage: Float32Array;
  /** Pilot view only: the share of each pixel the ground plane fills. */
  readonly ground?: Float32Array;
  /** Pilot view only: the share of each pixel the model's own shadow covers. */
  readonly shadow?: Float32Array;
  /**
   * Pilot view only: the field **without the model** — the ground, its shadow and the sky at the same
   * pixels. The model's own shadow is a sub-pixel band at 30 m, so S2's "distinguido de su propia
   * sombra" is read by comparing the model's pixels with the same pixels of this buffer.
   */
  readonly fieldDisplay?: Float32Array;
  /** Sub-samples a pixel: `1` for the two orthographic views, `n x n` for the pilot view. */
  readonly supersample: number;
  /** True when the view draws a background — grass, sky and shadow — rather than bare pixels. */
  readonly background: boolean;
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
  /** Triangles submitted to the rasteriser. */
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

/** The material fields the shading needs: the base colour, its tint, its map and its response. */
interface ModelMaterial {
  readonly color?: Color;
  readonly vertexColors?: boolean;
  readonly map?: Texture | null;
  readonly metalness?: number;
  readonly opacity?: number;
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
 * Every triangle of the airframe the instrument draws, with its world transform applied.
 *
 * The traversal is `silhouette.ts`'s: the group's matrices are updated once, each mesh is looked up by
 * the name `buildAirframe` gave it, and each corner is transformed by that mesh's own `matrixWorld`
 * by hand (no `Vector3`, no allocation per vertex). The extras are what a picture needs and a mask
 * does not — the normal, turned by the same transform's normal matrix, the albedo, the material's
 * colour times the geometry's per-vertex `color` where the material reads it, the `uv` the material's
 * `map` is sampled through, and the `metalness` the environment reflects in.
 *
 * A part whose material is almost transparent is not drawn at all: the rasteriser is opaque, and a
 * 12 % propeller disc painted over the propeller would be a picture of something the eye does not see.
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
    const material = materialOf(mesh);
    if ((material?.opacity ?? 1) < TRANSPARENT_SKIP_OPACITY) {
      return;
    }
    const geometry = mesh.geometry;
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    const colour = geometry.getAttribute('color');
    const uv = geometry.getAttribute('uv');
    const index = geometry.getIndex();
    const base = material?.color;
    const tinted = material?.vertexColors === true && colour !== undefined;
    const map = mapPixelsOf(material?.map);
    const metalness = Math.min(1, Math.max(0, material?.metalness ?? 0));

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
        metalness,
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

/**
 * A raster in image pixels, with the top row first and the sub-pixel sample's offset applied.
 *
 * `offsetX`/`offsetY` are in pixels and inside [0, 1): sample (0.25, 0.25) of a 2x2 grid is the
 * pixel's top-left quarter. Shifting the *centre* is what makes a supersampled pass a sub-pixel
 * sample of the same frame instead of a second frame — the projection is untouched and only the
 * place the sample is taken from moves.
 */
function pixelRaster(
  width: number,
  height: number,
  offsetX = 0.5,
  offsetY = 0.5,
): Raster {
  return {
    width,
    height,
    columnOf: (x) => x,
    rowOf: (y) => y,
    centreX: (column) => column + offsetX,
    centreY: (row) => row + offsetY,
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
 * The world-space offset from the eye to a point on the far plane: a ray **before** it is
 * normalised. The sky test needs only the sign of its `y`, and the ground path divides by the length
 * once, so normalising here would take a square root for every pixel of sky for nothing.
 */
interface Ray {
  x: number;
  y: number;
  z: number;
}

/** The pilot camera: its projection, the ray each sample looks along, and where the eye is. */
interface PilotCamera {
  readonly placement: Placement;
  /**
   * The world-space offset to the far plane through a raster sample, at the eye.
   *
   * **Not normalised**: `drawBackground` needs a unit direction only for the pixels that land on the
   * ground, and dividing only ever by a positive length leaves the sign of `y` — which is the whole
   * of the sky test — unchanged.
   */
  readonly rayOffset: (column: number, row: number, out: Ray) => void;
  readonly eye: { readonly x: number; readonly y: number; readonly z: number };
  /** The camera's viewing axis, unit: what the fog is measured along. */
  readonly forward: { readonly x: number; readonly y: number; readonly z: number };
}

/**
 * The perspective view from the pilot's station: a standing pilot, `distanceM` aft of the model.
 *
 * The camera is at `PILOT_EYE_HEIGHT_M` above the ground the model stands on, aimed at the model's
 * centre, at the viewer's own field of view, and the raster carries the sub-pixel offset of the
 * sample being drawn. `T1` placed it at the model's own cockpit eye; `L11` records why that station
 * cannot measure S2's shadow clause and what this one measures instead.
 */
function pilotCamera(
  bounds: ModelBounds,
  distanceM: number,
  width: number,
  height: number,
  azimuthDeg: number,
  offsetX = 0.5,
  offsetY = 0.5,
): PilotCamera {
  const camera = new PerspectiveCamera(
    CAMERA_FIELD_OF_VIEW_DEGREES,
    width / height,
    CAMERA_NEAR_M,
    CAMERA_FAR_M,
  );
  // The station: `distanceM` aft of the model's centre and `azimuthDeg` across it, a standing
  // pilot's eye above the ground the model stands on, aimed at the model.
  const azimuth = (azimuthDeg * Math.PI) / 180;
  camera.position.set(
    bounds.centreX - distanceM * Math.cos(azimuth),
    bounds.groundY + PILOT_EYE_HEIGHT_M,
    distanceM * Math.sin(azimuth),
  );
  camera.lookAt(bounds.centreX, bounds.centreY, 0);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
  const viewProjection = new Matrix4().multiplyMatrices(
    camera.projectionMatrix,
    camera.matrixWorldInverse,
  );
  const inverse = viewProjection.clone().invert();
  const e = viewProjection.elements;
  const inv = inverse.elements;
  const position = { x: camera.position.x, y: camera.position.y, z: camera.position.z };
  const direction = camera.getWorldDirection(new Vector3());

  const placement: Placement = {
    raster: pixelRaster(width, height, offsetX, offsetY),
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

  return {
    placement,
    eye: position,
    forward: { x: direction.x, y: direction.y, z: direction.z },
    rayOffset: (column, row, out) => {
      // The pixel's own centre, with this sample's offset, in normalised device coordinates.
      const ndcX = ((column + offsetX) / width) * 2 - 1;
      const ndcY = 1 - ((row + offsetY) / height) * 2;
      // A point on the far plane, unprojected through the inverse of the view-projection: the ray is
      // that point minus the eye, which is exact for a perspective camera and needs no far distance.
      const w =
        (inv[3] as number) * ndcX + (inv[7] as number) * ndcY + (inv[11] as number) + (inv[15] as number);
      const x =
        ((inv[0] as number) * ndcX + (inv[4] as number) * ndcY + (inv[8] as number) + (inv[12] as number)) / w;
      const y =
        ((inv[1] as number) * ndcX + (inv[5] as number) * ndcY + (inv[9] as number) + (inv[13] as number)) / w;
      const z =
        ((inv[2] as number) * ndcX + (inv[6] as number) * ndcY + (inv[10] as number) + (inv[14] as number)) / w;
      out.x = x - position.x;
      out.y = y - position.y;
      out.z = z - position.z;
    },
  };
}

/** The scene's clear colour in linear light: what the sky is, and what the fog fades into. */
const SKY_LINEAR: LinearRgb = ((): LinearRgb => {
  const colour = new Color(SKY_COLOR);
  return { r: colour.r, g: colour.g, b: colour.b };
})();

/** The clear colour as displayed: three writes the background without the tone curve. */
const SKY_DISPLAY: LinearRgb = {
  r: encodeSrgb(SKY_LINEAR.r),
  g: encodeSrgb(SKY_LINEAR.g),
  b: encodeSrgb(SKY_LINEAR.b),
};

/** The grass the field is drawn with, as linear albedo: the strip's own base tone. */
const GRASS_ALBEDO: LinearRgb = ((): LinearRgb => {
  const colour = new Color(PASTURE_BASE_COLOR);
  return { r: colour.r, g: colour.g, b: colour.b };
})();

/** The model's own box, in its rest frame: the ground it stands on and the point the pilot looks at. */
interface ModelBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly centreX: number;
  readonly centreY: number;
  /** The lowest point of the model: the ground plane the field is drawn on. */
  readonly groundY: number;
}

/**
 * The box of the triangles actually submitted, so the field's ground plane is the model's own lowest
 * point and the aircraft stands on it instead of being cut by it.
 *
 * The airframe is built in its rest frame with the CG at the origin and the tyres 133 mm below it
 * (the Ranger), so `y = 0` is the thrust line and not the ground: a field drawn at `y = 0` would cut
 * the wheels off at the axles. The ground is therefore derived from the mesh, and the shadow is
 * projected onto the same plane the tyres touch.
 */
function modelBounds(triangles: readonly ShadeTriangle[]): ModelBounds {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const triangle of triangles) {
    for (const corner of triangle.corners) {
      minX = Math.min(minX, corner.x);
      maxX = Math.max(maxX, corner.x);
      minY = Math.min(minY, corner.y);
      maxY = Math.max(maxY, corner.y);
    }
  }
  return {
    minX,
    maxX,
    centreX: (minX + maxX) / 2,
    centreY: (minY + maxY) / 2,
    groundY: minY,
  };
}

/**
 * Where a point `y` metres above the ground casts its shadow, as the ground offset to subtract.
 *
 * One directional sun means the offset is linear in height: `y / SUN_DIRECTION.y` metres along the
 * light, which is `SUN_DIRECTION.x / SUN_DIRECTION.y` metres to the side per metre up.
 */
const SUN_SHADOW_OFFSET = {
  x: SUN_DIRECTION.x / SUN_DIRECTION.y,
  z: SUN_DIRECTION.z / SUN_DIRECTION.y,
} as const;

/** three's `Fog`, which is applied *after* the display transform, so fog mixes displayed colours. */
function fogFactor(depth: number): number {
  if (!(FOG_FAR_M > FOG_NEAR_M)) {
    return 0;
  }
  const t = Math.min(1, Math.max(0, (depth - FOG_NEAR_M) / (FOG_FAR_M - FOG_NEAR_M)));
  return t * t * (3 - 2 * t);
}

/** Scratch for `shadeSurface`: two triples, reused per pixel so the inner loop allocates nothing. */
const fillIrradiance: LinearRgb = { r: 0, g: 0, b: 0 };
const facingRadiance: LinearRgb = { r: 0, g: 0, b: 0 };

/**
 * The radiance one surface point reflects, in linear light.
 *
 * The diffuse term is three's own Lambert response: `albedo / pi` times the irradiance, where the
 * irradiance is the sun's Lambert term plus `FILL_IRRADIANCE` — the scene's ambient and its
 * environment, published as one sum by `world.ts`. The specular term is the one `T5` adds: a metal
 * reflects the environment instead of scattering it, so its share of the albedo is multiplied by the
 * radiance of the hemisphere the surface faces. That is a declared approximation of a reflection ray,
 * and it is what turns a hub's `metalness` from grey-black into a surface with a sky side and a
 * ground side. A dielectric's own specular is not modelled: it is small on a matte foam airframe and
 * inventing it would be a number nothing measures.
 */
function shadeSurface(
  albedoR: number,
  albedoG: number,
  albedoB: number,
  metalness: number,
  nx: number,
  ny: number,
  nz: number,
  out: LinearRgb,
): void {
  const lambert = Math.max(
    0,
    nx * SUN_DIRECTION.x + ny * SUN_DIRECTION.y + nz * SUN_DIRECTION.z,
  );
  const sun = SUN_INTENSITY * lambert;
  fillIrradiance.r = FILL_IRRADIANCE.r + SUN_COLOUR.r * sun;
  fillIrradiance.g = FILL_IRRADIANCE.g + SUN_COLOUR.g * sun;
  fillIrradiance.b = FILL_IRRADIANCE.b + SUN_COLOUR.b * sun;
  const diffuse = (1 - metalness) * INV_PI;
  environmentFacing(ny, facingRadiance);
  out.r = albedoR * (diffuse * fillIrradiance.r + metalness * facingRadiance.r);
  out.g = albedoG * (diffuse * fillIrradiance.g + metalness * facingRadiance.g);
  out.b = albedoB * (diffuse * fillIrradiance.b + metalness * facingRadiance.b);
}

/** Scratch for `writeDisplay`, and the tone-mapped value between the two curves. */
const toned: LinearRgb = { r: 0, g: 0, b: 0 };
const displayed: LinearRgb = { r: 0, g: 0, b: 0 };

/**
 * The displayed value of a radiance: the viewer's tone curve, the sRGB encode, and — in the pilot
 * view — the fog, in the order three applies them.
 *
 * `fog_fragment` runs *after* `tonemapping_fragment` and `colorspace_fragment`, so three mixes the
 * fog colour with the already-displayed pixel. Writing the order down here is what keeps the
 * instrument's horizon fading into the same sky the browser clears to instead of into a tone-mapped
 * version of it.
 */
function writeDisplay(
  r: number,
  g: number,
  b: number,
  fogDepth: number | undefined,
  out: LinearRgb,
): void {
  toneMap(r, g, b, toned);
  let dr = encodeSrgb(toned.r);
  let dg = encodeSrgb(toned.g);
  let db = encodeSrgb(toned.b);
  if (fogDepth !== undefined) {
    const fog = fogFactor(fogDepth);
    dr += (SKY_DISPLAY.r - dr) * fog;
    dg += (SKY_DISPLAY.g - dg) * fog;
    db += (SKY_DISPLAY.b - db) * fog;
  }
  out.r = dr;
  out.g = dg;
  out.b = db;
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
 * Fill a target from the triangles, in the view's raster space.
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
  target: Target,
  fogged: boolean,
): void {
  const { raster, perspective, project } = placement;
  const { width, height, rgb, display, depth, coverage } = target;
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
        shadeSurface(albedoR, albedoG, albedoB, triangle.metalness, nx, ny, nz, toned);
        // `toned` is scratch reused by `writeDisplay`, so it is read before it is overwritten: the
        // radiance goes into the linear buffer here and the display curve writes its own triple.
        const radianceR = toned.r;
        const radianceG = toned.g;
        const radianceB = toned.b;
        rgb[pixel] = radianceR;
        rgb[pixel + 1] = radianceG;
        rgb[pixel + 2] = radianceB;
        writeDisplay(radianceR, radianceG, radianceB, fogged ? here : undefined, displayed);
        display[pixel] = displayed.r;
        display[pixel + 1] = displayed.g;
        display[pixel + 2] = displayed.b;
      }
    }
  }
}

/**
 * Draw the model's own shadow onto the ground plane, in the view's raster space.
 *
 * One directional sun means a point's shadow is where the ray through it meets `y = 0`, so each
 * triangle is projected along the sun onto the ground and filled there — no shadow map, no depth
 * buffer, no bias. This is the picture's shadow, not the renderer's: the browser's is a 2 048-texel
 * PCF map whose own bias keeps it attached to the wing (`world.ts`), and both exist because S2 asks
 * the model to be distinguishable from its own shadow.
 */
function drawShadow(
  triangles: readonly ShadeTriangle[],
  placement: Placement,
  shadow: Uint8Array,
  groundY: number,
): void {
  const { raster, project } = placement;
  const { width, height } = raster;
  const projected: [Projected, Projected, Projected] = [
    { x: 0, y: 0, depth: 0, invW: 1, behind: false },
    { x: 0, y: 0, depth: 0, invW: 1, behind: false },
    { x: 0, y: 0, depth: 0, invW: 1, behind: false },
  ];
  const groundPoints: [number, number, number][] = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (const triangle of triangles) {
    let behind = false;
    for (let one = 0; one < 3; one += 1) {
      const corner = triangle.corners[one] as Corner;
      // A point at the ground casts its shadow under itself; a point below it cannot cast one, and
      // clamping keeps a wheel that touches `y = 0` from falling out of the picture.
      const up = Math.max(0, corner.y - groundY);
      const point = groundPoints[one] as [number, number, number];
      point[0] = corner.x - SUN_SHADOW_OFFSET.x * up;
      point[1] = groundY;
      point[2] = corner.z - SUN_SHADOW_OFFSET.z * up;
      const out = projected[one] as Projected;
      project(point[0], point[1], point[2], out);
      behind = behind || out.behind;
    }
    if (behind) {
      continue;
    }
    const a = projected[0];
    const b = projected[1];
    const c = projected[2];
    const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    if (!(Math.abs(area) > raster.areaFloor)) {
      continue;
    }
    const invArea = 1 / area;
    const firstColumn = Math.max(0, Math.floor(raster.columnOf(Math.min(a.x, b.x, c.x))));
    const lastColumn = Math.min(width - 1, Math.ceil(raster.columnOf(Math.max(a.x, b.x, c.x))));
    const firstRow = Math.max(0, Math.floor(raster.rowOf(Math.max(a.y, b.y, c.y))));
    const lastRow = Math.min(height - 1, Math.ceil(raster.rowOf(Math.min(a.y, b.y, c.y))));
    for (let row = firstRow; row <= lastRow; row += 1) {
      const py = raster.centreY(row);
      for (let column = firstColumn; column <= lastColumn; column += 1) {
        const px = raster.centreX(column);
        const w0 = ((b.x - px) * (c.y - py) - (b.y - py) * (c.x - px)) * invArea;
        const w1 = ((c.x - px) * (a.y - py) - (c.y - py) * (a.x - px)) * invArea;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) {
          continue;
        }
        shadow[row * width + column] = 1;
      }
    }
  }
}

/**
 * The radiance of the field's own ground under one sun term: the grass albedo times the irradiance.
 *
 * `sun` is the whole difference between the two states the ground has — the sun's Lambert term on a
 * horizontal surface, or `0` where the model's own shadow falls on it — so this is `writeDisplay`'s
 * input written once per state instead of once per pixel.
 */
function grassRadiance(sun: number, out: LinearRgb): LinearRgb {
  out.r = GRASS_ALBEDO.r * (FILL_IRRADIANCE.r + SUN_COLOUR.r * sun) * INV_PI;
  out.g = GRASS_ALBEDO.g * (FILL_IRRADIANCE.g + SUN_COLOUR.g * sun) * INV_PI;
  out.b = GRASS_ALBEDO.b * (FILL_IRRADIANCE.b + SUN_COLOUR.b * sun) * INV_PI;
  return out;
}

/**
 * The displayed value of a radiance **before the fog**: `writeDisplay`'s first half.
 *
 * The field's ground carries two radiances in the whole 2 MP frame, so the tone curve and the sRGB
 * encode are evaluated twice instead of 8.3 million times. The arithmetic is not simplified — it is
 * the same two calls on the same value — and the per-pixel fog mix that follows is `writeDisplay`'s
 * own last three lines, so the buffer is the arithmetic it always was.
 */
function displayBaseOf(radiance: LinearRgb, out: LinearRgb): LinearRgb {
  toneMap(radiance.r, radiance.g, radiance.b, toned);
  out.r = encodeSrgb(toned.r);
  out.g = encodeSrgb(toned.g);
  out.b = encodeSrgb(toned.b);
  return out;
}

/**
 * Draw the field behind the model: the grass under a sky, with the model's shadow on it.
 *
 * The pilot view is the picture S2's condition is written about — "the model can be told apart from
 * its own shadow and from the grass" — so the model has to be drawn *in* the field and not on a bare
 * buffer. The background is the same world the browser has, from `world.ts`'s own constants: the
 * grass albedo, the sun's Lambert term on a horizontal surface, the fill, the clear colour above the
 * horizon and the fog fade into it. A pixel the ray misses the ground on is sky; a pixel whose ground
 * point is inside the shadow is lit by the fill alone, which is what makes the shadow a measurement
 * and not a painted patch.
 */
function drawBackground(
  camera: PilotCamera,
  shadow: Uint8Array,
  target: Target,
  groundY: number,
): void {
  const { width, height } = camera.placement.raster;
  const { rgb, display, depth } = target;
  const ray: Ray = { x: 0, y: 0, z: 0 };
  const litSun = SUN_INTENSITY * SUN_DIRECTION.y;
  // The ground has exactly two radiances — lit by the sun plus the fill, or inside the model's own
  // shadow and lit by the fill alone — and the display base of each is computed once, above.
  const litRadiance = grassRadiance(litSun, { r: 0, g: 0, b: 0 });
  const shadowRadiance = grassRadiance(0, { r: 0, g: 0, b: 0 });
  const litBase = displayBaseOf(litRadiance, { r: 0, g: 0, b: 0 });
  const shadowBase = displayBaseOf(shadowRadiance, { r: 0, g: 0, b: 0 });

  /** Sky: the clear colour, which three writes without the tone curve. */
  const writeSky = (pixel: number): void => {
    rgb[pixel] = SKY_LINEAR.r;
    rgb[pixel + 1] = SKY_LINEAR.g;
    rgb[pixel + 2] = SKY_LINEAR.b;
    display[pixel] = SKY_DISPLAY.r;
    display[pixel + 1] = SKY_DISPLAY.g;
    display[pixel + 2] = SKY_DISPLAY.b;
  };

  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      const offset = row * width + column;
      const pixel = offset * 3;
      camera.rayOffset(column, row, ray);
      // `!(ray.y < -1e-6)` on the unit direction is the sky test, and normalising divides by a
      // positive length: a ray whose unnormalised `y` is non-negative points up, so it is sky
      // without the square root. Only a downward ray is normalised, and only one within 1e-6 of the
      // horizon of it can still come back as sky.
      if (ray.y >= 0) {
        writeSky(pixel);
        continue;
      }
      const length = Math.hypot(ray.x, ray.y, ray.z);
      ray.x /= length;
      ray.y /= length;
      ray.z /= length;
      if (!(ray.y < -1e-6)) {
        writeSky(pixel);
        continue;
      }
      const along = (groundY - camera.eye.y) / ray.y;
      const depthAlong =
        along * (ray.x * camera.forward.x + ray.y * camera.forward.y + ray.z * camera.forward.z);
      const shaded = shadow[offset] === 1;
      const radiance = shaded ? shadowRadiance : litRadiance;
      const base = shaded ? shadowBase : litBase;
      rgb[pixel] = radiance.r;
      rgb[pixel + 1] = radiance.g;
      rgb[pixel + 2] = radiance.b;
      const fog = fogFactor(depthAlong);
      if (fog === 0) {
        display[pixel] = base.r;
        display[pixel + 1] = base.g;
        display[pixel + 2] = base.b;
      } else {
        // `writeDisplay`'s fog, in display space and after the encode, exactly as `fog_fragment`
        // runs after `tonemapping_fragment` in three.
        display[pixel] = base.r + (SKY_DISPLAY.r - base.r) * fog;
        display[pixel + 1] = base.g + (SKY_DISPLAY.g - base.g) * fog;
        display[pixel + 2] = base.b + (SKY_DISPLAY.b - base.b) * fog;
      }
      // The ground is behind the model, but its depth has to be in the buffer: a pixel of grass that
      // is nearer than a triangle of the model must not be painted over by it.
      depth[offset] = depthAlong;
    }
  }
}

/**
 * Draw one view of one aircraft.
 *
 * Deterministic by construction: the triangle order is the model's own traversal order, the light and
 * the fill are module constants (imported from the world where they are derived), and no step reads a
 * clock, a random number or the environment. The same aircraft and view are therefore the same bytes,
 * which is what lets `quality.ts` publish a hash.
 *
 * **The pilot view is a frame, not a sample.** It is drawn at `PILOT_VIEW_WIDTH_PX x
 * PILOT_VIEW_HEIGHT_PX` with `PILOT_SUPERSAMPLE²` sub-pixel samples a pixel, each a full pass of the
 * field and the whole model, then averaged. That is what turns S2's "at 30 m the model can be told
 * apart" from a coin toss into a number: at that distance the silhouette is thinner than a pixel and
 * a single sample either catches a wing row or misses it.
 *
 * **This draws; `shade` below is the reading.** `shadeFrame` is the raster itself — always a fresh
 * render, byte-identical for the same input — and `shade` is the memoised façade every caller in
 * `quality.ts` and in the tests goes through.
 */
export function shadeFrame(aircraft: Aircraft, view: ShadeView, options: ShadeOptions = {}): ShadedImage {
  const model = buildAirframe(aircraft);
  const pilot = view === 'pilot';
  const selected = airframeParts();

  // The pilot view draws **every mounted part**, which is the difference between a picture of the
  // silhouette and a picture of the model as flown: `L7` recorded that the gear, the wheels and the
  // propeller were outside it, and S2's condition is about the aeroplane, not about its outline.
  const names = new Set<string>();
  const silhouette = new Set<string>();
  if (pilot) {
    model.group.traverse((object) => {
      const mesh = object as unknown as ModelMesh;
      if (mesh.isMesh === true) {
        names.add(mesh.name);
        silhouette.add(mesh.name);
      }
    });
  } else {
    for (const name of selected.names) {
      names.add(name);
    }
    for (const name of selected.silhouette) {
      silhouette.add(name);
    }
  }
  const { triangles, parts } = collectTriangles(model, names, silhouette);

  let width: number;
  let height: number;
  let supersample: number;
  let mask: Mask | undefined;
  let bounds: ModelBounds | undefined;
  let placementFor: (sampleX: number, sampleY: number) => { placement: Placement; camera?: PilotCamera };

  if (pilot) {
    width = options.widthPx ?? PILOT_VIEW_WIDTH_PX;
    height = options.heightPx ?? PILOT_VIEW_HEIGHT_PX;
    supersample = PILOT_SUPERSAMPLE;
    const distanceM = options.distanceM ?? DEFAULT_PILOT_DISTANCE_M;
    const azimuthDeg = options.azimuthDeg ?? PILOT_STATION_AZIMUTH_DEG;
    bounds = modelBounds(triangles);
    const station = bounds;
    placementFor = (sampleX, sampleY) => {
      const camera = pilotCamera(
        station,
        distanceM,
        width,
        height,
        azimuthDeg,
        (sampleX + 0.5) / supersample,
        (sampleY + 0.5) / supersample,
      );
      return { placement: camera.placement, camera };
    };
  } else {
    // The frame is the mask's own, taken from the silhouette instrument rather than recomputed: two
    // frame derivations are two chances to disagree about where a millimetre of the drawing starts.
    const silhouettes = buildSilhouettes(aircraft, {
      pxPerMetre: options.pxPerMetre ?? DEFAULT_PX_PER_METRE,
    });
    mask = silhouettes[view].airframe;
    width = mask.width;
    height = mask.height;
    supersample = 1;
    const fixed = drawingPlacement(mask, view, model.dimensions.noseX);
    placementFor = () => ({ placement: fixed });
  }

  const pixels = width * height;
  const rgb = new Float32Array(pixels * 3);
  const display = new Float32Array(pixels * 3);
  const depth = new Float32Array(pixels).fill(Infinity);
  const fractionalCoverage = new Float32Array(pixels);
  const groundSum = pilot ? new Float32Array(pixels) : undefined;
  const shadowSum = pilot ? new Float32Array(pixels) : undefined;
  // The field **without the model**: the same pixels, ground and shadow, and no aircraft on them. It
  // is what makes "the model against its own shadow" a measurement instead of a claim — the shadow
  // under an aircraft 30 m away is a sub-pixel band, so the reading is taken on the same pixels with
  // the model removed rather than on whatever shadow pixels happen to be visible beside it.
  const fieldDisplay = pilot ? new Float32Array(pixels * 3) : undefined;

  const samples = supersample * supersample;
  // The per-sample buffers are allocated once and reused: a 1920 x 1080 frame is 2 MP a sample, and
  // four throwaway copies of it would be a third of a gigabyte.
  const passRgb = new Float32Array(pixels * 3);
  const passDisplay = new Float32Array(pixels * 3);
  const passDepth = new Float32Array(pixels);
  const passCoverage = new Uint8Array(pixels);
  const passGround = pilot ? new Uint8Array(pixels) : undefined;
  const passShadow = pilot ? new Uint8Array(pixels) : undefined;
  const passField = pilot ? new Float32Array(pixels * 3) : undefined;

  for (let sampleY = 0; sampleY < supersample; sampleY += 1) {
    for (let sampleX = 0; sampleX < supersample; sampleX += 1) {
      // The pilot pass writes every pixel of `passRgb` and `passDisplay` — the field is drawn before
      // the model, over the whole frame — so those two need no clearing there; the two orthographic
      // views are a single pass into arrays that were allocated at zero. The depth, the coverage, the
      // ground and the shadow are masks that are *added to*, so each is cleared on every sample.
      if (!pilot) {
        passRgb.fill(0);
        passDisplay.fill(0);
      }
      passDepth.fill(Infinity);
      passCoverage.fill(0);
      passGround?.fill(0);
      passShadow?.fill(0);
      const { placement, camera } = placementFor(sampleX, sampleY);
      if (
        camera !== undefined &&
        bounds !== undefined &&
        passGround !== undefined &&
        passShadow !== undefined &&
        passField !== undefined
      ) {
        // The shadow first: the ground's own shade depends on whether the point is in it.
        drawShadow(triangles, placement, passShadow, bounds.groundY);
        const background: Target = {
          width,
          height,
          rgb: passRgb,
          display: passDisplay,
          depth: passDepth,
          coverage: passCoverage,
        };
        drawBackground(camera, passShadow, background, bounds.groundY);
        for (let offset = 0; offset < pixels; offset += 1) {
          if (passDepth[offset] !== Infinity) {
            passGround[offset] = 1;
          }
        }
        // The field as it is before the aircraft is drawn on it: the picture of the ground, its own
        // shadow included, at exactly the pixels the model is about to cover.
        passField.set(passDisplay);
      }
      const target: Target = {
        width,
        height,
        rgb: passRgb,
        display: passDisplay,
        depth: passDepth,
        coverage: passCoverage,
      };
      fill(triangles, placement, target, pilot);

      for (let offset = 0; offset < pixels; offset += 1) {
        const pixel = offset * 3;
        rgb[pixel] = (rgb[pixel] as number) + (passRgb[pixel] as number);
        rgb[pixel + 1] = (rgb[pixel + 1] as number) + (passRgb[pixel + 1] as number);
        rgb[pixel + 2] = (rgb[pixel + 2] as number) + (passRgb[pixel + 2] as number);
        display[pixel] = (display[pixel] as number) + (passDisplay[pixel] as number);
        display[pixel + 1] = (display[pixel + 1] as number) + (passDisplay[pixel + 1] as number);
        display[pixel + 2] = (display[pixel + 2] as number) + (passDisplay[pixel + 2] as number);
        fractionalCoverage[offset] =
          (fractionalCoverage[offset] as number) + (passCoverage[offset] as number);
        if (passCoverage[offset] === 1 && (passDepth[offset] as number) < (depth[offset] as number)) {
          // The depth reported is the **model's**, so 30 m means 30 m and not the grass at the bottom
          // of the frame, which is nearer to the camera than the aeroplane is.
          depth[offset] = passDepth[offset] as number;
        }
        if (groundSum !== undefined && passGround !== undefined) {
          groundSum[offset] = (groundSum[offset] as number) + (passGround[offset] as number);
        }
        if (shadowSum !== undefined && passShadow !== undefined) {
          shadowSum[offset] = (shadowSum[offset] as number) + (passShadow[offset] as number);
        }
        if (fieldDisplay !== undefined && passField !== undefined) {
          fieldDisplay[pixel] = (fieldDisplay[pixel] as number) + (passField[pixel] as number);
          fieldDisplay[pixel + 1] = (fieldDisplay[pixel + 1] as number) + (passField[pixel + 1] as number);
          fieldDisplay[pixel + 2] = (fieldDisplay[pixel + 2] as number) + (passField[pixel + 2] as number);
        }
      }
    }
  }

  const coverage = new Uint8Array(pixels);
  const inverseSamples = 1 / samples;
  for (let offset = 0; offset < pixels; offset += 1) {
    const pixel = offset * 3;
    rgb[pixel] = (rgb[pixel] as number) * inverseSamples;
    rgb[pixel + 1] = (rgb[pixel + 1] as number) * inverseSamples;
    rgb[pixel + 2] = (rgb[pixel + 2] as number) * inverseSamples;
    display[pixel] = (display[pixel] as number) * inverseSamples;
    display[pixel + 1] = (display[pixel + 1] as number) * inverseSamples;
    display[pixel + 2] = (display[pixel + 2] as number) * inverseSamples;
    const fractional = (fractionalCoverage[offset] as number) * inverseSamples;
    fractionalCoverage[offset] = fractional;
    coverage[offset] = fractional >= 0.5 ? 1 : 0;
    if (groundSum !== undefined) {
      groundSum[offset] = (groundSum[offset] as number) * inverseSamples;
    }
    if (shadowSum !== undefined) {
      shadowSum[offset] = (shadowSum[offset] as number) * inverseSamples;
    }
    if (fieldDisplay !== undefined) {
      fieldDisplay[pixel] = (fieldDisplay[pixel] as number) * inverseSamples;
      fieldDisplay[pixel + 1] = (fieldDisplay[pixel + 1] as number) * inverseSamples;
      fieldDisplay[pixel + 2] = (fieldDisplay[pixel + 2] as number) * inverseSamples;
    }
  }

  return {
    aircraft: aircraft.name,
    view,
    width,
    height,
    noseX: model.dimensions.noseX,
    rgb,
    display,
    depth,
    coverage,
    fractionalCoverage,
    ...(groundSum === undefined ? {} : { ground: groundSum }),
    ...(shadowSum === undefined ? {} : { shadow: shadowSum }),
    ...(fieldDisplay === undefined ? {} : { fieldDisplay }),
    supersample,
    background: pilot,
    ...(mask === undefined ? {} : { mask: maskFrom({ ...mask, data: coverage }) }),
    parts,
    triangles: triangles.length,
  };
}

/**
 * The memo's key: **everything in `ShadeOptions` that changes a pixel**, normalised to the value the
 * renderer actually uses.
 *
 * A cache keyed on less than the whole input is a wrong answer waiting for the second caller: `side`
 * and `plan` change with `pxPerMetre` (the drawing frame's own scale, and the mask's), and `pilot`
 * changes with the distance, the station's azimuth and the frame size. The unresolved option is not
 * part of the key — `{}` and `{ distanceM: 30 }` ask for the same picture, so they must find one
 * entry — and the aircraft is not in the string because `shade` keys the table by the aircraft object
 * itself: two airframes are two models, whatever they are named.
 */
export function shadeKey(view: ShadeView, options: ShadeOptions = {}): string {
  return [
    view,
    options.pxPerMetre ?? DEFAULT_PX_PER_METRE,
    options.distanceM ?? DEFAULT_PILOT_DISTANCE_M,
    options.azimuthDeg ?? PILOT_STATION_AZIMUTH_DEG,
    options.widthPx ?? PILOT_VIEW_WIDTH_PX,
    options.heightPx ?? PILOT_VIEW_HEIGHT_PX,
  ].join('|');
}

/**
 * The rendered frames, one per (aircraft, view, options): a `T5` pilot frame is 1920 x 1080 drawn four
 * times per pixel and it is re-read by every assertion about it.
 *
 * The picture is a **pure function of the model and the frame**, so rendering it twice cannot teach a
 * caller anything the first render did not: it only costs 1.3 s a call and, on a loaded machine, the
 * worker's "onTaskUpdate" round trip that turns a passing suite into an unhandled error. Memoising
 * here — at the one level every caller in `quality.ts` and in the tests goes through — is what makes
 * the measurement cheaper without making it weaker: not one threshold, not one pin and not one
 * sub-sample moves.
 *
 * Keyed by the aircraft **object** and by `shadeKey`, so a different model, a different station or a
 * different frame size is a different picture and a miss, and the two defaults that are equal are one
 * entry. The image is returned by reference and shared: a `ShadedImage` is treated as read-only by
 * every reader in this repository, and `shadeFrame` is the way to get an independent copy of the
 * bytes — which is what `tests/presentation.test.ts` compares, byte for byte, so the memo can never
 * hide a nondeterministic render.
 */
const SHADE_MEMO = new WeakMap<Aircraft, Map<string, ShadedImage>>();

/**
 * The picture of one view of one aircraft, rendered once per run and reused.
 *
 * `shadeFrame` draws it; this is the memoised reading every report and every test uses. Determinism
 * is unchanged and unweakened: the same key returns the same bytes because it returns the same
 * buffer, and `shadeFrame` still draws byte-identical bytes from scratch (the test asserts both).
 */
export function shade(aircraft: Aircraft, view: ShadeView, options: ShadeOptions = {}): ShadedImage {
  const key = shadeKey(view, options);
  let frames = SHADE_MEMO.get(aircraft);
  if (frames === undefined) {
    frames = new Map<string, ShadedImage>();
    SHADE_MEMO.set(aircraft, frames);
  }
  const cached = frames.get(key);
  if (cached !== undefined) {
    return cached;
  }
  const image = shadeFrame(aircraft, view, options);
  frames.set(key, image);
  return image;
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

/**
 * The image as a PNG, for a human to look at.
 *
 * Inspection only, never a committed artefact: the golden is a hash, and a binary image beside it
 * would be a second source of truth nobody can diff. (The versioned livery PNGs are assets, not
 * evidence: their bytes are asserted against a fresh generation, not against a picture a human
 * approved.) The pixels written are the **display** buffer, so the file a human opens is the picture
 * the browser shows to 8 bits and not a linear buffer that only looks right after a viewer's own
 * guess at an exposure. Where the view has no background, uncovered pixels stay the canvas grey.
 */
export function shadedPng(image: ShadedImage): Buffer {
  const canvas = createCanvas(image.width, image.height, GREY);
  for (let offset = 0; offset < image.coverage.length; offset += 1) {
    if (image.background === false && image.coverage[offset] !== 1) {
      continue;
    }
    const pixel = offset * 3;
    setPixel(canvas, offset % image.width, Math.floor(offset / image.width), [
      Math.round((image.display[pixel] as number) * 255),
      Math.round((image.display[pixel + 1] as number) * 255),
      Math.round((image.display[pixel + 2] as number) * 255),
    ]);
  }
  return encodePng(canvas);
}
