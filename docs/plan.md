# Development plan — Simulador-RC v1

Status: **approved and in delivery**. M0–M9 are built and merged; M10 (polish and delivery) is in progress on `feat/polish-delivery` (`odd/tasks/polish-delivery.md`). M3's real-hardware acceptance (T7) waits for the owner's hardware.
Source of truth for vocabulary: `GLOSSARY.md`. For settled decisions and why: `docs/adr/`.

## 0. What v1 is

A browser-based fixed-wing RC simulator that teaches a beginner to fly: five lessons with
visible, measurable pass criteria, a post-crash diagnosis built from the flight telemetry,
one configurable high-wing trainer, one flying field, light damage, practice mode.
Everything else is explicitly out of v1 (see §1).

## 1. Scope

**In**: browser delivery · one high-wing trainer calibrated against the owner's FMS Ranger
V2 1220 mm (`docs/calibration/`) · three free configuration axes (gear
tricycle/conventional, powerplant nitro/electric, material balsa/foam) · own 6DOF
coefficient flight model · configurable wind and gusts · four damage zones with per-flight
effects · radio HID and console controller unified into channels · pilot-view camera
(chase cam optional, never valid for grading) · five-lesson training arc graded in the
default configuration (foam / electric / tricycle) · practice mode · one field (paved strip
plus grass) · local persistence, no accounts · open source.

**Out**: helicopters · multirotor/FPV · gliders and thermals · slope lift and fine
turbulence · **floats and water operations** (no water surface in v1; the gear axis stays
tricycle/conventional) · multiple fields · persistent damage or repair economy · accounts and
server · deformable visual damage · multiplayer.

## 2. Architecture

Four layers, one rule: **the flight core never imports the renderer, the DOM or the clock.**

```
src/
  core/        pure TS, no DOM, no wall-clock: vehicle, aero, integrator, atmosphere
  data/        aircraft parameters, configuration deltas, damage deltas, lesson criteria
  sim/         fixed-step loop, state machine (flight / crashed / graded), telemetry recorder
  io/          device adapters -> channels (radio HID, console controller), persistence
  render/      three.js scene, camera modes, field geometry, damage markers
  ui/          DOM UI: calibration, configuration picker, lesson browser, debrief
  lessons/     grader, diagnostics rules, the five lessons as data
tests/
  unit/        pure functions: aero coefficients, inertia, expo curves, ratchet
  scenario/    scripted-input golden trajectories with asserted invariants
  fixtures/    recorded traces (passing and failing) for grader and diagnosis tests
```

Why: the flight model is the project's risk (§7 R1), so it must be testable in Node with
no browser. Every scenario test runs headless in milliseconds.

**Stack**: TypeScript · Vite · three.js · Vitest · pnpm. No UI framework in v1 — the UI is
small and DOM-native, and a framework would be the only thing in the project older than a
year. No physics engine: the flight model *is* the physics; ground contact is a plane
intersection plus a landing test, not a rigid-body solver.

**Determinism** (required for tests and replays): fixed timestep 1/250 s for physics,
1/100 s for telemetry sampling; semi-implicit integration per substep with RK4 option
behind a flag; no wall-clock inside `core`/`sim`; wind gusts from a seeded generator;
`sim` advances only by being stepped. A given initial state plus a given input script must
produce the same trajectory every time.

**Units and frames**: SI everywhere (metres, kilograms, seconds, radians, newtons).
World frame NED. Body frame right-handed, **X forward, Y right, Z down** — Z-up does not
close as a right-handed frame with X forward and Y right. Angle of attack is
`atan2(w, u)`, positive with the nose above the flight path; positive pitch about +Y is
nose-up. `src/core/units.ts` states the conventions and `tests/unit/frames.test.ts` pins
every sign — sign drift is the classic way a flight model dies silently.

## 3. Data contracts

These are the five shapes everything else hangs from. They are data, not code, so they can
be tuned without touching logic.

