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
| T2 | Recorded-report model and fixtures: raw channel records, axis assignment, inversion and endpoints, with recorded HID integration tests and no hardware dependency | S2, S4, S8 | writer | — |
| T3 | Browser Gamepad adapters for radio and console profiles, deterministic keyboard/device arbitration and polling integrated with the existing Pilot/core contract | S2, S3, S6, S8 | writer | — |
| T4 | Disconnect failsafe: centre sticks, close throttle, announce the event and keep the session/keyboard alive, with integration and UI tests | S3, S7 | writer | — |
| T5 | Calibration screen: live raw/applied channels, axis assignment, inversion and endpoints for the active device, without saved profiles | S4, S8 | writer | — |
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
