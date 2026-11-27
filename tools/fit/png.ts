/**
 * A PNG writer and a small drawing surface, in Node's own `zlib` and nothing else.
 *
 * The overlay this tool hands a human has to be legible without a browser, an image library or a
 * dependency this repository does not take, so the file is assembled the way the format actually
 * works: one filter byte per scanline, `zlib.deflateSync` for the pixel data, and the four chunks
 * a decoder insists on (`IHDR`, `IDAT`, `IEND`, with their CRCs). It is 60 lines instead of a
 * package, and it is the same output a package would give.
 *
 * The text is a 5x7 bitmap font, because a label is what makes an axis trustworthy: a picture of
 * two outlines with no scale cannot be checked, and the point of this tool is that the parent can
 * check it.
 */

import { deflateSync } from 'node:zlib';

/** An RGB raster, top row first. */
export interface Canvas {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

export type Colour = readonly [number, number, number];

export const BLACK: Colour = [24, 26, 30];
export const WHITE: Colour = [255, 255, 255];
export const GREY: Colour = [150, 154, 160];
export const LIGHT_GREY: Colour = [222, 226, 230];
export const REFERENCE_BLUE: Colour = [30, 80, 200];
export const MODEL_RED: Colour = [205, 40, 40];

export function createCanvas(width: number, height: number, background: Colour = WHITE): Canvas {
  const data = new Uint8Array(width * height * 3);
  for (let index = 0; index < width * height; index += 1) {
    data[index * 3] = background[0];
    data[index * 3 + 1] = background[1];
    data[index * 3 + 2] = background[2];
  }
  return { width, height, data };
}

export function setPixel(canvas: Canvas, x: number, y: number, colour: Colour): void {
  const px = Math.round(x);
  const py = Math.round(y);
  if (px < 0 || py < 0 || px >= canvas.width || py >= canvas.height) {
    return;
  }
  const offset = (py * canvas.width + px) * 3;
  canvas.data[offset] = colour[0];
  canvas.data[offset + 1] = colour[1];
  canvas.data[offset + 2] = colour[2];
}

/** A filled rectangle, clipped to the canvas. */
export function fillRect(
  canvas: Canvas,
  x: number,
  y: number,
  width: number,
  height: number,
  colour: Colour,
): void {
  const x0 = Math.max(0, Math.round(x));
  const y0 = Math.max(0, Math.round(y));
  const x1 = Math.min(canvas.width, Math.round(x + width));
  const y1 = Math.min(canvas.height, Math.round(y + height));
  for (let py = y0; py < y1; py += 1) {
    for (let px = x0; px < x1; px += 1) {
      const offset = (py * canvas.width + px) * 3;
      canvas.data[offset] = colour[0];
      canvas.data[offset + 1] = colour[1];
      canvas.data[offset + 2] = colour[2];
    }
  }
}

/** A straight line, one pixel thick, by integer Bresenham. */
export function drawLine(
  canvas: Canvas,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  colour: Colour,
): void {
  let x = Math.round(x0);
  let y = Math.round(y0);
  const endX = Math.round(x1);
  const endY = Math.round(y1);
  const dx = Math.abs(endX - x);
  const dy = Math.abs(endY - y);
  const stepX = x < endX ? 1 : -1;
  const stepY = y < endY ? 1 : -1;
  let error = dx - dy;
  for (;;) {
    setPixel(canvas, x, y, colour);
    if (x === endX && y === endY) {
      return;
    }
    const doubled = 2 * error;
    if (doubled > -dy) {
      error -= dy;
      x += stepX;
    }
    if (doubled < dx) {
      error += dx;
      y += stepY;
    }
  }
}

/** A polyline through the points, each segment drawn. */
export function drawPolyline(
  canvas: Canvas,
  points: readonly { readonly x: number; readonly y: number }[],
  colour: Colour,
): void {
  for (let index = 0; index + 1 < points.length; index += 1) {
    const a = points[index];
    const b = points[index + 1];
    if (a === undefined || b === undefined) {
      continue;
    }
    drawLine(canvas, a.x, a.y, b.x, b.y, colour);
  }
}

/** A dashed horizontal or vertical rule, for an axis. */
export function drawRule(
  canvas: Canvas,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  colour: Colour,
  dash = 4,
  gap = 4,
): void {
  const length = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.max(1, Math.floor(length));
  for (let step = 0; step <= steps; step += 1) {
    if (Math.floor(step / dash) % 2 === 1 && gap > 0) {
      continue;
    }
    const t = step / steps;
    setPixel(canvas, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, colour);
  }
}

/* -------------------------------------------------------------------------- */
/* A 5x7 font, upper case only: the labels this tool needs and nothing else     */
/* -------------------------------------------------------------------------- */

const GLYPHS: Readonly<Record<string, readonly string[]>> = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11100', '10010', '10001', '10001', '10001', '10010', '11100'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '00010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  ',': ['00000', '00000', '00000', '00000', '01100', '00100', '01000'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '+': ['00000', '00100', '00100', '11111', '00100', '00100', '00000'],
  '=': ['00000', '00000', '11111', '00000', '11111', '00000', '00000'],
  '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
  ':': ['00000', '01100', '01100', '00000', '01100', '01100', '00000'],
  '%': ['11001', '11010', '00010', '00100', '01000', '01011', '10011'],
  '(': ['00010', '00100', '01000', '01000', '01000', '00100', '00010'],
  ')': ['01000', '00100', '00010', '00010', '00010', '00100', '01000'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};

/** Draw text at a pixel position, `scale` device pixels per font pixel. */
export function drawText(
  canvas: Canvas,
  x: number,
  y: number,
  text: string,
  colour: Colour,
  scale = 1,
): number {
  let cursor = x;
  for (const character of text.toUpperCase()) {
    const glyph = GLYPHS[character];
    if (glyph === undefined) {
      cursor += 6 * scale;
      continue;
    }
    for (let row = 0; row < glyph.length; row += 1) {
      const bits = glyph[row] as string;
      for (let column = 0; column < bits.length; column += 1) {
        if (bits[column] !== '1') {
          continue;
        }
        fillRect(canvas, cursor + column * scale, y + row * scale, scale, scale, colour);
      }
    }
    cursor += 6 * scale;
  }
  return cursor;
}

/* -------------------------------------------------------------------------- */
/* PNG                                                                        */
/* -------------------------------------------------------------------------- */

const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) === 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] as number) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, payload: Uint8Array): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), Buffer.from(payload)]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(payload.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

/** Encode the canvas as a truecolour PNG. */
export function encodePng(canvas: Canvas): Buffer {
  const { width, height, data } = canvas;
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let row = 0; row < height; row += 1) {
    raw[row * (stride + 1)] = 0; // filter type 0: none
    Buffer.from(data.buffer, data.byteOffset + row * stride, stride).copy(
      raw,
      row * (stride + 1) + 1,
    );
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // colour type: truecolour
  header[10] = 0;
  header[11] = 0;
  header[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', new Uint8Array(0)),
  ]);
}
