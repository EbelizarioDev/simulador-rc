# Realism pass — measurable appearance, audio, and the flight items that can be measured

Feature: the simulator stops looking like an injection-moulded model and starts sounding like an
aeromodelo, and every claim about it — "mejor", "decente", "más fiel" — becomes a number a test can
fail. This is the stage that runs before the training arc: a lesson is "land unaided under these
conditions", and the conditions (wind, gusts, ground behaviour) do not exist yet.

Reference: `docs/adr/0005-model-fidelity-and-appearance.md` (the decision this feature implements),
`GLOSSARY.md` (Fidelidad de comportamiento / de forma / de presentación), `tools/fit/` (the
silhouette instrument this feature extends), `odd/tasks/{scene-terrain,airframe-fidelity,pa18-super-cub}.md`.

## Specs

**S1 — Lo visual y lo "más fiel" son el pedido, y no incluyen cambiar de motor.**
> "quiero agregar más funcionalidades para que este simulador se sienta más fiel a la realidad, además quiero que sus gráficos sean mejores, no necesariamente con un motor gráfico nuevo o algo así, pero si que los modelos sean más acercados a la realidad"

**S2 — "Decente" son tres condiciones volables, no una opinión.**
> "Q1, confirmo."

The owner confirmed this text: legibilidad — en Vista de piloto, a 30 m, el modelo se distingue de su
propia sombra y del pasto sin ayuda del HUD; acabado — a 2 m del ala no se ve ninguna faceta ni
ninguna arista de cuchillo; material — la superficie y la librea leen como foam pintado, no como
plástico inyectado.

**S3 — El motor no se toca; el acabado se genera en código.**
> "Q2, confirmo."

Confirmed text: three.js in the browser, no native engine; finishing (smooth normals by angle,
bevels, subdivision, UVs, generated maps) is produced by code, and Blender is a per-piece escape
hatch only when a piece cannot reach the bar otherwise.

**S4 — La vara de presentación es medible; nada se acepta por ojo.**
> "Q3, confirmo."

Confirmed text: geometry and structure (per-station RMS, mask IoU, edge distance, adjacent-face-normal
angle, UV coverage and texel density, triangles per square metre) plus a software shaded rasteriser in
`tools/` — no GPU, no new dependency — that yields an image comparable against the drawings and
against the owner's photographs with the pose calibrated once per photograph, plus goldens with a
tolerance so that nothing degrades silently.

**S5 — El repo deja de ser sólo texto, pero sólo para el airframe.**
> "Q1, si puedes conseguir los modelos mejor, no nos vamos a meter en problemas con las licencias porque aún no va salir al público (si es que sale)."

Textures and livery may ship as versioned image assets with provenance and licence noted per file;
the airfield stays code-generated. Licences are deferred while nothing is published and must be
settled before any public release. S8 of `odd/tasks/scene-terrain.md` and the architecture test that
enforces it must be narrowed accordingly.

**S6 — Del vuelo entra sólo lo derivable o medible; la turbulencia es un dato del día.**
> "Q2, confirmo."

Confirmed text: no catalogue of hard-realism effects; every asymmetry enters only when it is derived
from geometry or measured against the owner's aircraft, and the rest is declared not modelled.
Turbulence and gusts enter as declared, reproducible day data — intensity measured by trajectory
dispersion — never as an "effects" dial.

**S7 — Presupuesto de rendimiento.**
> "Q3, confirmo."

Confirmed text: 60 fps at 1080p on the owner's machine, with a fixed triangle budget and a fixed
texture-memory budget per aircraft. No supported minimum is declared, and none is invented: the
budget is measured on the owner's machine and recorded as such.

**S8 — El audio entra junto con lo visual, sintetizado por código.**
> "Q4, agrega audio junto a los cambios visuales, tal vez el feedback auditivo ayude a sentirme con un simulador más fiel."

Motor frequency from RPM, propeller, wind from IAS, relative silence in gliding flight; no samples,
no recordings, deterministic and testable.

**S9 — Las dos aeronaves, la misma maquinaria y la misma vara.**
> "Q4, A."

Machinery is shared and generic; acceptance is signed first on the Ranger, which the owner can
compare against the object in his hand, and the Ranger's vertex-for-vertex pin is broken deliberately
by this feature rather than by accident.

## Tasks

