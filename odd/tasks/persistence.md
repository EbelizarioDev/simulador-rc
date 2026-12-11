# M9: Practice mode and persistence
Local persistence of lesson progress (IndexedDB), JSON export/import, progress display. Practice mode already exists (M7).

## Specs
S1. "Free flight, local persistence (IndexedDB), JSON export/import, progress display." (docs/plan.md M9)
S2. "Acceptance: export on one browser imports on another with identical progress; no network request is required to fly."
S3. Owner decision Q1: what is stored is which lessons are passed plus, per lesson, the best attempt with its measures and the number of attempts. The device calibration and the pilot's preferences (aircraft, configuration, camera, wind) are NOT stored in M9.
S4. Owner decision Q2: progress is shown inside the existing lesson menu: each lesson shows its status, best result and attempts, and a summary such as "3 de 5 lecciones aprobadas". No new screen.
S5. Owner decision Q3: importing REPLACES the current progress, after a confirmation that says what will be replaced. A malformed or unsupported file is rejected without touching anything stored.
S6. Owner decision Q4: each pass stores the criteria revision it was approved under. A later criteria change does not invalidate the pass; it is shown as "con criterios anteriores".
S7. Technical decisions (parent): IndexedDB with a schema version; if IndexedDB is unavailable (private mode) the pilot flies normally with a visible notice and export still works; the export downloads as `simulador-rc-progreso-AAAA-MM-DD.json`; strict validation of every imported file.

## Tasks
T1 S2, S3, S6, S7: Pure progress model in `src/persistence/` (record shape, schema version, criteria revision per lesson definition, serialize/parse with strict validation, merge of a new attempt into the record), tested in Node with no browser API. Worker; done (see L3).
T2 S1, S7: `ProgressStore` interface, an in-memory store and the IndexedDB store (against a hand-rolled fake in tests, no new dependency), unavailable-storage behaviour. Worker; done (see L4).
T3 S1, S3, S6: Wire the store into the lesson arc and session: load at startup into the arc, record each graded attempt (pass, best attempt, attempt count, revision), unavailable-storage notice. Worker; commit pending.
T4 S4: Progress display in the lesson menu. Worker; commit pending.
T5 S2, S5, S7: Export button and import with replace confirmation and rejection of bad files. HIGH RISK item 1 (replaces stored progress that cannot be rebuilt): its own commit. Worker; commit pending.
T6 S1-S7: README and plan, no-network check, independent verification (gentle-ai-verify because of T5's risk item), owner browser trial. Parent; commit pending.

## Log
L1: Arranca M9
L2: Owner decisions Q1-Q4, each answered "si" to the recommended option: Q1 store passed lessons + best attempt with measures + attempt count (no calibration, no preferences); Q2 progress inside the lesson menu, no new screen; Q3 import replaces after a confirmation naming what is replaced; Q4 a stored pass stays valid when criteria change and is marked as earlier criteria. Delivery follows the owner's earlier preference: one PR to main when M9 closes (push and PR remain his decision).
L3: T1 done by a worker, verified by the parent (tsc clean, full suite 73 files, 1417 passed / 3 skipped). `src/persistence/progress.ts`: AttemptSummary / LessonProgress / ProgressRecord, summarizeReport (generic over the five real reports), pure recordAttempt (pass beats fail, more criteria wins, ties keep the earlier, passed stays true, passedAtRevision = first pass), stable serializeProgress, total strict parseProgress with Spanish reasons, passedLessonIds, isEarlierCriteria. `LessonDefinition.revision`: lesson 2 = 2, the other four = 1. Extra invariant beyond the brief: a recorded pass must carry a passing best attempt (a hand-edited file breaking it is rejected). Criterion ids inside one attempt are not de-duplicated. No app code touched.
L4: T2 done by a worker, verified by the parent (tsc clean, full suite 74 files, 1436 passed / 3 skipped, no network/localStorage/cookies in src/persistence). `ProgressStore` (load/save/clear never throw, Spanish reasons), memory store, IndexedDB store (db 'simulador-rc' v1, store 'progress', one record; a save is ok only on transaction complete; a corrupted or newer record is reported and never overwritten by load), `createProgressStore()` -> { store, persistent, notice } with the visible notice when IndexedDB is unavailable. Tested against a hand-rolled fake IDBFactory (tests/helpers/fake-indexeddb.ts), so a REAL browser IndexedDB (quota, multi-tab blocking, durability across restart, private mode) is NOT exercised: it is for the owner's browser trial (T6).
