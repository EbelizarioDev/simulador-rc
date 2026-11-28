/**
 * The comparison: the drawing's curves against the built mesh's silhouette.
 *
 * This is the instrument `odd/tasks/pa18-super-cub.md` S5 asks for. Until it existed, every
 * fidelity round was judged by the owner's eye, because the render tests assert *our reading* of
 * the numbers and can therefore be green while the shape is wrong. Here the two sides are
 * different in kind: one is a curve measured off the owner's three-view and carried onto FMS's
 * published span and length, the other is the silhouette of the triangles the viewer draws. The
 * difference between them is a length in millimetres, station by station.
 *
 * **What is measured, and in which direction.**
 *
 * - `side top line` — metres of height at a station aft of the nose. The reference is the
 *   airframe's uppermost ink in that column of the drawing's side view; the model is the
 *   silhouette's uppermost triangle.
 * - `side belly line` — the same, from below: the reference is the hull's belly ink, the model the
 *   fuselage's lowest triangle.
 * - `fin top line` — the same height read on the fin and rudder outline alone. Its reference comes
 *   from the drawing's *second* side view, because the first one's fin is cropped by the image's top
 *   edge: the outline is one drawing mirrored, and the JSON says by how much and with what check.
 * - `wing leading edge`, `wing trailing edge`, `tailplane leading edge`, `tailplane trailing edge`
 *   — metres aft of the nose at a spanwise station, from the drawing's top view against the model's
 *   plan silhouette.
 * - `fuselage half width` — **metres out from the centreline** at a station aft of the nose: the
 *   drawing's plan-view outline against the model's plan silhouette. This is the one measurement the
 *   side views cannot make and the reason a hull can match a side view to 16 mm and still read as the
 *   wrong aircraft: every other curve here is a length in the side plane or a station in the plan
 *   plane, and none of them is breadth.
 *
 * Every error is `model - reference`, so a positive number means the mesh sits **higher** (side
 * curves) or **further aft** (planform curves) than the drawing. An RMS is over the stations a
 * curve has; a station where the reference has a curve and the model has nothing is counted as
 * `skipped`, never as a pass — that is how a mesh that is too small shows up.
 *
 * **The overlay** is one PNG with both views on calibrated axes at one scale, the reference in blue
 * and the model in red, drawn from the very numbers the report returns. A bend in a curve and a
 * bend in the picture are therefore the same fact, and the parent can look at the result on a
 * machine with no GPU.
 */

import { writeFileSync } from 'node:fs';

import { aircraftById, PA18_ID } from '../../src/data/aircraft/registry';
import {
  BLACK,
  GREY,
  LIGHT_GREY,
  MODEL_RED,
  REFERENCE_BLUE,
  createCanvas,
  drawLine,
  drawPolyline,
  drawRule,
  drawText,
  encodePng,
  fillRect,
  type Canvas,
  type Colour,
} from './png';
import {
  pa18Reference,
  type Pa18Reference,
  type PlanWidthStation,
  type PlanformStation,
  type SideStation,
} from './reference';
import {
  DEFAULT_PX_PER_METRE,
  SILHOUETTE_GROUPS,
  buildSilhouettes,
  maskLength,
  maskSpan,
  type Mask,
} from './silhouette';

/**
 * How far the top view's longitudinal stations are carried onto the published length.
 *
 * The top view is calibrated by the **span** (one published figure per view, `L12`), and it draws the
 * aircraft 1.0988 m long against the published 1.136 m: a station read off it is short by exactly this
 * factor, so a mesh that sits on the published length is that far from the raw station. `carry` is
 * what separates the drawing's own scale error from the mesh's shape in every planform residual.
 */
export function carryFactor(reference: Pa18Reference = pa18Reference): number {
  return (
    reference.provenance.carriedOnto.length /
    reference.provenance.calibration.topViewLength.metres
  );
}

/** One station's comparison: the two numbers and their difference in millimetres. */
export interface StationError {
  /** Metres aft of the nose (side curves) or metres out from the centreline (planforms). */
  readonly station: number;
  readonly reference: number;
  readonly model: number;
  /** `model - reference` in millimetres. */
  readonly errorMm: number;
}

/** One curve's comparison. */
export interface CurveError {
  readonly name: string;
  /** The station's axis: `x` aft of the nose, or `z` out from the centreline. */
  readonly axis: 'x' | 'z';
  readonly stations: readonly StationError[];
  readonly rmsMm: number;
  readonly worst: StationError;
  /** Stations the reference has and the model's silhouette does not: never silently dropped. */
  readonly skipped: number;
  /**
   * The part of this curve's residual that is **the drawing's own scale error**, mm RMS.
   *
   * The top view is calibrated by the published span and is 3.3 % short in length, so every
   * longitudinal station read off it is compared `station * carry` away from where the mesh — which
   * has to sit on the published length — puts it. That is a floor no mesh can remove without moving
   * off the published figures, so it is reported apart from the shape: `rmsMm` is the whole
   * residual, this is the drawing's share, and `shapeRmsMm` is what is left for the mesh.
   */
  readonly floorRmsMm: number;
  /** `model - reference - floor`, mm RMS: the part of the residual that is ours. */
  readonly shapeRmsMm: number;
  /** The largest part of the residual that is not the drawing's scale error, in millimetres. */
  readonly shapeWorstMm: number;
}

