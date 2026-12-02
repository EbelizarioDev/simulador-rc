/**
 * The presentation baseline: what the model looks like, as numbers, on both aircraft.
 *
 * `odd/tasks/realism-pass.md` S4 says nothing about appearance is accepted by eye. This suite is the
 * measurement that sentence asks for. Two things are pinned here:
 *
 * - **The facet statistic**, in both readings. `normalAngleStats` reports the angle between the
 *   normals of edge-adjacent faces — welded by position, per part and overall, as count / mean / max /
 *   p95 in degrees — and, since `T3`, also sorts those same pairs into three bands: **smooth** (at or
 *   below `SMOOTH_FLOOR_DEG`, which is the step an 8-bit picture cannot show), **facet** (strictly
 *   between the floor and the model's own crease angle: *this is what "a visible facet" means*) and
 *   **crease** (at or above the crease angle, i.e. a corner kept sharp on purpose). The old
 *   percentiles are kept so the T1 baseline stays comparable; the band is the number that says
 *   whether the finishing worked, because a p95 pinned at 90° cannot tell an intended corner from an
 *   ugly one and a model whose edges are all creases would satisfy it.
 * - **The image.** A software shaded rasteriser (`tools/fit/shade.ts`, no GPU and no dependency)
 *   draws the same parts the silhouette instrument draws, in the drawing's own frame at the same
 *   1000 px/m, plus a perspective view from the pilot's station at 30 m. Its raw linear RGB buffer is
 *   hashed, so "the picture got better" is a different hash and a hash nobody re-took is a failure.
 *
 * **Two sets of numbers, and the log says which is which.** `L7` pinned the T1 baseline on a mesh
 * whose every surface was flat-shaded on purpose (`geometry.ts`: "no subdivision, no normal
 * smoothing"). `L9` re-pinned it after the crease-angle finishing pass and the chamfers, and every
 * number below is now the finished one; the baseline it moved from is in `L7`'s table, and the
 * before/after is in `L9`'s. Re-pinning is not the same as loosening: the band `facet` is 17 and 86
 * out of 11 637 and 13 659 pairs, and `crease` is most of the rest — which is the shape of a model
 * whose edges are either smooth or corners.
 *
 * **One of them was not what the task document expected.** `L6` recorded that "the airframe carries
 * no `uv` attribute, only `color`". Measured, nine mounted parts *do* carry one, because three's own
 * primitives bring it: the fin and rudder plates (`ExtrudeGeometry`), the navigation-light lenses
 * (`SphereGeometry`), the tyres (`LatheGeometry`) and the propeller disc (`CircleGeometry`). What the
 * airframe does not have is an **authored** layout: no material carries a `map`, and those nine parts
 * are a tenth of the model's surface. The pin therefore reads `has: true`, `areaCoverage: 0.097` /
 * `0.101` and `texelDensity: null`, which is the honest state T4 changes.
 *
 * The golden is a **hash plus sampled statistics**, never a committed PNG: a binary image in a
 * text-only repository is a second source of truth nobody can diff. `PRESENTATION_SHADE_OUT=<dir>`
 * (a directory under the system temp dir) writes the PNGs for a human to look at; the suite never
 * needs it.
 */

import { Buffer } from 'node:buffer';

import { describe, expect, it } from 'vitest';

import type { Aircraft } from '../src/core/aircraft';
import { aircraftById, PA18_ID, RANGER_ID } from '../src/data/aircraft/registry';
import {
  maskIou,
  normalAngleStats,
  shadedGolden,
  SMOOTH_FLOOR_DEG,
  surfaceStats,
  uvStats,
} from '../tools/fit/quality';
import { AIRFRAME_CREASE_ANGLE_DEG } from '../src/render/geometry';
import { SHADE_VIEWS, shade, type ShadedImage, type ShadeView } from '../tools/fit/shade';
import { buildSilhouettes } from '../tools/fit/silhouette';

/** One golden, as the picture it hashes and the two sampled statistics that say what it looks like. */
interface PinnedGolden {
  readonly sha256: string;
  readonly width: number;
  readonly height: number;
  readonly coverageFraction: number;
  /** Mean Rec.709 luminance of the covered pixels, linear light. */
  readonly meanLuminance: number;
}

