# Scene terrain — v1 M2, slice 3

Feature: the world the aircraft flies in becomes an RC flying field instead of a plane with a strip
on it. The owner finished judging the airframe and moved on to the terrain; he chose the terrain over
a second aircraft. Everything here keeps slice 1's acceptance criterion intact — "a pilot can judge
height and distance over the strip; the horizon is never ambiguous" (`src/render/world.ts`) — and every
element earns its place as a visual cue: a mown grass runway with real dimensions, a tree line and
scattered trees around a cleared infield, low hills behind the fog so the horizon has structure, and
the furniture of a model field (wind sock, perimeter fence, pit tables, pilot stations).
Reference: `src/render/world.ts` (the world this slice replaces), `src/core/ground.ts` (the ground plane
the contact model flies), `src/core/atmosphere.ts` and `src/app/flight.ts` (the live wind the wind sock
has to show), `odd/tasks/render-3d.md` (slice 1: the field, the fog, the shadow) and
`odd/tasks/airframe-fidelity.md` (slice 2: the aircraft that flies here).

## Specs

**S1 — The owner chose the terrain, not the SuperCub.**
> "luego vamos a decidir si detallamos el terreno en el que estamos... personalmente me gustaría o detallar el terreno o agregar el PA18 SuperCub"

Consequence: this slice is the field and nothing else. The aircraft, the core, the data files and
`src/app/` stay untouched; no second airframe is modelled.

**S2 — "Detallar el terreno" means a real place a model flyer would recognise.**
> "detallar el terreno en el que estamos"

Consequence: the strip becomes a **mown grass runway** — the owner calls the off-strip ground "el
pasto" and lands there, and a grass strip is what a model field has — with the asphalt strip kept
reachable behind an exported constant the way `CABIN_LAYOUT` selects the cabin table in
`src/render/geometry.ts`. The surface choice is one declared constant, and which one is the default is
said out loud.

**S3 — Real field dimensions, from exported constants, with markings that stay legible.**
> "a pilot can judge height and distance over the strip; the horizon is never ambiguous"

Consequence: the strip is long and wide enough to be a field runway, its length and width are exported
constants, the centreline dashes and threshold bars are kept, and the mown-versus-rough contrast
between the strip and the surrounding pasture carries the strip's identity where paint on grass cannot.

**S4 — A tree line and scattered trees around a cleared infield, deterministic and instanced.**
> "detallar el terreno"

Consequence: no tree stands inside the cleared infield the strip sits in; the trees come from a seeded
generator (`Math.random` is never called), so two builds are identical; and every tree is an instance,
so hundreds of them cost a handful of draw calls.

**S5 — Distant relief behind the fog, so the horizon has structure instead of a hard edge.**
> "the horizon is never ambiguous"

Consequence: a ridge line of low hills beyond the field, low enough and near enough to read as a
skyline, far enough that fog blends its crest into the sky colour, and never extending past the fog's
own far distance — so nothing opaque can draw a hard edge at the horizon.

**S6 — Field furniture, each piece cheap and honest.**
> "detallar el terreno"

Consequence: a wind sock that shows the live wind the simulation already models, a perimeter fence, a
pit/tables area and the pilot stations. Anything that cannot be seen from the flying area is not drawn,
and every repeated piece is instanced or merged.

**S7 — Nothing lies about the physics: the ground plane the wheels touch never moves.**
> `src/core/ground.ts`: "The ground: the plane `z = 0` in NED. Height above it is `-z`."

Consequence: the visual ground stays on that plane, and the strip's own surface (and its markings) sit
**exactly** on it — a decal resolved by a depth offset, never a raised mesh — so the contact model's
plane and the surface a tyre appears to roll on are the same plane, with no step for the core to
discover.

**S8 — The repository stays text-only, except the airframe's own image assets.**
> "the airfield stays code-generated: no image file, no data URL, no canvas-generated image, no
> external asset or CDN in the scene. The airframe may carry versioned image assets — textures and
> livery — with their provenance and licence noted per file; licences are deferred while nothing is
> published and must be settled before any public release."