export interface FitReport {
  readonly aircraft: string;
  readonly reference: Pa18Reference;
  readonly silhouette: {
    readonly spanM: number;
    readonly lengthM: number;
    readonly trianglesRasterised: number;
    readonly pxPerMetre: number;
    readonly parts: readonly string[];
  };
  readonly curves: readonly CurveError[];
  /** The top view's longitudinal carry onto the published length (`carryFactor`). */
  readonly carry: number;
  /** The RMS over every station of every curve, in millimetres. */
  readonly rmsMm: number;
  readonly worst: { readonly curve: string; readonly station: number; readonly errorMm: number };
  readonly overlay: {
    readonly path?: string;
    readonly width: number;
    readonly height: number;
    readonly pixelsPerMetre: number;
    /** Both panels' axes, in metres and in words: the plan panel is readable by contract. */
    readonly panels: readonly OverlayPanel[];
    /** The length of the scale bar drawn in both panels. */
    readonly scaleBarMetres: number;
  };
  /** The whole comparison as a table, for a log entry or a failure message. */
  summary(): string;
}

export interface CompareOptions {
  /** Write the overlay PNG here. The parent reads this path; a test writes into a temp directory. */
  readonly overlayPath?: string;
  /** Millimetres per pixel of the silhouette masks. */
  readonly pxPerMetre?: number;
}

const OVERLAY_PX_PER_METRE = 600;

function rms(values: readonly number[]): number {
  if (values.length === 0) {
    return 0;
  }
  return Math.sqrt(values.reduce((total, value) => total + value * value, 0) / values.length);
}

function curveError(
  name: string,
  axis: 'x' | 'z',
  stations: readonly StationError[],
  skipped: number,
  floorMm: (station: StationError) => number,
): CurveError {
  if (stations.length === 0) {
    throw new Error(`compare: no stations measured for "${name}"`);
  }
  let worst = stations[0] as StationError;
  for (const station of stations) {
    if (Math.abs(station.errorMm) > Math.abs(worst.errorMm)) {
      worst = station;
    }
  }
  const floors = stations.map(floorMm);
  const shapes = stations.map((station, index) => station.errorMm - (floors[index] as number));
  return {
    name,
    axis,
    stations,
    rmsMm: rms(stations.map((station) => station.errorMm)),
    worst,
    skipped,
    floorRmsMm: rms(floors),
    shapeRmsMm: rms(shapes),
    shapeWorstMm: shapes.reduce((largest, value) => (Math.abs(value) > Math.abs(largest) ? value : largest), 0),
  };
}

/** A side curve: the reference's own stations, against a per-column read of the mask. */
function measureSideCurve(
  name: string,
  reference: readonly SideStation[],
  read: (x: number) => number | null,
): CurveError {
  const stations: StationError[] = [];
  let skipped = 0;
  for (const point of reference) {
    const model = read(point.x);
    if (model === null) {
      skipped += 1;
      continue;
    }
    stations.push({
      station: point.x,
      reference: point.y,
      model,
      errorMm: (model - point.y) * 1000,
    });
  }
  // The side view is the view the published length calibrates, so it carries no floor at all.
  return curveError(name, 'x', stations, skipped, () => 0);
}

/** A planform curve: the reference's own stations, against the mask's edge at that spanwise row. */
function measurePlanform(
  name: string,
  reference: readonly PlanformStation[],
  read: (z: number) => number | null,
  edge: 'leadingX' | 'trailingX',
): CurveError {
  const stations: StationError[] = [];
  let skipped = 0;
  for (const point of reference) {
    const model = read(point.z);
    if (model === null) {
      skipped += 1;
      continue;
    }
    const target = point[edge];
    stations.push({
      station: point.z,
      reference: target,
      model,
      errorMm: (model - target) * 1000,
    });
  }
  // A planform station is an **x** station read off the top view, which is drawn 3.3 % short in
  // length: that carry is the floor, and the mesh is charged for it only in `rmsMm`.
  const carry = carryFactor();
  return curveError(name, 'z', stations, skipped, (station) => station.reference * (carry - 1) * 1000);
}

/**
 * The hull's plan width: the reference's own stations, against the plan mask's half width there.
 *
 * The residual is `model - reference`, and its **floor** is the drawing's own scale error, measured
 * rather than assumed: the top view is calibrated by the span and draws the aircraft 3.3 % short in
 * length, so the trace's station `x` is the aircraft's `x / carry`. A mesh on the published length
 * therefore reads the hull of `x * carry` at station `x`, which at the taper's own slope is
 * `slope * x * (1 / carry - 1)` wider than the trace — that is the floor, and what is left after it
 * is the shape.
 */
