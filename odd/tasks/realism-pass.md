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
no recordings, deterministic and testable. Wind loudness also follows the camera's listening point:
it stays present in the following view and is reduced in the lateral/ground-pilot view.

**S9 — Las dos aeronaves, la misma maquinaria y la misma vara.**
> "Q4, A."

Machinery is shared and generic; acceptance is signed first on the Ranger, which the owner can
compare against the object in his hand, and the Ranger's vertex-for-vertex pin is broken deliberately
by this feature rather than by accident.

## Tasks

| ID | Task | Specs | Route | Commit |
| --- | --- | --- | --- | --- |
| T1 | Presentation instrument: software shaded rasteriser (orthographic in the drawing's frame, plus a perspective view at pilot distance), and the metrics — adjacent-face-normal angle, UV coverage and texel density, triangles per square metre, mask IoU and edge distance, golden by hash — with the observed baseline of both aircraft pinned before any mesh changes | S4 | writer | `abc747e` |
| T2 | Narrow S8 of `scene-terrain.md` to the airfield and relax the architecture test for the airframe only | S5 | writer | `25a5841` |
| T3 | Geometric finishing: smooth normals by angle, bevels, subdivision under the triangle budget, measured after each step against the T1 baseline | S2, S3 | writer | `a2a5460` |
| T4 | UVs and generated maps — foam, panel lines, weathering — plus the livery, so the material reads as painted foam | S2, S5 | writer | `773b822` |
| T5 | Light and camera: environment/IBL, tone mapping, metalness and roughness, and the 30 m legibility condition in Vista de piloto | S2, S7 | writer | `ab27c0f`; perf `6728f5c` |
| T6 | Synthesised audio: motor by RPM, propeller, wind by IAS, silence in the glide; frequency and amplitude pinned by tests | S8 | writer | `37e22a3` |
| T7 | Flight items that can be measured: rotation distance, derivable asymmetries, turbulence as reproducible day data | S6 | writer | `2e9e077` |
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

**L9** — T3 built: the crease-angle finishing pass, the refined facet metric, and the chamfers, with
`src/render/geometry.ts`, `tools/fit/quality.ts` and the pins moved by measurement.

**The pass.** `creaseNormals` in `geometry.ts` replaces every flat per-face normal with explicit ones:
corners welded by position at one micrometre, face normals accumulated as unnormalised cross products
(so `|n|` is twice the area and a sliver cannot outvote its panel), and the faces that reach a corner
through **smoothed** edges forming a cluster that shares one normal — computed once and written to
every corner in it, so a smoothed edge reads *exactly* 0° in the instrument instead of "nearly".
An edge whose two faces meet above the crease angle is a crease and nothing crosses it; a
non-manifold edge and a degenerate face are creases too, because there is no single neighbour to
average with. `finish()`, `plateGeometry()` (the fin's and rudder's extruded plates) and the wingtip
checker block all go through it, and there is no `computeVertexNormals` left in the airframe's path;
three's primitives keep their own analytic normals, which were already smooth. Indexed geometry is
de-indexed, because a split normal is a per-corner value and an index shares one normal between
corners; every other attribute (`color`, `uv`) is carried across.

**The crease angle is 40°, chosen from the shading and checked against it.** The builders' lofts emit
facets up to 36.3° (the fin's plate corner) and 39.9° (the elevator's aft skin), typically 25–34°; the
narrowest thing the builders mean as a corner is 45° — a chamfer's own boundary, and
`plateGeometry`'s bevel. 40° is the smallest threshold that smooths the first and splits the second.
The four-point sweep says the same thing for a physical reason rather than a numeric one: at 45° the
fin's bevel stops being a crease and its boundaries fall into the ugly band instead (29 facets on the
Ranger's fin, 22 on the Cub's, from 0), at 35° and 30° the fuselage's own shoulder rounding starts
being split (Ranger 14 → 16 → 27, Cub 39 → 33 → 86), and at 50° the band grows again (Ranger 23 → 30,
Cub 86 → 91). Raising the threshold to 89° would empty the band by calling every edge a corner, which
is the gaming T3 forbids; the band's whole purpose is that it cannot be satisfied that way.

**The chamfer is 2 mm**, and it is two figures: the width at which S2's 2 m condition can see it (the
viewer's 55° field over 1080 rows is 0.89 mrad per pixel, so 1 px at 2 m is 1.8 mm — 2 mm is 1.1 px,
the narrowest band that reads as a lit line rather than as a corner a sampler may miss), and a width
thinner than the foam it stands for (the panels' tip sections are 1.7–14.8 mm thick and a moulded EPO
airframe carries a 1.5–2 mm trailing edge). Where it went, each measured:

- **Trailing edges** (`sectionOutline`, so the wing, tailplane, ailerons, flaps and elevator at once):
  the zero-thickness trailing point becomes a **land** of `2 mm` at the same station, clamped to what
  the section itself has at its last sample so a tapered panel's land tapers with the chord instead
  of crossing the two skins. No planform moved: the aft-most x is the point's own station.
- **Wing and tailplane tips** (`panelTipChamfer`): one extra ring a declared width inside the cap,
  lying on the loft's own surface, and a cap ring pulled in by the chamfer along the chord. The span
  does not move (the cap stays on the published station, so `fit.test.ts`'s 2 mm span pin still
  measures 1.6990 m); the tip's chord loses 2 mm per edge, which is the only outline it takes away.
- **The cowl lip** (`chamferCowlLip`): the hull's station step with the largest radial rise — the step
  out of the spinner onto the cowl on both airframes, more than twice any other rise in either table,
  so it is derived, not declared twice — has its annulus end inset by the width, with a 45° band to
  the skin the loft already draws there.
- **The fin and rudder outline** already carried `plateGeometry`'s bevel at a quarter of the plate's
  thickness: 1.40 mm on the Ranger and 2.18 mm on the Cub. Both are now the declared 2 mm (clamped to
  two fifths of the plate), and the silhouette does not move because the bevel is inset rather than
  grown.
- **The cabin frame is the one place the chamfer was refused, with a number.** Its members stand
  `CANOPY_FRAME_PROUD_FACTOR - SECTION_PROUD_FACTOR` = 0.8 % of the section's half width proud of the
  pane — **0.53 mm** on the Ranger and **0.55 mm** on the Cub, a quarter of the declared width. A 2 mm
  chamfer there would cut the member away rather than round it, so the frame's step stays a crease;
  the pass is what makes it read as a line instead of a facet band.

