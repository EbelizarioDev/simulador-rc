# Wayfinder map: M8 Diagnosis

Local-markdown map (the owner declined a remote tracker, Q2). Tickets are `## Ticket:` sections below.

## Destination

A closed, implementation-ready **specification of M8 · Diagnosis**: the diagnosis rules defined (cited
quantities, provisional thresholds, explanation text), where the diagnosis is shown, and the new
quantities the telemetry frame must carry. The map decides; implementation follows as a normal ODD
feature. No code is written inside this map.

## Notes

- Source of the milestone: `docs/plan.md` §4 M8, §5 (contract test), R7. ADR-0003: a rule may cite only
  quantities the model computes and the telemetry frame carries.
- Telemetry frame today (`src/sim/telemetry.ts`): time, position, velocity, attitude, rates, airspeed,
  angleOfAttack, sideslip, throttle, channels, thrust, loadFactor, damage, contacts. It has **no wind and
  no CG**.
- Owner reads Spanish and does not want to read code; decisions are discussed in conversation.
- Thresholds follow the M6-M7 convention: provisional, declared as such, derived from the model where possible.

## Decisions so far

- Destination: M8 specification ready to implement, no code inside the map (owner, Q1).
- Tracker: this local file, no GitHub issues (owner, Q2).
- Presentation: **both** the lesson debrief (main place) and a short HUD message in free flight (owner, Q3).
- Thresholds: provisional and marked as such, derived from the model; the owner may fly and adjust them
  later (owner, Q4).
- Aft CG rule: **dropped from M8** (five rules, not six); the CG is fixed in the model, so no recorded quantity
  can back it (owner, Q5). The plan's M8 line must be amended when M8 is implemented.
- Crosswind: the frame gains the **wind vector in NED**; the rule computes the crosswind component against the
  runway heading; a contract test covers the new field (owner, Q6).
- Rules 1-5 as in the table below, with ordering/limit/language (owner, Q8-Q13). Rule 5 uses the lesson's 8.7 m/s.
- Fixtures: failing and passing flights are **recorded by script** with the current model, like the M7 lesson
  fixtures; the owner flies nothing for M8 (owner, Q7).

## Not yet specified

- Final wording of each explanation (the shapes below are examples, to be fixed at implementation, in Spanish).
- Exact heading source for the runway-relative crosswind component (lessons fly north, heading 0).

## The five rules (all read only the 5 s buffer; all thresholds provisional)

| # | Rule | Fires when | Cites |
|---|---|---|---|
| 1 | Stall | angle of attack above the wing's `alphaStall` (derived) for at least 0.2 s | `angleOfAttack`, `airspeed`, `channels.elevator` |
| 2 | Excess sink at touchdown | vertical speed before the first ground contact above 1.2 m/s (same as lesson 4) | `velocity`, `position`, `contacts` |
| 3 | Crosswind | crosswind component of the wind above 3 m/s **and** centreline offset above 4 m | `wind` (new), `position`, `sideslip` |
| 4 | Thrust lost to damage | propeller or motor zone damaged **and** measured thrust below what the applied throttle gives | `damage`, `thrust`, `throttle`, `contacts` |
| 5 | Approach too slow | in the 5 s before touchdown, airspeed below **8.7 m/s** (the lesson 4 minimum, about 1.19 x Vs; 1.3 x Vs = 9.5 m/s was rejected because it would flag approaches the lesson passes) | `airspeed`, `position` |

Presentation: every rule that fires is shown, ordered by time (earliest cause first), at most 3 lines, in
Spanish; in the lesson debrief (main place) and as a short HUD message in free flight. Rules attach to the
lessons through the existing empty `diagnosisRuleIds` field. Each rule needs one passing and one failing
recorded fixture, and a contract test proves every cited quantity exists in the frame.

Frame change required: add the **wind vector (NED)** to `TelemetryFrame`, produced by the core.

## Out of scope

- Persisting diagnoses (belongs to M9).
- Moving the CG in the model, and with it an aft-CG diagnosis (a physics milestone of its own).
- Visual damage beyond the existing minimal markers (R5: no deformation, fracture or debris).

## Ticket: Aft CG rule has no quantity to cite
status: closed
type: grilling
blocked-by: []
claimed-by: agent

## Question

The plan lists "aft CG" as a diagnosis rule, but the CG is fixed in the model and no configuration axis
moves it, so no recorded quantity can support the rule (ADR-0003). Drop it, replace it, or add CG movement?

## Answer

Dropped from M8 (owner, Q5). Out of scope; recorded above.

## Ticket: Crosswind rule needs wind in the frame
status: closed
type: grilling
blocked-by: []
claimed-by: agent

## Question

Which wind quantity does the frame record for the crosswind rule?

## Answer

Wind vector in NED, produced by the core; the rule derives the crosswind component against the runway
heading; a contract test covers the field (owner, Q6).
