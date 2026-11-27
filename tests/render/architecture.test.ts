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

/**
 * A third boundary, because the repository's honesty rule has a third edge: it is
 * text-only, and the owner's photographs of the real airframe are *evidence*, not
 * build input. They sit untracked in his `Reference/` directory — capital R, on a
 * case-sensitive filesystem — with Windows `*:Zone.Identifier` stubs beside them.
 * A `.gitignore` pattern that only spells the lower-case directory would let a
 * `git add -A` commit his photographs (and those stubs) into a text-only
 * repository, so the pattern is checked against the paths that actually exist.
 */
describe('the owner\'s reference photographs stay out of the repository', () => {
  it('ignores Reference/ as well as reference/, whatever the case', () => {
    const gitignore = readFileSync(new URL('../../.gitignore', import.meta.url), 'utf8');
    const pattern = gitignore
      .split('\n')
      .map((entry) => entry.trim())
      .filter((entry) => entry !== '' && !entry.startsWith('#'))
      // Locate the line by what it names, not by how it spells it: `[Rr]eference/`
      // and `reference/` are the same subject with and without the character class.
      .find((entry) => /reference/i.test(entry.replace(/\[([^\]]*)\]/g, '$1')));
    expect(pattern, '.gitignore no longer mentions the reference directory').toBeDefined();

    // The subset of the gitignore syntax this repository uses: `*`, `?` and a
    // character class, anchored at the repository root, with a directory pattern
    // covering everything under it.
    const source = (pattern as string)
      .replace(/[.+^$(){}|\\]/g, '\\$&')
      .replace(/\*/g, '.*')
      .replace(/\?/g, '.');
    const ignore = new RegExp(`^${source}`);
    for (const path of [
      'reference/photo.jpg',
      'Reference/Lateral.jpg',
      'Reference/Tres cuartos - superior.jpg',
      'Reference/Morro.jpg:Zone.Identifier',
    ]) {
      expect(ignore.test(path), `${path} is not matched by ${pattern}`).toBe(true);
    }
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

/**
 * A fourth boundary: the repository is text-only. Every texture, every tree and
 * every hill is generated in code — no image file, no data URL, no canvas and no
 * model asset — because the field is built (`src/render/world.ts`) the way the
 * airframe is (`odd/tasks/scene-terrain.md` S8, and slice 1's rule before it).
 * The scan is of `src/` only: `Reference/` holds the owner's photographs, which
 * are evidence and not build input, and `.gitignore` keeps them out of the tree.
 */
describe('the repository stays text-only', () => {
  it('holds no image, model or binary asset under src', () => {
    const asset = /\.(?:png|jpe?g|gif|webp|bmp|avif|ico|tiff?|svg|glb|gltf|obj|fbx|dae|ktx2?|hdr|exr)$/i;
    const offenders: string[] = [];
    const walk = (directory: URL): void => {
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const child = new URL(`${entry.name}${entry.isDirectory() ? '/' : ''}`, directory);
        if (entry.isDirectory()) {
          walk(child);
        } else if (asset.test(entry.name)) {
          offenders.push(child.pathname);
        }
      }
    };
    walk(SRC);
    expect(offenders).toEqual([]);
  });

  it('builds no texture from a canvas, an image or a data URL', () => {
    const image = /(?:data:image|new\s+Image\b|<img\b|toDataURL|createElement\(\s*['"]canvas['"]|CanvasTexture|HTMLImageElement|TextureLoader|loadAsync\s*\()/;
    const offenders = sourceFiles(SRC)
      .filter((file) => image.test(file.text))
      .map((file) => file.path);
    expect(offenders).toEqual([]);
  });

  it('never calls Math.random in src/render, so two builds draw the same field', () => {
    const random = /Math\.random/;
    const offenders = sourceFiles(new URL('render/', SRC))
      .filter((file) => random.test(file.text))
      .map((file) => file.path);
    expect(offenders).toEqual([]);
  });
});