function measurePlanWidth(
  name: string,
  reference: readonly PlanWidthStation[],
  read: (x: number) => number | null,
): CurveError {
  const stations: StationError[] = [];
  let skipped = 0;
  for (const point of reference) {
    const model = read(point.x);
    if (model === null) {
      skipped += 1;
      continue;
    }
    stations.push({
      station: point.x,
      reference: point.halfWidth,
      model,
      errorMm: (model - point.halfWidth) * 1000,
    });
  }
  const carry = carryFactor();
  /**
   * The trace's own curve at an arbitrary station, interpolated between its rows.
   *
   * The floor is then **exact** rather than a slope: the top view's station `x` is the aircraft's
   * `x / carry`, so the width the drawing puts at `x / carry` is what a mesh sitting on the published
   * length should read at `x`. That holds at the two steps the read has, which a slope cannot model
   * and which are worth the most of any station here.
   */
  const at = (x: number): number => {
    const first = reference[0];
    const last = reference[reference.length - 1];
    if (first === undefined || last === undefined) {
      return 0;
    }
    if (x <= first.x) {
      return first.halfWidth;
    }
    if (x >= last.x) {
      return last.halfWidth;
    }
    for (let index = 0; index < reference.length - 1; index += 1) {
      const a = reference[index] as PlanWidthStation;
      const b = reference[index + 1] as PlanWidthStation;
      if (x <= b.x) {
        const run = b.x - a.x;
        return run === 0 ? a.halfWidth : a.halfWidth + ((b.halfWidth - a.halfWidth) * (x - a.x)) / run;
      }
    }
    return last.halfWidth;
  };
  return curveError(name, 'x', stations, skipped, (station) =>
    (at(station.station / carry) - at(station.station)) * 1000,
  );
}

/** A mask **row** read at a fixed step, as a polyline to draw: a planform's outline. */
function maskRowCurve(
  mask: Mask,
  read: (mask: Mask, at: number) => number | null,
  stepM: number,
): { x: number; y: number }[] {
  const points: { x: number; y: number }[] = [];
  for (let z = mask.minY; z <= mask.maxY; z += stepM) {
    const x = read(mask, z);
    if (x !== null) {
      points.push({ x: z, y: x });
    }
  }
  return points;
}

/** A mask column read at a fixed step, as a polyline to draw. */
function maskCurve(
  mask: Mask,
  read: (mask: Mask, at: number) => number | null,
  stepM: number,
): { x: number; y: number }[] {
  const points: { x: number; y: number }[] = [];
  for (let x = mask.minX; x <= mask.maxX; x += stepM) {
    const y = read(mask, x);
    if (y !== null) {
      points.push({ x, y });
    }
  }
  return points;
}

interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

function boundPoints(points: readonly { x: number; y: number }[]): Bounds {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const point of points) {
    if (point.x < minX) minX = point.x;
    if (point.x > maxX) maxX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.y > maxY) maxY = point.y;
  }
  return { minX, maxX, minY, maxY };
}

function padBounds(bounds: Bounds, pad: number): Bounds {
  return {
    minX: bounds.minX - pad,
    maxX: bounds.maxX + pad,
    minY: bounds.minY - pad,
    maxY: bounds.maxY + pad,
  };
}

/** One panel of the overlay: its world box, where it sits, and what its axes are. */
interface Panel {
  readonly view: 'side' | 'plan';
  readonly bounds: Bounds;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly flipY: boolean;
  readonly title: string;
  /** The axis a reader measures across the page. */
  readonly xLabel: string;
  /** The axis a reader measures down the page. */
  readonly yLabel: string;
}

/**
 * A panel as the report states it: both axes, in metres and in words.
 *
 * The top-view panel is a measurement, not decoration, so what its axes *are* is part of the
 * instrument's output: a test can assert that the plan panel is the same scale as the side view and
 * that its horizontal axis is the span and its vertical axis the station, instead of trusting a
 * picture nobody can read.
 */
export interface OverlayPanel {
  readonly view: 'side' | 'plan';
  readonly title: string;
  /** e.g. `span z out from the centreline, metres (wingtip to wingtip)`. */
  readonly xAxis: string;
  /** e.g. `station x aft of the nose, metres (nose at the top, tail at the bottom)`. */
  readonly yAxis: string;
  readonly pixelsPerMetre: number;
  readonly xRangeM: readonly [number, number];
  readonly yRangeM: readonly [number, number];
}