### 3.1 Aircraft parameters (`data/aircraft/*.json`)

| Group | Fields |
|---|---|
| Geometry | wingspan, wing area, mean chord, tail moment arm, tail areas |
| Mass | empty mass, CG position, inertia tensor (derived from geometry + mass) |
| Lift | CL0, CLα, CLmax, α_stall, post-stall break slope |
| Drag | CD0 (per material), induced factor k |
| Side/moments | CLβ, CNβ, roll/pitch/yaw damping derivatives |
| Control | max deflection per channel, effectiveness per channel |
| Thrust | curve by throttle and airspeed, per powerplant |
| Prop | diameter, pitch, thrust falloff with airspeed |

Derived at load time: wing loading, aspect ratio, stall speed, inertia from a
point-mass distribution. Never typed in by hand — derived values cannot contradict geometry.

### 3.2 Configuration deltas (`data/config/*.json`)

Each axis item contributes **deltas** to §3.1, never a separate aircraft:

| Axis item | Delta examples |
|---|---|
| Tricycle gear | gear position, contact points, ground yaw authority |
| Conventional gear | CG ahead of mains, tail contact, ground yaw requires rudder |
| Electric | constant mass, instant thrust response |
| Nitro | thrust lag, mass decreases with fuel burn, CG travels aft over the flight |
| Balsa | lighter, stiffer, lower CD0, lower damage tolerance threshold |
| Foam | heavier, rougher surface, higher CD0, higher damage threshold |

The eight combinations are generated, not authored. The default configuration
(foam / electric / tricycle) is a named constant, because grading depends on it.

### 3.3 Damage (`data/damage/*.json`)

Four zones — propeller, motor mount, wing, gear. Each zone declares: impact energy
threshold, which parameters it degrades, and whether it is critical. Damage is emergent
from impact point and energy, never scripted. Propeller damage reduces thrust; a destroyed
propeller produces none and no longer collides, but the pilot can glide and land with sufficient
airspeed. Only destruction of the motor mount ends the flight. Damage never persists across flights.

### 3.4 Telemetry frame (`sim/telemetry`)

Ring buffer, fixed 5 s at 100 Hz = 500 frames, always recording. Per frame: time, position,
velocity, attitude, angular rates, airspeed, α, β, throttle, four channel outputs, thrust,
load factor, damage state, per-frame contact events. **Rule from ADR-0003**: the diagnosis
may only cite quantities present in this frame set; a diagnosis citing an unrecorded
quantity is a bug.

### 3.5 Lesson criteria (`data/lessons/*.json`)

A lesson is data: goal statement, briefing, the criteria list shown *before* flight (each
criterion a named, machine-checkable predicate over telemetry), the pass condition (all
criteria, or N of M), the configuration it must be flown in, and the diagnosis rule ids
that apply. Adding a lesson must not require touching the grader.

## 4. Phases and milestones

Each milestone has an acceptance criterion someone else can check. Work slices commit at
roughly 400 authored lines, tests and docs alongside.

### F0 — Foundation: does it fly at all? (highest risk first)

**M0 · Flight model spike, headless.** No renderer, no UI, one aircraft, one configuration,
scripted inputs. The aircraft is the owner's **FMS Ranger V2 1220 mm** (foam / electric /
tricycle), which is also the configuration that grades lessons — the airframe under test is
the airframe the owner flies. Acceptance: every target in `docs/calibration/ranger-v2-1220.md`
§3 reproduced within tolerance.

The headline targets, with their basis, live in that document:

| Metric | Target | Basis |
|---|---|---|
| All-up mass | 1.000 kg | Published, land configuration |
| Wing area / aspect ratio | 0.254 m² / 5.86 | Published / derived |
| Stall speed | 7.0 m/s ± 0.5 | Derived from geometry and CL_max |
| Glide ratio | ~9 : 1 | Derived from CD0 and span efficiency |
| Max level speed | ~17 m/s | Derived from pitch speed |
| Cruise / climb rate | ~13 m/s / 6–9 m/s | Estimate — owner confirms |
| Roll rate at cruise | 90–130 °/s | Estimate — owner confirms |