**The metric stopped lying, in three ways.** (1) It reads the **rendered** normal on the shared edge
itself — each face's own two corner normals there, averaged along the edge — instead of the mean of a
face's three corners, which on a smooth primitive reported the geometric step between face centroids
that the picture does not have: the navigation lenses, tyres and hubs used to report 13.7–18.7° of
"facet" and now report 0, which is what they shade at. On the flat soup T1 pinned, all three corner
normals of a face were one number, so the reading is arithmetically the pinned statistic and the
history stays comparable. (2) It sorts the pairs into three bands: **smooth** at or below
`SMOOTH_FLOOR_DEG = 0.5°` (one Lambert step of the 8-bit sRGB the rasteriser writes is
`asin(1/255) = 0.225°`, doubled for the cosine's curvature), **facet** strictly between that and the
model's own `AIRFRAME_CREASE_ANGLE_DEG` read from `geometry.ts` rather than restated — *this is what "a
visible facet" means* — and **crease** at or above it. `facetFraction` is the band's share of the
measured pairs. (3) Two defects the refinement exposed and this round fixed: the weld map was built
over index slots rather than positions (equivalent while every vertex is used once, which it is), and
the edge key's stride was the triangle count, which aliases two edges when a welded id exceeds it.

| measured on the built model | Ranger, `L7` | Ranger, `L9` | Cub, `L7` | Cub, `L9` |
| --- | --- | --- | --- | --- |
| adjacent pairs | 11 398 | 11 703 | 13 264 | 13 659 |
| smooth / **facet** / crease | — / — / — | 9 461 / **23** / 2 219 | — / — / — | 11 418 / **86** / 2 155 |
| facet fraction | — | **0.20 %** | — | **0.63 %** |
| mean angle | 22.66° | 15.97° | 19.52° | 13.27° |
| p95 angle | 90.0° | 90.0° | 90.0° | 90.0° |
| fuselage p95 (and facets) | 73.54° | 59.04° (14) | 32.83° | **0.64°** (39) |
| wing p95 (and facets) | 149.35° | 85.37° (6) | 163.23° | 88.21° (0) |
| triangles / ceiling | 7 990 / 14 400 | **8 198** (1.03×) | 9 318 / 16 800 | **9 594** (1.03×) |
| surface area / triangles per m² | 1.3591 m² / 5 878.7 | 1.3608 m² / 6 024.2 | 2.3189 m² / 4 018.3 | 2.3250 m² / 4 126.5 |
| uv: area covered / parts | 9.68 % / 9 | 9.60 % / 9 | 10.10 % / 9 | 10.06 % / 9 |

The 23 and 86 residual facets are **crease-adjacent**, not smoothing failures: an edge that is a real
corner splits its two clusters, and the two cluster averages can land 0.5–40° apart where a cluster is
broad — the cowl's chamfered lip and the traced stations' short bends. Per part: Ranger fuselage 14,
wing 6, cabin 2, elevator 1; Cub fuselage 39, tailplane 16, elevator 16, canopy 5, fin 4, canopyFrame
4, cabin 2. Every part that is *not* listed reads zero, and so do the canopy and its frame on the
Ranger, the tip checkers, the lenses and the wheels.

**The silhouette did not drift.** `tests/fit.test.ts`, measured on the same 790 stations:

| PA-18 against the drawing | `L7` | `L9` |
| --- | --- | --- |
| overall RMS / stations | 14.2251 mm / 790 | 14.2275 mm / 790 |
| worst | 76.87 mm, wing leading edge at 0.8455 m | 76.87 mm, same station |
| span / length | 1.6990 m / 1.1350 m | 1.6990 m / 1.1350 m (both inside the 2 mm pins) |
| side top line: RMS / worst | 9.39 / 25.06 mm at 0.5094 m | 9.42 / **26.06 mm** at 0.5094 m |
| side belly line | 1.48 / 6.72 mm | 1.48 / 6.72 mm |
| fin top line | 1.20 / −3.77 mm | 1.20 / −3.77 mm |
| wing leading edge | 27.02 / 76.87 mm | 27.03 / 76.87 mm |
| wing trailing edge | 18.47 / 44.95 mm | 18.42 / **42.95 mm** |
| tailplane leading / trailing | 31.58 / 34.09 and 35.29 / 36.20 mm | unchanged |
| fuselage half width | 6.82 / −45.50 mm | 6.85 / −45.50 mm |

One number moved by a millimetre and it is stated rather than absorbed: the side top line's worst
goes 25.06 → **26.06 mm**, because that station is the wing's trailing edge and the land is 1 mm thick
where the knife point was 0. A knife edge cannot be given a land without becoming 1 mm tall somewhere.
Everything else is inside a hundredth of a millimetre, and the wing trailing edge's worst *improves* by
2 mm because the tip's cap is chamfered.

**Every re-pinned value**, so the owner can see exactly what moved:

- `tests/presentation.test.ts` — Ranger: pairs 11 398 → 11 703; mean 22.6635 → 15.9663; fuselage p95
  73.5428 → 59.0448; wing p95 149.3458 → 85.3697; triangles 7 990 → 8 198; area 1.359148 → 1.360835;
  per m² 5 878.684 → 6 024.242; uv coverage 0.0968148 → 0.0959998; new band pins smooth 9 461, facet
  23, crease 2 219, fuselage facet 14; goldens `side` `ce5e27b4…` → `c63bcf7d…` (luminance 0.152518 →
  0.147062), `plan` `d48ec6c4…` → `79be292c…` (coverage 0.2936842 → 0.2936636, luminance 0.0938013 →
  0.0938010), `pilot` `3047e4be…` → `be4d2584…` (luminance 0.0982568 → 0.0674843, 22 pixels).
- `tests/presentation.test.ts` — Cub: pairs 13 264 → 13 659; mean 19.5187 → 13.2740; fuselage p95
  32.8275 → **0.6427**; wing p95 163.2260 → 88.2105; triangles 9 318 → 9 594; area 2.318911 → 2.324973;
  per m² 4 018.266 → 4 126.500; uv coverage 0.1009590 → 0.1005989; band pins smooth 11 418, facet 86,
  crease 2 155, fuselage facet 39; goldens `side` `edeb62ff…` → `730d370f…` (coverage 0.4843272 →
  0.4843746, luminance 0.2229014 → 0.2237261), `plan` `9bbd4d1b…` → `c2217b73…` (luminance 0.4111693 →
  0.4119323), `pilot` `0b03eb5e…` → `868e3518…` (luminance 0.2120004 → 0.2176910, 6 pixels).
- `tests/fit.test.ts` — side top line's worst 25.1 → **26.1 mm** (the blunt trailing edge, above);
  wing trailing edge RMS 18.5 → **18.4 mm**.
- `tests/render/airframe.test.ts` — the budget test now pins **8 198** triangles for the Ranger under
  the declared **14 400** ceiling and **9 594** for the Cub under **16 800**, and it counts an indexed
  geometry's index rather than its vertex buffer, which the old `position.count / 3` did not (the old
  `< 12 000` bound was reading the tyres and lenses short).
- `tests/render/geometry.test.ts` — three new tests: the rule itself (every part's smoothed edges read
  0° and every crease is split, asserted edge by edge through the builders), the trailing-edge land (2
  mm at the wing's root, at the aft-most station the knife stood at, tapering on the tailplane), and
  the tip chamfer (the cap's chord is the profile's minus twice the width, and the span is untouched).
  No existing pin in that file or in `airframe.test.ts` needed a value changed: the Ranger's
  vertex-for-vertex identity that S9 says this feature breaks deliberately is broken by **normals and
  chamfers only** — no existing test pinned a vertex count, so the break is recorded where it is
  visible instead: the golden hashes, the triangle counts and the two fitted millimetres above.

**RED, then GREEN, observed.** Before the pins moved, `tests/presentation.test.ts` failed 4 of 7 with
`expected 11637 to be 11398` (pairs), `expected 8154 to be 7990` (triangles), the uv coverage and the
`side` golden's hash; `tests/fit.test.ts` failed with `expected 2.357 to be less than 2` (the tailplane
leading edge, because the first `panelTipChamfer` cut the *root* of the reversed half) and
`expected 26.06 to be close to 25.1`. The new geometry contract test then caught two defects in the
pass before it was pinned: the Ranger's wing tip was silently left un-chamfered because its last two
stations stand 3.4 mm apart and the guard demanded twice the width, and a sliver's own two corners
were being split across clusters. Green after: `npx vitest run` 35 files, **669 passed, 3 skipped**
(the suite was 660 passed / 6 failed before the pins); `npx tsc --noEmit` clean; `npm run sign-off`
green; `PRESENTATION_SHADE_OUT=<temp dir>` writes the six inspection PNGs.