| ID | Task | Specs | Route | Commit |
| --- | --- | --- | --- | --- |
| T1 | Presentation instrument: software shaded rasteriser (orthographic in the drawing's frame, plus a perspective view at pilot distance), and the metrics — adjacent-face-normal angle, UV coverage and texel density, triangles per square metre, mask IoU and edge distance, golden by hash — with the observed baseline of both aircraft pinned before any mesh changes | S4 | writer | — |
| T2 | Narrow S8 of `scene-terrain.md` to the airfield and relax the architecture test for the airframe only | S5 | writer | — |
| T3 | Geometric finishing: smooth normals by angle, bevels, subdivision under the triangle budget, measured after each step against the T1 baseline | S2, S3 | writer | — |
| T4 | UVs and generated maps — foam, panel lines, weathering — plus the livery, so the material reads as painted foam | S2, S5 | writer | — |
| T5 | Light and camera: environment/IBL, tone mapping, metalness and roughness, and the 30 m legibility condition in Vista de piloto | S2, S7 | writer | — |
| T6 | Synthesised audio: motor by RPM, propeller, wind by IAS, silence in the glide; frequency and amplitude pinned by tests | S8 | writer | — |
| T7 | Flight items that can be measured: rotation distance, derivable asymmetries, turbulence as reproducible day data | S6 | writer | — |
| T8 | Close: final goldens, measured 60 fps at 1080p on the owner's machine, README and docs updated | S7 | writer | — |

Numbers are pinned after the baseline is measured, never before. A task's own measurement is its
acceptance; a task whose number did not improve does not close.

## Log

**L1** — Owner, verbatim:
«quiero agregar más funcionalidades para que este simulador se sienta más fiel a la realidad, además quiero que sus gráficos sean mejores, no necesariamente con un motor gráfico nuevo o algo así, pero si que los modelos sean más acercados a la realidad»

**L2** — Grill-with-docs session, round 1. Owner, verbatim:
«Q1, está bien el orden pero quiero que sea algo medible, no simplemente mi ojo, porque podemos estar horas decidiendo que pixel está mal o cosas así, entonces búscame una solución real para eso. Q2, confirmo. Q3, Confirmo. Q4, si blender hace que los modelos se vean mejor, prefier oeso»

**L3** — Round 2. Owner, verbatim:
«Q1, si puedes conseguir los modelos mejor, no nos vamos a meter en problemas con las licencias porque aún no va salir al público (si es que sale). Q2, lo que te parezca mejor, solo dame modelos decentes. Q3, confirmo. Q4, A.»

**L4** — Round 3, frontier closed. Owner, verbatim:
«Q1, confirmo. Q2, confirmo. Q3,confirmo. Q4, agrega audio junto a los cambios visuales, tal vez el feedback auditivo ayude a sentirme con un simulador más fiel.»

**L5** — Owner authorised writing this document and starting at T1, verbatim choice: «Sí, escribí el documento y arrancá por el instrumento».

**L6** — Facts established before planning, with evidence: materials are `MeshStandardMaterial` with
flat per-face normals (`src/render/geometry.ts:3036`, "No subdivision, no normal smoothing"); the
airframe carries no `uv` attribute, only `color` (`src/render/geometry.ts:3220`); the repository's
text-only rule is S8 of `odd/tasks/scene-terrain.md` enforced by `tests/render/architecture.test.ts:151`;
there is no environment map and no `toneMapping` (`src/render/world.ts:760-817`, `src/render/viewer.ts:107-113`);
audio is absent from the tree; the fit instrument measures 14.2 mm RMS over 790 stations against the
PA-18 drawing with no image comparison of any kind; Blender is not installed, `apt-get`, `snap` and
the network to blender.org are available, `three@0.187.0` and `three/examples/jsm/loaders/GLTFLoader` are
present, `@gltf-transform`, `gl`, `canvas` and `sharp` are absent from the repository.

**L7** — T1 built and its baseline pinned, facts with evidence. `tools/fit/shade.ts` is a z-buffered
software rasteriser (no GPU, no dependency): it builds the airframe with `buildAirframe`, applies each
part's own `matrixWorld`, draws exactly the parts `SILHOUETTE_SHAPES.airframe` selects, and for `side`
and `plan` fills **the silhouette mask's own frame** at 1000 px/m — its coverage and the mask's are the
same pixels, to an IoU of 1 — plus a perspective view from the pilot's eye at 30 m at the viewer's 55°
field of view. Shading is one directional light along `SUN_OFFSET` from `src/render/world.ts` and the
scene's ambient fill, Lambert like three's (`albedo / π`), on the material colour times the per-vertex
`color`; the buffer is linear and the sun's colour and intensity are declared beside a note naming the
two literals in `buildWorld` they mirror, because `src/` was not edited. `tools/fit/quality.ts` gives
the adjacent-face-normal angle per part and pooled (corners welded by position at 1 µm), surface area
and triangles per m², the UV state, `maskIou` over the silhouette's own `Mask`, and `shadedGolden` —
sha256 of the raw buffer plus a 3×3 grid of mean luminances — writing a PNG only when
`PRESENTATION_SHADE_OUT` names a temp directory. RED before the implementation: `tests/presentation.test.ts`
failed with `Cannot find module '../tools/fit/quality'`; GREEN: 7 tests, `npx tsc --noEmit` clean and
`tests/fit.test.ts` still 12 passed. Pinned, measured before any mesh changed:

| | Ranger | Cub |
| --- | --- | --- |
| adjacent pairs / mean / p95 / max | 11 398 / 22.66° / 90.0° / 180° | 13 264 / 19.52° / 90.0° / 180° |
| fuselage p95, wing p95 | 73.54°, 149.35° | 32.83°, 163.23° |
| triangles / area / triangles per m² | 7 990 / 1.359 m² / 5 878.7 | 9 318 / 2.319 m² / 4 018.3 |
| uv: `has` / area covered / parts / texel density | true / 9.68 % / 9 / null | true / 10.10 % / 9 / null |
| golden `side` | `ce5e27b49c6ff130d5b9204ce2a40281c853feb1b30ea853b1f2a67881de992c` | `edeb62ff558ac278754774668faf1acf896f461f9e8ed7e1f8be438506b35f02` |
| golden `plan` | `d48ec6c4e38cdf0805b1bab81a4e70601571cb420c8534c3e7da32dda3a77aff` | `9bbd4d1b75e3ced573202b4df930df418f1492ff9460e7a9244a7d4d32e01958` |
| golden `pilot` | `3047e4be9ad2bf573aa100dbd120bee616bb28d984ddd39664245004455b45ac` | `0b03eb5eb88ac00c97140838b3ac649d7cafd9691513c8e45845ecc895100945` |

Four findings for the rounds after it, each a number rather than a worry. (1) `L6`'s "the airframe
carries no `uv` attribute" is true of the tinting helper it was read from and **false of nine mounted
parts**: three's own primitives bring one (`ExtrudeGeometry` on the fin and rudder plates,
`SphereGeometry` on the nav lights, `LatheGeometry` on the tyres, `CircleGeometry` on the propeller
disc), and together they are a tenth of the surface — so `uvStats` reports `has: true` with 9.68 % /
10.10 % coverage and a null texel density, and T4's number to beat is that tenth. (2) The overall p95
sits exactly at 90° on both aircraft because the model is full of axis-aligned boxes and their
right-angled neighbours outnumber every aerofoil pair; the statistic a finishing round moves is the
mean (22.66° / 19.52°) and the per-part p95s, and the 180° maxima are doubled faces and knife edges
that a bevel is meant to remove. (3) The two orthographic views are the silhouette's own raster, so
they can be laid over `Reference/piper_pa_18_super_cub.jpg` without a second calibration; edge
distance against the drawing's ink is not built, because the reference image is not in git and a
metric that only runs on the owner's machine is not a metric. (4) The pilot view is legible at 3 m
(659 pixels covered on the Ranger, 882 on the Cub) and nearly empty at 30 m (22 and 6): at that
distance the silhouette is thinner than a pixel and one sample per pixel either catches a wing row or
misses it, so S2's legibility condition cannot be measured off this view until T5 draws the whole
model — gear, propeller and wheels, which the silhouette selection excludes — and supersamples it.

