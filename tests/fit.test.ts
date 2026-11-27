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
  CUB_PROFILE,
  airframeDimensions,
  finLeadingEdgeAt,
  finTrailingEdgeAt,
  panelChordAt,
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
    expect(top.rmsMm).toBeCloseTo(9.7, 1);
    // The tallest term is the wing's seat and its trailing edge: the drawing's wing is drawn with
    // incidence (its upper surface falls to 0.110 m at the trailing edge) and the mesh's section is
    // symmetric on a flat seat, so that slope is the one thing this refit leaves. The drawing's
    // hood, which used to jump 16 mm onto the windshield at 0.193 m, now rises on its own line:
    // `L14` took the hood's three stations off the trace.
    expect(top.worst.errorMm).toBeCloseTo(25.1, 1);
    expect(top.worst.station).toBeCloseTo(0.5345, 3);

    const belly = curveNamed('side belly line');
    expect(belly.rmsMm).toBeCloseTo(2.1, 1);
    // The drawing's one bump under the cabin — a step or a strut fitting, 11 mm below its own
    // belly line — is the worst station.
    expect(belly.worst.errorMm).toBeCloseTo(10.8, 1);
    expect(belly.worst.station).toBeCloseTo(0.2547, 3);

    const fin = curveNamed('fin top line');
    // The fin is the drawing's own silhouette now: measured against the traced outline it is 1.0 mm
    // over its whole run, and the worst station is the last one, at the tailpost, where the mask's
    // pixel grid is 1 mm short of the published length. `L13` read 22.4 mm here because the fin
    // stood 0.2212 m above its skin where the drawing stands 0.1534 m.
    expect(fin.rmsMm).toBeCloseTo(1.0, 1);
    expect(fin.worst.errorMm).toBeCloseTo(3.4, 1);
    expect(fin.worst.station).toBeCloseTo(1.136, 3);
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
    expect(wingTrailing.rmsMm).toBeCloseTo(18.5, 1);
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

    // The one number a future round can argue with instead of the shape.
    expect(report.rmsMm).toBeCloseTo(15.8, 1);
    expect(report.worst.curve).toBe('wing leading edge');
    expect(report.worst.errorMm).toBeCloseTo(76.9, 1);
    expect(report.curves.reduce((total, curve) => total + curve.stations.length, 0)).toBe(614);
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
      // ...and every one of those stations follows the drawing's own line to within 4 mm, where the
      // old mesh was 20 mm below it at the windshield's base and 7 mm above it two stations later.
      expect(Math.abs(current.reference - current.model)).toBeLessThan(0.004);
    }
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
