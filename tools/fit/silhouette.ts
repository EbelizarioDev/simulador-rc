/**
 * A silhouette of the built model, with no GPU and no dependency.
 *
 * The comparison needs the shape the renderer actually draws — not the numbers in
 * `airframeDimensions`, which a test could agree with while the mesh is wrong. So the assembled
 * airframe is built exactly as the viewer builds it (`buildAirframe`), every triangle of the parts
 * that make up the airframe's structure is transformed by its own world matrix, projected
 * orthographically onto one of the drawing's two planes, and filled into a bit mask.
 *
 * Three decisions are written down here because they change what the numbers mean:
 *
 * - **The projection is the drawing's frame, not the model's.** The model's `+x` is forward and
 *   its origin is the CG; the drawing's stations are measured aft of the spinner tip. Every vertex
 *   is therefore mapped to `x = noseX - vertex.x` (metres aft of the nose), `y` up from the
 *   thrust line and `z` out from the centreline, which are the units `pa18-reference.json` is in.
 *   A comparison in two different origins would be a comparison of nothing.
 * - **What is in the silhouette, and what is not.** Wheels, gear legs, the propeller and the
 *   external hardware (pitot, antenna, exhaust) are outside: the reference extracts the hull's
 *   top and belly lines, the fin and rudder outline and the two planforms, and a strut that sticks
 *   out below the belly is a strut the drawing's belly line does not include. The parts that are
 *   in are listed in `SILHOUETTE_GROUPS` and reported in the fit report, so the overlay's legend
 *   and the JSON say the same thing.
 * - **The mask rasterises the mesh, not its bounding boxes.** Each triangle is filled by its own
 *   edge functions, one pixel per millimetre, so a station's top line is the mesh's top line to a
 *   millimetre and a half-open triangle cannot make a part vanish.
 */

import type { BufferGeometry } from 'three';

import type { Aircraft } from '../../src/core/aircraft';
import { airframeDimensions, type AirframeDimensions } from '../../src/render/geometry';
import { buildAirframe, type AirframeModel } from '../../src/render/airframe';

/** The drawing's frame: metres aft of the nose, up from the thrust line, out from the centreline. */
export interface ReferencePoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * The part families the silhouette is built from, named by the mesh names `buildAirframe` gives.
 *
 * A family is a *structure* the reference has a curve for: the hull (top and belly lines), the fin
 * and rudder (one outline), the wing (its planform) and the tailplane (its planform). The struts
 * are in the top line because they are above the belly and inside the drawing's side silhouette.
 */
export const SILHOUETTE_GROUPS = {
  hull: ['fuselage', 'fuselageStripe', 'canopy', 'canopyFrame', 'cabin'],
  wing: ['wing', 'aileronLeft', 'aileronRight', 'flapLeft', 'flapRight'],
  tailplane: ['tailplane', 'elevator'],
  fin: ['fin', 'rudder'],
  structure: ['wingStruts'],
} as const;

/** Which families make up one silhouette: the hull alone, the whole airframe, and so on. */
export type SilhouetteShape = 'airframe' | 'hull' | 'fin' | 'wing' | 'tailplane';

export const SILHOUETTE_SHAPES: Readonly<Record<SilhouetteShape, readonly (keyof typeof SILHOUETTE_GROUPS)[]>> = {
  // The top line is the airframe's own uppermost structure: the hull, but also the wing where it
  // stands above the cabin and the fin where it rises off the tail.
  airframe: ['hull', 'wing', 'tailplane', 'fin', 'structure'],
  // The belly is the hull's: a wing or a fin cannot be the bottom of the fuselage.
  hull: ['hull'],
  fin: ['fin'],
  wing: ['wing'],
  tailplane: ['tailplane'],
};

