/**
 * Two boundaries the viewer must not cross, pinned where a type checker used to.
 *
 * Before this slice, `tsconfig.json` had `lib: ["ES2022"]` and no DOM, so a
 * `document` in `src/core/` was a compile error. The viewer needs the DOM types
 * for its canvas and its HUD, so the `lib` grew — and with it went the *type*
 * level half of the rule "the flight core never imports the renderer, the DOM or
 * the clock". `tests/unit/simulation.test.ts` still guards the clock by reading
 * every file under `src/`; these two do the same for the DOM and for Node's
 * builtins, so the guard is replaced rather than quietly dropped:
 *
 * - **`src/core/` and `src/sim/` never touch a browser global.** They are the
 *   headless half: every scenario, replay and calibration number is measured by
 *   importing them in Node, with no browser anywhere.
 * - **`src/render/` and `src/app/` never import a `node:` builtin.** They are the
 *   browser half, and Vite would either fail the build or silently pull in a
 *   polyfill. It is why the reading helpers are a second copy of
 *   `tools/demo/flight.ts` instead of a reuse of it: that file reads the data with
 *   `node:fs`.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const SRC = new URL('../../src/', import.meta.url);

/**
 * The file with its comments removed. Prose is allowed to say "window" — three
 * files under `src/` use the word about a solver sweep or a ring buffer — and
 * this check is about code, so the words in a comment must not fail it.
 */
function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
}

/** Every `.ts` file under a directory, recursively. */
function sourceFiles(directory: URL): { path: string; text: string }[] {
  const files: { path: string; text: string }[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const child = new URL(`${entry.name}${entry.isDirectory() ? '/' : ''}`, directory);
    if (entry.isDirectory()) {
      files.push(...sourceFiles(child));
    } else if (entry.name.endsWith('.ts')) {
      files.push({
        path: child.pathname,
        text: stripComments(readFileSync(child, 'utf8')),
      });
    }
  }
  return files;
}

const HEADLESS = [new URL('core/', SRC), new URL('sim/', SRC)];
const BROWSER = [new URL('render/', SRC), new URL('app/', SRC)];

describe('the headless half stays headless', () => {
  it('keeps browser globals out of src/core and src/sim', () => {
    // A browser global used as such: `document.createElement`, `window.innerWidth`,
    // or one of the DOM type names. A bare word is prose, and prose is stripped.
    const browserGlobal =
      /\b(?:document|window|navigator|localStorage|sessionStorage)\s*[.(]|\b(?:HTMLElement|HTMLCanvasElement|HTMLDivElement|WebGLRenderingContext|WebGLRenderer)\b/;
    const offenders = HEADLESS.flatMap(sourceFiles)
      .filter((file) => browserGlobal.test(file.text))
      .map((file) => file.path);
    expect(offenders).toEqual([]);
  });
});

describe('the browser half stays bundleable', () => {
  it('imports no node: builtin from src/render or src/app', () => {
    const nodeImport = /from\s+['"]node:[^'"]+['"]/;
    const offenders = BROWSER.flatMap(sourceFiles)
      .filter((file) => nodeImport.test(file.text))
      .map((file) => file.path);
    expect(offenders).toEqual([]);
  });

  it('has files to check in both halves, so an empty scan cannot pass', () => {
    expect(HEADLESS.flatMap(sourceFiles).length).toBeGreaterThan(5);
    expect(BROWSER.flatMap(sourceFiles).length).toBeGreaterThan(5);
  });
});