Tolerance: ±15% on each metric, except the three marked "owner confirms", which are settled
by his flight report against the real aircraft. Output of M0 is the achieved numbers written
back into the calibration document — the owner is the judge, so "it stalls later than mine"
is a calibration bug with a name.

**M1 · Deterministic loop and telemetry.** Fixed-step loop, state machine, ring buffer,
replay from a recorded input script. Acceptance: the same script replayed produces an
identical trajectory; the buffer holds exactly 5 s; a 10-minute flight replays in under a
second.

**M2 · Rendering and the pilot's eye.** Field geometry (strip, grass, horizon markers),
pilot-position camera, chase cam, model at realistic apparent size at 50–150 m. Acceptance:
a pilot can judge height and distance over the strip; the horizon is never ambiguous; in the
pilot view the model is legible at the declared station — a standing pilot's eye 1.6 m above the
ground, 30 m aft at 25° from the thrust line, 1920 x 1080 — and frame time at 1080p (a 1920 x 1080
drawing buffer) meets the declared 60 fps budget **measured on the owner's machine**, the only
machine S7 of `odd/tasks/realism-pass.md` declares it for. No supported minimum is declared and none
is invented: the budget is measured on his machine and recorded there with its browser, GPU and CPU,
and is never extrapolated to other hardware.

### F1 — Control and configuration

**M3 · Input.** Channel model, HID radio adapter, console-controller adapter with virtual
ratchet, trim, expo, dual rate, calibration screen with live channel display. Acceptance:
a real radio and a console controller both fly the trainer; the ratchet holds throttle with
no input; disconnecting a device mid-flight does not crash the session.

**M4 · Parametric aircraft.** Eight generated configurations, configuration picker, derived
values displayed (wing loading, stall speed) so the user sees what the axis changed.
Acceptance: each axis measurably changes flight (documented per-axis test in
`tests/scenario/`), and no configuration is flight-identical to another.

### F2 — Consequence

**M5 · Damage.** Impact detection by zone and energy, parameter degradation, critical
damage ending the flight, minimal visual markers. Acceptance: the wing-strike chain
(wing contact → pitch change → motor into ground → propeller destroyed) emerges from the
physics with no scripting. A lost propeller is hidden and reported in the HUD without a crash
notice unless the motor mount is also destroyed. A pilot can glide, flare, and land without
power. A new flight restores the propeller and carries no damage forward.

### F3 — Teaching

**M6 · One lesson, end to end.** Grader, criteria display before flight, telemetry-based
debrief after, pass recorded. Acceptance: a recorded passing trace passes and a recorded
failing trace fails, both as fixtures, with no code change between them.

**M7 · The arc.** Five lessons in order in the default configuration; practice mode
unlocked from the start with the other seven configurations. Acceptance: the arc can be
walked start to finish; a lesson cannot be passed in a non-default configuration.

**M8 · Diagnosis.** Rule-based causal explanations from the 5 s buffer: stall, excessive
sink rate, crosswind, damage-induced loss of thrust, insufficient airspeed on approach.
Acceptance: every rule cites only recorded quantities, and each rule has one passing
fixture and one failing fixture.

*Amended at M8 (owner decision, `docs/wayfinder/m8-diagnosis.md`):* **aft CG is dropped**.
The model fixes the CG and no configuration axis moves it, so no recorded quantity could
back that rule (ADR-0003). It returns only with a milestone that lets the CG move. The
frame gained the wind vector so the crosswind rule can cite it.

### F4 — Product

**M9 · Practice mode and persistence.** Free flight, local persistence (IndexedDB),
JSON export/import, progress display. Acceptance: export on one browser imports on another
with identical progress; no network request is required to fly.

