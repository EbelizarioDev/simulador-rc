# M6: Controlled takeoff
One complete lesson using the default Ranger, still air and an external pilot-station view. Thresholds are provisional until flown by the owner.

## Specs
S1. «Despegue controlado» — «Empezar en la pista, mantener la dirección durante la carrera y establecer un ascenso. El informe separará la carrera del ascenso.»
S2. “Grader, criteria display before flight, telemetry-based debrief after, pass recorded.” Record passes in session for M6; durable storage belongs to M9.
S3. “Acceptance: a recorded passing trace passes and a recorded failing trace fails, both as fixtures, with no code change between them.”

## Tasks
T1 S1–S3: Pure lesson definition, grader, recorded simulation trace fixtures and tests. Worker; bb481c5. Five focused tests passed with passing/failing simulation recordings.
T2 S1–S2: Viewer attempt lifecycle, full-attempt samples, preflight criteria, ground pilot view, debrief and session pass. Worker; e0837f8. Ten integration checks passed; 495 render tests passed, three skipped.
T3 S1–S3: Verify, document trial, full checks. Parent; pending.

## Log
L1: Todo pasó bien, al menos lo que vi, continúa
L2: Owner selected “Despegue controlado”. Keep scoring bands provisional; no calibration sign-off implied.

L3: Full M6 checks: production build and typecheck passed, 1125 suite tests passed (3 skipped), 17 sign-off tests passed. Independent review pending.
