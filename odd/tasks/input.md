# M3 Input — channels, radio/controller adapters, calibration and safe disconnect

Feature: the trainer can be flown by a real RC radio and by a console controller through the browser,
with deterministic channel shaping and a safe, visible disconnect path. Real-hardware acceptance is an
owner check; CI uses recorded reports only.

Reference: `docs/plan.md` (M3 and verification), `docs/adr/0002-run-in-the-browser.md`, `GLOSSARY.md`.

## Specs

**S1 — El orden estricto de la hoja de ruta gobierna la siguiente feature.**
> "Orden estricto del plan — M3"

The owner chose M3 Input before M4/M5 and before the training arc.

**S2 — El alcance es el trabajo M3 ya publicado, no un sistema de input nuevo sin límites.**
> "channel model; HID radio adapter; console-controller adapter with virtual ratchet; trim, expo, dual rate; calibration screen with live channel display"

**S3 — La aceptación publicada es vuelo real, trinquete y desconexión sin romper la sesión.**
> "a real radio and a console controller both fly the trainer; the ratchet holds throttle with no input; disconnecting a device mid-flight does not crash the session"

**S4 — Calibración con canales visibles y configurables, sin persistencia adelantada.**
> "Ver y configurar canales"

Confirmed behavior: show raw and applied channels and allow axis assignment, inversion and endpoint
adjustment. Saving device profiles is not in this milestone.

**S5 — El shaping inicial usa los throws del avión y números declarados.**
> "DR del avión, expo 30 %, trim ±20 %"

Dual rate switches between the airframe's published low/high throws. Expo starts at 30 % and trim at
±20 %; both are explicit, adjustable initial values rather than measured aircraft constants.

**S6 — El gas respeta el hardware del que viene.**
> "Radio directa, mando con trinquete"

A radio's physical throttle axis maps directly. On a console controller, stick movement adjusts a
virtual throttle ratchet that holds its value when the stick returns to centre.

**S7 — La desconexión tiene un failsafe visible.**
> "Centrar, cortar gas y avisar"

On device disconnect, sticks centre, throttle becomes zero and the UI announces the event. The
session remains alive and the keyboard remains available.

**S8 — Las pruebas automáticas no necesitan hardware.**
> "unit tests pin expo curve and ratchet behaviour"
> "integration tests use a recorded HID report stream, no hardware in CI"

Real radio/controller flights remain the separate manual acceptance in S3.

## Tasks

| ID | Task | Specs | Route | Commit |
| --- | --- | --- | --- | --- |
| T1 | Pure channel model: normalized/clamped inputs, trim ±20 %, expo 30 %, airframe low/high DR, direct radio throttle and the stateful console virtual ratchet, with unit tests for curves, signs, boundaries and hold-on-release | S2, S5, S6, S8 | writer | `7429fbc` |
| T2 | Recorded-report model and fixtures: raw channel records, axis assignment, inversion and endpoints, with recorded HID integration tests and no hardware dependency | S2, S4, S8 | writer | `a3fc566` |
| T3 | Browser Gamepad adapters for radio and console profiles, deterministic keyboard/device arbitration and polling integrated with the existing Pilot/core contract | S2, S3, S6, S8 | writer | `1de9c0b` |
| T4 | Disconnect failsafe: centre sticks, close throttle, announce the event and keep the session/keyboard alive, with integration and UI tests | S3, S7 | writer | `920968f` |
| T5 | Calibration screen: live raw/applied channels, axis assignment, inversion and endpoints for the active device, without saved profiles | S4, S8 | writer | `a3e7f29` |
| T6 | Complete browser integration, keyboard/help/README reconciliation and a repeatable manual acceptance procedure for both device classes | S2, S3, S8 | writer | — |
| T7 | Owner acceptance: fly the trainer with a real radio and a real console controller, verify ratchet and disconnect, record hardware/browser details and close M3 | S3 | owner | — |

Numbers that are device-specific are pinned from recorded reports or owner calibration, never guessed
into a universal controller mapping. Existing keyboard flight remains the fallback throughout.

## Log

**L1** — Owner request to continue after realism-pass, verbatim:
«Entonces continúa con lo que sigue»

**L2** — Routing decision, selected verbatim:
«Orden estricto del plan — M3»

The explicit post-realism pointer to the training arc was therefore not taken; strict plan order wins.

