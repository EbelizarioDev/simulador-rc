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
    expect(top.rmsMm).toBeCloseTo(35.4, 1);
    // The tallest term is the model's wing standing on the cabin's roof where the drawing's wing
    // root fairing has already blended into the spine.
    expect(top.worst.errorMm).toBeCloseTo(71.5, 1);
    expect(top.worst.station).toBeCloseTo(0.5596, 3);

    const belly = curveNamed('side belly line');
    expect(belly.rmsMm).toBeCloseTo(32.8, 1);
    // At the cowl: the drawing's blunt face is already full depth 64 mm behind the spinner, where
    // the model's hull is still the spinner's base ring.
    expect(belly.worst.errorMm).toBeCloseTo(52.4, 1);
    expect(belly.worst.station).toBeCloseTo(0.0637, 3);

    const fin = curveNamed('fin top line');
    expect(fin.rmsMm).toBeCloseTo(50.4, 1);
    // The drawing's rudder closes its top with a long rounded edge; the model's is the flat top
    // edge of two plates, 128 mm above the drawing's outline at the trailpost.
    expect(fin.worst.errorMm).toBeCloseTo(128.2, 1);
    expect(fin.worst.station).toBeCloseTo(1.131, 3);

    const wingLeading = curveNamed('wing leading edge');
    expect(wingLeading.rmsMm).toBeCloseTo(27.0, 1);
    expect(wingLeading.worst.station).toBeCloseTo(0.8455, 3);
    const wingTrailing = curveNamed('wing trailing edge');
    expect(wingTrailing.rmsMm).toBeCloseTo(18.5, 1);

    const tailplaneLeading = curveNamed('tailplane leading edge');
    expect(tailplaneLeading.rmsMm).toBeCloseTo(80.8, 1);
    // The drawing's stabiliser is 0.457 m across and the data's 0.432 m, so the outermost stations
    // have no model edge at all: reported as unmeasured, never quietly dropped.
    expect(tailplaneLeading.skipped).toBe(2);
    const tailplaneTrailing = curveNamed('tailplane trailing edge');
    expect(tailplaneTrailing.rmsMm).toBeCloseTo(34.7, 1);

    // The one number a future round can argue with instead of the shape.
    expect(report.rmsMm).toBeCloseTo(35.9, 1);
    expect(report.worst.curve).toBe('fin top line');
    expect(report.worst.errorMm).toBeCloseTo(128.2, 1);
    expect(report.curves.reduce((total, curve) => total + curve.stations.length, 0)).toBe(613);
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
    expect(report.overlay.width).toBeGreaterThan(1.7 * 0.6);
    expect(report.overlay.height).toBeGreaterThan(report.overlay.width * 0.4);
  });
});
