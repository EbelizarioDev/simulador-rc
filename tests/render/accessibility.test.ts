/**
 * M10 T4 (odd/tasks/polish-delivery.md S5): the accessibility pass, pinned on
 * index.html's own text — readable contrast computed from the CSS tokens, a
 * visible focus ring on every focusable control, and reduced motion honoured.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const INDEX = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');

type Rgb = readonly [number, number, number];

function token(name: string): string {
  const match = INDEX.match(new RegExp(`--${name}:\\s*([^;]+);`));
  if (!match?.[1]) throw new Error(`index.html has no --${name}`);
  return match[1].trim();
}

function hex(value: string): Rgb {
  const m = value.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!m) throw new Error(`not a #rrggbb colour: ${value}`);
  return [parseInt(m[1]!, 16), parseInt(m[2]!, 16), parseInt(m[3]!, 16)];
}

/** An rgba() background composited over the brightest possible scene behind it. */
function overWhite(value: string): Rgb {
  const m = value.match(/^rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\s*\)$/);
  if (!m) throw new Error(`not an rgba() colour: ${value}`);
  const alpha = Number(m[4]);
  const mix = (c: string): number => alpha * Number(c) + (1 - alpha) * 255;
  return [mix(m[1]!), mix(m[2]!), mix(m[3]!)];
}

function luminance([r, g, b]: Rgb): number {
  const lin = (c: number): number => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe('readable contrast (WCAG AA, 4.5:1)', () => {
  // The panels are translucent over a 3D scene, so the worst case is the panel
  // over white (sunlit ground or sky), not over the dark tint alone.
  const background = overWhite(token('hud-bg'));

  for (const name of ['hud-fg', 'hud-dim', 'hud-flag']) {
    it(`--${name} on --hud-bg over a white scene is at least 4.5:1`, () => {
      expect(contrast(hex(token(name)), background)).toBeGreaterThanOrEqual(4.5);
    });
  }

  it('a pressed toolbar or lesson button (#2f6f8f) keeps --hud-fg at least 4.5:1', () => {
    expect(INDEX).toMatch(/aria-pressed="true"\] \{ background: #2f6f8f/);
    expect(contrast(hex(token('hud-fg')), hex('#2f6f8f'))).toBeGreaterThanOrEqual(4.5);
  });

  it('the focus ring colour stands out from the panel at least 3:1 (non-text)', () => {
    expect(contrast(hex('#ffd76b'), background)).toBeGreaterThanOrEqual(3);
  });
});

describe('visible focus on every focusable control', () => {
  it('has a page-wide :focus-visible ring, not only inside #calibration', () => {
    expect(INDEX).toMatch(/^\s*:focus-visible\s*\{[^}]*outline:\s*\d+px solid #ffd76b/m);
  });

  it('never removes the outline', () => {
    expect(INDEX).not.toMatch(/outline:\s*(none|0)\b/);
  });
});

describe('reduced motion', () => {
  it('turns off transitions, animations and smooth scrolling page-wide', () => {
    const block = INDEX.match(
      /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\*,\s*\*::before,\s*\*::after\s*\{([^}]*)\}/,
    );
    expect(block).not.toBeNull();
    expect(block![1]).toMatch(/transition:\s*none !important/);
    expect(block![1]).toMatch(/animation:\s*none !important/);
    expect(block![1]).toMatch(/scroll-behavior:\s*auto !important/);
  });
});
