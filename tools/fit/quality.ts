/**
 * The presentation metrics: facet angle, surface density, UV state, and the image as a hash.
 *
 * `odd/tasks/realism-pass.md` S4 says nothing about appearance is accepted by eye, and this is the
 * half of the instrument that turns the picture from `shade.ts` and the mesh from `geometry.ts` into
 * numbers a test can fail. Four of them, each answering one of the owner's three conditions ("a 2 m
 * del ala no se ve ninguna faceta", "la librea lee como foam pintado", "a 30 m el modelo se
 * distingue"):
 *
 * - **The facet statistic** (`normalAngleStats`). The mesh is a non-indexed triangle soup with a flat
 *   normal per face, so it shades as facets; the number that means "facetado" is the angle between the
 *   normals of edge-adjacent faces. Adjacency is discovered by **welding corners by position** — the
 *   soup has no index to share them — with a tolerance of one micrometre, returned in the report
 *   instead of left implicit. Each face's normal is the mean of its three corner normals: identical
 *   today, because the builder wraps a flat soup, and a smooth-normal round changes it, which is the
 *   point — what the owner sees is the *shading* normal's discontinuity, not a geometric slope.
 * - **Density** (`surfaceStats`): surface area and triangles per square metre, per part and overall.
 *   This is the ceiling T3's subdivision has to stay under and the triangle budget S7 is written
 *   against.
 * - **The UV state** (`uvStats`): whether a `uv` attribute exists at all, what share of the surface
 *   it covers, and the texel density when there is a layout to measure. Today the answer is `false`,
 *   `0` and `null` — the honest state, and the one T4 fixes. A texture size is not invented to fill
 *   the third field.
 * - **The golden** (`shadedGolden`): the sha256 of the raw linear buffer plus sampled statistics, so
 *   "the picture changed" is a different hash and "the picture got darker" is a different mean
 *   luminance. Never a committed PNG.
 *
 * **Both aircraft, one instrument** (S9). Every function takes the airframe it measures, and nothing
 * here names one: the Ranger is signed off first because the owner can compare it against the object
 * in his hand, but the machinery is the same.
 *
 * Areas and angles are measured in each part's **own** frame. Every transform the assembled model
 * applies is rigid — the hinges rotate and the wheels turn — so a triangle's area and the angle
 * between two faces are invariant under them, and measuring before the transform is the same
 * measurement with less arithmetic. Only the rasteriser needs the transforms, and it applies them.
 */

import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, sep } from 'node:path';

import type { BufferGeometry } from 'three';

import type { Aircraft } from '../../src/core/aircraft';
import { buildAirframe } from '../../src/render/airframe';
import { shade, shadedPng, type ShadeOptions, type ShadeView } from './shade';
import type { Mask } from './silhouette';

/**
 * How close two corners have to be, in metres, to be the same vertex when welding a triangle soup.
 *
 * The builders compute a shared corner once and reuse the number, so along a real edge the two copies
 * are bit-identical and this tolerance is a guard rather than a rule. It is deliberately far below
 * any distance the builders place two distinct vertices at — a micrometre against a model 1.1-1.7 m
 * long — so it cannot merge corners that are genuinely different, which would invent adjacency the
 * mesh does not have.
 */
export const NORMAL_WELD_TOLERANCE_M = 1e-6;

/** The angle between edge-adjacent faces, in degrees, over one part or the whole model. */
export interface NormalAngleStats {
  /** Adjacent face pairs measured: an edge shared by exactly two faces is one pair. */
  readonly count: number;
  /** Distinct welded edges the measured triangles share. */
  readonly edges: number;
  /** Triangles skipped: no area, a repeated welded corner, or a normal of no length. */
  readonly degenerate: number;
  readonly meanDeg: number;
  readonly maxDeg: number;
  /** The 95th percentile by nearest rank: the value at or above which 5 % of the pairs sit. */
  readonly p95Deg: number;
}