**L3** — Calibration scope, selected verbatim:
«Ver y configurar canales»

The selected behavior includes raw/applied live channels, axis assignment, inversion and endpoints,
without persisted profiles.

**L4** — Shaping defaults, selected verbatim:
«DR del avión, expo 30 %, trim ±20 %»

**L5** — Throttle model, selected verbatim:
«Radio directa, mando con trinquete»

**L6** — Disconnect behavior, selected verbatim:
«Centrar, cortar gas y avisar»

**L7** — Established repository facts before planning: `src/core/forces.ts` already owns the four
`ControlInputs` channels and their signs; `src/app/input.ts` already owns keyboard controls and the
absolute `setStick` hook; the airframe JSON publishes low/high throws; there is no Gamepad API adapter,
calibration screen, trim/expo/DR model or recorded HID fixture yet. M3 requires a real radio and a real
console controller for final acceptance, but their exact models and the owner's browser/OS details are
not yet recorded. That does not block the pure channel model or recorded-report work.

**L8** — T1 built: `src/io/channels.ts` is a new pure, DOM-free and clock-free channel model; no existing execution path changed. It reuses `ControlInputs`, `ControlChannel`, `ControlRate` and the airframe's actual deflection functions. Shaping order is **clamp raw -> expo -> dual rate -> trim -> clamp**. Expo is the signed `(1-e)x + e*x³` with initial `e = 0.3`; trim clamps to ±0.2. DR uses the ratio of deflection angles, not millimetres, and defaults to each axis' published `flownRate`, which is exactly 1 and therefore preserves today's throw at full stick. A rate higher than flown steepens the curve below full stick but still saturates at the unchanged core's ±1 ceiling; this limitation is documented and tested rather than hidden.