function drawPanelFrame(canvas: Canvas, panel: Panel, pixelsPerMetre: number): void {
  const { bounds, left, top, width, height, flipY } = panel;
  const toX = (x: number): number => left + (x - bounds.minX) * pixelsPerMetre;
  const toY = (y: number): number =>
    flipY ? top + (y - bounds.minY) * pixelsPerMetre : top + (bounds.maxY - y) * pixelsPerMetre;

  // A light grid every 50 mm, a labelled tick every 100 mm: one scale for every panel.
  const step = 0.05;
  const firstX = Math.ceil(bounds.minX / step) * step;
  for (let x = firstX; x <= bounds.maxX; x += step) {
    const column = Math.round(toX(x));
    drawRule(canvas, column, top, column, top + height, LIGHT_GREY, 2, 4);
  }
  const firstY = Math.ceil(bounds.minY / step) * step;
  for (let y = firstY; y <= bounds.maxY; y += step) {
    const row = Math.round(toY(y));
    drawRule(canvas, left, row, left + width, row, LIGHT_GREY, 2, 4);
  }
  // The frame.
  for (const [x0, y0, x1, y1] of [
    [left, top, left + width, top],
    [left, top + height, left + width, top + height],
    [left, top, left, top + height],
    [left + width, top, left + width, top + height],
  ] as const) {
    drawLine(canvas, x0, y0, x1, y1, GREY);
  }
  // Labelled ticks, in metres, to two decimals. Both labels are placed clear of the frame.
  const tick = 0.1;
  const firstTickX = Math.ceil(bounds.minX / tick) * tick;
  for (let x = firstTickX; x <= bounds.maxX; x += tick) {
    const column = Math.round(toX(x));
    drawLine(canvas, column, top + height, column, top + height + 4, BLACK);
    const text = x.toFixed(2);
    const half = (text.length * 6) / 2;
    drawText(canvas, column - half, top + height + 8, text, BLACK, 1);
  }
  const firstTickY = Math.ceil(bounds.minY / tick) * tick;
  for (let y = firstTickY; y <= bounds.maxY; y += tick) {
    const row = Math.round(toY(y));
    drawLine(canvas, left - 4, row, left, row, BLACK);
    const text = y.toFixed(2);
    drawText(canvas, left - 8 - text.length * 6, row - 3, text, BLACK, 1);
  }
  drawText(canvas, left, top - 30, panel.title, BLACK, 2);
  drawText(canvas, left - 64, top - 14, panel.yLabel, GREY, 1);
  const xHalf = (panel.xLabel.length * 6) / 2;
  drawText(canvas, left + width / 2 - xHalf, top + height + 22, panel.xLabel, GREY, 1);
}

function plot(
  canvas: Canvas,
  panel: Panel,
  pixelsPerMetre: number,
  points: readonly { x: number; y: number }[],
  colour: Colour,
): void {
  const { bounds, left, top, flipY } = panel;
  const mapped = points.map((point) => ({
    x: left + (point.x - bounds.minX) * pixelsPerMetre,
    y: flipY
      ? top + (point.y - bounds.minY) * pixelsPerMetre
      : top + (bounds.maxY - point.y) * pixelsPerMetre,
  }));
  drawPolyline(canvas, mapped, colour);
}

/** A dimension line with end ticks and its value, drawn on a panel. */
function drawDimension(
  canvas: Canvas,
  panel: Panel,
  pixelsPerMetre: number,
  from: { x: number; y: number },
  to: { x: number; y: number },
  label: string,
  colour: Colour,
): void {
  const { bounds, left, top, flipY } = panel;
  const toX = (x: number): number => left + (x - bounds.minX) * pixelsPerMetre;
  const toY = (y: number): number =>
    flipY ? top + (y - bounds.minY) * pixelsPerMetre : top + (bounds.maxY - y) * pixelsPerMetre;
  const x0 = toX(from.x);
  const y0 = toY(from.y);
  const x1 = toX(to.x);
  const y1 = toY(to.y);
  drawLine(canvas, x0, y0, x1, y1, colour);
  const tick = 5;
  drawLine(canvas, x0 - tick, y0 - tick, x0 + tick, y0 + tick, colour);
  drawLine(canvas, x1 - tick, y1 - tick, x1 + tick, y1 + tick, colour);
  drawText(canvas, (x0 + x1) / 2 - (label.length * 6) / 2, y0 - 12, label, colour, 1);
}

/**
 * What makes the top view readable: the axes named, the fuselage's own plan under the panels, the
 * centreline, and the span and chord dimensioned.
 *
 * The first overlay's plan panel drew two pairs of curves on axes titled `Z (M)` and `X (M)` with
 * nothing else, and they were unreadable: a wing 1.70 m across and 0.25 m deep looks like a long
 * thin bar, and no label said which way round it was. The panel is still at **one metric scale with
 * the side view**, because a scale deficit has to be visible as a scale deficit; what is added is the
 * reading: span across, station down, the aircraft's own plan drawn grey between the outline pairs,
 * the centreline, and the span, chord and stabiliser span dimensioned from the drawing's curves.
 */
