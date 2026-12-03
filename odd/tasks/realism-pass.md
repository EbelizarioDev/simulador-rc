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
