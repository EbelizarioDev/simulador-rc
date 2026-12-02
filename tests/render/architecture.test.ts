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

/** Every `.ts` file under a directory, recursively, with its comments removed. */
function sourceFiles(directory: URL): { path: string; text: string }[] {
  return everyFile(directory)
    .filter((path) => path.endsWith('.ts'))
    .map((path) => ({ path, text: stripComments(readFileSync(path, 'utf8')) }));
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
 * A fourth boundary, narrowed by `docs/adr/0005-model-fidelity-and-appearance.md`.
 *
 * Slice 1 declared the repository text-only: every texture, every tree and every
 * hill generated in code, no image file, no data URL, no canvas, no model asset
 * (`odd/tasks/scene-terrain.md` S8). The ADR found that the visual ceiling came
 * from that rule rather than from the renderer, so it narrows S8 to the part that
 * was load-bearing: **the airfield stays code-generated**, and the airframe may
 * carry versioned image assets with provenance and licence.
 *
 * The narrowing has one shape, and the scan below is what holds it to that shape:
 *
 * - An image file is allowed under `src/assets/airframe/` and refused anywhere
 *   else under `src/`. A mesh file is refused even there: the exemption is for
 *   textures and livery with provenance, not for a model pipeline.
 * - A file-sourced image loader is allowed in the airframe's own modules and
 *   refused in every module that builds the airfield, where a `TextureLoader` is
 *   how a stowaway image would arrive.
 * - A data URL, an image element, a canvas drawn at runtime, and an external URL
 *   or CDN are refused **everywhere**, the airframe included: the exemption is
 *   for a file under version control, never for a hole in the rule.
 *
 * The scan is of `src/` only: `Reference/` holds the owner's photographs, which
 * are evidence and not build input, and `.gitignore` keeps them out of the tree.
 */

/** A file, spelled the way the repository spells it (`src/render/world.ts`). */
type Source = { path: string; text: string };

/** A refusal: which file, and which rule it broke. */
type Offender = { path: string; rule: string };

/** One rule, with an example of the code it exists to catch. */
type Rule = { rule: string; pattern: RegExp; sample: string };

/**
 * The airframe's own modules, and the only place a file-sourced image may load.
 * `geometry.ts` builds each airframe's parts, `airframe.ts` mounts them and
 * assigns their materials.
 */
const AIRFRAME_MODULES = ['src/render/geometry.ts', 'src/render/airframe.ts'];

/** Where the airframe's image assets are versioned, with provenance and licence. */
const AIRFRAME_ASSETS = 'src/assets/airframe/';

/**
 * Refused everywhere. Each of these is an image that is not a file in the tree:
 * an inline data URL, an element, a canvas painted at runtime, or something
 * fetched from outside the repository.
 */
const ANYWHERE: Rule[] = [
  {
    rule: 'a data URL',
    pattern: /\bdata:image\//,
    sample: "const pixel = 'data:image/png;base64,iVBORw0KGgo=';",
  },
  {
    rule: 'an image element',
    pattern: /<img\b|\bnew\s+Image\s*\(|HTMLImageElement/,
    sample: "const probe = new Image('cub.png');",
  },
  {
    rule: 'a canvas drawn at runtime',
    pattern: /\bCanvasTexture\b|\btoDataURL\b|createElement\(\s*['"]canvas['"]/,
    sample: "const map = new CanvasTexture(document.createElement('canvas'));",
  },
  {
    rule: 'an external URL or CDN',
    pattern: /(?:https?:)?\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+\//i,
    sample: "const liveryUrl = 'https://cdn.jsdelivr.net/cub/livery.png';",
  },
];

/**
 * Refused outside the airframe modules. A file-sourced image: the loader three
 * ships for a file under version control.
 */
const FROM_A_FILE: Rule[] = [
  {
    rule: 'a texture loaded from a file',
    pattern: /\bTextureLoader\b|\bImageBitmapLoader\b/,
    sample: 'const livery = new TextureLoader().load(liveryUrl);',
  },
];

/** A path under `src/` as the repository spells it, so an assertion reads like one. */
function inRepository(pathname: string): string {
  return `src/${pathname.slice(SRC.pathname.length)}`;
}

/** Every file under a directory, recursively, as an absolute pathname. */
function everyFile(directory: URL): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const child = new URL(`${entry.name}${entry.isDirectory() ? '/' : ''}`, directory);
    if (entry.isDirectory()) {
      files.push(...everyFile(child));
    } else {
      files.push(child.pathname);
    }
  }
  return files;
}

/** Every `.ts` file under `src/`, comments stripped, spelled as the repository does. */
function sourceTexts(): Source[] {
  return sourceFiles(SRC).map((file) => ({ path: inRepository(file.path), text: file.text }));
}

/** The rules a file breaks: every `ANYWHERE` rule, and `FROM_A_FILE` off the airframe. */
function imageOffenders(files: Source[]): Offender[] {
  return files.flatMap((file) => {
    const rules = AIRFRAME_MODULES.includes(file.path)
      ? ANYWHERE
      : [...ANYWHERE, ...FROM_A_FILE];
    return rules
      .filter(({ pattern }) => pattern.test(file.text))
      .map(({ rule }) => ({ path: file.path, rule }));
  });
}

/** The raster and texture extensions the asset scan looks for. */
const IMAGE_ASSET = /\.(?:png|jpe?g|gif|webp|bmp|avif|ico|tiff?|svg|ktx2?|hdr|exr)$/i;

/** The mesh and scene formats, which the narrowing does not admit anywhere. */
const MODEL_ASSET = /\.(?:glb|gltf|obj|fbx|dae)$/i;

/**
 * The assets that are not where they belong: an image outside the airframe's
 * asset directory, and a mesh file anywhere at all.
 */
function assetOffenders(paths: string[]): string[] {
  return paths.filter((path) => {
    const name = path.slice(path.lastIndexOf('/') + 1);
    if (MODEL_ASSET.test(name)) return true;
    return IMAGE_ASSET.test(name) && !path.startsWith(AIRFRAME_ASSETS);
  });
}

describe('the repository stays text-only except the airframe\'s images', () => {
  it('holds no image or model asset under src outside the airframe asset directory', () => {
    const files = everyFile(SRC).map(inRepository);
    expect(files.length, 'an empty scan cannot pass').toBeGreaterThan(20);
    expect(assetOffenders(files)).toEqual([]);
  });

  it('builds no texture from a canvas, an image or a data URL anywhere in src', () => {
    const files = sourceTexts();
    expect(files.length, 'an empty scan cannot pass').toBeGreaterThan(5);
    expect(imageOffenders(files)).toEqual([]);
  });

  it('never calls Math.random in src/render, so two builds draw the same field', () => {
    const random = /Math\.random/;
    const offenders = sourceFiles(new URL('render/', SRC))
      .filter((file) => random.test(file.text))
      .map((file) => file.path);
    expect(offenders).toEqual([]);
  });
});

/**
 * The same boundary, scoped: `docs/adr/0005-model-fidelity-and-appearance.md`
 * narrowed S8 of `odd/tasks/scene-terrain.md` so that the airframe may carry
 * versioned image assets with provenance and licence, while the airfield stays
 * code-generated. The narrowing is a hole of one shape — a **file** under
 * `src/assets/airframe/`, loaded by the airframe's own modules — and this block
 * proves it is exactly that size, in both directions: the exemption admits the
 * airframe path, and the same reference in the airfield module still fails.
 */
describe('the text-only rule is scoped to the airframe', () => {
  it('admits a file-sourced image in each of the airframe modules', () => {
    for (const { rule, pattern, sample } of FROM_A_FILE) {
      expect(pattern.test(sample), `the sample for "${rule}" does not match its own pattern`).toBe(
        true,
      );
      for (const path of ['src/render/geometry.ts', 'src/render/airframe.ts']) {
        expect(
          imageOffenders([{ path, text: sample }]),
          `${path} is not admitted as an airframe module`,
        ).toEqual([]);
      }
    }
  });

  it('rejects that same reference in the airfield module', () => {
    for (const { rule, sample } of FROM_A_FILE) {
      expect(imageOffenders([{ path: 'src/render/world.ts', text: sample }])).toEqual([
        { path: 'src/render/world.ts', rule },
      ]);
    }
  });

  it('rejects a runtime-generated or external image even in an airframe module', () => {
    for (const { rule, pattern, sample } of ANYWHERE) {
      expect(pattern.test(sample), `the sample for "${rule}" does not match its own pattern`).toBe(
        true,
      );
      expect(imageOffenders([{ path: 'src/render/airframe.ts', text: sample }])).toEqual([
        { path: 'src/render/airframe.ts', rule },
      ]);
    }
  });

  it('rejects a texture loader pointed at a URL where a file would be allowed', () => {
    const external = `new TextureLoader().load('https://cdn.jsdelivr.net/cub/livery.png')`;
    expect(imageOffenders([{ path: 'src/render/airframe.ts', text: external }])).toEqual([
      { path: 'src/render/airframe.ts', rule: 'an external URL or CDN' },
    ]);
  });

  it('admits an image under the airframe asset directory and nowhere else', () => {
    expect(assetOffenders([`${AIRFRAME_ASSETS}livery.png`])).toEqual([]);
    expect(assetOffenders(['src/render/world.png'])).toEqual(['src/render/world.png']);
    expect(assetOffenders(['src/assets/terrain/grass.png'])).toEqual(['src/assets/terrain/grass.png']);
    // The narrowing is images with provenance, not a model pipeline: a mesh file
    // is refused even inside the airframe's own asset directory.
    expect(assetOffenders([`${AIRFRAME_ASSETS}cub.glb`])).toEqual([`${AIRFRAME_ASSETS}cub.glb`]);
  });
});
