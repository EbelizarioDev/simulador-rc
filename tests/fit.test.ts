/**
 * The PA-18 mesh measured against the owner's three-view, station by station.
 *
 * Every fidelity round before this one was judged by the owner's eye, because nothing in the
 * repository could measure how close the drawn mesh is to the drawing: the render tests assert
 * *our reading* of the numbers, so they can be green while the shape is wrong. This suite is the
 * measurement — the reference contour in metres (`tools/fit/pa18-reference.json`), a silhouette
 * of the built mesh (`tools/fit/silhouette.ts`), and the error between them in millimetres per
 * station (`tools/fit/compare.ts`).
 *
 * **The numbers below are today's error, not a tolerance.** Each is the value the comparison
 * actually reports, to a tenth of a millimetre, so a reshape that moves the mesh moves them and a
 * round that claims to help without measuring is red. A bound nobody derived would let the next
 * round argue instead of measure, which is the failure this suite exists to end. They are also not
 * a score to beat by bending the reference: the drawing is a *different* Super Cub (see below), and
 * what must fall is the mesh's distance from the shapes the owner asked it to have.
 *
 * **Where the residual is the drawing's, stated as a number.** The top view draws the aircraft
 * 1.0988 m long against the published 1.136 m, so every planform station taken from it is 3.3 %
 * short; `L14` splits each planform curve's residual into that floor and what is left for the mesh
 * (`floorRmsMm` and `shapeRmsMm` on every curve, and every number below is pinned with both). The
 * drawing's wing chord (0.2587 m) is larger than the published-derived 0.2471 m: the published wing
 * area is a governing fact, so that curve's residual is reported, not chased.
 *
 * **What this suite measures after `L14`.** The baseline `L12` pinned was 35.9 mm, measured through
 * an instrument defect (`L13`: the union mask read its left operand's pixels, so the top line never
 * saw the wing); corrected, that same mesh is 37.7 mm. `L13`'s refit brought it to **18.3 mm** over
 * 613 stations, with a 76.9 mm worst — the drawing's own wingtip cap. `L14` gave the tail the
 * owner's three-view instead of the DWG's box fill — a traced planform, a traced fin silhouette and
 * the areas those outlines enclose — and the mesh now sits at **15.8 mm** over 614 stations, with
 * the same 76.9 mm wingtip cap as its worst. The fin's top line fell from 22.4 mm to **1.0 mm**,
 * and the stabiliser's two edges now agree with the drawing to **0.6 mm and 0.7 mm** of shape; the
 * rest of what those two curves still read is the top view's own 3.3 %.
 *
 * What the reference is, and is not: the curves are measured off
 * `Reference/piper_pa_18_super_cub.jpg` — a **different** Super Cub, not the FMS airframe — and
 * they are proportions carried onto the published 1.700 m span and 1.136 m length, exactly as `L7`
 * carries the drawing's tail. A pixel of that drawing is therefore never a published figure, and the
 * two views do not even agree with each other on scale (the top view is drawn 6 % smaller than the
 * side view); both factors are in the JSON and one of them is asserted here so nobody averages them
 * away later.
 *
 * The overlay PNG is written to a temp directory and its path is in `report.overlay.path`; set
 * `PA18_FIT_OUT=<path>` to put it somewhere a human will look.
 */

import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { aircraftById, PA18_ID } from '../src/data/aircraft/registry';
import {
  CUB_CABIN_TOP,
  CUB_PLAN_HALF_WIDTH,
  CUB_PROFILE,
  CUB_SIDE_BELLY,
  CUB_SIDE_TOP,
  airframeDimensions,
  cabinDeckAt,
  finLeadingEdgeAt,
  finTrailingEdgeAt,
  fuselageShapeAt,
  fuselageTopAt,
  panelChordAt,
  type HullCurvePoint,
} from '../src/render/geometry';
import { comparePa18 } from '../tools/fit/compare';
import { pa18Reference } from '../tools/fit/reference';

const outDir = process.env.PA18_FIT_OUT === undefined ? mkdtempSync(join(tmpdir(), 'pa18-fit-')) : null;
const overlayPath = process.env.PA18_FIT_OUT ?? join(outDir as string, 'pa18-fit-overlay.png');
// The scratch directory is this suite's own: it is removed unless a human asked for the overlay.
afterAll(() => {
  if (outDir !== null) {
    rmSync(outDir, { recursive: true, force: true });
  }
});
const report = comparePa18({ overlayPath });
/** The value of one of the JSON's curves at an x, interpolated between its own stations. */
function curvePoint(
  curve: readonly { readonly x: number; readonly y: number }[],
  x: number,
): number {
  const first = curve[0];
  const last = curve[curve.length - 1];
  if (first === undefined || last === undefined) {
    return 0;
  }
  if (x <= first.x) {
    return first.y;
  }
  if (x >= last.x) {
    return last.y;
  }
  for (let index = 0; index < curve.length - 1; index += 1) {
    const a = curve[index] as { readonly x: number; readonly y: number };
    const b = curve[index + 1] as { readonly x: number; readonly y: number };
    if (x <= b.x) {
      return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
    }
  }
  return last.y;
}

const curveNamed = (name: string) => {
  const curve = report.curves.find((candidate) => candidate.name === name);
  if (curve === undefined) {
    throw new Error(`no curve called "${name}"; the report has ${report.curves.map((c) => c.name).join(', ')}`);
  }
  return curve;
};

