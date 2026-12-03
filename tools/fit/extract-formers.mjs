/**
 * The bulkhead trace: the Super Cub plan's formers, found and outlined as pixels.
 *
 * The plan at `Reference/PA18_Super_Cub_oz4228.pdf` is a raster scan with no text layer, so
 * nothing in it is a coordinate a program can read: the only route to a cross-section is to find
 * the drawing of that cross-section in the ink and to trace its outline. This script does exactly
 * that and stops there — it emits candidate contours with their bounds and their areas in the
 * scan's own pixels, and it neither scales them, nor decides which fuselage station each one
 * belongs to, nor touches `src/render/geometry.ts`.
 *
 * It needs two packages and takes neither into this repository, the same way
 * `tools/fit/extract-reference.mjs` borrows `sharp`: `pdfjs-dist` and `@napi-rs/canvas`, installed
 * into a scratch directory with `npm` and resolved from there by explicit path, because ESM does
 * not read `NODE_PATH`.
 *
 *     mkdir -p /tmp/oz4228-render && cd /tmp/oz4228-render && npm init -y
 *     npm install pdfjs-dist@4.10.38 @napi-rs/canvas@0.1.100
 *     cd /home/sistemasdev/repos/simulador-rc
 *     node tools/fit/extract-formers.mjs
 *
 * `@napi-rs/canvas` is pinned to the `0.1.x` line that `pdfjs-dist` declares as its optional
 * dependency: with `1.x` installed, `page.render` aborts the process with a segfault, which reads
 * like a broken PDF rather than a version mismatch.
 *
 * **Why the pages are rendered rather than read as vectors.** Every page carries exactly one image
 * XObject painted over the whole page at 300 dpi (21963x10275, 9228x10083, 2319x3408 pixels), so
 * the render at 300 dpi is lossless with respect to the scan — no resampling, no invented detail.
 * The PNG is the artifact; the analysis reads those PNGs back.
 *
 * **Reading a 225-megapixel PNG without 900 MB of RGBA.** A raster this size is nearly a gigabyte
 * as pixels, so the decoder below inflates the IDAT stream and unfilters one scanline at a time,
 * block-averaging straight into a greyscale buffer. Peak memory is a couple of rows plus the
 * reduced image, and the same decoder serves the 150-dpi pass over all pages and the full-scale
 * pass over the chosen one.
 *
 * **Choosing the section sheet by measurement.** A sheet of bulkheads is many small, separate,
 * near-closed outlines of similar size; a general-arrangement sheet is a few drawings each large
 * enough to span a good part of the page, with their dimension lines and leaders fused into one
 * connected blob. Both facts are counted here: for every page, ink is 8-connected-component
 * labelled, components are classed by their bounding-box diagonal relative to the page diagonal
 * as *view-scale* (>= 0.30) or *part-scale* (0.02-0.15), and the spread of the part-scale sizes is
 * reported. A page whose ink is mostly view-scale is a general arrangement; a page whose ink is
 * mostly part-scale closed outlines packed at one size is a section sheet. The verdict is printed
 * with the numbers behind it, because it is an inference about a drawing, not a reading of a title.
 *
 * **What a "candidate" is, and what it is not.** A candidate is one part-scale ink component's
 * outer contour: the scan's ink boundary, traced by Moore neighbourhood walking and simplified
 * with Douglas-Peucker at `SIMPLIFY_PX`. That deliberately does not decide semantics — a former
 * ring, a ply strip, a lightening-hole plate and the sheet's title lettering are all closed
 * outlines in the ink, so all of them come out as candidates with the features that tell them
 * apart (`fill`, `interior`, `enclosedRegions`, `aspect`) and with the caveats recorded in the
 * report. Matching them to stations is the next unit's job.
 */

import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createInflate } from 'node:zlib';