/** One airframe and the numbers measured on it before any finishing round. */
interface PinnedAircraft {
  readonly id: string;
  readonly label: string;
  readonly aircraft: Aircraft;
  /** The facet statistic: adjacent-face-normal angles, degrees. */
  readonly normal: {
    /** Adjacent face pairs measured over the whole model. */
    readonly pairs: number;
    readonly meanDeg: number;
    readonly p95Deg: number;
    readonly maxDeg: number;
    /** The fuselage alone: the part the owner's "no facets at 2 m" sentence is about. */
    readonly fuselageP95Deg: number;
    /** The wing alone: an aerofoil's leading and trailing edges are its sharpest pairs. */
    readonly wingP95Deg: number;
    /** Pairs at or below the smooth floor: one smooth surface on both sides of the edge. */
    readonly smooth: number;
    /** Pairs strictly inside the ugly band: a visible facet, and the number the pass is judged by. */
    readonly facet: number;
    /** Pairs at or above the crease angle: an intended corner. */
    readonly crease: number;
    /** The fuselage's own ugly band, the part the owner looks at first. */
    readonly fuselageFacet: number;
  };
  /** Density: triangles per square metre of surface. */
  readonly surface: {
    readonly triangles: number;
    readonly areaM2: number;
    readonly trianglesPerM2: number;
  };
  /** The UV state: a primitive layout on nine parts, no authored one anywhere. */
  readonly uv: {
    readonly areaCoverage: number;
    readonly partsWithUv: number;
  };
  readonly golden: Readonly<Record<ShadeView, PinnedGolden>>;
}

const PINNED: readonly PinnedAircraft[] = [
  {
    id: RANGER_ID,
    label: 'Ranger',
    aircraft: aircraftById(RANGER_ID).aircraft,
    normal: {
      // `L9`: the same pairs the baseline counted, read on the crease-angle mesh. The mean falls
      // 22.66 -> 16.10 and the fuselage's p95 73.54 -> 59.04; the median edge is smooth now.
      pairs: 11703,
      meanDeg: 15.966271638302807,
      p95Deg: 90,
      maxDeg: 180,
      fuselageP95Deg: 59.044804145817984,
      wingP95Deg: 85.36974133374399,
      // Of 11 703 pairs: 9 461 smooth, **23** in the ugly band (0.20 %), 2 219 intended corners.
      smooth: 9461,
      facet: 23,
      crease: 2219,
      fuselageFacet: 14,
    },
    // 7 990 -> 8 198 triangles: the trailing-edge lands, the chamfered tips and the cowl lip.
    surface: { triangles: 8198, areaM2: 1.3608351586266234, trianglesPerM2: 6024.241766558672 },
    uv: { areaCoverage: 0.09599984292684001, partsWithUv: 9 },
    golden: {
      side: {
        sha256: 'c63bcf7d8de4d49d24b8b13e888581c2fc391315a20457b0d3867d19b15368cc',
        width: 950,
        height: 285,
        coverageFraction: 0.4496509695290859,
        meanLuminance: 0.14706234604013804,
      },
      plan: {
        sha256: '79be292c69688e27d3ac046c289e17693031a40d09d9ff47738a9eb1ba8d36ad',
        width: 950,
        height: 1223,
        coverageFraction: 0.29366355381503634,
        meanLuminance: 0.09380096399748784,
      },
      pilot: {
        sha256: 'be4d2584cace8d4ed4fb0c76227d632b1b0e14e941d49c047f6a7e91f5b0769e',
        width: 640,
        height: 480,
        coverageFraction: 0.00007161458333333333,
        meanLuminance: 0.06748429584652185,
      },
    },
  },
  {
    id: PA18_ID,
    label: 'Cub',
    aircraft: aircraftById(PA18_ID).aircraft,
    normal: {
      // `L9`: 19.52 -> 13.30 mean, and the fuselage's p95 collapses 32.83 -> **0.64**, which is the
      // hull's own loft now shading as one surface. The wing's p95 falls 163.23 -> 88.21 as the
      // trailing edge stops being a knife.
      pairs: 13659,
      meanDeg: 13.274023498438531,
      p95Deg: 90,
      maxDeg: 180,
      fuselageP95Deg: 0.6427200851117051,
      wingP95Deg: 88.2105116987855,
      // Of 13 659 pairs: 11 418 smooth, **86** in the ugly band (0.63 %), 2 155 intended corners.
      smooth: 11418,
      facet: 86,
      crease: 2155,
      fuselageFacet: 39,
    },
    // 9 318 -> 9 594 triangles.
    surface: { triangles: 9594, areaM2: 2.3249726665722594, trianglesPerM2: 4126.500125330322 },
    uv: { areaCoverage: 0.10059886968255705, partsWithUv: 9 },
    golden: {
      side: {
        sha256: '730d370f3fa0c90f5250a094fd6059c7a25974153d4827fce81f58707b935264',
        width: 1139,
        height: 333,
        coverageFraction: 0.48437462923854496,
        meanLuminance: 0.22372609165561907,
      },
      plan: {
        sha256: 'c2217b733bb41ad20d6d9f360d3483fd508f6435e1382a7e44bc2a8817388d7c',
        width: 1139,
        height: 1703,
        coverageFraction: 0.27847876777901104,
        meanLuminance: 0.411932315712254,
      },
      pilot: {
        sha256: '868e351800924bb8a3ac394e150af9b0409dc42565bdf26632de3a9c2b415d07',
        width: 640,
        height: 480,
        coverageFraction: 0.00001953125,
        meanLuminance: 0.21769095515975886,
      },
    },
  },
];

