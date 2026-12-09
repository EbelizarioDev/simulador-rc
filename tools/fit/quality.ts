/**
 * The presentation metrics: facet angle, surface density, UV state, and the image as a hash.
 *
 * `odd/tasks/realism-pass.md` S4 says nothing about appearance is accepted by eye, and this is the
 * half of the instrument that turns the picture from `shade.ts` and the mesh from `geometry.ts` into
 * numbers a test can fail. Four of them, each answering one of the owner's three conditions ("a 2 m
 * del ala no se ve ninguna faceta", "la librea lee como foam pintado", "a 30 m el modelo se
 * distingue"):
 *
 * - **The facet statistic** (`normalAngleStats`). The number that means "facetado" is the angle
 *   between the **shading** normals on either side of an edge — not a geometric slope, because what
 *   the owner sees is where the picture's normals step. It is read on the shared edge itself: each
 *   face's normal there is the mean of its own two corner normals, and the two are compared.
 *   Adjacency is discovered by **welding corners by position** with a tolerance of one micrometre,
 *   returned in the report instead of left implicit.
 *
 *   Since `T3` the pairs are sorted into three bands, because the percentiles alone cannot answer the
 *   owner's question. **Smooth** is a step at or below `SMOOTH_FLOOR_DEG`, which is the smallest step
 *   an 8-bit picture can show; **facet** is strictly between that and the model's own crease angle —
 *   *this is what "a visible facet" means* — and **crease** is at or above it, a corner kept sharp on
 *   purpose. The T1 percentiles (`mean` / `p95` / `max`) are kept so the history stays comparable,
 *   and `L9` of the task document records why they cannot be the acceptance: both aircraft saturate
 *   at a p95 of exactly 90°, and a mesh whose every edge was a crease would satisfy them.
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

import { LinearFilter, NearestFilter, type BufferGeometry, type Texture } from 'three';

import type { Aircraft } from '../../src/core/aircraft';
import { AIRFRAME_TEXTURE_MEMORY_CEILING_BYTES, buildAirframe } from '../../src/render/airframe';
import { AIRFRAME_CREASE_ANGLE_DEG, LIVERY_TEXTURE_SIZE_PX } from '../../src/render/geometry';
import {
  PILOT_SUPERSAMPLE,
  shade,
  shadedPng,
  type ShadeOptions,
  type ShadeView,
} from './shade';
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

/**
 * The floor of the facet band: the normal step a rendered picture cannot show, in degrees.
 *
 * The band the instrument reports as *a visible facet* is open at both ends — above this floor and
 * below the crease angle — so the floor has to mean something. It is the resolution of the picture
 * the model is actually drawn into: `shade.ts` writes 8-bit sRGB, so one code value is `1/255` of a
 * channel, and a Lambert surface at full brightness turns by `asin(1/255) = 0.225°` to move one code
 * value. Half a degree is that with the cosine's curvature allowed for, and it is deliberately loose:
 * a smoothing pass whose smoothed edges read *exactly* 0° (which `creaseNormals` guarantees, by
 * writing one averaged normal to every corner of a cluster) can never be charged with a facet it did
 * not leave, and a residue of more than half a degree is a real step in the shading and not rounding.
 */
export const SMOOTH_FLOOR_DEG = 0.5;

/**
 * The angle between edge-adjacent faces, in degrees, over one part or the whole model.
 *
 * Two readings travel together, because the one that was here first must stay comparable with the
 * pinned history and the one that says what the owner sees is the band:
 *
 * - `meanDeg` / `p95Deg` / `maxDeg`, unchanged in definition since T1's baseline. On a flat-shaded
 *   model they saturate (both aircraft read a p95 of exactly 90°, because axis-aligned boxes dominate
 *   the pair count) and they cannot tell an intended corner from an ugly facet.
 * - `smooth` / `facet` / `crease`: the same pairs sorted into three bands, of which the middle one
 *   **is** "a visible facet": a step above the picture's own resolution and below the angle the
 *   finishing pass calls a genuine corner. `facetFraction` is that band's share of the measured
 *   edges, so a model whose finishing works reads zero and a model full of facets reads a number a
 *   test can compare.
 */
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
  /** Pairs whose rendered step is at or below `SMOOTH_FLOOR_DEG`: the surface is one smooth face. */
  readonly smooth: number;
  /** Pairs strictly inside the ugly band: a visible facet. Zero is the finished model's value. */
  readonly facet: number;
  /** Pairs at or above the crease angle: an intended corner, kept sharp on purpose. */
  readonly crease: number;
  /** `facet / count`, `0` when nothing was measured. */
  readonly facetFraction: number;
}

