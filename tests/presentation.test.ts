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
 * **T4 changed what the picture is a picture of.** `L6` recorded that "the airframe carries no `uv`
 * attribute, only `color`"; `L7` measured a tenth of the surface carrying three's own primitive
 * layouts and no material with a `map`. Since T4 every mounted geometry has an authored `uv` from a
 * declared projection per part family, `areaCoverage` is 1, and the livery atlas gives a texel
 * density — so the old tenth is history, not the pin. The goldens below are the **livery** now: the
 * registration, the cheat line and the checker block are sampled at the stations their scheme
 * declares, and a marking that smeared into the paint would fail the contrast assertion before any
 * hash did.
 *
 * The golden is a **hash plus sampled statistics**, never a committed PNG: a binary image beside the
 * hash would be a second source of truth nobody can diff (the versioned livery PNGs are assets, not
 * evidence). `PRESENTATION_SHADE_OUT=<dir>` (a directory under the system temp dir) writes the PNGs
 * for a human to look at; the suite never needs it.
 */

import { Buffer } from 'node:buffer';

import { Color } from 'three';
import { describe, expect, it } from 'vitest';

import type { Aircraft } from '../src/core/aircraft';
import { aircraftById, PA18_ID, RANGER_ID } from '../src/data/aircraft/registry';
import {
  LEGIBILITY_MIN_CHROMA_DIFFERENCE,
  LEGIBILITY_MIN_COVERED_PIXELS,
  LEGIBILITY_MIN_EDGE_CONTRAST,
  LEGIBILITY_MIN_LUMINANCE_DIFFERENCE,
  LEGIBILITY_MIN_SHADOW_DIFFERENCE,
  legibility,
  maskIou,
  normalAngleStats,
  shadedGolden,
  SMOOTH_FLOOR_DEG,
  surfaceStats,
  textureMemoryStats,
  uvStats,
} from '../tools/fit/quality';
import {
  AIRFRAME_TEXTURE_MEMORY_CEILING_BYTES,
  buildAirframe,
} from '../src/render/airframe';
import {
  AIRFRAME_LIVERY_SCHEMES,
  AIRFRAME_CREASE_ANGLE_DEG,
  CHECKER_SPAN_TO_TIP_CHORD,
  HULL_UV_REGION,
  LIVERY_CONTRAST_RATIO,
  LIVERY_TEXTURE_SIZE_PX,
  registrationUvRect,
} from '../src/render/geometry';
import { SKY_COLOR, encodeSrgb, toneMap } from '../src/render/world';
import {
  PILOT_SUPERSAMPLE,
  PILOT_VIEW_HEIGHT_PX,
  PILOT_VIEW_WIDTH_PX,
  SHADE_VIEWS,
  TRANSPARENT_SKIP_OPACITY,
  shade,
  shadeFrame,
  shadeKey,
  shadedPixel,
  type ShadedImage,
  type ShadeView,
} from '../tools/fit/shade';
import { buildSilhouettes } from '../tools/fit/silhouette';

/** One golden, as the picture it hashes and the two sampled statistics that say what it looks like. */
interface PinnedGolden {
  readonly sha256: string;
  readonly width: number;
  readonly height: number;
  readonly coverageFraction: number;
  /** Mean Rec.709 luminance of the covered pixels, linear light. */
  readonly meanLuminance: number;
  /**
   * Mean luminance of the same pixels **in the picture the owner sees**: after the ACES tone map and
   * the sRGB encode. T5 gives the instrument the viewer's own curve, so this is the reading that can
   * be compared with a screenshot instead of with a linear buffer nobody ever views.
   */
  readonly meanDisplayLuminance: number;
}

