/**
 * The presentation baseline: what the model looks like, as numbers, on both aircraft.
 *
 * `odd/tasks/realism-pass.md` S4 says nothing about appearance is accepted by eye. This suite is the
 * measurement that sentence asks for, and its numbers were taken **before** any mesh changed, so
 * every finishing round after it (T3's smooth normals and bevels, T4's UVs and maps, T5's light) has
 * a value to move instead of an argument to win. Two things are pinned here:
 *
 * - **The facet statistic.** A flat-shaded triangle soup shades as facets, and the number that means
 *   "facetado" is the angle between the normals of edge-adjacent faces: welded by position, per part
 *   and overall, as count / mean / max / p95 in degrees. The mesh is non-indexed, so the weld is by
 *   position with an explicit tolerance (`normalAngleStats` documents it and returns it).
 * - **The image.** A software shaded rasteriser (`tools/fit/shade.ts`, no GPU and no dependency)
 *   draws the same parts the silhouette instrument draws, in the drawing's own frame at the same
 *   1000 px/m, plus a perspective view from the pilot's station at 30 m. Its raw linear RGB buffer is
 *   hashed, so "the picture got better" is a different hash and a hash nobody re-took is a failure.
 *
 * **The numbers below are today's, not a target.** Both aircraft are pinned at the state they were in
 * when the instrument was built: today's mesh is faceted by construction (`geometry.ts` wraps a flat
 * triangle soup), and it reads as a plastic injection moulding where the owner wants painted foam.
 * Those are the embarrassing numbers, and they are exactly the ones an honest baseline has to record
 * — a baseline pinned at a value nobody measured would let the next round claim an improvement it
 * never made.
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
  surfaceStats,
  uvStats,
} from '../tools/fit/quality';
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
      pairs: 11398,
      meanDeg: 22.66348693303252,
      p95Deg: 90,
      maxDeg: 180,
      fuselageP95Deg: 73.54278140455135,
      wingP95Deg: 149.345769666257,
    },
    surface: { triangles: 7990, areaM2: 1.3591477163210146, trianglesPerM2: 5878.684048874094 },
    uv: { areaCoverage: 0.09681476157897571, partsWithUv: 9 },
    golden: {
      side: {
        sha256: 'ce5e27b49c6ff130d5b9204ce2a40281c853feb1b30ea853b1f2a67881de992c',
        width: 950,
        height: 285,
        coverageFraction: 0.4496361957525393,
        meanLuminance: 0.15251786497196895,
      },
      plan: {
        sha256: 'd48ec6c4e38cdf0805b1bab81a4e70601571cb420c8534c3e7da32dda3a77aff',
        width: 950,
        height: 1223,
        coverageFraction: 0.2936842105263158,
        meanLuminance: 0.09380131705671804,
      },
      pilot: {
        sha256: '3047e4be9ad2bf573aa100dbd120bee616bb28d984ddd39664245004455b45ac',
        width: 640,
        height: 480,
        coverageFraction: 0.00007161458333333333,
        meanLuminance: 0.09825679775002329,
      },
    },
  },
  {
    id: PA18_ID,
    label: 'Cub',
    aircraft: aircraftById(PA18_ID).aircraft,
    normal: {
      pairs: 13264,
      meanDeg: 19.518688992814354,
      p95Deg: 90,
      maxDeg: 180,
      fuselageP95Deg: 32.82746706439566,
      wingP95Deg: 163.22596875673028,
    },
    surface: { triangles: 9318, areaM2: 2.31891054537264, trianglesPerM2: 4018.2662580900173 },
    uv: { areaCoverage: 0.10095904587891785, partsWithUv: 9 },
    golden: {
      side: {
        sha256: 'edeb62ff558ac278754774668faf1acf896f461f9e8ed7e1f8be438506b35f02',
        width: 1139,
        height: 333,
        coverageFraction: 0.48432717177229906,
        meanLuminance: 0.2229014171863105,
      },
      plan: {
        sha256: '9bbd4d1b75e3ced573202b4df930df418f1492ff9460e7a9244a7d4d32e01958',
        width: 1139,
        height: 1703,
        coverageFraction: 0.278492171796195,
        meanLuminance: 0.411169305435293,
      },
      pilot: {
        sha256: '0b03eb5eb88ac00c97140838b3ac649d7cafd9691513c8e45845ecc895100945',
        width: 640,
        height: 480,
        coverageFraction: 0.00001953125,
        meanLuminance: 0.21200042965754404,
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
      expect(stats.overall.count).toBe(one.normal.pairs);
      expect(stats.overall.meanDeg).toBeCloseTo(one.normal.meanDeg, 6);
      expect(stats.overall.p95Deg).toBeCloseTo(one.normal.p95Deg, 2);
      expect(stats.overall.maxDeg).toBeCloseTo(one.normal.maxDeg, 2);
      expect(stats.parts.fuselage?.p95Deg).toBeCloseTo(one.normal.fuselageP95Deg, 6);
      expect(stats.parts.wing?.p95Deg).toBeCloseTo(one.normal.wingP95Deg, 6);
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
      // overall p95 sits exactly at 90 degrees. That saturation is the finding, not a failure: what a
      // finishing round moves is the mean and the per-part numbers, and T3 reads them here.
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