/** A one-bit raster in the drawing's frame. */
export interface Mask {
  readonly width: number;
  readonly height: number;
  /** Pixels per metre, the same in both axes: an orthographic projection has one scale. */
  readonly pxPerMetre: number;
  /** World `x` at the left edge of column 0, metres aft of the nose. */
  readonly minX: number;
  /** World `x` at the right edge of the last column. */
  readonly maxX: number;
  /** World `y` (or `z`) at the bottom edge of the last row. */
  readonly minY: number;
  /** World `y` (or `z`) at the top edge of row 0. */
  readonly maxY: number;
  readonly data: Uint8Array;
  /** Whether the pixel at a world point is inside the silhouette. */
  covers(x: number, y: number): boolean;
  /** The highest inside pixel of a column, in world units, or `null` for an empty column. */
  topAt(x: number): number | null;
  /** The lowest inside pixel of a column, in world units, or `null` for an empty column. */
  bottomAt(x: number): number | null;
  /**
   * The largest `|y|` of a covered pixel in a column: the silhouette's **half width**.
   *
   * On a plan mask the vertical axis is `z`, the span out from the centreline, so this is how far the
   * mesh reaches either side of it at a station — which is what the drawing's plan-view outline
   * measures and the side views cannot see. It is the read the hull's width is compared with.
   */
  halfWidthAt(x: number): number | null;
  /** The forward-most inside pixel of a row (smallest `x`), or `null` for an empty row. */
  leadingAt(y: number): number | null;
  /** The aft-most inside pixel of a row (largest `x`), or `null` for an empty row. */
  trailingAt(y: number): number | null;
}

export interface SilhouetteOptions {
  /** Pixels per metre of the mask. One pixel is one millimetre at the default. */
  readonly pxPerMetre?: number;
}

export interface ModelSilhouettes {
  readonly dimensions: AirframeDimensions;
  /** The built model, for the report: what was projected, and how many triangles. */
  readonly triangleCount: number;
  readonly side: Readonly<Record<SilhouetteShape, Mask>>;
  readonly plan: Readonly<Record<SilhouetteShape, Mask>>;
}

/** The mask's pixel size, in device pixels per metre. One millimetre per pixel. */
export const DEFAULT_PX_PER_METRE = 1000;

function trianglesOf(geometry: BufferGeometry): number[] {
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const out: number[] = [];
  if (index === null) {
    for (let vertex = 0; vertex < position.count; vertex += 1) {
      out.push(position.getX(vertex), position.getY(vertex), position.getZ(vertex));
    }
    return out;
  }
  for (let vertex = 0; vertex < index.count; vertex += 1) {
    const at = index.getX(vertex);
    out.push(position.getX(at), position.getY(at), position.getZ(at));
  }
  return out;
}

/** Project the assembled model's named parts into the drawing's frame, one triangle list. */
function projectParts(
  model: AirframeModel,
  names: ReadonlySet<string>,
  noseX: number,
): { triangles: number[][]; triangleCount: number } {
  model.group.updateMatrixWorld(true);
  const triangles: number[][] = [];
  let triangleCount = 0;
  model.group.traverse((object) => {
    const mesh = object as unknown as {
      readonly isMesh?: boolean;
      readonly name: string;
      readonly geometry?: BufferGeometry;
      readonly matrixWorld: { elements: readonly number[] };
    };
    if (mesh.isMesh !== true || mesh.geometry === undefined || !names.has(mesh.name)) {
      return;
    }
    const flat = trianglesOf(mesh.geometry);
    const m = mesh.matrixWorld.elements;
    // One entry per **triangle**: nine numbers, three transformed corners.
    for (let vertex = 0; vertex + 8 < flat.length; vertex += 9) {
      const corners: number[] = [];
      for (let corner = 0; corner < 9; corner += 3) {
        const x = flat[vertex + corner] as number;
        const y = flat[vertex + corner + 1] as number;
        const z = flat[vertex + corner + 2] as number;
        corners.push(
          (m[0] as number) * x + (m[4] as number) * y + (m[8] as number) * z + (m[12] as number),
          (m[1] as number) * x + (m[5] as number) * y + (m[9] as number) * z + (m[13] as number),
          (m[2] as number) * x + (m[6] as number) * y + (m[10] as number) * z + (m[14] as number),
        );
      }
      triangles.push(corners);
    }
    triangleCount += Math.floor(flat.length / 9);
  });
  return { triangles, triangleCount };
}