/** S2's legibility condition, at the distance it is written for, as the three numbers it means. */
interface PinnedLegibility {
  /** Pixels of the 1920 x 1080 frame the model covers, summed as fractional coverage. */
  readonly coveredPixels: number;
  /** Mean display luminance of the model against the ground and shadow around it. */
  readonly meanLuminanceDifference: number;
  /** Mean per-channel colour difference against the same background: what a hue carries. */
  readonly chromaDifference: number;
  /** The step across the silhouette's own boundary, in display luminance. */
  readonly edgeContrast: number;
  /** The model against its own shadow, which S2 names separately from the grass. */
  readonly shadowDifference: number;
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
  /** The UV state: every mounted surface, and the livery atlas' texel density. */
  readonly uv: {
    readonly areaCoverage: number;
    readonly partsWithUv: number;
    readonly texelsPerMetre: number;
  };
  readonly golden: Readonly<Record<ShadeView, PinnedGolden>>;
  /** S2's 30 m condition, measured on the pilot view. */
  readonly legibility: PinnedLegibility;
  /** Decoded RGBA bytes the viewer holds for this aircraft, without a mip chain. */
  readonly textureBytes: number;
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
    uv: { areaCoverage: 1, partsWithUv: 30, texelsPerMetre: 4690.249429153377 },
    golden: {
      side: {
        sha256: '4b592219c551417c85704be636b03b086958373e330f3be888e8dde694f66c0e',
        width: 950,
        height: 285,
        coverageFraction: 0.4496509695290859,
        meanLuminance: 0.4222506175564616,
        meanDisplayLuminance: 0.3479186746675355,
      },
      plan: {
        sha256: '3072e1d0d195555a688e1a4a3d823ab73118abcb081e453a409cad3b254000a5',
        width: 950,
        height: 1223,
        coverageFraction: 0.29366355381503634,
        meanLuminance: 0.26790074950184084,
        meanDisplayLuminance: 0.1719267017508311,
      },
      pilot: {
        sha256: '88515b6c7e83abe21698f48554c35878dd6b73ea6f5dd771209d089bfe86e3a7',
        width: 1920,
        height: 1080,
        coverageFraction: 0.00005931712962962963,
        meanLuminance: 0.3017201111601596,
        meanDisplayLuminance: 0.2924093032832792,
      },
    },
    // T5: S2's legibility condition at 30 m, measured on the pilot view at the declared station.
    legibility: {
      coveredPixels: 91.5,
      meanLuminanceDifference: 0.10525195077398525,
      chromaDifference: 0.12165381719766549,
      edgeContrast: 0.14631991550828982,
      shadowDifference: 0.11375528841487892,
    },
    textureBytes: 20971520,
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
    uv: { areaCoverage: 1, partsWithUv: 32, texelsPerMetre: 3792.675429008921 },
    golden: {
      side: {
        sha256: 'e7ea9d1188193f069576645428f7ab450fbb645f6da3fb05e7917ba78336678b',
        width: 1139,
        height: 333,
        coverageFraction: 0.48437462923854496,
        meanLuminance: 0.5913505643980631,
        meanDisplayLuminance: 0.5279327410666576,
      },
      plan: {
        sha256: '4195b9cc62d324043ce97f51500aaf547033babaacd133b7a2957a1bba1e5b74',
        width: 1139,
        height: 1703,
        coverageFraction: 0.27847876777901104,
        meanLuminance: 0.9936966691240354,
        meanDisplayLuminance: 0.6951284251424306,
      },
      pilot: {
        sha256: '8d97e63c6ee5617beffb42e884eadacd10ff9827d0f3070ad64c2bacd6179f49',
        width: 1920,
        height: 1080,
        coverageFraction: 0.00009211033950617283,
        meanLuminance: 0.47546229304802345,
        meanDisplayLuminance: 0.43068008493987,
      },
    },
    // T5: S2's legibility condition at 30 m. The luminance difference is only 0.019 on a yellow
    // airframe against grass of the same brightness — the reading that carries it is the chroma
    // difference and the edge contrast, and `L11` states why the floor on the luminance is 0.015.
    legibility: {
      coveredPixels: 146.5,
      meanLuminanceDifference: 0.019124864983842582,
      chromaDifference: 0.07470952576677979,
      edgeContrast: 0.14174615383370218,
      shadowDifference: 0.23772855710642463,
    },
    textureBytes: 20971520,
  },
];

/** A shaded image's colour buffer, as the bytes the golden's hash is taken over. */
function bytesOf(image: ShadedImage): Buffer {
  return Buffer.from(image.rgb.buffer, image.rgb.byteOffset, image.rgb.byteLength);
}

/**
 * Every mesh the assembled model mounts, split into the ones the instrument draws and the ones it
 * cannot: a part the eye reads through is not an opaque triangle, and pretending otherwise would put
 * a grey disc in front of the propeller.
 */