const SCRATCH = process.env.OZ4228_BASE ?? '/tmp/oz4228-render';
const scratchRequire = createRequire(`${SCRATCH}/`);
const { createCanvas, loadImage } = await import(`${SCRATCH}/node_modules/@napi-rs/canvas/index.js`).catch(
  () => scratchRequire('@napi-rs/canvas'),
);

const PDF = new URL('../../Reference/PA18_Super_Cub_oz4228.pdf', import.meta.url).pathname;
const PAGE_DIR = '/tmp/oz4228-pages';
const REPORT_JSON = '/tmp/oz4228-analysis.json';
const FORMERS_JSON = '/tmp/oz4228-formers.json';
const OVERLAY_PNG = '/tmp/oz4228-formers-overlay.png';

const RENDER_DPI = 300;
const ANALYSIS_REDUCTION = 2; // every page is classified at 150 dpi, so the pages are comparable
const SIMPLIFY_PX = 2.0;
const MAX_POLYGON_POINTS = 400;
const MIN_PART_IN = 0.25; // smaller than any bulkhead on this plan, larger than any glyph run
const VIEW_SCALE = 0.3; // a component whose bbox diagonal is this much of the page's is a drawing
const PART_SCALE = 0.15;

// ---------------------------------------------------------------- render

async function renderPages() {
  const pdfjs = await import(`${SCRATCH}/node_modules/pdfjs-dist/legacy/build/pdf.mjs`);
  const doc = await pdfjs.getDocument({ url: PDF, isEvalSupported: false }).promise;
  const scale = RENDER_DPI / 72;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n += 1) {
    const page = await doc.getPage(n);
    const viewport = page.getViewport({ scale });
    const width = Math.round(viewport.width);
    const height = Math.round(viewport.height);
    const canvas = createCanvas(width, height);
    const context = canvas.getContext('2d');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    await page.render({ canvasContext: context, viewport }).promise;
    const name = `page-${String(n).padStart(3, '0')}.png`;
    writeFileSync(`${PAGE_DIR}/${name}`, canvas.toBuffer('image/png'));
    pages.push({ page: n, file: `${PAGE_DIR}/${name}`, width, height, points: [page.view[2], page.view[3]] });
  }
  return pages;
}

// ---------------------------------------------------------------- png -> greyscale