**What this leaves for T4 and T5.** T4 inherits a mesh whose normals are finished and whose UVs are
not: nine parts carry three's primitive layout (9.60 % / 10.06 % of the surface), the schema and wing
still carry none, and `texelDensity` is still `null` — and because the pass de-indexes geometry, an
authored layout has to be per corner, which is how a seam will have to be declared. The chamfer bands
are 2 mm wide, so a texel density below ~1 texel/mm will make the very edges this round cut read as
one texel; T4's number has to clear that or the knife edges come back as stair-steps. T5 inherits a
golden taken under the declared sun and ambient with no environment map and no tone mapping: the
band statistic is a property of the **shading normals**, so changing the light cannot move it, but
every hash and luminance here will move when it does. And the pilot view at 30 m still covers 22
pixels on the Ranger and 6 on the Cub — 0.0071 % and 0.0020 % of the frame — because it draws only
the parts the silhouette measures; S2's legibility condition stays unmeasurable until T5 draws the
whole model (gear, propeller, wheels) and supersamples it.

**L10** — T4 built: UVs everywhere, three generated images per aircraft, the paint schemes and the
livery assertion, with `src/render/geometry.ts`, `src/render/airframe.ts`, `tools/art/`,
`src/assets/airframe/`, `tools/fit/shade.ts`, `tools/fit/quality.ts` and the pins moved by
measurement. `src/core/**`, `src/data/**`, `src/app/**` and the architecture guard are untouched.

**The projection table.** Every mounted geometry gets a `uv` from one declared family, and the three
families that carry paint share one 2 048-texel atlas whose horizontal axis is split between them —
hull `u` 0..0.66, wing/tailplane `u` 0.66..0.86, fin/rudder `u` 0.86..1 — with the full vertical axis
for the long dimension. Texels per metre are measured on the Ranger (0.947 m fuselage, 0.44 m
perimeter, 0.187 m wing chord, 0.61 m half span):

| family | the projection | seam | horizontal / vertical texels/m | stretch |
| --- | --- | --- | --- | --- |
| hull | cylindrical around the fuselage axis: `u` axial (nose 0, tailpost 1), `v` circumference (**0 crown, 0.25 starboard, 0.5 belly**) | top centreline, hidden by the wing root and roof rail; crossing triangles are unwrapped to `v > 1` and read through the texture's repeat | 1 427 / 4 650 | 3.3 : 1 |
| panel | planar from above: `u` chord (leading edge 0, trailing 1), `v` `\|z\|` over the part's own half span, so both wings share one mirrored half | centreline `z = 0` | 2 204 / 3 357 | 1.5 : 1 |
| plate | planar from the side: `u` chord, `v` root-to-tip | leading edge `u = 0` | 2 390 / 8 715 | 3.6 : 1 |
| side / wheel / lens / front | the small un-mapped hardware: planar from the side, cylindrical about the axle, spherical about the lens, planar from the front for the propeller | each part's own box | measured, not painted | — |

Every painted family clears the bar `L9` set — **1 texel/mm** — in both directions, so T3's 2 mm
chamfers are at least two texels wide. A hull cap's centre stands on the axis where a circumference
has no meaning, and takes the circular mean of its triangle's ring corners so the nose and tail
continue the paint instead of spiralling it around a point. The families and the seams are declared
beside `applyAirframeUv` in `geometry.ts`, not inferred in a builder.

**The generator and its provenance rule.** `tools/art/generate.ts` paints through
`airframeTextureRasters` in `src/render/airframe.ts` and encodes with the repository's own
`tools/fit/png.ts` — `zlib`, no dependency, no decoder. Per airframe it writes `<stem>-livery.png`
(the registration, panel lines, foam grain and edge wear), `<stem>-roughness.png` (foam matte and
grainy, fabric slightly satin, seams and lettering glossier, wear shinier still) and `<stem>-bump.png`
(the grain and the panel-line grooves), plus a `<file>.provenance.md` sidecar beside each. The sidecar
names the generator, the commit the generation ran against (the parent of the commit that carries the
file — a file cannot name its own commit), the PNG's sha256, **no third-party asset** (no photograph,
drawing, scan, font file or third-party texture; the 5x7 glyphs are the table in `airframe.ts`) and
S5's licence position (deferred while nothing is published, to be settled before a public release).
Same input, identical bytes: two runs are compared byte for byte by
`tests/render/airframe.test.ts`, and every committed PNG is compared with a fresh one. The directory
contains only the six PNGs and their six sidecars; the architecture guard admits both (an image under
`src/assets/airframe/`, and a text sidecar that is neither image, mesh nor external reference). Total:
5 012 994 bytes (`ranger`: 816 377 + 313 365 + 281 154; `cub`: 2 240 385 + 655 196 + 706 517).

**The schemes, chosen under the owner's delegation.** Ranger V2 keeps his red-over-white with the
navy cheat line and the geometry checker block, and gains **N1220R** on both sides. PA-18 is yellow
with the accent band now **blue** (`0x1d4f9c`, replacing the near-black it carried) and **N5188C**.
The registration is the one marking a flat vertex colour cannot carry, so it is painted in the atlas;
the checkers stay geometry, because their squares must not depend on the atlas' resolution. A glyph
column is 4 texels by 20 (`letterWidthPx` / `letterHeightPx`): on the hull that is a 30 mm tall,
2.8 mm-stroke registration, legible in the 1 000 px/m side view, and the scheme's own rectangle is
what the painter and the assertion both read (`registrationUvRect`). The two-tone itself is still
per-vertex colour: a wing's two skins share one planar `uv`, so a texture cannot tell them apart.

**Materials.** `map`, `roughnessMap` and `bumpMap` on the fuselage, cabin, wing, tailplane, fin and
the hinged trim (ailerons, elevator, flaps, rudder); the propeller disc keeps its transparency, the nav
lights their emission, the tyres and hubs their metals, and every un-mapped part (canopy, frame,
stripe, checkers, hardware, propeller) keeps its flat colour. Ranger surfaces are roughness 1.0 × a
~0.93 map (foam, matte and grainy); Cub surfaces 0.8 × a ~0.80 map (fabric, slightly satin). Node gets
a `DataTexture` from the same raster the PNG encodes, so the instrument can sample it without a
decoder; a browser gets `TextureLoader` on the versioned file, with Vite's asset URL written as
literals. `flipY = false` because the painter writes row 0 as `v = 0`; `wrapT` repeats for the hull's
circumference.

**The instrument sees it.** `tools/fit/shade.ts` now samples the material's `map` bilinearly through
`uv`, decoding sRGB to linear, with the same repeat three's texture declares. A material without a
`map` takes the pre-T4 path exactly — no uv read, no multiply — which is why the world and the
propeller's un-mapped materials are unchanged. The checker block is submitted as a **painted detail**:
it writes colour and depth but not coverage, so the silhouette mask is still the structural parts' and
the map IoU stays 1; it is submitted because a marking only the browser could see would be a claim.
The livery assertion in `tests/presentation.test.ts` samples the rendered side and plan views at the
scheme's own stations and thresholds (`LIVERY_CONTRAST_RATIO = 2`, a stated 50 % luminance step):

| assertion | Ranger | Cub |
| --- | --- | --- |
| registration, brightest / darkest in its rectangle | 101.99 : 1 | 219.50 : 1 |
| registration ink share of the sampled block | 23.1 % | 33.4 % |
| accent band, body / band at the declared station | 3.15 : 1 | 5.57 : 1 |
| wingtip checkers, brightest / darkest | 116.51 : 1 | declared none |

**The UV state, before and after.**