**M10 · Polish and delivery.** Onboarding (which device do I have?), accessibility pass
(keyboard-only navigation, reduced motion, readable contrast), asset licensing audit,
static build. Acceptance: a person who has never seen the project flies within 60 seconds
of opening the link, without reading anything. Protocol: `docs/newcomer-trial.md`.

## 5. Test strategy

| Level | What it pins |
|---|---|
| Unit | aero coefficient curves, inertia derivation, expo curve, ratchet behaviour, unit/frame signs |
| Scenario | scripted inputs → asserted invariants: stall at the predicted speed, turn radius, glide ratio, climb rate; one test per configuration axis proving the axis does something |
| Determinism | identical state + script → identical trajectory; replay equality |
| Contracts | telemetry frame completeness; every diagnosis rule's cited quantities exist in the frame |
| Grading | golden passing and failing traces per lesson, as fixtures |
| Damage | zone/energy → expected parameter deltas; critical damage ends flight; nothing persists |
| Integration | device adapters against a recorded HID report stream (no hardware needed in CI) |
| Manual (documented) | real radio, real controller, frame time measured on the owner's machine at a 1920 x 1080 drawing buffer (S7 — no supported minimum is declared) |

A scenario test asserts everything the rule claims: exit state, the specific invariant, and
that a failing input leaves the trajectory and lesson counters unchanged.

## 6. Risks

| # | Risk | Mitigation |
|---|---|---|
| R1 | Flight model does not feel credible | M0 first, headless, calibration targets fixed before rendering exists |
| R2 | Calibration data for RC trainers is scarce and unmeasured | Triangulate published specs + hobby-forum experience + simulator comparison; record what is assumed vs measured |
| R3 | Determinism drifts across platforms (floating point) | Fixed step, no wall-clock in core, tolerance-based tests, replay equality over trajectories rather than bit-exactness |
| R4 | Eight configurations multiply tuning work | Deltas from the start (§3.2); a test per axis; refuse per-configuration hand tuning |
| R5 | Damage becomes a fracture simulation by scope creep | Five zones (the fifth, `tail`, added in M10 by ADR 0007), parameter deltas only, per-flight, no debris — as an ADR-level constraint |
| R6 | Radio compatibility is messier than the HID promise | Gamepad API quirks (Safari/macOS), dongles that enumerate oddly, channel order differences; calibration screen is the fallback, plus a controller path that always works |
| R7 | Diagnosis claims more than the model knows | ADR-0003 rule enforced by a contract test over the telemetry frame |
| R8 | Asset licensing and trademarks | Original or CC0/CC-BY assets only; no hardware brand names in the UI |
| R9 | Teaching claim is unfalsifiable without real beginners | Define pass criteria numerically in M6, then test with at least one person who has never flown, and record what failed |

## 7. Open decisions

None of these block F0.

1. **Art direction** (needed before M2): functional-minimal (silhouette, high contrast,
   legible horizon) versus aspirational (photoreal field). Recommendation: functional
   first — legibility *is* the teaching feature, and it is the only style that survives a
   browser performance budget.
2. **Deployment** (needed before M10): a link implies hosting. Static hosting is a
   publishing decision for the repository owner, not an implementation detail.
   *Decided (M10):* GitHub Pages from this repository, published by a GitHub Actions
   workflow on every push to `main`; the repository becomes public; code under MIT and
   the airframe textures under CC-BY 4.0 (ADR 0006).
3. **Numeric pass thresholds** (M6–M7): set by flying the default configuration, then
   frozen; a threshold nobody has flown is a guess.

## 8. Definition of done for a milestone

- Acceptance criterion demonstrated, not asserted.
- Tests added at the right level, and the full suite green.
- Vocabulary matches `GLOSSARY.md` — no new synonym for an existing term.
- Any new decision that is hard to reverse, surprising, and a real trade-off is recorded in
  `docs/adr/`.
- No out-of-v1 item entered through the side door.