const paeth = (a, b, c) => {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

function pngChunks(file) {
  const chunks = [];
  let offset = 8;
  while (offset + 8 <= file.length) {
    const length = file.readUInt32BE(offset);
    const type = file.toString('latin1', offset + 4, offset + 8);
    chunks.push({ type, data: file.subarray(offset + 8, offset + 8 + length) });
    offset += 12 + length;
    if (type === 'IEND') break;
  }
  return chunks;
}

export function pngHeader(file) {
  const ihdr = pngChunks(file).find((chunk) => chunk.type === 'IHDR').data;
  return {
    width: ihdr.readUInt32BE(0),
    height: ihdr.readUInt32BE(4),
    bitDepth: ihdr[8],
    colourType: ihdr[9],
    interlace: ihdr[12],
  };
}

/**
 * Decode a PNG to greyscale, reduced by a block mean of an integer factor.
 *
 * The stream is inflated as it arrives and consumed one `filter byte + scanline` at a time, so the
 * unfiltered raster is never held whole. `reduction` of 2 on the 21963x10275 page turns a 900 MB
 * RGBA decode into a 56 MB greyscale one.
 */
export async function readPngGrey(path, reduction = 1) {
  const file = await readFile(path);
  const chunks = pngChunks(file);
  const { width, height, bitDepth, colourType, interlace } = pngHeader(file);
  if (bitDepth !== 8 || interlace !== 0 || ![0, 2, 6].includes(colourType)) {
    throw new Error(`unsupported PNG: depth=${bitDepth} colour=${colourType} interlace=${interlace}`);
  }
  const channels = colourType === 0 ? 1 : colourType === 2 ? 3 : 4;
  const stride = width * channels;
  const k = Math.max(1, reduction);
  const outWidth = Math.ceil(width / k);
  const outHeight = Math.ceil(height / k);
  const grey = new Uint8Array(outWidth * outHeight);
  const widths = new Int32Array(outWidth);
  for (let bx = 0; bx < outWidth; bx += 1) widths[bx] = Math.min(k, width - bx * k);

  const inflate = createInflate();
  for (const chunk of chunks) if (chunk.type === 'IDAT') inflate.write(chunk.data);
  inflate.end();
  const reader = streamReader(inflate);

  let prev = Buffer.alloc(stride);
  let row = Buffer.alloc(stride);
  const acc = new Float64Array(outWidth);
  const rows = new Int32Array(outHeight);
  for (let y = 0; y < height; y += 1) {
    const filter = (await reader.read(1))[0];
    row = Buffer.from(await reader.read(stride));
    if (filter === 1) for (let i = channels; i < stride; i += 1) row[i] = (row[i] + row[i - channels]) & 0xff;
    else if (filter === 2) for (let i = 0; i < stride; i += 1) row[i] = (row[i] + prev[i]) & 0xff;
    else if (filter === 3) {
      for (let i = 0; i < stride; i += 1) {
        const left = i >= channels ? row[i - channels] : 0;
        row[i] = (row[i] + ((left + prev[i]) >> 1)) & 0xff;
      }
    } else if (filter === 4) {
      for (let i = 0; i < stride; i += 1) {
        const left = i >= channels ? row[i - channels] : 0;
        const upLeft = i >= channels ? prev[i - channels] : 0;
        row[i] = (row[i] + paeth(left, prev[i], upLeft)) & 0xff;
      }
    }
    const by = Math.floor(y / k);
    for (let x = 0; x < width; x += 1) {
      const p = x * channels;
      acc[(x / k) | 0] += channels === 1 ? row[p] : (row[p] * 299 + row[p + 1] * 587 + row[p + 2] * 114) / 1000;
    }
    rows[by] += 1;
    if (Math.floor((y + 1) / k) !== by) {
      for (let bx = 0; bx < outWidth; bx += 1) grey[by * outWidth + bx] = Math.round(acc[bx] / (rows[by] * widths[bx]));
      acc.fill(0);
    }
    prev = row;
  }
  return { width, height, outWidth, outHeight, reduction: k, grey, bytes: file.length };
}

function streamReader(stream) {
  const iterator = stream[Symbol.asyncIterator]();
  let pending = Buffer.alloc(0);
  return {
    async read(count) {
      while (pending.length < count) {
        const next = await iterator.next();
        if (next.done) throw new Error('png: stream ended early');
        pending = pending.length === 0 ? next.value : Buffer.concat([pending, next.value]);
      }
      const out = pending.subarray(0, count);
      pending = pending.subarray(count);
      return out;
    },
  };
}

// ---------------------------------------------------------------- ink and components

/** Otsu's threshold on the greyscale histogram: a scan's own ink/paper split, per page. */
export function otsuThreshold(grey) {
  const histogram = new Float64Array(256);
  for (const value of grey) histogram[value] += 1;
  let sum = 0;
  for (let i = 0; i < 256; i += 1) sum += i * histogram[i];
  let sumB = 0;
  let weightB = 0;
  let best = 0;
  let bestVariance = -1;
  for (let t = 0; t < 256; t += 1) {
    weightB += histogram[t];
    if (weightB === 0) continue;
    const weightF = grey.length - weightB;
    if (weightF === 0) break;
    sumB += t * histogram[t];
    const between = weightB * weightF * (sumB / weightB - (sum - sumB) / weightF) ** 2;
    if (between > bestVariance) {
      bestVariance = between;
      best = t;
    }
  }
  return best;
}

/**
 * 8-connected components of the ink, with their bounds.
 *
 * The flood fill keeps a `Uint8Array` visited bitmap rather than an `Int32Array` label map when
 * `withLabels` is false; the full-scale pass needs the label map, the classification pass does not.
 */
export function labelInk({ outWidth: width, outHeight: height, grey }, threshold, { withLabels = false } = {}) {
  const ink = new Uint8Array(width * height);
  for (let i = 0; i < ink.length; i += 1) ink[i] = grey[i] < threshold ? 1 : 0;
  const labels = withLabels ? new Int32Array(width * height).fill(-1) : null;
  const visited = new Uint8Array(width * height);
  let stack = new Int32Array(1 << 16);
  const components = [];
  for (let start = 0; start < ink.length; start += 1) {
    if (ink[start] !== 1 || visited[start] === 1) continue;
    const id = components.length;
    let top = 0;
    stack[top++] = start;
    visited[start] = 1;
    if (labels) labels[start] = id;
    let area = 0;
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    while (top > 0) {
      const p = stack[--top];
      const y = (p / width) | 0;
      const x = p - y * width;
      area += 1;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (top > stack.length - 9) {
        const grown = new Int32Array(stack.length * 2);
        grown.set(stack);
        stack = grown;
      }
      for (let dy = -1; dy <= 1; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const q = ny * width + nx;
          if (ink[q] === 1 && visited[q] === 0) {
            visited[q] = 1;
            if (labels) labels[q] = id;
            stack[top++] = q;
          }
        }
      }
    }
    components.push({ id, area, bbox: [minX, minY, maxX - minX + 1, maxY - minY + 1] });
  }
  return { ink, labels, components, width, height };
}

