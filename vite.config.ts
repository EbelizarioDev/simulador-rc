/**
 * Vite: the dev server and the production bundle for the 3D viewer.
 *
 * `npm run dev` serves `index.html` from the repository root and transforms the
 * TypeScript as it is asked for it, so the viewer runs with no build step of its
 * own. `npm run build` writes `dist/`, which `.gitignore` already excludes. The
 * bundle does carry the airframe's own versioned images — `src/assets/airframe/`,
 * imported as asset URLs by `src/render/airframe.ts` — because ADR 0005 admits
 * images for the airframe and nowhere else. The airfield is still generated in
 * code at runtime: no image, mesh or external URL is loaded for it, and nothing in
 * the scene is fetched at runtime.
 *
 * GitHub Pages serves the repository's site under `/simulador-rc/`, so the
 * production bundle is built with that base path; the dev server keeps `/` so
 * `npm run dev` still opens at http://localhost:5173/ (M10 T1).
 *
 * Nothing here changes how the tests run: `vitest.config.ts` is a separate file
 * and `npm test` never loads this one.
 */

import { defineConfig } from 'vite';

/** The path GitHub Pages serves this repository's site under. */
export const PAGES_BASE = '/simulador-rc/';

export default defineConfig(({ command, isPreview }) => ({
  base: command === 'build' || isPreview ? PAGES_BASE : '/',
  // The core's own modules import each other without file extensions (Node strips
  // the types and the demo's hook resolves them), so the bundle has to resolve
  // them the same way rather than insisting on `./frames.ts`.
  resolve: {
    extensions: ['.ts', '.mts', '.js', '.mjs', '.json'],
  },
  build: {
    // Top-level await and class fields are in the core already; ES2022 is what
    // every browser the owner might fly this on keeps.
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
    // A viewer is not a library: keep the warning threshold honest but quiet.
    chunkSizeWarningLimit: 1024,
  },
  server: {
    port: 5173,
    strictPort: false,
  },
}));