export interface NormalAngleReport {
  readonly weldToleranceM: number;
  readonly parts: Readonly<Record<string, NormalAngleStats>>;
  readonly overall: NormalAngleStats;
}

export interface PartSurfaceStats {
  readonly triangles: number;
  readonly areaM2: number;
  readonly trianglesPerM2: number;
}

export interface SurfaceReport {
  readonly parts: Readonly<Record<string, PartSurfaceStats>>;
  readonly triangles: number;
  readonly areaM2: number;
  readonly trianglesPerM2: number;
}

/** What a texel density needs to be a number: a layout to measure and a texture size to divide by. */
export interface TexelDensity {
  readonly texelsPerMetre: number;
  readonly textureWidthPx: number;
  readonly textureHeightPx: number;
}

export interface UvStats {
  /** Whether any mounted geometry carries a `uv` attribute at all. */
  readonly has: boolean;
  /** The share of the model's surface area whose geometry carries a UV layout, 0 to 1. */
  readonly areaCoverage: number;
  readonly partsWithUv: readonly string[];
  readonly partsWithoutUv: readonly string[];
  /** `null` until there is a layout and a texture size to divide by — never a number invented. */
  readonly texelDensity: TexelDensity | null;
  /** What the numbers mean, in the words a log entry can carry. */
  readonly note: string;
}

/** One cell of the golden's 3x3 sample grid. */
export interface GoldenRegion {
  readonly row: number;
  readonly column: number;
  /** Mean Rec.709 luminance of the covered pixels in the cell, linear light; `null` if none. */
  readonly meanLuminance: number | null;
  /** The share of the cell's pixels the model covers. */
  readonly coverageFraction: number;
}

/** The picture as a hash and a handful of statistics: JSON-able, and what a test pins. */
export interface ShadedGolden {
  readonly aircraft: string;
  readonly view: ShadeView;
  readonly width: number;
  readonly height: number;
  /** sha256 of the raw linear RGB buffer, over its bytes. */
  readonly sha256: string;
  readonly coveredPixels: number;
  readonly coverageFraction: number;
  /** Mean Rec.709 luminance of the covered pixels, linear light, before any tone mapping. */
  readonly meanLuminance: number;
  readonly regions: readonly GoldenRegion[];
  /** Where an inspection PNG was written, when `PRESENTATION_SHADE_OUT` asked for one. */
  readonly pngPath?: string;
}

/**
 * The environment variable that asks for inspection PNGs, naming a directory under the system temp
 * dir. A path anywhere else is refused: the picture is evidence for a human, never a committed
 * artefact and never a write into the repository.
 */
export const INSPECTION_ENV = 'PRESENTATION_SHADE_OUT';

/** A mounted part: the name `buildAirframe` gave the mesh, and the geometry it draws. */
interface Part {
  readonly name: string;
  readonly geometry: BufferGeometry;
}

/** A mesh as these metrics read it: three's `Mesh`, structurally. */
interface MountedMesh {
  readonly isMesh?: boolean;
  readonly name: string;
  readonly geometry?: BufferGeometry;
}

/** Every mesh the assembled model mounts, in its own traversal order. */
function mountedParts(aircraft: Aircraft): readonly Part[] {
  const model = buildAirframe(aircraft);
  const parts: Part[] = [];
  model.group.traverse((object) => {
    const mesh = object as unknown as MountedMesh;
    if (mesh.isMesh !== true || mesh.geometry === undefined) {
      return;
    }
    parts.push({ name: mesh.name, geometry: mesh.geometry });
  });
  return parts;
}

/** The vertex count of a geometry's soup, whether it is indexed or not. */
function vertexCount(geometry: BufferGeometry): number {
  const index = geometry.getIndex();
  return index === null ? geometry.getAttribute('position').count : index.count;
}