// ---------------------------------------------------------------- per-page classification

const quantile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)))];
const round = (value, digits = 3) => Number(value.toFixed(digits));

function classifyPage(page, raster, threshold) {
  const { ink, components, width, height } = labelInk(raster, threshold);
  let inked = 0;
  for (const value of ink) inked += value;
  const diagonal = Math.hypot(width, height);
  const pageArea = width * height;
  const pxPerInch = RENDER_DPI / raster.reduction;

  let frame = 0;
  const parts = [];
  const views = [];
  let inkInParts = 0;
  let inkInViews = 0;
  for (const component of components) {
    const [, , bw, bh] = component.bbox;
    const bboxArea = bw * bh;
    if (bw >= 0.9 * width && bh >= 0.9 * height) {
      frame += 1;
      continue;
    }
    const relative = Math.hypot(bw, bh) / diagonal;
    if (relative >= VIEW_SCALE) {
      views.push(component);
      inkInViews += component.area;
      continue;
    }
    if (relative <= PART_SCALE && Math.min(bw, bh) >= MIN_PART_IN * pxPerInch && bboxArea <= 0.2 * pageArea) {
      parts.push({ ...component, fill: component.area / bboxArea });
      inkInParts += component.area;
    }
  }
  const sizes = parts.map((part) => Math.hypot(part.bbox[2], part.bbox[3])).sort((a, b) => a - b);
  const inches = sizes.map((size) => size / pxPerInch);
  const median = inches.length ? quantile(inches, 0.5) : null;
  const hollow = parts.filter((part) => part.fill <= 0.35).length;
  const largestPart = parts.reduce((best, part) => (part.bbox[2] * part.bbox[3] > (best ? best.bbox[2] * best.bbox[3] : 0) ? part : best), null);

  return {
    page: page.page,
    file: page.file,
    pixels: `${width}x${height}`,
    inches: `${round(width / pxPerInch, 1)}x${round(height / pxPerInch, 1)}`,
    reducedBy: raster.reduction,
    threshold,
    inkFraction: round(inked / pageArea, 4),
    components: components.length,
    pageFrame: frame,
    viewScaleComponents: {
      count: views.length,
      inkShare: round(inkInViews / Math.max(1, inked), 3),
      largest: views.reduce((best, view) => Math.max(best, Math.hypot(view.bbox[2], view.bbox[3]) / diagonal), 0) === 0
        ? null
        : [round(Math.max(...views.map((view) => view.bbox[2] / pxPerInch)), 2), round(Math.max(...views.map((view) => view.bbox[3] / pxPerInch)), 2)],
    },
    partScaleComponents: {
      count: parts.length,
      hollow,
      inkShare: round(inkInParts / Math.max(1, inked), 3),
      diagonalInches: inches.length
        ? { p10: round(quantile(inches, 0.1), 2), p25: round(quantile(inches, 0.25), 2), median: round(median, 2), p75: round(quantile(inches, 0.75), 2), p90: round(quantile(inches, 0.9), 2), max: round(inches[inches.length - 1], 2) }
        : null,
      iqrOverMedian: inches.length ? round((quantile(inches, 0.75) - quantile(inches, 0.25)) / median, 3) : null,
      largestPartInches: largestPart ? [round(largestPart.bbox[2] / pxPerInch, 2), round(largestPart.bbox[3] / pxPerInch, 2)] : null,
      largestPartInkShare: largestPart ? round(largestPart.area / Math.max(1, inked), 3) : null,
    },
  };
}