function drawPlanAnnotations(
  canvas: Canvas,
  panel: Panel,
  pixelsPerMetre: number,
  reference: Pa18Reference,
  hull: {
    readonly leading: readonly { x: number; y: number }[];
    readonly trailing: readonly { x: number; y: number }[];
  },
): void {
  const wingTips = reference.curves.wingPlanform;
  const tipZ = wingTips.length === 0 ? 0.85 : (wingTips[wingTips.length - 1] as PlanformStation).z;
  const root = wingTips[0];
  const tailRoot = reference.curves.tailplanePlanform[0];
  const tailTipStation = reference.curves.tailplanePlanform;
  const tailTipZ =
    tailTipStation.length === 0
      ? 0.216
      : (tailTipStation[tailTipStation.length - 1] as PlanformStation).z;
  const wingChord = root === undefined ? 0 : root.trailingX - root.leadingX;
  const wingLeading = root?.leadingX ?? 0;
  const wingTrailing = root?.trailingX ?? 0;
  const tailLeading = tailRoot?.leadingX ?? 0;
  const tailTrailing = tailRoot?.trailingX ?? 0;

  // The fuselage's plan, grey and labelled: the part that says which way is spanwise. The label
  // sits beside the hull with a leader to its edge, so it names the grey lines and nothing else.
  plot(canvas, panel, pixelsPerMetre, hull.leading, GREY);
  plot(canvas, panel, pixelsPerMetre, hull.trailing, GREY);
  const labelRow = panel.top + (panel.bounds.maxY - 0.66) * pixelsPerMetre;
  const labelColumn = panel.left + (0.085 - panel.bounds.minX) * pixelsPerMetre;
  drawLine(canvas, labelColumn - 24, labelRow, labelColumn - 4, labelRow, GREY);
  drawText(canvas, labelColumn, labelRow - 3, 'MODEL FUSELAGE (PLAN)', GREY, 1);

  // The centreline, dashed, in the panel's own middle.
  const centre = panel.left + (0 - panel.bounds.minX) * pixelsPerMetre;
  drawRule(canvas, centre, panel.top, centre, panel.top + panel.height, GREY, 3, 5);
  drawText(canvas, centre + 4, panel.top + 6, 'CENTRELINE Z = 0', GREY, 1);

  // Span across the page, below the wing: the number a span deficit has to show up in.
  const spanRow = wingTrailing + 0.06;
  drawDimension(
    canvas,
    panel,
    pixelsPerMetre,
    { x: -tipZ, y: spanRow },
    { x: tipZ, y: spanRow },
    `WING SPAN ${(2 * tipZ).toFixed(3)} M (TIP TO TIP)`,
    REFERENCE_BLUE,
  );
  // Chord down the page, at a station inside the panel: the other axis, named.
  drawDimension(
    canvas,
    panel,
    pixelsPerMetre,
    { x: 0.55, y: wingLeading },
    { x: 0.55, y: wingTrailing },
    `WING CHORD ${wingChord.toFixed(3)} M`,
    REFERENCE_BLUE,
  );
  // The stabiliser, so a shrunken tail is a shrunken tail.
  drawDimension(
    canvas,
    panel,
    pixelsPerMetre,
    { x: -tailTipZ, y: tailTrailing + 0.05 },
    { x: tailTipZ, y: tailTrailing + 0.05 },
    `STABILISER SPAN ${(2 * tailTipZ).toFixed(3)} M`,
    REFERENCE_BLUE,
  );
  // Drawn inside the stabiliser's own rectangular centre, where the chord it states is the chord
  // the outline has — not out at a tip where the planform has already narrowed.
  drawDimension(
    canvas,
    panel,
    pixelsPerMetre,
    { x: -0.05, y: tailLeading },
    { x: -0.05, y: tailTrailing },
    `STAB CHORD ${(tailTrailing - tailLeading).toFixed(3)} M`,
    REFERENCE_BLUE,
  );
}

