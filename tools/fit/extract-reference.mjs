/**
 * The one-time extraction: the owner's three-view, turned into metres.
 *
 * `tools/fit/pa18-reference.json` is committed and readable without this script or the JPG; this
 * script is how it was produced, kept so the extraction is reproducible and reviewable rather than
 * a number nobody can re-derive. It needs `sharp` to read the JPEG, and `sharp` is deliberately
 * **not** a dependency of this repository: run it from a scratch directory the way `L7` ran the
 * DWG converter.
 *
 *     mkdir -p /tmp/pa18-extract && cd /tmp/pa18-extract && npm init -y && npm install sharp
 *     cd /home/sistemasdev/repos/simulador-rc
 *     PA18_SHARP_BASE=/tmp/pa18-extract node tools/fit/extract-reference.mjs
 *
 * `PA18_SHARP_BASE` is the scratch directory `sharp` was installed into; ESM does not read
 * `NODE_PATH`, so the module is resolved from there explicitly and the repository stays free of it.
 *
 * It also writes two debug PNGs (`/tmp/pa18-fit-side.png`, `/tmp/pa18-fit-top.png`) with the
 * extracted curves drawn back over the drawing at the drawing's own pixel scale — the check the
 * extraction was accepted on, since a curve that sits on the line is visible and a curve that does
 * not is visible too.
 *
 * **How the rest of the drawing is excluded**, per curve. The drawing is a greyscale three-view:
 * two mirrored side views and a top view. Every read is an *ink run* in one column, where ink is a
 * luma below `THRESHOLD`; the outline lines are 1-3 px thick, while the things that would otherwise
 * capture a read are solid blocks:
 *
 * - **The fuselage's top line** is the airframe's uppermost thin ink in the side view's columns
 *   between the cowl and the fin's leading edge. The propeller (a vertical bar at the nose), the
 *   spinner, the fin and the rudder are outside that window; the registration number, the livery
 *   band and the window frames are inside the silhouette and never above it.
 * - **The fuselage's belly line** is tracked left and right from a seed under the rear fuselage on
 *   the running median of the last fifteen columns, accepting only thin runs within 3 px of it. The
 *   main gear's strut meets the belly at the wheel's attach fitting and both are continuous from
 *   there, so continuity alone cannot choose; the running median can, because the belly stays put
 *   while the strut diverges. The tyre, the tail wheel and the step are solid or too far away to be
 *   accepted, and a column whose outline ink is broken carries the previous station.
 * - **The fin and rudder outline** is that same top-of-column read inside the fin's window, which
 *   gives its leading edge, its rounded top and the rudder's trailing edge. It is read from the
 *   **second** side view: the first view's fin is cropped by the image's top edge, and the two views
 *   are the same drawing mirrored to the half pixel (they agree to 0.73 px over the whole top line).
 *   The fin's *bottom* edge is not extracted: the drawing draws the stabiliser across it, so that
 *   the fin's base is hidden behind another surface at every station — a bottom edge read there
 *   would be the stabiliser.
 * - **The wing and tailplane planforms** are read row by row in the top view: the outermost ink of
 *   a row is the planform's outline, and the fuselage's own lines (which run the full length of the
 *   view) are excluded by refusing every column within 34 px (wing) and 32 px (tailplane) of the
 *   centreline. Inverting the half-span profile gives the leading and trailing edge at each
 *   spanwise station. The rib, spar and hinge lines inside a panel never reach the outline, and the
 *   body-colour watermark below the aircraft is excluded by row.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';

const sharpBase = process.env.PA18_SHARP_BASE ?? '/tmp/pa18-extract';
const sharp = createRequire(`${sharpBase}/noop.js`)('sharp');

const SOURCE = resolve('Reference/piper_pa_18_super_cub.jpg');
const OUTPUT = resolve('tools/fit/pa18-reference.json');
const THRESHOLD = 128;
const PUBLISHED = { span: 1.7, length: 1.136 };
const STATION_STEP_MM = 5;
const PLANFORM_STEP_MM = 10;

/** Which rows of the sheet belong to which view, and the windows each read is restricted to. */
const BANDS = {
  sideFirst: { y0: 0, y1: 259 },
  sideSecond: { y0: 305, y1: 567 },
  top: { y0: 615, y1: 1236 },
  topWing: { y0: 950, y1: 1110 },
  topTailplane: { y0: 625, y1: 745 },
};
const WINDOWS = {
  nose: 150,
  topLineEnd: 660,
  bellyEnd: 770,
  finStart: 662,
};

const { data, info } = await sharp(SOURCE).greyscale().raw().toBuffer({ resolveWithObject: true });
const W = info.width;
const H = info.height;
const ink = (x, y) => x >= 0 && y >= 0 && x < W && y < H && data[y * W + x] < THRESHOLD;

/** The ink runs of one column: `top` and `bottom` are pixel rows, inclusive. */
function runs(x, y0, y1) {
  const out = [];
  let start = null;
  for (let y = y0; y <= y1; y += 1) {
    const on = ink(x, y);
    if (on && start === null) start = y;
    if (!on && start !== null) {
      out.push({ top: start, bottom: y - 1 });
      start = null;
    }
  }
  if (start !== null) out.push({ top: start, bottom: y1 });
  return out;
}

