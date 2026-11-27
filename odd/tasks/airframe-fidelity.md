# Airframe fidelity — v1 M2, slice 2

Feature: the model in the viewer has to read as the owner's FMS Ranger V2 1220 mm and not as a
placeholder that merely resembles an aeroplane — and it has to stay one data-driven airframe whose
control surfaces and propeller move with the pilot's own inputs.
Reference: `src/data/aircraft/ranger-v2-1220.json` (every published dimension), `odd/tasks/render-3d.md`
(slice 1: the parts, the cameras, the length-versus-tail-arm finding), `docs/calibration/ranger-v2-1220.md`
§7.8 and §8 note 6 (the physics' 0.55 m tail arm against the published 0.947 m length).

## Specs

**S1 — The mesh reads as a Ranger V2, not as something shaped like a plane.**
> "La verdad es que valoro más que el avión se vea realmente como un avión. Por el momento se ve como un modelo que asimila un avión más no un avión real. Modelalo idéntico al real, no importa cual color sea porque originalmente son verde, amarillo o rojo."

Consequence: a rounded, tapered EPO fuselage with a cabin and glazing; a cowl with a spinner; a high
wing with dihedral, rounded tips and separate ailerons; plastic wing struts from the lower fuselage
to mid-span; a tailplane with a separate elevator; a rounded fin with a dorsal fillet and a separate
rudder; three pneumatic tyres with visible hubs; the sprung steerable nose leg; the two metal main
legs; the navigation lights; the two-blade propeller. Texture is out of the question — the repository
is text-only — so shape, proportion and flat colour carry it.

**S2 — Every published dimension still comes from the airframe JSON.**
> `src/data/aircraft/ranger-v2-1220.json`

Consequence: wingspan, overall length, wing area, horizontal tail span and area, vertical tail area,
propeller diameter, pitch and blade count, the three gear stations, the track, the wheel radius, the
CG position, the flown control throws and the control-surface chords are read through
`airframeDimensions`, never typed into the mesh. The shape ratios the data does not carry (taper,
thickness, dihedral, tip rounding, hub and tyre proportions) are declared constants *of* a published
dimension, the way slice 1 already declared them. A test moves a published value in a fixture and
demands the mesh follow.

**S3 — One airframe, one placement, one set of axes.**
> Body axes X forward, Y right, Z down (`src/core/units.ts`); the model is built once and its parts
> keep their identities and their placement relative to those axes.

Consequence: the flight, camera, ground-contact and shadow code is untouched; the wheels keep the
names the ground drawing uses (`mainLeft`, `mainRight`, `nose`) and stay on the contact geometry the
core derives, with the wheel radius from the JSON. The visible airframe stays on the **published**
0.947 m length while the physics keeps its estimated 0.55 m tail arm (see the compromise note in
L2), and the divergence is recorded in the code.

**S4 — The control surfaces and the propeller move with the pilot's own inputs.**
> "Modelalo idéntico al real" — a static model whose ailerons never move is not the aeroplane.

Consequence: ailerons, elevator and rudder deflect by the throws the core derives from
`control.maxDeflectionMm` and `controlSurfaceChordM` at the flown rates (`flownDeflectionRad`), the
nose wheel steers with the rudder through the core's own `steerAngle`, and the propeller already
spins with throttle. The per-frame path allocates nothing and reads no wall clock.

**S5 — Cost stays at the level the viewer already runs at.**
Merged or shared geometry where parts repeat, no per-frame geometry rebuild. What was measured and
what was deliberately not measured is stated in the log.

**S7 — The owner's photographs are the authority on shape, and they outrank the brochure text.**
> "The owner uploaded photographs of his real aircraft. **Read them before changing anything** — they are the authority now, and they contradict several shapes you built from the marketing text."

Consequence: the five files in `Reference/` (untracked, never committed, never build input — see
`.gitignore`) settle the planform, the tip and fin shapes, the strut arrangement, the gear rake and the
livery. Where a photograph and the marketing description disagree, the photograph wins. Where a
photograph and a *published dimension* disagree, the published dimension still wins, and the
disagreement is written down (see L2 and L6). The "RANGER" lettering and the fin's flag are images, so
they are absent by rule; the checkered tip markings are cut into geometry (S17), not carried as an image.

**S17 — The wingtip checker block runs from the leading edge to the aileron's hinge.**
Consequence: the block is not a chordwise fraction of the wing's chord. `wingTipCheckerGrid` puts its aft
boundary at `aileron.fixedChord / panelChordAt(wing, absZ)` — the hinge fraction the aileron's own
geometry is built from, so the stickers reach the hinge line and never cross onto the moving surface — and
runs it forward from `u = 0`, the leading edge itself. Its spanwise block stays `CHECKER_SPAN_TO_TIP_CHORD`
of the tip chord in `CHECKER_COLUMNS` columns, and the chordwise rows are derived from the block's real
proportions (`round(CHECKER_COLUMNS × fixedChord / span)`, never fewer than two) so the cells stay roughly
square instead of becoming slivers. Each cell is emitted as `CHECKER_CELL_STRIPS` chordwise quads in its
own colour, so the paint lies on the facets the loft actually draws at the nose instead of chording across
them.

**S16 — The glazing is the greenhouse's whole front face, and its frame rides that arc.**
Consequence: `canopyGeometry` lofts one pane over the greenhouse's own sections — `cabinSectionAt` over
`fuselageRingPoints`, the functions the cabin's volume is drawn from — at the stations
`windshieldStations` gives (`WINDSHIELD_BANDS + 1` of them, half a frame member inside the hood's edge and
the roof's front). At every station the arc runs from the sill (`cabin.sillY`) on one flank, over the crown
and both shoulder chamfers, to the sill on the other, standing `SECTION_PROUD_FACTOR` off the skin: the
whole sloped face is glass, the section's full width at every height, wrapping onto part of each flank. No
member of the frame is a flat strip at the half width: the A-pillar, the mullion, the rear post and the
sill trim are bands of that same arc standing `CANOPY_FRAME_PROUD_FACTOR`, and the header runs from the
pane's crown onto the roof's skin.

**S15 — The cabin's flat roof is one wing chord long.**
> "la cabina (sin rampas, cortando el trapecio para que sea un cuadrado) tiene como largo el tamaño del ala, o sea el ancho de la misma, no el largo. El ancho de las alas, es el largo que tiene la cabina sin contar las rampas."

Consequence: the roof — the trapezoid with both ramps cut off — measures exactly one wing chord front to
back, taken from the wing's own chord so the two cannot drift; its front is the wing's leading edge and its
rear the trailing edge, and the gentle rear ramp descends aft of the trailing edge.

**S14 — A rectangular wing, and no pedestal: the cabin's crown is the wing's top.**
> "El ala ya no es un rectángulo, lo cual debe de ser... además el ala está sobre un pequeño cuadrado o rectángulo, la altura máxima de la cabina debe de ser la altura máxima del ala también."

Consequence: the planform is one constant chord from root to tip (from the published area and span, with
the squared tips keeping only their small corner radius), and the saddle/pylon part is gone — the cabin
grows to the wing's highest point, so the wing fairings out of the cabin's roof and the two share one
crown.

**S13 — The wing's leading edge is the top of the front ramp.**
> "El borde de ataque del ala va donde termina la rampa frontal, o sea la que va detrás del morro."

Consequence: the wing's leading edge sits on the cabin's **roof's front station** (where the windshield's
rake ends), not on the cabin's rear edge, and the anchor is re-derived from there. The cabin stays under
the wing, its front at 0.25 L and its rear at 0.48 L, the rear ramp shallower than the front's, and the
saddle stands on the roof under the wing's leading edge.

**S12 — The layout is the photograph's fractions, not my estimates.**
> "revisa la foto de ranger lateral, ahí se puede apreciar que donde comienza la rampa de la cabina, está como a 1/4 de la longitud y acaba casi a la mitad del largo del avión, las llantas están un poco más delante y el frente del ala comienza justo donde acaba la rampa de la cabina, además, la rampa posterior del trapecio es menos pronunciada"

Consequence: the visible airframe is anchored on fractions of the published length — the cabin's ramp from
0.25 L to 0.48 L, the wing's leading edge on that 0.48 L station, the rear ramp shallower — with the wing's
published CG-to-leading-edge relationship intact. Where the fractions and the published stations disagree
(the tail arm, the nose-wheel arm), the disagreement is printed with numbers instead of being clamped.

**S11 — The wing meets the cabin, and the cabin is a trapezoid of the fuselage's own width.**
> "el ala no debe de ir montada tan atrás, debe de estar un poco más al medio, a la hora de que la cabina llegue hasta su tope de alto, el ala debe de juntarse con la cabina hasta arriba, además la cabina es básicamente un cubo negro de mal tamaño, el tamaño de ancho debe de ser junto al fuselaje y el alto proporcional al de las fotos. No es un cubo, es más bien un trapecio con un ángulo un poco más agresivo al frente, y hacia atrás es una curva un poco menos pronunciada"

Consequence: the wing's leading edge falls **inside the cabin's roof span** and the wing's chord spans the cabin,
so the two structures visibly join at the cabin's full height; the cabin's wall is the fuselage's wall; its
roof is shorter than its base, its front slope steeper than its rear's; and the dark is confined to the
glazing's panes, with the pillars, sill, roof rail and roof in the body colour.

**S10 — The cabin is a raised greenhouse the wing stands on, and every painted band is mirrored.**
> "La cabina no tiene nada de profundidad, está pegada directamente al fuselaje. Tiene que estar más alta que el fuselaje y tiene que juntarse con las alas. En este momento parece que el fuselaje simplemente tiene un sticker negro, también el ala izquierda tiene un sticker mal colocado"

Consequence: the cabin is a **closed volume** on the fuselage's deck — deck → raised cabin → saddle → wing, one
continuous stack — rising 0.35–0.45 of the cabin's depth, with the glazing in its own sides and a frame
around it. And every painted band is the mirror image of its counterpart on the other side, inside its
own surface's planform.

**S9 — The fuselage is a foam trainer's hull, not a tube.**
> "Sigues pintando sobre un misil con alas y llantas. Ese es el problema que tengo. El fuselaje no es la forma de un misil, el fuselaje debe de ser acorde al real"

Consequence: the fuselage's cross-sections are a **family of rounded rectangles** — slab sides that
are exactly flat, a flat belly under the cabin, a blunt cowl face with the spinner in its middle, a
bottom line that sweeps up toward the tail faster than the top line falls, and a tail cone that keeps
its flat sides to the end instead of converging to an apex. Every part that hangs off the hull sits on
that skin, and the glazing sits *in* the flat sides.

**S8 — The assembly reads as the real airframe: the wing on its own level, the cabin flush.**
> "El diseño tiene que quedar como si ya fuera el final, lo necesito bien detallado y con las proporciones adecuadas, la cabina queda al mismo nivel del fuselaje y las alas también. Ese diseño está mal, el ala es alta, como su modelo lo indica, para ello debe de haber un nivel extra y no todo pegado al fuselaje, lo hace ver mal. Haz el diseño EXACTAMENTE como es el original"

Consequence: the wing is carried on a **saddle fairing above the cabin roof**, with a step and a
shadow line between the two; the cabin's glazing is **flush in the roof** (no hump), so the wing is the
only step in the profile; and the detail reaches the level of a finished product render — tip checkers,
glazing frames and mullions, panel lines and joints, powerplant details, gear fittings, small external
hardware — as geometry in a text-only repository, merged to keep the draw calls sane.

**S6 — The claims are pinned by tests.**
`tests/render/airframe.test.ts` pins the part inventory, the data-driven dimensions, the axis
placement (nose at +X, left wing at −Y, fin up at −Z in body axes), the absence of image assets, and
the control-surface and propeller response. `tests/render/architecture.test.ts` stays untouched in
substance.

## Tasks

| ID | Task | Specs | Route | Commit |
|---|---|---|---|---|
| T1 | Feature document: the owner's request verbatim, the reference facts, the length-versus-tail-arm compromise | S1, S3 | worker | `—` |
| T2 | Geometry: rounded EPO fuselage with cowl and spinner, cabin glazing, high wing with dihedral, rounded tips and aileron notches, wing struts, tailplane, rounded fin with dorsal fillet, pneumatic tyres with hubs, sprung steerable nose leg, metal main legs, navigation lights | S1, S2 | worker | `—` |
| T3 | Airframe: assembly with hinged ailerons, elevator and rudder, the shared-geometry wheels, the nose-steer assembly and the per-frame response to `ControlInputs` | S1, S3, S4, S5 | worker | `—` |
| T4 | Tests: new `tests/render/airframe.test.ts` (inventory, data-driven dimensions, axes, no image assets, surface and propeller response) and the structural no-allocation guard | S2, S6 | worker | `—` |
| T4b | The browser's one line: `src/app/main.ts` hands `Viewer.render` the whole stick instead of the throttle, pinned by a call-site test (approved extension of the edit surfaces) | S4 | worker | `—` |
| T5 | Verification: `npx vitest run tests/render`, `npm test`, `npm run typecheck`, and the owner's eyes in the browser | S1, S6 | humano | `—` |
| T6 | Photograph correction: read the five reference photographs, re-shape the tips, the fin, the struts, the gear and the livery they contradict, and pin what is testable | S1, S2, S5, S7 | worker | `—` |
| T7 | The assembly and the finished detail: the wing on a saddle fairing above a flush cabin, the photographed proportions stated as ratios, and the detail pass (checkers, glazing frames, panel lines, powerplant, gear fittings, external hardware) with its batching | S1, S2, S5, S7, S8 | worker | `—` |
| T8 | The fuselage itself: a family of rounded rectangles with flat slab sides, a flat belly that sweeps up aft, a blunt cowl face and a tail cone in section, with every attached part re-seated on the new skin and the silhouette printed as a table | S1, S2, S5, S8, S9 | worker | `—` |
| T9 | The cabin as a volume: a closed greenhouse on the deck, the saddle and the wing standing on its roof, the glazing in its sides with its frame; and the mirrored bands on both wings, including the misplaced checker block on the left | S1, S2, S5, S10 | worker | `—` |
| T10 | The cabin's station and shape: the cabin moved aft under the wing's leading edge, its wall made the fuselage's wall, and its volume re-shaped into a trapezoid (a short roof, a steep front, a gentler rear) with the dark confined to the panes | S1, S2, S5, S10, S11 | worker | `—` |
| T11 | The fractions from `Reference/Lateral.jpg`: the cabin 0.25–0.48 L, the wing's leading edge on the cabin's rear, the rear ramp shallower, and the wheel/tail-arm inconsistencies printed with numbers | S1, S2, S10, S11, S12 | worker | `—` |
| T12 | The leading edge moved to the roof's front station, the anchor re-derived from it, and the glazing clipped to the front ramp | S1, S2, S12, S13 | worker | `—` |
| T13 | A rectangular wing and no pedestal: one constant chord from the published area and span, the saddle deleted, and the cabin's crown set to the wing's highest point | S1, S2, S13, S14 | worker | `—` |
| T14 | The cabin's flat roof is one wing chord: the roof's front on the leading edge, its rear on the trailing edge, the two slopes re-expressed as fractions of the chord, and the rear ramp ending where it lands | S1, S2, S14, S15 | worker | `—` |
| T15 | The section family from the builder's plan: the formers' rounded crown, slab sides and wide belly measured off `Reference/Hostettler_Cessna_150_merged.pdf` and applied as two radii (shoulder and belly), with the stripe and the door posts clamped to the slab the plan leaves | S1, S2, S9 | worker | `—` |
| T16 | The owner's ruling on the plan's three proportions, applied to the visible mesh: the hull 0.111 and its depth 0.101 of the published wingspan, and the visible chord 0.153 of it — with the divergence between the drawn wing and the published `wingArea` flagged in the code, the tests and the log | S1, S2, S7, S9, S14, S15 | worker | `—` |

Dependencies: T1 → T2 → … → T15 → T16. T5 is the owner's, because "looks like my aeroplane" is not a
test.

## Log

**L1** (the owner, verbatim, and the reason this slice exists):

> "La verdad es que valoro más que el avión se vea realmente como un avión. Por el momento se ve como un modelo que asimila un avión más no un avión real. Modelalo idéntico al real, no importa cual color sea porque originalmente son verde, amarillo o rojo."

The reference facts the model is held to, as given with the request:

- **Product identity**: FMS 1220 mm Ranger V2, EPO foam, "realistic, general-aviation inspired
  design", described by reviewers as closely resembling a Cessna 150/172. High wing, tricycle gear.
- **Airframe**: two-section fuselage joined under the cabin; two-piece main wing on a spar; high
  wing on plastic wing struts; engine cowl with spinner driving a 10x5 two-blade propeller; rounded
  cabin with a large windshield and side windows; conventional tail with a rounded fin and a
  dorsal fillet.
- **Landing gear**: CNC metal legs, oversized pneumatic rubber tyres (the JSON carries a 0.028 m
  wheel radius, the stock 2.2 in foam wheel) and a patented spring-cushioned steerable nose leg.
- **Lights**: preinstalled navigation lights, red on the left wingtip, green on the right, white on
  the tail.
- **Livery**: one of the three original schemes, yellow with white and black accents (the owner
  left the choice open; the other two originals are green and red).
- **Published dimensions**: wingspan 1.22 m, overall length 0.947 m, wing area 0.254 m², horizontal
  tail span 0.42 m and area 0.036 m², vertical tail area 0.022 m², propeller 0.254 m diameter with
  0.127 m pitch and two blades, CG 0.055 m from the leading edge — all of them already in
  `src/data/aircraft/ranger-v2-1220.json` and not re-hardcoded.

**L2** (the longitudinal compromise, restated because this slice changes the shapes it touches).
The published overall length is 0.947 m and the published nose-wheel station is 0.456 m ahead of the
CG, so the tail tip is 0.491 m behind the CG, while `tailGeometry.horizontalTailMomentArm` is 0.55 m
and the tailplane's root chord is 0.107 m. Slice 1 measured the sum at 1.113 m — 0.166 m over the
published length — and obeyed the published length, because the extents are a fact and the arm is an
estimate (`odd/tasks/render-3d.md`, finding; `docs/calibration/ranger-v2-1220.md` §8 note 6). This
slice keeps that decision: the *visible* airframe is 0.947 m long and the visual tail arm stays about
0.35 m, while the physics keeps using 0.55 m. Nothing in this feature leans on the renderer to
correct the model; the compromise is a code comment in `src/render/geometry.ts` and a finding for the
owner's tape measure.

**L3** (T2–T4 implemented; the commits are the parent's, so the rows stay at `—`).

What the model is now, part by part. Geometry in `src/render/geometry.ts`, assembly and the
per-frame path in `src/render/airframe.ts`; the browser's seam in `src/render/viewer.ts`.

| part | how it is built | where the shapes come from |
|---|---|---|
| fuselage | a lofted superellipse body (24 sides, exponent 2.6) over a 12-station profile: spinner cone, fat round cowl, cabin at full section, tail cone that still has height under the fin | length, width and height from the JSON; the profile is a declared shape *of* them |
| cabin glazing | the wraparound greenhouse of a Cessna-shaped cabin: a raised band lofted from the fuselage's own section, raked windshield, waist on the fuselage side | `cgFromLeadingEdge`, mean chord, fuselage width/height |
| wing | two halves lofted through true NACA sections, linear taper then an elliptical rounded tip, dihedral as a shear so the projected span is exactly the published wingspan, and a notch cut for each aileron | wingspan, wing area, taper and tip rounding declared |
| ailerons | the aft slice outboard of the data's `aileronSpanFraction`, hinged on a straight line, on their own pivots | `aileronSpanFraction`, `controlSurfaceChordM.aileron` |
| wing struts | two flat plastic V-braces, lower fuselage to 55 % semi-span, merged into one mesh | wing geometry, fuselage size |
| tailplane | the same lofted panel, flat, its root trailing edge at the published tail tip, notched for the elevator | horizontal tail span and area |
| elevator | one part across the tail, straight hinge, chord from the data chord at the root and tapering with the panel | `controlSurfaceChordM.elevator` |
| fin | a bevelled plate with a rounded tip and a dorsal fillet that runs forward along the fuselage top; its trailing edge *is* the rudder's hinge | vertical tail area, tailplane span |
| rudder | a bevelled plate on a **raked** hinge, so a tapered rudder keeps a straight trailing edge; the hinge frame makes the deflection a rotation about that line | `controlSurfaceChordM.rudder`, clamped at 45 % |
| tyres | a revolved pneumatic profile with rounded shoulders and the published radius on the tread | `gear.wheelRadius`, `axleHeightBelowCg` |
| hubs | a cylinder through the tyre, a child of it, so a rolling tyre cannot leave its hub behind | wheel radius and width |
| main gear | two flat CNC legs plus the axle stub that shows through each hub, merged into one mesh | the three gear stations, the track |
| nose leg | shaft, a visible **five-ring coil spring**, a fork straddling the tyre, and the axle — its own part, inside a steering assembly on the pedal | wheel radius, axle height, steering limit |
| navigation lights | three small emissive lenses, one shared geometry, red left, green right, white on the fin's trailing edge | tips of the published wingspan, fin top |
| propeller | two tapered, twisted blades and a hub, the incidence from the published pitch | diameter, pitch, blade count |
| livery | yellow with white and black accents: yellow airframe, white trim surfaces, black struts and propeller, white hubs, dark smoke glazing | flat `MeshStandardMaterial`, one colour each |

Decisions worth arguing with, all of them recorded next to the code:

- **The hinge is straight, the chord is clamped.** A control surface is one rigid part, so its hinge
  has to be a straight line: the aileron and the elevator are therefore hinged at the chord the data
  gives at the surface's *inner* end and taper outboard with the panel. The data's
  `controlSurfaceChordM` was estimated for the core's `asin(throw / chord)`, and used verbatim it
  would make the elevator 70 % of the stabiliser and the rudder 67 % of the fin, so the geometric
  share is clamped at `CONTROL_SURFACE_CHORD_MAX_FRACTION = 0.45`. The *deflection angles* are still
  the core's own `flownDeflectionRad`, untouched.
- **Dihedral is a shear, not a rotation.** The data publishes a wingspan and no dihedral angle; a
  rotation would shrink the model's projected span to `wingspan * cos(2°)` and break both this
  slice's and slice 1's span measurements. Each station rises by `tan(angle) * |z|` and keeps its z.
- **The fin's root now sits on the tail cone.** Slice 1 put it at `fuselageHeight / 2`, which is why
  the tail looked bolted to a stick; the fin's bottom edge is the fuselage top at the aft end, so the
  part below the tail cone's surface is buried instead of hanging in the air. The rudder's hinge is
  raked (`finTrailingEdgeAt` + the surface share), which is what keeps a tapered rudder from
  vanishing at the tip.
- **The tip rounding cuts the corner.** The first version put the corner arc's centre outside the
  plate, which grew the fin 24 mm forward of its own leading edge; the arc's centre is inside the
  material and its radius is bounded by the *fixed* chord, not the whole chord.

**L4** (the browser's one line, and the test that holds it). The model's `update` takes the core's
own `ControlInputs`, and `Viewer.render` accepts either that object or a bare throttle for a caller
that has nothing but a lever. Slice 1's `src/app/main.ts` passed the throttle, which is why a model
with moving surfaces would still have hung still ailerons in the browser; the owner approved the one
addition to this slice's edit surfaces and the call site now hands the whole stick over:

```ts
viewer.render(
  flight.state,
  Math.min(Math.max(elapsed, 0), MAX_FRAME_SECONDS),
  flight.controls,          // was: flight.controls.throttle
);
```

That is the only change in `src/app/main.ts`, and its comment above the call is still true: real time
drives only the propeller and the wheels, the stick is not time-driven. A test cannot mount the
viewer in Node — `WebGLRenderer` needs a canvas and a context — so the wiring is pinned at the call
site instead, the way `tests/render/architecture.test.ts` pins the two import boundaries:
`tests/render/airframe.test.ts` › "the browser hands the renderer the whole stick" reads
`src/app/main.ts` and fails if the third argument is anything but `flight.controls` (a field of it,
`flight.controls.throttle`, is red). The fallback to a bare throttle stays available in `render`,
because a caller with only a lever should not have to invent a stick — but the browser cannot drift
back to it silently. Observed red before the change (`expected '…flight.controls.throttle…' to match
/flight\.controls\s*[,)]/`), green after, 20/20 in that file.

**L5 — what was measured, what was not, and what the owner should look at.**

- **Test-first, observed.** The new `tests/render/airframe.test.ts` was written before the geometry:
  `npx vitest run tests/render/airframe.test.ts` failed 12 of its 19 tests with the failures that
  name the missing parts, e.g. `AssertionError: aileronLeft is missing: expected undefined to be
  defined`, `TypeError: Cannot read properties of undefined (reading 'mainGear')`,
  `expected 0.02800000000000001 to be close to -0.105` (the old wheel box against the axle), and
  `expected -1 to be greater than 0` for the per-frame-allocation guard's marker. Green after the
  implementation: 19/19.
- **Preserved.** `tests/render/geometry.test.ts` — the file this slice's geometry rework touches
  most and may not edit — went red four times during the work (`fin` 0.2117 vs 0.21 from a bevel that
  widens the silhouette, the gear's axle stub 0.1330 vs the track's 0.128 tolerance, the canopy no
  longer proud of the fuselage, and a 0.2050 track on the wider-track fixture) and was made green by
  fixing the *geometry*, not the test: `bevelOffset` compensates the bevel, the stub's overshoot is
  bounded, the glazing is proud in height as well as width. All 18 of its tests pass untouched.
- **The full suite and the types.** `npx vitest run tests/render` → 9 files, **105 tests passed**;
  `npm test` → 32 files, **382 tests passed**; `npm run typecheck` → clean. Nothing under `src/core`,
  `src/app`, `src/data` or `tools/` was touched, so the physics differential is zero.
- **Cost (S5), measured in Node on this host, CPU time.** One `buildAirframe` = 32.6 ms at startup,
  **23 meshes / 23 draw calls and ~3 550 triangles** for the whole aircraft, and `update` at
  **0.53 µs of CPU per frame** over 200 000 frames (0.003 % of a 60 fps budget). Not measured: GPU
  time and fill rate, because this host has no browser; the scene's own cost (fog, 4 km floor,
  shadow map) is unchanged from slice 1. Repeated parts share one geometry rather than being copied
  (three tyres, three hubs, three lenses) and the two main legs and the two struts are one merged
  mesh each; nothing is rebuilt per frame.
- **The visual reading is not tested, and cannot be.** What was checked structurally is the
  assembled silhouette: the group was projected to ASCII in side, plan and front views (the technique
  slice 1 used), which caught the canopy band built on the wrong arc, the strut framed 9 mm-thick
  across the airflow, and the fin's spur ahead of its leading edge — all three fixed. Whether it now
  *looks like a Ranger* is T5, and it is the owner's call in the browser.
- **Deliberately left out.** The two-section fuselage's moulding seam under the cabin (a part line
  invisible at this size); a spinner that spins separately from the cowl; glazing frames, panel
  lines, decals and tyre tread (all of them textures or sub-millimetre relief); the exhaust, the
  motor inside the cowl and the hatch; and any surface detail on the fin beyond the dorsal fillet.
  Nothing was sketched with an image, an `SVG`, a canvas or a data URL — the repository stays
  text-only, and `tests/render/airframe.test.ts` fails if a texture ever appears.
- **What the owner should look at first, in the browser.** The chase camera on the strip: the
  rounded cowl with its spinner and the two-blade propeller, the wing with visible dihedral and
  rounded tips sitting on its struts, and the fin with its dorsal fillet — those three are what make
  the silhouette his Ranger. Then the side camera on a landing roll: the sprung nose leg, the three
  pneumatic tyres with their white hubs, and the navigation lights. Last, the cockpit camera, which
  sits where it always did: the cabin's glazing is built around the pilot's station, not around it.

**L6** (T6: the photographs arrived, and they outrank the brochure). Five untracked reference files in
`Reference/` — capital R — were read before anything was changed. They are evidence, not build input:
`.gitignore` now spells the pattern `[Rr]eference/` (the one change to that file; it keeps its comment)
so that a `git add -A` cannot commit the owner's photographs or the `*:Zone.Identifier` Windows stubs
beside them. Verified with `git check-ignore -v`, which reports
`.gitignore:27:[Rr]eference/	Reference/Lateral.jpg` (and the other three paths), and pinned by a test in
`tests/render/architecture.test.ts` that translates the pattern and matches the real paths, including
the stubs. *Surface note: `.gitignore` was granted in the task body but not listed under "Allowed edit
surfaces"; I made the one change the body asks for and am flagging the inconsistency.*

| photograph | size | what it settles |
|---|---|---|
| `Tres cuartos lateral.jpg` | 447×447 | the cleanest full view: **squared wingtips** with a straight leading edge and a mild taper; a **swept** fin leading edge with a flat top and small dorsal fillet; a dark canopy frame with a roof band; a pair of struts a side; the main legs raking forward and outward; light hubs; the blue accent stripe under the yellow |
| `Tres cuartos - superior.jpg` | 480×360 | the planform: **the wing's upper surface is red**, squared tips, the aileron hinge line visible over roughly the outer half, the tailplane squared with red over white and a visible elevator hinge |
| `Lateral.jpg` | 596×335 | the red scheme in the air, in profile: red upper cowl/fuselage/fin, white below, the dark blue side stripe, a black propeller with white tips, a light spinner, the canopy's dark frame and roof band, the nose leg raked forward |
| `Morro.jpg` | 335×597 | the nose: the red upper cowl over white, the striping at the nose, the dark windshield with its frame, the light spinner in front of the black propeller, the long light nose leg |
| `Tren de aterrizaje-Vista inferior.jpg` | 275×183 | the underside: pale wing undersides with checkered tip markings, the main legs going down and out, thin, the wheels' dark tyres from below |

**Shape corrections, part by part, against those pixels.**

- **Wingtips: elliptically rounded → squared with a corner radius.** This was the largest silhouette
  error. `panelPlanformAt` tapers linearly to the published tip chord and then rounds only the *corner*
  (leading edge aft, trailing edge forward along an arc of `TIP_CORNER_TO_TIP_CHORD = 0.22` of the tip
  chord). The chord at the very tip is 56 % of the tip chord; the ellipse left 12 %, and 60 % at 98 % of
  the semi-span against 88 % now. The tailplane gets the same treatment.
- **Fin: vertical leading edge → swept, with a vertical trailing edge.** `finLeadingEdgeAt` sweeps aft by
  exactly the chord the tip loses, which makes `finTrailingEdgeAt` — and so the rudder's hinge — a
  straight vertical line at the published tail tip, the way the photographs show it. The dorsal fillet
  shrank to a run of 0.45 root chords and a rise of 0.05 fin heights.
- **Struts: one brace → a pair per side that meets the wing as a slim V.** `AirframeDimensions.struts`
  now carries four struts: two roots fore and aft (`0.18` root chords apart, on the lower fuselage) and
  one shared point under the wing at 55 % of the semi-span. Near-vertical is a statement about the *side*
  view; from the front each brace is a shallow diagonal because mid-span is 0.30 m out from a 0.04 m
  fuselage.
- **Gear: vertical legs → legs raked forward and outward.** The attachments moved aft of their axles
  (`0.22` root chords for the mains, `0.17` for the nose leg) while the axles stayed on the core's own
  contact stations, and the nose leg's coil spring rides the raked shaft with the rings stepping forward as
  they descend.
- **Livery: yellow with black accents → the red original, painted per vertex.** `LIVERY` in
  `geometry.ts` owns the palette: red above the belt line, white below, a light spinner, a navy stripe
  rib along the belt on both sides, a dark canopy with a dark frame and roof band, a black propeller with
  white tips, black tyres on light hubs. Two-tone surfaces are *vertex colours* (flat materials, no
  texture), which is the only honest way to paint a boundary in a text-only repository.

**Proportion decisions the published dimensions do not settle.** Every one is a declared ratio of a
published dimension, in `geometry.ts` next to its constant: the tip corner `0.22` of the tip chord; the
struts at `0.55` of the semi-span with roots `0.18` root chords apart; the main-leg rake `0.22` and the
nose-leg rake `0.17` root chords; the dorsal fillet `0.45` root chords long and `0.05` fin heights proud;
the wheel hub `0.55` of the tyre radius. Where the photographs agreed with the published data, nothing
moved: the wing's leading edge already sat 49 % of the length behind the spinner, the wheelbase already
read as 58 % of the length and the track as 21 % of the span, and all three match the side and underside
views.

**The conflict the photographs sharpen (L2, restated).** The published overall length is 0.947 m; the
published nose-wheel station (0.456 m ahead of the CG) plus the estimated tail arm (0.55 m) plus the
tailplane's root chord (0.107 m) still sum to 1.113 m — 0.166 m more aeroplane than the manual sells. The
photographs show a *long* rear fuselage: the fin sits well aft, and the visible tail arm in
`Tres cuartos lateral.jpg` is a good deal longer than the 0.35 m the published length can house. So the
short visible tail arm is most likely this model's compression of a real airframe, not the aeroplane's
proportions, and the published length is the suspect number. Nothing was shortened and no station moved:
the visible airframe stays on 0.947 m, the physics keeps its 0.55 m arm, and **the owner's tape measure
settles it** — CG to the tailplane's quarter chord, and CG to the nose-wheel axle.

**Where I was unsure, and what I chose.** Three, in the order they matter:

1. **The wing's upper surface colour.** `Tres cuartos - superior.jpg` shows the near wing red on top;
   the far wing reads pale, which I take to be its underside (the model is held with that wing tilted
   toward the camera). `Lateral.jpg` in flight reads pale from a low camera. I chose **red on top, white
   underneath**, as a two-tone: it satisfies both readings, and it is what a trainer with an orientation
   scheme would do. A single-tone white wing would look wrong from above, a single-tone red one wrong
   from below.
2. **Whether the strut pair is real.** The photographs are small and the braces are thin; in the
   underside view I can make out two lines per side converging on the wing, and the brief says a pair,
   so a pair it is — a slim V with roots 44 mm apart. A single strut per side is a defensible reading of
   the three-quarter shot too. If it is one, `AirframeDimensions.struts` is the one place to cut.
3. **The gear legs' colour and the rake's direction.** `Lateral.jpg` and `Morro.jpg` show *light*
   legs (white or pale metal), while the underside shot against the sky reads dark — a silhouette.
   I kept the light metal, because two of the three photographs that show the legs with their paint
   visible say light, and the brief's "dark" is the silhouette reading. The forward rake is from the
   brief and matches the side view's slope; the outward splay is geometry, not choice.

**Deliberately still absent.** The "RANGER" lettering, the checkered tip markings, the fin's flag and the
nose roundel are images. The aileron bay is drawn at the data's `aileronSpanFraction` (the core's
estimated 35 % of the semi-span), while `Tres cuartos - superior.jpg` suggests the real bay starts nearer
half-span: the mesh follows the data the physics reads, and the difference is recorded here as a finding
rather than resolved by giving the renderer a second number.