/**
 * The inference, written as a rule rather than a nod: section sheets carry their ink in part-scale
 * outlines and general arrangements carry it in view-scale drawings. Where two pages qualify (this
 * plan has two), the one whose parts are the more uniform in size wins, because a bulkhead set is
 * drawn at one scale on one sheet while a mixed parts sheet is not.
 */
function chooseSectionPage(pages) {
  const scored = pages.map((page) => {
    const parts = page.partScaleComponents;
    const partsCarryInk = parts.inkShare > page.viewScaleComponents.inkShare;
    const uniform = parts.iqrOverMedian === null ? 99 : parts.iqrOverMedian;
    return { page, qualified: pageFrameOk(page) && partsCarryInk && parts.hollow >= 10, score: parts.count - uniform * 10 };
  });
  const qualified = scored.filter((entry) => entry.qualified).sort((a, b) => b.score - a.score);
  return { scored, chosen: qualified[0]?.page ?? scored.sort((a, b) => b.score - a.score)[0].page, qualified: qualified.map((entry) => entry.page.page) };
}

const pageFrameOk = (page) => page.viewScaleComponents.inkShare < 0.5;

// ---------------------------------------------------------------- contour tracing

/** Moore-neighbour walking of one component's outer boundary, in pixel coordinates. */
export function traceContour({ labels, width, height }, id, bbox) {
  const [bx, by, bw, bh] = bbox;
  const inside = (x, y) => x >= bx && y >= by && x < bx + bw && y < by + bh && labels[y * width + x] === id;
  let startX = -1;
  let startY = -1;
  for (let y = by; y < by + bh && startX < 0; y += 1) {
    for (let x = bx; x < bx + bw; x += 1) {
      if (labels[y * width + x] === id) {
        startX = x;
        startY = y;
        break;
      }
    }
  }
  if (startX < 0) return [];
  const neighbours = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  const points = [[startX, startY]];
  let cx = startX;
  let cy = startY;
  let direction = 6; // came from the left, i.e. scanning the top row left to right
  const first = startX + startY * width;
  for (let guard = 0; guard < 4 * bw * bh + 16; guard += 1) {
    let found = -1;
    for (let step = 0; step < 8; step += 1) {
      const d = (direction + 6 + step) % 8; // start looking behind the direction of travel
      const nx = cx + neighbours[d][0];
      const ny = cy + neighbours[d][1];
      if (inside(nx, ny)) {
        found = d;
        cx = nx;
        cy = ny;
        break;
      }
    }
    if (found < 0) break; // isolated pixel
    direction = found;
    if (cx === startX && cy === startY) break;
    if (cx + cy * width === first) break;
    points.push([cx, cy]);
  }
  return points;
}

function perpendicularDistance(point, a, b) {
  const [px, py] = point;
  const [ax, ay] = a;
  const [bx, by] = b;
  const dx = bx - ax;
  const dy = by - ay;
  const length = Math.hypot(dx, dy);
  if (length === 0) return Math.hypot(px - ax, py - ay);
  return Math.abs(dy * px - dx * py + bx * ay - by * ax) / length;
}