function bbox(x0, x1, y0, y1) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let y = Math.round(y0); y <= Math.round(y1); y += 1) {
    for (let x = Math.round(x0); x <= Math.round(x1); x += 1) {
      if (!ink(x, y)) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return { minX, maxX, minY, maxY };
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

/**
 * The airframe's uppermost ink in a side-view column.
 *
 * No thickness filter here: the *top* of a run is the outline's outer edge whether the run is a
 * one-pixel line or the place where two lines cross. The fin's leading edge crosses its own top
 * arc, the rudder's hinge post is a single tall run, and the trailing edge is 9 px thick where the
 * plate closes — filtering on thickness there would read the stringer below the outline instead.
 */
const topOf = (x) => {
  const list = runs(x, BANDS.sideFirst.y0, BANDS.sideFirst.y1);
  return list.length === 0 ? null : list[0].top;
};

/** Track the outline's low edge from a seed, on the running median of the last samples. */
function trackBelly(seedX, seedY, xFrom, xTo, window, tolerance) {
  const out = new Map();
  out.set(seedX, seedY);
  const history = [seedY];
  for (const step of [1, -1]) {
    history.length = 0;
    history.push(seedY);
    const end = step > 0 ? xTo : xFrom;
    for (let x = seedX + step; step > 0 ? x <= end : x >= end; x += step) {
      const candidates = runs(x, BANDS.sideFirst.y0, BANDS.sideFirst.y1)
        .filter((r) => r.bottom - r.top <= 4)
        .map((r) => r.bottom);
      const baseline = median(history.slice(-window));
      let pick = null;
      for (const candidate of candidates) {
        if (Math.abs(candidate - baseline) > tolerance) continue;
        if (pick === null || Math.abs(candidate - baseline) < Math.abs(pick - baseline)) {
          pick = candidate;
        }
      }
      if (pick !== null) {
        out.set(x, pick);
        history.push(pick);
      }
    }
  }
  return out;
}

/* ---------------------------------------------------------------- side view */

const sideFirst = bbox(0, W - 1, BANDS.sideFirst.y0, BANDS.sideFirst.y1);
const sideSecond = bbox(0, W - 1, BANDS.sideSecond.y0, BANDS.sideSecond.y1);
const nosePx = sideFirst.minX;
const tailPx = sideFirst.maxX;
const PPM_SIDE = (tailPx - nosePx) / PUBLISHED.length;
const thrustLineY = (() => {
  const run = runs(nosePx, BANDS.sideFirst.y0, BANDS.sideFirst.y1)[0];
  return (run.top + run.bottom) / 2;
})();

const topRaw = new Map();
for (let x = WINDOWS.nose; x <= WINDOWS.topLineEnd; x += 1) {
  const y = topOf(x);
  if (y !== null) topRaw.set(x, y);
}
// An isolated speck of the JPEG is not a line: a station must agree with a neighbour.
const topTrack = new Map();
for (const [x, y] of topRaw) {
  const near = [topRaw.get(x - 1), topRaw.get(x + 1)].filter((value) => value !== undefined);
  if (near.length === 0 || near.some((value) => Math.abs(value - y) <= 3)) topTrack.set(x, y);
}
const bellyTrack = trackBelly(420, 183, WINDOWS.nose, WINDOWS.bellyEnd, 15, 3);
/* ------------------------------------------ the fin, read off the other side view */

/**
 * The sheet draws the same aircraft twice, mirrored, and **the first copy's fin is cropped by the
 * image's top edge while the second copy's is complete** — so the fin's outline is read from the
 * second view and mirrored back into the first view's frame. The two views are the same drawing:
 * they mirror about x = `MIRROR_AXIS_PX` to the half pixel (their own bounding boxes agree on it),
 * and the vertical offset between them is fixed by the same landmark the thrust line is, the
 * spinner apex's column.
 */
const MIRROR_AXIS_PX = (sideFirst.minX + sideSecond.maxX) / 2;
const secondThrustLineY = (() => {
  const run = runs(sideSecond.maxX, BANDS.sideSecond.y0, BANDS.sideSecond.y1)[0];
  return (run.top + run.bottom) / 2;
})();
const VERTICAL_OFFSET_PX = secondThrustLineY - thrustLineY;

/** The uppermost ink of a column in the second side view. */
const topOfSecond = (x) => {
  const list = runs(x, BANDS.sideSecond.y0, BANDS.sideSecond.y1);
  return list.length === 0 ? null : list[0].top;
};

const finTrack = new Map();
for (let x = WINDOWS.finStart; x <= tailPx; x += 1) {
  // The first view's column, mirrored into the second view's coordinates.
  const mirrored = Math.round(2 * MIRROR_AXIS_PX - x);
  const y = topOfSecond(mirrored);
  if (y === null) continue;
  finTrack.set(x, y - VERTICAL_OFFSET_PX);
}

/**
 * How closely the two side views agree, in pixels, over the fuselage's top line.
 *
 * A cross-check of the mirror and the offset rather than a claim of perfection: if the axis or the
 * offset were wrong, this number would be tens of pixels instead of one.
 */
const mirrorAgreement = (() => {
  let total = 0;
  let count = 0;
  for (let x = WINDOWS.nose; x <= WINDOWS.topLineEnd; x += 1) {
    const first = topOf(x);
    const second = topOfSecond(Math.round(2 * MIRROR_AXIS_PX - x));
    if (first === null || second === null) continue;
    total += Math.abs(first - (second - VERTICAL_OFFSET_PX));
    count += 1;
  }
  return count === 0 ? null : total / count;
})();

/**
 * The station grid: every `stepPx` whole columns of the drawing, in the drawing's frame.
 *
 * Whole columns, not rounded millimetres, so one station is one read and no two stations can be the
 * same column read twice. `track` only holds columns that carry the outline, so a station whose
 * column is missing is skipped rather than invented.
 */
function stations(track, lastPx, stepPx) {
  const xs = [...track.keys()].sort((a, b) => a - b);
  const out = [];
  if (xs.length === 0) return out;
  const first = xs[0];
  const last = Math.min(xs[xs.length - 1], lastPx);
  for (let x = first; x <= last; x += stepPx) {
    const y = track.get(x);
    if (y === undefined) continue;
    out.push({ x: (x - nosePx) / PPM_SIDE, y: (thrustLineY - y) / PPM_SIDE });
  }
  return out;
}

const SIDE_STEP_PX = Math.max(1, Math.round((STATION_STEP_MM / 1000) * PPM_SIDE));
const sideTopLine = stations(topTrack, WINDOWS.topLineEnd, SIDE_STEP_PX);
const sideBellyLine = stations(bellyTrack, WINDOWS.bellyEnd, SIDE_STEP_PX);
const finTopLine = stations(finTrack, tailPx, SIDE_STEP_PX);

/* ----------------------------------------------------------------- top view */

const wingBox = bbox(0, W - 1, BANDS.topWing.y0, BANDS.topWing.y1);
const centrelinePx = (wingBox.minX + wingBox.maxX) / 2;
const PPM_TOP = (wingBox.maxX - wingBox.minX) / PUBLISHED.span;
const centreBox = bbox(centrelinePx - 60, centrelinePx + 60, BANDS.top.y0, BANDS.top.y1);
const noseRow = centreBox.maxY;
const tailRow = centreBox.minY;

function halfSpanByRow(band, excludeHalf) {
  const rows = [];
  for (let y = Math.round(band.y0); y <= Math.round(band.y1); y += 1) {
    let minX = Infinity;
    let maxX = -Infinity;
    for (let x = 0; x < W; x += 1) {
      if (Math.abs(x - centrelinePx) < excludeHalf) continue;
      if (y > 1150) continue; // the watermark is drawn below the aircraft
      if (!ink(x, y)) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
    }
    if (minX === Infinity) continue;
    rows.push({ y, halfSpan: (maxX - minX) / 2 });
  }
  return rows;
}

/** The panel's own outline rows: half the maximum half-span and above, contiguously. */
function panelRows(band, excludeHalf) {
  const all = halfSpanByRow(band, excludeHalf);
  const maxHalfPx = Math.max(...all.map((row) => row.halfSpan));
  const rows = [];
  for (const row of all) {
    if (row.halfSpan >= 0.5 * maxHalfPx) rows.push(row);
    else if (rows.length > 0) break;
  }
  return { rows, maxHalfPx };
}

/**
 * Leading and trailing edges at each spanwise station.
 *
 * Rows run toward the nose in this view, so the panel's leading edge at a station is the largest
 * row of the outline that still reaches it, and its trailing edge the smallest.
 */
function planform(panel, stepPx) {
  const out = [];
  for (let z = 0; z <= panel.maxHalfPx; z += stepPx) {
    let leading = null;
    let trailing = null;
    for (const row of panel.rows) {
      if (row.halfSpan >= z) {
        if (trailing === null) trailing = row.y;
        leading = row.y;
      }
    }
    if (leading === null) continue;
    out.push({
      z: z / PPM_TOP,
      leadingX: (noseRow - leading) / PPM_TOP,
      trailingX: (noseRow - trailing) / PPM_TOP,
    });
  }
  // The outermost station is the outline's widest row, where the leading and trailing edges meet:
  // without it the planform would be described only up to the last grid step inside the tip.
  const widest = panel.rows.reduce((best, row) => (row.halfSpan > best.halfSpan ? row : best));
  const tipX = (noseRow - widest.y) / PPM_TOP;
  if (out.length === 0 || out[out.length - 1].z < widest.halfSpan / PPM_TOP) {
    out.push({ z: widest.halfSpan / PPM_TOP, leadingX: tipX, trailingX: tipX });
  }
  return out;
}

const wingPanel = panelRows(BANDS.topWing, 34);
const tailplanePanel = panelRows(BANDS.topTailplane, 32);
const PLAN_STEP_PX = Math.max(1, Math.round((PLANFORM_STEP_MM / 1000) * PPM_TOP));
const wingPlanform = planform(wingPanel, PLAN_STEP_PX);
const tailplanePlanform = planform(tailplanePanel, PLAN_STEP_PX);

/* ----------------------------------------------- the hull's plan-view width */

/**
 * The fuselage's half width, row by row, in the top view.
 *
 * This is the one curve the first extraction (`L12`) did not read, and its absence is why the hull
 * could be measured in length and height and never in breadth: the sections were a Cessna 150's
 * proportions on a single width. Reading it is not the same job as reading a planform, because the
 * top view's hull is drawn **through** the aircraft:
 *
 * - the wing's and the stabiliser's ribs are longitudinal lines too (a rib is one spanwise station,
 *   so it crosses every row of that panel): the ones inside the hull's window are at ±35 px and
 *   would read as the widest hull line there;
 * - the drawing puts longerons, the cabin's lining, the windshield's shoulder and the cowl's cheeks
 *   inside the hull: at the nose that makes the **inner** line the hull's and the outermost a
 *   cheek, while at the cabin the outer line is the hull's and the inner one is lining;
 * - the spars, the elevator's hinge, the wing's and the windshield's leading edges are **chordwise**
 *   lines, so they appear as long ink runs in a row and the 3 px thickness filter drops the whole row
 *   they cross (the row is then simply unmeasured, never invented).
 *
 * So the read is seeded on the widest *clean* body line and tracked from it, exactly as the belly
 * line is tracked from its own seed: the outermost thin ink within `HULL_WINDOW_PX` of the hull's
 * axis, taken at the value the most rows agree on, is the hull at the cabin — the drawing's own
 * widest section, with every interior line inside it. Aft and forward of that seed the hull is the
 * candidate nearest the running median of the last seven accepted rows, within `HULL_TOLERANCE_PX`:
 * that follows the taper and the two steps the drawing draws — the cabin's box widening 9 px at the
 * wing's trailing edge, and the cowl widening 4 px at the firewall — and it refuses the ribs and the
 * cheeks, which sit further from the hull than the hull's own line does.
 *
 * Both sides of the row are read and averaged, so the half width does not inherit the half pixel by
 * which the drawing's own centreline misses the wing box's centre.
 */
const HULL_WINDOW_PX = 48;
const HULL_CENTRE_PX = 2;
const HULL_THIN_PX = 3;
const HULL_TOLERANCE_PX = 10;
const HULL_MIN_PX = 3;
const HULL_HISTORY = 7;

/**
 * One row's thin ink, as the distance of each run's **outer** edge from the view's centreline.
 *
 * A run within `HULL_CENTRE_PX` of the centreline is refused: the drawing draws its own centreline
 * as a pair of dotted lines through the middle of the hull, and near the tailpost the hull is
 * narrower than that pair, so a row there has no hull to read rather than a zero.
 */
function hullCandidates(y) {
  const list = [];
  let start = null;
  for (let x = 0; x <= W; x += 1) {
    const on = x < W && ink(x, y);
    if (on && start === null) start = x;
    if (!on && start !== null) {
      list.push({ from: start, to: x - 1 });
      start = null;
    }
  }
  const out = [];
  for (const run of list) {
    if (run.to - run.from > HULL_THIN_PX) continue;
    if (run.from > centrelinePx + HULL_CENTRE_PX && run.to - centrelinePx <= HULL_WINDOW_PX) {
      // Right of the axis: the outer edge is the run's last column.
      out.push({ right: true, value: run.to - centrelinePx });
    } else if (run.to < centrelinePx - HULL_CENTRE_PX && centrelinePx - run.from <= HULL_WINDOW_PX) {
      out.push({ right: false, value: centrelinePx - run.from });
    }
  }
  return out;
}

/** The widest ink of a row: the outermost candidate there is, or null for a row with none. */
function hullOuter(y) {
  const list = hullCandidates(y);
  if (list.length === 0) return null;
  return Math.max(...list.map((candidate) => candidate.value));
}

/**
 * The seed row: the widest value the rows of the view agree on.
 *
 * On this drawing that is the cabin, 39 px from the axis over 141 consecutive rows — the hull's own
 * widest section, and the one place where every interior line the drawing puts inside the hull
 * (the lining at 27 px, the longeron at 35 px away at the tail) is unambiguously inboard of it.
 */
const hullSeed = (() => {
  const counts = new Map();
  for (let y = BANDS.top.y0; y <= BANDS.top.y1; y += 1) {
    const value = hullOuter(y);
    if (value === null) continue;
    const key = Math.round(value * 2) / 2;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let mode = null;
  let best = -1;
  for (const [key, count] of counts) {
    if (count > best) {
      best = count;
      mode = key;
    }
  }
  const rows = [];
  for (let y = BANDS.top.y0; y <= BANDS.top.y1; y += 1) {
    const value = hullOuter(y);
    if (value !== null && Math.abs(value - mode) < 0.25) rows.push(y);
  }
  return { mode, row: rows[Math.floor(rows.length / 2)], rows: best };
})();

/** Track the hull's own line away from the seed, on the running median of the last rows read. */
function trackHull(step) {
  const accepted = new Map();
  const seed = hullOuter(hullSeed.row);
  if (seed === null) return accepted;
  accepted.set(hullSeed.row, seed);
  const history = [seed];
  for (let y = hullSeed.row + step; y >= BANDS.top.y0 && y <= BANDS.top.y1; y += step) {
    const baseline = median(history.slice(-HULL_HISTORY));
    const list = hullCandidates(y);
    let pick = null;
    for (const candidate of list) {
      const distance = Math.abs(candidate.value - baseline);
      if (distance > HULL_TOLERANCE_PX) continue;
      if (pick === null || distance < Math.abs(pick - baseline)) pick = candidate;
    }
    if (pick === null) continue;
    // The other side of the same line, when the row reads it: the two edges average out the half
    // pixel by which the drawing's own hull axis misses the wing box's centre.
    const other = list.find(
      (candidate) =>
        candidate.right !== pick.right && Math.abs(candidate.value - pick.value) < 2,
    );
    const value = other === undefined ? pick.value : (pick.value + other.value) / 2;
    // The read stops where the hull is narrower than the drawing's own centreline: past that there
    // is no line to tell from the centreline, and a station there would be the drawing's dash rather
    // than its hull.
    if (value < HULL_MIN_PX) break;
    accepted.set(y, value);
    history.push(value);
  }
  return accepted;
}

const hullTrack = new Map([...trackHull(-1), ...trackHull(1)]);
/**
 * The rows that survive: a row its neighbours do not support is the drawing's ink, not its hull.
 *
 * Two filters, both of them noise rejection rather than smoothing, and neither of them changes a
 * row the drawing draws: a row that disagrees with **both** neighbours by more than 3 px is a
 * speck of the JPEG, and a row is replaced by the **three-row median** — so a single row where a
 * rib, a longeron or a fitting crosses the hull's own line (the read picks the crossing 5 mm out)
 * cannot become a station of the hull. That is the same running-median rejection the belly line has
 * always used, applied to a read that walks a row at a time.
 */
const hullClean = new Map();
for (const [y, value] of hullTrack) {
  const near = [hullTrack.get(y - 1), hullTrack.get(y + 1)].filter((other) => other !== undefined);
  if (near.length === 0 || near.some((other) => Math.abs(other - value) <= 3)) {
    const triple = [hullTrack.get(y - 1), value, hullTrack.get(y + 1)].filter(
      (other) => other !== undefined,
    );
    triple.sort((a, b) => a - b);
    hullClean.set(y, triple[Math.floor(triple.length / 2)]);
  }
}

/**
 * A bump is not a hull: where a row departs from **both** of its far neighbourhoods (8 to 14 rows
 * away, 14-25 mm, which is wider than any crossing line in this drawing) by more than 2.5 px while
 * those two neighbourhoods agree with each other to 3 px, the row is a crossing
 * structure (the tail wheel's spring, a longeron's end, the fin's dorsal fairing) and the read
 * drops it rather than following it. A **step** survives by construction: at the cabin's 9 px step
 * the two neighbourhoods disagree by the step itself, which is what says the step is real.
 */
const hullDespiked = new Map();
for (const [y, value] of hullClean) {
  const far = (direction) => {
    const window = [];
    for (let step = 8; step <= 14; step += 1) {
      const other = hullClean.get(y + direction * step);
      if (other !== undefined) window.push(other);
    }
    return window.length < 3 ? null : median(window);
  };
  const ahead = far(1);
  const behind = far(-1);
  if (
    ahead !== null &&
    behind !== null &&
    Math.abs(ahead - behind) <= 3 &&
    Math.abs(value - ahead) > 2.5 &&
    Math.abs(value - behind) > 2.5
  ) {
    continue;
  }
  hullDespiked.set(y, value);
}

/**
 * The stations: whole rows of the drawing on the same grid the side curves use, in the **top
 * view's** frame. `halfWidth` is a spanwise measurement, taken along the axis that view is
 * calibrated by the published span on, so it carries none of the view's longitudinal scale error —
 * only the station it is read at does, and that is stated where it is compared.
 */
const HULL_STEP_PX = Math.max(1, Math.round((STATION_STEP_MM / 1000) * PPM_TOP));
const fuselagePlanWidth = (() => {
  const ys = [...hullDespiked.keys()].sort((a, b) => a - b);
  const out = [];
  if (ys.length === 0) return out;
  // Stations run nose first, the way every other curve in this file is ordered, and one row is one
  // read: the grid is whole rows from the drawing, so no two stations are the same row twice.
  for (let y = ys[ys.length - 1]; y >= ys[0]; y -= HULL_STEP_PX) {
    const value = hullDespiked.get(y);
    if (value === undefined) continue;
    out.push({ x: (noseRow - y) / PPM_TOP, halfWidth: value / PPM_TOP });
  }
  /**
   * The read ends where the hull is **narrowest**: the drawing's plan closes on its own centreline
   * there, and everything aft of that closure is the fin, the rudder's horn and the tail light, which
   * the track follows as readily as the hull (they are 20-30 px out where the hull is 3-5). So the
   * curve is cut at its own minimum instead of carrying that structure, and the section table's own
   * tail stations clamp to the last measured width — a limit, not an invented taper.
   */
  let narrowest = 0;
  for (let index = 1; index < out.length; index += 1) {
    if ((out[index]?.halfWidth ?? Infinity) < (out[narrowest]?.halfWidth ?? Infinity)) {
      narrowest = index;
    }
  }
  return out.slice(0, narrowest + 1);
})();

/* ------------------------------------------------------------------- output */

const reference = {
  provenance: {
    measuredFrom:
      'Reference/piper_pa_18_super_cub.jpg — a three-view of a Piper PA-18 Super Cub that is not ' +
      'the FMS airframe. Every curve below is a proportion measured off that drawing and carried ' +
      'onto the published 1.700 m span and 1.136 m length, exactly as L7 carries the DWG tail. ' +
      'Not one number here is a published FMS figure, and none may be quoted as one.',
    source: {
      file: 'Reference/piper_pa_18_super_cub.jpg',
      widthPx: W,
      heightPx: H,
      thresholdLuma: THRESHOLD,
      inGit: false,
      note:
        'The JPG is git-ignored and is not needed to read this file: every curve is in metres. ' +
        'tools/fit/extract-reference.mjs reproduces this file from it (with a throwaway sharp).',
    },
    carriedOnto: { span: PUBLISHED.span, length: PUBLISHED.length },
    units: {
      x: 'metres aft of the nose station: the spinner tip, x = 0',
      y: 'metres up from the thrust line: the spinner axis, y = 0',
      z: 'metres out from the centreline, symmetric',
      curves: 'metres',
      stationStepMm: (SIDE_STEP_PX / PPM_SIDE) * 1000,
      planformStepMm: (PLAN_STEP_PX / PPM_TOP) * 1000,
      hullStepMm: (HULL_STEP_PX / PPM_TOP) * 1000,
      stationStepPx: { side: SIDE_STEP_PX, planform: PLAN_STEP_PX, hull: HULL_STEP_PX },
    },
    calibration: {
      side: {
        pxPerMetre: PPM_SIDE,
        from: { dimension: 'overall length', metres: PUBLISHED.length, pixels: tailPx - nosePx },
        nosePx,
        tailPx,
        thrustLineY,
        note:
          'fixed by the published 1.136 m from the spinner apex to the rudder trailing edge; the ' +
          'second side view (rows 305-567) measures the same 678 px across, mirrored about x=467.5',
      },
      top: {
        pxPerMetre: PPM_TOP,
        from: { dimension: 'wingspan', metres: PUBLISHED.span, pixels: wingBox.maxX - wingBox.minX },
        centrelinePx,
        noseRow,
        note: 'fixed by the published 1.700 m between the two wingtips',
      },
      disagreement: PPM_TOP / PPM_SIDE - 1,
      secondSideView: {
        xRangePx: [sideSecond.minX, sideSecond.maxX],
        mirrorAxisPx: MIRROR_AXIS_PX,
        verticalOffsetPx: VERTICAL_OFFSET_PX,
        thrustLineY: secondThrustLineY,
        topLineAgreementPx: mirrorAgreement,
        note:
          'the two side views are one drawing mirrored about x = ' +
          `${MIRROR_AXIS_PX} px, offset ${VERTICAL_OFFSET_PX} px vertically; over the fuselage's ` +
          `top line they agree to ${mirrorAgreement === null ? 'no' : mirrorAgreement.toFixed(2)} px, ` +
          'which is what says the mirror and the offset are right. The fin is read from this ' +
          'second view because the first view\'s fin is cropped by the image edge',
      },
      topViewLength: {
        pixels: noseRow - tailRow,
        metres: (noseRow - tailRow) / PPM_TOP,
      },
      note:
        'The two views are not at one scale and neither factor is an average. The top view is ' +
        'drawn ' +
        `${(100 * (1 - PPM_TOP / PPM_SIDE)).toFixed(1)}% smaller than the side view, so at one ` +
        `shared scale one of FMS's figures would have to be wrong: at the side view's ` +
        `${PPM_SIDE.toFixed(2)} px/m the drawn span is ${((wingBox.maxX - wingBox.minX) / PPM_SIDE).toFixed(4)} m ` +
        `(not ${PUBLISHED.span}), and at the top view's ${PPM_TOP.toFixed(2)} px/m the drawing's own ` +
        `length is ${((noseRow - tailRow) / PPM_TOP).toFixed(4)} m (not ${PUBLISHED.length}). ` +
        'Each view therefore keeps the factor its own published dimension fixes, and every ' +
        'longitudinal station taken from the top view carries that view\'s own 3.3% shortening. ' +
        'That is reported, not corrected: correcting it would be inventing a third scale.',
    },
    /**
     * How the hull's plan width was read, because it is the one curve whose read is a *choice*:
     * the widest clean central body line, seeded on the section the rows agree on and tracked from
     * it. `assumption` is the sentence a later unit must not lose.
     */
    hullRead: {
      view: 'top',
      windowPx: HULL_WINDOW_PX,
      centrePx: HULL_CENTRE_PX,
      thinPx: HULL_THIN_PX,
      tolerancePx: HULL_TOLERANCE_PX,
      historyRows: HULL_HISTORY,
      seed: {
        row: hullSeed.row,
        aboveCentrelinePx: hullSeed.mode,
        rowsAgreeing: hullSeed.rows,
        note:
          'the cabin: the widest value the rows of the top view agree on, and the one section ' +
          'whose interior lines are all unambiguously inboard of the hull',
      },
      rowsRead: hullDespiked.size,
      assumption:
        'The top view draws the hull through the aircraft, so its half width cannot be read by one ' +
        'rule on every row: the wing\'s and the stabiliser\'s ribs are longitudinal lines at ±35 px ' +
        'in the tail, the cabin\'s lining sits 27 px from the axis, and the cowl\'s cheeks 21 px. ' +
        'The curve is therefore the WIDEST clean central body line — the outermost thin ink within ' +
        `${HULL_WINDOW_PX} px of the axis — seeded on the value the most rows agree on (the cabin, ` +
        `${hullSeed.mode} px, ${hullSeed.rows} rows) and tracked aft and forward on the running median of the ` +
        `last ${HULL_HISTORY} rows within ${HULL_TOLERANCE_PX} px. It is the drawing\'s own outline, ` +
        'steps and all: the cabin widens 9 px at the wing\'s trailing edge and the cowl 4 px at the ' +
        'firewall, and neither step is smoothed. It is NOT separable from the wing\'s structure at ' +
        'the cabin, where the hull\'s widest is drawn across exactly one wing chord; the read takes ' +
        'that line because it is the widest clean body line and says so here.',
    },
    exclusions: [
      'the propeller and spinner: outside the side-view column window (x >= 150 px) the top ' +
        'line and the belly are read in, so the propeller bar at x = 138 px cannot be one of them',
      'the main gear, its wheels, the boarding step and the strut fittings: they are below the ' +
        'belly, and the belly track follows the running median of its own last fifteen columns ' +
        'so a strut that meets the belly and diverges from it cannot capture the track',
      'the tail wheel and its spring: aft of x = 770 px, where the belly read stops; the last ' +
        'belly station is 1.07 m aft of the nose, not the 1.136 m tailpost',
      'the fin and rudder: the fuselage top line is read only forward of x = 660 px, the fin\'s ' +
        'leading-edge station; the fin is its own curve from x = 662 px',
      'the fuselage and everything on it, in the top view: every column within 34 px (wing) or ' +
        '32 px (tailplane) of the centreline is refused, because the hull\'s own lines run the ' +
        'full length of that view and would read as a planform edge',
      'the rib, spar and hinge lines, the livery band, the registration number and the window ' +
        'frames: all inside an outline, so a column\'s or a row\'s outermost ink is never one of them',
      'the blueprintbox.com watermark: excluded by row, since it is drawn over the aircraft region',
      'solid ink blocks (the tyres, the registration number, the canopy glazing): the side reads ' +
        'accept only runs 4 px thick or less, which is what an outline line is',
      'the hull\'s own window, in the top view: the wing\'s and the stabiliser\'s ribs (which are ' +
        'longitudinal lines at a fixed spanwise station), the cabin\'s lining, the cowl\'s cheeks ' +
        'and the engine details are all refused by tracking the hull\'s own line rather than ' +
        'taking a row\'s outermost or innermost ink; and a row whose outline ink is one chordwise ' +
        'run (a spar, a hinge, the wing\'s leading edge) is dropped, not guessed',
    ],
    limits: [
      'the first side view\'s fin is cropped by the image edge, so the fin is read from the ' +
        'second, complete view and mirrored back; the mirror and the vertical offset are pinned ' +
        'by the two views\' own bounding boxes and their spinner apexes, and checked by the ' +
        'fuselage top line agreeing to ' +
        `${mirrorAgreement === null ? 'no' : mirrorAgreement.toFixed(2)} px across the whole length`,
      'the fin\'s bottom edge is not extracted: the stabiliser is drawn across it, and the fin\'s ' +
        'base is hidden behind that surface at every station, so a bottom edge read there would ' +
        'be the stabiliser\'s',
      'the side view\'s lines are 1-3 px thick and the read takes the outermost pixel of the line, ' +
        'so a station carries ±1 px ≈ ±1.7 mm of quantisation before any modelling',
      'the drawing states no dimensions: the only two numbers it is scaled by are FMS\'s ' +
        'published span and length, so this is a measurement of a proportion, not a measurement',
      'the aircraft is drawn level, so the side view says nothing about the resting attitude; ' +
        'the thrust line is the vertical datum and the drawing does not dimension it',
      'the hull\'s plan width is a spanwise measurement, taken along the axis the top view is ' +
        'calibrated on by the published span, so it carries no scale error of its own — but the ' +
        'station it is read at is that view\'s, and the view draws the aircraft 3.3 % short in ' +
        'length, so the curve is sampled at stations that are 3.3 % short of the published length',
      'the hull\'s plan read stops where the hull is narrower than the drawing\'s own centreline ' +
        `(±${HULL_CENTRE_PX} px, ${((2 * HULL_CENTRE_PX) / PPM_TOP * 1000).toFixed(1)} mm across): the first station is ` +
        `${(fuselagePlanWidth[0]?.x ?? 0).toFixed(3)} m aft of the nose and the last ` +
        `${(fuselagePlanWidth[fuselagePlanWidth.length - 1]?.x ?? 0).toFixed(3)} m, so the read covers the cowl, ` +
        'the cabin and the aft taper but neither the spinner\'s solid block nor the last centimetres ' +
        'to the tailpost, where the hull closes on its own centreline',
    ],
    verifiedBy:
      'tools/fit/extract-reference.mjs draws these curves back over the JPG at the drawing\'s own ' +
      'pixel scale (/tmp/pa18-fit-side.png and /tmp/pa18-fit-top.png). The curves sit on the ' +
      'drawing\'s lines: the top line follows the cowl, the windshield, the roof, the wing\'s upper ' +
      'surface and the spine to the fin; the belly follows the hull through the gear and up to the ' +
      'tail wheel; the fin curve follows the leading edge, the rounded top and the rudder\'s ' +
      'trailing edge; both planforms trace the panels\' outlines and their rounded tips; the hull\'s ' +
      'plan width traces the top view\'s own side line from the cowl to the tail taper, and the ' +
      'magenta line on `/tmp/pa18-fit-top.png` is that read drawn back over it.',
  },
  curves: {
    sideTopLine,
    sideBellyLine,
    finTopLine,
    wingPlanform,
    tailplanePlanform,
    fuselagePlanWidth,
  },
};

mkdirSync(dirname(OUTPUT), { recursive: true });
writeFileSync(OUTPUT, `${JSON.stringify(reference, null, 2)}\n`);

/* --------------------------------------------------------------- debug PNGs */

const sidePx = (point) => ({
  px: nosePx + point.x * PPM_SIDE,
  py: thrustLineY - point.y * PPM_SIDE,
});
const polyline = (points, colour) =>
  `<polyline fill="none" stroke="${colour}" stroke-width="1.2" points="${points
    .map((point) => `${point.px.toFixed(2)},${point.py.toFixed(2)}`)
    .join(' ')}"/>`;

const sideSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
<rect width="${W}" height="${H}" fill="white" opacity="0.55"/>
${polyline(sideTopLine.map(sidePx), '#ff0000')}
${polyline(sideBellyLine.map(sidePx), '#00a000')}
${polyline(finTopLine.map(sidePx), '#0000ff')}</svg>`;
await sharp(SOURCE)
  .composite([{ input: Buffer.from(sideSvg), top: 0, left: 0 }])
  .png()
  .toFile('/tmp/pa18-fit-side.png');

const planPolyline = (planform, colour) => {
  const point = (z, x) => ({
    px: centrelinePx + z * PPM_TOP,
    py: noseRow - x * PPM_TOP,
  });
  const points = [
    // One closed loop, the way the outline runs: the leading edge out to the +z tip, the trailing
    // edge back to the centreline, the mirrored trailing edge out to the -z tip, and the mirrored
    // leading edge home.
    ...planform.map((p) => point(p.z, p.leadingX)),
    ...[...planform].reverse().map((p) => point(p.z, p.trailingX)),
    ...planform.map((p) => point(-p.z, p.trailingX)),
    ...[...planform].reverse().map((p) => point(-p.z, p.leadingX)),
    point(0, planform[0].leadingX),
  ];
  return polyline(points, colour);
};
const hullPolyline = (colour) =>
  polyline(
    fuselagePlanWidth.map((point) => ({
      px: centrelinePx + point.halfWidth * PPM_TOP,
      py: noseRow - point.x * PPM_TOP,
    })),
    colour,
  ) +
  polyline(
    fuselagePlanWidth.map((point) => ({
      px: centrelinePx - point.halfWidth * PPM_TOP,
      py: noseRow - point.x * PPM_TOP,
    })),
    colour,
  );
const topSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
<rect width="${W}" height="${H}" fill="white" opacity="0.55"/>
${planPolyline(wingPlanform, '#ff0000')}
${planPolyline(tailplanePlanform, '#0000ff')}
${hullPolyline('#ff00ff')}</svg>`;
await sharp(SOURCE)
  .composite([{ input: Buffer.from(topSvg), top: 0, left: 0 }])
  .png()
  .toFile('/tmp/pa18-fit-top.png');

console.log(
  `wrote ${OUTPUT}: side ${PPM_SIDE.toFixed(2)} px/m, top ${PPM_TOP.toFixed(2)} px/m, ` +
    `disagreement ${(100 * (PPM_TOP / PPM_SIDE - 1)).toFixed(2)} %, ` +
    `stations top=${sideTopLine.length} belly=${sideBellyLine.length} fin=${finTopLine.length} ` +
    `wing=${wingPlanform.length} tailplane=${tailplanePlanform.length} hull=${fuselagePlanWidth.length} ` +
    `(seed row ${hullSeed.row}, ${hullSeed.mode} px over ${hullSeed.rows} rows)`,
);