Radio throttle is direct and clamped to 0..1. `ThrottleRatchet` holds exactly at centre, sweeps at the declared **1.0/s** (the keyboard's existing full-throttle-key speed), clamps to 0..1 and rejects invalid stick/dt without changing its held value. Stateless invalid sticks centre and invalid radio throttle closes. No deadzone, persistence, assignment, inversion, endpoints, device polling, flaps or UI entered this task.

RED was behavioral: a neutral scaffold failed **25 of 36** tests on expo, DR, trim, throttle and ratchet. GREEN: **36 passed**, TypeScript clean. Parent full verification with one worker: **42 files, 829 passed / 3 skipped**, TypeScript clean and sign-off **17 passed**, all exit 0. Both aircraft are tested against their real JSON. `Risk: none` — only two new source/test files were added and no existing helper or behavior was edited.

**L9** — T2 built: `src/io/reports.ts` validates a complete recorded stream before any stateful replay, then performs semantic axis assignment, piecewise endpoint normalization, one post-normalization inversion and clamping before calling T1. Stick endpoints are `low < center < high` -> -1/0/+1; a radio lever is `low < high` -> 0/1 with no invented midpoint. Invalid raw samples degrade to centre/closed rather than throw; inversion is never applied to a degraded sample. Console replay derives dt only from record timestamps and owns a fresh `ThrottleRatchet`; a rejected stream cannot move it. No expo/trim/DR, buttons, browser timestamp, polling, persistence or universal mapping entered this layer.

The two versioned JSON fixtures deliberately shuffle indices, use asymmetric endpoints and include inversion. Both declare `recording: synthetic-authored` and say they are **not real hardware recordings**; validation also admits `real-device-recording` so owner evidence can replace them without a schema change. Console replay's first delta is from time zero, an explicit convention documented in the module.

RED was 48 behavioral failures against a typed throwing scaffold; GREEN is **48 passed**, with T1's **36 passed** unchanged and TypeScript clean. Parent full verification: **43 files, 877 passed / 3 skipped**, TypeScript clean and sign-off **17 passed**, all exit 0. `Risk: none` — T2 added new files and left `channels.ts` and every existing execution path untouched.

**L10** — T3 built: pure `src/io/gamepad.ts` plus browser/Pilot integration. A structural snapshot and a supplied radio/console registration go through T2 normalization and T1 shaping; the adapter validates profiles, selects the lowest indexed connected registered pad deterministically, and owns the console ratchet using only injected fixed-step deltas. `Gamepad.timestamp` is not in its data path. Missing APIs, null answers and thrown `SecurityError` read as no device. `GAMEPAD_PROFILES` is deliberately **empty**: no universal mapping or synthetic fixture index is presented as a real-device profile. T5/T7 must supply calibration evidence.

The provisional/reversible arbitration is the existing keyboard rule extended to throttle: a stick key owns its channel only while held, otherwise the device owns it; W/S owns throttle only while held, otherwise the active device owns it; no device leaves the previous keyboard latch untouched. Device ratchet state continues underneath a keyboard throttle interruption and hand-back returns the latest device value. `centre()`, aircraft changes and the exposed release seam clear device state. Whole `flight.controls` is never overwritten, so PA-18 flaps survive. Poll once per rAF through injected `host.gamepads`, then step inside the existing fixed-step `pilot.tick`. T4's failsafe/announce is not implemented here; T3 pins only the inactive/reset seam.

RED was **56 failed / 6 passed** against a typed throwing scaffold. GREEN: **62 new tests**, plus channels/reports **84**, input/perf/HUD/loop/architecture **80**, simulation **25**, and TypeScript clean. A writer differential compared 50 keyboard states on both aircraft (`keyboardIdentical: true`). Independent verification returned **PASS for S2/S3/S6/S8 and Risk item 3**, including a 45-operation keyboard transcript byte-identical to baseline `a3fc566`, fixture parity, ratchet timing, reset/flap preservation and the absence of a universal profile. Its candidate predates another session's unrelated `index.html` HUD-theme edits. Those external CSS hunks are preserved unstaged and are **not part of T3**; only the Gamepad host/comment hunks are staged for this unit.

The first parent full run reported **45 files, 944 passed / 3 skipped** but one Vitest RPC `onTaskUpdate` timeout, so it is not counted as green. The first clean shard covered **29 files / 533 tests**. A second shard had **15 files / 397 passed / 3 skipped** but another RPC timeout left `presentation.test.ts` unreported. Final verification then covered every file explicitly: the clean 29-file / 533-test shard, presentation **14 passed** with `--pool=threads`, the remaining render/demo/fit files **14 files / 296 passed**, and airframe **101 passed / 3 skipped**. The latter three thread runs had no RPC error; TypeScript was clean and sign-off passed **17/17**. Aggregate: **45 files, 944 passed / 3 skipped**. Switching from forks to `--pool=threads --maxWorkers=1 --minWorkers=1` removed the 60-second birpc serialization/communication failure without dropping or weakening a test. `Risk: item 3` (shared Pilot/frame input path) is covered by the independent PASS above; real hardware remains T7.

**L11** — T4 built: disconnect is now a one-poll failsafe in `Pilot.pollGamepads`, not an adapter-side surprise. Loss means an adopted pad disappears, becomes stale/`connected:false`, its API read fails, or a different id replaces it. There is no debounce on a live lever. The same id at a new index is continuous and preserves ratchet; a different id triggers the old device's failsafe and is adopted only next poll with a closed ratchet. Identical physical pads sharing an id remain indistinguishable, a declared limitation.

On loss, all three sticks and throttle become exact zero (without `-0`), stale device controls and held stick/throttle-key ownership are cleared, and the adapter/ratchet resets. A fresh keypress flies again; `event.repeat` cannot resurrect a held key. Flap, brake target and wind survive because this is deliberately not full `centre()`. A never-active empty list or ordinary `releaseGamepads()` announces nothing. Repeated empty polls create no extra transition. The flagged HUD text is exactly `"<id>" lost · sticks centred · throttle closed · keyboard available`; it uses the existing single `hud.update` and `.flag` path, persists across reattach, and clears only through ordinary R/M centre/aircraft handling. No clock, panel, overlay, calibration or persistence entered.

RED was **15 failed / 45 passed** across gamepad/HUD/perf; GREEN is **87 focused tests**, adapter **31**, input/loop/architecture **46**, TypeScript clean. A 33-step differential over both airframes, registrations and the 3-argument `hudRows` API was byte-identical (`46 102` bytes each). Independent verification returned **PASS for S3/S7/Risk item 3**, plus 32 public-interface probes, 4 edge probes, 354 regression tests and a 300-operation keyboard-only transcript byte-identical to `1de9c0b`. Parent full verification with threads: **45 files, 966 passed / 3 skipped, no RPC error**, TypeScript clean and sign-off **17 passed**, all exit 0. The stale adapter comments were reconciled; adapter selection still does not own disconnect policy. `Risk: item 3` is covered by that independent PASS; real hardware remains T7.

**L12** — T5 design exploration: three standalone artboards were written under `design/input-calibration/` (`01-workbench.html`, `02-guided.html`, `03-live-monitor.html`) with a manifest linked to this feature. They are demonstration-data directions only, labelled synthetic, and none is a real-device recording or implementation. All model radio/console channels, raw/applied values, axis assignment, inversion and endpoints, plus no-device, live, invalid and disconnect states. The writer's structural checks passed (valid manifest, no external assets, labelled controls, focus/reduced-motion rules and extracted script syntax), but no real-browser visual/responsive inspection has been performed. Production implementation waits for the owner's choice among the three directions.

**L13** — T5 built: the owner chose `02-guided.html`, and the calibration screen shipped in the project's real stack. `I` opens the guided panel from the existing keydown listener; C/M/P/G/R keep their meanings. The flow is device class -> axis assignment -> inversion -> endpoint capture (with that frame's raw values) -> a live review of raw and applied values -> Apply. Validation is T2's own validator verbatim; an invalid draft can never replace a working registration. The registration is session-only, applied to the pilot through the narrow `adoptedPilot` seam, and re-entry starts from the device's last captured values. No-device, invalid and disconnected states carry words, not colors alone; Escape leaves; typing in a field never flies the plane; the HUD, keyboard flight and the T4 failsafe keep running behind the open panel.

