/**
 * Why this file exists: `node` cannot load `src/**` directly.
 *
 * The core's imports are extensionless (`from '../core/atmosphere'`), which
 * TypeScript resolves and the browser-era bundler this repository does not have
 * would resolve — but Node's ESM resolver requires a full specifier. Node 22.18+
 * (and 23.6+) strips TypeScript types on its own, so the missing piece is only
 * the extension: a resolve hook that appends `.ts` to a relative specifier that
 * names no file of its own.
 *
 * It is registered as a preload by the `demo` script:
 *
 *   node --import ./tools/demo/hooks.mjs tools/demo/main.ts
 *
 * `tools/sign-off/report.test.ts` runs under vitest for the same reason; that
 * route would drag the demo's interactive loop into a test runner, so the demo
 * takes the loader route instead. No dependency was added: `registerHooks` is
 * Node's own, and type stripping is Node's own.
 */

import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

/** `./x` or `../x`: a specifier the hook may complete. Packages and `node:` are not. */
const RELATIVE = /^\.{1,2}\//;

/** Already names a file: `.ts`, `.json`, `.mjs` — leave it alone. */
const HAS_EXTENSION = /\.[a-zA-Z0-9]+$/;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (RELATIVE.test(specifier) && !HAS_EXTENSION.test(specifier) && context.parentURL) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(candidate))) {
        return nextResolve(`${specifier}.ts`, context);
      }
    }
    return nextResolve(specifier, context);
  },
});
