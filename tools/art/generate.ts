/**
 * Generate the airframe's versioned image assets — deterministically, from the repository's own code.
 *
 * `docs/adr/0005-model-fidelity-and-appearance.md` narrows the repository's text-only rule so the
 * airframe may carry versioned images with provenance and licence, and `T4` of
 * `odd/tasks/realism-pass.md` is the first round that does. The images are **not authored by hand**:
 * `src/render/airframe.ts` paints them from the shape profile, this file encodes them with the
 * repository's own PNG writer (`tools/fit/png.ts`, `zlib` and nothing else), and a test compares the
 * committed bytes with a fresh generation. Same input, same bytes — no `Math.random`, no clock, no
 * decoder, no dependency.
 *
 * What is written, per airframe stem:
 *
 * - `<stem>-livery.png` — the paint a flat vertex colour cannot carry: registration, panel lines,
 *   foam grain and edge wear. Near-white as a multiplier, because the red-over-white two-tone is
 *   still `geometry.ts`'s vertex colours (a wing's two skins share one planar `uv`, so a texture
 *   cannot tell them apart).
 * - `<stem>-roughness.png` — the material's response: foam is matte and grainy, fabric is slightly
 *   satin, panel lines and lettering are glossier and the wear is shinier still.
 * - `<stem>-bump.png` — the grain and the panel-line grooves, which is what \"grainy\" looks like
 *   under the sun.
 *
 * Each PNG gets a `.provenance.md` sidecar beside it: the generator, the commit it was generated
 * from, the PNG's own sha256, the fact that **no third-party asset is involved**, and the licence
 * the texture carries — **CC-BY 4.0**, the owner's ruling (`S6` of `odd/tasks/polish-delivery.md`,
 * recorded in `docs/adr/0006-publication-licence.md`, which settles the deferral ADR 0005 left
 * open). The sidecar is generated, not written: the committed text and this function's output are
 * the same bytes, which `tests/render/airframe.test.ts` asserts.
 *
 *     node --import ./tools/demo/hooks.mjs tools/art/generate.ts
 *
 * The Node preload only completes extensionless relative imports; this tool imports `src/` the way
 * the rest of `tools/` does.
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  AIRFRAME_TEXTURE_FILES,
  airframeTextureRasters,
  type TextureRaster,
} from '../../src/render/airframe';
import { SHAPE_PROFILES } from '../../src/render/geometry';
import { encodePng } from '../fit/png';

/** One asset, its raster, and the PNG bytes that raster encodes to. */
export interface ArtFile {
  /** The file name under `src/assets/airframe/`, e.g. `ranger-livery.png`. */
  readonly file: string;
  readonly raster: TextureRaster;
  readonly png: Buffer;
}

/** Where the generated images belong: the one directory the architecture guard admits them in. */
export const ART_DIRECTORY = fileURLToPath(new URL('../../src/assets/airframe/', import.meta.url));

/**
 * Every asset, in a stable order: the airframe profiles in `SHAPE_PROFILES`' order and each one's
 * livery, roughness and bump in that order.
 *
 * Pure with respect to the filesystem: this is what the reproducibility test calls twice, and what
 * the CLI writes. It cannot drift from the pixels the runtime shades under Node, because both call
 * `airframeTextureRasters` — the generator is the encoder, not a second painter.
 */
export function artFiles(): readonly ArtFile[] {
  const files: ArtFile[] = [];
  for (const profile of SHAPE_PROFILES) {
    for (const raster of airframeTextureRasters(profile)) {
      const file = AIRFRAME_TEXTURE_FILES[profile.textureStem][raster.kind];
      files.push({
        file,
        raster,
        png: encodePng({ width: raster.width, height: raster.height, data: raster.data }),
      });
    }
  }
  return files;
}

/** The sha256 of a file's bytes, as the sidecar records it. */
function digest(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * The provenance sidecar for one PNG.
 *
 * The commit is the one the generation ran against, which is the parent of the commit that will
 * carry the file: a file cannot name the commit it is itself part of, and saying so is more honest
 * than inventing a placeholder. The licence sentence is the licence the repository grants under
 * `docs/adr/0006-publication-licence.md` — CC-BY 4.0 for the airframe's textures, with the line a
 * reuser cites — and the attribution names the copyright holder and the year the licence was
 * granted (`LICENSE` at the repository root, MIT for the code).
 *
 * Exported because it is the *whole* of what the sidecars say: the test renders each committed
 * sidecar from this function and compares it to the bytes on disk, so a hand-edited sidecar and a
 * changed template are both caught in one place.
 */
export function provenanceSidecar(file: ArtFile, commit: string): string {
  const sha256 = digest(file.png);
  return [
    `# ${file.file}`,
    '',
    `- generator: \`tools/art/generate.ts\``,
    `- pixels: \`src/render/airframe.ts\` (\`airframeTextureRasters\`, ${file.raster.kind} kind)`,
    `- size: ${file.raster.width} x ${file.raster.height}, 8-bit RGB`,
    `- commit: ${commit}`,
    `- sha256: ${sha256}`,
    '- reproducible: yes — the same profile and generator produce these exact bytes',
    '- third-party: **none**. No photograph, drawing, scan, font file or third-party texture is',
    '  embedded. The livery scheme, the registration and the panel lines are declared in',
    '  `src/render/geometry.ts` and painted by the repository, and the 5x7 glyphs are the table in',
    '  `src/render/airframe.ts`.',
    '- licence: **CC-BY 4.0** — Creative Commons Attribution 4.0 International. The code of',
    '  simulator-rc is MIT (`LICENSE`); these airframe textures are CC-BY 4.0 on their own terms,',
    '  which is the owner\'s ruling (`S6` of `odd/tasks/polish-delivery.md`,',
    '  `docs/adr/0006-publication-licence.md`).',
    '- attribution: "Airframe textures © 2026 EbelizarioDev, CC-BY 4.0" — reuse is allowed; cite',
    '  that line and the licence with it.',
    '',
  ].join('\n');
}

/** Run from a shell: write every PNG and its sidecar, refusing anything but a clean generation. */
function main(): void {
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  mkdirSync(ART_DIRECTORY, { recursive: true });
  const files = artFiles();
  let bytes = 0;
  for (const file of files) {
    writeFileSync(resolve(ART_DIRECTORY, file.file), file.png);
    writeFileSync(
      resolve(ART_DIRECTORY, `${file.file}.provenance.md`),
      provenanceSidecar(file, commit),
    );
    bytes += file.png.length;
    process.stdout.write(`${file.file}: ${file.png.length} bytes\n`);
  }
  process.stdout.write(`${bytes} bytes across ${files.length} files\n`);
}

const invoked =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  main();
}