| | Ranger, `L9` | Ranger, `L10` | Cub, `L9` | Cub, `L10` |
| --- | --- | --- | --- | --- |
| area coverage | 9.60 % | **100 %** | 10.06 % | **100 %** |
| parts with a `uv` / without | 9 / 21 | **30 / 0** | 9 / 23 | **32 / 0** |
| texel density | `null` | **4 690.2** | `null` | **3 792.7** |
| fuselage / wing / tailplane / fin | — | 2 829.7 / 2 671.7 / 7 636.7 / 3 926.3 | — | 2 404.3 / 1 985.8 / 4 500.6 / 4 718.7 |

The overall number is texels per metre pooled over all mounted geometry; the hull, which carries the
lettering, is 2.4–2.8 texels/mm, and the lowest painted family (the Cub's wing) is 1.99 texels/mm.
`uvStats` reports the per-part figures and divides by `LIVERY_TEXTURE_SIZE_PX`, so a layout that
changed without its region changing moves the number.

**The picture.** The goldens are re-taken, as `L9` said they would be: Ranger `side` `46b37341…`
(mean luminance 0.1390766), `plan` `cce280f9…` (0.1061085), `pilot` `f3276b6e…` (0.0651141); Cub
`side` `e2b2526d…` (0.2114510), `plan` `15df31c5…` (0.3869190), `pilot` `5606c78e…` (0.1838298).
Coverage and image sizes did not move: the paint is colour, not pixels the model adds. The Ranger's
side view is visibly a red-over-white aeroplane with `N1220R`, the navy cheat line and panel lines;
the Cub's is yellow with its blue band and `N5188C`. The silhouette pins, the facet band, the triangle
budget (8 198 / 9 594, unchanged), the World and demo behaviour, the sign-off report (17 passed) and
the architecture guard all stay green — `npx vitest run`: 35 files, **676 passed, 3 skipped**;
`npx tsc --noEmit` clean.

**What T5 inherits.** (1) Every golden and luminance here was taken under the declared sun and ambient
with no environment map and no tone mapping; T5's IBL and tone mapping will move all six hashes and
mean luminances, and the livery assertion's ratios must be re-taken rather than assumed. (2) The
texture set is 2 048² livery + 2 × 1 024² maps per aircraft: 25.2 MB decoded RGBA each before
mipmaps, so S7's texture-memory budget has to count it. (3) `shade` samples only `map`; roughness and
bump are material response the instrument does not yet measure, so T5 can change the surface's
response without a failing number — unless it extends the instrument. (4) The pilot view still draws
only the silhouette parts plus the checker block; at 30 m it still covers 22 px on the Ranger and 6 on
the Cub, so S2's legibility condition still waits for the whole model and supersampling. (5) The
checker block is geometry and the registration is texture; a later round that moves the checkers into
the atlas would have to move the livery assertion with it.

**RED, then GREEN, observed.** The new tests were run against the base commit in a `mktemp -d` copy
(`git archive HEAD`): `tests/render/airframe.test.ts` failed to load (`Cannot find module
'../../tools/art/generate'`), and `tests/presentation.test.ts` failed with `expected 9 to be 30` (the
uv parts), `TypeError: Cannot read properties of undefined` on the three scheme assertions (no
`AIRFRAME_LIVERY_SCHEMES`), `expected 2974 to be 3294` (the checker block was not submitted) and the
old `side` golden hash. Green after the implementation: the focused files pass, and the full suite is
676 passed / 3 skipped with `npx tsc --noEmit` clean and `npm run sign-off` 17 passed.

**L11** — T5 built: the environment generated in code, the display transform, the 30 m legibility
condition as three numbers, the contact shadow and the texture budget, with `src/render/{world,viewer,cameras,airframe}.ts`,
`tools/fit/{shade,quality}.ts` and the pins moved by measurement. `src/core/**`, `src/data/**`,
`src/app/**`, `src/assets/airframe/**`, `tests/render/architecture.test.ts` and the geometry module are
untouched, and no image, HDRI or dependency entered the tree.

**The environment is a gradient, and it is code.** Three radiances — zenith `0x7faeea`, horizon
`0xb8cde4`, the field `0x46572f` — are interpolated by elevation into a 64 x 32 equirectangular
`DataTexture` (8 KB, sRGB bytes, `SRGBColorSpace`), and `applyEnvironment` hands it to a
`PMREMGenerator` in the viewer and attaches the bakes cube map as `scene.environment` at intensity 1.
No file, no fetch, no HDRI: the airfield's "generated in code" rule (S8 of `scene-terrain.md`, narrowed
by ADR 0005 to the airframe's own images) still holds, and the architecture guard still rejects a
texture loaded from a file in `world.ts`. Three light terms come out of that one derivation, so none of
them can drift:

- the **ambient** is the gradient's mean radiance as irradiance, `pi x mean` = `(0.889, 1.286, 1.807)`,
  published as an `AmbientLight` named `skyFill` because a rasteriser has no `PMREMGenerator`;
- the **environment map** supplies the same diffuse term in the browser *and* the specular reflection,
  which is the whole point: `metalness` 0.65 on the legs, 0.5 on the hardware and 0.05 on the hubs used
  to read as grey-black because there was nothing to reflect;
- **`FILL_IRRADIANCE`** is the sum the picture is calibrated against — `2 x pi x mean` =
  `(1.778, 2.572, 3.614)` — and the instrument shades with that constant exactly as the browser shades
  with the two terms. That the fill is the gradient's mean twice is declared in `world.ts` rather than
  discovered: the environment and the ambient are one quantity published twice, and a renderer that
  cannot integrate a PMREM gets the second copy.

The **sky is not tone mapped**, and that is not a choice: `WebGLBackground` clears to the sRGB of
`SKY_COLOR`, and `fog_fragment` runs *after* `tonemapping_fragment`, so the fog colour is that same
display value. The instrument reproduces the order (`writeDisplay` tone maps and encodes, then mixes
the fog), which is why the horizon fades into the sky instead of into a darker version of it.

**The display transform is ACES filmic at 0.42 exposure into sRGB, declared once.** `TONE_MAPPING_EXPOSURE`
and `toneMap` live in `world.ts`; the viewer sets three's own `ACESFilmicToneMapping`,
`toneMappingExposure` and `outputColorSpace = SRGBColorSpace`, and the instrument calls `toneMap` +
`encodeSrgb`. Two implementations of one operator drift, so the agreement is asserted on numbers:
`tests/render/world.test.ts` reads three's `tonemapping_pars_fragment.glsl.js` out of the installed
package, parses the ACES input/output matrices and the RRT-and-ODT coefficients out of the shader, and
evaluates them against `toneMap` on seven probes to 1e-9, including the `1/0.6` scale three applies
(three #19621). The exposure was chosen by measurement, not taste: at 0.42 the airfield's grass lands at
0.403 of the display range, the sky at 0.765, the Ranger's livery at 0.289 mean and the Cub's at 0.413,
and the share of pixels at the top of the range is **0.00000** on both aircraft — the picture is
exposed, not clipped. The sun went 2.6 -> **6.0**: with a real sky lighting every surface, the key light
has to out-shine the fill or there is no shadow left (`6.0` against a `~2.5` horizontal fill is 6.7:1
of direct to sky, and the shadow reads at 43 % of the lit grass).

**The pilot view is the picture, and it is the whole model.** 1920 x 1080, `PILOT_SUPERSAMPLE = 2`
(four sub-pixel samples a pixel, averaged), **every mounted part** — the gear, the three wheels, the
hubs, the propeller, the hardware, the panel lines — and the field behind it: grass, sky and the
model's own shadow, all from `world.ts`'s own constants (the pasture's base colour, the clear colour,
the fog, the sun). The one exclusion is the propeller disc, 12 % opaque, which an opaque z-buffered
raster cannot draw honestly and which the eye does not see at 30 m either; the reported triangle count
is the model's own minus that disc's, and the test says so.

Two things had to change for S2's sentence to be measurable at all, and both are decisions worth the
space:

1. **The station was the model's own cockpit eye (0.10 m up) and is now a standing pilot's** — 1.6 m
   above the ground the model stands on (`PILOT_EYE_HEIGHT_M`), 30 m aft of it, 25 degrees across the
   thrust line so the sun's own side is in view (`PILOT_STATION_AZIMUTH_DEG`). From a tenth of a metre
   the ground plane is edge-on: the aircraft's shadow subtends **0.08 px** of ground depth and is
   outside the picture entirely, so "se distingue de su propia sombra" could not be measured, only
   asserted. The ground plane is derived from the mesh (`modelBounds`), so the aircraft stands on it
   instead of being cut by the thrust-line plane, and the shadow is projected onto the same plane.
   The dead-aft station (0 degrees, the aircraft's shadowed side) is measured too and held to the same
   floor, so the declared azimuth cannot be chosen to flatter the model.
2. **The field is drawn without the model as well**, into `fieldDisplay`. The shadow of a 1.2 m
   aeroplane 30 m away is a band a fraction of a pixel tall, and what it darkens is mostly the ground
   the aeroplane covers — so the shadow's own reading is taken on the same pixels with the model
   removed, and solved out of the antialiased blend: `(pixel - (1 - s) * grass) / s`, because the
   sub-samples are averaged in display space and a blend of lit grass and shadow is exactly that.

**The legibility definition, and the three numbers.** "Legible at 30 m in Vista de piloto" is: the
model's covered area in pixels, its mean display-luminance difference from the local background (the
ground and shadow within four pixels of the silhouette), and the mean display-luminance step across
its own boundary — plus the difference against its own shadow, which S2 names separately, and the
per-channel colour difference, which is the reading a yellow airframe passes and a luminance cannot.

| | Ranger | Cub | threshold |
| --- | --- | --- | --- |
| covered pixels of 1920 x 1080 | **91.5** | **146.5** | >= 60 |
| mean luminance difference | **0.1053** | **0.0191** | >= 0.015 |
| chroma difference (per channel) | **0.1217** | **0.0747** | >= 0.05 |
| edge contrast | **0.1463** | **0.1417** | >= 0.05 |
| difference from its own shadow | **0.1138** | **0.2377** | >= 0.05 |
| boundary pixels | 122 | 216 | — |
| dead-aft: covered / chroma / edge / shadow | 76.25 / 0.1072 / 0.1376 / 0.1566 | 92.25 / 0.0633 / 0.1439 / 0.2240 | same floors, luminance excepted |
| model / grass / shadow / sky luminance | 0.2885 / 0.4034 / 0.1747 / 0.7650 | 0.4129 / 0.4036 / 0.1752 / 0.7650 | — |

**Before** the same three numbers could not be taken: `L7` measured **22 px** on the Ranger and **6**
on the Cub at 640 x 480, over the silhouette's part families only, with no background and no shadow in
the buffer, so a luminance difference and an edge contrast had nothing to be a difference *from*. That
is the honest "before": one number, and it was an aliasing artefact (a wing row either hit a sample
row or missed it). **After**: the area is 4.2x and 24x larger, and the two numbers that were missing
exist and are pinned. The one that came out *smaller than expected* is stated rather than tuned: the
Cub's luminance difference is 0.019 because a yellow airframe and green grass have the same brightness
— the chroma reading (0.0747) and the edge (0.1417) are what carry it, and the luminance floor is
declared at 0.015 for that reason. A red one is darker than the grass (0.2885 against 0.4034) and a
yellow one is level with it; the picture the owner reads in both cases is the model against its
shadow, which is 0.1138 and 0.2377.

**Shadow and contact.** The shadow map is a declared `SHADOW_MAP_SIZE_PX = 2048` on `SHADOW_RADIUS_M
= 8`: **7.81 mm a texel**, against the pilot frame's own pixel footprint at 30 m of **28.9 mm**
(1080 rows over the 55-degree field) — 3.7 shadow texels to the eye's pixel, so the shadow's edge
cannot be softer than the display it lands in. The bias is unchanged (a 20 mm normal offset, not a
large depth bias, so the shadow stays attached to the wing instead of sliding off it), the ground and
the strip still receive it, and the field's cost is **unchanged: 12 draw calls and 17 524 triangles**
against the pinned 16 / 40 000. In the picture the shadow is 43 % of the lit grass and the model reads
0.11-0.24 above it; the model's lowest pixel stands one row above ground (`groundGapPixels`), and its
shadow is attached at the same contact (`contactGapPixels` = 1 on both).

**Texture memory: 25 165 824 -> 20 971 520 bytes an aircraft (-16.7 %).** Measured on the model as
mounted (`textureMemoryStats`): every material's every texture slot, each distinct texture once, at
the GPU's own 8-bit RGBA. What shipped in `T4` was the 2 048 x 2 048 livery (16 777 216 B), a
1 024 x 1 024 roughness map (4 194 304 B) and a 1 024 x 1 024 bump map (4 194 304 B). The bump map is
**given back**, and the number that decides it is one `T4` itself supplied: the bump is painted over
the same uv space as the atlas at half the resolution, so a bump texel is ~1.5 mm on the hull, while
S2's 2 m condition is 1.8 mm to the pixel — the relief it carries is sub-pixel where the owner judges
the finish, and the same texels are already dark in the livery and dull in the roughness map. The
authored raster stays on disk, versioned and reproducible, for a round that can measure it. Total
**20 971 520 B** under a declared ceiling of **21 000 000 B**.

Two things were refused with their numbers rather than done:

- **A mip chain** would add a third on top (6 991 040 B, reported as `mipmappedBytes`) and to buy
  minification filtering for a picture 60:1 minified. The instrument samples bilinearly with no chain,
  so a filter the golden cannot see would be a claim the tests cannot check; `generateMipmaps = false`
  is now set explicitly instead of riding on three's default plus a filter choice. **T8 may revisit
  this with a measurement**: the atlas is the map to chain, and the cost is 5.6 MB.
- **A coarser roughness map** (512, -3 145 728 B) was refused because the map's texels align with the
  livery's panel lines and wear, and halving it would move those marks; the atlas cannot shrink either,
  because `L10`'s texel density is measured against `LIVERY_TEXTURE_SIZE_PX` and the Cub's wing is
  already at 1.99 texels/mm.

**Every re-pinned value**, so the owner can see exactly what moved. The six goldens are the livery
under a new light, so all six hashes changed; the *shapes* did not, and neither did coverage on the
drawing-frame views (the paint is colour, not pixels the model adds).

- `tests/presentation.test.ts` — Ranger: `side` `46b37341…` -> `4b592219…` (linear 0.1391 -> 0.4223,
  display 0.3479), `plan` `cce280f9…` -> `3072e1d0…` (0.1061 -> 0.2679, display 0.1719), `pilot`
  `f3276b6e…` -> `88515b6c…` at 1920 x 1080, coverage 0.0000716 -> 0.0000593 (123 px >= half covered),
  linear 0.0651 -> 0.3017, display 0.2924.
- `tests/presentation.test.ts` — Cub: `side` `e2b2526d…` -> `e7ea9d11…` (0.2115 -> 0.5914, display
  0.5279), `plan` `15df31c5…` -> `4195b9cc…` (0.3869 -> 0.9937, display 0.6951), `pilot` `5606c78e…` ->
  `8d97e63c…` at 1920 x 1080, coverage 0.0000195 -> 0.0000921 (191 px), linear 0.1838 -> 0.4755, display
  0.4307.
- `tests/presentation.test.ts` — new pins: `meanDisplayLuminance` on all six goldens (the picture a
  screenshot would carry, beside the linear lambda the history is comparable in), the five legibility
  numbers per aircraft above, and `decodedBytes = 20 971 520` per aircraft.
- The livery assertion's **measured** ratios moved with the light and still clear the declared floor of
  2: registration 101.99 -> **99.42 : 1** on the Ranger and 219.50 -> **188.25 : 1** on the Cub, ink
  share 23.1 % (unchanged) and 33.4 -> **27.7 %**, accent band 3.15 -> **2.62 : 1** and 5.57 -> **5.20 :
  1**, wingtip checkers 116.51 -> **114.44 : 1**.
- `tests/render/airframe.test.ts` — the painted surfaces' `bumpMap` is now **null** (and the reason,
  with the millimetres, is in the assertion); `roughnessMap` and `map` are unchanged.
- `tests/render/world.test.ts` — new: the gradient's shape and the ambient that agrees with it
  (`skyFill` = `pi x mean` to 1e-12, `FILL_IRRADIANCE` = twice it), the environment bake through one
  call and no file in `world.ts`, the tone curve against three's own shader to 1e-9, the sRGB encode
  against its own inverse, and the shadow texel compared with the instrument's declared pixel
  footprint (3.7 texels to the pixel). The scene budget and every existing pin are unchanged.
- `tests/fit.test.ts`, `tests/render/geometry.test.ts`, `tests/render/cameras.test.ts` — untouched and
  green: T5 changed no vertex, no normal, no uv and no planform. `cockpitEye` moved out of
  `CameraRig.placeCockpit` into an export, and the camera tests still pass on the same placements.

**RED, then GREEN, observed.** Before the implementation, `npx vitest run tests/render/world.test.ts
tests/presentation.test.ts` failed **12 of 33**: `environmentTexture`/`applyEnvironment`/`toneMap`/
`encodeSrgb`/`legibility`/`textureMemoryStats` did not exist, the scene had no fill to find, the
`SHADOW_MAP_SIZE_PX` pin read undefined, the pilot frame was 640 x 480 rather than 1920 x 1080, and the
goldens carried no display luminance. Green after: **35 files, 686 passed, 3 skipped** (was 676 and 3),
`npx tsc --noEmit` clean, `npm run sign-off` 17 passed, and `PRESENTATION_SHADE_OUT=<temp dir>` writes
six inspection PNGs (the two pilot frames are 1920 x 1080 and show the aeroplane on its shadow in the
grass).

**What T6 and T8 inherit.** T6 (audio) inherits nothing of the light, but two of this round's numbers
are its peers: the pilot frame's station and distance are declared constants, and "the picture and the
sound are both measurable or neither is" is the same rule applied twice. T8 inherits **the costs of
this round, which are the ones that can now un-measure 60 fps**: one PMREM bake at construction, an
environment map sampled per fragment (real GPU work, invisible to `sceneBudget`'s draw calls), ACES in
every material, and the 20 971 520 B texture ceiling, which must be measured on the owner's GPU before
it is believed. It also inherits three open decisions stated with their numbers: the mip chain
(6 991 040 B), the bump map's return (4 194 304 B, if a measurement ever wants it), and the pilot
station — a standing pilot's eye at 30 m is a different picture from `T1`'s cockpit eye at 0.10 m, and
if the owner means the sim's `cockpit` camera by "Vista de piloto" then the numbers above are the
wrong station's. The 2 m material condition of S2 still has no metric of its own: the instrument
measures the *map* it samples and nothing of roughness or bump, so T5 could move the surface's response
without a number failing, and the log says so rather than implying otherwise.

**L12** — T5 follow-up: **the cost, measured and paid without moving a pin.** `L11` left a measurement harness that could time itself out: `npx vitest run tests/presentation.test.ts` took **41.9 s** of test time alone and 57.5 s inside the full run (spawning **14** pilot renders — 1920 x 1080 with `PILOT_SUPERSAMPLE = 2`, four sub-pixel samples a pass, 1.2 s each), the whole suite reached **126.7 s** of test time (58.8 s wall) on this machine, and a loaded one ended the run with `Error: [vitest-worker]: Timeout calling "onTaskUpdate"` and a non-zero exit. After: **11.4 s** for that file alone (14 tests; 19.2-24.2 s inside the full run, where four workers share the CPU), **78.8-97.3 s** of test time and **30.6-36.1 s** wall for the whole suite, exit **0**, no unhandled error — note that of that sum 27.1 s is `tests/render/airframe.test.ts` regenerating six PNG sets and 20.3 s is `tests/unit/replay.test.ts`, neither of them touched here, because the sum is 35 files across four workers and not one queue. The technique is one memo and two pieces of arithmetic left exactly as it was: `shade` in `tools/fit/shade.ts` renders a (aircraft object, view, options) once per run and hands the same buffer to every reader, keyed by `shadeKey` over **everything that changes a pixel** — the view, `pxPerMetre`, the pilot distance, the station's azimuth and the frame size, normalised so an unresolved option and its declared default are one entry — which takes the file from 14 pilot frames to 6 (four distinct stations plus the two fresh renders below); `shadeFrame` stays the uncached raster, and the determinism test now compares it with the memoised image **byte for byte, for all six frames**, so the memo cannot hide a nondeterministic render and no pin is evidence for anything the test does not also read; and the two rasteriser loops that dominated the frame were rewritten to compute the same floats: the sky test reads the sign of the **unnormalised** ray (normalising divides by a positive length, so a non-negative `y` is sky without the square root) and the field's own ground has exactly two radiances, so `toneMap` + `encodeSrgb` run **twice** instead of 8.3 million times with `writeDisplay`'s fog mix unchanged per pixel — 1.2 s a pilot frame becomes 0.7 s, byte-identically. No threshold, pin, sub-sample or frame size moved: `PILOT_SUPERSAMPLE` is still 2, the frame is still 1920 x 1080, the legibility floors are still 60 px / 0.015 / 0.05 / 0.05 / 0.05, and all six goldens, every luminance, the coverage and the eight legibility numbers came out identical to the digits `L11` pinned (the Cub's 0.0191 luminance difference included) — which is the point: the harness got cheaper, the measurement did not. One test-only cost remains and is stated: the tone-map assertion used to make 1.6 M `expect` calls a frame on pure-sky pixels, and is now one accumulated maximum over every sky pixel and all three channels (a stricter statement at a millionth of the bookkeeping).

**L13** — T6 built: synthesized airframe audio, with the acoustic claims and their limits pinned as numbers rather than described as realism. S8 is the only spec this task closes; no flight physics, `FlightState`/`Readings` shape, `Viewer` constructor or `viewer.render` signature changed, and no sample, recording, fetched asset or dependency entered the tree.

**One derivation feeds picture and sound.** `propellerRevolutionsPerSecond` in `src/render/airframe.ts` is the arithmetic the propeller mesh already used — `(designRpm / 60) * throttle` — now named and shared. `src/core/audio.ts` turns that shaft rate into the motor's rotor-order tone (`MOTOR_TONE_ORDER = 1`) and the blade-pass tone from the airframe's own blade count. At full throttle the Ranger's derived 9 000 rpm gives **150 Hz motor / 300 Hz blade pass**; the Cub's derived 8 300 rpm gives **138.333… / 276.666… Hz**. Those are kinematic identities of estimated/derived `designRpm`, not tachometer or microphone measurements. The levels — motor **0.12**, propeller **0.20**, wind **0.24**, under master **0.8**, maximum summed level **0.448** — plus the **1 200 Hz** wind low-pass and **80 ms** envelope are declared timbre choices, not measured acoustics. Wind level rises linearly with IAS to **20 m/s**, then holds; it is exactly zero at zero IAS and uses air-relative speed, so a parked airframe in a gale still hears wind. Closing the throttle takes motor and propeller targets exactly to zero while wind remains: that is the glide. Wind noise is a two-second seeded xorshift32 buffer, byte-identical between runs; there is no `Math.random`.

**The browser adapter is one graph, not one graph per frame.** `src/app/audio.ts` creates/resumes it on the first key or pointer gesture, smooths the existing nodes' values, creates no nodes over a 240-frame probe, silences on reset, retunes from silence on an aircraft switch, disposes coherently, and no-ops when Web Audio is absent or refused. `src/app/main.ts` shares one `flight.readings()` per frame between the HUD and audio; the adapter caps the frame with the loop's existing maximum. The one added frame cost is the small `Readings`/wheels allocation that used to happen only at HUD rate; physics and rendered propeller arithmetic do not change.

**RED, GREEN and independent evidence.** Against the base in a temporary `git archive` copy, the three new audio test files failed to load and the main wiring assertions failed (**3 files / 6 tests RED**); the new shared-RPM regression also failed against the base while the pre-existing propeller test still passed. GREEN after implementation: **40 audio tests**, the render suite **309 passed / 3 skipped**, `tests/unit/simulation.test.ts` **25 passed**, and TypeScript clean. Parent full verification: **38 files, 727 passed / 3 skipped**, `npx tsc --noEmit` clean, `npm run sign-off` **17 passed**. The independent verifier returned **PASS for S8 and PASS for Risk item 3**: its differential probe compared baseline `6728f5c` with the candidate over 37 frames, both aircraft and throttle 0 / 0.15 / 0.5 / 1, and found the visual propeller rotation byte-identical. It also probed zero-IAS wind, glide spool-down, deterministic buffers, idempotent unlock, switching and unavailable audio. Its two documentation advisories — the incorrect claim that a parked airframe in a gale is silent — were corrected in `src/core/audio.ts` and `README.md`.

**Review and what T7/T8 inherit.** The candidate was escalated under **Risk item 3** because the RPM helper is shared with existing visual behavior. Native review START returned `consent-declined-this-candidate` with `lineage_created: false`; it was not retried. ASSESS records `nativeReviewOutcome: declined` and requires the independent verifier that ran above. T8 still needs the owner's listening judgment of the declared timbre levels and its own 60 fps measurement; neither is an acoustic calibration. Doppler, distance attenuation, stereo position, commutation spectrum and turbulence-driven modulation remain deliberately unmodelled. The documentation close must also reconcile two pre-existing stale statements noticed during T6: README's `No texture is shipped` (false since T4) and the index's claim that the PA-18 still uses Ranger shapes (false since its own mesh work).

**L14** — T7 measured: rotation distance, gust intensity as trajectory dispersion and the asymmetry inventory, with **no production change**. The model already contained the physics; this task pins its observable measurements instead of inventing an effect or promoting an estimate to an owner measurement. S6 is the only spec it closes.

**Rotation is now an acceptance number, not only an ordering.** `rotationDistanceM` is liftoff distance minus the existing nose-wheel-off distance. The half-stick run lifts its nose wheel at **6.984721891 m**, leaves the ground at **12.883951485 m**, and therefore spends **5.899229593 m** from rotation to liftoff. The full-stick run measures **6.322934289 / 8.002222058 / 1.679287769 m** respectively. Both fields are mirrored in sign-off row 7.8 and in calibration §7.8, §8 and note 6; the existing 12.88 m / 2.008 s / 10.91 m/s / 4.48° pins, the provisional bands and the `ASUMIDO — provisional, no medido` language are unchanged.

**The gust statistic is declared exactly.** `tests/scenario/gusts.test.ts` flies the public `step()` from trim with trim throttle and centred sticks, open loop, for **20 s**, sampled every **0.5 s** (`t = 0.5…20`; the common zero at t = 0 is excluded). Twelve fixed seeds share the program's declared day — mean wind **2.5 m/s toward +Y**, turbulence **1.5 m/s RMS per axis** — so only the gust phases/frequencies differ. For seed `s`, radial separation is `sqrt(mean_k |p_s(t_k) − p_mean(t_k)|²)` against the constant-mean-wind trajectory; ensemble RMS pools those squared separations over seeds. Terminal endpoint dispersion is `sqrt(mean_s |p_s(T) − mean_s p_s(T)|²)` about the ensemble's own centroid. The declared day measures **38.194819758 m ensemble RMS** and **78.366640827 m terminal dispersion** at 20 s. At 5 / 10 / 15 / 20 s those values grow **2.993663785 / 8.973543559 / 20.778888606 / 38.194819758 m** and **4.702567772 / 18.575468375 / 43.854094609 / 78.366640827 m**. Zero gust RMS gives exactly zero for both; doubling declared turbulence to 3.0 gives **102.072702145 / 144.306330411 m**; repeated runs are identical. Still air versus constant mean wind differs by **18.285664265 m RMS** and **35.024175634 m** at the endpoint, so steady wind is not mistaken for gust dispersion. These are same-platform float pins and **horizon-dependent, open-loop** measurements, not a steady-state turbulence intensity or a closed-loop pilot result; accumulated shallow-bank heading is why the terminal numbers are large.

**Asymmetries are inventory, not wishes.** Calibration §9 now separates geometry-derived effects (thrust line above CG, tail slipstream immersion, control powers through the declared A11 estimates, gear static split/load transfer and steering geometry), the estimated-not-measured A16 lateral set, and what is not modelled: P-factor, torque/swirl, wing/fuselage slipstream, blown-tail alpha, fin in the jet, yaw thrust asymmetry, asymmetric stall/wing drop and gyroscopic precession. Crosswind remains declared air data and is absent from the still-air ground rows. No aircraft constant or core file moved.

**Checks and review state.** There was no meaningful RED: the new measurement artifacts run against the base's production code already pass (**16 scenario tests and 17 sign-off tests**), so they pin existing behavior rather than drive a manufactured fix. Focused GREEN is takeoff 9 + gusts 7 = **16 passed**, sign-off **17 passed**, TypeScript clean; every pre-existing takeoff assertion and the sign-off band/verdict remains unchanged. The first parent full-suite attempt reported **39 files, 735 passed / 3 skipped** but exited 1 on Vitest's infrastructure error `Timeout calling "onTaskUpdate"`; it is not counted as a green run. The log shows the new gust file at 1.885 s while long-standing replay, presentation and airframe files dominated a host under load (load average 7.71 with several active Pi processes), so the unchanged full suite was rerun with `--maxWorkers=2 --minWorkers=1`, without dropping or weakening any test: **39 files, 735 passed / 3 skipped, no unhandled error**, TypeScript clean and sign-off **17 passed**, all observed with exit 0. Native ASSESS could not evaluate the candidate because its untracked-declaration path failed even when the new test was declared through the coordinator; the outcome is recorded as **unavailable**, tier medium with no independent verifier required and no Task Size high-risk item. T8 inherits the horizon caveat above and all previously blank owner measurements as blanks, not as inferred facts.

**L15** — T8's automatic close is built: the final goldens and budgets are green, the documentation agrees with T1-T7, and S7 now has an honest owner-browser instrument. **The owner's actual 60 fps result and listening judgment remain open**, so T8 is not signed off and no FPS number is claimed.

**The instrument is a protocol, not an estimate.** `src/app/perf.ts` is a pure, DOM-free, clock-free `FrameSampler` with one preallocated 4 096-value buffer. `P` starts or restarts a run from the existing keydown listener before `pilot.press`; it is not a flight control and no second listener exists. The sampler consumes raw consecutive `host.now()` frame timestamps, never the physics-clamped elapsed time. It discards **2 000 ms** of warmup, collects interval ends in **(2 000, 8 000] ms**, and finalises on the first frame after 8 000 ms without collecting that finalising interval. It reports `n`, mean frame ms, nearest-rank p50/p95/max (`sorted[ceil(q*n)-1]`), mean FPS `1000/mean`, and a labelled `p95-equiv` FPS. Non-finite/non-positive intervals, an interval over the imported **250 ms** maximum, fewer than **100** samples or a full buffer invalidate the run and are counted/named instead of dropped. Warmup stutters are deliberately outside the protocol. Resize, aircraft switch and reset cancel an in-flight run; a completed result stays visible with its aircraft label until the next `P`. Three short HUD rows report CSS viewport and actual WebGL drawing-buffer size at the existing 25 Hz HUD cadence. There is no new panel, always-on counter, GPU-time claim, dependency, Viewer/render signature change or physics change.

**Documentation now tells the same story as the code.** README and index no longer say the repository ships no textures or that the PA-18 uses Ranger shapes; `vite.config.ts` no longer claims there are no binary assets. `docs/plan.md` now uses S7's owner-machine, 1080p drawing-buffer rule rather than an invented integrated-GPU minimum, and the external RC-pilot station at 30 m. ADR 0005 states that edge distance is **not built**, because the reference images are not versioned. README documents the `P` procedure: wait for textures after `M`, use a **1920 x 1080 drawing buffer** (not merely a CSS viewport), measure both aircraft, and record browser/GPU/CPU plus every reported number. Its test count is updated from the final observed suite.

**RED, GREEN, independent and final evidence.** Against the base, the new public sampler suite failed to load and the wiring/docs suite failed **9 of 12**; the three passing tests were deliberate existing-behavior pins. GREEN: **34 new tests** (22 sampler + 12 wiring/docs), plus the existing input/HUD/loop/world/airframe files **172 passed / 3 skipped**. The independent verifier returned **PASS for S7 instrumentation, documentation consistency and Risk item 3**, with additional public-interface probes for exact 2 000/8 000 boundaries, finalising-frame exclusion, nearest-rank arithmetic, backward/Infinity timestamps and multi-reason invalidation. Parent final verification with bounded workers: **41 files, 769 passed / 3 skipped, no unhandled error**, `npx tsc --noEmit` clean and sign-off **17 passed**, all exit 0. That run includes all six final presentation goldens, the 8 198 / 9 594 triangle pins and the **20 971 520 B** texture measurement under the **21 000 000 B** ceiling; no golden, mip, bump or budget choice moved.

**Review and the only remaining acceptance.** The candidate was escalated under **Risk item 3** because the sampler is wired into the shared browser frame loop and key handling. Native review START returned `consent-declined-this-candidate` with `lineage_created: false`; it was not retried, and ASSESS records `nativeReviewOutcome: declined` with the independent verifier required and observed. The owner's browser measurement is still required because this host has no honest WebGL/GPU measurement path. The owner also still owes the listening judgment of T6's declared timbre choices. Until those two human observations are recorded, the code/instrument/documentation slice of T8 is complete but **S7 and the feature remain open**.

**L16** — Owner feedback after running the browser demo, verbatim:
«Creo que se escucha bien, pero no estoy seguro acerca de escuchar tan fuerte el viento cuando está con la vista lateral o sea desde el piloto. Tiene sentido en la vista siguiendo al avión pero no en la otra. Fue a 60 fps sin problema.»

This reopens only S8/T6 for a camera-relative wind mix: the owner accepts the following-view wind but finds it too loud in the lateral/ground-pilot view. The same message is the owner's first-hand performance observation: **60 fps without problems** in the demo. T8 remains open until the corrected audio mix is heard and the measurement context (aircraft and machine/browser details) is reconciled; the agent still claims no independent GPU measurement.

**L17** — S8 correction built: wind now follows the listener, and the owner explicitly confirmed that the problematic camera is the **side external ground observer**, not the cockpit. `windListenerGain(distanceM)` is one inverse-distance law with near reference **2.563201123595259 m** (`hypot(CHASE_BACK_M, CHASE_UP_M)`), far reference **8 m** (the side view's declared lateral standoff) and floor **0.3204001404494074**. The side's actual station measures 21.574 m, so it sits at that floor: full-IAS wind level **0.24 -> 0.076896**, a **9.9 dB** reduction. Free view follows its actual zoom. Cockpit remains full.

The accepted following view is deliberately unchanged. Its visual camera lags the model, and measuring that transient position would have reduced wind to 0.83 / 0.71 / 0.54 at 5 / 10 / 20 m/s. The parent chose the stabilized chase placement's own attributed station as its listener instead, so its gain is exactly **1 at 0-25 m/s** and a visual smoothing constant cannot decide an audio level. Side and free use the actual placed camera. Only wind is multiplied: motor, propeller, IAS, closed-throttle silence, camera placements, Viewer/render signatures and the perf protocol did not move. The existing 80 ms envelope smooths a camera switch. A declared relative plateau tolerance of `1e-9` makes the chase station read exactly one despite floating-point coordinate magnitude; it is a pinned implementation detail, not a second gain control.

**Evidence and open checks.** Base RED was **28 failed / 52 passed** across the four focused files (missing gain/helper and the required new argument). Final focused GREEN is **7 files, 138 passed**, TypeScript clean. A differential probe over **52 002 frames**, both aircraft, rps 0-160 and IAS 0-40, compared the base mix with the new near-reference mix and found **zero difference** in all five audio targets. The first parent full-suite attempt under heavy host load was not green: **4 failed / 789 passed / 3 skipped**, all four failures timeouts (5 s airframe/audio tests and the 120 s presentation determinism test), plus three Vitest RPC `onTaskUpdate` timeouts. It is not counted as evidence of correctness. The unchanged suite was rerun with one worker and a 30 s default timeout to remove contention without dropping an assertion: **41 files, 793 passed / 3 skipped, no unhandled error**, TypeScript clean and sign-off **17 passed**, all exit 0.

The independent verifier failed before producing a verdict with `process cleanup unconfirmed; capacity quarantined`; it is **unavailable**, not a PASS, and was not retried. Native review START returned `consent-declined-this-candidate` without a lineage. Immediately afterward the owner explicitly requested «Desactiva RDD»; the installed Gentle AI binary reported **receipt-driven development: off (decided by global), global off, clone-local unset**. No further native review will run unless the owner explicitly enables it again. The corrected browser mix still needs the owner's listening check; T8's 60 fps observation from L16 stands as an owner report, not an agent GPU measurement.

**L18** — Owner accepted the corrected wind and explicitly deferred motor distance attenuation, verbatim:
«Parece que el viento ya quedó, supongo que también se podría ajustar el sonido del motor dependiendo de la distancia pero de momento vamos a dejarlo así.»

The camera-relative **wind** correction is therefore accepted by the owner. **Motor/propeller distance attenuation is not implemented and is out of scope for now**; only a possible future direction was named, so S8 is not expanded and no new task is opened. Together with L16's owner-reported **60 fps without problems**, this completes the human acceptance available in this session. Browser/GPU/CPU details and a per-aircraft breakdown were not supplied, so the performance record remains exactly the owner's report rather than a more specific claim. The remaining technical caveat is L17's unavailable independent verifier: it was not retried and is not represented as a PASS.