/** The mean, the maximum and the nearest-rank p95 of a set of angles; all zero when empty. */
function angleStats(pool: readonly number[], edges: number, degenerate: number): NormalAngleStats {
  if (pool.length === 0) {
    return { count: 0, edges, degenerate, meanDeg: 0, maxDeg: 0, p95Deg: 0 };
  }
  const sorted = [...pool].sort((a, b) => a - b);
  const total = pool.reduce((sum, value) => sum + value, 0);
  const rank = Math.min(sorted.length - 1, Math.max(0, Math.ceil(0.95 * sorted.length) - 1));
  return {
    count: pool.length,
    edges,
    degenerate,
    meanDeg: total / pool.length,
    maxDeg: sorted[sorted.length - 1] as number,
    p95Deg: sorted[rank] as number,
  };
}

/** A geometry's angles and the two counts its summary needs, measured in one walk. */
interface GeometryAngles {
  readonly angles: readonly number[];
  readonly edges: number;
  readonly degenerate: number;
}

/**
 * The adjacent-face-normal angles of one geometry, in degrees.
 *
 * Triangles are matched to their neighbours through **welded corner ids**, not through positions:
 * two faces are edge-adjacent when they share two welded corners. An edge shared by three or more
 * faces has no single neighbour, so it is counted as an edge and contributes no angle — an invented
 * pair would be an invented facet.
 */
