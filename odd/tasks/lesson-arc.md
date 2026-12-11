# M7: The arc
Five lessons in order in the default configuration, practice mode unlocked from the start. Thresholds are provisional until the owner flies them.

## Specs
S1. "Five lessons in order in the default configuration; practice mode unlocked from the start with the other seven configurations."
S2. "Acceptance: the arc can be walked start to finish; a lesson cannot be passed in a non-default configuration."
S3. Owner-approved progression (L2): 1 Despegue controlado, 2 Vuelo recto y nivelado, 3 Viraje coordinado con altura constante, 4 Aproximación y aterrizaje, 5 Circuito completo: despegue, circuito y aterrizaje.
S4. Each lesson follows the M6 contract: criteria shown before flight, grading from recorded telemetry only, debrief with measured evidence per phase, passing and failing recorded fixtures with no code change between them.

## Tasks
T1 S1–S4: Generic lesson contract, ordered registry and arc progression rules (locking, default-configuration requirement, session pass state), lesson 1 migrated without behavior change. Worker; done (c96ef09).
T2 S3–S4: Graders, definitions and recorded passing/failing fixtures for lessons 2–5. Worker; done (4a9edc9).
T3 S1–S3: Viewer integration: lesson menu lists the arc, next lesson unlocks on pass, practice mode keeps the selector with all eight configurations, lessons refuse non-default configurations. Worker; done (365483d).
T4 S1–S4: Independent verification, full checks, owner trial. Parent; verification done, owner trial pending.

## Log
L1: Continuaremos con M7
L2: Owner approved the proposed progression: despegue controlado, vuelo recto y nivelado, viraje coordinado con altura constante, aproximación y aterrizaje, circuito completo.
L3: T1 done in c96ef09: contract, five-lesson registry, session-only progression; lessons 2-5 declared ungraded until T2. Full suite 1183 passed.
L4: "Mándalo como un PR completo así de una, de todas maneras es un sideproject personal" — delivery: one complete PR from feat/lesson-arc to main (includes the PR #1 commits), no chained PRs; opened when M7 closes.
L5: T2 done in 4a9edc9. Provisional thresholds live in src/lessons/definitions/*.json; fixtures regenerate byte-for-byte with `node --import ./tools/demo/hooks.mjs scripts/record-lesson-fixtures.ts`. T3 needs: start-at-placement path that restarts telemetry recording (lessons 2-4 start airborne), brakes available and attempt runs until the aircraft stops (rollout criterion), a generic per-phase debrief, pilot-station camera.
L6: T3 done in 365483d (unused src/app/takeoff-lesson.ts alias removed). Typecheck, 1289 tests and build pass. Not exercised in a real browser yet; owner trial in T4.
L7: Independent verification (gentle-ai-verify) at c49b7a0: S1-S4 PASS, no pass path bypasses LessonArc.submit, lesson 1 unchanged vs 9c56494, typecheck + 1289 tests + build pass, fixtures byte-identical on regeneration. Pending: owner browser trial and threshold calibration (all provisional).
L8: Owner, after trying the viewer: "El vuelo nivelado podría cambiarse para pasar la lección, es demasiado complicada." Of the options offered he chose "Recomendado: crucero al inicio + altura ±8 m". Done by a worker, verified by the parent: lesson 2 altitude tolerance 5 -> 8 m; lesson 2 now starts trimmed at cruise throttle 0.5 (equal to the Ranger's cruiseThrottleFraction, pinned by a test) through an optional `start.throttle` (lessons 1, 3, 4, 5 unchanged and their fixtures byte-identical); `Pilot.setThrottle` sets the keyboard lever so the first step does not close it; lesson 2 fixtures re-recorded; the 10 diagnosis fixtures were re-recorded only to refresh the embedded scriptSha256 (frames identical). Heading 10 deg, airspeed band and the 30 s leg unchanged. Thresholds remain provisional. Full suite 71 files, 1354 passed / 3 skipped, tsc and build clean. Not verified in a real browser.