/** Douglas-Peucker on an open polyline. */
export function simplify(points, epsilon) {
  if (points.length < 3) return points.slice();
  let worst = 0;
  let index = 0;
  for (let i = 1; i < points.length - 1; i += 1) {
    const distance = perpendicularDistance(points[i], points[0], points[points.length - 1]);
    if (distance > worst) {
      worst = distance;
      index = i;
    }
  }
  if (worst <= epsilon) return [points[0], points[points.length - 1]];
  return [...simplify(points.slice(0, index + 1), epsilon).slice(0, -1), ...simplify(points.slice(index), epsilon)];
}

/** Simplest faithful reduction of a closed contour: Douglas-Peucker, then arc-length resampling. */
export function downsampleContour(points, limit = MAX_POLYGON_POINTS) {
  const closed = [...points, points[0]];
  let simplified = simplify(closed, SIMPLIFY_PX);
  simplified = simplified.slice(0, -1); // the ring closes implicitly
  if (simplified.length <= limit) return simplified.map(([x, y]) => [Math.round(x), Math.round(y)]);
  const lengths = [0];
  for (let i = 1; i <= simplified.length; i += 1) {
    const a = simplified[i - 1];
    const b = simplified[i % simplified.length];
    lengths.push(lengths[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = lengths[lengths.length - 1];
  const step = total / limit;
  const out = [];
  let cursor = 1;
  for (let s = 0; s < limit; s += 1) {
    const target = s * step;
    while (cursor < lengths.length - 1 && lengths[cursor] < target) cursor += 1;
    const a = simplified[cursor - 1];
    const b = simplified[cursor % simplified.length];
    const span = lengths[cursor] - lengths[cursor - 1] || 1;
    const t = (target - lengths[cursor - 1]) / span;
    out.push([Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t)]);
  }
  return out;
}

const shoelace = (points) => {
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const [x1, y1] = points[i];
    const [x2, y2] = points[(i + 1) % points.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) / 2;
};

/**
 * White regions wholly enclosed by the drawn outline, inside the candidate's bounding box.
 *
 * A bulkhead ring encloses its own interior and every lightening hole shows up here, while a strip
 * of lettering encloses nothing it does not also open onto the box edge — the feature that keeps
 * "labelled as ink" from being mistaken for "a shape with holes in it".
 */
function enclosedRegions({ ink, width }, bbox) {
  const [bx, by, bw, bh] = bbox;
  const seen = new Uint8Array(bw * bh);
  const stack = new Int32Array(bw * bh);
  let count = 0;
  for (let y = 0; y < bh; y += 1) {
    for (let x = 0; x < bw; x += 1) {
      const local = y * bw + x;
      if (seen[local] === 1 || ink[(by + y) * width + bx + x] === 1) continue;
      let top = 0;
      stack[top++] = local;
      seen[local] = 1;
      let touchesEdge = false;
      while (top > 0) {
        const p = stack[--top];
        const py = (p / bw) | 0;
        const px = p - py * bw;
        if (px === 0 || py === 0 || px === bw - 1 || py === bh - 1) touchesEdge = true;
        for (let dy = -1; dy <= 1; dy += 1) {
          const ny = py + dy;
          if (ny < 0 || ny >= bh) continue;
          for (let dx = -1; dx <= 1; dx += 1) {
            const nx = px + dx;
            if (nx < 0 || nx >= bw) continue;
            const q = ny * bw + nx;
            if (seen[q] === 1 || ink[(by + ny) * width + bx + nx] === 1) continue;
            seen[q] = 1;
            stack[top++] = q;
          }
        }
      }
      if (!touchesEdge) count += 1;
    }
  }
  return count;
}

// ---------------------------------------------------------------- extraction

function extractCandidates(page, raster, threshold) {
  const { ink, labels, components, width, height } = labelInk(raster, threshold, { withLabels: true });
  const diagonal = Math.hypot(width, height);
  const pxPerInch = RENDER_DPI / raster.reduction;
  const minPartPx = MIN_PART_IN * pxPerInch;
  const candidates = [];
  const rejected = { viewScale: 0, tooSmall: 0, frame: 0 };
  for (const component of components) {
    const [, , bw, bh] = component.bbox;
    if (bw >= 0.9 * width && bh >= 0.9 * height) {
      rejected.frame += 1;
      continue;
    }
    const relative = Math.hypot(bw, bh) / diagonal;
    if (relative > PART_SCALE) {
      rejected.viewScale += 1;
      continue;
    }
    if (Math.min(bw, bh) < minPartPx) {
      rejected.tooSmall += 1;
      continue;
    }
    const contour = traceContour({ labels, width, height }, component.id, component.bbox);
    if (contour.length < 8) {
      rejected.tooSmall += 1;
      continue;
    }
    const polygon = downsampleContour(contour);
    const bboxArea = bw * bh;
    candidates.push({
      index: candidates.length,
      componentId: component.id,
      bbox: component.bbox,
      inkPixels: component.area,
      polygonPixels: Math.round(shoelace(contour)),
      area: Math.round(shoelace(polygon)),
      fill: round(component.area / bboxArea, 3),
      interior: round(1 - component.area / Math.max(1, shoelace(contour)), 3),
      enclosedRegions: enclosedRegions({ ink, width }, component.bbox),
      aspect: round(Math.max(bw, bh) / Math.min(bw, bh), 2),
      vertices: polygon.length,
      polygon,
    });
  }
  candidates.sort((a, b) => b.area - a.area);
  const reindexed = candidates.map((candidate, index) => ({ ...candidate, index }));
  return { candidates: reindexed, rejected, raster: { width, height, reduction: raster.reduction, pxPerInch } };
}

async function drawOverlay(page, { candidates, raster }) {
  const image = await loadImage(page.file);
  const canvas = createCanvas(image.width, image.height);
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0);
  const scale = image.width / raster.width;
  context.lineWidth = Math.max(2, Math.round(3 * scale / (image.width / 2000)));
  context.font = `${Math.round(34 * (image.width / 2400))}px sans-serif`;
  for (const candidate of candidates) {
    context.strokeStyle = candidate.fill <= 0.35 ? '#d02020' : '#1f6fd0';
    context.beginPath();
    candidate.polygon.forEach(([x, y], i) => {
      const px = (x + 0.5) * scale;
      const py = (y + 0.5) * scale;
      if (i === 0) context.moveTo(px, py);
      else context.lineTo(px, py);
    });
    context.closePath();
    context.stroke();
    const [bx, by, bw] = candidate.bbox;
    context.fillStyle = '#ffffff';
    const labelX = (bx + bw * 0.35) * scale;
    const labelY = (by + 14) * scale;
    context.fillRect(labelX - 4, labelY - context.fontSize, context.fontSize * (String(candidate.index).length + 1), context.fontSize * 1.2);
    context.fillStyle = '#101010';
    context.fillText(String(candidate.index), labelX, labelY);
  }
  writeFileSync(OVERLAY_PNG, canvas.toBuffer('image/png'));
}

// ---------------------------------------------------------------- run

mkdirSync(PAGE_DIR, { recursive: true });

/** The pages already on disk, so a re-analysis does not re-render 225 megapixels of scan. */
async function existingPages() {
  const files = readdirSync(PAGE_DIR).filter((name) => /^page-\d{3}\.png$/.test(name)).sort();
  const pages = [];
  for (const name of files) {
    const file = `${PAGE_DIR}/${name}`;
    const { width, height } = pngHeader(await readFile(file));
    pages.push({ page: Number(name.slice(5, 8)), file, width, height, points: null });
  }
  return pages;
}

const reuse = !process.argv.includes('--re-render') && existsSync(`${PAGE_DIR}/page-001.png`);
let renderMs = 0;
let pages;
if (reuse) {
  pages = await existingPages();
} else {
  const started = Date.now();
  pages = await renderPages();
  renderMs = Date.now() - started;
}

const analysis = [];
for (const page of pages) {
  const raster = await readPngGrey(page.file, ANALYSIS_REDUCTION);
  const threshold = otsuThreshold(raster.grey);
  analysis.push(classifyPage(page, raster, threshold));
}

const decision = chooseSectionPage(analysis);
const chosen = decision.chosen;
const chosenRaster = await readPngGrey(chosen.file, 1);
const chosenThreshold = otsuThreshold(chosenRaster.grey);
const extraction = extractCandidates(chosen, chosenRaster, chosenThreshold);
await drawOverlay(chosen, extraction);

const formers = {
  source: 'Reference/PA18_Super_Cub_oz4228.pdf',
  renderDpi: RENDER_DPI,
  analysisReduction: ANALYSIS_REDUCTION,
  minPartInches: MIN_PART_IN,
  simplifyPixels: SIMPLIFY_PX,
  sectionSheet: {
    page: chosen.page,
    pixels: [chosen.width, chosen.height],
    inchesPerPixel: round(1 / (RENDER_DPI / chosenRaster.reduction), 6),
    threshold: chosenThreshold,
    inferredFrom: analysis.map((page) => ({
      page: page.page,
      viewScaleInkShare: page.viewScaleComponents.inkShare,
      partScaleInkShare: page.partScaleComponents.inkShare,
      partCount: page.partScaleComponents.count,
      partSizeIqrOverMedian: page.partScaleComponents.iqrOverMedian,
    })),
  },
  candidateCount: extraction.candidates.length,
  candidates: extraction.candidates.map((candidate) => ({
    index: candidate.index,
    bbox: candidate.bbox,
    area: candidate.area,
    inkPixels: candidate.inkPixels,
    fill: candidate.fill,
    interior: candidate.interior,
    enclosedRegions: candidate.enclosedRegions,
    aspect: candidate.aspect,
    vertices: candidate.vertices,
    polygon: candidate.polygon,
  })),
};
writeFileSync(FORMERS_JSON, `${JSON.stringify(formers, null, 2)}\n`);
writeFileSync(REPORT_JSON, `${JSON.stringify({ analysis, rejected: extraction.rejected }, null, 2)}\n`);

console.log(JSON.stringify({
  renderMs,
  analysedPages: analysis,
  decision: { qualified: decision.qualified, chosen: chosen.page, rule: 'part-scale ink share > view-scale ink share, >= 10 hollow parts, then most uniform part size' },
  extraction: {
    candidates: extraction.candidates.length,
    rejected: extraction.rejected,
    bboxSizes: (() => {
      const px = extraction.raster.pxPerInch;
      const dims = extraction.candidates.map((c) => Math.min(c.bbox[2], c.bbox[3]) / px).sort((a, b) => a - b);
      const big = extraction.candidates.map((c) => Math.max(c.bbox[2], c.bbox[3]) / px).sort((a, b) => a - b);
      return {
        minDimInches: { min: round(dims[0], 2), p25: round(quantile(dims, 0.25), 2), median: round(quantile(dims, 0.5), 2), p75: round(quantile(dims, 0.75), 2), max: round(dims[dims.length - 1], 2) },
        maxDimInches: { min: round(big[0], 2), median: round(quantile(big, 0.5), 2), max: round(big[big.length - 1], 2) },
      };
    })(),
    largestFive: extraction.candidates.slice(0, 5).map((c) => ({ index: c.index, bbox: c.bbox, fill: c.fill, aspect: c.aspect })),
  },
  outputs: { pages: PAGE_DIR, formers: FORMERS_JSON, overlay: OVERLAY_PNG, analysis: REPORT_JSON },
}, null, 2));