function geometryNormalAngles(geometry: BufferGeometry, tolerance: number): GeometryAngles {
  const position = geometry.getAttribute('position');
  const stored = geometry.getAttribute('normal');
  const index = geometry.getIndex();
  const vertices = vertexCount(geometry);
  const triangles = Math.floor(vertices / 3);
  const vertexAt = (vertex: number): number => (index === null ? vertex : index.getX(vertex));

  // Weld by position: one id per distinct corner, shared by every triangle that uses it.
  const welded = new Int32Array(vertices);
  const ids = new Map<string, number>();
  for (let vertex = 0; vertex < vertices; vertex += 1) {
    const at = vertexAt(vertex);
    const key = `${Math.round(position.getX(at) / tolerance)}:${Math.round(
      position.getY(at) / tolerance,
    )}:${Math.round(position.getZ(at) / tolerance)}`;
    let id = ids.get(key);
    if (id === undefined) {
      id = ids.size;
      ids.set(key, id);
    }
    welded[vertex] = id;
  }

  const corners = new Int32Array(triangles * 3);
  const normals = new Float64Array(triangles * 3);
  const usable = new Uint8Array(triangles);
  let degenerate = 0;

  for (let triangle = 0; triangle < triangles; triangle += 1) {
    const a = welded[triangle * 3] as number;
    const b = welded[triangle * 3 + 1] as number;
    const c = welded[triangle * 3 + 2] as number;
    corners[triangle * 3] = a;
    corners[triangle * 3 + 1] = b;
    corners[triangle * 3 + 2] = c;

    let nx = 0;
    let ny = 0;
    let nz = 0;
    if (stored === undefined) {
      // No stored normals at all: the geometric face normal is the only reading available.
      const ax = position.getX(vertexAt(triangle * 3));
      const ay = position.getY(vertexAt(triangle * 3));
      const az = position.getZ(vertexAt(triangle * 3));
      const ux = position.getX(vertexAt(triangle * 3 + 1)) - ax;
      const uy = position.getY(vertexAt(triangle * 3 + 1)) - ay;
      const uz = position.getZ(vertexAt(triangle * 3 + 1)) - az;
      const vx = position.getX(vertexAt(triangle * 3 + 2)) - ax;
      const vy = position.getY(vertexAt(triangle * 3 + 2)) - ay;
      const vz = position.getZ(vertexAt(triangle * 3 + 2)) - az;
      nx = uy * vz - uz * vy;
      ny = uz * vx - ux * vz;
      nz = ux * vy - uy * vx;
    } else {
      for (let one = 0; one < 3; one += 1) {
        const at = vertexAt(triangle * 3 + one);
        nx += stored.getX(at);
        ny += stored.getY(at);
        nz += stored.getZ(at);
      }
      nx /= 3;
      ny /= 3;
      nz /= 3;
    }
    const length = Math.hypot(nx, ny, nz);
    if (a === b || b === c || a === c || !(length > 1e-12)) {
      degenerate += 1;
      continue;
    }
    usable[triangle] = 1;
    normals[triangle * 3] = nx / length;
    normals[triangle * 3 + 1] = ny / length;
    normals[triangle * 3 + 2] = nz / length;
  }

  // Walk every edge once: the first face that claims it is remembered, the second measures the angle
  // against it, and a third makes the edge non-manifold (marked -1) and stops pairing it.
  const claimed = new Map<number, number>();
  const angles: number[] = [];
  const edgeKey = (u: number, v: number): number =>
    u < v ? u * triangles + v : v * triangles + u;
  for (let triangle = 0; triangle < triangles; triangle += 1) {
    if (usable[triangle] !== 1) {
      continue;
    }
    const a = corners[triangle * 3] as number;
    const b = corners[triangle * 3 + 1] as number;
    const c = corners[triangle * 3 + 2] as number;
    for (const key of [edgeKey(a, b), edgeKey(b, c), edgeKey(c, a)]) {
      const first = claimed.get(key);
      if (first === undefined) {
        claimed.set(key, triangle);
        continue;
      }
      if (first < 0) {
        continue;
      }
      claimed.set(key, -1);
      const dot =
        (normals[first * 3] as number) * (normals[triangle * 3] as number) +
        (normals[first * 3 + 1] as number) * (normals[triangle * 3 + 1] as number) +
        (normals[first * 3 + 2] as number) * (normals[triangle * 3 + 2] as number);
      angles.push((Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI);
    }
  }

  return { angles, edges: claimed.size, degenerate };
}

export interface NormalAngleOptions {
  /** The weld tolerance, metres. Defaults to `NORMAL_WELD_TOLERANCE_M`. */
  readonly weldToleranceM?: number;
}

/**
 * The facet statistic for every part the model mounts, and for the model as a whole.
 *
 * Parts are measured **separately** and then pooled: two parts that happen to touch have no shared
 * welded edge — the fuselage and the canopy are two shells, not one — and welding across meshes would
 * report a facet that is not there. The overall percentile is taken over the pooled pairs, never as
 * an average of per-part percentiles, because averaging percentiles is not averaging angles.
 */
export function normalAngleStats(
  aircraft: Aircraft,
  options: NormalAngleOptions = {},
): NormalAngleReport {
  const tolerance = options.weldToleranceM ?? NORMAL_WELD_TOLERANCE_M;
  const parts: Record<string, NormalAngleStats> = {};
  const pooled: number[] = [];
  let edges = 0;
  let degenerate = 0;

  for (const part of mountedParts(aircraft)) {
    const measured = geometryNormalAngles(part.geometry, tolerance);
    parts[part.name] = angleStats(measured.angles, measured.edges, measured.degenerate);
    pooled.push(...measured.angles);
    edges += measured.edges;
    degenerate += measured.degenerate;
  }

  return {
    weldToleranceM: tolerance,
    parts,
    overall: angleStats(pooled, edges, degenerate),
  };
}

/** The surface area of a triangle soup, in square metres. */
function geometryArea(geometry: BufferGeometry): number {
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const vertices = vertexCount(geometry);
  const vertexAt = (vertex: number): number => (index === null ? vertex : index.getX(vertex));
  let area = 0;
  for (let vertex = 0; vertex + 2 < vertices; vertex += 3) {
    const ax = position.getX(vertexAt(vertex));
    const ay = position.getY(vertexAt(vertex));
    const az = position.getZ(vertexAt(vertex));
    const ux = position.getX(vertexAt(vertex + 1)) - ax;
    const uy = position.getY(vertexAt(vertex + 1)) - ay;
    const uz = position.getZ(vertexAt(vertex + 1)) - az;
    const vx = position.getX(vertexAt(vertex + 2)) - ax;
    const vy = position.getY(vertexAt(vertex + 2)) - ay;
    const vz = position.getZ(vertexAt(vertex + 2)) - az;
    area += 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
  }
  return area;
}

/** Surface area and triangles per square metre, part by part and overall. */
export function surfaceStats(aircraft: Aircraft): SurfaceReport {
  const parts: Record<string, PartSurfaceStats> = {};
  let triangles = 0;
  let area = 0;
  for (const part of mountedParts(aircraft)) {
    const count = Math.floor(vertexCount(part.geometry) / 3);
    const one = geometryArea(part.geometry);
    parts[part.name] = {
      triangles: count,
      areaM2: one,
      trianglesPerM2: one > 0 ? count / one : 0,
    };
    triangles += count;
    area += one;
  }
  return {
    parts,
    triangles,
    areaM2: area,
    trianglesPerM2: area > 0 ? triangles / area : 0,
  };
}

/**
 * The UV state of both aircraft today: a primitive layout on nine parts, no authored one anywhere.
 *
 * The task document's `L6` recorded that "the airframe carries no `uv` attribute, only `color`", and
 * that reading was taken from the tinting helper that only sets `color`. Measured over the assembled
 * model, it is not true of nine parts: three's own primitives bring a `uv` attribute with them — the
 * fin and rudder plates (`ExtrudeGeometry`), the navigation-light lenses (`SphereGeometry`), the tyres
 * (`LatheGeometry`) and the propeller disc (`CircleGeometry`). No material carries a `map`, so none
 * of those layouts is read or authored, and between them they cover a tenth of the model's surface.
 *
 * Both facts are reported instead of one being chosen: `has` is whether the attribute exists at all
 * (it does), `areaCoverage` is the share of the surface it covers (a tenth), and `texelDensity` is
 * `null` because there is no texture size to divide by. A metric that returned `false` here would be
 * reporting the state the document expected rather than the state the mesh is in.
 */
export function uvStats(aircraft: Aircraft): UvStats {
  const withUv: string[] = [];
  const withoutUv: string[] = [];
  let coveredArea = 0;
  let totalArea = 0;
  for (const part of mountedParts(aircraft)) {
    const area = geometryArea(part.geometry);
    totalArea += area;
    if (part.geometry.getAttribute('uv') === undefined) {
      withoutUv.push(part.name);
      continue;
    }
    withUv.push(part.name);
    coveredArea += area;
  }
  const has = withUv.length > 0;
  return {
    has,
    areaCoverage: totalArea > 0 ? coveredArea / totalArea : 0,
    partsWithUv: withUv,
    partsWithoutUv: withoutUv,
    // A texel density is texels per metre on the model: it needs a layout and a texture size, and
    // today the airframe has neither that is authored. `null` is the honest reading, not a zero.
    texelDensity: null,
    note: has
      ? 'the listed parts carry three\'s own primitive uv layout; no material carries a map and no texture size has been assigned, so there is no texel density to report'
      : 'no mounted geometry carries a uv attribute and no material carries a map, so there is no texture size to divide by',
  };
}

/**
 * The intersection-over-union of two masks: the silhouette metric, in one number.
 *
 * The masks must be in the same frame — two different frames cannot be intersected, and comparing
 * them would silently be comparing different rectangles. Both empty counts as agreement (`1`): the
 * two instruments then say the same thing about the same pixels, which is what the number is for.
 */
export function maskIou(a: Mask, b: Mask): number {
  if (
    a.width !== b.width ||
    a.height !== b.height ||
    a.minX !== b.minX ||
    a.maxY !== b.maxY ||
    a.pxPerMetre !== b.pxPerMetre
  ) {
    throw new Error('quality: masks in different frames cannot be intersected');
  }
  let intersection = 0;
  let union = 0;
  for (let index = 0; index < a.data.length; index += 1) {
    const inA = a.data[index] === 1;
    const inB = b.data[index] === 1;
    if (inA && inB) {
      intersection += 1;
    }
    if (inA || inB) {
      union += 1;
    }
  }
  return union === 0 ? 1 : intersection / union;
}

/** Rec.709 luminance of a linear RGB triple. */
function luminance(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Where an inspection PNG may be written, from `PRESENTATION_SHADE_OUT`.
 *
 * The variable names a **directory**; the file inside it is `<aircraft>-<view>.png`. It must be a
 * system temp root — `os.tmpdir()` and the two conventional ones — because this tool's output is
 * evidence for a human, and a binary in the repository would be a second source of truth nobody can
 * diff. All three roots are accepted because a test runner may point `TMPDIR` at a private directory
 * (vitest does) while the human's shell still means `/tmp` when they type `/tmp`.
 */
function inspectionPath(aircraft: string, view: ShadeView): string | undefined {
  const directory = process.env[INSPECTION_ENV];
  if (directory === undefined || directory.length === 0) {
    return undefined;
  }
  const roots = [tmpdir(), '/tmp', '/var/tmp'].map((root) => resolve(root));
  const slug = aircraft.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const target = resolve(directory, `${slug}-${view}.png`);
  if (!roots.some((root) => target.startsWith(root + sep))) {
    throw new Error(
      `quality: ${INSPECTION_ENV} must name a directory under ${roots.join(', ')}; "${directory}" is outside them`,
    );
  }
  return target;
}

/**
 * The golden of one view: the hash of the raw buffer, and the statistics that say what changed.
 *
 * A hash alone can only say "different"; the sampled means say *how* — darker overall, or darker in
 * one region, which is what separates a light that moved from a shape that moved. The signature
 * carries the aircraft because two airframes are measured by the same instrument (S9): a golden that
 * does not say which airframe it belongs to is a number that can be compared against the wrong one.
 */
export function shadedGolden(
  aircraft: Aircraft,
  view: ShadeView,
  options: ShadeOptions = {},
): ShadedGolden {
  const image = shade(aircraft, view, options);
  const bytes = Buffer.from(image.rgb.buffer, image.rgb.byteOffset, image.rgb.byteLength);
  const sha256 = createHash('sha256').update(bytes).digest('hex');

  const cells = 3;
  const cellPixels = new Float64Array(cells * cells);
  const cellCovered = new Float64Array(cells * cells);
  const cellLuminance = new Float64Array(cells * cells);
  let covered = 0;
  let luminanceTotal = 0;
  for (let offset = 0; offset < image.coverage.length; offset += 1) {
    const row = Math.floor(offset / image.width);
    const column = offset % image.width;
    const cell =
      Math.min(cells - 1, Math.floor((row * cells) / image.height)) * cells +
      Math.min(cells - 1, Math.floor((column * cells) / image.width));
    cellPixels[cell] = (cellPixels[cell] as number) + 1;
    if (image.coverage[offset] !== 1) {
      continue;
    }
    const pixel = offset * 3;
    const value = luminance(
      image.rgb[pixel] as number,
      image.rgb[pixel + 1] as number,
      image.rgb[pixel + 2] as number,
    );
    covered += 1;
    luminanceTotal += value;
    cellCovered[cell] = (cellCovered[cell] as number) + 1;
    cellLuminance[cell] = (cellLuminance[cell] as number) + value;
  }

  const regions: GoldenRegion[] = [];
  for (let row = 0; row < cells; row += 1) {
    for (let column = 0; column < cells; column += 1) {
      const cell = row * cells + column;
      const pixels = cellPixels[cell] as number;
      const coveredHere = cellCovered[cell] as number;
      regions.push({
        row,
        column,
        meanLuminance: coveredHere > 0 ? (cellLuminance[cell] as number) / coveredHere : null,
        coverageFraction: pixels > 0 ? coveredHere / pixels : 0,
      });
    }
  }

  const path = inspectionPath(image.aircraft, view);
  if (path !== undefined) {
    writeFileSync(path, shadedPng(image));
  }

  return {
    aircraft: image.aircraft,
    view,
    width: image.width,
    height: image.height,
    sha256,
    coveredPixels: covered,
    coverageFraction: covered / image.coverage.length,
    meanLuminance: covered > 0 ? luminanceTotal / covered : 0,
    regions,
    ...(path === undefined ? {} : { pngPath: path }),
  };
}