/** The world box of a triangle soup in one plane's coordinates. */
function boundsOf(
  triangles: readonly (readonly number[])[],
  plane: 'side' | 'plan',
): Bounds {
  const pick = (point: readonly number[]): { x: number; y: number } =>
    plane === 'side'
      ? { x: point[0] as number, y: point[1] as number }
      : { x: point[0] as number, y: point[2] as number };
  const bounds: Bounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
  for (const triangle of triangles) {
    for (let corner = 0; corner < 9; corner += 3) {
      const point = pick([
        triangle[corner] as number,
        triangle[corner + 1] as number,
        triangle[corner + 2] as number,
      ]);
      if (point.x < bounds.minX) bounds.minX = point.x;
      if (point.x > bounds.maxX) bounds.maxX = point.x;
      if (point.y < bounds.minY) bounds.minY = point.y;
      if (point.y > bounds.maxY) bounds.maxY = point.y;
    }
  }
  return bounds;
}

/**
 * A mask over a rectangle of the drawing's frame, with its reads bound to **its own** pixels.
 *
 * One factory, because a mask returned by `union` must answer `topAt` and friends from the union's
 * data. The first version spread the left operand and replaced `data`, leaving the reads closed over
 * the left operand's pixels: `airframe.topAt` silently returned the *hull's* line, so the wing that
 * stands above the cabin and the fin that rises off the tail were never in the top line the
 * comparison measured. That is a defect in the instrument, not a shape.
 *
 * Exported because the shaded rasteriser (`shade.ts`) fills a mask of its own, and a picture and a
 * silhouette read through two different `topAt`s would be two different measurements.
 */
export function maskFrom(frame: {
  readonly width: number;
  readonly height: number;
  readonly pxPerMetre: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly data: Uint8Array;
}): Mask {
  const { width, height, pxPerMetre, minX, maxX, minY, maxY, data } = frame;
  const columnAt = (x: number): number => Math.round((x - minX) * pxPerMetre - 0.5);
  const rowAt = (y: number): number => Math.round((maxY - y) * pxPerMetre - 0.5);

  return {
    width,
    height,
    pxPerMetre,
    minX,
    maxX,
    minY,
    maxY,
    data,
    covers(x: number, y: number): boolean {
      const column = columnAt(x);
      const row = rowAt(y);
      if (column < 0 || row < 0 || column >= width || row >= height) {
        return false;
      }
      return data[row * width + column] === 1;
    },
    topAt(x: number): number | null {
      const column = columnAt(x);
      if (column < 0 || column >= width) {
        return null;
      }
      for (let row = 0; row < height; row += 1) {
        if (data[row * width + column] === 1) {
          return maxY - (row + 0.5) / pxPerMetre;
        }
      }
      return null;
    },
    bottomAt(x: number): number | null {
      const column = columnAt(x);
      if (column < 0 || column >= width) {
        return null;
      }
      for (let row = height - 1; row >= 0; row -= 1) {
        if (data[row * width + column] === 1) {
          return maxY - (row + 0.5) / pxPerMetre;
        }
      }
      return null;
    },
    halfWidthAt(x: number): number | null {
      const column = columnAt(x);
      if (column < 0 || column >= width) {
        return null;
      }
      let widest: number | null = null;
      for (let row = 0; row < height; row += 1) {
        if (data[row * width + column] !== 1) {
          continue;
        }
        const y = Math.abs(maxY - (row + 0.5) / pxPerMetre);
        if (widest === null || y > widest) {
          widest = y;
        }
      }
      return widest;
    },
    leadingAt(y: number): number | null {
      const row = rowAt(y);
      if (row < 0 || row >= height) {
        return null;
      }
      for (let column = 0; column < width; column += 1) {
        if (data[row * width + column] === 1) {
          return minX + (column + 0.5) / pxPerMetre;
        }
      }
      return null;
    },
    trailingAt(y: number): number | null {
      const row = rowAt(y);
      if (row < 0 || row >= height) {
        return null;
      }
      for (let column = width - 1; column >= 0; column -= 1) {
        if (data[row * width + column] === 1) {
          return minX + (column + 0.5) / pxPerMetre;
        }
      }
      return null;
    },
  };
}