/** A shaded image's colour buffer, as the bytes the golden's hash is taken over. */
function bytesOf(image: ShadedImage): Buffer {
  return Buffer.from(image.rgb.buffer, image.rgb.byteOffset, image.rgb.byteLength);
}

describe('the presentation instrument, pinned on both aircraft', () => {
  it('measures the angle between edge-adjacent faces, part by part', () => {
    for (const one of PINNED) {
      const stats = normalAngleStats(one.aircraft);
      // A micrometre: the weld tolerance is a guard on a soup whose shared corners are computed once
      // and reused, so it must not merge two vertices that are actually different.
      expect(stats.weldToleranceM).toBe(0.000001);
      // The band is defined by the model's **own** declared crease angle and by the picture's own
      // resolution, so the instrument cannot be measured against a threshold it chose for itself.
      expect(stats.creaseAngleDeg).toBe(AIRFRAME_CREASE_ANGLE_DEG);
      expect(stats.creaseAngleDeg).toBe(40);
      expect(stats.smoothFloorDeg).toBe(SMOOTH_FLOOR_DEG);
      expect(stats.smoothFloorDeg).toBe(0.5);
      expect(stats.overall.count).toBe(one.normal.pairs);
      expect(stats.overall.meanDeg).toBeCloseTo(one.normal.meanDeg, 6);
      expect(stats.overall.p95Deg).toBeCloseTo(one.normal.p95Deg, 2);
      expect(stats.overall.maxDeg).toBeCloseTo(one.normal.maxDeg, 2);
      expect(stats.parts.fuselage?.p95Deg).toBeCloseTo(one.normal.fuselageP95Deg, 6);
      expect(stats.parts.wing?.p95Deg).toBeCloseTo(one.normal.wingP95Deg, 6);
      // The three bands partition the pairs, and the ugly one is what the finishing pass answers to.
      expect(stats.overall.smooth).toBe(one.normal.smooth);
      expect(stats.overall.facet).toBe(one.normal.facet);
      expect(stats.overall.crease).toBe(one.normal.crease);
      expect(stats.overall.smooth + stats.overall.facet + stats.overall.crease).toBe(
        stats.overall.count,
      );
      expect(stats.overall.facetFraction).toBeCloseTo(
        one.normal.facet / stats.overall.count,
        12,
      );
      expect(stats.parts.fuselage?.facet).toBe(one.normal.fuselageFacet);
      // What the pass is *for*: at most one pair in a hundred renders as a visible facet, and the
      // overwhelming majority of the rest are intended corners or one smooth surface.
      expect(stats.overall.facetFraction).toBeLessThan(0.01);
      // Every part the model mounts is measured, and a part is never dropped for having nothing to
      // say: `navLightLeft` is a lens, and it reports its own count.
      for (const name of ['fuselage', 'wing', 'tailplane', 'fin', 'canopy', 'navLightLeft']) {
        expect(Object.keys(stats.parts)).toContain(name);
      }
      // The whole model's pairs are the parts' pairs: the pooled statistic is over pairs, not an
      // average of per-part percentiles.
      const pooled = Object.values(stats.parts).reduce((total, part) => total + part.count, 0);
      expect(pooled).toBe(stats.overall.count);
      // An axis-aligned box has right-angled neighbours and both aircraft are full of them, so the
      // overall p95 sits exactly at 90 degrees. That saturation is why the band exists: it is the
      // statistic a finishing round can *not* move by leaving every edge a crease.
      expect(stats.overall.p95Deg).toBe(90);
      expect(stats.overall.p95Deg).toBeLessThanOrEqual(stats.overall.maxDeg);
      expect(stats.overall.meanDeg).toBeGreaterThan(0);
    }
  });

  it('counts triangles per square metre of surface', () => {
    for (const one of PINNED) {
      const surface = surfaceStats(one.aircraft);
      expect(surface.triangles).toBe(one.surface.triangles);
      expect(surface.areaM2).toBeCloseTo(one.surface.areaM2, 6);
      expect(surface.trianglesPerM2).toBeCloseTo(one.surface.trianglesPerM2, 6);
      // The whole is the parts' sum, so a part cannot be missing from the density.
      const parts = Object.values(surface.parts);
      expect(parts.length).toBeGreaterThan(20);
      expect(parts.reduce((total, part) => total + part.triangles, 0)).toBe(surface.triangles);
      expect(parts.reduce((total, part) => total + part.areaM2, 0)).toBeCloseTo(surface.areaM2, 9);
      for (const part of parts) {
        // A part with no geometry at all — the Cub's checker block, which its profile declares no
        // markings for — is reported as zero triangles and zero density rather than a division by
        // zero.
        expect(part.trianglesPerM2).toBeGreaterThanOrEqual(0);
        if (part.triangles > 0) {
          expect(part.trianglesPerM2).toBeGreaterThan(0);
        }
      }
    }
  });

  it('reports the uv state honestly: a primitive layout, no authored one', () => {
    for (const one of PINNED) {
      const uv = uvStats(one.aircraft);
      // Measured, not assumed — see the file's docblock. `has` is about the attribute existing, and
      // on nine parts it does; what is absent is a layout anyone authored.
      expect(uv.has).toBe(true);
      expect(uv.partsWithUv.length).toBe(one.uv.partsWithUv);
      expect(uv.areaCoverage).toBeCloseTo(one.uv.areaCoverage, 8);
      // The parts whose UVs matter — the skin, the wing, the tailplane — carry none.
      expect(uv.partsWithoutUv).toContain('fuselage');
      expect(uv.partsWithoutUv).toContain('wing');
      expect(uv.partsWithoutUv).toContain('canopy');
      expect(uv.partsWithUv).toContain('fin');
      // No texture size exists to divide by, so no texel density is invented.
      expect(uv.texelDensity).toBeNull();
      expect(uv.note).toContain('no texture size');
    }
  });

  it('renders the same aircraft and view to the same bytes, twice', () => {
    for (const one of PINNED) {
      for (const view of SHADE_VIEWS) {
        const first = shade(one.aircraft, view);
        const second = shade(one.aircraft, view);
        expect(second.width).toBe(first.width);
        expect(second.height).toBe(first.height);
        expect(second.triangles).toBe(first.triangles);
        expect(second.parts).toEqual(first.parts);
        // Byte-identical, not "close": the goldens are hashes, so a single changed float bit is a
        // changed picture and the test that pins it is the only thing that says so.
        expect(bytesOf(second).equals(bytesOf(first))).toBe(true);
        expect(Buffer.from(second.depth.buffer).equals(Buffer.from(first.depth.buffer))).toBe(true);
        expect(Buffer.from(second.coverage).equals(Buffer.from(first.coverage))).toBe(true);
      }
    }
  });

  it('draws exactly the coverage the silhouette instrument measures', () => {
    for (const one of PINNED) {
      const silhouettes = buildSilhouettes(one.aircraft);
      for (const view of ['side', 'plan'] as const) {
        const image = shade(one.aircraft, view);
        const reference = silhouettes[view].airframe;
        const mask = image.mask;
        if (mask === undefined) {
          throw new Error(`the ${view} view must report a mask: it is orthographic in the drawing's frame`);
        }
        // One frame, one pixel size: the image can be laid over the traced drawing and over the mask
        // without a second calibration.
        expect(mask.width).toBe(reference.width);
        expect(mask.height).toBe(reference.height);
        expect(mask.pxPerMetre).toBe(reference.pxPerMetre);
        expect(mask.minX).toBe(reference.minX);
        expect(mask.maxY).toBe(reference.maxY);
        // The rasteriser walks the same parts with the same world matrices: every pixel it fills is
        // a pixel the silhouette fills, and no pixel is left behind.
        expect(maskIou(mask, reference)).toBe(1);
        expect(image.triangles).toBe(silhouettes.triangleCount);
      }
    }
  });

  it('pins a golden hash and its sampled statistics, view by view', () => {
    for (const one of PINNED) {
      for (const view of SHADE_VIEWS) {
        const golden = shadedGolden(one.aircraft, view);
        const pinned = one.golden[view];
        expect(golden.view).toBe(view);
        expect(golden.aircraft).toBe(one.aircraft.name);
        expect(golden.sha256).toBe(pinned.sha256);
        expect(golden.width).toBe(pinned.width);
        expect(golden.height).toBe(pinned.height);
        // Sampled statistics travel with the hash: a hash alone says "different", never "darker".
        expect(golden.coverageFraction).toBeCloseTo(pinned.coverageFraction, 12);
        expect(golden.meanLuminance).toBeCloseTo(pinned.meanLuminance, 12);
        expect(golden.coveredPixels).toBe(
          Math.round(pinned.coverageFraction * pinned.width * pinned.height),
        );
        // The 3x3 grid is the whole image, and a cell either has pixels to average or says it has
        // none: a mean luminance with no coverage would be a number about nothing.
        expect(golden.regions.length).toBe(9);
        expect(golden.regions.some((region) => region.coverageFraction > 0)).toBe(true);
        for (const region of golden.regions) {
          expect(region.coverageFraction).toBeGreaterThanOrEqual(0);
          expect(region.coverageFraction).toBeLessThanOrEqual(1);
          expect(region.meanLuminance === null).toBe(region.coverageFraction === 0);
        }
        // A record a log entry or a report can carry as JSON.
        expect(JSON.parse(JSON.stringify(golden))).toEqual(golden);
      }
      // The drawing-frame views are the same picture size as the mask they can be laid over.
      const silhouettes = buildSilhouettes(one.aircraft);
      for (const view of ['side', 'plan'] as const) {
        expect(one.golden[view].width).toBe(silhouettes[view].airframe.width);
        expect(one.golden[view].height).toBe(silhouettes[view].airframe.height);
      }
    }
  });

  it('sees the model from the pilot station at 30 m, in perspective', () => {
    for (const one of PINNED) {
      const image = shade(one.aircraft, 'pilot');
      expect(image.width).toBe(640);
      expect(image.height).toBe(480);
      // A perspective image has no world frame, so it reports no mask: the silhouette reads
      // (`covers`, `topAt`, ...) are world reads and a pixel frame would answer them wrongly.
      expect(image.mask).toBeUndefined();
      // The model is 30 m away and still covers pixels, and nothing is nearer than the near plane.
      const covered = image.coverage.reduce((total, value) => total + value, 0);
      expect(covered).toBeGreaterThan(0);
      let nearest = Infinity;
      for (const depth of image.depth) {
        if (depth < nearest) {
          nearest = depth;
        }
      }
      expect(nearest).toBeGreaterThan(29);
      expect(nearest).toBeLessThan(31);
      // **The limitation worth knowing before T5.** At 30 m the silhouette is thinner than a pixel:
      // 22 pixels on the Ranger and 6 on the Cub, against 659 and 882 at 3 m — a whole-wing row
      // either happens to be sampled or it does not. The golden is deterministic and pins the number,
      // but a legibility condition cannot be measured off it until the view is supersampled, and this
      // view draws only the parts the silhouette measures. Recorded here so the next round decides
      // with the count in front of it instead of rediscovering it.
      expect(covered).toBeLessThan(100);
    }
  });
});
