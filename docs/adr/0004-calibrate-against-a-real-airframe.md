# Calibrate against the owner's real airframe

The flight model is calibrated against one specific aircraft the owner owns and flies: the
FMS Ranger V2 1220 mm (EPO foam, electric, tricycle, no flaps), a model based on the Cessna
152. Targets are published specifications where they exist, derived values where the
arithmetic is auditable, and labelled estimates everywhere else.

The reason is falsifiability. A generic "1.2 m trainer" can only be judged by opinion, and
a simulator that feels fine and flies wrong passes every review. An aircraft the owner
flies weekly can be judged against a memory of real behaviour, which converts calibration
from taste into a bug report with a name: "it stalls later than mine", "it glides further
than mine".

## Considered Options

- **A generic trainer built from textbook coefficients**: no ground truth, so no way to
  settle a disagreement about how it flies.
- **The Cessna 152 itself**: it is the archetype, but the model is not a scale replica —
  its aspect ratio is 5.86 against the 152's ~6.9 — so calibrating to the 152 would
  calibrate to an aircraft nobody involved can fly.
- **The owner's FMS Ranger V2 1220 mm (chosen)**: published specs, one owner who can
  falsify the result from experience.

## Consequences

Numbers in `docs/calibration/ranger-v2-1220.md` are the acceptance criteria for M0, and the
owner's report on them is the verdict. Several quantities are not published (tail geometry,
control throws), so they are recorded as assumptions with the bound that settles them —
never silently invented. The default configuration used for grading is exactly this
airframe (foam, electric, tricycle), so the aircraft that grades lessons is the aircraft the
owner can compare against.