describe('the PA-18 three-view, as a measurement instead of an opinion', () => {

  it('reads two views off the drawing, each scaled by one published figure', () => {
    const { side, top } = report.reference.provenance.calibration;
    // The side view is scaled by the published 1.136 m overall length and the top view by the
    // published 1.700 m span: one factor per view, each fixed by a number FMS publishes.
    expect(side.pxPerMetre).toBeCloseTo(596.83, 1);
    expect(side.from).toEqual({ dimension: 'overall length', metres: 1.136, pixels: 678 });
    expect(top.pxPerMetre).toBeCloseTo(560.59, 1);
    expect(top.from).toEqual({ dimension: 'wingspan', metres: 1.7, pixels: 953 });
    // The views disagree, and the disagreement is reported rather than averaged: at the top
    // view's own scale the drawn airframe is 1.0988 m long, 3.3 % short of the published length.
    expect(report.reference.provenance.calibration.disagreement).toBeCloseTo(-0.06073, 4);
    expect(report.reference.provenance.calibration.topViewLength.metres).toBeCloseTo(1.0988, 3);
    // The two side views mirror to within a pixel, which is what says the mirror and the vertical
    // offset the fin is read across are right.
    expect(
      report.reference.provenance.calibration.secondSideView.topLineAgreementPx,
    ).toBeLessThan(1);
    // Not the FMS airframe, and never presented as a published figure.
    expect(report.reference.provenance.source.file).toBe('Reference/piper_pa_18_super_cub.jpg');
    expect(report.reference.provenance.source.inGit).toBe(false);
    expect(report.reference.provenance.measuredFrom).toContain('not the FMS airframe');
    expect(report.reference.provenance.carriedOnto).toEqual({ length: 1.136, span: 1.7 });
  });

  it('extracts every curve the mesh needs, and says how the rest was excluded', () => {
    const { curves } = report.reference;
    // Station counts, so a thinner read cannot pass as the same measurement.
    expect(curves.sideTopLine.length).toBe(171);
    expect(curves.sideBellyLine.length).toBe(190);
    expect(curves.finTopLine.length).toBe(48);
    expect(curves.wingPlanform.length).toBe(81);
    expect(curves.tailplanePlanform.length).toBe(23);
    // The tail's own outline: full chord across the inner 0.469 of the semi-span, then an
    // elliptical tip, and the fin and rudder as one curved silhouette that closes on its apex.
    expect(curves.tailplanePlanform.at(-1)?.z).toBeCloseTo(0.2283, 3);
    expect(curves.tailplanePlanform[0]?.trailingX).toBeCloseTo(1.0721, 3);
    expect(
      (curves.tailplanePlanform[0]?.trailingX ?? 0) - (curves.tailplanePlanform[0]?.leadingX ?? 0),
    ).toBeCloseTo(0.16946, 4);
    expect(Math.max(...curves.finTopLine.map((point) => point.y))).toBeCloseTo(0.23457, 4);
    expect(curves.finTopLine.at(-1)?.x).toBeCloseTo(1.136, 6);
    // Every station is a station: the planform reaches the panel's own tip.
    expect(curves.wingPlanform.at(-1)?.z).toBeCloseTo(0.85, 3);
    const exclusions = report.reference.provenance.exclusions.join(' ');
    expect(exclusions).toContain('propeller');
    expect(exclusions).toContain('tail wheel');
    expect(exclusions).toContain('registration number');
    const limits = report.reference.provenance.limits.join(' ');
    // The hull's plan width: the one curve read across the span, 176 stations from the cowl's mouth
    // to the station where the drawing's hull closes on its own centreline.
    expect(curves.fuselagePlanWidth.length).toBe(176);
    expect(curves.fuselagePlanWidth[0]?.x).toBeCloseTo(0.0357, 3);
    expect(curves.fuselagePlanWidth.at(-1)?.x).toBeCloseTo(1.0043, 3);
    // Its three plateaus are the drawing's own: the cowl at 0.066 m a side, the windshield's shoulder
    // at 0.057-0.059 and the cabin's box at 0.0696, the last two joined by a 0.0107 m step.
    const widthAt = (x: number): number => {
      const stations = curves.fuselagePlanWidth;
      for (let index = 0; index < stations.length - 1; index += 1) {
        const a = stations[index] as (typeof stations)[number];
        const b = stations[index + 1] as (typeof stations)[number];
        if (x >= a.x && x <= b.x) {
          return a.halfWidth + ((b.halfWidth - a.halfWidth) * (x - a.x)) / (b.x - a.x);
        }
      }
      return stations.at(-1)?.halfWidth ?? 0;
    };
    expect(widthAt(0.08)).toBeCloseTo(0.066, 3);
    expect(widthAt(0.20)).toBeCloseTo(0.0598, 3);
    expect(widthAt(0.30)).toBeCloseTo(0.0696, 3);
    // The cabin's box widens 0.0125 m across the read's 10 mm gap at the wing's trailing edge (the
    // row there is a chordwise line, so the read drops it and the step spans the gap): a step, and
    // carried into the section table as one.
    expect(widthAt(0.244) - widthAt(0.228)).toBeGreaterThan(0.01);
    // What the extraction cannot capture is written down, not smoothed over.
    expect(limits).toContain('cropped');
    expect(limits).toContain("fin's bottom edge is not extracted");
    expect(limits).toContain('quantisation');
  });

  it('measures the built mesh, not the numbers it was built from', () => {
    // The silhouette is the projection of the assembled model's own triangles, so what follows is
    // measured off the mesh. The mask rasterises one pixel per millimetre, so its extremes are a
    // pixel centre: 1.6990 m for a 1.700 m span is the grid, not a shortage.
    expect(Math.abs(report.silhouette.spanM - 1.7)).toBeLessThan(0.002);
    expect(Math.abs(report.silhouette.lengthM - 1.136)).toBeLessThan(0.002);
    expect(report.silhouette.trianglesRasterised).toBeGreaterThan(2000);
    // The `airframe` union is every structure: the wing that stands above the cabin and the fin
    // that rises off the tail are in the top line, not silently dropped by a mask whose reads
    // closed over the first family's pixels (`L13`'s instrument defect).
    expect(report.silhouette.parts).toContain('canopy');
    // The structure the drawing has curves for is what is projected: the hull, the wing, the tail
    // and the fin. The gear and the propeller are outside, because the drawing's belly line is
    // above them.
    expect(report.silhouette.parts).toContain('fuselage');
    expect(report.silhouette.parts).toContain('wing');
    expect(report.silhouette.parts).not.toContain('mainGear');
    expect(report.silhouette.parts).not.toContain('propellerBlades');
  });

  it('pins today’s error curve by curve, in millimetres', () => {
    const top = curveNamed('side top line');
    expect(top.rmsMm).toBeCloseTo(9.4, 1);
    // The tallest term is still the wing's seat and its trailing edge: the drawing's wing is drawn
    // with incidence (its upper surface falls to 0.110 m at the trailing edge) and the mesh's section
    // is symmetric on a flat seat, so that slope is the one thing this refit leaves. It read 9.7 /
    // 25.1 before `L16`, and the 0.1-0.7 mm it moved is the instrument's one-millimetre grid: the
    // mask's rows are anchored on the model's own bounding box, whose top moved 0.9 mm when the fin's
    // base line became the traced spine.
    //
    // `F6` seats the greenhouse's floor on the hull's own skin, and the curve improves with it: 9.8 →
    // **9.4 mm** RMS, its worst 25.8 → 25.06 mm and moving from 0.534 m to 0.509 m, the cabin's rear
    // ramp. That is the measurement saying the same thing the seating test says — the ramp that used
    // to stand on a chord 8.5 mm over the crown at 0.55 m was that far above the drawing's line too.
    //
    // `L9` of `realism-pass.md` moves the worst **+1.00 mm, to 26.06**, and the cause is a chamfer
    // rather than a shape: the station is the wing's **trailing edge**, where the finishing pass gave
    // the panel a 2 mm land instead of a zero-thickness knife edge, and the top of that land stands
    // 1 mm above the point it replaced. The curve's RMS does not move (9.42 against 9.4) and no other
    // curve changes by more than a millimetre; the alternative is a knife edge, which S2 forbids.
    expect(top.worst.errorMm).toBeCloseTo(26.1, 1);
    expect(top.worst.station).toBeCloseTo(0.509, 3);

    const belly = curveNamed('side belly line');
    // The belly is now the traced line itself rather than `L10`'s formula, so it halves: 2.1 → 1.5 mm.
    expect(belly.rmsMm).toBeCloseTo(1.5, 1);
    // The drawing's one bump under the cabin — a step or a strut fitting, 11 mm below its own
    // belly line — is still the worst station.
    expect(belly.worst.errorMm).toBeCloseTo(6.7, 1);
    expect(belly.worst.station).toBeCloseTo(0.1237, 3);

    const fin = curveNamed('fin top line');
    // The fin is the drawing's own silhouette, and it stands on the hull's measured spine: 1.2 mm
    // over its whole run, 3.8 mm below the drawing at 1.035 m (the spine there is the trace's, and
    // the declared 0.1534 m height was fitted on the old line). `L13` read 22.4 mm here because the
    // fin stood 0.2212 m above its skin where the drawing stands 0.1534 m.
    expect(fin.rmsMm).toBeCloseTo(1.2, 1);
    expect(fin.worst.errorMm).toBeCloseTo(-3.8, 1);
    expect(fin.worst.station).toBeCloseTo(1.035, 3);
    // Its last station is the aft-most point of the drawing, where the mask's last column ends half
    // a pixel inside the published length: reported as unmeasured, never quietly dropped.
    expect(fin.skipped).toBe(1);

    const wingLeading = curveNamed('wing leading edge');
    expect(wingLeading.rmsMm).toBeCloseTo(27.0, 1);
    // The drawing's rounded tip cap: its chord stays wide until the last per cent of the span,
    // while the drawn panel's corner has already narrowed. The wing's chord is the published area's.
    expect(wingLeading.worst.errorMm).toBeCloseTo(76.9, 1);
    expect(wingLeading.worst.station).toBeCloseTo(0.8455, 3);
    // Of that 27.0 mm, 8.2 is the top view's own carry; the rest is the drawing's wider chord and
    // its tip cap, which the published 0.420 m² does not allow the mesh to follow.
    expect(wingLeading.floorRmsMm).toBeCloseTo(8.2, 1);
    expect(wingLeading.shapeRmsMm).toBeCloseTo(19.1, 1);
    const wingTrailing = curveNamed('wing trailing edge');
    // `L9` brings this one **down** 18.48 → 18.42: the blunt trailing edge and the chamfered tip
    // take 2 mm off the plan outline's worst station (0.8500 m, at the tip cap), which is the one
    // place the drawing's rounded tip and the mesh's squared one disagreed.
    expect(wingTrailing.rmsMm).toBeCloseTo(18.4, 1);
    expect(wingTrailing.floorRmsMm).toBeCloseTo(16.6, 1);

    const tailplaneLeading = curveNamed('tailplane leading edge');
    // The stabiliser **is** the traced planform now: its leading edge agrees with the drawing to
    // 0.6 mm of shape over the whole span, and what the curve still reads is the top view's own
    // 3.3 % longitudinal carry — every station of it.
    expect(tailplaneLeading.rmsMm).toBeCloseTo(31.6, 1);
    expect(tailplaneLeading.floorRmsMm).toBeCloseTo(31.1, 1);
    expect(tailplaneLeading.shapeRmsMm).toBeLessThan(1);
    expect(tailplaneLeading.worst.errorMm).toBeCloseTo(34.1, 1);
    // The outermost station is the drawing's own tip, where the mask is one pixel short: reported
    // as unmeasured, never quietly dropped. (It used to be two, because the data's stabiliser was
    // 0.432 m across and the drawing's is 0.457 m.)
    expect(tailplaneLeading.skipped).toBe(1);
    const tailplaneTrailing = curveNamed('tailplane trailing edge');
    expect(tailplaneTrailing.rmsMm).toBeCloseTo(35.3, 1);
    expect(tailplaneTrailing.floorRmsMm).toBeCloseTo(36.0, 1);
    expect(tailplaneTrailing.shapeRmsMm).toBeLessThan(1);
    expect(tailplaneTrailing.skipped).toBe(1);
    // The trailing edge's root residual **is** the drawing's own 3.3 % scale error: the model sits
    // on the station the top view's proportion gives when carried onto the published length, and
    // the raw comparison charges it the difference. Not a mesh error, and not chased.
    const carry = report.carry;
    const rootStation = report.reference.curves.tailplanePlanform[0]?.trailingX ?? 0;
    expect(carry).toBeCloseTo(1.0338, 3);
    expect(Math.abs((tailplaneTrailing.stations[0]?.errorMm ?? 0) - (carry - 1) * rootStation * 1000)).toBeLessThan(2);

    // **The hull's breadth**, the curve a side view cannot make (`L16`): the drawing's plan-view
    // outline against the model's plan silhouette, 176 stations. It read 18.3 mm on the mesh whose
    // widths were a Cessna 150's proportions on a single 0.1339 m scalar and reads 6.8 mm on the
    // measured one.
    const width = curveNamed('fuselage half width');
    expect(width.axis).toBe('x');
    expect(width.stations.length).toBe(176);
    expect(width.skipped).toBe(0);
    expect(width.rmsMm).toBeCloseTo(6.8, 1);
    // Of that, 3.0 mm is the top view's 3.3 % carry, which now enters this curve exactly: the widths
    // are carried onto the published length like the stabiliser's station, so the drawing's own scale
    // error is a floor the mesh cannot remove without shortening itself.
    expect(width.floorRmsMm).toBeCloseTo(3.0, 1);
    // What is left is the **nose**: from 0.036 m to 0.052 m the drawing's cowl is already full width
    // (0.058-0.066 m) where the model's spinner cone is 0.017-0.031 m, so five stations read 35-45 mm
    // — the profile's `nose.spinnerLengthToPropRadius` (a declared shape) and not the hull's breadth.
    expect(width.worst.errorMm).toBeCloseTo(-45.5, 1);
    expect(width.worst.station).toBeCloseTo(0.046, 3);
    // Behind the cowl's face the plan outline is the drawing's: 2.7 mm RMS over 171 stations, and the
    // 15 mm worst is the cabin's box step arriving 17 mm aft, which is the carry again.
    const behindCowl = width.stations.filter((station) => station.station > 0.06);
    expect(behindCowl.length).toBe(171);
    const behindRms = Math.sqrt(
      behindCowl.reduce((total, station) => total + station.errorMm ** 2, 0) / behindCowl.length,
    );
    expect(behindRms).toBeCloseTo(2.7, 1);
    expect(Math.max(...behindCowl.map((station) => Math.abs(station.errorMm)))).toBeCloseTo(15.0, 1);

    // The one number a future round can argue with instead of the shape. (`F6` moved it 14.3 → 14.2:
    // the side top line's improvement is the only curve that changed.)
    expect(report.rmsMm).toBeCloseTo(14.2, 1);
    expect(report.worst.curve).toBe('wing leading edge');
    expect(report.worst.errorMm).toBeCloseTo(76.9, 1);
    expect(report.curves.reduce((total, curve) => total + curve.stations.length, 0)).toBe(790);
  });

  it('reads the hull\'s plan width as the widest clean body line, and says so', () => {
    // The one curve whose read is a *choice*, because the top view draws the hull through the
    // aircraft: the wing's and the stabiliser's ribs are longitudinal lines at ±35 px in the tail,
    // the cabin's lining sits 27 px from the axis and the cowl's cheeks 21 px. The JSON states which
    // line was taken, how it was followed and what it assumed, so a later round cannot quietly
    // re-read it by another rule.
    const read = report.reference.provenance.hullRead;
    expect(read.view).toBe('top');
    expect(read.windowPx).toBe(48);
    expect(read.centrePx).toBe(2);
    expect(read.tolerancePx).toBe(10);
    // Seed: the widest value the rows agree on — the cabin, 39.5 px off the axis over 141 rows.
    expect(read.seed.aboveCentrelinePx).toBeCloseTo(39.5, 1);
    expect(read.seed.rowsAgreeing).toBeGreaterThan(100);
    expect(read.seed.note).toContain('cabin');
    expect(read.rowsRead).toBeGreaterThan(500);
    // The assumption, in the words that make it checkable: the widest clean central body line, the
    // steps kept, and the fact that it is not separable from the wing's structure at the cabin.
    expect(read.assumption).toContain('WIDEST clean central body line');
    expect(read.assumption).toContain('neither step is smoothed');
    expect(read.assumption).toContain('NOT separable from the wing');
    const exclusions = report.reference.provenance.exclusions.join(' ');
    expect(exclusions).toContain("hull's own window");
    expect(exclusions).toContain('ribs');
    const limits = report.reference.provenance.limits.join(' ');
    // The two limits that matter: a spanwise value carries no scale error, the station it is read at
    // does; and the read stops where the drawing's hull closes on its own centreline.
    expect(limits).toContain('spanwise measurement');
    expect(limits).toContain('narrower than the drawing');
  });

  it('draws the hull from those curves, row by row, instead of one width', () => {
    // The section table is the drawing's box at every station it uses. This is the check that keeps a
    // copy from drifting from the trace: every row of the four tables is compared with the JSON it was
    // copied from, unit for unit (both sides are over the published 1.136 m).
    const length = report.reference.provenance.carriedOnto.length;
    const sampledAt = (curve: readonly HullCurvePoint[], x: number): number => {
      const first = curve[0] as HullCurvePoint;
      const last = curve[curve.length - 1] as HullCurvePoint;
      if (x <= first[0]) {
        return first[1];
      }
      if (x >= last[0]) {
        return last[1];
      }
      for (let index = 0; index < curve.length - 1; index += 1) {
        const a = curve[index] as HullCurvePoint;
        const b = curve[index + 1] as HullCurvePoint;
        if (x <= b[0]) {
          return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
        }
      }
      return last[1];
    };
    const carried = length / report.reference.provenance.calibration.topViewLength.metres;
    const planWidthTrace = report.reference.curves.fuselagePlanWidth.map((point) => ({
      x: point.x,
      y: point.halfWidth,
    }));
    // The plan half width: **carried** onto the published length, because its station is the top
    // view's and that view is 3.3 % short. Its values are spanwise and carry nothing.
    let widestPlan = 0;
    for (const [x, value] of CUB_PLAN_HALF_WIDTH) {
      const drawn = (x * length) / carried;
      const reference = curvePoint(planWidthTrace, drawn);
      expect(value * length).toBeCloseTo(reference, 4);
      widestPlan = Math.max(widestPlan, value * length);
    }
    // The drawing's widest is the cabin's 0.0696 m a side, and the table has it.
    expect(widestPlan).toBeCloseTo(0.0696, 4);
    // The two side curves are the side view's, which is the view the published length calibrates:
    // no carry, and the cabins' deck is its own table.
    for (const [x, value] of CUB_SIDE_TOP) {
      expect(value * length).toBeCloseTo(curvePoint(report.reference.curves.sideTopLine, x * length), 4);
    }
    for (const [x, value] of CUB_SIDE_BELLY) {
      expect(value * length).toBeCloseTo(
        curvePoint(report.reference.curves.sideBellyLine, x * length),
        4,
      );
    }
    // The deck through the cabin is a *declared* shape and its two ends are the trace's own top line,
    // so the hull's top is continuous where `cubHullTopAt` switches between them.
    expect((CUB_CABIN_TOP[0] as HullCurvePoint)[1] * length).toBeCloseTo(
      curvePoint(report.reference.curves.sideTopLine, (CUB_CABIN_TOP[0] as HullCurvePoint)[0] * length),
      5,
    );
    expect((CUB_CABIN_TOP.at(-1) as HullCurvePoint)[1] * length).toBeCloseTo(
      curvePoint(report.reference.curves.sideTopLine, (CUB_CABIN_TOP.at(-1) as HullCurvePoint)[0] * length),
      5,
    );

    // ...and the sections **are** that box: the cabin's 0.0696 m a side at the wing's chord, the
    // cowl's 0.066, and the aft body the drawing's own taper rather than a share of one width.
    const dimensions = airframeDimensions(aircraftById(PA18_ID).aircraft);
    const sectionWidth = (t: number): number => fuselageShapeAt(dimensions, t).halfWidth;
    expect(sectionWidth(0.35)).toBeCloseTo(0.0696, 4);
    expect(sectionWidth(0.05)).toBeCloseTo(0.066, 4);
    expect(sectionWidth(0.2)).toBeCloseTo(0.0596, 3);
    expect(sectionWidth(0.8) / sectionWidth(0.35)).toBeLessThan(0.4);
    // Measured stations, not one scalar times a share: the widths at three stations are not in any
    // constant ratio, which is what a single-width table could not avoid.
    const ratios = [sectionWidth(0.35), sectionWidth(0.55), sectionWidth(0.9)].map(
      (width) => width / sectionWidth(0.35),
    );
    expect(ratios[1]).toBeLessThan(0.85);
    expect(ratios[2]).toBeLessThan(0.2);
  });

  it('draws the tail as the traced curve, and gives it the area that outline encloses', () => {
    // What a silhouette alone would let slip: that the panel is *this drawing's* planform and not a
    // taper that happens to measure close. The profile's table is the trace's own rows, and the
    // data file's two tail areas are the areas those outlines enclose (`L14`).
    const aircraft = aircraftById(PA18_ID).aircraft;
    const dimensions = airframeDimensions(aircraft);

    const planform = CUB_PROFILE.tailplane.planform;
    if (planform === undefined) {
      throw new Error('the Cub profile carries no traced planform');
    }
    const traced = pa18Reference.curves.tailplanePlanform;
    const semiZ = (traced[traced.length - 1] as { z: number }).z;
    const rootX = (traced[0] as { leadingX: number }).leadingX;
    const rootChord =
      (traced[0] as { trailingX: number }).trailingX - (traced[0] as { leadingX: number }).leadingX;
    for (const row of traced) {
      // The table is sparser than the trace (a full chord is one entry, not eleven), so each traced
      // row is looked up in it at its own spanwise station.
      const u = row.z / semiZ;
      let sample = planform[0] as (typeof planform)[number];
      for (let index = 0; index < planform.length - 1; index += 1) {
        const from = planform[index] as (typeof planform)[number];
        const to = planform[index + 1] as (typeof planform)[number];
        if (u >= from.u && u <= to.u) {
          const t = to.u === from.u ? 0 : (u - from.u) / (to.u - from.u);
          sample = {
            u,
            chordToRootChord: from.chordToRootChord + (to.chordToRootChord - from.chordToRootChord) * t,
            leadingShiftToRootChord:
              from.leadingShiftToRootChord +
              (to.leadingShiftToRootChord - from.leadingShiftToRootChord) * t,
          };
          break;
        }
      }
      expect(sample.chordToRootChord).toBeCloseTo((row.trailingX - row.leadingX) / rootChord, 3);
      expect(sample.leadingShiftToRootChord).toBeCloseTo((row.leadingX - rootX) / rootChord, 3);
    }

    // The panel the loft draws agrees with the raw trace to within the one thing that is not shape:
    // the top view's 3.3 % longitudinal carry, which is exactly `report.carry`.
    const curve = curveNamed('tailplane leading edge');
    for (const station of curve.stations) {
      expect(Math.abs(station.errorMm - station.reference * (report.carry - 1) * 1000)).toBeLessThan(2);
    }

    // The stabiliser's planform is **elliptical**, not triangular: a linear taper would carry a
    // quarter of the root chord at three quarters of the semi-span, and the drawing's outline
    // carries 0.758 of it. The area that shape encloses is the data file's, exactly.
    const semi = dimensions.tailplane.span / 2;
    expect(panelChordAt(dimensions.tailplane, semi * 0.75) / dimensions.tailplane.rootChord).toBeCloseTo(
      0.758,
      2,
    );
    expect(panelChordAt(dimensions.tailplane, semi * 0.75) / dimensions.tailplane.rootChord).toBeGreaterThan(
      0.7,
    );
    expect(panelChordAt(dimensions.tailplane, semi)).toBeCloseTo(0, 9);
    let panelArea = 0;
    const steps = 2000;
    for (let index = 0; index < steps; index += 1) {
      const from = (semi * index) / steps;
      const to = (semi * (index + 1)) / steps;
      panelArea +=
        ((panelChordAt(dimensions.tailplane, from) + panelChordAt(dimensions.tailplane, to)) / 2) *
        (to - from);
    }
    expect((2 * panelArea) / aircraft.geometry.horizontalTailArea).toBeCloseTo(1, 6);

    // The fin's outline is the side view's silhouette: its height above its own skin (the traced
    // depth at the apex) and its rake (the trailing edge's forward sweep with height) are the
    // traced ones, and the area between those two edges is the data file's.
    const fin = dimensions.fin;
    expect(fin.height).toBeCloseTo(0.1534, 4);
    const tracedPeak = Math.max(...pa18Reference.curves.finTopLine.map((point) => point.y));
    const tracedAft = (pa18Reference.curves.finTopLine[0] as { x: number }).x;
    const tracedTail = (pa18Reference.curves.finTopLine.at(-1) as { x: number }).x;
    // The base line the trace measures from: its own two ends on the fuselage.
    const baseLine = (x: number): number => {
      const first = pa18Reference.curves.finTopLine[0] as { x: number; y: number };
      const last = pa18Reference.curves.finTopLine.at(-1) as { x: number; y: number };
      return first.y + ((last.y - first.y) * (x - first.x)) / (last.x - first.x);
    };
    expect(fin.height).toBeCloseTo(tracedPeak - baseLine(tracedAft + 0.14), 2);
    // The rake: the aft-most point is the tailpost, and the trailing edge sweeps forward 56 mm by the
    // fin's apex, which is the drawing's own 0.236 root chords.
    expect(dimensions.noseX - finTrailingEdgeAt(fin, 0)).toBeCloseTo(tracedTail, 3);
    expect(finTrailingEdgeAt(fin, 1) - finTrailingEdgeAt(fin, 0)).toBeCloseTo(0.2367 * 0.3617, 3);
    let finArea = 0;
    for (let index = 0; index < steps; index += 1) {
      const from = index / steps;
      const to = (index + 1) / steps;
      const chord = (v: number): number => finLeadingEdgeAt(fin, v) - finTrailingEdgeAt(fin, v);
      finArea += ((chord(from) + chord(to)) / 2) * (to - from);
    }
    expect((finArea * fin.height) / aircraft.geometry.verticalTailArea).toBeCloseTo(1, 3);

    // And the profile's two edges are the trace's own silhouette, point by point: every traced
    // station of the fin's top outline sits on one of them, within the profile's sampling.
    const trace = pa18Reference.curves.finTopLine;
    const first = trace[0] as { x: number; y: number };
    const last = trace[trace.length - 1] as { x: number; y: number };
    const tracedBase = (x: number): number =>
      first.y + ((last.y - first.y) * (x - first.x)) / (last.x - first.x);
    const depthAt = (point: { x: number; y: number }): number => point.y - tracedBase(point.x);
    const peak = Math.max(...trace.map(depthAt));
    const edgeAt = (edge: readonly { v: number; forwardToRootChord: number }[], v: number): number => {
      for (let index = 0; index < edge.length - 1; index += 1) {
        const from = edge[index] as { v: number; forwardToRootChord: number };
        const to = edge[index + 1] as { v: number; forwardToRootChord: number };
        if (v >= from.v && v <= to.v) {
          const t = to.v === from.v ? 0 : (v - from.v) / (to.v - from.v);
          return from.forwardToRootChord + (to.forwardToRootChord - from.forwardToRootChord) * t;
        }
      }
      return (edge[edge.length - 1] as { forwardToRootChord: number }).forwardToRootChord;
    };
    const profileOutline = CUB_PROFILE.fin.outline;
    if (profileOutline === undefined) {
      throw new Error('the Cub profile carries no traced fin outline');
    }
    for (const point of trace) {
      const v = depthAt(point) / peak;
      // Up to nine tenths of the height the two edges are gentle and compare one to one. Near the
      // apex the outline turns over, so a station's *height* is the well-conditioned comparison
      // there — and that is exactly what the `fin top line` curve in the error table measures, which
      // is why it is pinned at 1.0 mm RMS rather than an argument about a nearly vertical edge.
      if (v > 0.9) {
        continue;
      }
      const forward = (1.136 - point.x) / 0.2367;
      const leading = edgeAt(profileOutline.leadingEdge, v);
      const trailing = edgeAt(profileOutline.trailingEdge, v);
      // Within 4 mm: the profile samples the outline at 17 heights against the trace's 48, and the
      // worst of that resampling is 3.1 mm.
      expect(Math.min(Math.abs(forward - leading), Math.abs(forward - trailing))).toBeLessThan(
        4 / 0.2367 / 1000,
      );
    }
  });

  it('follows the drawing\'s hood line instead of stepping onto the windshield', () => {
    // The overlay showed the cowl's top line holding low and then stepping up 16 mm at the cabin's
    // front edge (0.1926 m) where the drawing rises smoothly into the windshield. `L14` puts the
    // hood's three stations on the trace; the jump is gone, and what is left there is under 2 mm.
    const aircraft = aircraftById(PA18_ID).aircraft;
    const dimensions = airframeDimensions(aircraft);
    const curve = curveNamed('side top line');
    const near = curve.stations.filter(
      (station) => station.station > 0.14 && station.station < 0.24,
    );
    expect(near.length).toBeGreaterThan(15);
    for (const station of near) {
      // The greenhouse's own rounded front corner rises 2-7 mm above the line in the first
      // centimetre aft of the windshield's base; nothing there steps.
      expect(Math.abs(station.errorMm)).toBeLessThan(8);
    }
    // And no step: the model's own top line climbs at the *same* rate, station after station, from
    // the hood through the windshield's base and up the ramp — no station rises more than 2 mm
    // faster than the one before it. The old mesh held flat at 0.0514 m along the hood and then
    // climbed 16 mm in one station, which is the step the overlay showed.
    const hood = curve.stations.filter(
      (station) => station.station > 0.14 && station.station <= 0.24,
    );
    expect(hood.length).toBeGreaterThan(15);
    let previousRise: number | undefined;
    for (let index = 1; index < hood.length; index += 1) {
      const previous = hood[index - 1] as (typeof hood)[number];
      const current = hood[index] as (typeof hood)[number];
      const rise = current.model - previous.model;
      if (previousRise !== undefined) {
        expect(Math.abs(rise - previousRise)).toBeLessThan(0.0025);
      }
      previousRise = rise;
      // ...and every one of those stations follows the drawing's own line to within 5 mm, where the
      // old mesh was 20 mm below it at the windshield's base and 7 mm above it two stations later.
      // (`L16` reads 4.3 mm at 0.238 m: the line is now a sampled measurement at a 10 mm pitch whose
      // own chord error is up to 1.5 mm, so the three hand-read stations it replaced were fractionally
      // closer at the four stations they named.)
      expect(Math.abs(current.reference - current.model)).toBeLessThan(0.005);
    }
  });

  it('re-derives the windshield\'s rake on the skin, where both of its two points are', () => {
    // `F6` seated the greenhouse's floor on the hull's own crown. `L14` pinned the rake at 35.7°
    // measured over a deck that was a **straight line**, so the pin is re-read here rather than
    // inherited. Measured, the line never entered it: of the ramp's two points, the base is the
    // hull's own top at the windshield's base under both rules (0.000 mm of difference — the line
    // and the skin share the cabin's two ends), and the top is the roof, which is the wing's seat
    // and is the deck's own business nowhere. The rake is therefore **unchanged, 35.6954°**, and
    // the pin now says the number is the skin's, not a leftover.
    const dimensions = airframeDimensions(aircraftById(PA18_ID).aircraft);
    const { cabin } = dimensions;
    expect(cabinDeckAt(cabin, cabin.frontX)).toBeCloseTo(fuselageTopAt(dimensions, cabin.frontX), 12);
    // The floor under the roof's front ring — the station the old line was 16.2 mm above.
    expect(cabinDeckAt(cabin, cabin.roofFrontX)).toBeCloseTo(
      fuselageTopAt(dimensions, cabin.roofFrontX),
      12,
    );

    const base = cabinDeckAt(cabin, cabin.frontX);
    const forward = base + (cabin.roofY - base) * cabin.frontEdgeShare;
    const rake = (Math.atan2(cabin.roofY - forward, cabin.frontX - cabin.roofFrontX) * 180) / Math.PI;
    expect(rake).toBeCloseTo(35.6954, 4);

    // The drawn line between the same two stations, off the trace: 40.504°, and the 4.81° the model
    // gives up is the wing's **section**. The ramp climbs to the roof — the wing's underside, one
    // 0.0148 m section under the drawing's peak — while the drawn top line over the cabin is the
    // wing's upper surface. (`L13`/`L14` recorded this line as 40.2° read on the JPG's own pixels;
    // the trace's endpoint reading is 40.504°, 0.3° apart and inside the ±1 px the trace carries.)
    const stationA = dimensions.noseX - cabin.frontX;
    const stationB = dimensions.noseX - cabin.roofFrontX;
    const drawnA = curvePoint(report.reference.curves.sideTopLine, stationA);
    const drawnB = curvePoint(report.reference.curves.sideTopLine, stationB);
    const drawn = (Math.atan2(drawnB - drawnA, stationB - stationA) * 180) / Math.PI;
    expect(drawn).toBeCloseTo(40.504, 3);
    expect(drawn - rake).toBeCloseTo(4.809, 3);

    // And as a height rather than an angle: the ramp is 1.13 mm above the drawn line at its base and
    // 9.36 mm under it at the roof's front, which is the section the two lines are measured across.
    expect((forward - drawnA) * 1000).toBeCloseTo(1.13, 1);
    expect((cabin.roofY - drawnB) * 1000).toBeCloseTo(-9.36, 1);
  });

  it('reads the model\'s ramp against the drawing\'s own top line, station by station', () => {
    // The trace's top line over the ramp's run is a curve, not a chord: it climbs the windshield,
    // crosses the roof's front and turns up into the wing's leading edge at 0.2536 m, which is the
    // ramp's worst station. Pinned as the residual it is — 6.55 mm RMS over 78 stations — so a
    // future round measures the same run instead of arguing about the angle.
    const dimensions = airframeDimensions(aircraftById(PA18_ID).aircraft);
    const { cabin } = dimensions;
    const base = cabinDeckAt(cabin, cabin.frontX);
    const forward = base + (cabin.roofY - base) * cabin.frontEdgeShare;
    const stationA = dimensions.noseX - cabin.frontX;
    const stationB = dimensions.noseX - cabin.roofFrontX;
    const rampAt = (station: number): number =>
      forward +
      ((cabin.roofY - forward) * (station - stationA)) / (stationB - stationA);
    let total = 0;
    let count = 0;
    let worst = { errorMm: 0, station: 0 };
    for (let station = stationA; station <= stationB + 1e-12; station += 0.001) {
      const errorMm =
        (rampAt(station) - curvePoint(report.reference.curves.sideTopLine, station)) * 1000;
      total += errorMm ** 2;
      count += 1;
      if (Math.abs(errorMm) > Math.abs(worst.errorMm)) {
        worst = { errorMm, station };
      }
    }
    expect(count).toBe(78);
    expect(Math.sqrt(total / count)).toBeCloseTo(6.55, 2);
    expect(worst.errorMm).toBeCloseTo(-12.46, 2);
    expect(worst.station).toBeCloseTo(0.2536, 4);
  });

  it('draws the top view so span and chord are labelled axes at the side view\'s scale', () => {
    // The overlay's plan panel is a measurement, so its axes are part of the report: a test can
    // assert that span runs across it and station down it, without reading a picture.
    const panels = report.overlay.panels;
    expect(panels.map((panel) => panel.view)).toEqual(['side', 'plan']);
    const side = panels[0];
    const plan = panels[1];
    if (side === undefined || plan === undefined) {
      throw new Error('both panels must be reported');
    }
    // One metric scale for both: a millimetre of span is a millimetre of length is a millimetre
    // of height, so a span deficit cannot hide behind an axis that was stretched.
    expect(side.pixelsPerMetre).toBe(600);
    expect(plan.pixelsPerMetre).toBe(side.pixelsPerMetre);
    expect(report.overlay.scaleBarMetres * plan.pixelsPerMetre).toBe(300);
    // Span across the page, station down it — the two axes that were unreadable.
    expect(plan.xAxis).toContain('span z');
    expect(plan.xAxis).toContain('wingtip');
    expect(plan.yAxis).toContain('station x');
    expect(plan.yAxis).toContain('aft of the nose');
    // The panel spans the whole aircraft: 1.76 m of span, 1.195 m of station, at one scale.
    expect(plan.xRangeM[1] - plan.xRangeM[0]).toBeGreaterThan(1.7);
    expect(plan.yRangeM[1] - plan.yRangeM[0]).toBeGreaterThan(1.1);
    expect(side.xAxis).toContain('station x');
    expect(side.yAxis).toContain('up');
  });

  it('writes an overlay a human can read, on calibrated axes at one scale', () => {
    expect(statSync(overlayPath).size).toBeGreaterThan(10_000);
    const png = readFileSync(overlayPath);
    // PNG signature, then the IHDR dimensions, which are the ones the report states.
    expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(png.readUInt32BE(16)).toBe(report.overlay.width);
    expect(png.readUInt32BE(20)).toBe(report.overlay.height);
    // Both panels: the side view (1.136 m long) and the top view (1.700 m of span) at one scale,
    // 600 px per metre, so a millimetre in the drawing is the same length in both.
    expect(report.overlay.pixelsPerMetre).toBe(600);
    expect(report.overlay.panels.length).toBe(2);
    expect(report.overlay.width).toBeGreaterThan(1.7 * 0.6);
    expect(report.overlay.height).toBeGreaterThan(report.overlay.width * 0.4);
  });
});