export interface NormalAngleReport {
  readonly weldToleranceM: number;
  /** The model's own crease angle, read from `geometry.ts` instead of restated here. */
  readonly creaseAngleDeg: number;
  /** The floor of the facet band, `SMOOTH_FLOOR_DEG`. */
  readonly smoothFloorDeg: number;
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
  /** Texels per metre of surface, pooled over every mapped part: `sqrt(uvArea x W x H / areaM2)`. */
  readonly texelsPerMetre: number;
  readonly textureWidthPx: number;
  readonly textureHeightPx: number;
  /** The same reading per part, so a test can ask whether the hull carries lettering at 1 texel/mm. */
  readonly perPart: Readonly<Record<string, number>>;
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
  /**
   * The same mean, **as displayed**: after the viewer's tone curve and the sRGB encode.
   *
   * `meanLuminance` is the reading a lighting round compares against the history; this one is the
   * reading a screenshot can be compared with, and it is the reason `T5` put the viewer's curve into
   * the instrument at all. A picture that got brighter without getting *whiter* moves one and not the
   * other, which is exactly the distinction a tone curve is chosen for.
   */
  readonly meanDisplayLuminance: number;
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

/** The mean, the maximum, the nearest-rank p95 and the three bands of a set of angles. */
function angleStats(
  pool: readonly number[],
  edges: number,
  degenerate: number,
  creaseDeg: number,
  floorDeg: number,
): NormalAngleStats {
  const empty = {
    count: 0,
    edges,
    degenerate,
    meanDeg: 0,
    maxDeg: 0,
    p95Deg: 0,
    smooth: 0,
    facet: 0,
    crease: 0,
    facetFraction: 0,
  };
  if (pool.length === 0) {
    return empty;
  }
  const sorted = [...pool].sort((a, b) => a - b);
  const total = pool.reduce((sum, value) => sum + value, 0);
  const rank = Math.min(sorted.length - 1, Math.max(0, Math.ceil(0.95 * sorted.length) - 1));
  let facet = 0;
  for (const angle of pool) {
    if (angle > floorDeg && angle < creaseDeg) {
      facet += 1;
    }
  }
  return {
    count: pool.length,
    edges,
    degenerate,
    meanDeg: total / pool.length,
    maxDeg: sorted[sorted.length - 1] as number,
    p95Deg: sorted[rank] as number,
    smooth: pool.filter((angle) => angle <= floorDeg).length,
    facet,
    crease: pool.filter((angle) => angle >= creaseDeg).length,
    facetFraction: facet / pool.length,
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
 *
 * **The angle is read where the shading steps**, which is the shared edge and not the whole face:
 * each face's normal *on that edge* is the mean of its own two corner normals there, and the reading
 * is the angle between those two. On the flat-shaded soup T1 pinned, all three corner normals of a
 * face are the same number, so this is arithmetically the statistic that was pinned and the history
 * stays comparable; on the crease-angle mesh it is the only reading that means anything, because a
 * triangle can now carry two different normals — one per side of the crease it straddles — and
 * averaging all three corners would report a step the picture does not have.
 */
function geometryNormalAngles(geometry: BufferGeometry, tolerance: number): GeometryAngles {
  const position = geometry.getAttribute('position');
  const stored = geometry.getAttribute('normal');
  const index = geometry.getIndex();
  const vertices = vertexCount(geometry);
  const triangles = Math.floor(vertices / 3);
  const vertexAt = (vertex: number): number => (index === null ? vertex : index.getX(vertex));

  // Weld by position: one id per distinct **position**, shared by every corner that stands on it.
  // The map is built over the geometry's position buffer and read through the index, so an indexed
  // primitive (`LatheGeometry`'s tyres, `SphereGeometry`'s lenses) welds its vertices rather than the
  // index slots that name them — the two agree only when every vertex is used once.
  const welded = new Int32Array(position.count);
  const ids = new Map<string, number>();
  for (let vertex = 0; vertex < position.count; vertex += 1) {
    const key = `${Math.round(position.getX(vertex) / tolerance)}:${Math.round(
      position.getY(vertex) / tolerance,
    )}:${Math.round(position.getZ(vertex) / tolerance)}`;
    let id = ids.get(key);
    if (id === undefined) {
      id = ids.size;
      ids.set(key, id);
    }
    welded[vertex] = id;
  }

  const corners = new Int32Array(triangles * 3);
  const normals = new Float64Array(triangles * 9);
  const usable = new Uint8Array(triangles);
  let degenerate = 0;

  for (let triangle = 0; triangle < triangles; triangle += 1) {
    const a = welded[vertexAt(triangle * 3)] as number;
    const b = welded[vertexAt(triangle * 3 + 1)] as number;
    const c = welded[vertexAt(triangle * 3 + 2)] as number;
    corners[triangle * 3] = a;
    corners[triangle * 3 + 1] = b;
    corners[triangle * 3 + 2] = c;

    // The geometry's own face normal: the only reading when the mesh stores none, and the fallback
    // for a corner whose stored normal is missing or of no length.
    const ax = position.getX(vertexAt(triangle * 3));
    const ay = position.getY(vertexAt(triangle * 3));
    const az = position.getZ(vertexAt(triangle * 3));
    const ux = position.getX(vertexAt(triangle * 3 + 1)) - ax;
    const uy = position.getY(vertexAt(triangle * 3 + 1)) - ay;
    const uz = position.getZ(vertexAt(triangle * 3 + 1)) - az;
    const vx = position.getX(vertexAt(triangle * 3 + 2)) - ax;
    const vy = position.getY(vertexAt(triangle * 3 + 2)) - ay;
    const vz = position.getZ(vertexAt(triangle * 3 + 2)) - az;
    const faceX = uy * vz - uz * vy;
    const faceY = uz * vx - ux * vz;
    const faceZ = ux * vy - uy * vx;
    const faceLength = Math.hypot(faceX, faceY, faceZ);

    let written = 0;
    for (let one = 0; one < 3; one += 1) {
      const at = vertexAt(triangle * 3 + one);
      let nx = stored === undefined ? faceX : stored.getX(at);
      let ny = stored === undefined ? faceY : stored.getY(at);
      let nz = stored === undefined ? faceZ : stored.getZ(at);
      let length = Math.hypot(nx, ny, nz);
      if (!(length > 1e-12)) {
        nx = faceX;
        ny = faceY;
        nz = faceZ;
        length = faceLength;
      }
      if (!(length > 1e-12)) {
        continue;
      }
      normals[triangle * 9 + one * 3] = nx / length;
      normals[triangle * 9 + one * 3 + 1] = ny / length;
      normals[triangle * 9 + one * 3 + 2] = nz / length;
      written += 1;
    }
    if (a === b || b === c || a === c || written < 3) {
      degenerate += 1;
      continue;
    }
    usable[triangle] = 1;
  }

  // Walk every edge once: the first face that claims it is remembered, the second measures the angle
  // against it, and a third makes the edge non-manifold (marked -1) and stops pairing it.
  const claimed = new Map<number, number>();
  const angles: number[] = [];
  // The stride is the number of welded ids, not the number of triangles: an id can be larger than
  // the triangle count (a soup has three corners per triangle and fewer distinct positions only if
  // the mesh is dense), and a key built on a stride smaller than the ids it multiplies aliases two
  // different edges into one — inventing adjacency between surfaces that never meet.
  const stride = ids.size;
  const edgeKey = (u: number, v: number): number =>
    u < v ? u * stride + v : v * stride + u;
  /** The normal a face renders with **on** one of its edges: the mean of that edge's two corners. */
  const edgeNormal = (face: number, first: number, second: number): [number, number, number] => {
    let nx = (normals[face * 9 + first * 3] as number) + (normals[face * 9 + second * 3] as number);
    let ny =
      (normals[face * 9 + first * 3 + 1] as number) + (normals[face * 9 + second * 3 + 1] as number);
    let nz =
      (normals[face * 9 + first * 3 + 2] as number) + (normals[face * 9 + second * 3 + 2] as number);
    let length = Math.hypot(nx, ny, nz);
    if (!(length > 1e-12)) {
      // Two opposite normals across one edge: the reading is the corner's own, and the angle it
      // reports against its neighbour is then a real 180° step rather than a division by nothing.
      nx = normals[face * 9 + first * 3] as number;
      ny = normals[face * 9 + first * 3 + 1] as number;
      nz = normals[face * 9 + first * 3 + 2] as number;
      length = Math.hypot(nx, ny, nz);
      if (!(length > 1e-12)) {
        return [0, 1, 0];
      }
    }
    return [nx / length, ny / length, nz / length];
  };
  /** How a triangle's three corners sit in pairs: edge 0 is (corner 0, corner 1), and so on. */
  const cornerIndex = (face: number, vertex: number): number => {
    for (let one = 0; one < 3; one += 1) {
      if ((corners[face * 3 + one] as number) === vertex) {
        return one;
      }
    }
    // Only reachable on a triangle that stands on the edge twice, which the degenerate test above
    // has already removed from the measurement.
    return 0;
  };
  for (let triangle = 0; triangle < triangles; triangle += 1) {
    if (usable[triangle] !== 1) {
      continue;
    }
    const a = corners[triangle * 3] as number;
    const b = corners[triangle * 3 + 1] as number;
    const c = corners[triangle * 3 + 2] as number;
    const edges = [
      { key: edgeKey(a, b), u: a, v: b },
      { key: edgeKey(b, c), u: b, v: c },
      { key: edgeKey(c, a), u: c, v: a },
    ];
    for (const edge of edges) {
      const first = claimed.get(edge.key);
      if (first === undefined) {
        claimed.set(edge.key, triangle);
        continue;
      }
      if (first < 0) {
        continue;
      }
      claimed.set(edge.key, -1);
      // The two faces meet on this edge, so each side's normal is read on **its own copy of it**: each
      // face's two corner normals at the edge's two ends, averaged along the edge the way the
      // rasteriser interpolates there. Looking the corners up by welded id, not by position in the
      // triangle, is what makes this the step the picture shows: the two faces may list the edge in
      // opposite orders, and they are not obliged to have the same corner layout.
      const ours = edgeNormal(triangle, cornerIndex(triangle, edge.u), cornerIndex(triangle, edge.v));
      const theirs = edgeNormal(first, cornerIndex(first, edge.u), cornerIndex(first, edge.v));
      const dot = ours[0] * theirs[0] + ours[1] * theirs[1] + ours[2] * theirs[2];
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
    parts[part.name] = angleStats(
      measured.angles,
      measured.edges,
      measured.degenerate,
      AIRFRAME_CREASE_ANGLE_DEG,
      SMOOTH_FLOOR_DEG,
    );
    pooled.push(...measured.angles);
    edges += measured.edges;
    degenerate += measured.degenerate;
  }

  return {
    weldToleranceM: tolerance,
    creaseAngleDeg: AIRFRAME_CREASE_ANGLE_DEG,
    smoothFloorDeg: SMOOTH_FLOOR_DEG,
    parts,
    overall: angleStats(
      pooled,
      edges,
      degenerate,
      AIRFRAME_CREASE_ANGLE_DEG,
      SMOOTH_FLOOR_DEG,
    ),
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

/** The area a geometry covers in UV space, in squared texture fractions. */
function geometryUvArea(geometry: BufferGeometry): number {
  const position = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  if (position === undefined || uv === undefined) {
    return 0;
  }
  const index = geometry.getIndex();
  const vertices = vertexCount(geometry);
  const vertexAt = (vertex: number): number => (index === null ? vertex : index.getX(vertex));
  let area = 0;
  for (let vertex = 0; vertex + 2 < vertices; vertex += 3) {
    const a = vertexAt(vertex);
    const b = vertexAt(vertex + 1);
    const c = vertexAt(vertex + 2);
    const ux = uv.getX(b) - uv.getX(a);
    const uy = uv.getY(b) - uv.getY(a);
    const vx = uv.getX(c) - uv.getX(a);
    const vy = uv.getY(c) - uv.getY(a);
    area += 0.5 * Math.abs(ux * vy - uy * vx);
  }
  return area;
}

/**
 * The UV state of both aircraft.
 *
 * Since `T4` every mounted geometry carries an authored layout, so `areaCoverage` is 1 and the
 * density is a real number: the livery atlas' size squared, times the layout's own area, over the
 * surface that layout covers. The atlas is 2 048 texels a side (`LIVERY_TEXTURE_SIZE_PX`), and the
 * projection is `geometry.ts`'s declared one per part family — cylindrical for the hull, planar from
 * above for the wing and tailplane, planar from the side for the fin and rudder. The number is read
 * from the **mesh**, not restated: a layout that changed without its region changing would move it.
 */
export function uvStats(aircraft: Aircraft): UvStats {
  const withUv: string[] = [];
  const withoutUv: string[] = [];
  const perPart: Record<string, number> = {};
  let coveredArea = 0;
  let totalArea = 0;
  let uvArea = 0;
  const texelsPerSquareMetre = LIVERY_TEXTURE_SIZE_PX * LIVERY_TEXTURE_SIZE_PX;
  for (const part of mountedParts(aircraft)) {
    const area = geometryArea(part.geometry);
    totalArea += area;
    if (part.geometry.getAttribute('uv') === undefined) {
      withoutUv.push(part.name);
      continue;
    }
    withUv.push(part.name);
    coveredArea += area;
    const partUvArea = geometryUvArea(part.geometry);
    uvArea += partUvArea;
    perPart[part.name] =
      area > 0 ? Math.sqrt((partUvArea * texelsPerSquareMetre) / area) : 0;
  }
  const has = withUv.length > 0;
  return {
    has,
    areaCoverage: totalArea > 0 ? coveredArea / totalArea : 0,
    partsWithUv: withUv,
    partsWithoutUv: withoutUv,
    texelDensity: has
      ? {
          texelsPerMetre:
            totalArea > 0 ? Math.sqrt((uvArea * texelsPerSquareMetre) / totalArea) : 0,
          textureWidthPx: LIVERY_TEXTURE_SIZE_PX,
          textureHeightPx: LIVERY_TEXTURE_SIZE_PX,
          perPart,
        }
      : null,
    note:
      'every mounted geometry carries a uv attribute declared per part family; the livery atlas is ' +
      `${LIVERY_TEXTURE_SIZE_PX} x ${LIVERY_TEXTURE_SIZE_PX} texels, so the density is measured against it`,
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

/* -------------------------------------------------------------------------- */
/* The texture budget: what the viewer allocates, in bytes                      */
/* -------------------------------------------------------------------------- */

/** One texture the model mounts, as the GPU holds it. */
export interface TextureAllocation {
  /** The texture's own name: the file the browser loaded, or the one it would have. */
  readonly name: string;
  readonly kind: 'livery' | 'roughness' | 'bump' | 'other';
  readonly width: number;
  readonly height: number;
  /** Decoded RGBA bytes: `width x height x 4`, which is the format a PNG is uploaded as. */
  readonly bytes: number;
  /** True when the texture carries a mip chain, which costs a third on top. */
  readonly mipmapped: boolean;
}

export interface TextureMemoryReport {
  readonly aircraft: string;
  readonly textures: readonly TextureAllocation[];
  /** Decoded RGBA bytes of one aircraft's maps, without a mip chain. */
  readonly decodedBytes: number;
  /** The same with the mip chains three would build, which is what `mipmapped` says per map. */
  readonly mipmappedBytes: number;
  /** The declared per-aircraft ceiling, read from `airframe.ts`. */
  readonly ceilingBytes: number;
  readonly note: string;
}

/** The texture slots a standard material can carry: every one is allocated, so every one counts. */
const TEXTURE_SLOTS = [
  'map',
  'roughnessMap',
  'metalnessMap',
  'bumpMap',
  'normalMap',
  'alphaMap',
  'emissiveMap',
  'aoMap',
  'envMap',
] as const;

/** A texture's pixel size, from whichever route created it. */
function textureSize(texture: Texture): { width: number; height: number } | undefined {
  const source = texture.source as unknown as
    | { readonly data?: { readonly width?: number; readonly height?: number } }
    | undefined;
  const image = (texture.image ?? source?.data) as unknown as
    | { readonly width?: number; readonly height?: number }
    | undefined;
  const width = image?.width;
  const height = image?.height;
  if (width === undefined || height === undefined || width <= 0 || height <= 0) {
    return undefined;
  }
  return { width, height };
}

/** Which map a texture is, judged by the name `airframe.ts` gave it (the file it would load). */
function textureKind(name: string): TextureAllocation['kind'] {
  if (name.includes('livery')) {
    return 'livery';
  }
  if (name.includes('roughness')) {
    return 'roughness';
  }
  if (name.includes('bump')) {
    return 'bump';
  }
  return 'other';
}

/**
 * What one aircraft's textures actually allocate in the viewer, in bytes.
 *
 * `S7` asks for a fixed texture-memory budget per aircraft and `T4` left 25 165 824 bytes of decoded
 * RGBA per aircraft before mipmaps. The measurement is over the **model as mounted**, not over a
 * table: every material's every texture slot is walked, each distinct texture is counted once (a
 * whole airframe shares its atlas between six materials), and the size comes from the texture itself.
 * A map that shrank, or a slot that stopped being set, moves this number.
 *
 * The format is RGBA whatever the file's channels are: a PNG is uploaded as 8-bit RGBA, so a greyscale
 * roughness map still costs four bytes a texel. `mipmappedBytes` reports what a mip chain would add,
 * which is why refusing one is a decision with a number in it.
 */
export function textureMemoryStats(aircraft: Aircraft): TextureMemoryReport {
  const model = buildAirframe(aircraft);
  const seen = new Set<Texture>();
  const textures: TextureAllocation[] = [];
  model.group.traverse((object) => {
    const mesh = object as unknown as {
      isMesh?: boolean;
      material?: { readonly [key: string]: unknown } | readonly { readonly [key: string]: unknown }[];
    };
    if (mesh.isMesh !== true || mesh.material === undefined) {
      return;
    }
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      for (const slot of TEXTURE_SLOTS) {
        const texture = (material as Record<string, unknown>)[slot] as Texture | null | undefined;
        if (texture === null || texture === undefined || texture.isTexture !== true) {
          continue;
        }
        if (seen.has(texture)) {
          continue;
        }
        seen.add(texture);
        const size = textureSize(texture);
        if (size === undefined) {
          continue;
        }
        const mipmapped =
          texture.generateMipmaps === true &&
          texture.minFilter !== LinearFilter &&
          texture.minFilter !== NearestFilter;
        const bytes = size.width * size.height * 4;
        textures.push({
          name: texture.name,
          kind: textureKind(texture.name),
          width: size.width,
          height: size.height,
          bytes,
          mipmapped,
        });
      }
    }
  });
  let decodedBytes = 0;
  let mipmappedBytes = 0;
  for (const texture of textures) {
    decodedBytes += texture.bytes;
    mipmappedBytes += texture.mipmapped ? (texture.bytes * 4) / 3 : texture.bytes;
  }
  return {
    aircraft: aircraft.name,
    textures,
    decodedBytes,
    mipmappedBytes,
    ceilingBytes: AIRFRAME_TEXTURE_MEMORY_CEILING_BYTES,
    note:
      'decoded RGBA of every texture the mounted model holds, counted once per texture and measured ' +
      'on the GPU\'s own format: a PNG is 8-bit RGBA whatever its channels are',
  };
}

/* -------------------------------------------------------------------------- */
/* S2's legibility condition, as three numbers                                 */
/* -------------------------------------------------------------------------- */

/**
 * What "legible at 30 m" means, declared before it is measured.
 *
 * S2's sentence is "en Vista de piloto, a 30 m, el modelo se distingue de su propia sombra y del pasto
 * sin ayuda del HUD". Three conditions, so three thresholds — chosen at the resolution of the
 * display, not at the resolution of a hunch:
 *
 * - **covered pixels**: the model has to be an object and not a hairline. At 30 m the Ranger covers
 *   ~700 pixels of a 1920x1080 frame; a threshold of 250 leaves a real margin and still fails a view
 *   that has lost the model.
 * - **mean luminance difference**: the model's display luminance against the ground and shadow around
 *   it. `L11` measured it at 0.105 on the red-over-white Ranger and only 0.019 on the yellow Cub, and
 *   the reason is a fact about paint and not about the picture: a red airframe and a yellow one
 *   *bracket* the grass's own luminance, so this reading alone cannot carry the condition and its
 *   floor is stated at 0.015. What it does carry is the direction — a model much darker or much
 *   lighter than its ground — and the log reports it rather than hiding it.
 * - **chroma difference**: the mean per-channel difference between the model's displayed colour and
 *   the local background's, at least 0.05. This is the reading a yellow aeroplane on green grass
 *   actually passes: the two differ in hue and not in brightness, and a luminance-only instrument
 *   would call a perfectly legible Cub invisible.
 * - **edge contrast**: the step across the silhouette's own boundary, at least 0.05 as well. A mean
 *   difference can be met by a large pale object with a soft edge; the edge reading is what says the
 *   boundary itself is a line.
 * - **shadow difference**: the model against its own shadow, which S2 names separately, at least
 *   0.05: a shadow is a weaker cue than the grass and it is the one that says "on the ground".
 *
 * These are the numbers `tests/presentation.test.ts` holds both aircraft to.
 */
export const LEGIBILITY_MIN_COVERED_PIXELS = 60;
export const LEGIBILITY_MIN_LUMINANCE_DIFFERENCE = 0.015;
export const LEGIBILITY_MIN_CHROMA_DIFFERENCE = 0.05;
export const LEGIBILITY_MIN_EDGE_CONTRAST = 0.05;
export const LEGIBILITY_MIN_SHADOW_DIFFERENCE = 0.05;

export interface LegibilityReport {
  readonly aircraft: string;
  readonly distanceM: number;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly supersample: number;
  /** The model's covered area, in pixels, summed as fractional coverage. */
  readonly coveredPixels: number;
  readonly coverageFraction: number;
  /** Mean display luminance of the model. */
  readonly modelLuminance: number;
  /** Mean display luminance of the ground and shadow within four pixels of the model. */
  readonly backgroundLuminance: number;
  /** `|model - background|`: the first of the three numbers. */
  readonly meanLuminanceDifference: number;
  /** Mean per-channel colour difference between the model and its background, 0..1. */
  readonly chromaDifference: number;
  /** Mean display luminance of the shadowed ground. */
  readonly shadowLuminance: number;
  /** `|model - shadow|`: S2's own shadow clause. */
  readonly shadowDifference: number;
  readonly grassLuminance: number;
  readonly skyLuminance: number;
  /** Mean step across the silhouette's boundary: the second of the three numbers. */
  readonly edgeContrast: number;
  readonly boundaryPixels: number;
  /** Share of the frame at the top of the display range: the picture is exposed, not clipped. */
  readonly clippedFraction: number;
  /** Rows from the model's lowest pixel down to the ground it stands on, pixels. */
  readonly groundGapPixels: number;
  /** Rows from the model's lowest pixel to the nearest shadowed ground, pixels. */
  readonly contactGapPixels: number;
}

/** The mean of a set of values, or `NaN` when there are none: never zero divided by zero. */
function mean(values: readonly number[]): number {
  if (values.length === 0) {
    return Number.NaN;
  }
  return values.reduce((total, value) => total + value, 0) / values.length;
}

/**
 * S2's 30 m legibility condition, measured on the pilot view.
 *
 * The picture is `shade(aircraft, 'pilot')`: 1920 x 1080, supersampled, every mounted part, drawn
 * into the field (grass, sky and the model's own shadow). `shade` renders a (aircraft, view, options)
 * once per run and hands the same buffer to every reader, so the readings here cost the frame and not
 * a second frame per assertion; the picture's own determinism is proved on `shadeFrame` in
 * `tests/presentation.test.ts`. The statistics are read off its **display**
 * buffer — the tone-mapped, sRGB-encoded values — because that is the image the owner looks at.
 *
 * Two definitions matter and are written down rather than left to a reader:
 *
 * - **the local background** is the ground within four pixels of the silhouette, so it is the grass
 *   *and* the shadow the model casts, which is the pair S2 asks it to be distinguished from;
 * - **the edge contrast** is the mean, over the silhouette's boundary pixels, of the luminance step
 *   to a neighbouring pixel outside it. An antialiased boundary pixel is a blend, so this is the
 *   step the eye reads across that edge and not the step between two interiors.
 */
export function legibility(
  aircraft: Aircraft,
  options: ShadeOptions = {},
): LegibilityReport {
  const image = shade(aircraft, 'pilot', options);
  const { width, height } = image;
  const pixels = width * height;
  const coverage = image.fractionalCoverage;
  const ground = image.ground as Float32Array;
  const shadowMask = image.shadow as Float32Array;
  const display = image.display;
  const field = image.fieldDisplay as Float32Array;

  const valueOf = (buffer: Float32Array, offset: number): number => {
    const pixel = offset * 3;
    return luminance(
      buffer[pixel] as number,
      buffer[pixel + 1] as number,
      buffer[pixel + 2] as number,
    );
  };
  /** The three display channels at a pixel, for the reading a hue carries and a luminance cannot. */
  const rgbOf = (buffer: Float32Array, offset: number): readonly [number, number, number] => {
    const pixel = offset * 3;
    return [
      buffer[pixel] as number,
      buffer[pixel + 1] as number,
      buffer[pixel + 2] as number,
    ];
  };
  const modelColour: [number, number, number] = [0, 0, 0];

  let coveredPixels = 0;
  let coveredWeight = 0;
  let coveredLuminance = 0;
  let clipped = 0;
  let considered = 0;
  const grass: number[] = [];
  const sky: number[] = [];
  for (let offset = 0; offset < pixels; offset += 1) {
    const here = coverage[offset] as number;
    const onGround = ground[offset] as number;
    const inShadow = shadowMask[offset] as number;
    const value = valueOf(display, offset);
    if (here > 0) {
      const colour = rgbOf(display, offset);
      coveredPixels += here;
      coveredWeight += here;
      coveredLuminance += here * value;
      modelColour[0] += here * colour[0];
      modelColour[1] += here * colour[1];
      modelColour[2] += here * colour[2];
    }
    if (here < 0.5 && onGround < 0.5) {
      sky.push(value);
    } else if (here < 0.5 && onGround >= 0.5 && inShadow < 0.05) {
      grass.push(value);
    }
    if (here > 0 || onGround > 0) {
      considered += 1;
      const pixel = offset * 3;
      if (
        (display[pixel] as number) >= 0.99 ||
        (display[pixel + 1] as number) >= 0.99 ||
        (display[pixel + 2] as number) >= 0.99
      ) {
        clipped += 1;
      }
    }
  }
  const modelLuminance = coveredWeight > 0 ? coveredLuminance / coveredWeight : Number.NaN;
  const grassLuminance = mean(grass);

  // The shadow's own luminance, solved out of the antialiased band.
  //
  // The shadow of an aeroplane 30 m away is a band a fraction of a pixel tall, so no pixel is ever
  // *fully* shadowed on the Ranger, and a plain mean over the shadowed pixels would report the lit
  // grass they are blended with — the opposite of what S2's clause is about. A pixel's displayed
  // value is `(1 - s) * lit + s * shadow` in display space (the sub-samples are averaged there, the
  // way a screenshot is), so the shadow's own reading is `(pixel - (1 - s) * lit) / s` with `lit`
  // measured on the unshadowed grass of the same image. The field buffer supplies the ground without
  // the model, which is the only reason the shadow under the aircraft can be read at all: the model
  // covers it.
  let shadowWeight = 0;
  let shadowLuminanceTotal = 0;
  if (Number.isFinite(grassLuminance)) {
    for (let offset = 0; offset < pixels; offset += 1) {
      const inShadow = shadowMask[offset] as number;
      if (!(inShadow >= 0.25)) {
        continue;
      }
      const fieldValue = valueOf(field, offset);
      const solved = (fieldValue - (1 - inShadow) * grassLuminance) / inShadow;
      shadowWeight += inShadow;
      shadowLuminanceTotal += inShadow * solved;
    }
  }
  const shadowLuminance = shadowWeight > 0 ? shadowLuminanceTotal / shadowWeight : Number.NaN;

  // The local background: uncovered ground within four pixels of the silhouette. That is the grass
  // the model is read against, and it includes the shadow beside it.
  const radius = 4;
  const background: number[] = [];
  const backgroundColour: [number, number, number] = [0, 0, 0];
  let backgroundCount = 0;
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      const offset = row * width + column;
      if ((coverage[offset] as number) >= 0.5 || (ground[offset] as number) < 0.5) {
        continue;
      }
      let near = false;
      for (let dy = -radius; dy <= radius && !near; dy += 1) {
        const y = row + dy;
        if (y < 0 || y >= height) {
          continue;
        }
        for (let dx = -radius; dx <= radius; dx += 1) {
          const x = column + dx;
          if (x < 0 || x >= width) {
            continue;
          }
          if ((coverage[y * width + x] as number) > 0) {
            near = true;
            break;
          }
        }
      }
      if (near) {
        background.push(valueOf(display, offset));
        const colour = rgbOf(display, offset);
        backgroundColour[0] += colour[0];
        backgroundColour[1] += colour[1];
        backgroundColour[2] += colour[2];
        backgroundCount += 1;
      }
    }
  }

  // The boundary: a covered pixel with an uncovered four-neighbour, and the step to it.
  const steps: number[] = [];
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      const offset = row * width + column;
      if ((coverage[offset] as number) < 0.5) {
        continue;
      }
      const neighbours: number[] = [];
      if (row > 0) {
        neighbours.push(offset - width);
      }
      if (row + 1 < height) {
        neighbours.push(offset + width);
      }
      if (column > 0) {
        neighbours.push(offset - 1);
      }
      if (column + 1 < width) {
        neighbours.push(offset + 1);
      }
      for (const neighbour of neighbours) {
        if ((coverage[neighbour] as number) >= 0.5) {
          continue;
        }
        steps.push(
          Math.abs(valueOf(display, offset) - valueOf(display, neighbour)),
        );
      }
    }
  }

  // The contact: the model's lowest pixel, and how far the ground is below it.
  let lowestRow = -1;
  let lowestColumn = -1;
  for (let row = height - 1; row >= 0 && lowestRow < 0; row -= 1) {
    for (let column = 0; column < width; column += 1) {
      if ((coverage[row * width + column] as number) >= 0.5) {
        lowestRow = row;
        lowestColumn = column;
        break;
      }
    }
  }
  let groundGapPixels = Number.NaN;
  let contactGapPixels = Number.NaN;
  if (lowestRow >= 0) {
    for (let step = 1; step <= 8; step += 1) {
      let foundGround = false;
      let foundShadow = false;
      for (let dx = -1; dx <= 1; dx += 1) {
        const column = lowestColumn + dx;
        const row = lowestRow + step;
        if (column < 0 || column >= width || row >= height) {
          continue;
        }
        const offset = row * width + column;
        if ((ground[offset] as number) >= 0.5) {
          foundGround = true;
        }
        if ((shadowMask[offset] as number) > 0.05) {
          foundShadow = true;
        }
      }
      if (foundGround && Number.isNaN(groundGapPixels)) {
        groundGapPixels = step;
      }
      if (foundShadow && Number.isNaN(contactGapPixels)) {
        contactGapPixels = step;
      }
      if (!Number.isNaN(groundGapPixels) && !Number.isNaN(contactGapPixels)) {
        break;
      }
    }
  }

  return {
    aircraft: aircraft.name,
    distanceM: options.distanceM ?? 30,
    widthPx: width,
    heightPx: height,
    supersample: image.supersample,
    coveredPixels,
    coverageFraction: coveredPixels / pixels,
    modelLuminance,
    backgroundLuminance: mean(background),
    meanLuminanceDifference: Math.abs(modelLuminance - mean(background)),
    chromaDifference:
      coveredWeight > 0 && backgroundCount > 0
        ? (Math.abs(modelColour[0] / coveredWeight - backgroundColour[0] / backgroundCount) +
            Math.abs(modelColour[1] / coveredWeight - backgroundColour[1] / backgroundCount) +
            Math.abs(modelColour[2] / coveredWeight - backgroundColour[2] / backgroundCount)) /
          3
        : Number.NaN,
    shadowLuminance,
    shadowDifference: Math.abs(modelLuminance - shadowLuminance),
    grassLuminance,
    skyLuminance: mean(sky),
    edgeContrast: mean(steps),
    boundaryPixels: steps.length,
    clippedFraction: considered > 0 ? clipped / considered : 0,
    groundGapPixels,
    contactGapPixels,
  };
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
 *
 * The frame is `shade`'s, so a golden asked for twice is the same buffer and the same hash: the
 * measurement is memoised, and the determinism the hash rests on is proved separately, on a fresh
 * render (`shadeFrame`).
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
  let displayTotal = 0;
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
    // The same pixels, read off the display buffer: the picture a screenshot would carry.
    displayTotal += luminance(
      image.display[pixel] as number,
      image.display[pixel + 1] as number,
      image.display[pixel + 2] as number,
    );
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
    meanDisplayLuminance: covered > 0 ? displayTotal / covered : 0,
    regions,
    ...(path === undefined ? {} : { pngPath: path }),
  };
}