/** Rasterise a triangle soup into a mask of `plane`-projected points. */
function rasterise(
  triangles: readonly (readonly number[])[],
  plane: 'side' | 'plan',
  pxPerMetre: number,
  frame: Bounds,
): Mask {
  // side: (x_aft, y). plan: (x_aft, z). `x` is the common axis.
  const pick = (point: readonly number[]): { x: number; y: number } =>
    plane === 'side'
      ? { x: point[0] as number, y: point[1] as number }
      : { x: point[0] as number, y: point[2] as number };

  const pad = 1 / pxPerMetre;
  const minX = frame.minX - pad;
  const maxX = frame.maxX + pad;
  const minY = frame.minY - pad;
  const maxY = frame.maxY + pad;
  if (!Number.isFinite(minX)) {
    throw new Error('silhouette: no triangles to rasterise');
  }
  const width = Math.max(1, Math.ceil((maxX - minX) * pxPerMetre));
  const height = Math.max(1, Math.ceil((maxY - minY) * pxPerMetre));
  const data = new Uint8Array(width * height);

  const columnOf = (x: number): number => (x - minX) * pxPerMetre;
  const rowOf = (y: number): number => (maxY - y) * pxPerMetre;

  for (const triangle of triangles) {
    const a = pick([triangle[0] as number, triangle[1] as number, triangle[2] as number]);
    const b = pick([triangle[3] as number, triangle[4] as number, triangle[5] as number]);
    const c = pick([triangle[6] as number, triangle[7] as number, triangle[8] as number]);
    const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    if (Math.abs(area) < 1e-12) {
      continue;
    }
    const firstColumn = Math.max(0, Math.floor(columnOf(Math.min(a.x, b.x, c.x))));
    const lastColumn = Math.min(width - 1, Math.ceil(columnOf(Math.max(a.x, b.x, c.x))));
    const firstRow = Math.max(0, Math.floor(rowOf(Math.max(a.y, b.y, c.y))));
    const lastRow = Math.min(height - 1, Math.ceil(rowOf(Math.min(a.y, b.y, c.y))));
    for (let row = firstRow; row <= lastRow; row += 1) {
      const y = maxY - (row + 0.5) / pxPerMetre;
      for (let column = firstColumn; column <= lastColumn; column += 1) {
        const x = minX + (column + 0.5) / pxPerMetre;
        // Half-open edge tests, so a shared edge is filled by exactly one triangle.
        const w0 = ((b.x - x) * (c.y - y) - (b.y - y) * (c.x - x)) / area;
        const w1 = ((c.x - x) * (a.y - y) - (c.y - y) * (a.x - x)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 >= 0 && w1 >= 0 && w2 >= 0) {
          data[row * width + column] = 1;
        }
      }
    }
  }

  return maskFrom({
    width,
    height,
    pxPerMetre,
    minX,
    maxX: minX + width / pxPerMetre,
    minY,
    maxY,
    data,
  });
}

export interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** Union of masks: the same frame is required, because two frames cannot be added. */
function union(a: Mask, b: Mask): Mask {
  if (a.width !== b.width || a.height !== b.height || a.minX !== b.minX || a.maxY !== b.maxY) {
    throw new Error('silhouette: masks in different frames cannot be combined');
  }
  const data = new Uint8Array(a.data.length);
  for (let index = 0; index < data.length; index += 1) {
    data[index] = a.data[index] === 1 || b.data[index] === 1 ? 1 : 0;
  }
  return maskFrom({ ...a, data });
}

