# A tail hard point for the Ranger, and a fifth damage zone

The Ranger's aft fuselage now touches the ground. Until M10 the core's contact set was the
three gear stations and nothing else (`src/core/ground.ts`), so a nose-up rotation past about
11 deg with the mains on the strip drew the tail straight through the ground. The owner saw
it in the browser trial: "La cola no tiene contacto? Parece que atraviesa el suelo" (S10 of
`odd/tasks/polish-delivery.md`).

The decision has two parts, and both are the owner's ("Contacto y daño", S10):

1. **Contact.** An airframe may declare one optional, sourced `tailHardPoint` in its data file.
   The ground solver treats it as a fourth unilateral contact: frictionless, no steering, no
   brake, solved with the same normal impulse as the wheels and after them. Its load is reported
   apart from the three wheels (`tailLoad`), so everything that reads three wheels still reads
   three. Only the Ranger declares one ("Solo el Ranger"): the PA-18 already rests its tail on
   its tail wheel. The point is derived from the drawn tail cap today and pinned against the
   drawing by `tests/render/airframe.test.ts`; it is an estimate until measured on the airframe.
2. **Damage.** A hard arrival on that point scores a fifth damage zone, `tail`, whose cost is
   control effectiveness (elevator and rudder), on the same provisional footing as the other
   zones (`src/data/damage/zones.json`). A takeoff rotation onto the tail is far below the
   threshold; a tail-first landing or a real over-rotation is not.

## This amends plan risk R5

`docs/plan.md` R5 fixed damage at "four zones, parameter deltas only, per-flight, no debris" as
an ADR-level constraint against scope creep. This ADR raises it to **five zones** and keeps
everything else: the tail zone is still a parameter delta, per flight, with no debris and no
fracture. The owner made the change knowing it contradicted R5.

## Considered options

- **Contact only, no damage.** Smallest change and inside R5, but a tail strike would be free.
  Rejected by the owner.
- **Score the tail strike in an existing zone** (gear or wing). Keeps four zones but makes the
  debrief name the wrong part of the airframe.
- **A hard point on every airframe.** The PA-18's tail wheel already reaches the ground first.

## Consequences

- The Ranger can no longer pitch past the tail-touch attitude with its mains on the ground; any
  rotation number that relied on doing so moves, and is recorded in
  `docs/calibration/ranger-v2-1220.md`.
- The tail point's position must be measured on the owner's airframe; until then it follows
  the drawing, and the render test keeps the two together.