/** Build the overlay PNG: both views, one scale, calibrated axes, the numbers on it. */
function drawOverlay(
  reference: Pa18Reference,
  side: {
    readonly top: readonly { x: number; y: number }[];
    readonly belly: readonly { x: number; y: number }[];
    readonly fin: readonly { x: number; y: number }[];
  },
  plan: {
    readonly wingLeading: readonly { x: number; y: number }[];
    readonly wingTrailing: readonly { x: number; y: number }[];
    readonly tailLeading: readonly { x: number; y: number }[];
    readonly tailTrailing: readonly { x: number; y: number }[];
    readonly hullLeading: readonly { x: number; y: number }[];
    readonly hullTrailing: readonly { x: number; y: number }[];
    /** The hull's plan outline as (span, station) points, both sides, drawing and model. */
    readonly hullWidthReference: readonly { x: number; y: number }[];
    readonly hullWidthModel: readonly { x: number; y: number }[];
  },
  numbers: readonly string[],
): {
  png: Buffer;
  width: number;
  height: number;
  pixelsPerMetre: number;
  panels: readonly OverlayPanel[];
} {
  const scale = OVERLAY_PX_PER_METRE;
  const referenceTop = reference.curves.sideTopLine.map((point) => ({ x: point.x, y: point.y }));
  const referenceBelly = reference.curves.sideBellyLine.map((point) => ({ x: point.x, y: point.y }));
  const referenceFin = reference.curves.finTopLine.map((point) => ({ x: point.x, y: point.y }));

  const sideBounds = padBounds(
    boundPoints([
      ...referenceTop,
      ...referenceBelly,
      ...referenceFin,
      ...side.top,
      ...side.belly,
      ...side.fin,
    ]),
    0.03,
  );
  // The top view is drawn the way a drawing draws it: span across the page, stations down it.
  const referenceWing = reference.curves.wingPlanform;
  const referenceTail = reference.curves.tailplanePlanform;
  const wingPoints = [
    ...referenceWing.map((p) => ({ x: p.z, y: p.leadingX })),
    ...referenceWing.map((p) => ({ x: -p.z, y: p.trailingX })),
  ];
  const tailPoints = [
    ...referenceTail.map((p) => ({ x: p.z, y: p.leadingX })),
    ...referenceTail.map((p) => ({ x: -p.z, y: p.trailingX })),
  ];
  const planBounds = padBounds(
    boundPoints([
      ...wingPoints,
      ...tailPoints,
      ...plan.wingLeading,
      ...plan.wingTrailing,
      ...plan.tailLeading,
      ...plan.tailTrailing,
      ...plan.hullLeading,
      ...plan.hullTrailing,
      ...plan.hullWidthReference,
      ...plan.hullWidthModel,
    ]),
    0.03,
  );

  const marginLeft = 86;
  const marginRight = 24;
  const marginTop = 56;
  const marginBottom = 40;
  const gap = 34;
  const legendHeight = 22;

  const sideWidth = (sideBounds.maxX - sideBounds.minX) * scale;
  const sideHeight = (sideBounds.maxY - sideBounds.minY) * scale;
  const planWidth = (planBounds.maxX - planBounds.minX) * scale;
  const planHeight = (planBounds.maxY - planBounds.minY) * scale;

  // The axis title, the legend row, the scale bar, then the numbers: four rows below the side
  // panel's own axis, so a label never sits on a tick label.
  const legendBlock = marginBottom + 26 + legendHeight + 18 + numbers.length * 10;
  const width = Math.ceil(marginLeft + Math.max(sideWidth, planWidth) + marginRight);
  const height = Math.ceil(
    marginTop + sideHeight + legendBlock + gap + planHeight + marginBottom,
  );
  const canvas = createCanvas(width, height, [255, 255, 255]);

  const sidePanel: Panel = {
    view: 'side',
    bounds: sideBounds,
    left: marginLeft,
    top: marginTop,
    width: sideWidth,
    height: sideHeight,
    flipY: false,
    title: 'SIDE VIEW - BOTH PANELS AT ONE SCALE, 600 PX/M',
    xLabel: 'STATION X (M) AFT OF NOSE',
    yLabel: 'Y (M) UP',
  };
  const planPanel: Panel = {
    view: 'plan',
    bounds: planBounds,
    left: marginLeft,
    top: marginTop + sideHeight + legendBlock + gap,
    width: planWidth,
    height: planHeight,
    flipY: true,
    title: 'TOP VIEW (PLAN) - SPAN ACROSS, STATION DOWN, SAME 600 PX/M',
    xLabel: 'SPAN Z (M) OUT FROM THE CENTRELINE, WINGTIP TO WINGTIP',
    yLabel: 'X (M) AFT, DOWN',
  };

  drawPanelFrame(canvas, sidePanel, scale);
  drawPanelFrame(canvas, planPanel, scale);

  // The reference in blue, the model in red: two colours, one meaning each, both panels.
  plot(canvas, sidePanel, scale, referenceTop, REFERENCE_BLUE);
  plot(canvas, sidePanel, scale, referenceBelly, REFERENCE_BLUE);
  plot(canvas, sidePanel, scale, referenceFin, REFERENCE_BLUE);
  plot(canvas, sidePanel, scale, side.top, MODEL_RED);
  plot(canvas, sidePanel, scale, side.belly, MODEL_RED);
  plot(canvas, sidePanel, scale, side.fin, MODEL_RED);
  // Name the side panel's curves, on the drawing they belong to.
  drawText(canvas, sidePanel.left + 8, sidePanel.top + 8, 'TOP LINE / BELLY / FIN', GREY, 1);

  const mirror = (points: readonly { x: number; y: number }[]) =>
    points.map((point) => ({ x: -point.x, y: point.y }));
  for (const sideSign of [1, -1]) {
    const flip = (points: readonly { x: number; y: number }[]) =>
      sideSign === 1 ? points : mirror(points);
    plot(canvas, planPanel, scale, flip(referenceWing.map((p) => ({ x: p.z, y: p.leadingX }))), REFERENCE_BLUE);
    plot(canvas, planPanel, scale, flip(referenceWing.map((p) => ({ x: p.z, y: p.trailingX }))), REFERENCE_BLUE);
    plot(canvas, planPanel, scale, flip(referenceTail.map((p) => ({ x: p.z, y: p.leadingX }))), REFERENCE_BLUE);
    plot(canvas, planPanel, scale, flip(referenceTail.map((p) => ({ x: p.z, y: p.trailingX }))), REFERENCE_BLUE);
    plot(canvas, planPanel, scale, flip(plan.wingLeading), MODEL_RED);
    plot(canvas, planPanel, scale, flip(plan.wingTrailing), MODEL_RED);
    plot(canvas, planPanel, scale, flip(plan.tailLeading), MODEL_RED);
    plot(canvas, planPanel, scale, flip(plan.tailTrailing), MODEL_RED);
  }
  // The hull's breadth, in the plan view, in both colours: the drawing's outline and the model's, so a
  // cowl that is too narrow or a tail that tapers like another aircraft's is a picture and not a table.
  plot(canvas, planPanel, scale, plan.hullWidthReference, REFERENCE_BLUE);
  plot(canvas, planPanel, scale, plan.hullWidthModel, MODEL_RED);
  drawPlanAnnotations(
    canvas,
    planPanel,
    scale,
    reference,
    { leading: plan.hullLeading, trailing: plan.hullTrailing },
  );

  // Legend, a scale bar and the numbers, so the picture carries its own reading.
  const legendY = marginTop + sideHeight + marginBottom + 14;
  fillRect(canvas, marginLeft, legendY - 3, 26, 2, REFERENCE_BLUE);
  drawText(canvas, marginLeft + 32, legendY - 7, 'DRAWING (REFERENCE)', REFERENCE_BLUE, 1);
  fillRect(canvas, marginLeft + 160, legendY - 3, 26, 2, MODEL_RED);
  drawText(canvas, marginLeft + 192, legendY - 7, 'MODEL (BUILT MESH)', MODEL_RED, 1);
  fillRect(canvas, marginLeft + 330, legendY - 3, 26, 2, GREY);
  drawText(canvas, marginLeft + 362, legendY - 7, 'MODEL FUSELAGE (PLAN)', GREY, 1);
  const barMetres = 0.5;
  const barLeft = marginLeft + 560;
  drawLine(canvas, barLeft, legendY - 2, barLeft + barMetres * scale, legendY - 2, BLACK);
  drawLine(canvas, barLeft, legendY - 7, barLeft, legendY + 3, BLACK);
  drawLine(
    canvas,
    barLeft + barMetres * scale,
    legendY - 7,
    barLeft + barMetres * scale,
    legendY + 3,
    BLACK,
  );
  drawText(canvas, barLeft + barMetres * scale + 8, legendY - 7, `SCALE BAR ${barMetres.toFixed(2)} M`, BLACK, 1);
  numbers.forEach((line, index) => {
    drawText(canvas, marginLeft, legendY + 20 + index * 10, line, BLACK, 1);
  });

  const panels: OverlayPanel[] = [
    {
      view: 'side',
      title: 'side view',
      xAxis: 'station x aft of the nose, metres',
      yAxis: 'y up from the thrust line, metres',
      pixelsPerMetre: scale,
      xRangeM: [sidePanel.bounds.minX, sidePanel.bounds.maxX],
      yRangeM: [sidePanel.bounds.minY, sidePanel.bounds.maxY],
    },
    {
      view: 'plan',
      title: 'top view (plan)',
      xAxis: 'span z out from the centreline, metres, wingtip to wingtip',
      yAxis: 'station x aft of the nose, metres, nose at the top and tail at the bottom',
      pixelsPerMetre: scale,
      xRangeM: [planPanel.bounds.minX, planPanel.bounds.maxX],
      yRangeM: [planPanel.bounds.minY, planPanel.bounds.maxY],
    },
  ];

  return { png: encodePng(canvas), width, height, pixelsPerMetre: scale, panels };
}

