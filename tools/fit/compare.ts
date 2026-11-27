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
import { pa18Reference, type Pa18Reference, type PlanformStation, type SideStation } from './reference';
import {
  DEFAULT_PX_PER_METRE,
  SILHOUETTE_GROUPS,
  buildSilhouettes,
  maskLength,
  maskSpan,
  type Mask,
} from './silhouette';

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
  /** The RMS over every station of every curve, in millimetres. */
  readonly rmsMm: number;
  readonly worst: { readonly curve: string; readonly station: number; readonly errorMm: number };
  readonly overlay: {
    readonly path?: string;
    readonly width: number;
    readonly height: number;
    readonly pixelsPerMetre: number;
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
  return {
    name,
    axis,
    stations,
    rmsMm: rms(stations.map((station) => station.errorMm)),
    worst,
    skipped,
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
  return curveError(name, 'x', stations, skipped);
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
  return curveError(name, 'z', stations, skipped);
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

/** One panel of the overlay: where its world box is, and where it sits on the canvas. */
interface Panel {
  readonly bounds: Bounds;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly flipY: boolean;
}

function drawAxisFrame(
  canvas: Canvas,
  panel: Panel,
  pixelsPerMetre: number,
  labels: { readonly x: string; readonly y: string; readonly title: string },
): void {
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
  // Labelled ticks, in metres, to two decimals.
  const tick = 0.1;
  const firstTickX = Math.ceil(bounds.minX / tick) * tick;
  for (let x = firstTickX; x <= bounds.maxX; x += tick) {
    const column = Math.round(toX(x));
    drawLine(canvas, column, top + height, column, top + height + 4, BLACK);
    const text = x.toFixed(2);
    drawText(canvas, column - text.length * 3, top + height + 7, text, BLACK, 1);
  }
  const firstTickY = Math.ceil(bounds.minY / tick) * tick;
  for (let y = firstTickY; y <= bounds.maxY; y += tick) {
    const row = Math.round(toY(y));
    drawLine(canvas, left - 4, row, left, row, BLACK);
    const text = y.toFixed(2);
    drawText(canvas, left - 6 - text.length * 6, row - 3, text, BLACK, 1);
  }
  drawText(canvas, left, top - 22, labels.title, BLACK, 2);
  drawText(canvas, left + width / 2 - labels.x.length * 3, top + height + 22, labels.x, GREY, 1);
  drawText(canvas, left - 52, top - 10, labels.y, GREY, 1);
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

/** Build the overlay PNG: both views, one scale, calibrated axes, the numbers on it. */
function drawOverlay(
  reference: Pa18Reference,
  side: { readonly top: readonly { x: number; y: number }[]; readonly belly: readonly { x: number; y: number }[]; readonly fin: readonly { x: number; y: number }[] },
  plan: { readonly wingLeading: readonly { x: number; y: number }[]; readonly wingTrailing: readonly { x: number; y: number }[]; readonly tailLeading: readonly { x: number; y: number }[]; readonly tailTrailing: readonly { x: number; y: number }[] },
  numbers: readonly string[],
): { png: Buffer; width: number; height: number; pixelsPerMetre: number } {
  const scale = OVERLAY_PX_PER_METRE;
  const referenceTop = reference.curves.sideTopLine.map((point) => ({ x: point.x, y: point.y }));
  const referenceBelly = reference.curves.sideBellyLine.map((point) => ({ x: point.x, y: point.y }));
  const referenceFin = reference.curves.finTopLine.map((point) => ({ x: point.x, y: point.y }));

  const sideBounds = padBounds(
    boundPoints([...referenceTop, ...referenceBelly, ...referenceFin, ...side.top, ...side.belly, ...side.fin]),
    0.02,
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
    ]),
    0.02,
  );

  const marginLeft = 64;
  const marginRight = 16;
  const marginTop = 46;
  const marginBottom = 30;
  const gap = 26;
  const legendHeight = 18;

  const sideWidth = (sideBounds.maxX - sideBounds.minX) * scale;
  const sideHeight = (sideBounds.maxY - sideBounds.minY) * scale;
  const planWidth = (planBounds.maxX - planBounds.minX) * scale;
  const planHeight = (planBounds.maxY - planBounds.minY) * scale;

  // The axis title, then the legend row, then the numbers: three rows below each panel's axis,
  // so a label never sits on a tick label.
  const legendBlock = marginBottom + 24 + legendHeight + numbers.length * 10 + 10;
  const width = Math.ceil(marginLeft + Math.max(sideWidth, planWidth) + marginRight);
  const height = Math.ceil(
    marginTop + sideHeight + legendBlock + gap + planHeight + marginBottom + 12,
  );
  const canvas = createCanvas(width, height, [255, 255, 255]);

  const sidePanel: Panel = {
    bounds: sideBounds,
    left: marginLeft,
    top: marginTop,
    width: sideWidth,
    height: sideHeight,
    flipY: false,
  };
  const planPanel: Panel = {
    bounds: planBounds,
    left: marginLeft,
    top: marginTop + sideHeight + legendBlock + gap,
    width: planWidth,
    height: planHeight,
    flipY: true,
  };

  drawAxisFrame(canvas, sidePanel, scale, {
    title: 'SIDE VIEW - X AFT OF NOSE, Y UP FROM THRUST LINE (M)',
    x: 'X AFT OF NOSE (M)',
    y: 'Y (M)',
  });
  drawAxisFrame(canvas, planPanel, scale, {
    title: 'TOP VIEW - Z OUT FROM CENTRELINE, X AFT OF NOSE (M)',
    x: 'Z (M)',
    y: 'X (M)',
  });

  // The reference in blue, the model in red: two colours, one meaning each, both panels.
  plot(canvas, sidePanel, scale, referenceTop, REFERENCE_BLUE);
  plot(canvas, sidePanel, scale, referenceBelly, REFERENCE_BLUE);
  plot(canvas, sidePanel, scale, referenceFin, REFERENCE_BLUE);
  plot(canvas, sidePanel, scale, side.top, MODEL_RED);
  plot(canvas, sidePanel, scale, side.belly, MODEL_RED);
  plot(canvas, sidePanel, scale, side.fin, MODEL_RED);

  const mirror = (points: readonly { x: number; y: number }[]) =>
    points.map((point) => ({ x: -point.x, y: point.y }));
  plot(canvas, planPanel, scale, referenceWing.map((p) => ({ x: p.z, y: p.leadingX })), REFERENCE_BLUE);
  plot(canvas, planPanel, scale, referenceWing.map((p) => ({ x: -p.z, y: p.leadingX })), REFERENCE_BLUE);
  plot(canvas, planPanel, scale, referenceWing.map((p) => ({ x: p.z, y: p.trailingX })), REFERENCE_BLUE);
  plot(canvas, planPanel, scale, referenceWing.map((p) => ({ x: -p.z, y: p.trailingX })), REFERENCE_BLUE);
  plot(canvas, planPanel, scale, referenceTail.map((p) => ({ x: p.z, y: p.leadingX })), REFERENCE_BLUE);
  plot(canvas, planPanel, scale, referenceTail.map((p) => ({ x: -p.z, y: p.leadingX })), REFERENCE_BLUE);
  plot(canvas, planPanel, scale, referenceTail.map((p) => ({ x: p.z, y: p.trailingX })), REFERENCE_BLUE);
  plot(canvas, planPanel, scale, referenceTail.map((p) => ({ x: -p.z, y: p.trailingX })), REFERENCE_BLUE);
  plot(canvas, planPanel, scale, plan.wingLeading, MODEL_RED);
  plot(canvas, planPanel, scale, mirror(plan.wingLeading), MODEL_RED);
  plot(canvas, planPanel, scale, plan.wingTrailing, MODEL_RED);
  plot(canvas, planPanel, scale, mirror(plan.wingTrailing), MODEL_RED);
  plot(canvas, planPanel, scale, plan.tailLeading, MODEL_RED);
  plot(canvas, planPanel, scale, mirror(plan.tailLeading), MODEL_RED);
  plot(canvas, planPanel, scale, plan.tailTrailing, MODEL_RED);
  plot(canvas, planPanel, scale, mirror(plan.tailTrailing), MODEL_RED);

  // Legend and the numbers, so the picture carries its own reading.
  const legendY = marginTop + sideHeight + marginBottom + 12;
  fillRect(canvas, marginLeft, legendY - 3, 26, 2, REFERENCE_BLUE);
  drawText(canvas, marginLeft + 32, legendY - 7, 'DRAWING (REFERENCE)', REFERENCE_BLUE, 1);
  fillRect(canvas, marginLeft + 160, legendY - 3, 26, 2, MODEL_RED);
  drawText(canvas, marginLeft + 192, legendY - 7, 'MODEL (BUILT MESH)', MODEL_RED, 1);
  numbers.forEach((line, index) => {
    drawText(
      canvas,
      marginLeft,
      legendY + 8 + index * 10,
      line,
      BLACK,
      1,
    );
  });

  return { png: encodePng(canvas), width, height, pixelsPerMetre: scale };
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
    rmsMm: rms(allErrors),
    worst,
    overlay: {
      ...(options.overlayPath === undefined ? {} : { path: options.overlayPath }),
      width: overlay.width,
      height: overlay.height,
      pixelsPerMetre: overlay.pixelsPerMetre,
    },
    summary(): string {
      return summaryLines.join('\n');
    },
  };
}
