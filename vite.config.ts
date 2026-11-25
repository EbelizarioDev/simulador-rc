/**
 * Vite: the dev server and the production bundle for the 3D viewer.
 *
 * `npm run dev` serves `index.html` from the repository root and transforms the
 * TypeScript as it is asked for it, so the viewer runs with no build step of its
 * own. `npm run build` writes `dist/`, which `.gitignore` already excludes — the
 * repository stays text-only and ships no binary asset, and every texture in the
 * scene is generated in code at runtime.
 *
 * Nothing here changes how the tests run: `vitest.config.ts` is a separate file
 * and `npm test` never loads this one.
 */

import { defineConfig } from 'vite';

export default defineConfig({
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
});