/**
 * Compare the built PA-18 against the drawing, and write the overlay.
 *
 * The airframe is the registry's own `pa18-super-cub-1700` entry, so this measures the model the
 * owner flies and not a copy of its data.
 */
export function comparePa18(options: CompareOptions = {}): FitReport {
  const aircraft = aircraftById(PA18_ID).aircraft;
  const pxPerMetre = options.pxPerMetre ?? DEFAULT_PX_PER_METRE;
  const silhouettes = buildSilhouettes(aircraft, { pxPerMetre });
  const side = silhouettes.side;
  const plan = silhouettes.plan;

  const curves: CurveError[] = [
    measureSideCurve('side top line', pa18Reference.curves.sideTopLine, (x) => side.airframe.topAt(x)),
    measureSideCurve('side belly line', pa18Reference.curves.sideBellyLine, (x) => side.hull.bottomAt(x)),
    measureSideCurve('fin top line', pa18Reference.curves.finTopLine, (x) => side.fin.topAt(x)),
    measurePlanform(
      'wing leading edge',
      pa18Reference.curves.wingPlanform,
      (z) => plan.wing.leadingAt(z),
      'leadingX',
    ),
    measurePlanform(
      'wing trailing edge',
      pa18Reference.curves.wingPlanform,
      (z) => plan.wing.trailingAt(z),
      'trailingX',
    ),
    measurePlanform(
      'tailplane leading edge',
      pa18Reference.curves.tailplanePlanform,
      (z) => plan.tailplane.leadingAt(z),
      'leadingX',
    ),
    measurePlanform(
      'tailplane trailing edge',
      pa18Reference.curves.tailplanePlanform,
      (z) => plan.tailplane.trailingAt(z),
      'trailingX',
    ),
    // The hull's breadth, in the plan plane: the drawing's outline against the model's silhouette.
    measurePlanWidth('fuselage half width', pa18Reference.curves.fuselagePlanWidth, (x) =>
      plan.hull.halfWidthAt(x),
    ),
  ];

  const allErrors = curves.flatMap((curve) => curve.stations.map((station) => station.errorMm));
  let worst = { curve: curves[0]?.name ?? '', station: 0, errorMm: 0 };
  for (const curve of curves) {
    if (Math.abs(curve.worst.errorMm) > Math.abs(worst.errorMm)) {
      worst = { curve: curve.name, station: curve.worst.station, errorMm: curve.worst.errorMm };
    }
  }

  const span = maskSpan(plan.wing);
  const length = maskLength(side.airframe);
  const parts = Object.values(SILHOUETTE_GROUPS).flat();

  const summaryLines = [
    `PA-18 SUPER CUB 1700 - ${aircraft.name}`,
    `REFERENCE: ${pa18Reference.provenance.source.file} (NOT THE FMS AIRFRAME), CARRIED ONTO 1.700 M SPAN / 1.136 M LENGTH`,
    `SIDE ${pa18Reference.provenance.calibration.side.pxPerMetre.toFixed(2)} PX/M FROM THE PUBLISHED LENGTH, TOP ${pa18Reference.provenance.calibration.top.pxPerMetre.toFixed(2)} PX/M FROM THE PUBLISHED SPAN (DISAGREE ${(100 * pa18Reference.provenance.calibration.disagreement).toFixed(2)}%)`,
    `MODEL SILHOUETTE: SPAN ${span.span.toFixed(4)} M, LENGTH ${length.length.toFixed(4)} M, ${silhouettes.triangleCount} TRIANGLES`,
    // The planform curves' x stations are the top view's own, and that view draws the aircraft
    // 3.3 % shorter than the published length: the planform residual carries ~37 mm at the tail
    // that is the drawing's, not the mesh's. Stated here so nobody re-tunes the airframe to it.
    `TOP VIEW'S LONGITUDINAL STATIONS ARE 3.3% SHORT (DRAWN LENGTH ${pa18Reference.provenance.calibration.topViewLength.metres.toFixed(4)} M AGAINST ${pa18Reference.provenance.carriedOnto.length} M, CARRY ${carryFactor().toFixed(4)}): EACH PLANFORM CURVE'S FLOOR IS LISTED BESIDE ITS RESIDUAL`,
    ...curves
      .filter((curve) => curve.floorRmsMm > 0)
      .map(
        (curve) =>
          `${curve.name.toUpperCase()}: ${curve.floorRmsMm.toFixed(1)} MM OF ITS ${curve.rmsMm.toFixed(1)} MM RMS IS THE DRAWING'S CARRY, ${curve.shapeRmsMm.toFixed(1)} MM IS THE MESH`,
      ),
    ...curves.map(
      (curve) =>
        `${curve.name.toUpperCase()}: RMS ${curve.rmsMm.toFixed(1)} MM, WORST ${curve.worst.errorMm.toFixed(1)} MM AT ${curve.worst.station.toFixed(3)} M${curve.skipped > 0 ? `, ${curve.skipped} STATIONS UNMEASURED` : ''}`,
    ),
    `ALL STATIONS: RMS ${rms(allErrors).toFixed(1)} MM OVER ${allErrors.length}, WORST ${worst.errorMm.toFixed(1)} MM (${worst.curve} AT ${worst.station.toFixed(3)} M)`,
  ];

  const overlay = drawOverlay(
    pa18Reference,
    {
      top: maskCurve(side.airframe, (mask, x) => mask.topAt(x), 2 / pxPerMetre),
      belly: maskCurve(side.hull, (mask, x) => mask.bottomAt(x), 2 / pxPerMetre),
      fin: maskCurve(side.fin, (mask, x) => mask.topAt(x), 2 / pxPerMetre),
    },
    {
      wingLeading: maskCurve(plan.wing, (mask, z) => mask.leadingAt(z), 2 / pxPerMetre),
      wingTrailing: maskCurve(plan.wing, (mask, z) => mask.trailingAt(z), 2 / pxPerMetre),
      tailLeading: maskCurve(plan.tailplane, (mask, z) => mask.leadingAt(z), 2 / pxPerMetre),
      tailTrailing: maskCurve(plan.tailplane, (mask, z) => mask.trailingAt(z), 2 / pxPerMetre),
      hullLeading: maskRowCurve(plan.hull, (mask, z) => mask.leadingAt(z), 2 / pxPerMetre),
      hullTrailing: maskRowCurve(plan.hull, (mask, z) => mask.trailingAt(z), 2 / pxPerMetre),
      // Both sides of the hull's outline: the reference's own stations, and the model's plan mask
      // read at the same pitch. `x` is the span here, `y` the station, which is the plan panel's frame.
      hullWidthReference: [
        ...pa18Reference.curves.fuselagePlanWidth.map((point) => ({
          x: point.halfWidth,
          y: point.x,
        })),
        ...[...pa18Reference.curves.fuselagePlanWidth]
          .reverse()
          .map((point) => ({ x: -point.halfWidth, y: point.x })),
      ],
      hullWidthModel: [
        ...maskCurve(
          plan.hull,
          (mask, x) => {
            const half = mask.halfWidthAt(x);
            return half === null ? null : half;
          },
          2 / pxPerMetre,
        ).map((point) => ({ x: point.y, y: point.x })),
        ...[...maskCurve(
          plan.hull,
          (mask, x) => {
            const half = mask.halfWidthAt(x);
            return half === null ? null : half;
          },
          2 / pxPerMetre,
        )]
          .reverse()
          .map((point) => ({ x: -point.y, y: point.x })),
      ],
    },
    summaryLines.slice(3),
  );

  if (options.overlayPath !== undefined) {
    writeFileSync(options.overlayPath, overlay.png);
  }

  return {
    aircraft: aircraft.name,
    reference: pa18Reference,
    silhouette: {
      spanM: span.span,
      lengthM: length.length,
      trianglesRasterised: silhouettes.triangleCount,
      pxPerMetre,
      parts,
    },
    curves,
    carry: carryFactor(),
    rmsMm: rms(allErrors),
    worst,
    overlay: {
      ...(options.overlayPath === undefined ? {} : { path: options.overlayPath }),
      width: overlay.width,
      height: overlay.height,
      pixelsPerMetre: overlay.pixelsPerMetre,
      panels: overlay.panels,
      scaleBarMetres: 0.5,
    },
    summary(): string {
      return summaryLines.join('\n');
    },
  };
}
