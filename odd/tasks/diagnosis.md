# M8: Diagnosis
Rule-based causal explanations from the 5 s telemetry buffer. Map: docs/wayfinder/m8-diagnosis.md. Thresholds provisional.

## Specs
S1. "Rule-based causal explanations from the 5 s buffer: stall, excessive sink rate, crosswind, aft CG, damage-induced loss of thrust, insufficient airspeed on approach." (docs/plan.md M8). Owner decision Q5: aft CG is dropped, five rules remain.
S2. "Acceptance: every rule cites only recorded quantities, and each rule has one passing fixture and one failing fixture." A contract test proves every cited quantity exists in the telemetry frame (plan §5, R7, ADR-0003).
S3. The five rules: (1) stall: angle of attack above the wing's alphaStall for at least 0.2 s; cites angleOfAttack, airspeed, channels.elevator. (2) excess sink: vertical speed before the first ground contact above 1.2 m/s; cites velocity, position, contacts. (3) crosswind: crosswind component above 3 m/s AND centreline offset above 4 m; cites wind, position, sideslip. (4) thrust lost to damage: propeller/motor zone damaged AND thrust below what the applied throttle gives; cites damage, thrust, throttle, contacts. (5) approach too slow: airspeed below 8.7 m/s in the 5 s before touchdown (lesson 4 minimum); cites airspeed, position.
S4. The telemetry frame gains the wind vector (NED), produced by the core. Contract test covers the new field.
S5. Presentation: every rule that fires is shown, ordered by time (earliest cause first), at most 3 lines, in Spanish; in the lesson debrief and as a short HUD message in free flight. Rules attach to lessons through the existing `diagnosisRuleIds` field.
S6. Fixtures are recorded by script with the current model (like the M7 lesson fixtures); the owner flies nothing for M8.

## Tasks
T1 S4: Wind vector in the telemetry frame + contract test; existing recorded fixtures stay valid. Inline; done (see L3).
T2a S1-S3: Diagnosis engine (`src/diagnosis/`), five rules over full telemetry frames, each rule declares the frame fields it cites, a contract test proves a rule reads only what it cites and that every cited field exists in a real frame. Inline; done (see L5).
T2b S2, S6: Fixture recorder `scripts/record-diagnosis-fixtures.ts` storing FULL frames (the lesson fixtures keep only six fields and stay unchanged), one passing and one failing recorded flight per rule, fixture tests. Inline; commit pending.
T3 S5: Debrief and HUD integration, lessons wired through diagnosisRuleIds. Inline; commit pending.
T4 S1-S6: Amend docs/plan.md M8 line, README section, independent verification. Parent; commit pending.

## Log
L1: Hay que seguir donde nos quedamos (resumed at M8; Wayfinder map walked first, as the owner asked to be reminded).
L2: Owner decisions Q1-Q13 recorded in docs/wayfinder/m8-diagnosis.md; owner confirmed the shared understanding with "Dale". Delivery follows the owner's earlier preference: one PR to main when M8 closes (push and PR remain his decision).
L3: T1 done. RED observed (2 telemetry tests failed), GREEN: `wind` (NED, from `atmosphere.windAt(state.time)`) added to TelemetryFrame. Lesson fixtures store only a subset of the frame, so they are unchanged. typecheck clean, 1290 passed / 3 skipped.
L4: Explorer map (T2). Corrections to S3: rule 2 detects the first touchdown by height (as `findTouchdown` does), NOT by `contacts` (a gentle touch may record no impact, and the event leaves the 5 s buffer), so rule 2 cites velocity and position only. Rule 3's crosswind uses `constantWind` through a bespoke stepWithDamage loop because AppFlight offers only 2.5 m/s gusty wind. Stall uses `alphaStall` as agreed (readings.stalled uses the lift-ceiling angle; deliberate difference). `diagnosisRuleIds` must be added to the LessonDefinition type (T3).
L5: T2a done. RED observed (modules missing), GREEN 15 tests in tests/unit/diagnosis.test.ts, tsc clean. Lesson-shared limits (sink 1.2, approach 8.7 m/s, offset 4 m, 5 s window) are READ from the lesson 4 definition in src/diagnosis/thresholds.ts so lesson and diagnosis cannot diverge. The citation contract wraps frames in a Proxy and asserts each rule reads only its declared `cites` plus `time`. Unknown rule ids throw.
L6: Slice boundary: T1+T2a total 626 authored lines on feat/diagnosis (past ~400). Commits 937951b (T1) and d6c023a (T2a) are each independently reviewable; delivery shape is chosen at publish time (owner prefers one PR). T2b delegated to a worker because the context backstop was reached.
