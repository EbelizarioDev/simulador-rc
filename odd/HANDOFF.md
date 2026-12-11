# Session handoff (replaces memory while Engram is disabled)

Last updated at the end of the M6/calibration session. Read this first when resuming, then the
feature document named under "Where things are".

## Owner and working agreement
- Spanish-speaking owner; reply in his latest message's language. Does not want to read code, wants to
  talk about changes. Delegated technical decisions to the agent (`odd/tasks/aircraft-configurations.md` L2).
- Wants to be reminded of `docs/plan.md` when he drifts from it; if he insists after the reminder, follow him (L1).
- Prefers a single large PR over a stack (decided for the M1–M6 delivery).
- Flies a real Ranger V2 1220 on **low rates** (elevator 10 mm, aileron 8 mm), with a keyboard in the
  simulator. Real loops: enters from level flight, full throttle and pull together; real roll ≈ 3 s.
- Calibration rule: owner's qualitative observations may fit unmeasured parameters, but the doc must say
  "fitted, not measured" and no band is widened.

## Where things are
- Plan and milestones: `docs/plan.md`. M1–M6 are done; **M7 (the arc) is next**, then M8, M9, M10.
- Feature documents: `odd/tasks/*.md` (one per milestone). Latest: `controlled-takeoff.md` (M6),
  `ranger-aerobatics.md` (calibration), `damage.md` (M5), `aircraft-configurations.md` (M4).
- Branch with M1–M6 + calibration: `feat/ranger-aerobatic-calibration`, open as **PR #1** against `main` (not merged; no CI configured).
- Current work branch: `feat/lesson-arc` (stacked on the PR branch).
- Dev server for trials: `npm run dev` (Vite, default http://127.0.0.1:5173/).
- Checks: `npm run typecheck`, `npm test -- --maxWorkers=2` (the replay/presentation CPU-budget tests can
  time out with many workers), `npm run sign-off`, `npm run build`.

## Delivered and how it is verified
- M4 selector panel (model + three axes), toolbar menus, HUD grouped behind buttons.
- M5 per-flight damage; a destroyed propeller is recoverable (glide, flare, land), a destroyed mount ends the flight.
- M6 controlled-takeoff lesson (pilot-station camera, grader on whole-attempt telemetry, session-only pass).
  Thresholds are **provisional**, never flown by the owner for calibration.
- Calibration: aileron effectiveness 0.57 (roll 3.0 s), elevator effectiveness 0.70 (fitted to loop and
  inverted-flight reports), `T` key = full throttle at once. Independent verification passed.
- Owner accepted inverted flight as good "for now"; his real inverted loop differs from the simulator's.

## Where M7 stands (resume here)
- Feature document: `odd/tasks/lesson-arc.md` (S1–S4, T1–T4). Owner-approved progression (L2): 1 controlled
  takeoff, 2 straight and level, 3 coordinated turn holding altitude, 4 approach and landing, 5 full circuit.
- Nothing of M7 is implemented yet. T1 (generic lesson contract + arc rules in `src/lessons/lesson.ts` and
  `src/lessons/arc.ts`, test `tests/unit/lesson-arc.test.ts`) was launched and **cancelled before writing any
  file** because the owner restarted Shell. Relaunch it with the same brief: keep lesson 1 and its fixtures
  unchanged, refuse any recorded pass outside the default configuration or for the PA-18, session-only state.
- After T1: T2 graders and fixtures for lessons 2–5 (provisional thresholds), T3 viewer integration (arc in
  the lesson menu, unlock on pass, practice mode keeps the selector with all eight configurations), T4
  independent verification and owner trial.
- Open: wait for or check PR #1 feedback; the stacked branch must be rebased if PR #1 changes.

## Known debt (owner said "decide later")
- Outside loop closes with the wing stalled at the top (apex ≈ 2.7 m/s, alpha past −13.75°).
- Sign-off row 7.6 (power-off stall speed) moved PASS → MISS: 6.27 m/s vs 5.4–5.9 m/s.
- Half-stick takeoff over-rotates; takeoff run still MISSes its provisional band.
- Keyboard roll-in to inverted dive plus full push tumbles.
- Pitch authority is bistable around 0.698 for the loop; thrust-vs-speed (A12) may be the real cause.
- Lesson 1 thresholds and the other four M7 lessons are not defined (product decision).

## Engram memory (disabled this session)
- Cause (probable, not confirmed): at launch Shell could not verify the server on 127.0.0.1:7437; a
  previous server was started with an auth token (`~/.engram/serve.pid` holds a token), and Shell
  cannot prove compatibility to a token-protected server. No server was listening afterwards, no
  migration marker exists, the store header `user_version` is 1 (matches the bundled core 3.7.2).
- Fix: restart Shell with nothing listening on port 7437 so it starts its own bundled server.
  Do not delete `~/.engram`, do not bypass the guard. If memory is still disabled after a restart,
  check what starts a token-protected Engram server first (another agent's hook).
- Until then this file and `odd/tasks/` are the only continuity.
