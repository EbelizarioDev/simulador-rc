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
 * short; the planform curves' `x` residual therefore carries ~37 mm at the tail that no mesh can
 * remove without moving away from the published length. And the drawing's wing chord (0.2587 m) and
 * stabiliser chord (0.1695 m) are both larger than the data's published-derived 0.2471 m and
 * 0.1420 m: the published wing area is a governing fact, and the tail's area is the DWG's estimate,
 * which the file is not allowed to change from here — so those two curves' residuals are reported,
 * not chased. `L13` of `odd/tasks/pa18-super-cub.md` carries the split, per curve.
 *
 * **What this suite measures after `L13`.** The baseline it replaced was pinned at 35.9 mm, measured
 * through an instrument defect (`L13`: the union mask read its left operand's pixels, so the top line
 * never saw the wing); corrected, that same mesh is 37.7 mm over 613 stations with a 128.2 mm worst
 * station at the rudder's trailing edge. The mesh now sits at **18.3 mm**, with a 76.9 mm worst —
 * the drawing's own wingtip cap, which the published area does not allow the mesh to chase.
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

import { comparePa18 } from '../tools/fit/compare';

const outDir = process.env.PA18_FIT_OUT === undefined ? mkdtempSync(join(tmpdir(), 'pa18-fit-')) : null;
const overlayPath = process.env.PA18_FIT_OUT ?? join(outDir as string, 'pa18-fit-overlay.png');
// The scratch directory is this suite's own: it is removed unless a human asked for the overlay.
afterAll(() => {
  if (outDir !== null) {
    rmSync(outDir, { recursive: true, force: true });
  }
});
const report = comparePa18({ overlayPath });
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
    // Every station is a station: the planform reaches the panel's own tip.
    expect(curves.wingPlanform.at(-1)?.z).toBeCloseTo(0.85, 3);
    const exclusions = report.reference.provenance.exclusions.join(' ');
    expect(exclusions).toContain('propeller');
    expect(exclusions).toContain('tail wheel');
    expect(exclusions).toContain('registration number');
    const limits = report.reference.provenance.limits.join(' ');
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
    expect(top.rmsMm).toBeCloseTo(9.8, 1);
    // The tallest term is the rear canopy roof and the wing's trailing edge: the drawing's wing is
    // drawn with incidence (its upper surface falls to 0.110 m at the trailing edge) and the mesh's
    // section is symmetric on a flat seat, so that slope is the one thing this refit leaves.
    expect(top.worst.errorMm).toBeCloseTo(24.4, 1);
    expect(top.worst.station).toBeCloseTo(0.5345, 3);

    const belly = curveNamed('side belly line');
    expect(belly.rmsMm).toBeCloseTo(2.1, 1);
    // The drawing's one bump under the cabin — a step or a strut fitting, 11 mm below its own
    // belly line — is the worst station now.
    expect(belly.worst.errorMm).toBeCloseTo(11.1, 1);
    expect(belly.worst.station).toBeCloseTo(0.2547, 3);

    const fin = curveNamed('fin top line');
    expect(fin.rmsMm).toBeCloseTo(22.4, 1);
    // The fin's own height: the drawing's fin stands 0.150 m above its spine and the declared
    // 0.031 m² needs 0.2212 m, so the two drawings disagree by ~70 mm at the top and `L13` reports
    // it rather than bending `geometry.verticalTailArea` (out of bounds). The trailing edge itself
    // now follows the drawn rake to within a few millimetres.
    expect(fin.worst.errorMm).toBeCloseTo(57.6, 1);
    expect(fin.worst.station).toBeCloseTo(1.0807, 3);

    const wingLeading = curveNamed('wing leading edge');
    expect(wingLeading.rmsMm).toBeCloseTo(27.0, 1);
    // The drawing's rounded tip cap: its chord stays wide until the last per cent of the span,
    // while the drawn panel's corner has already narrowed. The wing's chord is the published area's.
    expect(wingLeading.worst.errorMm).toBeCloseTo(76.9, 1);
    expect(wingLeading.worst.station).toBeCloseTo(0.8455, 3);
    const wingTrailing = curveNamed('wing trailing edge');
    expect(wingTrailing.rmsMm).toBeCloseTo(18.5, 1);

    const tailplaneLeading = curveNamed('tailplane leading edge');
    // The stabiliser is now at the drawing's own station (its trailing edge 0.9757 L aft, carried
    // onto the published length), so what is left is the drawing's larger chord: 0.1695 m against
    // the data's 0.1420 m, 33 mm at the root.
    expect(tailplaneLeading.rmsMm).toBeCloseTo(54.2, 1);
    expect(tailplaneLeading.worst.errorMm).toBeCloseTo(63.9, 1);
    // The drawing's stabiliser is 0.457 m across and the data's 0.432 m, so the outermost stations
    // have no model edge at all: reported as unmeasured, never quietly dropped.
    expect(tailplaneLeading.skipped).toBe(2);
    const tailplaneTrailing = curveNamed('tailplane trailing edge');
    expect(tailplaneTrailing.rmsMm).toBeCloseTo(27.9, 1);
    expect(tailplaneTrailing.skipped).toBe(2);
    // The trailing edge's root residual **is** the drawing's own 3.3 % scale error: the model sits
    // on the station the top view's proportion gives when carried onto the published length, and
    // the raw comparison charges it the difference. Not a mesh error, and not chased.
    const carry = report.reference.provenance.carriedOnto.length / report.reference.provenance.calibration.topViewLength.metres;
    const rootStation = report.reference.curves.tailplanePlanform[0]?.trailingX ?? 0;
    expect(carry).toBeCloseTo(1.0338, 3);
    expect(Math.abs((tailplaneTrailing.stations[0]?.errorMm ?? 0) - (carry - 1) * rootStation * 1000)).toBeLessThan(3);

    // The one number a future round can argue with instead of the shape.
    expect(report.rmsMm).toBeCloseTo(18.3, 1);
    expect(report.worst.curve).toBe('wing leading edge');
    expect(report.worst.errorMm).toBeCloseTo(76.9, 1);
    expect(report.curves.reduce((total, curve) => total + curve.stations.length, 0)).toBe(613);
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
