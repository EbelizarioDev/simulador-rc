/**
 * M10 T1: the production bundle is served by GitHub Pages under /simulador-rc/.
 * The config is read as text (vitest never loads vite.config.ts), like the
 * index.html assertions in the other render tests.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const CONFIG = readFileSync(new URL('../../vite.config.ts', import.meta.url), 'utf8');

describe('GitHub Pages base path', () => {
  it('builds and previews under /simulador-rc/ and keeps / for the dev server', () => {
    expect(CONFIG).toMatch(/PAGES_BASE = '\/simulador-rc\/'/);
    // `vite preview` runs the config as `serve` with `isPreview`: without it the
    // preview serves the bundle at / and every /simulador-rc/ asset falls back to
    // index.html (found in the owner's browser trial).
    expect(CONFIG).toMatch(/base: command === 'build' \|\| isPreview \? PAGES_BASE : '\/'/);
  });
});