Consequence: the narrowing is `docs/adr/0005-model-fidelity-and-appearance.md`, because the visual
ceiling came from this rule and not from the renderer. Forbidden **everywhere**, the airframe included:
a `data:` URL, an external fetch or anything served from a CDN, and a texture drawn on a canvas at
runtime — the airframe's exemption is an exemption for a *file* in the tree, never for a hole in the
rule. Allowed, and only here: an image file under `src/assets/airframe/`, loaded as a file by the
airframe's own modules (`src/render/geometry.ts`, `src/render/airframe.ts`), with its source,
provenance and licence noted beside it; a mesh file stays refused even there, because this is textures
and livery, not a model pipeline. The airfield keeps generating its own: the mown grass texture is a
seeded `DataTexture` like the existing grass, the trees, hills, fence and furniture are geometry built
in code. `tests/render/architecture.test.ts` fails on an image file outside that directory, on a mesh
file anywhere, on a file-sourced image reference in any module that builds the airfield, and on a data
URL, a canvas texture or an external URL anywhere in `src/`.

**S9 — The field costs what a field should cost.**
> "keep the per-frame path allocation-free, instance everything that repeats, and report the final
> draw-call and triangle budget against what the scene had before"

Consequence: repeated pieces are `InstancedMesh` or merged geometry, the world is built once, and the
scene's draw calls and triangles are pinned as an asserted ceiling with the before-and-after numbers
written down.

**S10 — Test-first for every claim that is testable.**
> "Test-first for every claim that is testable: determinism (two builds identical), no image assets in
> the airfield — its textures stay seeded `DataTexture`s, with the airframe's own versioned image files
> the sole exception (S8, ADR 0005) — the strip's dimensions as declared constants, the trees avoiding
> the infield, the ground height at the wheels' contact points, the fog/horizon relationship, and the
> scene's budget as an asserted ceiling."

Consequence: `tests/render/world.test.ts` (new) pins all seven; `tests/render/architecture.test.ts`
gains the text-only scan. Each RED assertion is reported in the log.

## Tasks

| ID | Task | Specs | Route | Commit |
|---|---|---|---|---|
| T1 | Feature document: the owner's request verbatim, the acceptance criterion, the surface default | S1, S2 | worker | `—` |
| T2 | The strip: a mown grass runway with exported length and width, the mown texture generated in code, the markings kept, and the asphalt surface behind an exported switch | S2, S3, S8 | worker | `—` |
| T3 | The field: a cleared infield, a seeded tree line plus scattered clumps as two instanced meshes, and the distant ridge line that fades into the fog | S3, S4, S5, S9 | worker | `—` |
| T4 | The furniture: a wind sock driven by the live wind, a perimeter fence, the pit tables and the pilot stations, instanced or merged | S6, S9 | worker | `—` |
| T5 | The physics: the strip and its markings kept exactly on the contact plane, with no raised surface | S7 | worker | `—` |
| T6 | Tests: new `tests/render/world.test.ts` for determinism, dimensions, trees, ground height, fog/horizon and the budget; the text-only scan in `tests/render/architecture.test.ts` | S10 | worker | `—` |
| T7 | Verification: `npx vitest run tests/render`, `npm test`, `npm run sign-off`, `npm run typecheck`, and the dev server re-serving the changed modules | S10 | worker | `—` |
| T8 | The owner's eyes in the browser: does the field read as his field, and does the grass strip look right | S2 | humano | `—` |

Dependencies: T1 → T2 → T3 → T4 → T5 → T6 → T7. T8 is the owner's, because "reads as a real place" is
not a test.

## Log

**L1** (the owner, verbatim, and the reason this slice exists):

> "luego vamos a decidir si detallamos el terreno en el que estamos... personalmente me gustaría o detallar el terreno o agregar el PA18 SuperCub"

He chose the terrain. The world this slice starts from draws a ground plane with a code-generated
grass texture, a 120 m × 6 m asphalt strip, fog into the sky colour, and one sun with a shadow and
ambient light. Its own comment records the criterion it was built for: "a pilot can judge height and
distance over the strip; the horizon is never ambiguous".