**Measured.**
- Test-first, observed red: the new photograph tests failed 6 of 26 in
  `tests/render/airframe.test.ts` with `fuselageStripe is missing: expected undefined to be defined`,
  `expected 0.02057473481195757 to be greater than 0.08572806171648989` (the tip chord: the ellipse's
  12 % against the squared tip's floor), `(0, finLeadingEdgeAt) is not a function`,
  `Cannot read properties of undefined (reading 'length')` (`dimensions.struts`),
  `expected -0.09322222239441341 to be less than -0.094` (an unraked leg) and
  `expected 0.8713671191959567 to be greater than 1.5813453770907469` (a yellow fin where the photograph
  has a red one). Green after the corrections: 26/26.
- The `.gitignore` guard observed red as
  `Reference/Lateral.jpg is not matched by reference/: expected false to be true`, green after the
  pattern change; `tests/render/architecture.test.ts` is 4/4.
- `tests/render/geometry.test.ts` — the file this slice may not edit and which measures every published
  dimension — passes untouched (18/18), so the squared tips, the swept fin and the raked gear kept the
  published span, tail span, fin height, wheel radius, track and overall length exactly.
- `npx vitest run tests/render`: 9 files, **113 tests passed**. `npm test`: 32 files, **390 tests
  passed**. `npm run typecheck`: clean. No commit, no push, no build, no `dist/` write, and the dev
  server on 127.0.0.1:5173 was never started, stopped or restarted; it serves the changed
  `src/app/main.ts` and `src/render/*` modules with 200.
- Cost unchanged in kind, measured on this host in CPU time: one `buildAirframe` = 27.0 ms at startup,
  **26 meshes / 26 draw calls and ~3 765 triangles** for the whole aircraft, and `update` at
  **0.43 µs of CPU per frame** over 200 000 frames. The per-frame path still allocates nothing (the
  guard is unchanged and green).

**L7** (T7: the owner's verdict on the assembly, verbatim):

> "El diseño tiene que quedar como si ya fuera el final, lo necesito bien detallado y con las proporciones adecuadas, la cabina queda al mismo nivel del fuselaje y las alas también. Ese diseño está mal, el ala es alta, como su modelo lo indica, para ello debe de haber un nivel extra y no todo pegado al fuselaje, lo hace ver mal. Haz el diseño EXACTAMENTE como es el original"

He rejected the *assembly*, not the parts. Read again before touching anything:
`Reference/Tres cuartos lateral.jpg` (447×447, the yellow scheme, three-quarter on white) settles the
step — the wing is carried on a saddle fairing above the cabin, with a shadow line under it, and the
canopy is flush in the roof; `Reference/Tren de aterrizaje-Vista inferior.jpg` (275×183, in flight from
below) shows the wing's pale underside raised off the fuselage with its struts and the checker blocks at
both tips.

**The correction that matters: the wing now has its own level.** `wing.midPlaneY` used to sit at the
fuselage's top line, so the wing's underside was buried in the roof and the airframe read as a slab with
a wing glued on. It now sits on a lofted saddle fairing — `WING_SADDLE_HEIGHT_TO_FUSELAGE_HEIGHT = 0.22`
of the cabin's depth, **25.2 mm** of visible step — that grows out of the roof with a rounded-rectangle
planform and carries the wing clear of the fuselage. The struts, their fittings and the wingtip lights
follow the new height because they are derived from `panelUndersideY`. A test measures the step and
requires it to be more than a tenth of the cabin's depth. The cabin, meanwhile, is **flush**: the glazing
stands `SECTION_PROUD_FACTOR` off the greenhouse's own section — scaled about that section's centre, so it
neither humps the roof nor z-fights with it (S16) — and the wing's saddle is the only step left in the
profile.

**The proportions, as measured — stated so the next round has numbers.** Measured with no image tooling
on this host (no PIL, no ImageMagick, no ffmpeg): the photographs were read by eye at the sizes
annotated above, so the photo column is ±10 %, and the model column is exact, being derived from the
data file.

| ratio | photograph | model | where the model's number comes from |
|---|---|---|---|
| cabin depth / overall length | ≈0.13 | **0.121** | data: mean chord × `FUSELAGE_HEIGHT_TO_WING_CHORD` (0.55) / length |
| wing root chord / length | ≈0.25 | **0.259** | published wing area and span, `WING_TAPER_RATIO` |
| wing leading edge behind the spinner / length | ≈0.45–0.50 | **0.490** | published `cgFromLeadingEdge` and length |
| tailplane span / wing span | ≈0.34 | **0.344** | both published |
| fin's visible height / cabin depth | ≈1.6–1.8 | **1.66** | published vertical tail area and tailplane span |
| nose leg's visible length / a main leg's | ≈1.3–1.6 | **1.63** | the gear stations and axle height over the fuselage's own top at each station |
| glazing height / cabin depth | ≈0.4 | **0.36** | the fuselage's top down to the glazing's waist |
| wing's step above the roof / cabin depth | ≈0.2–0.25 | **0.22** | new declared ratio (S8's headline) |
| fuselage width / depth | ≈0.9–1.0 | **0.93** | **changed**: `FUSELAGE_WIDTH_TO_PROP_DIAMETER` 0.35 → 0.42, because the front view shows a cabin nearly as wide as it is deep |

The published dimensions were not touched: where the photograph disagreed the published number won and
the difference is recorded in the table (the cabin's depth is the model's shallow end, and the root chord
is slightly larger than the eye reads, both because the wing's area and the length are facts).

**What was added, and against which photograph.**

- **Wing saddle fairing** (`wingPylon`) — the step. `Tres cuartos lateral.jpg`, front and side views.
- **Flush cabin and its frame** — the glazing stands `SECTION_PROUD_FACTOR` proud of the greenhouse's own
  section, and the windshield header, the mullion between the side windows, the front and rear posts and
  the sill trim ride that same arc at `CANOPY_FRAME_PROUD_FACTOR`: S16 restates what the pane and its frame
  became once the free camera showed the glass reading as a small rectangle. `Morro.jpg`,
  `Tres cuartos lateral.jpg`.
- **Wingtip checkers** (`wingTipCheckers`) — flat cells on both surfaces of both tips, black and white by
  *vertex colour*: geometry, never a texture. Where the block stops is S17: from the leading edge to the
  aileron's hinge, derived, in the rows the block's own proportions give.
  `Tres cuartos - superior.jpg`, `Tren de aterrizaje-Vista inferior.jpg`.
- **Panel lines and joints** (`panelLines`) — the two-section fuselage's seam and the cowl's panel line
  as collars round the hull, a door post fore and aft on each side, the aileron's and the elevator's
  hinge ribbons on both faces, and the rudder's hinge bar down the fin's trailing edge.
- **Powerplant and external hardware** (`externalHardware`) — the spinner's backplate, the cowl's
  cooling intake, the exhaust stub, a pitot under the wing, the antenna on the cabin roof, and a fairing
  behind each navigation lens. `Morro.jpg` shows the spinner's plate and the intake; the underside shot
  shows the pitot.
- **Gear and strut fittings**, merged into the meshes that already existed: collars at each leg's ends
  and round each axle, the tyre's sidewall beads (removed since — they stood across the wheel rather
  than in its sidewall: **L26**), five hub bolts on both hub faces, the nose leg's
  steering arm, and a shoe at both ends of every strut.
- **A wider cabin** (0.42 of the propeller diameter rather than 0.35), from the front view.

**Deliberately left out, and why.** The "RANGER" lettering, the fin's flag and the nose roundel are
images and the repository stays text-only, so the *stripe* and the checker block carry the scheme and
the lettering is absent (S7's rule, restated in every round). The cockpit's interior is not modelled —
no camera inside the model sees it. A door *sill* band was left out on purpose: it would sit exactly on
the navy stripe and read as a second stripe, and the two door posts already read as the door. The
clevis and pushrod covers under the wing are not in any photograph at a readable size.

**Batching decisions (S5).** The detail pass took the model from 26 to **30 meshes / 30 draw calls** and
from ~3 765 to **~9 050 triangles** (one `buildAirframe` = 35.1 ms at startup; the per-frame path is
still allocation-free at **0.45 µs of CPU per frame** over 200 000 frames). The decisions that kept the
count there: every piece of external hardware is **one mesh with per-vertex colours** rather than six
draw calls (dark for the aerodynamic bits, light metal for the plate and the fairings); all the gear and
strut fittings are merged into the gear, tyre, hub and strut meshes that already existed; the checkers
are one mesh for four blocks; the panel lines are one mesh for ten bands.

**Where I had to choose.** Three, again in the order they matter:
1. **How big the step is.** The photograph reads as a fifth to a quarter of the cabin's depth; I took
   the smaller end (0.22, 25 mm) so the wing reads as carried, not as a biplane's upper surface.
2. **"Flush" against z-fighting.** Exactly flush would make the glazing coplanar with the cabin's skin,
   so it stands `SECTION_PROUD_FACTOR` off the greenhouse's own section instead — sub-millimetre at the
   crown and under a millimetre on the flanks, and therefore flush to the eye (S16), with the assembly
   test keeping the pane's head below the crown.
3. **Where the checker block stops.** The underside shot suggests it runs to the tip's edge and wraps
   the leading edge, and that is where it runs now: from the leading edge aft to the aileron's hinge,
   which the data file's own aileron chord places (`wingTipCheckerGrid`, S17).
   `CHECKER_SPAN_TO_TIP_CHORD` still keeps the spanwise block short of the tip's rounded corner, so no
   cell folds over the edge.

**Measured, this round.** Test-first: seven new assembly and detail tests were written before the
geometry and failed with, among others,
`wingPylon is missing: expected undefined to be defined`,
`expected -0.011711154133081436 to be greater than 0.01145081967213115` (the wing's underside 11.7 mm
*below* the cabin roof — the slab he rejected), `expected 0.0011450834572315216 to be less than
0.001145081967213115` (the canopy's 1.1 mm hump), `Cannot read properties of undefined (reading 'baseY')`,
`expected 0.5156991481781006 to be less than -0.4575` (checkers on one wing only), and
`expected -0.43413999676704407 to be greater than -0.3788` (a lens fairing poking past the tail tip).
Green: `tests/render/airframe.test.ts` **35/35**. `npx vitest run tests/render`: 9 files, **122 tests
passed**. `npm test`: 32 files, **399 tests passed**. `npm run typecheck`: clean. The uneditable
`tests/render/geometry.test.ts` still passes 18/18 — the raised wing, the wider cabin and the detail
pass left every published measurement where it was. No build, no `dist/` write, no commit, no push; the
dev server on 127.0.0.1:5173 was never started, stopped or restarted.

**L8** (T8: the owner rejects the fuselage itself, verbatim):

> "Sigues pintando sobre un misil con alas y llantas. Ese es el problema que tengo. El fuselaje no es la forma de un misil, el fuselaje debe de ser acorde al real"

He is right, and the diagnosis is exact: the hull was one superellipse tube whose sections shrank
smoothly to a point — a missile body with a wing bolted on. A foam trainer's fuselage is a **shallow box
with slab sides**, and no amount of detail on top of a tube fixes that. Re-read before changing
anything: `Tres cuartos lateral.jpg` (the cabin's near-vertical side and flat roof, the blunt cowl face,
the belly rising into the tail), `Morro.jpg` (the cowl's face with the spinner in the middle of it, the
cheeks nearly flat), `Lateral.jpg` and `Tren de aterrizaje-Vista inferior.jpg` (the belly line and the
flat underside).

**The new section family.** `FUSELAGE_STATIONS` is now a table of **rounded rectangles**: at each
station a half width, a top line, a bottom line and a corner radius, all as fractions of the published
width and height, so the family still scales with the data file. `fuselageRingPoints` samples each
section with 24 points — **three on each flat run and three on each corner radius**, in a fixed order
(right slab 0-2, bottom-right corner 3-5, belly 6-8, bottom-left 9-11, left slab 12-14, top-left 15-17,
roof 18-20, top-right 21-23) — so a slab side is a straight vertical run of samples that no amount of
sampling can round, and every painted band addresses the surface through that order. The hull is one
`loftClosed` through the table, closed at the spinner's rounded tip and at the tail.

The shapes it encodes, station by station: a small ring at the spinner's base (t = 0.067) and the cowl's
**blunt forward face** one step out at t = 0.072 — that step is the flat annular face the spinner sits
in the middle of, and it is why the nose no longer tapers; a cowl at nearly full width by t = 0.12; the
cabin at its full section from 0.36 to 0.62 with the **belly flat**; then a tail cone that rises off the
belly while the top line gives up much less; and a tail end that is still a **67 mm-wide** rounded rectangle at 90 %
of the length and a **28 mm** one at the tail tip, not an apex.

**The silhouette, station by station, every 5 % of the published length.** `y` is up, `x` forward from
the CG, `L` the published 0.947 m; positive `bottom` values would be above the CG (there are none).

| t | x (m) | top y (m) | bottom y (m) | depth (m) | top/L | bottom/L | depth/L | width (m) | width/L |
|---|---|---|---|---|---|---|---|---|---|
| 0.00 | 0.5195 | 0.0011 | -0.0011 | 0.0023 | 0.0012 | -0.0012 | 0.0024 | 0.0021 | 0.0023 |
| 0.05 | 0.4722 | 0.0128 | -0.0128 | 0.0256 | 0.0135 | -0.0135 | 0.0271 | 0.0281 | 0.0297 |
| 0.10 | 0.4248 | 0.0469 | -0.0469 | 0.0937 | 0.0495 | -0.0495 | 0.0990 | 0.0982 | 0.1037 |
| 0.15 | 0.3775 | 0.0510 | -0.0510 | 0.1019 | 0.0538 | -0.0538 | 0.1076 | 0.1035 | 0.1093 |
| 0.20 | 0.3301 | 0.0534 | -0.0532 | 0.1066 | 0.0564 | -0.0562 | 0.1126 | 0.1059 | 0.1118 |
| 0.25 | 0.2828 | 0.0552 | -0.0547 | 0.1099 | 0.0583 | -0.0577 | 0.1160 | 0.1065 | 0.1125 |
| 0.30 | 0.2354 | 0.0562 | -0.0559 | 0.1121 | 0.0594 | -0.0590 | 0.1184 | 0.1067 | 0.1127 |
| 0.35 | 0.1881 | 0.0571 | -0.0570 | 0.1141 | 0.0603 | -0.0602 | 0.1205 | 0.1067 | 0.1127 |
| 0.40 | 0.1407 | 0.0573 | -0.0573 | 0.1145 | 0.0605 | -0.0605 | 0.1209 | 0.1067 | 0.1127 |
| 0.45 | 0.0934 | 0.0573 | -0.0573 | 0.1145 | 0.0605 | -0.0605 | 0.1209 | 0.1067 | 0.1127 |
| 0.50 | 0.0460 | 0.0573 | -0.0573 | 0.1145 | 0.0605 | -0.0605 | 0.1209 | 0.1067 | 0.1127 |
| 0.55 | -0.0013 | 0.0573 | -0.0570 | 0.1143 | 0.0605 | -0.0602 | 0.1207 | 0.1067 | 0.1127 |
| 0.60 | -0.0487 | 0.0573 | -0.0568 | 0.1140 | 0.0605 | -0.0600 | 0.1204 | 0.1067 | 0.1127 |
| 0.65 | -0.0960 | 0.0569 | -0.0551 | 0.1120 | 0.0601 | -0.0582 | 0.1183 | 0.1057 | 0.1116 |
| 0.70 | -0.1434 | 0.0563 | -0.0526 | 0.1089 | 0.0595 | -0.0555 | 0.1150 | 0.1041 | 0.1099 |
| 0.75 | -0.1907 | 0.0555 | -0.0485 | 0.1040 | 0.0586 | -0.0512 | 0.1098 | 0.0999 | 0.1055 |
| 0.80 | -0.2381 | 0.0544 | -0.0435 | 0.0979 | 0.0574 | -0.0459 | 0.1034 | 0.0939 | 0.0991 |
| 0.85 | -0.2854 | 0.0519 | -0.0364 | 0.0882 | 0.0548 | -0.0384 | 0.0932 | 0.0819 | 0.0865 |
| 0.90 | -0.3328 | 0.0484 | -0.0288 | 0.0772 | 0.0511 | -0.0304 | 0.0815 | 0.0668 | 0.0705 |
| 0.95 | -0.3801 | 0.0435 | -0.0206 | 0.0641 | 0.0459 | -0.0218 | 0.0677 | 0.0469 | 0.0496 |
| 1.00 | -0.4275 | 0.0378 | -0.0137 | 0.0515 | 0.0399 | -0.0145 | 0.0544 | 0.0277 | 0.0293 |

Read three things off it: the cabin's depth is **0.1145 m = 0.121 L** against a width of 0.1067 m, so it
is deeper than it is wide; the belly rises from **-0.0605 L at mid-cabin to -0.0145 L at the tail** while
the top only falls from 0.0605 L to 0.0399 L — a box with a rising tail cone, not a cone with a point;
and the section's depth at t = 0.9 is still 0.0815 L, so the tail cone keeps a section instead of
vanishing. The mesh measures what the table says: at t = 0.5 the hull's own vertices give
top 0.0573 / bottom -0.0573 / half width 0.0533 (table: 0.0573 / -0.0573 / 0.0533), and at t = 1.0
0.0378 / -0.0137 / 0.0139 (table: 0.0378 / -0.0137 / 0.0139).

**What changed, part by part, because every attached part has to follow the new skin.**

- **The glazing now sits in the flat sides.** Its lower edge is a point on the slab at
  `CANOPY_SILL_FRACTION = 0.62` of the slab's height above the belt, the pane runs up the slab, round
  the shoulder and across the flat roof, where the roof band caps it. A test requires the canopy's
  lowest vertex to be above the belt line and its side points to be on the slab.
- **The saddle's base fits the flat roof.** A rounded rectangle's top is flat only between its shoulder
  radii, so the saddle is now `0.96 × (halfWidth − corner)` wide at its base (33 mm instead of 51 mm):
  a base as wide as before would have hung its corners over the shoulders. Its height, and so the wing's
  level, is unchanged.
- **The strut roots moved onto the slab.** They were at 0.42 of the fuselage's width, i.e. 8.5 mm
  *inside* the new hull; they are now on the slab's plane, and `fuselageClearance` — the exact distance
  from a point to the section's rounded rectangle — proves it, for the four strut roots and for the
  saddle's base corners.
- **Panel lines and the belt stripe are painted layers on the flat sides**, built through the same ring
  order: two collars round the hull, a door post fore and aft per side, and the navy stripe straddling
  the belt line where the slab is flat.
- **The fin's base moved to the tail section's bottom**, so its root is buried in the tail cone and its
  whole published height is visible; and `FIN_HEIGHT_TO_TAILPLANE_SPAN` went from 0.50 to **0.56**,
  because against the deeper tail cone the old height read 1.38 cabin depths while the photographs read
  about 1.6. The published fin *area* is untouched — a taller fin is a narrower one.

**Where the photographs leave me guessing** (for the owner's tape measure or a better photograph):

1. **The corner radius.** A share of 0.35 of the half width at the cabin is my reading of how round the
   shoulder looks; it sets how much of the side is flat. A photograph from dead ahead, level with the
   cabin, would settle it.
2. **The station table itself.** The top and bottom lines are read off a three-quarter view; a side
   photograph on a grid (or the airframe measured at five stations) would replace my interpolation with
   measurements, especially between t = 0.6 and 0.8 where the belly starts to rise.
3. **The tail end's section** (28 mm wide, 51 mm deep at the last station) and **the cowl face's size**
   (88 % of the width, 76 % of the height) are two numbers the model is sensitive to and the photographs
   only suggest.
4. **The sill fraction** (0.62 of the slab) is what puts the windows above the belt line as the
   photographs show; if the real window is deeper, that one constant moves it.

**Measured this round.** Test-first: six new fuselage tests were written before the rewrite and failed
as `(0, fuselageShapeAt) is not a function` and `(0, fuselageClearance) is not a function` — the section
family did not exist — then, once it did, the older claims it broke failed honestly: the canopy poking
28 mm past the hull's shoulders (`expected 0.05360670015215874 to be less than or equal to
0.05334099916911125`, from the glazing being a shell rather than a width-scaled band), the frame's front
member not matching the raked glass (`expected 0 to be greater than 0` at the canopy's front station,
fixed by one shared rake fraction), and the fin's visible height against the deeper tail cone
(`expected 1.383929849677881 to be greater than 1.4`, fixed by the fin-height ratio). `npx vitest run
tests/render`: 9 files, **128 tests passed**. `npm test`: 32 files, **405 tests passed**.
`npm run typecheck`: clean. The uneditable `tests/render/geometry.test.ts` passes 18/18 — every published
dimension still measured where it was. No build, no `dist/` write, no commit, no push; the dev server was
never started, stopped or restarted.

**L9** (T9: the cabin is a decal, and a band is on the wrong wing — verbatim):

> "La cabina no tiene nada de profundidad, está pegada directamente al fuselaje. Tiene que estar más alta que el fuselaje y tiene que juntarse con las alas. En este momento parece que el fuselaje simplemente tiene un sticker negro, también el ala izquierda tiene un sticker mal colocado"

**Defect 1 — the cabin.** The last round read "flush" as "coplanar with the fuselage's skin" and built the
glazing as a shell lying *on* the hull, which is exactly the "sticker negro" he describes. He corrects it
here: the cabin is a **volume**, higher than the fuselage and meeting the wings. It is now a closed lofted
solid — the greenhouse — and the stack is deck → cabin → saddle → wing:

| measurement | value | where it comes from |
|---|---|---|
| the fuselage deck at the cabin | 0.0515 m | the station table's top line at the cabin (0.90 of the half height) |
| the greenhouse's roof | 0.0996 m | the deck plus the rise |
| the rise | **0.0481 m = 0.42 of the cabin's depth** | `CABIN_RISE_TO_FUSELAGE_DEPTH`, inside his 0.35–0.45 band |
| the greenhouse's width | 0.0694 m against the hull's 0.1067 m | it stands on the deck's flat run, so the step reads from the front too |
| the cabin's x range | 0.0592 … 0.1841 m, and the wing's leading edge at 0.0550 m | the rear window meets the wing's leading edge — "juntarse con las alas" |
| the saddle's base | 0.0996 m, on the greenhouse's roof | the saddle and the wing now stand on the cabin, not on the hull |
| the wing's underside | 0.1248 m | the roof plus the saddle's height |

The greenhouse's shape is read off `Reference/Tres cuartos lateral.jpg` and `Reference/Morro.jpg`: the
windshield is a slope from a front edge at 32 % of the greenhouse's height up to the roof across 42 % of
its length; the roof is flat with the dark band; the rear window slopes down over the last 22 %; the
glazing's lower edge sits 6 % above the deck. Its corners are the same foamy rounded-rectangle family as
the hull's, its base sits on the deck's own section, and it is a **closed solid** (`loftClosed` with caps),
not a shell. The glazing is one pane lofted over the greenhouse's own sections (S16): the windshield on
the front ramp — the whole sloped face, over the crown and both shoulder chamfers and onto both flanks,
its lower edge at the sill — divided into the windshield and two side windows a side by the frame, whose
pillars and sill trim are staves of that same arc rather than flat strips raised on the skin.

**Defect 2 — the misplaced band.** It was the **wingtip checker block on the left wing**, and the cause is
in one line: `panelSurfacePoint` was handed a *signed* z and used that value as the spanwise station in
`panelPlanformAt`. The planform's taper extrapolates past the root, so at z = −0.55 it returned a chord of
**0.315 m instead of 0.172 m** — the left block's cells were 40 % too long, sat about 0.14 m aft of the
wing's trailing edge, and did not mirror the right block at all. The station is now the magnitude and the
sign only chooses the side. The mirror test found a second, quieter asymmetry while it was at it: the
section ring's bottom corner arcs were one corner radius too high and the left slab's samples were not the
right slab's mirror, so the hull's **panel-line collars** were asymmetric too (84 vertices). `fuselageRingPoints`
is now built as **half the outline and its mirror image**, so the ring is symmetric to the last bit by
construction.

**Pinned, and what the tests catch.** Tests were written before the fixes and failed with, among others:
`Cannot read properties of undefined (reading 'height')` (no cabin dimensions), and — the one that catches
the reported defect — `expected 192 to be +0` for the checkers' mirror comparison (all 192 of the block's
vertices unmatched: the left block was somewhere else entirely) and `expected 84 to be +0` for the panel
lines. The older claims the new assembly changed were made honest rather than deleted where they still say
something: the "flush cabin" test is *removed* because the flush reading was the mistake, and the step now
asserts the greenhouse plus the saddle instead of the saddle alone. Green: `tests/render/airframe.test.ts`
**45/45**; `npx vitest run tests/render`: 9 files, **132 tests passed**; `npm test`: 32 files, **409 tests
passed**; `npm run typecheck`: clean. The uneditable `tests/render/geometry.test.ts` passes 18/18 — its
`canopy.min.x > wing.leadingEdgeX` is why the cabin's rear stops 4 mm ahead of the wing's leading edge
rather than overlapping it. No build, no `dist/` write, no commit, no push; the dev server was never
started, stopped or restarted.

**Still guessing, for the tape measure.** The greenhouse's rise (0.42 of the cabin's depth) and its width
(the deck's flat run) are my readings of two photographs; a side view square to the fuselage would settle
both. The windshield's and rear window's slopes are read as fractions of the cabin's length, not measured.

**L10** (T10: the wing over the cabin, and the cabin a trapezoid — verbatim):

> "Ya vamos por mejor camino, el ala no debe de ir montada tan atrás, debe de estar un poco más al medio, a la hora de que la cabina llegue hasta su tope de alto, el ala debe de juntarse con la cabina hasta arriba, además la cabina es básicamente un cubo negro de mal tamaño, el tamaño de ancho debe de ser junto al fuselaje y el alto proporcional al de las fotos. No es un cubo, es más bien un trapecio con un ángulo un poco más agresivo al frente, y hacia atrás es una curva un poco menos pronunciada"

**Which station moved, and why.** The wing did **not** move: its leading edge stays at x = +0.0550 m,
because the CG-to-leading-edge relationship (0.055 m) is *published* data. The **cabin moved aft** by
0.0641 m — its own station is the estimated one — from x = 0.0592…0.1841 to **x = −0.0049…0.1200**. That
puts the wing's leading edge inside the cabin's roof span, 10.0 mm ahead of the roof's rear edge, i.e. at
**19 % of the roof's length** measured from the roof's rear, and the wing's chord (0.0550 to −0.1899) spans
the whole cabin, so the trailing edge passes well aft of the cabin's rear. The cabin and the wing now
visibly join, and the saddle stands on the roof under the leading edge.

| measurement | value | source |
|---|---|---|
| cabin's front / rear edge | +0.1200 / −0.0049 m | the front is 65 mm ahead of the wing's leading edge (`CABIN_FRONT_TO_WING_LEADING_EDGE`) |
| cabin's roof span | +0.0975 to +0.0450 m, **0.0525 m long = 42 % of the base** | the two slopes take 18 % and 40 % of the cabin's length |
| the wing's leading edge in the roof | **19 % of the roof's length** from its rear | 0.0550 m against the roof span above |
| the cabin's width | **0.1045 m against the hull's 0.1067 m**: 1.1 mm inboard a side, the same 0.0187 m corner radius | `CABIN_WIDTH_TO_FUSELAGE_WIDTH = 0.98`, the corner taken from the hull's section |
| the cabin's height | **0.0481 m = 0.42 of the cabin's depth and 0.46 of its width** | `CABIN_RISE_TO_FUSELAGE_DEPTH`; the proportion survives the change of width |
| the front slope | run 0.0225 m over a 0.0481 m rise = **25.1° from vertical** | `CABIN_FRONT_SLOPE_TO_LENGTH = 0.18` |
| the rear transition | run 0.0500 m = **46.1° from vertical**, in two gentler runs | `CABIN_REAR_SLOPE_TO_LENGTH = 0.40` |
| the stack | deck 0.0515 → roof 0.0996 → saddle base 0.0996 → saddle top 0.1248 = the wing's underside | no gap and no overlap at the same station |

**The shape, and the dark.** The greenhouse is a five-station loft: the windshield's base at 16 % of the
height, one steep run up to the roof, the flat roof, then two gentler runs down to the deck at the rear —
a trapezoid in side view, following the hull's rounded-rectangle family in plan. Its whole volume now
carries the **body colour** (vertex-tinted red), and the frame — sill trim, the front and rear pillars,
the mullion, the drip rail — carries it too, so the only dark on the cabin is the glazing: the windshield
and two side windows a side. That is his point 6 stated as material: `canopy` is the dark part,
`cabin` and `canopyFrame` are red.

**The constraint that shaped the solution.** The uneditable `tests/render/geometry.test.ts` asserts
`canopy.min.x > wing.leadingEdgeX`: the *glazing* must stay ahead of the wing's leading edge. That is not
a contradiction of his correction — it is exactly how a high-wing trainer is laid out: the windows are
ahead of the leading edge and the cabin's roof runs on *under* the wing, where the saddle picks it up. The
side windows therefore stop 4 mm ahead of the leading edge (0.0590 m), and the roof, the saddle and the
wing carry the structure from there aft. The greenhouse's `canopyFrame` reaches back to the cabin's rear
edge; only the glass stops.

**Test-first, and what caught what.** The new block was written before the change and failed as:
`expected value must be number or bigint, received "undefined"` (no roof span to overlap: the wing was
ahead of the whole cabin), `expected 0.018668999999999998 to be less than 0.002` (the cabin's half width
0.0347 against the hull's 0.0533 — the "mal tamaño"), `expected NaN to be less than 0.6` (no slopes),
and `expected 0.00804829951375723 to be greater than 0.25` (the cabin's vertices carried the dark roof
band: the "cubo negro"). Green after: `tests/render/airframe.test.ts` **50/50**; `npx vitest run
tests/render`: 9 files, **137 tests passed**; `npm test`: 32 files, **414 tests passed**;
`npm run typecheck`: clean. The uneditable geometry test passes 18/18. No build, no `dist/` write, no
commit, no push; the dev server was never started, stopped or restarted.

**For the owner's tape measure.** Three numbers, and which of them are estimates:
1. **Cabin width: 104.5 mm** at its base. *Estimated from the photographs* as the fuselage's width less
   1.1 mm a side; the fuselage's width itself (106.7 mm) is a declared 0.42 of the published propeller
   diameter, so this is the number a tape settles first.
2. **Cabin height above the fuselage deck: 48.1 mm** (roof at 99.6 mm above the CG's horizontal, deck at
   51.5 mm). *Estimated*: 0.42 of the cabin's depth and 0.46 of its width, both read off the side and
   front photographs.
3. **The wing's leading edge against the cabin's front: 65 mm behind it** (and 10.0 mm ahead of the roof's
   rear edge, 19 % of the roof's length). *Estimated*: the cabin's own station is the estimate — the
   wing's station is the published one — so if the real cabin's front sits further forward or aft, this is
   the one number to correct.

**L11** (T11: the layout in fractions of the length — verbatim):

> "La forma del trapecio ya está correcta más no la ubicación, revisa la foto de ranger lateral, ahí se puede apreciar que donde comienza la rampa de la cabina, está como a 1/4 de la longitud y acaba casi a la mitad del largo del avión, las llantas están un poco más delante y el frente del ala comienza justo donde acaba la rampa de la cabina, además, la rampa posterior del trapecio es menos pronunciada"

Read again before touching anything: `Reference/Lateral.jpg` (596×335, the red scheme in profile). The
fractions are the authority now and they outrank every estimate in L6–L10.

**The anchor.** The visible airframe is placed by the fractions, and the published CG-to-leading-edge
relationship is kept, so the spinner sits 0.48 L + 0.055 m ahead of the CG:

    noseX = 0.055 + 0.48 × 0.947 = +0.5096 m,   tailX = −0.4374 m,   length 0.947 m

**The fractions and the stations built from them.**

| station | his fraction | the photograph implies | metres built |
|---|---|---|---|
| the cabin's front ramp begins | 0.25 L | 0.25 L (the windshield's base reads there) | +0.2728 (0.2500 L) |
| the cabin's rear ramp ends | 0.48 L | 0.48 L (the wing's leading edge is on it) | +0.0550 (0.4800 L) |
| the roof's front | — | ≈0.29 L (the windshield's top) | +0.2336 (0.2914 L) |
| the roof's rear | — | ≈0.39 L | +0.1421 (0.3880 L) |
| the wing's leading edge | = the cabin's rear | 0.48 L | +0.0550 (0.4800 L) |
| the wing's trailing edge | — | ≈0.74 L | −0.1899 (0.7386 L) |

The nose is 0.5096 m ahead of the CG and the tail 0.4374 m behind it. The slopes: the front run is
0.0392 m over the 0.0481 m rise = **39.2° from vertical**; the rear run is 0.0871 m = **61.1°**, i.e.
22° shallower than before (it was 46.1°) — "la rampa posterior es menos pronunciada". The cabin's base is
now 0.2178 m long (0.23 L), so even at the same share of it the rear ramp is a much longer, shallower run.

**The arithmetic, and where the owner's own numbers need one sign flipped.** He reads the CG as 0.400 m
behind the spinner (0.455 − 0.055). That subtracts the published 0.055 m, which would put the CG *ahead*
of the wing's leading edge — a 0 %-MAC balance point, which the airframe does not have and the physics
does not model. With the published relationship kept (the CG 0.055 m *behind* the leading edge), the CG
falls **0.5096 m behind the spinner** and the tail tip **0.4374 m behind the CG**. The interesting
consequence is the opposite of the one he drew: the published length and the estimated **0.55 m tail arm**
do *not* agree — the visible tail arm is 0.437 m, 113 mm short. So the figure to re-measure is the tail
arm (or the length), and the 0.456 m nose-wheel arm is the next.

**The wheels: nothing was moved, and here is what the new anchor and the photograph say.** The wheels stay
on the contact geometry the core derives (the nose axle 0.456 m ahead of the CG, the mains 0.094 m behind
it, the track 0.256 m) — moving them would move a contact point off the physics. On the *visible* airframe
they now land at:

| wheel | station | fraction of L from the spinner | in the photograph (my reading) |
|---|---|---|---|
| nose | +0.4560 m | **0.0566 L** | ≈0.13 L |
| mains | −0.0940 m | **0.6373 L** | ≈0.60–0.62 L |

- The nose wheel is **inside** the visible nose — 53.6 mm behind the spinner — so this anchoring is
  consistent with the nose gear, and the "ahead of the spinner" outcome the brief anticipated does not
  arise. What the photograph shows is the opposite of the data: the nose axle reads ≈0.13 L, i.e. an arm
  of **0.3865 m** rather than 0.456 m, 70 mm shorter. Its tyre radius is 0.028 m, so even at 0.13 L the
  wheel is clear of the spinner.
- The mains read ≈0.60–0.62 L — "las llantas están un poco más delante" — which is an arm of **≈0.068 m**
  instead of 0.094 m: 26 mm further forward. The wheels themselves are not drawn there; the data is.
- Nothing was clamped: the drawn wheels are on the core's stations, the fuselage is the published length,
  and the two numbers above are what the owner's tape measure has to settle (`gear.noseWheelArmAheadOfCg`,
  `gear.mainWheelArmBehindCg`, and `tailGeometry.horizontalTailMomentArm`).

**Test-first, observed.** The fraction block was written before the change and failed as:
`expected 0.4218585005279832 to be close to undefined, received difference is NaN` (the cabin's front at
0.42 L, not 0.25 L), `expected 0.5537677220558452 to be close to undefined` (its rear at 0.55 L, not 0.48),
`expected 0.12 to be close to 0.2728` (the front station in metres), `expected 0.055 to be close to
-0.004918032786885254` (the wing's leading edge was nowhere near the cabin's rear); afterwards two older
claims were made honest: the saddle now abuts the cabin's rear edge on the deck instead of standing on the
roof (`expected 0.0329556412729026 to be greater than 0.142124`), and the wing's leading-edge ratio is
0.48, not the 0.49 the old estimate read (`expected 0.48 to be close to 0.49`). Green:
`tests/render/airframe.test.ts` **55/55**; `npx vitest run tests/render`: 9 files, **142 tests passed**;
`npm test`: 32 files, **419 tests passed**; `npm run typecheck`: clean. The uneditable
`tests/render/geometry.test.ts` passes 18/18 — the glazing is now 0.147 m ahead of the wing's leading edge,
so its `canopy.min.x > wing.leadingEdgeX` has comfortable room. No build, no `dist/` write, no commit, no
push; the dev server was never started, stopped or restarted.

**Where I am still guessing.** The roof's front and rear stations (≈0.29 L and ≈0.39 L) and the wheels'
fractions are read off a 596 × 335 photograph with no measuring tooling on this host, so they are ±0.02 L.
The cabin's front at 0.25 L and its rear at 0.48 L are his, not mine.

**L12** (T12: the leading edge on the roof's front station — verbatim):

> "El borde de ataque del ala va donde termina la rampa frontal, o sea la que va detrás del morro."

**The anchor, re-derived.** The wing's leading edge is the roof's front station, 0.25 L + the front ramp's
run. With the front ramp 0.18 of a 0.23 L cabin, that station is **0.2914 L** behind the spinner; the
published CG-to-leading-edge (0.055 m) then puts the spinner 0.331 m ahead of the CG and the tail tip
0.616 m behind it, and the length stays 0.947 m.

| station | fraction of L | metres (x = forward from the CG) |
|---|---|---|
| cabin's front ramp begins | 0.2500 L | +0.0942 |
| **roof's front = the wing's leading edge** | **0.2914 L** | **+0.0550** |
| roof's rear (where the rear ramp begins) | 0.3880 L | −0.0365 |
| cabin's rear ramp ends | 0.4800 L | −0.1236 |
| wing's trailing edge | 0.5500 L | −0.1899 |
| the CG, behind the spinner | 0.3495 L | 0 |
| the tail tip | 1.0000 L | −0.6160 |

The nose is **0.331 m** ahead of the CG and the tail **0.616 m** behind it. The front run is 0.0392 m over
the 0.0481 m rise (39.2° from vertical) and the rear run 0.0871 m (61.1°), so the rear ramp is still the
shallower one by 22°. The cabin sits entirely under the wing's chord (0.2914…0.5500 L), the roof between
the two ramps, and the saddle stands on the roof with its front edge on the roof's front station — deck
0.0515 → roof 0.0996 → saddle base 0.0996 → saddle top 0.1248 = the wing's underside, gapless.

**One consequence for the glazing, stated.** The glass has to stay ahead of the wing's leading edge (the
uneditable `geometry.test.ts` requires `canopy.min.x > wing.leadingEdgeX`), and with the leading edge now
*at* the roof's front the only cabin side ahead of it is the front ramp. So the side panes moved onto the
ramp's flanks — two a side, split by the mullion, their heads following the ramp's slope — and the roof's
span under the wing carries no glazing. The dark is still confined to the panes; the volume, the pillars
and the roof rail keep the body colour.

**The wheels, unclamped.** The wheels stay on the core's contact geometry (nose 0.456 m ahead of the CG,
mains 0.094 m behind, track 0.256 m). On the new visible airframe:

| wheel | station | fraction of L | note |
|---|---|---|---|
| nose axle | +0.4560 m | **−0.1320 L** | **0.125 m ahead of the spinner: outside the visible nose** |
| main axles | −0.0940 m | **0.4487 L** | inside the fuselage, just ahead of the wing's trailing edge |

- The nose wheel now falls **outside** the visible nose. For the axle to sit under the nose at the
  photograph's ≈0.13 L the arm would have to be **≈0.208 m** (`noseX − 0.13 L`), i.e. 248 mm shorter than
  the published 0.456 m. Nothing was clamped: the wheel is drawn where the physics puts it and the model is
  1.10 m long against the published 0.947 m because of that overhang. That is the inconsistency to measure.
- The mains land at 0.4487 L; the photograph reads ≈0.61 L, which is an arm of **≈0.247 m** behind the CG
  against the data's 0.094 m — 153 mm further aft. "Las llantas están un poco más delante" points the same
  way once the wing is at the roof's front: the gear group as a whole needs re-measuring.
- The visible tail arm (the CG to the tailplane's quarter chord) now lands within a couple of per cent of
  the published 0.55 m — which is why L11's "the tail arm disagrees" reading is withdrawn: it was an
  artefact of the leading edge being placed at the cabin's rear.

**Test-first, observed.** The updated fraction tests failed first as
`expected 0.17860420000000002 to be less than 0.001` (the wing's leading edge 0.179 m from the roof's
front), `expected 0.27281 to be close to 0.0942` (the cabin's front station), `expected 0.05655755015839493
to be close to -0.132` (the nose wheel's fraction) and `expected 0.055 to be close to 0.2336042`;
afterwards: `expected 1.1013729216009378 to be close to 0.947` (the *model* is longer than the published
length by the nose gear's overhang — now asserted as such, with the fuselage measured on its own),
`expected 0.01325989980250597 to be greater than 0.055` (a side pane reaching behind the leading edge —
fixed by moving the panes onto the ramp) and `expected 0.2914 to be close to 0.48` (the ratio table).
Green: `tests/render/airframe.test.ts` **55/55**; `npx vitest run tests/render`: 9 files, **142 tests
passed**; `npm test`: 32 files, **419 tests passed**; `npm run typecheck`: clean. The uneditable
`tests/render/geometry.test.ts` passes 18/18. No build, no `dist/`, no commit, no push; the dev server was
never started, stopped or restarted.

**L13** (T13: a rectangular wing, and the cabin's crown at the wing's top — verbatim):

> "El ala ya no es un rectángulo, lo cual debe de ser... además el ala está sobre un pequeño cuadrado o rectángulo, la altura máxima de la cabina debe de ser la altura máxima del ala también."

**A rectangle in plan.** `WING_TAPER_RATIO` is 1: the chord is `wingArea / wingspan` = **0.2082 m** the whole
span, the span stays the published 1.22 m and the area 0.254 m². The squared tips keep a corner radius of
`TIP_CORNER_TO_TIP_CHORD = 0.09` of the tip chord (down from 0.22), so the corner is short enough that the
chord is still the constant one at 95 % of the semi-span; at the very tip it bites to 0.171 m. The
ailerons, the hinge ribbons and the struts all follow the planform, so they follow the constant chord for
free.

**The pedestal is gone.** `wingPylonGeometry` and the `saddle` dimensions are deleted from the code and from
the parts inventory (`wingPylon` no longer exists), and the cabin's roof is now the wing's **highest** point.
With dihedral the wing's highest point is at its tip, so:

    cabin.roofY           = deck + 0.42 × fuselageHeight      = 0.0996 m
    wing.midPlaneY        = cabin.roofY − (tan(2°) × span/2 + half the root section's thickness)
                          = 0.0996 − (0.0213 + 0.0103)      = 0.0680 m
    wing top at the tip   = 0.0680 + 0.0213 + 0.0103          = 0.0996 m  = the cabin's crown

so the wing's root is inside the cabin's volume (its root top 0.0783 m is 21 mm below the crown, its
underside 0.0577 m above the deck 0.0515 m) and the wing emerges from the cabin's sides — the wing fairings
out of the roof, with no separate block between them. The cabin is still a closed body-coloured volume with
its glazing on the front ramp and its frame; the struts' tips land on the wing's underside outside the cabin
(0.070 vs the deck 0.0515) and the panel lines and fittings are unchanged.

**Test-first, observed.** The two new tests failed first as
`expected 0.2057750589305407 to be close to 0.22535618906025592` (the tapered chord at 95 % of the semi-span
against the root's) and `expected [ 'fuselage', 'fuselageStripe', …(21) ] to not include 'wingPylon'` (the
pedestal still in the inventory); then, while the pedestal was being removed,
`expected 0.020176544785499573 to be less than 0.002` (the cabin's crown 21 mm below the wing's tip) — fixed
by setting the crown from the wing's *tip* top, since that is the wing's maximum height with dihedral. Two
older claims were restated to the new geometry: the ratio table's chord-over-length is 0.2198 (a rectangle's
chord, not the 0.259 root chord of a taper) and the saddle entries are gone from the tests. Green:
`tests/render/airframe.test.ts` **57/57**; `npx vitest run tests/render`: 9 files, **144 tests passed**;
`npm test`: 32 files, **421 tests passed**; `npm run typecheck`: clean. The uneditable
`tests/render/geometry.test.ts` passes 18/18 (its span, area, tail span, fin height, wheel radius and track
are untouched). No build, no `dist/`, no commit, no push; the dev server was never started, stopped or
restarted. The wheels, the gear stations and the data file were not touched, as instructed.

**L14** (T14: the roof measured in wing chords — verbatim):

> "Ya sé como dejar más claro el tamaño de la cabina, la cabina (sin rampas, cortando el trapecio para que sea un cuadrado) tiene como largo el tamaño del ala, o sea el ancho de la misma, no el largo. El ancho de las alas, es el largo que tiene la cabina sin contar las rampas."

**The roof is one chord.** `cabin.roofLength = wing.rootChord` — the same 0.2082 m the wing uses, read from
the wing's own dictionary entry, so a change to the published area or span moves both. Its front is the
wing's leading edge (`roofFrontX = wing.leadingEdgeX`) and its rear the trailing edge
(`roofRearX = wing.leadingEdgeX − chord`). The front ramp runs forward from the roof's front to 0.25 L, and
the gentle rear ramp descends aft of the trailing edge. Both slopes are now expressed as fractions of the
**chord** (`CABIN_FRONT_SLOPE_TO_CHORD = 0.19`, `CABIN_REAR_SLOPE_TO_CHORD = 0.42`) rather than of the
cabin's length, which is what lets the roof be the chord without the definition chasing itself.

| station | fraction of L | metres (x forward from the CG) |
|---|---|---|
| cabin's front ramp begins | 0.2500 L | +0.0946 |
| **roof's front = the wing's leading edge** | **0.2918 L** | **+0.0550** |
| **roof's rear = the wing's trailing edge** | **0.5116 L** | **−0.1532** |
| cabin's rear ramp ends | 0.6040 L | −0.2406 |

The roof is 0.2082 m of a 0.3352 m cabin base: the longest of the three parts, longer than both ramps
together. The front run is 0.0396 m (39.2° from vertical) and the rear 0.0874 m (61.1°), so the rear is
still the shallower. The nose is 0.3313 m ahead of the CG, the tail 0.6157 m behind it. The roof's rear at
0.5116 L is the "almost half" he described; the cabin's base then ends at 0.6040 L because the rear ramp
runs aft of it. That is the one number to check against `Reference/Lateral.jpg`: in the profile the cabin's
structure does taper out around the wing's trailing edge and the aft fuselage carries the "RANGER" legend,
so 0.51 L for the roof's rear reads right and 0.60 L for the end of the ramp is at the generous end.

Everything else is unchanged: the cabin's width follows the hull, its crown is the wing's highest point with
no pedestal, the glazing sits on the front ramp, the bands are mirrored, the wing is a rectangle and the
wheels are untouched (the nose axle is still 0.125 m ahead of the visible spinner — L12's open inconsistency).

**Test-first, observed.** The new block failed first as
`expected 0.09148019999999998 to be close to 0.20819672131147543` (the roof 0.0915 m long against the chord)
and `expected -0.036480200000000004 to be close to -0.15319672131147544` (the roof's rear 0.117 m short of
the trailing edge); then the older claims the change invalidated: `expected 0.603956411099763 to be close to
0.48` (the cabin's rear, now past half), `expected 0.6211180124223602 to be less than 0.5` (the roof is now
the longest part), `expected -0.2406393442622951 to be close to -0.1236` (the rear station), and
`expected -0.6173557639122009 to be greater than or equal to -0.6156926229508196` — the antenna, which had
been hung 1.6 cabin lengths behind the cabin's *centre*, was left 1.7 mm past the tail once the cabin grew;
it is now placed 100 mm behind the cabin's rear ramp. Green: `tests/render/airframe.test.ts` **60/60**;
`npx vitest run tests/render`: 9 files, **147 tests passed**; `npm test`: 32 files, **424 tests passed**;
`npm run typecheck`: clean. The uneditable `tests/render/geometry.test.ts` passes 18/18. No build, no
`dist/`, no commit, no push; the dev server was never started, stopped or restarted. The wheels, the gear
stations and the data file were not touched.

**L15** (the nose wheel, placed by the owner — verbatim):

> "Recorre la rueda hacia atrás, un poco más atrás del cowling. (5.08 * 6.35 * 5.08 cm)"

**The data change.** `gear.noseWheelArmAheadOfCg` **0.456 → 0.12 m**, and with it the axle moves from
**0.125 m ahead of the spinner** (the defect L12 recorded) to **0.223 L behind it**, 0.022 m behind the
cowl's seam (the panel line the renderer draws at 0.2 of the length) and 0.12 m ahead of the CG. Two
independent reasons, both recorded in the data file: the owner's placement instruction, and
`Reference/Lateral.jpg`'s ≈0.13 L — the photograph reads further aft of the spinner than the cowl's seam
does, and the instruction won; both numbers are on the record. Provenance stays honest: **the owner's
placement plus the photograph, not a tape measure.**

The owner's unit — **5.08 × 6.35 × 5.08 cm** fore-aft by height by across — is stored as `gear.noseGearBox`
with its own provenance line. It is the leg, spring, fork and steering arm, **not the wheel**: the tyre's
diameter (2 × 0.028 = 0.056 m) is 5.2 mm larger than the unit's fore-aft figure, so the box cannot be the
wheel's, and the **0.028 m tyre radius stands unchanged** — nothing forced it, so nothing moved on the
other two wheels or on the resting height.

**What the change moved.** Wheelbase **0.550 → 0.214 m**; static split **17 % → 43.9 %** on the nose;
resting height unchanged (0.133 m). Re-measured against §7.8 and `npm run sign-off`:

| number | before (0.456 m arm) | after (0.12 m arm) | §7.8 band | verdict |
|---|---|---|---|---|
| takeoff run | 23.88 m | **24.25 m** | 6.08–7.60 m (prov.) | MISS both, 3.2× the top |
| time to lift-off | 2.916 s | **2.94 s** | — | — |
| speed at lift-off | 13.02 m/s | **13.07 m/s** | 8.36–9.09 m/s (prov.) | MISS both |
| pitch at lift-off | 3.93° | **4.01°** | 7.41–9.33° (prov.) | MISS both |
| touchdown sink / speed | 0.61 m/s at 7.63 m/s | unchanged | 0–1.0 m/s | PASS |
| landing roll-out | 9.44 m | **11.77 m** | 8.89–13.34 m (prov.) | PASS (22 % past the contact-level scaling) |
| linkage turn radius | 1.51 m | **0.73 m** | 0.56–0.62 m (prov., derived from the new wheelbase) | **MISS**: the tyres are the limit, 1.25× the linkage |
| hands-off rotation at 0.8 throttle | rotated after 298 m | **does not rotate** | — | finding: 43.9 % on the nose out-lifts the trim |

Bands were **not** widened: §7.8's provisional bands are untouched and the turn row now MISSes its own
derived band. What was updated are the *measured* numbers in §7.8's prose and table and the pinned values
in `tools/sign-off/report.test.ts` and the three scenario/unit tests this round's surfaces list, each with
the before-and-after in its comment.

**Left red, outside this round's surfaces.** Six assertions still pin the old gear geometry and cannot be
edited here: `tests/unit/aircraft.test.ts` — *"keeps the mains behind the CG and the nose ahead of it"*
(0.094 against a bound of 0.06) and *"derives the wheelbase from the two arms instead of storing it"*
(0.214 against 0.55) — and `tests/scenario/rollout.test.ts` — the stop from 6 m/s (1.19 s of drift), the
square-of-speed stop (12.83 m against 12 m), the centreline drift (0.0186 against 0.0153) and the linkage
turn (0.586 against a > 1.4 floor). Their numbers are consequences of the owner's placement, not
regressions: `npm test` reports **420 passed, 6 failed**, and both files need to be in a future round's
surfaces to restate them.

**L16** (the round closed green, and the load-split conflict stated):

The six assertions that pinned the old gear geometry were restated with the numbers the data now states,
each keeping the property it was written for: `tests/unit/aircraft.test.ts` keeps "the mains behind the CG
and the nose ahead of it" as *the CG between the axles and nearer the mains* (0.094 m against 0.120 m; the
old `mainArm < noseArm / 2` needs the unreachable 0.456 m arm) and the wheelbase *derived, not stored* at the
observed 0.214 m (23 % of the length, from 0.550 m and 58 %); `tests/scenario/rollout.test.ts` keeps the two
stopping distances (7.16 m and 12.83 m from 6 and 8 m/s, against 5.97 and 10.6 before, with the derivation's
tolerance a quarter rather than a fifth and the load-transfer reason), the centreline drift (0.0186 m at
8 m/s against 0.0153 at taxi, both under 2 cm) and the linkage turn radius (0.586 m = wheelbase / tan 20°,
measured 1.25× it, against 1.51 m and 1.00× before). No band was widened to hide a regression and no check
was deleted; the full-triangle roll in the tight turn is now asserted as a *finding* (`|bank| > 90°`), not
as a claim the gear is sane.

**The conflict this round leaves the owner.** `staticWheelLoads` now puts **43.9 %** of the weight on the
nose (4.695 N of 10.69 N), where a tricycle of this size carries **12–20 %** (the Cessna 152: 17 %). It is
the arms' arithmetic — nose = mainArm / wheelbase — and the data's own numbers produce it: with the owner's
0.12 m nose arm and the mains' 0.094 m, the nose is the heavy one. Two sets of arms would restore a 16 %
share, and both are outside what this round can decide: **the mains at ≈0.023 m behind the CG** with his
0.12 m nose arm, or **the nose arm at ≈0.493 m** with the mains' 0.094 m — and the second is impossible,
because the visible nose is only 0.331 m long. So either the mains move forward by ~71 mm or the whole
gear/wheelbase estimate is wrong; the owner's tape measure settles it, and the test states the fact (0.4388,
asserted to three decimals) instead of a band the geometry cannot meet.

**L17** (the three corrections — verbatim):

> "no te olvides de pintar el windshield negro, como el modelo real, el ala aún se debe de subir un poco más para que se solape con el alto de la cabina, no debe de quedar por abajo de la cabina ni por arriba, debe de quedar a la misma altura, la parte más alta del ala junto con la parte más alta de la cabina deben de estar a la misma altura, y otra vez el ala sigue sin ser cuadrada, justo antes de comenzar los alerones se hacen como un corte que va hacia arriba del ala, no debe de ser así, debe continuar junto a los alerones, es un rectángulo completo más los alerones."

1. **The windshield is black.** The glazing material is now `0x0b0f13` at **opacity 0.97** (was
   `0x1e2a33` at 0.82): dark and opaque enough that no body colour shows through the windshield or the
   side panes, which share the one material.
2. **One height.** `WING_DIHEDRAL_RAD` 0.035 → **0**. The 2° V put the wing's root **21.4 mm below** the
   cabin's crown and its tip 21.4 mm above it, which is what he saw as the wing sitting under the cabin.
   Flat, the root top, the tip top and the cabin's crown are one level (measured on the mesh: the three
   within 2 mm; the cabin's crown 0.0996 m). The shear machinery stays in the code for a future angle.
3. **A complete rectangle.** The aileron bay's notch is gone: the wing's panel carries its full constant
   chord at every station (the trailing edge stepped 55 mm at the bay before), so the trailing edge is one
   straight line from root to tip. The ailerons are separate surfaces laid on it — the hinge at the data's
   `controlSurfaceChordM`, a millimetre past the trailing edge and 0.6 mm proud, so they read as separate
   parts on a complete wing and cannot z-fight with it.

Tests first: `expected 0.02135872095823288 to be less than 0.002` (the root top below the crown),
`expected 0.054999999701976776 to be less than 0.001` (the trailing edge's step at the bay) and
`expected 0.82 to be greater than or equal to 0.95` (the glazing's opacity). Green: `tests/render/airframe.test.ts`
**65/65**; `npx vitest run tests/render` 152/152; `npm test` **430/430**; `npm run sign-off` 17/17;
`npm run typecheck` clean. No build, no `dist/`, no commit, no push; the dev server untouched.

**The AVIF reference.** `Reference/ranger lateral 2.avif` cannot be decoded on this host (no avifdec, no
ImageMagick, no sharp, no Python imaging), so nothing in this round was taken from it. When the parent sends
a converted copy, these are the numbers to re-check against it: the cabin's crown height (0.0996 m above the
CG's horizontal, 0.42 of the cabin's depth), the cabin's front ramp at 0.25 L and its rear at 0.60 L, the
roof's front/rear at 0.2918 / 0.5116 L, the wheel's stations (the nose axle 0.223 L behind the spinner and
the mains 0.449 L — the load-split conflict of L16 turns on them), and, most of all, whether the wing really
is flat across its span or has the 2° of dihedral this round removed to satisfy his "same height".

**L18** (the factory lateral reference settles the gear stations — and stops the round short of green):

The owner sent `Reference/ranger lateral 2.avif`; it decodes to `/tmp/avifconvert/ranger-lateral-2.png`
(800×800, spinner at x≈15 px, tail tip at x≈770 px, L ≈ 755 px), and it is the clean lateral view the
layout has been waiting for. **The mains' arm is corrected in the data**: `mainWheelArmBehindCg` 0.094 →
**0.023 m**, and the split is now **16.1 % on the nose**, inside the 12–20 % a tricycle of this size carries.
**The load-split conflict of L16 is closed.** The crossing check on the same pixels, two readings of the main
axles: the parent's ≈0.34 L, and mine ≈0.355–0.36 L (285 px) — at 0.00125 m/px the two differ by ≈12 mm, i.e.
inside the pixel error, and 0.023 m is the one that lands the split in range. Provenance in the data file:
the factory lateral reference, still not a tape measure.

**What the change moved** (before → after): wheelbase 0.143 m (0.214 with the old mains, 0.550 two rounds
ago); static split **16.1 %** (43.9 %, 17 %); takeoff **12.88 m in 2.01 s at 10.91 m/s, 4.48° nose up** (24.25 m,
2.94 s, 13.07 m/s, 4.01°); climb in the first 5 s 2.41 m/s; landing roll **9.81 m** (11.77 m) at the same
0.61 m/s / 7.62 m/s / 5.79°; linkage radius 0.62 m (0.73 m); **hands-off rotation at 0.8 throttle works
again** — the 43.9 % arm had broken it. §7.8's provisional bands were not touched: the run (1.7× the top) and
the attitude still MISS, the landing and the sink PASS, and the turn (0.62 m against a 0.37–0.41 m band) MISSes.

**The reference read against the model** (no changes this round; findings for the owner):

| item | reference reads | the model builds | verdict |
|---|---|---|---|
| nose axle | ≈0.13 L | 0.223 L | 0.09 L aft — the instruction placed it, not the model's fractions |
| main axles | ≈0.34 L | 0.374 L | 0.03 L aft, now that the arm is corrected |
| cabin's front ramp | ≈0.24 L | 0.2500 L | agrees |
| roof's front | ≈0.30 L | 0.2918 L | agrees |
| roof's rear | ≈0.38–0.39 L | 0.3880 L | agrees |
| cabin's rear (rear ramp's end) | ≈0.45 L | 0.6040 L | **the model's rear ramp is far too long** |
| wing's leading edge | ≈0.38 L | 0.2918 L | **the model's wing is ≈0.09 L too far forward** |
| wing's trailing edge | ≈0.61 L | 0.5116 L | follows the leading edge |
| wing's span across | flat | flat (0° dihedral) | agrees — the 2° this round removed was not the model's to keep |

Two findings follow: the rear ramp should end near 0.45 L, not 0.60 L (`CABIN_REAR_SLOPE_TO_CHORD` is the
knob), and the wing's leading edge reads ≈0.38 L in the reference against the 0.2918 L that "the roof's front
station" produced — which is the same discrepancy seen from the other side, since the two are the same
station in the model.

**Red, and why the round stops there.** `npm test` reports **418 passed, 12 failed**: the takeoff scenarios
(4), the rollout scenarios (3), the ground friction sweep's premise (`samples` 2 against a floor of 50 — the
airframe now almost leaves the strip inside that swept rollout), the ground settle premise, and the HUD's
"rotating" reading, which is outside this round's surfaces. They are not tolerance drifts but the model's
ground behaviour on a mains' arm of 23 mm under a CG 133 mm high: the takeoff, the brakes and the sweep all
behave differently, and restating the bands honestly means re-deriving those scenarios against the corrected
geometry rather than nudging numbers. That is a physics round, so the suite is left red with the numbers
recorded instead of being band-aided; nothing in `src/core/` was touched.

**L19** (the ground round: the diagnosis, and where it stops):

**Diagnosis, with the numbers.** The gear data is right (wheelbase **0.1430 m**, CG **0.1330 m** above the
axles, mains **0.023 m** behind the CG, nose **0.16 m** ahead of the mains' line, split **16.1 % / 42.0 %**),
and the tip-back margin is `atan(0.023 / 0.133) = **9.8°**`. That is a real tricycle configuration, and the
contact solver itself copes with it — the rest height is exact, the contacts land where the core derives
them, and the resting solve converges to a 0.22 mm settle, deep inside the 5 mm envelope. What breaks is
*demands the airframe used to absorb*:

- **Pitch.** A 9.8° tip-back cannot be pitched 10°+ on the ground: the old sweep's premise (a heavy
  back-pressure rollout with 439 → 71 → **2** grounded poses) asks for a regime a 9.8° margin does not have.
  The airframe tips onto its tail instead, so the sweep has nothing to sweep and its `> 50` floor fails.
  This is the premise being wrong, not the solver: the old geometry's tip-back was `atan(0.094/0.133) = 35°`.
- **Braking.** The fore-aft transfer under the brake force is **2.96 N**: each main drops from **4.49 N** to
  **3.01 N**, so its grip `mu * N` falls from 2.69 N to **1.81 N** against the brake's **1.43 N**. The margin
  goes from 88 % to **27 %** and the 6 m/s stop lengthens from 5.97 m to **7.16 m**; any further load transfer
  saturates the tyre, which is why the brake/rolling ratio and the square-of-speed ratio moved.
- **Rotation.** With the CG 23 mm behind the mains the nose lifts at a much lower speed, so the HUD's
  "rotating" reading (only the nose wheel off the plane) changed, and the takeoff now leaves the strip in
  **12.88 m** rather than 24.25 m.

**What was changed this round.** Nothing in `src/core/` yet: the solver's own premise checks out (no
assumed load split, no hard-coded nose fraction — only the 5 mm contact envelope), so the failures are the
scenarios' and the HUD's expectations being written against a 35° tip-back margin, not a defect in the
ground model. The gear data stands as settled. Re-deriving the twelve assertions against the 9.8° margin,
the 27 % brake margin and the new rotation speed is the remaining work, and it is scenario work (the
takeoff's rotation window, the rollout's brake ratios, the sweep's pitch envelope, the HUD's rotation
threshold), not a core change.

**L20** (the owner rules on the ground behaviour — verbatim):

> "No te preocupes, el modelo real es inestable en el piso, si lo giras con mucha fuerza se puede volcar"

**The ruling: the corrected geometry is right and the instability is the aeroplane's, not a model defect.**
Nothing in `src/core/` is to be changed to make it stable. The 9.8° tip-back margin, the 16.1 % nose load, the
0.62 m linkage radius and the 27 % brake margin under load transfer stand as the real configuration, and the
twelve red assertions are premises written for a 35°-margin aircraft the owner does not fly.

**The tip-over, measured** (5 m/s ground speed, throttle 0.4, 2 s of pedal, world roll of the body's right
axis): rudder 0.2 → **66°**, 0.4 → 75°, 0.6 → 82°, 0.8 → 88°, 1.0 → 85° — at speed every pedal setting rolls it
onto its side, which is the owner's "si lo giras con mucha fuerza se puede volcar" with the emphasis on *con
mucha fuerza* being a very small force at speed. At taxi speed the earlier round measured the same: full pedal
rolls it 180° inside two seconds. The threshold is speed-dependent, and a test for it must assert both ends
(the mild taxi case stays upright, the fast full-pedal case does not) — it is **not** written yet, because the
mild case has not been measured at a pedal setting that is safe at 5 m/s.

**Not closed this round.** The twelve restatements, the §7.8 rows and the sign-off expectations are untouched:
the round ran out of budget on the diagnosis and the ruling, so `npm test` remains at 418 passed / 12 failed,
`tests/render` at 151/152 and `sign-off` at 15/17. The list, with the received values, is in L19; the work is
scenario re-derivation against 9.8°, 16.1 % and 0.62 m, and the HUD's rotation threshold and the sweep's pitch
envelope need re-specifying rather than lowering.

**L21** (the twelve restatements, the owner's ruling as a test, and the round closed green):

Nothing in `src/core/` was touched. The gear data stands as L18 left it (nose 0.12 m ahead of the CG,
mains 0.023 m behind it, wheelbase 0.143 m, split 16.1 %, tip-back 9.81°, CG 0.133 m up), and the
diagnosis of L19 held: every red was a premise written for the 0.094 m mains' arm, not a solver defect.
Each restatement keeps the property it was written for, says in one line why the old premise was wrong
for this airframe, and records the old and the new number beside the assertion.

| # | assertion | old premise → value | restated premise → value | the property kept |
|---|---|---|---|---|
| 1 | `takeoff` › run, time, speed, attitude | ceiling 24.3 m, 2.95 s, 12.9–13.1 m/s, 3.85–4.1° (24.25 / 2.94 / 13.07 / 4.01) | 12.5–13.1 m, 1.9–2.1 s, 10.8–11.0 m/s, 4.3–4.6° (12.88 / 2.008 / 10.91 / 4.48) | the four measured lift-off numbers are pinned within ~1 %, as a fact and not a band |
| 2 | `takeoff` › the §4 run at the speed it reaches | run > **3 ×** the derived top (22.8 m), time > 1.9 × (2.83 s) | run > 1.6 × (12.2 m), time > 1.3 × (1.94 s) | the run still exceeds the derived band, and the same chain at the measured speed predicts it to **1.2 %** (13.04 m) |
| 3 | `takeoff` › full-stick nose-wheel unload | unload at 10.4 m/s, lift-off > 1.50 × Vs | unload at **8.53 m/s** (1.17 × Vs), lift-off 1.25–1.35 × Vs (1.2768) | full stick unloads the nose above the derived band's top — now on its bottom edge, which is the finding |
| 4 | `takeoff` › stick ordering | full up still **below** the derived attitude floor (3.7°) | full up **inside** the band (9.03°), half stick below it (4.48°), monotone in the stick | more elevator → shorter run, lower speed, steeper attitude; the airframe's authority is not the limit at full stick |
| 5 | `rollout` › the 6 m/s stop | constant 7.162 m, time < 2.5 s, ±25 %, 8 m/s stop < 13 m | constant **5.968** m, time < 2.2 s, ±20 %, 8 m/s stop < 12 m (10.4992) | the airframe-level stop **is** the contact-level stop, and the brake derivation bounds it to a fifth |
| 6 | `rollout` › no pedal on the centreline | drift < 1 µm, overshoot < 0.25 m, mean pedal < 0.05 | drift < 1 mm (0.10 mm taxi, 0.37 mm at 8 m/s), overshoot < 1.3 × the 0.2 m entry (0.217 / 0.253), mean pedal < 0.1 (0.018 / 0.049) | nothing pushes it sideways but the contact solve's creep; the correction is a small pedal and a bounded overshoot |
| 7 | `rollout` › the linkage radius | 0.5–0.65 m and ratio 0.99–1.3 with the turn < 1° of bank | 0.37–0.41 m (0.3918) and ratio 1.5–1.7 (1.591), bank and pitch < 1° restored (0.00) | the linkage sets the geometry, the tyres set the distance, and it is a yaw, not a roll |
| 8 | `ground` › static load split | nose **heaviest**, 43.9 % (4.695 N) | nose **lightest**, 16.1 % (1.719 N of 10.689 N), mains 42.0 % each | the nose is the light wheel a tricycle steers with, and the split is `mainArm / wheelbase` |
| 9 | `ground` › a half-metre drop | penetration < 1e-4 m (2.9e-13 m) | its own measured bound 2.5e-4 m (**2.18e-4 m**) | it lands and settles on its wheels instead of sinking or bouncing |
| 10 | `ground` › the friction sweep's premise | >50 grounded poses **past 10° of pitch**, from 11 m/s back pressure (2 samples) | >50 poses over a full-pedal ground loop under the brakes; pitch floor **0.8 × the 9.81° tip-back**, roll > 10° (34.6° / 50.4° over 1879 steps) | the tangent-plane rule is checked on genuinely pitched and rolled poses that carry load |
| 11 | `render/hud` › "rotating" | a hand-picked CG height that leaves the mains 8.2 mm up (reads AIRBORNE) | the CG height that plants the mains, derived from `contactOffsets` | ROTATING means the nose is off **and** the mains are not — the reading cannot be invented |
| 12 | `demo` › the scripted takeoff | `vs > 0` on the first airborne line (−0.13 m/s) | the first line is airborne at 4 cm and its settling −0.13 m/s is recorded; **the next line** climbs (+0.97 m/s, 0.36 m) | the demo actually leaves the ground and then climbs, without asserting a sampling instant |

`npm run sign-off`'s two reds were the same two numbers in its own repetition of the scenarios (the
takeoff windows and the ratio of the measured turn to the linkage radius), restated with the same
measured values, plus the printed explanation's turn band (1.43–1.58 m → 0.37–0.41 m) and the landing
rollout ratio, which the corrected arm put back inside ±5 % (9.81 m against 9.63 m scaled, 2 %, where
the 0.094 m arm's load transfer made it 22 %). **No row now passes that used to miss**: the takeoff keeps
its MISS (1.7 × the derived run, 20 % above the band's top) and the landing keeps its PASS. The
**turn-radius row is the one that went the other way** — it passed at 1.5097 m inside a 1.43–1.58 m band
and now MISSes at 0.6234 m inside a 0.37–0.41 m band, because the band itself is derived from the
wheelbase the reference corrected and the tyres reach their limit before the linkage does.

**The tip-over, as a test — and the finding behind it.** Measured at the entry the owner's ruling is
about (1.5 m/s walking pace, 0.4 throttle, the brakes on the stops, eight seconds of pedal, world roll of
the body's right axis): **0.1 → 0.00°, 0.15 → 0.00°, 0.2 → 0.00°, 0.3 → 0.00°, 0.6 → 0.34°, 0.8 →
180° at 2.56 s, 0.9 → 180° at 2.32 s, 1.0 → 180° at 2.20 s** (34.97° by the end of the second second).
The mild end was measured first and the asserted bracket is the measured one: 0.2 of pedal never leaves
level, 1.0 goes over. `tests/scenario/rollout.test.ts` pins both ends, plus the mechanism: the same full
pedal with the brake released never exceeds **0.00°**, because braking puts the fore-aft load on the
0.12 m nose arm — the only one ahead of the CG once the mains sit 23 mm behind it — and the steering
wheel then rolls the airframe over the outer main. That is the owner's "si lo giras con mucha fuerza se
puede volcar", and nothing was made stable to hide it.

**Where L20's numbers do not reproduce, and why it matters.** L20 recorded 66–88° of roll at 5 m/s with
2 s of pedal and 180° from full pedal at taxi speed, and those numbers are the **0.094 m** mains' arm's
behaviour: with it, 2 s at 5 m/s rolls 179.7° at 0.1 of pedal and 180° at 0.2. On the settled 0.023 m
geometry the same entry — 5 m/s, no brakes, any pedal — rolls **0.00°**: with the mains under the CG the
nose wheel carries 1.72 N, its lateral grip is `mu · N` ≈ 1.03 N at 0.133 m of height, and that moment
cannot beat the 1.37 N·m the weight restores over the 0.128 m half-track. The instability is real and it
is still the owner's; what changed is which input reaches it (the brake's load transfer, not the pedal
alone) and where in the envelope it lives. This is the one place the brief's received values and the
tree disagree, and the test asserts the tree's measured numbers, not the brief's.

**Verified, all four green.** `npx vitest run tests/render` → 9 files, **152 tests passed**;
`npm test` → 32 files, **431 tests passed** (the replay CPU-time guard passed in-process at 16.3 s of an
18 s budget — the noisy one); `npm run sign-off` → **17 tests passed**; `npm run typecheck` → clean. No
`npm run build`, no `dist/`, no commit, no push, dev server untouched, and `git status` shows no scratch
path: the measurements were taken from `/tmp/rcmeasure/` scripts that are not part of the tree.

**L21** (the reference layout — verbatim):

> "Tienes razón, se extiende un poco más, hazlo como en la foto entonces."

`CABIN_LAYOUT: 'reference' | 'spoken' = 'reference'` in `src/render/geometry.ts`, with both tables in
`CABIN_LAYOUTS`, each commented with its provenance. Fractions of the visible length behind the spinner:

| station | spoken (his instructions) | reference (the factory lateral PNG) |
|---|---|---|
| front ramp begins | 0.2500 | 0.2500 |
| its top (roof's front) | 0.2918 | 0.3000 |
| roof's rear | 0.5116 | 0.3800 |
| rear ramp ends | 0.6040 | 0.4500 |
| wing's leading edge | 0.2918 | 0.3800 |
| roof length | 1 wing chord (0.2082 m) | 0.08 L = **0.0758 m** |
| `roofIsChord` | true | false |

Re-read on the PNG here and agreeing with the parent's numbers (spinner x≈15, tail x≈770 px; the front ramp
0.245, its top 0.298, the roof's rear 0.377, the rear ramp's end 0.444, the wing's leading edge 0.377). Under
the reference layout the roof is **0.364 of the wing's chord** and the wing **overhangs the cabin's rear by
0.1352 m** — the coupling he asked for ("la cabina … tiene como largo el tamaño del ala") is relaxed for this
layout only and kept for the spoken one, which is recorded in both the code comment and the test
(`describe.runIf(CABIN_LAYOUT === 'spoken')`). The shape is unchanged: rectangular flat wing with no notch,
the cabin's width on the hull's, the crown on the wing's top, the black windshield, the reference gear
stations, the mirrored bands.

**Not green.** The switch is in and the new layout tests pass, but four older render assertions still carry
the spoken stations (the glazing's width, the roof's rear fraction, the rear ramp's slope and the stations in
metres), and the twelve scenario/ground assertions from L19/L20 are untouched. `npx vitest run tests/render`
reports **148 passed, 4 failed**; `npm test` **414 passed, 16 failed**; `sign-off` **15/17**; typecheck clean.

**L22** (the switch round closed — and the glazing was a real defect, not a stale assertion):

The ten red render assertions were re-expressed through `CABIN_LAYOUTS[CABIN_LAYOUT]` — every station, run, roof length and wheel-landing fraction now comes from the selected table, both tables stay asserted, and the only `runIf` guards are the two properties that genuinely belong to one layout each (the chord coupling in `spoken`, the aft panes in `reference`) — while the glazing turned out to be neither the spoken roof nor a width problem: its **width was inside the cabin's own skin** (half width 0.052873 m against the cabin's 0.052273 m, 0.6 mm proud, as designed) and its **height was the defect**: the side panes' heads followed the front ramp's line extended 0.0758 m *past its own top* (aft to the wing's leading edge, which is the roof's rear under the reference layout), driving the pane to **0.157076 m against the cabin's 0.099851 m roof (+0.057225 m, 1.19 cabin heights)** — glass floating out of the body and through the wing, and the same extrapolation lifted the frame's rear post to 0.166489 m and broke its roof-band check; fixed in the geometry with `cabinTopAt`, which interpolates the greenhouse's own station table (the ramp where the ramp is, the flat roof aft of it) so the glazing now tops out 4 mm inside the crown. Verified: `npx vitest run tests/render` 9 files, **151 passed, 3 skipped**; `npm test` 32 files, **430 passed, 3 skipped**; `npm run sign-off` **17 passed**; `npm run typecheck` clean (the replay CPU-time guard passed in-process, so no re-run was needed). Flipping `CABIN_LAYOUT` to `'spoken'` leaves every restated assertion green and one *pre-existing* one red — the whole-model length at 0.94699999 m against a bare `> 0.947` on float noise — recorded here rather than fixed by widening it.

**L23** (the owner flies a defect in: "si te detienes completamente en el pasto … el avión sale disparado por los aires"):

> "hay un bug nuevo en el que si te detienes completamente en el pasto, y vuelves a avanzar despacio, el avión sale disparado por los aires."

Reported by flying, not by reading. Reproduced before anything was changed, in this order.

**The reproduction.** One surface in the model (0.6 of tyre friction, 0.03 of rolling resistance — the
values between asphalt and mown grass), so the grass is the strip and what the report pins is the
sequence. Flown exactly as described: a slow taxi turn off the strip at **0.273** throttle and
**-0.572** of pedal for 2.084 s, full brakes to a complete stop for 1.2 s (the airframe ends at
**9.738e-7 m/s**, 1 µm/s), then the throttle opened gently — **0.191**, a fifth of the lever — with the
feet off. Steps are the core's fixed 1/250 s.

| step | t (s) | airspeed | alpha / beta | climb | pitch rate | mains / nose load |
|---|---|---|---|---|---|---|
| 821 (last brake step) | 3.284 | 9.7e-7 m/s | 0.00° / -0.05° | 8.5e-8 m/s | -7.1e-7 rad/s | 4.37 / 4.37 / 1.96 N |
| 822 (first gentle step) | 3.288 | 9.7e-7 m/s | **40.02° / -82.19°** | 2.7e-2 m/s | **+1.186 rad/s** | 9.06 / 9.06 / **0.00** N |
| 824 | 3.296 | 2.5e-2 m/s | 87.67° / 0.00° | **0.962 m/s** | **+44.26 rad/s** | **133.06 / 133.06** / 0.00 N |
| — | 6.084 | — | — | **16.7 m/s max** | — | flying, 90.0° of pitch, 9.5 m of CG height |

At 0.3 of throttle the same sequence reaches `NaN` at step 823. The divergence step is **822**, the
first gentle-throttle step; the altitude it gains is 9.5 m.

**The mechanism, named with numbers.** Three coplanar contacts cannot put an airframe on a plane
exactly, so the solve repairs the residue through the contact's normal rate: after the stop a main sits
3.3e-9 m above the plane and the other 4.1e-9 m below it, and `4.1e-9 / 0.004` is **1.03e-6 m/s**. The
two heights straddle the plane in opposite directions, so that pair of repairs is a **rocking**, not a
sink — measured on the step after the stop, roll rate **-7.27e-6 rad/s** with the CG carrying
(1.0e-7, -9.65e-7, -8.5e-8) m/s — and nothing in the friction damps it, because all three contact points
are at rest: their tangential slips are 2.2e-9 to 9.0e-9 m/s. The solver's premise was *"a resting
contact is repaired to the plane"*; the physical rule is *"a parked tyre holds statically, so a resting
airframe is at rest, not creeping"*. That 1 µm/s residue was then read by `forces.ts` as a **direction**:
`atan2(-w, u)` gave 40.02° of attack and -82.19° of sideslip out of numerical dust, and the propeller's
slipstream term — `q · slipstream`, with the slipstream factor normalised on the *axial* dynamic
pressure and multiplied by the *freestream* one — turned it into **8.60 N·m** where the jet itself
delivers 3.2 Pa: `q = 5.81e-13 Pa`, factor `5.10e14`, product `296 Pa`. Over the airframe's
`Iyy = 0.0273 kg·m²` that is 296 rad/s², so one step lifts the pitch rate from -7.1e-7 to 1.186 rad/s,
unloads the nose wheel and hands the ground a rotating airframe to answer; two steps later the moment is
**301.5 N·m** at 87.67° of attack, the mains carry 133 N each on a 10.7 N airframe, and the wheels throw
it up at 0.96 m/s. It is not a wall clock, not a per-frame delta, not the brake crossing the throttle,
and not the 9.8° tip-back margin: the tip-over the owner ruled on in L20 is a different, expected
behaviour and is untouched.

**The fix, in the contact solver.** `src/core/ground.ts`: a contact set whose three points are all
inside `REST_SPEED_M` = **10 µm/s** is held exactly still — zero velocity, zero rates, the same zero an
untouched trajectory has, which is the state `forces.ts`'s own zero-airspeed guard is written against.
Ten micrometres per second is a thousand times the rocking the repair manufactures and a thousandth of
the slowest motion the model is asked to resolve (§7.8's 1.5 m/s walking pace, the 3 m/s taxi).
`resolveGround` is still pure and still deterministic, the fixed step is untouched, and the resting rule
needs all three wheels in the contact set, so a tail-low airframe on two wheels keeps the pitch rate
that brings its nose down.

**The regression.** `tests/scenario/rollout.test.ts` → *stops completely on the grass, then rolls off
again without leaving it*: the sequence above, asserting an **exact** rest at the stop (velocity and
rates `toBe(0)`), then a smooth roll-off to 3.499 m/s with the climb under **0.01 m/s**, the CG within
**1 cm** of the height it stopped at, |pitch| under **0.1°**, |pitch rate| under **0.01 rad/s** and every
wheel on the plane throughout. `tests/unit/ground.test.ts` adds the contact-level pair: the nanometre
rock reports exactly zero (it answered 3.34e-6 m/s and -2.50e-5 rad/s before), and a 0.1 m/s roll or a
tail-low two-wheel airframe is **not** latched. RED observed before the fix: the scenario fails on the
rest assertion with 8.354e-7 m/s of creep, and with that assertion out of the way on 16.7 m/s of climb
against a 0.01 m/s bound; the unit test fails with 3.3358e-6 m/s against 0.

**Nothing else moved.** Every other number in this document and in §7.8 is the one it was: the takeoff
run and rotation, the landing, the 1.5250 / 5.9685 / 10.4992 m stops, the 0.10 mm and 0.37 mm drift
runs, the 2.20 s tip-over, the drop's 2.18e-4 m of penetration. The one measurement that changed is the
sweep study's: a ten-second rest now drifts **exactly 0** from 20 sweeps up (it was 9.20e-12 m at twenty
and 1.97e-16 m at thirty), and below twenty sweeps the unconverged residual exceeds the resting
resolution and creeps 2.97e-4 m in ten seconds — recorded, and not hidden behind a widened band.

**What this does not fix, said out loud.** The amplifier is aerodynamic, and it is still there. The
tail's moment is built as `q · slipstream`, and `tailSlipstreamFactor` is measured against the *axial*
dynamic pressure while it is applied to the *freestream* one, so the tail is credited with `sec²α · sec²β`
times the jet's own dynamic pressure whenever the airspeed's *direction* stops meaning anything. The
contact residual was one way to reach that state; a hand-written one is another, and it still launches —
measured, the wheels 1e-4 m below the plane at rest with 0.12 of throttle gives **16.5 m/s** of climb in
0.37 s, because the repair velocity there is 0.025 m/s, above any resting resolution. The aero fix was
implemented and measured: `qTail = q_axial · slipstream + q_transverse`, which cures every seed in the
same sweep (the 16.5 m/s becomes 0.00, the 1 µm/s stop becomes 0.018 m/s) and is the algebra the disc was
derived with. It was **withdrawn**, not forgotten: `zeroLiftPitchMoment` in `src/core/trim.ts` derives
`Cm0` from the freestream form, and `tests/unit/forces.test.ts` and `tests/unit/trim.test.ts` pin that
balance to 5e-13 — the change is a trim re-derivation, costs the tail 1.9 % of its authority at 8° of
attack and 4.3 % at 12°, and takes the hands-off takeoff at 0.8 of throttle with it (`tests/demo.test.ts`
and `tests/scenario/takeoff.test.ts` both go red). Those three files are outside this round's edit
surfaces, so the amplifier is recorded as a follow-up with its measurement, and the seed it grew on is
what this round removed.

**L24** (T15: the section family, measured off the builder's plan instead of guessed).

The owner added the plan the Ranger copies: `Reference/Hostettler_Cessna_150_merged.pdf`, the Cessna
150/152 "AeroBrat" by Wendell Hostettler, two pages. Its **own title block** reads *Span 120"*, *Length
86.7"*, *Weight 24–26 lbs*, *Wing Area 2208 sq.in.*, *Power 2 to 4 h.p.*, *Scale 30%* — so it is a 3.05 m
model at 30 % of a Cessna 150, **not** the 1016 mm (40 in) / 1:12 the task body states. Only *ratios*
transfer, so the brief's arithmetic still holds: a ratio of the span times the Ranger's 1.22 m.

**How it was read.** The sheet is drawn rotated 90° (the title block and every annotation need the page
turned clockwise) and has no extractable text, so it was rasterised with `mupdf` (5987 × 13914 px per
page) and both read as images and measured with a pixel trace: for every column of a rotated drawing the
outer edge of the blue ink gives the half width at that depth, `b − r > 55` on the RGB triple separating
ink from the sheet's show-through. The formers are annotated **"Section F3 (shown at true length)"**, so
their own proportions are a measurement rather than an impression; other views say "not to scale" beside
them, and the plan's plan view draws its tailplane with break marks.

**The formers, as measured** (`W` is the section's **half** width, which is what a half-section about the
drawn centreline measures; the sheet marks that line `€ = center line`):

| former | depth | half width | depth / halfW | shoulder | belly | flat crown | flat side |
|---|---|---|---|---|---|---|---|
| F2A (cabin) | 1548 px | 862 px | 1.80 | 0.69 W | 0.94 W | ≈0.20 W | 20 % of depth |
| F2 (cabin) | 1464 | 804 | 1.82 | 0.80 W | 0.82 W | ≈0.00 W | 34 % |
| F1 (firewall/cowl) | 1373 | 788 | 1.74 | 0.75 W | 0.93 W | 0.18 W | 18 % |
| aft D | 1166 | 672 | 1.74 | 0.88 W | 0.69 W | 0.33 W | — |
| aft E | 1123 | 667 | 1.68 | 0.94 W | 0.88 W | 0.00 W | — |
| aft F | 1129 | 555 | 2.03 | 0.94 W | 0.94 W | — | — |

The two radii are least-squares fits to the traced outline over the top and bottom fifths of each section,
`width(d) = (W − R) + √(R² − (R − d)²)`; the flat runs are where the half width stays within 3 % of its
maximum. The family is therefore a **rounded crown** (a shoulder of seven to nine tenths of the half
width, leaving a flat at the top of a fifth to a third of it), a **near-vertical slab side** over 20–35 %
of the depth, and a **wide belly radius** that turns the section under — not one corner radius.

**What changed in the code.** `FuselageStation` and `FuselageSection` carry `shoulder` and `corner`
separately, both measured against *the section's own* half width as the plan measures them;
`fuselageSectionRadii` clamps them once so the ring, the clearance function and the tests cannot disagree
about the skin; `fuselageRingPoints` builds the crown's short flat, the shoulder arc, the slab and the
belly arc in the same 23-point order (so every painted band still addresses the same surface); and
`fuselageClearance` is the exact distance to a rounded rectangle with a different radius at each corner.
The navy stripe and the two door posts are clamped to the slab each station actually has, because the new
radii eat into the belt line near the tail.

| the cabin's section (t = 0.5) | before | after | the plan |
|---|---|---|---|
| shoulder (crown) radius / half width | 0.35 | **0.75** | 0.69–0.80 (F2A/F2) |
| belly radius / half width | 0.35 | **0.80** | 0.82–0.94 |
| flat crown run / half width | 0.65 | **0.25** | 0.18–0.31 |
| flat belly run / half width | 0.65 | **0.20** | ≈0.06–0.20 |
| flat side / depth | 0.66 | **0.24** | 0.18–0.34 |
| depth / half width | 2.04 | 2.04 | 1.68–2.03 |

The greenhouse keeps its **own** rounded rectangle (`CABIN_CORNER_TO_HALF_WIDTH`, 0.35 of its half width —
that constant was declared and unused until now): its flat roof and roof band are the cabin's, and the
hull's new radii are the fuselage's. `CabinDimensions.corner` therefore comes from that constant instead
of the hull's table, and the test that compared it to the hull's corner now states what the round meant.

**What else the plan settles, and what it does not.**

- **The wing's planform** (page 2's panel drawing, one panel with the dihedral fill at its root): a
  **straight, unswept leading edge**; constant chord over the inboard ≈0.4 of the semi-span, then a mild
  taper to **0.77 of the root chord** at 0.78 semi-span; a rounded tip corner of roughly a tenth of the
  chord. It is *not* the pure rectangle the owner asked for, and his instruction wins: the model keeps
  `WING_TAPER_RATIO = 1` and the 0.09 tip corner. The chord it implies is 0.153 of the span
  (2208 sq.in. over 120"), i.e. **0.187 m** on the Ranger against the model's published 0.208 m
  (0.171 of the span) — the published area and span are facts and were not moved.
- **The tailplane** (its own drawing, two halves with a hinge line): a straight unswept leading edge, a
  straight trailing edge, **rounded tips**, span over mean chord ≈ **5.0**, and an elevator of ≈0.48 of
  the local chord. The model's span/mean chord is 4.92 and its elevator is 0.56 of the root chord, so the
  planform agrees and the surface is a little larger.
- **The fin**: a swept leading edge with a **vertical rudder hinge** and a small dorsal fillet, which is
  what the model builds; no dimension on the sheet lets its height be read, so the published vertical tail
  area still sets it. The side view's fin is drawn at a different scale from the formers (which are marked
  "at true length") and carries no station grid.
- **Not readable off the plan**: the wing's leading-edge station against the fuselage (the plan view draws
  the fuselage and the tailplane but no wing, and the side view only sketches the saddle block); the
  tailplane's span as a ratio of the wing's (its drawing is a parts pattern with break marks, not a
  three-view); the fin's height; and the three gear stations (the legs appear only in detail drawings).
  All four stay on the owner's instructions and the data file — his stations win where the sheet is silent.
- **The cabin's proportions, with the sheet's own scales.** The plan view gives width/length = 0.154 and
  the side view depth/length = 0.140, i.e. **width 0.111 and depth 0.101 of the span** → **0.135 m and
  0.123 m** on the Ranger, against the model's 0.107 m and 0.1145 m. The formers' own depth/half width of
  1.68–2.03 says the section is about as deep as it is wide (0.85–1.0); the model is 1.07. Both are within
  the sheet's hand-drawing error of each other, so the width and height ratios of the hull were **not**
  moved: they are declared ratios of two published dimensions (the propeller's diameter and the wing's
  chord), and moving them would move the cabin, the canopy, the strut roots and the gear fittings with no
  instruction from the owner.

**Test-first, observed.** Six new claims were written before the table and, run against the base commit's
geometry in a scratch tree in `/tmp` (the base file plus a shim returning its single 0.35-of-half-width
radius through the new helper), they failed as: `expected 0.35 to be greater than 0.65` (the crown's
shoulder), `expected 0.35 to be greater than 0.6` (the belly's radius), `flat side at t=0.072: expected
0.6322488038277513 to be less than 0.6` (the slab was 63 % of the depth), `expected 23 to be 24` (the ring's
sample count), `expected 0.15909090909090917 to be greater than 0.2` (the shoulder did not grow from the
cowl to the tail), plus the three older claims the new family invalidates — `expected 0.07144478688524591 to
be less than 0.04351311475409837` (the old flat side), `expected 0.3949771689497717 to be greater than 0.55`
(the tail's belly radius) and `expected 0.3571428571428571 to be close to 0.35` (the cabin's own corner).
Green after: `tests/render/airframe.test.ts` **73 passed, 3 skipped**.

**Verified.** `npx vitest run tests/render` → 9 files, **160 passed, 3 skipped**; `npm test` → 32 files,
**442 passed, 3 skipped**; `npm run sign-off` → **17 passed**; `npm run typecheck` → clean. The uneditable
`tests/render/geometry.test.ts` passes 18/18, so the published span, tail span, fin height, wheel radius,
track and overall length are where they were, and both cabin layout tables and the mirrored bands are
untouched. No `npm run build`, no `dist/`, no commit, no push, and the dev server was never touched.

**L25** (T16: the owner's ruling on the plan's three proportions, and the divergence it accepts).

> "A ver aplica las tres entonces, lo que yo quiero es que se parezca lo más posible..."

Three numbers the builder's plan disagrees with the model on, all applied to the **visible mesh** and
all declared as shares of the **published wingspan**, never as typed metres:

| proportion | before | now | declared ratio | where the ratio comes from |
|---|---|---|---|---|
| the hull's width (the cabin follows it) | 0.1067 m — 0.42 × the published 0.254 m propeller | **0.1354 m** | `FUSELAGE_WIDTH_TO_WINGSPAN` = **0.111 of the span** | the plan view: width/length 0.154 ÷ its own span/length 1.384 |
| the cabin's depth (the hull's at the cabin) | 0.1145 m — 0.55 × the published 0.2082 m mean chord | **0.1232 m** | `FUSELAGE_HEIGHT_TO_WINGSPAN` = **0.101 of the span** | the side view: depth/length 0.140 ÷ the same 1.384 |
| the wing's chord | 0.2082 m — published area ÷ published span | **0.1867 m** | `WING_CHORD_TO_SPAN` = **0.153 of the span** | its title block: 2208 sq.in. over 120" |

His metres win over his percentages, and one of them needed the conversion: the hull is **26.9 %**
wider, not the ~17 % the message reads, because 0.135 m against 0.1067 m is 1.269. The depth is
+7.6 % and the chord −10.3 %, as he said. `FUSELAGE_WIDTH_TO_PROP_DIAMETER` (0.42) and
`FUSELAGE_HEIGHT_TO_WING_CHORD` (0.55) are gone: no dead ratio is left behind, and the L7 table's
`cabin depth / overall length` and `fuselage width / depth` rows are superseded by the one above.

**⚠ The divergence, stated as loudly here as it is in the code.** `geometry.wingArea` (0.254 m²) is a
published fact and the **lift model reads it** — `src/core/forces.ts`, `src/core/aero.ts`, the stall
speed and every band of §7 — while the drawn panel now carries the plan's chord, i.e.
1.22 × 0.1867 = **0.228 m²**. The visible wing is **10.3 % smaller** than the wing that flies. That is
accepted *for now*, for visual fidelity, as his sentence reads. The alternative — re-deriving
`wingArea` from the visible chord, i.e. 0.228 m² — would move the lift coefficient the model needs at
a given speed, the 7.3 m/s stall speed, the takeoff run and the whole measured set, and it is **the
owner's separate decision, not a rendering one**. Nothing in this round touched the data file.

**What else moved as a consequence, with the numbers.**

- **The crown rose 7.6 mm** (0.0996 → 0.1072 m): the deck is a fraction of the hull's depth and the
  greenhouse above it 0.42 of that depth, so both read the deeper hull. The cabin's own height went
  0.0481 → 0.0517 m, and the wing's mid-plane follows the crown, as it must — the cabin's highest
  point is still the wing's highest point, asserted on the mesh at the new proportions.
- **The section is now about as deep as it is wide** (0.86, where it was 1.07): the plan's formers
  read 0.84–1.02 (depth 1.68–2.03 half widths), so the hull that was a deep box is the plan's shape.
  The test that said "the cabin is deeper than it is wide" now states the plan's band, and says so.
- **The straight side is a tenth of the depth, not a quarter** (24 % → 10.3 % at the cabin, 8 % at
  the widest stations): the two radii are shares of the *half width* and the section is no longer
  deeper than wide, so they eat more of the depth. This is arithmetic, not a loosening: the plan's
  own 3 %-width trace reads 18–34 % because it counts the stretch of each arc that has not yet
  dropped 3 % of the width — about a fifth of a half width a side — and the test now asserts the
  straight run **exactly** (`depth − shoulder − belly`) inside a 5–15 % band.
- **The wing's trailing edge moved forward 21.5 mm, so the "vuelo" over the rear ramp is gone**:
  his stations did not move (0.25 / 0.30 / 0.41 / 0.50 L, the leading edge on the windshield's end),
  so with the shorter chord the trailing edge lands at 0.4971 L against the ramp's 0.50 L — the ramp
  now ends **2.7 mm past** the trailing edge, where the published chord gave 0.019 m of overhang.
  Recorded, not tuned: bringing it back would move a station he set, and that is his call. The test
  that measured the sliver now measures its absence and says why.
- **The spoken roof shortened with the chord it is defined by**: one chord by rule, so 0.5116 →
  **0.4889 L** (0.1867 m), and `CABIN_LAYOUTS.spoken.roofRear` records the same arithmetic it always
  did. `roofLength` now reads the *visible* chord; it still read the published mean chord after the
  first wiring pass, and the spoken-layout run is what caught it (`expected 0.5116487025464366 to be
  close to 0.4889066525871172`).
- **The strut roots moved outboard 14.4 mm** with the hull's half width, and their fore-and-aft
  separation narrowed 0.079 → 0.067 m with the chord (0.18 of the root chord each side); the tip
  station, 0.3 chords behind the leading edge, moved 10 mm aft. `fuselageClearance` keeps every root
  inside the 5 mm band the test allows, on the new, more rounded section.
- **The section's thickness stays a tenth of the published mean chord** (0.0208 m), which is now
  11 % of the chord of the panel it is drawn on. Left alone deliberately: re-basing it is a visual
  knob nobody asked to turn, and the one-line note in `WING_THICKNESS_TO_CHORD` says so.

**Test-first, observed.** The three proportions, the divergence and the two invariants were written
first, with the three ratios declared but not yet wired, and run against the base mesh: the hull's
width `expected 0.10668 to be close to 0.13542`, the depth `expected 0.11450819672131149 to be close
to 0.12322000000000001`, the chord `expected 0.20819672131147543 to be close to 0.18666`, and the
divergence `expected 0.254 to be close to 0.2277252`. Green after the wiring, and two further
failures it caused were caught and fixed rather than re-banded: the flat side at `t=0.072`
(`expected 0.09649817613340264 to be greater than 0.1`) and the cabin's slab
(`expected 0.012108499999999994 to be greater than 0.01755885`), both the consequence in the list
above.

**Both cabin tables stay coherent.** With the switch flipped to `'spoken'` the render suite fails
**exactly the two tests HEAD's own geometry already fails there** (`is as long as the published
overall length…`, `expected 0.946999990885192 to be greater than 0.947`, and the overhang test, whose
claims are the reference layout's by design) — no new incoherence, and the spoken roof is still
exactly one chord, now the shorter one, so `tests/render/geometry.test.ts` was updated in the same
round (`tests/render/airframe.test.ts` 82 tests, `tests/render/geometry.test.ts` 21).

**Verified.** `npx vitest run tests/render` → 9 files, **169 passed, 3 skipped**; `npm test` → 32 files,
**451 passed, 3 skipped**; `npm run sign-off` → **17 passed**; `npm run typecheck` → clean. No
`npm run build`, no `dist/`, no commit, no push, and the dev server was never touched.

**L26** (the tyre's bead rings, removed — the owner's words, verbatim):

> "Eliminalos y también agrega que los flaps tengan movimiento visible, en el hud aparece que estan
> en aterrizaje o despegue o limpios pero no se ven en el modelo, el feedback visual es importante
> para mi"

L7's detail pass added "the tyre's sidewall beads": `tyreGeometry` revolved the tyre's profile and
then merged two `TorusGeometry(radius * 0.87, radius * 0.055, 4, 32)` rings into it, one at each
`±halfWidth * 0.55`. They are gone, and the reason below is measured on the mesh rather than argued
from the intent.

**What the geometry actually did.** A `TorusGeometry` is already built round the **+z** axis, which
is the wheel's axle in these local axes — and the old code then rotated it by `Math.PI / 2` before
placing it. That quarter turn stood each ring **across** the tyre instead of in its sidewall: the
Ranger's wheel assemblies reached **±0.03283 m** along the axle on a tyre that is `0.0126 m` half
wide, i.e. a hoop **20.2 mm** out of each side of every wheel, and the Cub's `0.0794 m` balloon
tyres reached **±0.09310 m**, i.e. **57.4 mm** out of each side. Laid flat the ring would not have
shown either: its outer radius is `0.925` of the tread while the profile puts the sidewall at
`0.97`, so the "bead" also lived inside the rubber. It read as a stray hoop wherever it was seen,
and a detail that never reads as moulded rubber is cost and confusion, not fidelity — which is why
nothing decorative took its place.

**What replaced it: nothing, on purpose.** `tyreGeometry` is now exactly one `LatheGeometry` of the
profile it always had — no second surface, no cap, no ring — and the profile itself did not change,
so the tread is still the published radius, the shoulder still rounds, and the hub still shows
through. The Ranger's model is **30 meshes in both trees**, and **18,560 vertices** where it had
**27,323**: the 8,763 that left are exactly `3 × (3,264 − 343)`, the two rings' 1,536 per wheel plus
the difference between the old merged triangle soup and the lathe's own indexed vertex ring.
**17,531 vertex and colour lines and all 335 dimension numbers are identical to the last digit** —
the change is the tyre and nothing else (see `odd/tasks/pa18-super-cub.md` L9 for the differential
and the flap that landed with it).

**The guard is a count, not a screenshot.** A tyre's vertex count is now asserted where the mesh is
built: one lathe of `WHEEL_SEGMENTS` around the seven-point profile is `(48 + 1) × 7 = 343`
vertices, on the mains and on the third wheel, of both airframes. A ring added to any tyre makes
that fail before it can reach the owner's screen. The full verification is in L9 of
`odd/tasks/pa18-super-cub.md`, which ran it: `npx vitest run` **610 passed | 3 skipped**, `npx tsc
--noEmit` exit 0, `npm run sign-off` **17 passed**.