**L8** — T2 narrowed S8 of `odd/tasks/scene-terrain.md` to the airfield and scoped the guard, per ADR
0005; `src/**` untouched, because nothing draws a livery yet (T4 does). RED before the guard:
`tests/render/architecture.test.ts` gained the two-direction block and failed 7 of 14 — the new block
could not even run (`ReferenceError: imageOffenders is not defined`, and the same for `assetOffenders`,
`ANYWHERE`, `everyFile`, `sourceTexts`) because the guard was still the global one. GREEN after: 12
tests passed and `npx tsc --noEmit` clean. The scoped guard now admits a file-sourced image
(`new TextureLoader().load(...)`) in `src/render/geometry.ts` and `src/render/airframe.ts`, and an image
file under `src/assets/airframe/`; it still rejects that same loader in `src/render/world.ts` (the
assertion names the path and the rule, `a texture loaded from a file`), an image file in `src/render/`
or in `src/assets/terrain/`, a mesh file even inside the airframe's own directory, and — in every
module, airframe included — a data URL, an image element, a canvas texture, and an external URL or CDN.
Each rule carries its own sample and the tests assert the sample matches its pattern, so no rule can
quietly go dead.
S10 of `odd/tasks/scene-terrain.md` was reconciled with it in the same pass (`no image assets in the airfield`, the airframe's versioned files as the sole exception), so the document no longer contradicts itself.