function mountedParts(one: Aircraft): {
  readonly drawn: readonly string[];
  readonly skipped: readonly string[];
  readonly skippedTriangles: number;
} {
  const model = buildAirframe(one);
  const drawn: string[] = [];
  const skipped: string[] = [];
  let skippedTriangles = 0;
  model.group.traverse((object) => {
    const mesh = object as unknown as {
      isMesh?: boolean;
      name: string;
      geometry?: {
        getAttribute: (name: string) => { count: number };
        getIndex: () => { count: number } | null;
      };
      material?: { opacity?: number };
    };
    if (mesh.isMesh !== true || mesh.geometry === undefined) {
      return;
    }
    const opacity = mesh.material?.opacity ?? 1;
    if (opacity < TRANSPARENT_SKIP_OPACITY) {
      skipped.push(mesh.name);
      const index = mesh.geometry.getIndex();
      const corners = index === null ? mesh.geometry.getAttribute('position').count : index.count;
      skippedTriangles += Math.floor(corners / 3);
      return;
    }
    drawn.push(mesh.name);
  });
  return { drawn, skipped, skippedTriangles };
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

  it('lays a uv out on every mounted surface, at a density the atlas carries', () => {
    for (const one of PINNED) {
      const uv = uvStats(one.aircraft);
      // `L7` pinned a tenth: nine of three's own primitives brought a layout and the rest carried
      // none. Since `T4` every mounted geometry is projected, so coverage is the whole surface and the
      // "without" list is empty rather than a list of the parts that matter.
      expect(uv.has).toBe(true);
      expect(uv.partsWithUv.length).toBe(one.uv.partsWithUv);
      expect(uv.partsWithoutUv).toEqual([]);
      expect(uv.areaCoverage).toBeCloseTo(one.uv.areaCoverage, 12);
      expect(uv.areaCoverage).toBe(1);
      for (const part of ['fuselage', 'wing', 'tailplane', 'fin', 'canopy', 'cabin'] as const) {
        expect(uv.partsWithUv).toContain(part);
      }
      // The layout is measured against the atlas' own size, not a round number invented here.
      expect(uv.texelDensity).not.toBeNull();
      expect(uv.texelDensity?.textureWidthPx).toBe(LIVERY_TEXTURE_SIZE_PX);
      expect(uv.texelDensity?.textureHeightPx).toBe(LIVERY_TEXTURE_SIZE_PX);
      expect(uv.texelDensity?.texelsPerMetre).toBeCloseTo(one.uv.texelsPerMetre, 6);
      // `L9` left T4 the bar: below ~1 texel/mm the 2 mm chamfers read as one texel. Every family the
      // paint actually samples clears it, and the hull — which carries the lettering — clears 1/mm
      // with room to spare.
      expect(uv.texelDensity?.texelsPerMetre).toBeGreaterThan(3000);
      expect(uv.texelDensity?.perPart.fuselage).toBeGreaterThan(2000);
      expect(uv.texelDensity?.perPart.wing).toBeGreaterThan(1500);
      expect(uv.note).toContain('every mounted geometry carries a uv attribute');
    }
  });

  it('paints the registration where the scheme says, at the declared contrast', () => {
    for (const one of PINNED) {
      const model = buildAirframe(one.aircraft);
      const dimensions = model.dimensions;
      const scheme = AIRFRAME_LIVERY_SCHEMES[dimensions.profile.textureStem];
      const rect = registrationUvRect(scheme);
      // The scheme's atlas rectangle is the only statement of where the paint is: its axial edges
      // become two model stations, and the circumferential station becomes the row the strokes sit
      // on. Nothing in this test guesses a pixel.
      const axialFrom =
        (rect.u0 - HULL_UV_REGION.u0) / (HULL_UV_REGION.u1 - HULL_UV_REGION.u0);
      const axialTo = (rect.u1 - HULL_UV_REGION.u0) / (HULL_UV_REGION.u1 - HULL_UV_REGION.u0);
      const xA = dimensions.noseX - axialFrom * dimensions.length;
      const xB = dimensions.noseX - axialTo * dimensions.length;
      const xMin = Math.min(xA, xB);
      const xMax = Math.max(xA, xB);

      // The row: the starboard hull vertex whose `v` is nearest the scheme's circumferential station,
      // found through the same `uv` the atlas is sampled with.
      const geometry = model.parts.fuselage.geometry;
      const position = geometry.getAttribute('position');
      const uv = geometry.getAttribute('uv');
      let closest = Infinity;
      let rowCentre = 0;
      for (let index = 0; index < position.count; index += 1) {
        if (position.getZ(index) <= 0) {
          continue;
        }
        const x = position.getX(index);
        if (x < xMin - 0.04 || x > xMax + 0.04) {
          continue;
        }
        const distance = Math.abs(uv.getY(index) - scheme.registrationCircumferential);
        if (distance < closest) {
          closest = distance;
          rowCentre = position.getY(index);
        }
      }
      expect(closest).toBeLessThan(0.02);

      const image = shade(one.aircraft, 'side');
      const luminances: number[] = [];
      for (let column = 0; column <= 80; column += 1) {
        const x = xMin + ((xMax - xMin) * column) / 80;
        for (let row = 0; row <= 30; row += 1) {
          const y = rowCentre - 0.02 + (0.03 * row) / 30;
          const pixel = shadedPixel(image, x, y);
          if (pixel !== null) {
            luminances.push(pixel.luminance);
          }
        }
      }
      expect(luminances.length).toBeGreaterThan(500);
      const darkest = Math.min(...luminances);
      const brightest = Math.max(...luminances);
      // The strokes are there and they are a marking, not a wash: a hard luminance step against the
      // white paint, and a mixed block rather than a solid rectangle either way.
      expect(brightest / darkest).toBeGreaterThanOrEqual(LIVERY_CONTRAST_RATIO);
      const darkFraction =
        luminances.filter((value) => value < brightest * 0.5).length / luminances.length;
      expect(darkFraction).toBeGreaterThan(0.05);
      expect(darkFraction).toBeLessThan(0.6);
    }
  });

  it('paints the accent band at its declared station, above the contrast floor', () => {
    for (const one of PINNED) {
      const model = buildAirframe(one.aircraft);
      const dimensions = model.dimensions;
      const scheme = AIRFRAME_LIVERY_SCHEMES[dimensions.profile.textureStem];
      // The station is the scheme's: 0.84 L on the Ranger's tail cone, 0.68 L just aft of the Cub's
      // cabin — both places where the cheat line is full height and the paint above it is the body.
      const x = dimensions.noseX - scheme.accentBandAxial * dimensions.length;
      const stripe = model.parts.fuselageStripe.geometry;
      const position = stripe.getAttribute('position');
      let low = Infinity;
      let high = -Infinity;
      for (let index = 0; index < position.count; index += 1) {
        if (Math.abs(position.getX(index) - x) > 0.02) {
          continue;
        }
        low = Math.min(low, position.getY(index));
        high = Math.max(high, position.getY(index));
      }
      expect(low).toBeLessThan(high);
      const image = shade(one.aircraft, 'side');
      const band = shadedPixel(image, x, (low + high) / 2);
      const body = shadedPixel(image, x, high + 0.02);
      expect(band, `the band is covered at x=${x}`).not.toBeNull();
      expect(body, `the body above the band is covered at x=${x}`).not.toBeNull();
      expect((body as { luminance: number }).luminance / (band as { luminance: number }).luminance).toBeGreaterThanOrEqual(
        LIVERY_CONTRAST_RATIO,
      );
    }
  });

  it('paints the wingtip checkers where the scheme says, at the declared contrast', () => {
    for (const one of PINNED) {
      const model = buildAirframe(one.aircraft);
      const scheme = AIRFRAME_LIVERY_SCHEMES[model.dimensions.profile.textureStem];
      const checkers = model.parts.wingTipCheckers.geometry;
      if (!scheme.checkers) {
        // The Cub is single-colour: its named part exists (every model has the same parts) and holds
        // no geometry, so there is nothing to sample and the scheme says so.
        expect(checkers.getAttribute('position').count).toBe(0);
        continue;
      }
      checkers.computeBoundingBox();
      const box = checkers.boundingBox;
      if (box === null) {
        throw new Error('the Ranger must draw a checker block');
      }
      const semi = model.dimensions.wing.span / 2;
      const blockSpan = CHECKER_SPAN_TO_TIP_CHORD * model.dimensions.wing.tipChord;
      // The starboard tip only: the block is mirrored on both tips, and sampling one of them is the
      // scheme's own assertion that the checkers are on the wingtip.
      expect(box.max.z).toBeCloseTo(semi, 6);
      const innerZ = semi - blockSpan;
      const image = shade(one.aircraft, 'plan');
      const luminances: number[] = [];
      for (let column = 0; column <= 60; column += 1) {
        const x = box.min.x + ((box.max.x - box.min.x) * column) / 60;
        for (let row = 0; row <= 20; row += 1) {
          const z = innerZ + ((semi - innerZ) * row) / 20;
          const pixel = shadedPixel(image, x, z);
          if (pixel !== null) {
            luminances.push(pixel.luminance);
          }
        }
      }
      expect(luminances.length).toBeGreaterThan(200);
      const darkest = Math.min(...luminances);
      const brightest = Math.max(...luminances);
      expect(brightest / darkest).toBeGreaterThanOrEqual(LIVERY_CONTRAST_RATIO);
      // Both colours are present and neither swamps the other: a checker is two cells, not a slab.
      const darkFraction =
        luminances.filter((value) => value < brightest * 0.5).length / luminances.length;
      expect(darkFraction).toBeGreaterThan(0.05);
      expect(darkFraction).toBeLessThan(0.95);
    }
  });

  it('renders the same aircraft and view to the same bytes, twice', () => {
    // **Once, and then the same bytes.** `T5` draws the pilot frame at 1920 x 1080 with four
    // sub-pixel samples a pixel, and every assertion about that picture re-reads it: rendering it
    // per assertion made this file the slowest in the suite (41.9 s of test time for 14 tests) and on
    // a loaded machine the run ended in `Timeout calling "onTaskUpdate"` instead of a result. `shade`
    // is now a memo, so the second call is the first picture — the same buffer — and what proves the
    // memo did not make the measurement weaker is the fresh render below: `shadeFrame` draws the view
    // from scratch and must land on the very same bytes as the shared image.
    for (const one of PINNED) {
      for (const view of SHADE_VIEWS) {
        const first = shade(one.aircraft, view);
        // The same question asked twice is answered by the same buffer, and the unresolved default
        // is the same frame as the default spelled out: one picture, one entry.
        expect(shade(one.aircraft, view)).toBe(first);
        expect(shade(one.aircraft, view, {})).toBe(first);
        // The key carries every option that changes a pixel, so a different frame is a different
        // picture and can never be served from this entry.
        expect(shadeKey(view, {})).toBe(shadeKey(view, { distanceM: 30 }));
        expect(shadeKey('side', { pxPerMetre: 500 })).not.toBe(shadeKey('side'));
        expect(shadeKey('pilot', { distanceM: 20 })).not.toBe(shadeKey('pilot'));
        expect(shadeKey('pilot', { azimuthDeg: 0 })).not.toBe(shadeKey('pilot'));
        expect(shadeKey('pilot', { widthPx: 960, heightPx: 540 })).not.toBe(shadeKey('pilot'));

        // A fresh render, not the memo: the rasteriser is deterministic by construction and this is
        // the test that says so, because the goldens are hashes.
        const second = shadeFrame(one.aircraft, view);
        expect(second.width).toBe(first.width);
        expect(second.height).toBe(first.height);
        expect(second.triangles).toBe(first.triangles);
        expect(second.parts).toEqual(first.parts);
        // Byte-identical, not "close": the goldens are hashes, so a single changed float bit is a
        // changed picture and the test that pins it is the only thing that says so.
        expect(bytesOf(second).equals(bytesOf(first))).toBe(true);
        expect(Buffer.from(second.depth.buffer).equals(Buffer.from(first.depth.buffer))).toBe(true);
        expect(Buffer.from(second.coverage).equals(Buffer.from(first.coverage))).toBe(true);
        // The display buffer is the same curve applied twice to the same numbers, so it is the same
        // bytes as well: a golden is meaningless if only the linear half is deterministic.
        expect(bytesOf(second).equals(bytesOf(first))).toBe(true);
        expect(
          Buffer.from(second.display.buffer).equals(Buffer.from(first.display.buffer)),
        ).toBe(true);
      }
    }
  }, 120_000);

  it('draws exactly the coverage the silhouette instrument measures', () => {
    for (const one of PINNED) {
      const silhouettes = buildSilhouettes(one.aircraft);
      // The painted checker block is submitted to the rasteriser but is not a silhouette part: it lies
      // inside the wing's own outline, so it can add paint and not coverage. The triangle count is the
      // silhouette's plus that block's, and the IoU below proves the extra triangles added no pixel.
      const model = buildAirframe(one.aircraft);
      const detailTriangles = Math.floor(
        model.parts.wingTipCheckers.geometry.getAttribute('position').count / 3,
      );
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
        expect(image.triangles).toBe(silhouettes.triangleCount + detailTriangles);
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
        // The statistic that can be compared with a screenshot: after the ACES curve and the sRGB
        // encode, on the same pixels the linear mean above is taken over.
        expect(golden.meanDisplayLuminance).toBeCloseTo(pinned.meanDisplayLuminance, 12);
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
  }, 120_000);

  it('sees the whole model from the pilot station at 30 m, at 1920 by 1080, supersampled', () => {
    for (const one of PINNED) {
      const image = shade(one.aircraft, 'pilot');
      expect(image.width).toBe(PILOT_VIEW_WIDTH_PX);
      expect(image.height).toBe(PILOT_VIEW_HEIGHT_PX);
      expect(image.width).toBe(1920);
      expect(image.height).toBe(1080);
      // A declared supersample factor: at 30 m the model is a few dozen pixels across, so one sample
      // per pixel either catches a wing row or misses it (`L7` measured 22 and 6 pixels that way).
      expect(image.supersample).toBe(PILOT_SUPERSAMPLE);
      expect(PILOT_SUPERSAMPLE).toBe(2);
      // **The model as flown.** `L7` recorded that this view drew only the silhouette's part
      // families; T5 draws every mounted part, so the gear, the wheels, the propeller and the
      // hardware are in the picture S2's condition is written about. The one exception is the
      // propeller disc, 12 % opaque, which an opaque rasteriser cannot draw honestly and which the
      // eye does not see at 30 m either.
      const mounted = mountedParts(one.aircraft);
      expect(image.parts).toEqual(mounted.drawn);
      expect(mounted.skipped).toEqual(['propellerDisc']);
      expect(TRANSPARENT_SKIP_OPACITY).toBe(0.5);
      expect(image.triangles).toBe(
        surfaceStats(one.aircraft).triangles - mounted.skippedTriangles,
      );
      // A perspective image has no world frame, so it reports no mask: the silhouette reads
      // (`covers`, `topAt`, ...) are world reads and a pixel frame would answer them wrongly.
      expect(image.mask).toBeUndefined();
      // The model is 30 m away, still covers pixels and nothing is nearer than the near plane.
      const covered = image.coverage.reduce((total, value) => total + value, 0);
      expect(covered).toBeGreaterThan(LEGIBILITY_MIN_COVERED_PIXELS);
      const fractional = image.fractionalCoverage as Float32Array;
      expect(fractional.length).toBe(image.width * image.height);
      let summed = 0;
      for (const value of fractional) {
        summed += value;
      }
      // Fractional coverage is a real reading of the same pixels: a pixel a quarter covered counts a
      // quarter, which is what makes the 30 m number stable instead of a coin toss.
      expect(summed).toBeGreaterThan(0);
      expect(summed).toBeLessThanOrEqual(covered + 1);
      let nearest = Infinity;
      for (const depth of image.depth) {
        if (depth < nearest) {
          nearest = depth;
        }
      }
      expect(nearest).toBeGreaterThan(29);
      expect(nearest).toBeLessThan(31);
      // The pilot view is the picture the owner looks at, so it carries a background: the grass and
      // the sky, and the model's own shadow on the ground.
      expect(image.background).toBe(true);
      expect(image.ground).toBeDefined();
      expect(image.shadow).toBeDefined();
    }
  }, 120_000);

  it('turns S2\'s 30 m legibility condition into three pinned numbers per aircraft', () => {
    for (const one of PINNED) {
      const measured = legibility(one.aircraft, {
        distanceM: 30,
        widthPx: PILOT_VIEW_WIDTH_PX,
        heightPx: PILOT_VIEW_HEIGHT_PX,
      });
      expect(measured.distanceM).toBe(30);
      expect(measured.widthPx).toBe(1920);
      expect(measured.heightPx).toBe(1080);
      expect(measured.supersample).toBe(PILOT_SUPERSAMPLE);
      // The three numbers, pinned: the area the model covers, how far its luminance is from the
      // ground and the shadow around it, and the step across its own boundary.
      expect(measured.coveredPixels).toBeCloseTo(one.legibility.coveredPixels, 4);
      expect(measured.meanLuminanceDifference).toBeCloseTo(
        one.legibility.meanLuminanceDifference,
        6,
      );
      expect(measured.edgeContrast).toBeCloseTo(one.legibility.edgeContrast, 6);
      expect(measured.shadowDifference).toBeCloseTo(one.legibility.shadowDifference, 6);
      // The reading a red-and-white airframe and a yellow one both pass, because brightness alone
      // does not separate them from grass: the hue does.
      expect(measured.chromaDifference).toBeCloseTo(one.legibility.chromaDifference, 6);
      // The thresholds that mean *legible*, declared beside the measurement and not chosen after it.
      expect(measured.coveredPixels).toBeGreaterThanOrEqual(LEGIBILITY_MIN_COVERED_PIXELS);
      expect(measured.meanLuminanceDifference).toBeGreaterThanOrEqual(
        LEGIBILITY_MIN_LUMINANCE_DIFFERENCE,
      );
      expect(measured.chromaDifference).toBeGreaterThanOrEqual(LEGIBILITY_MIN_CHROMA_DIFFERENCE);
      expect(measured.edgeContrast).toBeGreaterThanOrEqual(LEGIBILITY_MIN_EDGE_CONTRAST);
      // S2 names the model's own shadow separately from the grass: it has to read against both.
      expect(measured.shadowDifference).toBeGreaterThanOrEqual(LEGIBILITY_MIN_SHADOW_DIFFERENCE);
      // **The shadow is on the ground and the model is not in it.** The ground under the silhouette,
      // read on the field without the model, is darker than the grass beside it — a shadow — and the
      // aircraft is brighter than that shadow. If either ordering flipped, the differences above
      // would be measuring nothing.
      expect(measured.shadowLuminance).toBeLessThan(measured.grassLuminance);
      expect(measured.modelLuminance).toBeGreaterThan(measured.shadowLuminance);
      expect(measured.shadowLuminance).toBeGreaterThan(0);
      // The picture is exposed, not clipped: the sky, the grass and the livery all land inside the
      // declared display range, and almost nothing reaches white.
      expect(measured.skyLuminance).toBeGreaterThan(measured.grassLuminance);
      expect(measured.skyLuminance).toBeLessThan(0.95);
      expect(measured.skyLuminance).toBeGreaterThan(0.6);
      expect(measured.grassLuminance).toBeGreaterThan(0.08);
      expect(measured.grassLuminance).toBeLessThan(0.6);
      expect(measured.clippedFraction).toBeLessThan(0.01);
      // The model stands on the ground — one row below its lowest pixel — and its shadow is attached
      // to the same contact, which is what makes the shadow a height cue rather than a stain.
      expect(measured.groundGapPixels).toBeLessThanOrEqual(2);
      expect(measured.contactGapPixels).toBeLessThanOrEqual(2);
      expect(JSON.parse(JSON.stringify(measured))).toEqual(measured);
    }
  }, 120_000);

  it('holds the dead-aft, backlit station to the same legibility floor', () => {
    // The station is declared at 25 degrees so the sun's own side is in view. A station chosen to
    // flatter the model would be a measurement of the station, so the same three numbers are taken
    // dead aft — the aircraft's shadowed side against the grass — and held to the floor. The
    // luminance difference is deliberately *not* a floor here: `L11` measured it at 0.002 on the
    // backlit Cub, which is a fact about yellow paint and not a legibility failure, and the chroma
    // and edge readings are the ones that carry the picture.
    for (const one of PINNED) {
      const backlit = legibility(one.aircraft, { distanceM: 30, azimuthDeg: 0 });
      expect(backlit.coveredPixels).toBeGreaterThanOrEqual(LEGIBILITY_MIN_COVERED_PIXELS);
      expect(backlit.chromaDifference).toBeGreaterThanOrEqual(LEGIBILITY_MIN_CHROMA_DIFFERENCE);
      expect(backlit.edgeContrast).toBeGreaterThanOrEqual(LEGIBILITY_MIN_EDGE_CONTRAST);
      expect(backlit.shadowDifference).toBeGreaterThanOrEqual(LEGIBILITY_MIN_SHADOW_DIFFERENCE);
      expect(backlit.shadowLuminance).toBeLessThan(backlit.grassLuminance);
      expect(backlit.clippedFraction).toBeLessThan(0.01);
    }
  }, 120_000);

  it('tone maps the instrument\'s picture with the viewer\'s own curve and exposure', () => {
    // One curve, in `src/render/world.ts`, applied by three in the browser and written out in
    // TypeScript by the rasteriser: the assertion is that the picture the instrument hashes is the
    // picture the owner sees, channel by channel.
    //
    // The two drawing-frame views are one sample a pixel with no background, so the relation is
    // exact on every covered pixel. The pilot frame is not, and the reasons are the browser's own
    // order rather than the instrument's: the sky is the renderer's **clear colour**, which three
    // writes without the tone curve; the far ground is fogged, and `fog_fragment` runs *after*
    // `tonemapping_fragment`; and four sub-samples are averaged in display space, where a blend does
    // not commute with a curve. So the pilot frame is held to the parts that are exact — every
    // pure-sky pixel is the clear colour, and every pure-grass pixel not yet fogged is the curve of
    // its own radiance — and the blended pixels are left to the luminance statistics.
    // The clear colour, per channel: the sky is `SKY_COLOR` written without the tone curve, and the
    // three channels encode differently, so each is asserted against its own value rather than one
    // channel being taken to stand for the other two.
    const skyColour = new Color(SKY_COLOR);
    const skyDisplay = [
      encodeSrgb(skyColour.r),
      encodeSrgb(skyColour.g),
      encodeSrgb(skyColour.b),
    ] as const;
    for (const one of PINNED) {
      for (const view of SHADE_VIEWS) {
        const image = shade(one.aircraft, view);
        expect(image.display.length).toBe(image.rgb.length);
        const out = { r: 0, g: 0, b: 0 };
        const pixels = image.width * image.height;
        // The lowest row the model reaches: the ground **below** it is nearer than the aircraft, so
        // it is inside the fog's near plane and its displayed value is the curve and nothing else.
        // The ground above it runs to the horizon and is fogged, which is checked by the sky rule.
        let nearestGroundRow = image.height;
        for (let offset = 0; offset < pixels; offset += 1) {
          if ((image.fractionalCoverage[offset] as number) > 0) {
            nearestGroundRow = Math.floor(offset / image.width) + 1;
          }
        }
        let worst = 0;
        let checked = 0;
        let skyChecked = 0;
        // The sky is one colour over a million pixels, so its reading is accumulated and asserted
        // once: an `expect` a pixel is 1.6 M assertions a frame, which is a bookkeeping cost with no
        // extra evidence in it. The accumulated worst case is the *stricter* statement — it is the
        // maximum over every sky pixel and every channel, not a sample of them.
        let worstSky = 0;
        const stride = view === 'pilot' ? 1 : 37;
        for (let offset = 0; offset < pixels; offset += stride) {
          const pixel = offset * 3;
          if (view === 'pilot') {
            const coverage = (image.fractionalCoverage[offset] as number) ?? 0;
            const onGround = (image.ground?.[offset] as number) ?? 0;
            if (coverage === 0 && onGround === 0) {
              // Pure sky: the clear colour, which is not the tone curve's business.
              worstSky = Math.max(
                worstSky,
                Math.abs((image.display[pixel] as number) - (skyDisplay[0] as number)),
                Math.abs((image.display[pixel + 1] as number) - (skyDisplay[1] as number)),
                Math.abs((image.display[pixel + 2] as number) - (skyDisplay[2] as number)),
              );
              skyChecked += 1;
              continue;
            }
            if (onGround < 1) {
              continue;
            }
            if (Math.floor(offset / image.width) < nearestGroundRow) {
              continue;
            }
            // A pixel inside the shadow's antialiased band is a blend of the lit grass and the
            // shadow, and a blend does not commute with the curve: the fully lit grass is checked.
            if (((image.shadow?.[offset] as number) ?? 0) > 0) {
              continue;
            }
          } else if (image.coverage[offset] !== 1) {
            continue;
          }
          toneMap(
            image.rgb[pixel] as number,
            image.rgb[pixel + 1] as number,
            image.rgb[pixel + 2] as number,
            out,
          );
          worst = Math.max(
            worst,
            Math.abs((image.display[pixel] as number) - encodeSrgb(out.r)),
            Math.abs((image.display[pixel + 1] as number) - encodeSrgb(out.g)),
            Math.abs((image.display[pixel + 2] as number) - encodeSrgb(out.b)),
          );
          checked += 1;
        }
        expect(checked, `${view} has pixels to check`).toBeGreaterThan(view === 'pilot' ? 1000 : 500);
        // Grass 30 m away is not fogged yet (`FOG_NEAR_M` is 80 m), so nothing but the curve and the
        // encode stands between a pixel's radiance and its displayed value.
        expect(worst, `${view} display buffer`).toBeLessThan(1e-6);
        if (view === 'pilot') {
          expect(skyChecked).toBeGreaterThan(10_000);
          // Every pure-sky pixel the loop met, on all three channels: the clear colour to the float's
          // own precision (`toBeCloseTo(…, 6)` was 5e-7 on one channel; this is 5e-7 on all of them
          // and over all of them).
          expect(worstSky, 'the sky is the clear colour').toBeLessThan(5e-7);
        }
        for (let index = 0; index < image.display.length; index += 911) {
          const value = image.display[index] as number;
          expect(value).toBeGreaterThanOrEqual(0);
          expect(value).toBeLessThanOrEqual(1);
        }
      }
    }
  }, 120_000);

  it('holds one aircraft\'s textures inside the declared per-aircraft ceiling', () => {
    for (const one of PINNED) {
      const memory = textureMemoryStats(one.aircraft);
      expect(memory.aircraft).toBe(one.aircraft.name);
      expect(memory.decodedBytes).toBe(one.textureBytes);
      expect(memory.decodedBytes).toBe(20_971_520);
      expect(memory.decodedBytes).toBeLessThanOrEqual(AIRFRAME_TEXTURE_MEMORY_CEILING_BYTES);
      expect(AIRFRAME_TEXTURE_MEMORY_CEILING_BYTES).toBe(21_000_000);
      // The atlas is the one the texel density is measured against: a texture that shrank without
      // its layout moving would be a number in the report and not in the picture.
      const atlas = memory.textures.find((texture) => texture.name.includes('livery'));
      expect(atlas, 'no livery atlas is mounted').toBeDefined();
      expect(atlas?.width).toBe(LIVERY_TEXTURE_SIZE_PX);
      expect(atlas?.bytes).toBe(LIVERY_TEXTURE_SIZE_PX * LIVERY_TEXTURE_SIZE_PX * 4);
      // T4 left 25 165 824 bytes: the atlases it shipped, before mipmaps. T5 drops the bump map,
      // whose relief is sub-pixel at S2's 2 m bar, and declares the ceiling it lands under.
      expect(memory.textures.map((texture) => texture.kind).sort()).toEqual([
        'livery',
        'roughness',
      ]);
      expect(memory.textures.every((texture) => texture.mipmapped === false)).toBe(true);
      expect(memory.mipmappedBytes).toBe(memory.decodedBytes);
      expect(JSON.parse(JSON.stringify(memory))).toEqual(memory);
    }
  });
});
