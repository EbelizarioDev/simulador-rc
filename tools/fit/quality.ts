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

import type { BufferGeometry } from 'three';

import type { Aircraft } from '../../src/core/aircraft';
import { buildAirframe } from '../../src/render/airframe';
import { AIRFRAME_CREASE_ANGLE_DEG, LIVERY_TEXTURE_SIZE_PX } from '../../src/render/geometry';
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
