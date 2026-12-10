# M4 Parametric aircraft — eight generated configurations, picker, derived values

Feature: the trainer stops being one configuration. Eight aircraft configurations are generated from
three axis deltas (gear: tricycle/conventional, power: electric/nitro, structure: balsa/foam) applied
to the base trainer, each axis measurably changes flight, no two are flight-identical, and the user
sees what changed (derived values) when picking one.

Reference: `docs/plan.md` §3.1/§3.2 and M4 (`:180-183`), `odd/tasks/input.md` (M3, delivered),
`GLOSSARY.md`.

## Specs

**S1 — The owner chose strict plan order; M4 is the next milestone.**
> "Arranca con M4."

The owner also delegated all technical decisions: «Haz lo que te parezca mejor… tu decides como te
parece más útil» and asked to be reminded of the plan whenever he tries to deviate.

**S2 — The eight combinations are generated, not authored.**
> "The eight combinations are generated, not authored. The default configuration (foam / electric / tricycle) is a named constant, because grading depends on it."

**S3 — Each axis item contributes deltas, never a separate aircraft.**
> "Each axis item contributes **deltas** to §3.1, never a separate aircraft"

Axis deltas from the plan: tricycle vs conventional gear (gear position, contact points, ground yaw
authority, CG ahead of mains, tail contact); electric vs nitro (constant mass/instant thrust vs
thrust lag, mass decreases with fuel burn, CG travels aft over the flight); balsa vs foam (lighter,
stiffer, lower CD0, lower damage tolerance vs heavier, rougher, higher CD0, higher damage threshold).

**S4 — Derived values cannot contradict geometry.**
> "Derived at load time: wing loading, aspect ratio, stall speed, inertia from a point-mass distribution. Never typed in by hand — derived values cannot contradict geometry."

**S5 — M4 acceptance is measurable behaviour, not a UI claim.**
> "Acceptance: each axis measurably changes flight (documented per-axis test in `tests/scenario/`), and no configuration is flight-identical to another."

**S6 — The user sees what the axis changed.**
> "Eight generated configurations, configuration picker, derived values displayed (wing loading, stall speed) so the user sees what the axis changed."

## Tasks

| ID | Task | Specs | Route | Commit |
| --- | --- | --- | --- | --- |
| T1 | Configuration contract and data model: three axis-delta files, the combinator generating exactly eight configurations, the named default constant, delta application to the base trainer with validation, and load-time derivation (wing loading, aspect ratio, stall speed, inertia) that cannot contradict geometry | S2, S3, S4 | writer | — |
| T2 | Per-axis scenario acceptance: one documented test per axis proving it measurably changes flight (gear/ground handling, power response and mass drift, structure drag and mass), and a pairwise test that no two of the eight are flight-identical | S5 | writer | 765cbef |
| T3 | Browser picker and derived values: configuration selection in the viewer (key or picker), derived values displayed (wing loading, stall speed) beside the selection, wired to the same contract as T1 | S6 | writer (peer session, coordinated) | 8ede9f7 |
| T4 | Close: README/docs for the configuration axes and default, sign-off and suite green | S2, S6 | writer | 207da5a |

Numbers are pinned from measurement, never guessed. A delta that cannot be derived or sourced is
declared provisional in the data file, not silently tuned.

## Log

**L1** — Owner request, verbatim:
«Arranca con M4. Cada vez que intente desviarme del plan recuérdamelo, si después de que me
recordaste aún así insistí, entonces si hacemos lo que me digo, suelo desviarme fácil entonces puede
que ignore el plan y no quiero hacer eso.»

**L2** — Owner delegation of delivery decisions, verbatim:
«Haz lo que te parezca mejor, yo no quiero ver el código, solo hablar contigo por cualquier cambio
así que tu decides como te parece más útil. Pushea todo lo necesario en el formato que veas mejor.»

Executed: `feat/realism-pass` and `feat/input` were fast-forward merged into `main` and pushed
(`d2ffd3c..74d6012`). T7 of M3 stays deferred by the owner's decision (`odd/tasks/input.md` L15).

**L3** — Coordination: the owner asked this session and the neighbouring agent session to coordinate
for speed. Proposed split: this session owns T1/T2 (data model, derivation, scenario acceptance); the
neighbour owns T3 (browser picker + derived values) with disjoint edit surfaces, starting only after
the T1 contract is recorded here.

**L4** — Contract, fixed before T3 starts: the configuration selector and derived-values display
consume ONLY what T1 publishes — the generated configuration list, a stable configuration id per
combination, and the derived quantities (wing loading, aspect ratio, stall speed, inertia) computed
at load time from the base-plus-delta aircraft. No UI-side re-derivation, no second source of truth.

**L5** — T1 built: three axis-delta JSON sources (`src/data/config/{gear,power,structure}.json`), a validating delta engine (`deltas.ts`) that layers deltas onto the Ranger payload and hands the result to the core's own `validateAircraft`, and the public contract (`src/data/config/index.ts`): eight generated configurations with stable `structure-power-gear` ids, `DEFAULT_CONFIGURATION_ID = 'foam-electric-tricycle'`, `aircraftForConfiguration`, `derivedValuesForConfiguration` (wing loading, aspect ratio, stall speed, inertia), `damageThresholdProxyForConfiguration`. The default is **deliberately bit-identical to the base trainer** — proven by payload, derived values and a 5 s scripted takeoff producing an equal final `FlightState` — because the airframe that grades lessons is the owner's Ranger (plan §1). Conventional gear reuses the core's existing `taildragger` layout; nitro uses the existing `responseTimeConstantSeconds` seam (**0.25 s, provisional**). The plan's other powerplant deltas (fuel burn, aft CG travel) and balsa stiffness have **no core seam** and are recorded as `unmodelled` in the data files instead of faked. Damage tolerance ships as a proxy ratio (foam 1, balsa 0.7) for M5. Conventional-gear stations are PA-18 proportions carried by length, provisional.

RED was a missing module, then a real refusal (a tricycle payload carries no taildragger stations — fixed with a closed four-path `create` mechanism, not by loosening checks) and a purity gap (derived entries now deep-frozen). GREEN: **33 configuration tests**, aircraft **81**, takeoff **9**, TypeScript clean. Every delta carries its rationale; nothing hand-tunable is typed by hand.

**L6** — Slice boundary: the branch is past the ~400-line slice by design (data model 2271 lines with
its tests, then scenario tests, then picker); each slice is its own commit. M4 closed with typecheck
clean, 1073 tests green, build and sign-off green. Delivery shape (one PR or chained) is the owner's.

**L7** — Owner correction after trying the prototype: the `N` key cycling eight configurations is the
wrong shape. Verbatim: «crear un selector como tal, no ciclar con una tecla cada modelo. Podría ser
un selector en el que pudieramos combinar a nuestro gusto, de momento estarían 2 modelos, el Ranger y
el Cub, pero para el Ranger tendríamos todas la variantes de cada cosa y pudiéramos escoger cada una
a nuestro gusto.» S6 stays (picker + derived values); the picker is now a panel (`src/app/selector.ts`):
model buttons, and for the Ranger one button group per axis. `N` is removed; `M` goes through the panel.

**L8** — Owner correction on the prototype, verbatim: «El HUD está repleto de cosas, hay que reducir eso
con botones para abrir cada menú.» Done: a toolbar (Instruments, Aircraft, Controls, Input) over a
HUD that starts with airspeed and altitude; warnings and the frame test are never hidden
(`src/app/menus.ts`, `groupRows` in `src/app/hud.ts`).