**The design handoff is recorded**: `design/input-calibration/02-guided.html` is the chosen artboard of `design/input-calibration/`; `01-workbench.html` and `03-live-monitor.html` remain alternatives, not implementation references.

RED was **43 failed / 4 passed** against a typed scaffold; GREEN is **49 tests**, later **54** after the independent verifier found one real regression and the fix pinned it: rebuilding the pilot at Apply/Cancel used to silently drop T4's disconnect notice, so a lost radio's announcement vanished without R/M. The fix is `Pilot.carryNoticeFrom(previous)` — a hand-off that can only copy another pilot's already-earned notice, never set arbitrary text — called by `adoptedPilot`. Independent verification returned **PASS for S4/S8/Risk item 3**, including T2-verbatim refusal messages, session-only persistence (no storage/timer/navigator), keyboard/failsafe/panel coexistence probes, and byte-identical shared files against `920968f` except the three intended ones. Parent full verification with threads: **46 files, 1020 passed / 3 skipped, no RPC error**, TypeScript clean and sign-off **17 passed**, all exit 0. Known declared limits: no real-browser visual inspection, radio levers capture low/high only, and a physically held flight key must be re-pressed after an adoption. `Risk: item 3` covered by the independent PASS; real hardware remains T7.

**L14** — T6 closed the documentation and help for M3 without touching runtime. README gained a repeatable nine-step manual acceptance procedure for BOTH device classes (connect, gesture-unlock, `I` calibration of axes/inversion/endpoints, apply, ratchet-hold check, in-flight disconnect failsafe check, and what to record: browser/OS, device model, observations) with the explicit sentence that none of it has been run in this repository. The one real contradiction found was fixed: "keys never overwrite" became the actual held-key ownership with hand-back, and the input section now states radio-direct vs console-ratchet throttle and the failsafe. The index.html legend was reconciled with every current key behaviour, keeping its line width. Three new source-check tests pin the legend, the arbitration statements and the acceptance procedure against drift, in the existing perf.test.ts convention.

RED for the doc checks was **3 failed / 14 passed** against base README/index; GREEN is **17 passed**, with calibration **54** and gamepad **46** unchanged and TypeScript clean. Parent full verification with threads: **46 files, 1023 passed / 3 skipped, no RPC error**, sign-off **17 passed**, all exit 0; README's count matches. No integration gap was found in runtime behaviour; the declared limitation that a flight key held through Apply must be re-pressed is now step 6 of the procedure instead of a silent surprise. `Risk: none` — documentation and its pinning tests only. T7 (owner hardware acceptance) remains the only open task.

**L15** — Owner decision, verbatim: «No puedo dar la aceptación aún, vamos a dejarlo para después, anotalo por ahí». T7 is **deferred by the owner's explicit decision**, not forgotten: the acceptance procedure stays in README and the fixtures stay synthetic until the owner runs it with real hardware. M4 may start without it.