**L2** (T2–T7 implemented; the commits are the parent's, so the rows stay at `—`).

The field, piece by piece. All of it in `src/render/world.ts`, with the browser's one seam in
`src/render/viewer.ts`; `src/render/frame.ts` was in the surfaces and did not need to change.

| what | how it is built | the constants it is held to |
|---|---|---|
| strip | one flat quad on the contact plane, mown grass by default, with its mowing texture generated in code | `STRIP_LENGTH_M` 180, `STRIP_WIDTH_M` 12, `STRIP_NEAR_X` -30, `STRIP_SURFACE` `'mownGrass'` |
| asphalt | the slice-1 surface, kept behind `STRIP_SURFACE = 'asphalt'` and `STRIP_SURFACES` (the `CABIN_LAYOUT` pattern) | one constant, no code change |
| markings | edge lines, centreline dashes (4 m every 12 m) and four threshold bars an end, as queued geometry with world-metre UVs | `STRIP_LENGTH_M`, `STRIP_WIDTH_M` |
| mown texture | a 64×64 `DataTexture` with two mowing bands per 4 m tile, seeded LCG, no canvas and no image | `MOWN_TILE_M`, `MOWN_BANDS` |
| pasture | the same noise as before, kept darker than the mown strip so the contrast reads | `pastureTexture` |
| trees | a two-row tree line outside the fence on both sides and round both ends, plus 26 scattered clumps on a ring; trunks and crowns as two `InstancedMesh` | `TREE_SEED` 0x5eedf13d, 377 trees, `INFIELD_HALF_WIDTH_M` 80, `INFIELD_MARGIN_M` 30, `TREE_HEIGHT_MIN_M`/`MAX_M` 7/13 |
| ridge | a ring of low hills from the plain at 420 m up to an undulating crest at 760 m, 96 segments, one mesh | `RIDGE_HEIGHT_M` 70, `RIDGE_INNER_RADIUS_M`, `RIDGE_CREST_RADIUS_M` |
| fence | posts as one `InstancedMesh` (170 of them), two rails a side as one merged box mesh | `FENCE_NEAR_X`, `FENCE_FAR_X`, `FENCE_HALF_WIDTH_M`, `FENCE_HEIGHT_M` |
| pit area | three tables with benches and legs, on the strip's west side, one merged mesh | fixed offsets from `STRIP_NEAR_X` |
| pilot stations | five low blocks along the west edge, one `InstancedMesh` | `PILOT_STATION_OFFSETS_M` |
| wind sock | a pole and an open, tapered sock on a pivot at the top of it; `setWind` takes the core's NED wind and points it downwind, hanging it in calm and lifting it out at `WIND_SOCK_FULL_SPEED_M` | `WIND_SOCK_FULL_SPEED_M` 6, `WIND_SOCK_POLE_M` 5 |

**Decisions worth arguing with, all of them recorded next to the code.**

- **The strip sits *on* the contact plane, not above it.** Every strip and marking vertex is at y = 0,
  the same plane `src/core/ground.ts` flies (`z = 0` NED → `y = 0` three), and the decal is resolved by
  `polygonOffset` (-2 for the surface, -4 for the paint) instead of by lifting a mesh. A 1 cm raised
  strip would be a step the contact model does not know about; this one cannot drift, because a test
  reads every vertex and demands exactly 0.
- **Grass is the default and asphalt is the switch.** The owner lands on "el pasto"; `STRIP_SURFACES`
  keeps both, and `buildWorld({ surface: 'asphalt' })` builds the old runway without a code change. The
  markings are the same geometry on both surfaces — on grass they are the white markers a field has.
- **The mown/rough contrast is the strip's identity on grass.** The mown texture is measurably lighter
  than the pasture (a test demands more than 10 levels of mean green between them) and it is banded, so
  the strip reads from the air and not only on the ground.
- **The ridge is inside the fog on purpose.** Its farthest vertex is 760 m against `FOG_FAR_M` 900, so its
  crest is already about 83 % sky colour: structure on the horizon, and no hard edge anywhere. A test
  measures the farthest vertex rather than trusting the constant.
- **The tree line is a line and the clumps are woods.** Both sides must have more than 80 trees and both
  ends more than 20, so a future seed cannot quietly decorate one side of the field.
- **The wind sock is told the air, and the viewer is told where the air is.** `Viewer` takes a provider
  (`air: () => Atmosphere`, default still air) and refreshes the sock twice a second, so a wind toggle
  while flying is seen and the per-frame path allocates nothing on the frames in between.

**Measured cost, before and after.** The slice-1 world was **3 draw calls and 48 triangles** (one
4 km ground plane, one asphalt quad, one markings mesh of 22 quads at 2 triangles each — counted from the
base commit's geometry). The field is **12 draw calls and 17 524 triangles**: ground 2, strip 2,
markings 46, trunks and crowns 377 instances each (~7 540 tris each), ridge 192, fence posts 2 040, fence
rails 96, pit tables 252, pilot stations 60, pole 24, sock 16. Both numbers are pinned as ceilings in
`tests/render/world.test.ts` (16 draw calls, 40 000 triangles). One `buildWorld()` is **1.3 ms** at
startup on this host; it is built once, and nothing is rebuilt per frame. Not measured: GPU time and fill
rate, because this host has no browser.

**Test-first, observed.** `tests/render/world.test.ts` was written before the field:
`npx vitest run tests/render/world.test.ts tests/render/architecture.test.ts` failed **10 of its 13**
tests with, among others, `TypeError: actual value must be number or bigint, received "undefined"`
(`STRIP_LENGTH_M`), `stripMarkings is missing: expected undefined to be defined`,
`expected undefined to be 'mownGrass'`, `treeTrunks is missing: expected undefined to be defined` (both
tree tests), `strip is missing` (the no-step test), `ridge is missing`, `windSockPole is missing`,
`Cannot read properties of undefined (reading 'setWind')` and `(0 , sceneBudget) is not a function`.
Three tests were already green on the old world and stay green as the preserved behaviour: two builds
were already identical, the three contact points already sat on y = 0, and the fog already cleared to the
sky colour. `tests/render/architecture.test.ts` gained the text-only scan (no image/model file under
`src`, no `data:image`/canvas/`TextureLoader`, no `Math.random` under `src/render`) and is 7/7. Green
after the implementation: `tests/render/world.test.ts` **13/13**, then **14/14** once the browser's
one line landed (the guard above).

**Verification, every command run on the worktree.**
- `npx vitest run tests/render`: 10 files, **186 passed**, 3 skipped (the guard included).
- `npm test`: 33 files, **468 passed**, 3 skipped.
- `npm run sign-off`: 1 file, **17 passed**.
- `npm run typecheck`: clean.
- The dev server on 127.0.0.1:5173 was never started, stopped or restarted; `curl` re-served
  `/src/render/world.ts` and `/src/render/viewer.ts` with **200**, and the served world module carries
  the new names (`STRIP_LENGTH_M`, `treeCanopies`, `polygonOffset`); the served `/src/app/main.ts` is
  **200** and carries `() => flight.atmosphere`, so the sock is live in the browser.

**The browser's one line, and the guard that holds it.** `src/app/main.ts` now hands the viewer the
flight's own air, so the sock reads the wind the simulation is flying in and follows `G` while flying:

```ts
viewer = new Viewer(canvas, flight.aircraft, () => flight.atmosphere);
```

It is a provider and not `flight.atmosphere`, because a snapshot would leave the sock on the air the
frame it was built in. That is the only change in `src/app/main.ts`, and it was approved as a single
extension of this slice's edit surfaces: the default `STILL_AIR` stays, for a caller with no atmosphere
at all. A test cannot mount the viewer in Node — `WebGLRenderer` needs a canvas and a context — so the
wiring is pinned at the call site, the way `tests/render/airframe.test.ts` pins the stick.
`tests/render/world.test.ts` › "the browser hands the viewer the live air" reads the `new Viewer(...)`
call site and fails if it is constructed with two arguments (observed red before the line:
`expected 'canvas, flight.aircraft' to match /\(\s*\)\s*=>\s*flight\.atmosphere/`), and also fails if
a snapshot is passed instead of the provider. Green after the line.

**What the owner should look at first when he reloads.** The chase camera on the downwind leg: the strip
as a lighter, mown band with its bands and its white threshold bars, the tree line enclosing the field,
and the ridge behind the fog with the pale sky above it — that is the "talks like a place" reading. Then
the grass strip from the cockpit camera on a landing approach, where the mown/rough edge is the only
thing telling him where the runway is.
