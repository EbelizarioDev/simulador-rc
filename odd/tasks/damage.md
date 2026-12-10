# M5: Per-flight impact damage
Based on the tested M4 branch; no publication requested.

## Specs
S1. «Continúa entonces en lo que sigue» — plan M5: “Impact detection by zone and energy, parameter degradation, critical damage ending the flight, minimal visual markers.”
S2. “Acceptance: the wing-strike chain (wing contact → pitch change → motor into ground → propeller destroyed) emerges from the physics with no scripting; zero damage is carried between flights.”

## Tasks
T1 (S1, S2) Structural contact detection and response, four-zone damage and degradation, physical scenario. Worker; 3e50d22 (11 focused tests).
T2 (S1, S2) Integrate per-flight state, critical stop, reset, visual markers and telemetry. Worker; a233b43 (19 focused tests, typecheck).
T3 (S1, S2) Trial documented in d77e2c8. Automated checks passed; owner confirmed impact marker visibility. Critical stop and reset are covered by automated tests but not yet confirmed in the manual trial. Independent verification unavailable.

## Log
L1: Continúa entonces en lo que sigue
L2: Updated the renderer wiring assertion to require the damage argument alongside the existing state, elapsed-time clamp and controls. Typecheck, full suite (1106 passed, 3 skipped), sign-off (17 passed), and production build succeeded. Independent verifier could not start under the background-subagent policy. At that point the live WebGL appearance had not been checked.
L3: Owner confirmed marker visibility in the browser: «Si te refieres a las esferas de color que aparecen cuando algo se golpea, si, se pueden ver».

## Emergency glide amendment
S3. «planee dependiendo de su velocidad horizontal para poder aterrizar de regreso en algún lado como emergencia». Confirmed: partial prop damage reduces thrust; destroyed prop means no thrust but continued controlled flight. Destroyed mount remains critical.
T4 (S3) Implement and verify recoverable prop strikes, including visible state and updated M5 contract.

L4: Independent verification at 82ecd58: S1–S3 passed, 33 focused checks and five independent probes; owner confirmed visible prop loss.