/** The silhouette of every structure the reference has a curve for, in both views. */
export function buildSilhouettes(
  aircraft: Aircraft,
  options: SilhouetteOptions = {},
): ModelSilhouettes {
  const pxPerMetre = options.pxPerMetre ?? DEFAULT_PX_PER_METRE;
  const dimensions = airframeDimensions(aircraft);
  const model = buildAirframe(aircraft);
  const noseX = dimensions.noseX;

  const families = Object.keys(SILHOUETTE_GROUPS) as (keyof typeof SILHOUETTE_GROUPS)[];
  const sideFamily = new Map<string, Mask>();
  const planFamily = new Map<string, Mask>();
  const framed = new Map<string, number[][]>();
  let triangleCount = 0;

  for (const family of families) {
    const names = new Set(SILHOUETTE_GROUPS[family]);
    const projected = projectParts(model, names, noseX);
    triangleCount += projected.triangleCount;
    if (projected.triangles.length === 0) {
      continue;
    }
    // Project into the drawing's frame before rasterising: x aft of the nose, y up, z out.
    framed.set(
      family,
      projected.triangles.map((triangle) => {
        const mapped = new Array<number>(9);
        for (let corner = 0; corner < 9; corner += 3) {
          mapped[corner] = noseX - (triangle[corner] as number);
          mapped[corner + 1] = triangle[corner + 1] as number;
          mapped[corner + 2] = triangle[corner + 2] as number;
        }
        return mapped;
      }),
    );
  }

  // **One frame per projection for every family.** Masks are unioned — the top line is the hull's
  // and the wing's and the fin's at once — so two families rasterised into two frames could not be
  // combined at all. The frame is the whole airframe's box, which also means a mask's origin is the
  // same number for every structure and a station read from one is a station in the other.
  const allTriangles = [...framed.values()].flat();
  const sideFrame = boundsOf(allTriangles, 'side');
  const planFrame = boundsOf(allTriangles, 'plan');
  for (const [family, triangles] of framed) {
    sideFamily.set(family, rasterise(triangles, 'side', pxPerMetre, sideFrame));
    planFamily.set(family, rasterise(triangles, 'plan', pxPerMetre, planFrame));
  }

  const combine = (source: Map<string, Mask>, shape: SilhouetteShape): Mask => {
    let mask: Mask | undefined;
    for (const family of SILHOUETTE_SHAPES[shape]) {
      const one = source.get(family);
      if (one === undefined) {
        continue;
      }
      mask = mask === undefined ? one : union(mask, one);
    }
    if (mask === undefined) {
      throw new Error(`silhouette: "${shape}" has no parts to project`);
    }
    return mask;
  };

  const shapes = Object.keys(SILHOUETTE_SHAPES) as SilhouetteShape[];
  const side = {} as Record<SilhouetteShape, Mask>;
  const plan = {} as Record<SilhouetteShape, Mask>;
  for (const shape of shapes) {
    side[shape] = combine(sideFamily, shape);
    plan[shape] = combine(planFamily, shape);
  }

  return { dimensions, triangleCount, side, plan };
}

/** The width of a mask's silhouette along the spanwise axis, in metres. */
export function maskSpan(mask: Mask): { min: number; max: number; span: number } {
  let min = Infinity;
  let max = -Infinity;
  for (let row = 0; row < mask.height; row += 1) {
    for (let column = 0; column < mask.width; column += 1) {
      if (mask.data[row * mask.width + column] !== 1) {
        continue;
      }
      const y = mask.maxY - (row + 0.5) / mask.pxPerMetre;
      if (y < min) min = y;
      if (y > max) max = y;
    }
  }
  return { min, max, span: max - min };
}

/** The extent of a mask along the longitudinal axis, in metres. */
export function maskLength(mask: Mask): { min: number; max: number; length: number } {
  let min = Infinity;
  let max = -Infinity;
  for (let row = 0; row < mask.height; row += 1) {
    for (let column = 0; column < mask.width; column += 1) {
      if (mask.data[row * mask.width + column] !== 1) {
        continue;
      }
      const x = mask.minX + (column + 0.5) / mask.pxPerMetre;
      if (x < min) min = x;
      if (x > max) max = x;
    }
  }
  return { min, max, length: max - min };
}
