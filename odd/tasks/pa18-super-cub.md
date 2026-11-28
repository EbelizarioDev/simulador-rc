# PA-18 Super Cub — a second aircraft

Feature: the owner's next model, the FMS PA-18 Super Cub 1700 mm, enters the repository as its own
airframe beside the Ranger V2. This slice writes its data file and this document and nothing else: no
physics, no mesh, no selector yet, and no change to any file the Ranger flies on.
Reference: `src/data/aircraft/ranger-v2-1220.json` (the schema, its provenance conventions and its group
comments), `src/core/aircraft.ts` (`validateAircraft` and the typed accessors),
`src/core/ground.ts` (the tricycle the gear model is built around), `docs/adr/0004` (provenance labels),
`odd/tasks/airframe-fidelity.md` (the Ranger's calibration and its L2 length-versus-tail-arm finding).

## Specs

**S1 — El avión nuevo es el SuperCub, y es un segundo avión, no un reemplazo.**
> "mejor agregar el nuevo PA18 SuperCub, ¿Necesitas que te busque algunos planos para el también?"

Consequence: the model is the **FMS PA-18 Super Cub 1700 mm**, and it is a **second aircraft alongside the
Ranger** — never a replacement. The Ranger's data file, its calibration document, its tests and the
physics it flies stay exactly as they are; both airframes are read by the same typed accessors
(`validateAircraft` and the accessors in `src/core/aircraft.ts`), and nothing under `src/core/`,
`src/render/` or `src/app/` changes in this slice.

**S2 — Every published FMS figure is stored as published, and every number that is not published says
what it rests on.**
> `docs/adr/0004`: a group is `published`, `derived` or `estimated`, and an estimate must state the
> assumption it rests on and what would settle it. "Never present an estimate as published."

Consequence: the public figures (span, length, area, flying weight, CG range, propeller, tyre size,
layout) are used verbatim and labelled `published`; every group and sub-group that is not is labelled
`estimated` and carries an `assumption` string that says what it was derived from and what measurement
would settle it. Where a Piper PA-18 or a comparable bush plane gives a defensible basis, the assumption
names it; where nothing does, it says plainly that the number is a placeholder pending the owner's
measurements. No number is given more precision than its basis.

**S3 — This aircraft is a taildragger: two mains ahead of the CG and a small tail wheel behind it, so the
gear stations need signs the tricycle data never needed.**
> Published: "6.25-inch balloon tyres on a CNC metal **taildragger** gear", floats optional.

Consequence: the data file records `mainWheelArmAheadOfCg`, `tailWheelArmBehindCg` and a `tailWheelRadius`
of its own — the Ranger's `mainWheelArmBehindCg` / `noseWheelArmAheadOfCg` / single `wheelRadius` describe
a tricycle and cannot describe this airframe. The ground model, the static load split and the resting
attitude all have to be re-derived from signed stations (`src/core/ground.ts`), which is T2.

**S4 — This aircraft has flaps: a control channel the Ranger does not have.**
> Published: "functional flaps".

Consequence: a control channel of its own — an **optional** one, shaped by S8 — with its own throws and
chord, its own deflection, a flap position on the pilot's inputs, and its increments in lift, drag and
pitching moment. `ControlChannel` in `src/core/aircraft.ts` was `'aileron' | 'elevator' | 'rudder'` and
stays the three moving surfaces, so the flap channel does not live in it: the data records it under
`control.flaps` and the core change is T3 (restated by S8), not a second number hidden in `aileron` and
not a fourth required channel the Ranger would have to fake.

**S5 — The mesh is built from the owner's three-view, when it arrives.**
> "¿Necesitas que te busque algunos planos para el también?"

Consequence: the owner offered a Piper PA-18 three-view and possibly the FMS manual; the reply asked for
both. Until the drawing arrives, the shapes the data cannot carry (taper, tip rounding, fin sweep, cabin
fractions) are not invented in a mesh, and the tail dimensions this file carries are the estimates the
drawing will replace or confirm (T4).

**S6 — The owner chooses which aircraft he flies: a selector, not a fork.**
> "agregar el nuevo PA18 SuperCub" — added *to* the simulator, not swapped in for the Ranger.

Consequence: the airframe is a value the simulation, the renderer and the app are handed, not a module
constant: `src/app/flight.ts` currently builds `AIRCRAFT` from one JSON import and everything downstream
reads that constant, so both aircraft have to become selectable without a second code path per airframe
(T5).

**S7 — A field the schema lacks is reported, not bent.**
> `src/core/aircraft.ts`: "unknown top-level key", and `validateAircraft`'s own sign checks.

Consequence: where this airframe cannot be expressed in the current schema the gap is written down — in the
data file's own `assumption`, in this document (F1–F3, log L2) and in the tasks that close it — instead of
being smuggled in as a negative distance in a field whose name says the opposite, or as an extra key nobody
reads. A missing or extra field is deliberate and named.

**S8 — Flaps are an optional capability the core reads, never a fourth mandatory channel, and the Ranger
keeps none.**
> L4: the owner chose the option the interface offered, labelled `Canal de flaps en el core (F2)`.

Consequence: `control.flaps` is a **typed, optional group** — the flap's chord `c'`, the fraction `f` of each
semi-span it covers, and the throw of every setting the model exposes (`takeoff`, `landing`) — and its
maximum deflection is the longest of those settings, derived and never stored a second time. `ControlChannel`
stays `'aileron' | 'elevator' | 'rudder'`: the Ranger has no flaps, and a **required** fourth channel would
force its data file to declare a surface the airframe does not have, which is precisely the promise S2 and
S7 make about not bending a field into a lie. An airframe without the group has no flaps, and every accessor
reads a clean wing off it.

A group that is incomplete or inconsistent is a **load error and never an ignore**: a chord that is not
positive or not shorter than the wing's local chord, a spanwise fraction outside (0, 1], a setting whose
throw is not inside (0, 90°], an unknown setting, a missing one, or a non-zero flap position asked of an
airframe that declares none — each refused with a message naming the field and the rule it broke. That is
what F2 is about: the silent ignore it measured is worse than a failure, because a flap that loads and never
flies is invisible. `FLAP_SETTINGS` is the declared order and the loader guarantees the throws **strictly
ascend** through it — takeoff above landing, or two settings at one angle, refused by name — which is what
makes the lever's ratchet (clean, each setting in turn, and back) correct as written, with no sort and no
fallback hiding a data file that lies.

The flap position rides on the pilot's inputs as `ControlInputs.flap`: 0 is clean — the only position an
airframe with no flap group accepts — and 1 is the longest setting the group declares, so the PA-18's 20 mm
takeoff stop is 0.5 of its 40 mm landing stop.

Every increment is derived from that geometry and the deflection, through the plain-flap effectiveness
relation named in `src/core/aero.ts` — `τ = 1 − (θ − sinθ)/π` with `θ = arccos(2c'/c − 1)`, a flapped-panel
normal force `c_n = CL_α · τ · δ`, a lift increment `ΔCL = c_n · f · (c'/c) · cosδ`, a drag increment
`ΔCD = c_n · f · (c'/c) · sinδ`, and a nose-down increment `ΔCm = −ΔCL · (1 − c'/(2c) − h_ac)` about the
aerodynamic centre. No number is added to any `src/data/aircraft/*.json` to make them come out right: every
constant is either a published coefficient already in the file or part of that relation.

With the lever closed the Ranger does not move **at all**: every coefficient, every catalogue number and
every trajectory identical to the last digit, because a closed lever adds exactly zero.

## Tasks

| ID | Task | Specs | Route | Commit |
|---|---|---|---|---|
| T1 | The data file `src/data/aircraft/pa18-super-cub-1700.json`: every published figure, every estimate with its basis and what settles it, the taildragger stations and the flap group recorded with the gaps they expose | S1, S2, S3, S4, S7 | worker | `—` |
| T2 | The ground model generalised to a taildragger: signed wheel arms, a third station that is a tail wheel with its own radius, a wheel id that steers the wheel at the back, and the static load split and resting attitude derived from them instead of assumed | S2, S3 | worker | `—` |
| T3 | The flaps in the core, as S8 states them: a typed optional `control.flaps` group (its chord, its spanwise fraction and the throws of its settings, with the maximum derived), `ControlInputs.flap` carrying the position, and the lift, drag and pitching-moment increments derived from that geometry. **Not** a fourth `ControlChannel`: the Ranger has no flaps, and a required fourth channel would force its data file to declare a surface it does not have | S2, S4, S8 | worker | `—` |
| T4 | The mesh from the three-view: the airframe built from the published dimensions and the owner's Piper PA-18 drawing, the same way `src/render/geometry.ts` builds the Ranger from its own data | S2, S5 | worker | `—` |
| T5 | The aircraft selector: an airframe registry, and `src/app/flight.ts`, the viewer and the app taking an airframe instead of the module-level `AIRCRAFT`, with the owner choosing which one he flies | S1, S6 | worker | `—` |
| T6 | The three schema gaps closed with the code change they need (F1 a mixed-provenance `Geometry`, F2 the flap channel, F3 the taildragger gear) — or waived in writing by the owner | S2, S3, S4, S7 | worker | `—` |
| T7 | Tests: a second-aircraft data test pinning every published figure, the provenance of every group, and the estimates that must not be labelled published; plus a loader test for the registry | S2, S7 | worker | `—` |
| T8 | Verification: `npm test`, `npm run typecheck`, and the owner's eyes on which aircraft he is flying | S1, S6 | humano | `—` |

Dependencies: T1 → T2 → T3 → T4 → T5 → T7, with T6 closing the gaps T2–T4 run into. T8 is the owner's,
because "es el avión que quiero volar" is not a test.

T3 was first written as "`ControlChannel` gains `flaps`" and S8 supersedes that wording: making the flap a
fourth required channel would have forced the Ranger's data file to declare a surface the airframe does not
carry, so the flap is an optional group beside the three channels rather than a fourth member of them.
Nothing else in T3 changed — the throws and chord still come from the data file, the position still rides on
the pilot's inputs, and the lift increment is still in the lift model, with its drag and moment beside it.

## Log

**L1** (the owner, verbatim, and the reason this slice exists):

> "mejor agregar el nuevo PA18 SuperCub, ¿Necesitas que te busque algunos planos para el también?"

He picked the **FMS PA-18 Super Cub 1700 mm** and offered to look for drawings. The reply asked for the
**Piper PA-18 three-view** and, if he has it, the **FMS manual**. **Neither has been received at the time
of writing**: the three-view has been requested, not delivered, so every tail dimension, every arm and
every control throw in the data file is an estimate that the drawing is expected to confirm or replace,
and every one of those groups says so in its own `assumption` string.

The published figures the file is held to, as given with the request:

- **Dimensions**: wingspan 1.700 m, overall length 1.136 m, wing area 0.420 m² (42 dm²).
- **Mass and balance**: flying weight 2.100 kg, CG 80–85 mm behind the leading edge.
- **Power system**: 3541-750KV outrunner, 45 A ESC, 12×7.5 two-blade propeller, 4S 2200–2600 mAh.
- **Servos**: six, 17 g each.
- **Landing gear**: 6.25-inch balloon tyres on a CNC metal **taildragger** gear; floats optional.
- **Controls**: functional flaps.
- **Claimed performance**: STOL takeoff under 3 m.

**L2** (T1 done; the commits are the parent's, so the rows stay at `—`).

`src/data/aircraft/pa18-super-cub-1700.json` carries the same thirteen top-level groups as the Ranger's
file, in the same order, with the same group-level `provenance` / `assumption` convention; its `notes`
says what the second airframe is and where the two structural differences live. Field by field:

| group | provenance | what is in it, and on what basis |
|---|---|---|
| `geometry` | `estimated` (mixed, labelled with its weakest member) | **published**: wingspan 1.700 m, wing area 0.420 m², overall length 1.136 m. **estimated**: tailplane span 0.44 m, tailplane area 0.061 m², fin area 0.044 m² — FMS publishes no tail dimensions, so the Ranger's tail volume coefficients (Vh 0.374, Vv 0.039) are carried over and solved for this airframe's area, mean chord 0.247 m and span, with a tail aspect ratio of 3.2. Settled by the three-view |
| `tailGeometry` | `estimated` | arms 0.64 m and 0.64 m (vertical set equal to horizontal, the Ranger's convention). 0.56 of the published length, from the Ranger's own arm-to-length ratio 0.58. Cross-checked against the published length: arm + ¾ tailplane chord puts the tail's trailing edge 0.744 m behind the CG and leaves 0.392 m for the nose, which sums to exactly 1.136 m — the published length *can* house this arm, unlike the Ranger's 0.55 m (airframe-fidelity L2) |
| `mass` | `published` | flying weight 2.100 kg, CG 0.080–0.085 m, nominal 0.0825 m (the range's midpoint, the only arithmetic in the group) |
| `pointMasses` | `estimated` | seven points summing to exactly 2.100 kg: wing 2 × 0.22 kg at y = ±0.49 m (b/√12, so roll inertia matches a rod of the published span to 0.4 %), fuselage 0.62, tail 0.13 (including the tail wheel), motor 0.21, battery 0.28, systems 0.42 (gear and balloon tyres included). The centroid lands 6 mm behind the published CG. Settled by a bifilar or pendulum test |
| `lift` | `estimated` | CL0 0.25, CLα 4.4 /rad, CLmax 1.40, α_stall 0.26 rad, post-stall slope −1.2. CL0 + CLα·α_stall = 1.394, so the wing reaches CLmax exactly where it stalls; stall speed 7.56 m/s at sea level. Flaps are deliberately *not* folded in — that is the missing channel (F2) |
| `drag` | `estimated` | CD0 0.048 (the Ranger's 0.04 plus a fifth for 0.159 m balloon tyres, struts and flap hinges), e 0.75. Bounded by the consequence: best L/D 9.2:1, the Ranger's own order |
| `lateral` | `estimated` | Cl_β −0.10, Cn_β 0.10, roll damping −0.50, pitch damping −7.0, yaw damping −0.12: the Ranger's textbook values shifted for a longer arm, a bigger fin and a larger span, with yaw damping keeping the Ranger's ≈1.2×Cn_β ratio. Each shift is stated as a direction, not a measurement |
| `control` | `estimated` | **nothing is published**: throws 11/14, 14/21, 17/21 mm are the Ranger's published dual-rate table scaled by 1.700/1.220 = 1.39 and rounded; flown rates are the owner's Ranger habit (aileron low, elevator low, rudder high). Chords 0.065 / 0.070 / 0.080 m give 9.7° / 11.5° / 15.2° at the flown rates |
| `control.flaps` | `estimated` | **the channel the Ranger does not have**: chord 0.070 m (28 % of the mean chord, the one number with a geometric basis), throws 20 mm (takeoff) and 40 mm (landing), i.e. 16.6° and 34.8°, inside the 49 mm the chord allows at 45°. Both throws are **placeholders** |
| `thrust` | `estimated` | thrust-to-weight 0.90 (placeholder in the Ranger's 0.93 class), designRpm 8300 (750 KV × 14.8 V de-rated by the 0.75 a propeller takes), τ 0.02 s and cruise 0.5 both carried from the Ranger as placeholders. Pitch speed 26.35 m/s and falloff 0.038 /(m/s) are derived from the published prop, never stored |
| `prop` | `published` | 0.3048 m diameter (12 in), 0.1905 m pitch (7.5 in), two blades |
| `slipstream` | `estimated` | no number, on purpose, like the Ranger's: the wake is solved from instantaneous thrust, the 0.0730 m² disc and the airspeed. The tailplane sits 0.34 + 0.64 = 0.98 m behind the disc, **3.2 disc diameters**, just past the three this repository already pins as the far-field bound. The only estimate it inherits is the motor's 0.34 m station |
| `gear` | `estimated` | **taildragger**: mains 0.09 m **ahead** of the CG, tail wheel 0.68 m **behind** it, tail wheel radius 0.020 m, half-track 0.175 m, main tyre radius 0.0794 m (the published 6.25 in tyre halved), axle 0.12 m below the CG, μ 0.6, rolling resistance 0.04, brake 0.20 N·m/wheel, steer limit 0.35 rad. Consequences, derived: 11.7 % of the weight on the tail wheel, 2.5 N of braking under the 5.45 N of grip, CG 0.199 m above the strip and the axle line 4.4° nose-up |
| `derivatives` | `estimated` | tail lift slope 3.5 /rad, downwash reduction 0.6, quarter-chord AC 0.25, effectiveness 0.5 / 0.4 / 0.45, aileron span fraction 0.40 (the flap takes the inboard 60 %), CY_β −0.35. The published CG sits at 33.4 % of the mean chord, 8.4 % of it behind the AC — the static margin this estimate leaves |

**The three fields the schema does not have.** This is the first real finding of the feature, and it is
recorded rather than worked around:

- **F1 — `Geometry` carries one provenance for six numbers, three of which FMS publishes and three of
  which nobody does.** The file's `geometry` group is therefore labelled `estimated` (the conservative
  error) with an `assumption` that names the published three. Splitting it needs a nested sourced
  sub-group, the way `ControlSurfaceChords` already works for the chords; the type has none for geometry.
- **F2 — there is no flap channel. CLOSED (see L4).** `ControlChannel = 'aileron' | 'elevator' | 'rudder'`, and
  `ControlParams` keys `maxDeflectionMm`, `flownRate` and `controlSurfaceChordM` by it. The file recorded
  `control.flaps` with its own throws and chord; the accessors neither rejected nor read it — measured,
  `'flaps' in validated.control` was `true`, `deriveAll(...).flownDeflectionRad` still had exactly three
  keys, and `flownDeflectionRad(aircraft, 'flaps')` threw
  `Cannot read properties of undefined (reading 'undefined')`. That was a silent ignore, not a
  validation error, which is worse: a flap could be added to the file and nobody would notice it never
  flew. L4 closes it: the group is typed, validated and read, and it carries its own lift, drag and
  moment increments.
- **F3 — the gear cannot be a taildragger. CLOSED (see L3).** `GearParams` declares `mainWheelArmBehindCg` and
  `noseWheelArmAheadOfCg`, both documented and validated as positive
  (`invalid aircraft parameters: gear wheel arms must be positive, mains behind the CG and nose ahead of
  it`), a single `wheelRadius`, and `src/core/ground.ts` fixes the wheel ids as
  `'mainLeft' | 'mainRight' | 'nose'` with `BRAKED` on the mains and steering on the nose. A taildragger
  needs the main arm's sign reversed, a third station that is a tail wheel, a radius for it, and a
  reference point that steers the wheel at the back. Writing the true stations as negative numbers in the
  tricycle fields would pass nothing and mean nothing, so the file carries
  `mainWheelArmAheadOfCg`, `tailWheelArmBehindCg` and `tailWheelRadius` instead, and `validateAircraft`
  rejects the airframe with exactly the message above (the two fields it demands are `undefined`).

**What the accessor check measured.** A throwaway script in `/tmp` (deleted afterwards) imported
`src/core/aircraft.ts` and `src/core/ground.ts` directly:

- The **Ranger** still loads and derives: AR 5.860, mean chord 0.2082 m, stall 7.27 m/s, static thrust
  9.94 N, wheelbase 0.143 m, loads 4.48 / 4.48 / 1.72 N, `wheelbase()` and `staticWheelLoads()` unchanged.
- The **PA-18 as written** is rejected with F3's message above, and nothing before the gear is rejected:
  in a diagnostic probe that renamed the two gear arms **in memory only** (never written to the file)
  `validateAircraft` accepted the remaining twelve groups and derived AR 6.881, mean chord 0.2471 m, wing
  loading 5.00 kg/m², CG 33.4 % MAC, stall 7.56 m/s, static thrust 18.53 N, pitch speed 26.35 m/s, the
  tail 3.22 disc diameters back, deflection angles 9.7° / 11.5° / 15.2°, I = (0.1065, 0.0724, 0.1771)
  kg·m², wheelbase 0.770 m and static loads 9.09 / 9.09 / 2.41 N summing to the 20.59 N weight. Every
  number in the table above is what the accessors actually read, not what the file merely says.
- So: **everything else in the file is accepted**; the gear arms are the one thing `validateAircraft`
  rejects, and the flap channel is the one thing it silently ignores.

`npm test` and `npm run typecheck` are green with this file in the tree (it is not imported yet, so no test
and no type reads it); the second airframe gets a data test of its own in T7, once the selector and the
gear model can carry it.

**L3** (F3 closed; the commits are the parent's, so the rows stay at `—`).

The gear is one core with two layouts, and the layout is data. `GearParams` gains `layout: 'tricycle' |
'taildragger'` and keeps **every arm a positive magnitude whose name states its direction** — the Ranger's
`mainWheelArmBehindCg` 0.023 / `noseWheelArmAheadOfCg` 0.12, the PA-18's `mainWheelArmAheadOfCg` 0.09 /
`tailWheelArmBehindCg` 0.68 plus its own `tailWheelRadius` 0.02. No measured number of either airframe
moved; the only data change is the marker (`layout: "tricycle"` in the Ranger's file, `layout:
"taildragger"` in the PA-18's, whose two gear sentences now state the derived rest pose instead of the gap).

The one rule that removes the sign convention: **`gearStations(aircraft)`**, the single place the two names
become signed body-axis offsets. It returns three `WheelStation`s — `id`, signed `armX` (positive *ahead* of
the CG, for both layouts), signed `armY`, `axleDrop`, `tyreRadius`, and the two roles `braked` and `steers` —
all derived from `layout`, so a reader never has to remember that a number in a field called "behind" means
ahead. From it: `wheelbase` is `|armX_main − armX_third|`; `contactOffsets`/`clearances`/`gearReach` read
the stations; the braking torque is divided by **that station's** radius; `steerAngle` turns the station whose
`steers` is true, through `steeringSign`, which is `+1` when the steering wheel is ahead of the CG and `−1`
when it is behind it (a right pedal yaws the nose right on both layouts — a tail wheel turned right takes the
tail right and the nose left, so its linkage turns the other way); `restingPitchRad` solves
`tan t = (z_main − z_third) / (x_main − x_third)` and is **exactly zero** on a tricycle, so `restHeight` is
its `-x_main sin t + z_main cos t` — 0.133 m on the Ranger as before, 0.19189 m at 4.4112° nose-up on the
PA-18 *(L3's measurement. `L15` gave the tail wheel a vertical station of its own: the PA-18 now rests at
10.4776° with its CG 0.17971 m up, from the same expression and no new rule)*. `staticWheelLoads` balances the *vertical* normal forces on their **horizontal** arms
(`d = x cos t + z sin t`), which is the arm ratio at `t = 0` for a tricycle and 13.6 % on the PA-18's tail
wheel at its rest attitude, agreeing with the contact solver to five decimals.

Renames and shape changes the app must be read against, none of them a behaviour change for the Ranger:

| before | after |
|---|---|
| `WheelId = 'mainLeft' \| 'mainRight' \| 'nose'` | `+ 'tail'`; the third station's id is the layout's (`nose` on a tricycle, `tail` on a taildragger) |
| `WheelLoads = { mainLeft, mainRight, nose }` | `Readonly<Record<WheelId, number>>`; the wheel an airframe does not have carries **0**, because a wheel that is not there holds up nothing |
| `contactOffsets`/`clearances` keyed by three ids | keyed by all four, with `NaN` for the wheel the airframe does not have — not 0 (a real station), not a negative (the opposite direction) |
| `WHEEL_IDS` = every wheel | unchanged value, now documented as the HUD's tricycle trio until the selector lands (T5); the layout-aware list is `wheelIds(aircraft)` |
| `mainWheelArmBehindCg` / `noseWheelArmAheadOfCg` validation | per-layout sign checks, and a file carrying the *other* layout's station is rejected |

**The arm a layout does not have is `NaN`**, written by `validateAircraft` and never by a file. The type keeps
both pairs as `number` so `src/render/geometry.ts` and `src/render/airframe.ts` — which read the Ranger's
`mainWheelArmBehindCg` / `noseWheelArmAheadOfCg` / `wheelRadius` and are not in this slice — keep compiling
untouched; `NaN` is what makes asking a taildragger for a nose arm fail loudly instead of returning a
plausible number.

**The Ranger did not move.** A differential probe ran the same 750-step grounded trajectory (0.7 throttle,
0.3 elevator, 0.5 rudder, brakes on from 1.2 s) plus every derived value against the base commit's core and
against this one: **all 61 shared numbers identical to 17 significant digits**, and the only difference in
the whole output is the one `NaN` line the new `tail` clearance adds. The untouched scenario and sign-off
suites say the same in the units the owner reads: wheelbase 0.143 m, 16.1 % static on the nose
(1.7192 N of 10.6892 N), rest height 0.133 m, tip-back margin 9.81°, takeoff run 12.88 m, landing roll
9.81 m, kinematic turn radius 0.392 m — no test of theirs edited.

**The PA-18 loads, rests and settles.** `validateAircraft` accepts the file with the numbers it carries;
`gearStations` gives `mainLeft`/`mainRight` at `armX` +0.09 (ahead) and `tail` at −0.68 (behind); the derived
rest pose is 4.4112° nose-up with the CG 0.19189 m above the strip and **all three contacts at 0.000 m**; the
resting load split is 8.8961 N / 8.8961 N / 2.8018 N on a 20.594 N weight — 13.6 % on the tail wheel at that
attitude *(all of it superseded by `L15`, which stands the same airframe at 10.4776°, 0.17971 m and
8.6564 / 8.6564 / 3.2811 N — 15.93 % on the tail wheel. The solver-versus-analytic agreement this entry
measured is what did not change)*, against the 11.7 % the arms give at zero pitch (0.09 / 0.77), which is the number the file's own
prose used and has been corrected to state both. Half a second of full right pedal at 3 m/s turns the nose
+0.487 rad and full left −0.487; full brakes from 3 m/s stop it dead while the unbraked roll keeps 0.528
m/s; dropped from 3° steeper than its rest attitude and 2 cm high it lands the tail wheel first, touches
down on all three with **no penetration at any step**, and holds still at exactly its derived height and
pitch.

**The two guards that were silent before** are in `tests/unit/ground.test.ts`: *steers the tail wheel and
brakes on the mains, read from the layout* and *yaws the nose the way the pedal points, and brakes with the
pedal held*, both reading `gearStations`/`steerAngle` and both measured through the solver. Against the stage
of this work in which the geometry was generalised but the steering was still hard-coded to the id `nose`,
the pedal turned **nothing at all** (3.8e-4 rad) because this airframe has no wheel by that name — that is
the failure the guard exists for. The tricycle's own guard is the existing *yaws the airframe the way the
pedal points* plus *steers the nose wheel with the pedal*, which stayed green throughout with the same
numbers.

Verification, all green: `npx vitest run tests/render` 186 passed / 3 skipped, `npm test` 478 passed / 3
skipped, `npm run sign-off` 17 passed, `npm run typecheck` exit 0.

**L4** (F2 closed; the commits are the parent's, so the rows stay at `—`).

The owner's words, verbatim:

> "Vamos a dejarlo así, con qué seguimos ahora?"

and what he picked, as the interface offered it — a **UI selection**, not prose he wrote:

> **Canal de flaps en el core (F2)**

So the flap position F2 recorded is now closed in the core rather than waived, and the shape of the closure
is S8's, not T3's original wording. The reason is the Ranger: it has no flaps, so a fourth **required**
`ControlChannel` would have made its data file declare a surface the airframe does not carry — a field bent
into a lie, which S2 and S7 refuse. The flap therefore lives in a typed, **optional** group beside the three
moving surfaces.

**What the core does now, file by file.**

| file | what changed |
|---|---|
| `src/core/aircraft.ts` | `control.flaps` is typed (`FlapParams`: `controlSurfaceChordM`, `spanwiseFraction`, `settingsMm` for `takeoff` and `landing`) and optional on `ControlParams`; `validateFlapGroup` is the loader guard; the accessors are `hasFlaps`, `flapPosition`, `maxFlapDeflectionMm`, `flapSettingPosition`, `flapDeflectionRad`, `flapChordFraction` and `flapEffectiveness`. `ControlChannel` is untouched, and `deflectionRad`, `flownDeflectionRad` and `deriveAll().flownDeflectionRad` stay closed over its three members, so no caller can ask for a deflection the airframe cannot produce |
| `src/core/aero.ts` | `flapLiftIncrement`, `flapDragIncrement` and `flapPitchMomentIncrement`, built from the geometry through the relation quoted in their docblock; `liftCoefficient`, `dragCoefficient`, `dragCoefficientAtAlpha`, `liftForce`, `dragForce` and `longitudinalForce` take the lever as a trailing optional argument, 0 = clean |
| `src/core/forces.ts` | `ControlInputs.flap?: number` (optional on the type because it is optional on the airframe, so every caller written before flaps existed still means clean), `NEUTRAL_CONTROLS.flap = 0`, `aerodynamicForce` resolves the lever **before** it looks at the airspeed so the refusal cannot be hidden by a standstill, and `aerodynamicMoment` adds the flap's moment to the pitch bracket unscaled by the slipstream, because it is the wing's moment and not the tail's |
| `src/core/simulation.ts` | the step hands `controls.flap` to the force and the moment |
| `src/data/aircraft/pa18-super-cub-1700.json` | `control.flaps` gains `spanwiseFraction: 0.6` — the inboard 60 % the `derivatives` group already stated from the other side, since the aileron takes the outboard 40 % — and its throws move to `settingsMm: {takeoff: 20, landing: 40}` so a setting the loader does not know can be named. `control`, `lift`, `flaps` and `notes` now say the channel is read and F2 is closed, and keep the honest label: the throws are still placeholders |

**The loader refuses, and says what it refused.** The messages are the contract, each naming its field and
its rule: `control flaps controlSurfaceChordM must be positive`; `control flaps controlSurfaceChordM must be
less than the wing's local chord` (the local chord is the mean one — this schema carries no taper, so a wing
is `S/b` wide at every station); `control flaps spanwiseFraction must be inside (0, 1]`; `control flaps
setting "takeoff" throw must be positive`; `control flaps setting "landing" deflection must be inside
(0, 90] degrees`; `control flaps setting "cruise" is unknown`; `control flaps settingsMm must declare the
"landing" setting`; `control flaps group has an invalid or missing provenance`; and, at the moment of use
rather than of loading, `control flaps position 0.5 was requested on an aircraft that declares no flaps`.

**Every increment is geometry.** `c'/c = 0.28333` on the 0.2471 m mean chord gives a plain-flap
effectiveness `τ = 0.644209`, and the two stops then give, all read from the loaded airframe and none of
them stored:

| | takeoff (lever 0.5, 20 mm) | landing (lever 1, 40 mm) |
|---|---|---|
| flap angle `δ` | 16.6015° | 34.8499° |
| lift increment `ΔCL` | 0.13380 | 0.24053 |
| drag increment `ΔCD` | 0.039892 | 0.16748 |
| moment increment `ΔCm` | −0.081396 | −0.14632 |

The lift increment sits **inside** the declared envelope: `lift.clMax` 1.40 is the clean wing's ceiling and
the schema carries no flapped one to raise it with, so a flapped curve shifts up and cannot exceed a number
nobody measured. With the lever closed all three increments are exactly `0`, and `liftCoefficient`,
`dragCoefficient` and the assembled moment are the values of old — not close to them, equal.

**The PA-18 flies.** At a fixed `α = 0.08 rad` and 11 m/s the flapped airframe makes more lift
(`ΔCL` 0.24053 on the coefficient, `ΔCD` 0.16748 and `ΔCm` −0.14632 with their signs asserted) than clean,
and the wing gets draggier and the nose heavier in the same proportion. At the clean trim speed (16.12 m/s)
the level balance moves from `α = 0.013040 rad` to `α = −0.040965 rad` — 3.09° less nose for the same
weight — and the flaps-down airframe still has a level-flight solution at the half-throttle the file
declares: 9.355 m/s at `α = 0.090932 rad`, against the 16.12 m/s clean and well above its own 7.562 m/s
stall. The trim point itself is still the airframe's clean one: `Cm0` is the number the flight model applies
on every step, and a flap adds a nose-down moment the stick holds rather than a second trim the airframe
remembers.

**The Ranger did not move.** A differential probe ran the same scripts against `HEAD`'s `src/` in a temp tree
(with a `node_modules` symlink) and this one: every derived value of both airframes (aspect ratio, mean
chord, wing loading, CG, stall speed, induced factor, deflections, inertia, pitch speed, disc area, thrust
axis and moment, gear stations and loads, rest height and pitch, clearances, trim and `Cm0`), the flap-zero
face of every new accessor, and two 750-step trajectories (a grounded run from rest at 0.7 throttle, 0.3
elevator, 0.5 rudder with brakes from 1.2 s, and an airborne run from the trim state) — **134 lines at 17
significant digits, 0 differing**. Bit-identical, not "within tolerance"; and the PA-18's data edit moved
none of its derived numbers either.

**The guards are tests, through the public interface** (`tests/unit/aircraft.test.ts`, `aero.test.ts`,
`forces.test.ts`, `simulation.test.ts`, `trim.test.ts`): 27 new tests, all observed red before the
implementation (`npx vitest run` on those five files: **27 failed | 136 passed**), green after it
(**163 passed**). They cover each loader rejection with its own message and the accepted PA-18 group and its
two boundary cases (a 90° setting is the closed end of the interval and loads, one millimetre past it does
not); an airframe with no flaps refusing a non-zero position through the accessor, the assembled force, the
assembled moment and the step — including at a standstill, where the aerodynamics are inert; the deflection
angles as numbers (0.6082455789102096 rad and 0.28975170143604745 rad); the three increments exactly zero at
lever 0 and their values at the two stops; the lift increment scaling with the spanwise fraction
(`0.2` → a third of `0.6`) and with `c'/c` at one flap angle (where the ratio is `τ(c'/c) · (c'/c)`); the
`CL_max` ceiling; and the level-flight balance above. The Ranger's own old behaviour is pinned in the same
files by *"leaves the moment exactly as it was with the flap lever closed"*, *"is exactly zero at a clean
position"* and the closed-lever half of *"refuses flaps on an airframe that declares none, at rest and in
flight"*, and no test of the Ranger's was edited.

Verification: `npx vitest run` **524 passed | 3 skipped (527)**, 33 files, all green; `npx tsc --noEmit`
exit 0.

**L5** (T5 done; the commits are the parent's, so the row stays at `—`).

The owner can now choose which aircraft he flies, in the browser and in the terminal, and the one he
chose is the one whose data, gear, HUD and physics he gets. The airframe stopped being the
module-level `AIRCRAFT` and became a value.

**The registry is one list, and it is data.** `src/data/aircraft/registry.ts` is the only place that
says which airframes exist: two rows, `ranger-v2-1220` and `pa18-super-cub-1700`, each with a label
for the HUD and the parsed file, loaded through `validateAircraft` — the loader the app already used.
Adding a third aircraft is a row there plus its JSON; no file under `src/app/`, `src/render/` or
`tools/demo/` names an airframe. Validation is loud by construction (`loadRegistry` is the whole
behaviour and is exported so the loudness is testable): a file that fails throws at load with the
loader's own message, never a skipped entry, because a selector that silently offered one model fewer
would be a lie about what can be flown. The JSON is imported `with { type: 'json' }`, which is what
makes one list work in the Vite bundle, in vitest and in the demo under Node's own type stripping —
`tools/demo/flight.ts` no longer reads its parameters with `node:fs`.

**Nothing reads `AIRCRAFT` behind the caller's back.** `AppFlight` and `DemoFlight` hold the airframe
they are handed (`constructor(windOn, aircraft)`) and `selectAircraft(aircraft)` swaps it; `readingsFrom`,
`hudRows`, the terminal HUD, the `Pilot`s and the `Viewer` all take it as an argument. The default
argument survives only at the two outermost edges — `src/app/flight.ts`'s `AIRCRAFT` and
`tools/demo/flight.ts`'s — and each says so where it is: they are the registry's first entry, the model
the viewer and the demo open on. `tests/render/world.test.ts` (not editable here) pins the viewer's call
site to `flight.aircraft`, which is now also what the page hands it.

**L3 is closed where it had been left open.** `readingsFrom` and `DemoFlight.readings` walked the
tricycle's `WHEEL_IDS`, so a PA-18 had no `tail` entry to read, the `NaN` the ground model writes for a
wheel the airframe does not have won the `Math.min`, and the HUD reported `altitude: NaN` for a
taildragger. Both copies now ask `wheelIds(aircraft)`; the gear row of both HUDs reads the wheel the
layout names (`nose`/`tail`) instead of the trio, and `tests/scenario/harness.ts`'s `lowestClearance`
had the same bug from the same trio and now asks the same question. Nothing under `src/app/`,
`src/render/`, `tools/` or the app's own tests reads `WHEEL_IDS` any more.

**The selector is `M` in both**, because `C` is the camera and `F` the flap lever, and one decision
deserves one mnemonic. One press moves to the next entry in registry order, and the switch is a reset
onto the strip with the new airframe — time zero, at rest, sticks centred, flaps up — with the reset
running *after* the swap so the new model lands on **its own** gear at its own rest attitude
(the PA-18 rests 4.4° nose-up where the Ranger rests level). The flap lever re-reads its stops off the
new airframe (`Pilot.useAircraft`), so the Ranger's single stop does not survive onto the Cub and the
Cub's two settings do not survive back onto the Ranger; `src/app/main.ts` drops key repeats like the
other keys, and the terminal has no release event so a held `m` walks the list, exactly as a held `f`
walks the flap settings. `README.md` and `index.html` both carry the key.

**The HUD names the aircraft and the mesh.** Two rows, `Aircraft` (the selected model, with `[M: next
aircraft]`) and `Mesh`, which names the model whose *shapes* are being drawn and is flagged whenever
that is not the one being flown: `src/render/geometry.ts` still builds one set of shapes — cabin layout,
canopy, cowling sections, livery, checkers — from the Ranger's proportions, so a PA-18 is a
Cub-proportioned Ranger until T4, and the row says `Ranger V2 1220 shapes; this aircraft's own
are not modelled yet`. The terminal HUD carries the same aircraft line (it has no mesh to disclaim).

**The model is rebuilt, and the one it replaces is disposed.** `Viewer.setAircraft` calls
`buildAirframe(aircraft)` on the new airframe, `disposeAirframe` on the old one, and re-seats a
`CameraRig` on the new dimensions (the cockpit eye sits in the greenhouse the dimensions place), keeping
the view the owner was in. `disposeAirframe` is in `src/render/airframe.ts` and deduplicates: one tyre
geometry is shared by three wheels and the livery materials by whole families of parts, so the sets
release each GPU object exactly once instead of once per mesh it appears on.

**The gear half of the mesh refuses, and that is reported rather than hidden.** `airframeDimensions` in
`src/render/geometry.ts` — T4's file, out of this task's surfaces — declares `GearDimensions` as the
tricycle's two stations (`mainStationX: -gear.mainWheelArmBehindCg`, `noseStationX:
gear.noseWheelArmAheadOfCg`). On a taildragger those arms are `NaN` by design (L3), so the PA-18's model
carries `NaN` main and nose stations: `mainGearGeometry`, `noseLegGeometry` and the `steer` group are
built at `NaN`, three logs `computed min/max have NaN values` for the three affected geometries, and the
Cub is drawn **without gear legs and wheels** in the viewer — a visible hole, not a plausible lie, and
the `Mesh` row says `nor its taildragger gear` because of it. Driving those builders from the signed
stations is the tail half of T4; it was left undone here as instructed.

**The guards are tests, through the public interface** (`tests/unit/aircraft.test.ts`,
`tests/render/readings.test.ts`, `hud.test.ts`, `cameras.test.ts`, `tests/demo.test.ts`): 21 new tests.
They cover the registry's ids and that each entry is the object the loader produces from its file; an
unknown id refused with the list it does know; a payload that fails validation thrown instead of skipped;
`nextAircraft` wrapping round; the label in words and its fallback to the airframe's own name; that
`shapesSource()` is still the Ranger; `wheelIds` giving the tricycle a nose wheel and the taildragger a
tail wheel; the reading — **on the reading, not on the helper** — being a finite height above the strip
for both aircraft, parked and in the air, and carrying only the wheels that airframe has; the two
readers agreeing on the taildragger; the HUD naming the aircraft and the mesh, flagged when they differ,
and the gear row reading `tail DOWN` on the Cub; a switch resetting time, velocity, rates, position and
attitude to the new airframe's strip state with the sticks centred and the flaps up, and not carrying the
old state or an undeclarable lever across; the model's dimensions following the selection
(span 1.22 m against 1.70 m, length 1.136 m, a different nose and cabin station) with every geometry and
material of the replaced model disposed exactly once and unmounted; the cockpit eye seated in the canopy
of the airframe it was handed; and the demo's `M` cycling one switch per press while its scripted run
flies the Cub on the Cub's numbers — its own 4.4° rest pitch, a higher derived stall speed (7.56 against
7.27 m/s), a faster strip run (11.8 m/s against 10.9 m/s at t=2, both still on the wheels, from its
0.90 thrust-to-weight on a 26.35 m/s pitch speed) and a faster lift-off on the same second. The RED run
was observed before the implementation: `npx vitest run` on those five files, **7 failed | 29 passed**,
plus the three suites that could not resolve the registry at all.

Verification: `npx vitest run` **558 passed | 3 skipped (561)**, 33 files, all green; `npx tsc --noEmit`
exit 0; `npm run sign-off` **17 passed** and its **8 rows** unchanged — no coefficient, catalogue number
or calibration figure moved, and the Ranger's smoke report still reads 10.9 m/s at t=2 and lifts off at
t=3.

**L6** (the gear half of T4 done; the commits are the parent's, so the row stays at `—`).

Selecting the PA-18 used to draw it **without legs and wheels**, and this closes that: the renderer now
reads the gear stations from `gearStations`, the same single place the ground model reads them, so a
taildragger's signed stations are placed instead of the tricycle-only arms that are `NaN` on it (L3).
The model is no longer a plausible lie about the gear, and the `Mesh` row stops apologising for it.

**What was wrong.** `airframeDimensions` in `src/render/geometry.ts` built `GearDimensions` from
`gear.mainWheelArmBehindCg` and `gear.noseWheelArmAheadOfCg` — the tricycle's pair. On the PA-18 those
two fields are `NaN` by design, so `mainStationX` and `noseStationX` were `NaN`,
`mainGearGeometry`, `noseLegGeometry` and the steer group were built at `NaN`, three geometries logged
`computed min/max have NaN values`, and the Cub was drawn with a fuselage, wing and tail but no gear.
It was reported rather than hidden in L5; this entry is that report closed.

| before | after |
|---|---|
| `GearDimensions.mainStationX: -gear.mainWheelArmBehindCg` | `mainStationX: main.armX`, from `gearStations` |
| `GearDimensions.noseStationX: gear.noseWheelArmAheadOfCg` | `thirdStationX: third.armX`, plus `thirdStationId: 'nose' \| 'tail'` |
| one `wheelRadius` / `wheelWidth` for all three wheels | the mains' own, and `thirdWheelRadius` / `thirdWheelWidth` from the third station |
| one `axleY` for all three wheels | `axleY` and `thirdAxleY`, each from its own station's `axleDrop` |
| `restHeight: gear.axleHeightBelowCg + gear.wheelRadius` | `restHeight(aircraft)` — the core's own derived height (0.133 m on the Ranger, 0.19189 m on the PA-18) |

**File by file.** `src/render/geometry.ts`: the interface is role-named and layout-agnostic; a private
`gearDimensions(aircraft)` reads `gearStations` and checks every placeable field; the tyre and hub
profiles are factored into `tyreGeometry`/`hubGeometry` so `wheelGeometry`/`wheelHubGeometry` (mains)
and `thirdWheelGeometry`/`thirdWheelHubGeometry` share one family; `tailLegGeometry` is a new short
fork-and-strut leg using the same `flatStrut`/`strut`/collar builders as the nose and main legs;
`thirdLegGeometry` dispatches on `thirdStationId`; `noseLegGeometry` now reads the **third** station's
radius, width and axle drop (identical numbers on the Ranger), and `gearLegGeometry` merges the main
legs with whichever third leg the layout names. `src/render/airframe.ts`: the steer group is
`noseSteer`/`tailSteer`, the leg `noseLeg`/`tailLeg`, the wheel `wheel-nose`/`wheel-tail`, the records
`wheels`/`wheelHubs` carry the two mains and the third wheel is `thirdWheel`/`thirdWheelHub` with
`thirdWheelId`; the tail tyre spins at its own radius. `src/app/hud.ts`: the `Mesh` row now says only
what is still true — the **shapes** are the Ranger's until T4 — and nothing about missing gear.
`src/render/viewer.ts` needed no change: it already rebuilds via `buildAirframe(aircraft)`, and the new
`tests/render/airframe.test.ts` pins that the model's dimensions are `airframeDimensions`'.

**The guard is the boundary, and it names what it refused.** A gear dimension that is not finite throws
at the moment the dimensions are built, so a future airframe cannot reintroduce a silent mesh:
`airframeDimensions: gear.mainStationX is not finite for aircraft "<name>"; a gear station that cannot
be placed is a build failure, never a mesh with NaN vertices`. Every other field is checked the same
way, in station order, so the message names the field and the aircraft rather than a console warning.

**The Ranger did not move a single vertex.** A `git archive 87a8109` tree and this working tree (with
`node_modules` symlinked) each built the Ranger's five gear geometries and dumped every position:
`mainGear` 1032 vertices, `noseLeg` 2184, `gearLeg` 3216, `wheel` 3264, `wheelHub` 912 —
**31,824 scalar values compared, 0 differing**, vertex counts equal. `dimensions.gear` differs only in
its new fields (`thirdStationX` 0.12, `thirdStationId` `nose`, `thirdWheelRadius` 0.028,
`thirdWheelWidth` 0.0252, `thirdAxleY` -0.105), and `restHeight` is 0.133 in both. The Ranger's gear
meshes are bit-identical, not "within tolerance".

**The PA-18's gear is now drawn from its own stations.** `mainStationX` +0.09 (mains ahead of the CG),
`thirdStationX` -0.68 with `thirdStationId` `tail`, `thirdWheelRadius` 0.020 (its own, against the
0.0794 m main balloon tyre), `thirdAxleY` -0.12. The assembled model's lowest drawn point is within
0.12 mm of the strip at its 4.41° rest attitude — the core places a contact one body-axis radius below
its axle, so a rigid tyre circle pitched by p reaches r(1−cos p) below the plane; the geometry cannot be
tighter than the contact model it is seated on. A right pedal turns `tailSteer` positive (the linkage is
reversed behind the CG), and the tail tyre spins at `groundSpeed / 0.020` where the mains spin at
`groundSpeed / 0.0794`.

**The guards are tests, through the public interface** (`tests/render/geometry.test.ts`,
`airframe.test.ts`, `hud.test.ts`): the PA-18's dimensions equal `gearStations`' own signed arms,
radius and drop; the tail station is behind the CG and the mains ahead of it; the tricycle keeps its
nose station and shares the mains' tyre; an aircraft whose main or tail arm is `NaN` throws with the
field and the airframe's name in the message; every vertex of seven gear geometries is finite for both
aircraft; the tail wheel is the PA-18's own radius (and smaller than the mains); the assembled
taildragger carries `wheel-tail`, `hub-tail`, `tailLeg`, `tailSteer` and no nose wheel; its dimensions
are the ones `airframeDimensions` reports for both aircraft; and the `Mesh` row names only the shapes
gap. The RED run was observed before the implementation: `npx vitest run` on those three files,
**19 failed | 122 passed | 3 skipped**, the new geometry assertions failing on the missing fields and
the `NaN`/no-throw station, the PA-18 model test on the missing `thirdWheel`, and the HUD test on the
old `nor its taildragger gear`. Green after it: **141 passed | 3 skipped**.

Verification: `npx vitest run` **572 passed | 3 skipped (575)**, 33 files, all green; `npx tsc --noEmit`
exit 0; `npm run sign-off` **17 passed**, exit 0.

**The one file outside the surfaces was widened, and the stale note was corrected in it.**
`tests/render/cameras.test.ts`'s suite docblock said `GearDimensions` "declares the tricycle's two
stations, so building the Cub's model feeds `NaN` … three warns about a NaN bounding box", which stopped
being true once the stations came from `gearStations`: the suite passes unchanged and the Cub's model is
finite. The stale note was reported first, as a note on a file outside this task's allowed edit surfaces,
and then edited under a widening grant — its corrected docblock says what the gear dimensions actually
are — and that correction landed in the same commit as the rest of this entry. T4's *shapes* remain the
Ranger's; only the gear is now the selected airframe's own.

**L7** (the extraction half of T4 done; the commits are the parent's, so the row stays at `—`).

The owner's words, verbatim:

> "Subí un archivo de un PA18, no es el de FMS directamente pero te puedes basar en el y ajustar las
> proporciones, haz eso primero"

and the file he uploaded: **`Reference/Super_Cub.dwg`**, an AutoCAD AC1014 (R14) drawing that is *not* the
FMS airframe and that stays git-ignored. This entry is the *extraction* and the data: the numbers the mesh
needs before it can be built. **No geometry was written**, so T4's mesh is still open — what closes here is
the measurement half of it, and the three tail figures the `geometry` group had only ever estimated.

**The drawing is a structure and parts layout, not a three-view.** Converting it (`@mlightcad/libredwg-web`
0.9.4 in a throwaway `/tmp/dwgtool`, GPL-3.0 used as a tool and never linked into this repo) gives **1182
model-space entities**: 1054 `LINE`, 68 `SPLINE`, 25 `ARC`, 17 `CIRCLE`, 1 `MTEXT`, 1 `INSERT` with 15
`ATTRIB` and 1 `VIEWPORT`, on layers `0` (784), `LINES` (383), `FRAME025` (8), `TB` (4) and `FRAME050` (3)
— and the six other layers it declares (`FRAME035`, `FRAME070`, `FRAME100`, `FRAME140`, `FRAME200`,
`DEFPOINTS`) hold nothing.
There is **not one `DIMENSION` entity and not one `TEXT`**; the only words in the whole file are one MTEXT
(`{SERVO MOUNTING PLATE } \P {PLATE, PLYWOOD}`) and the title block's `INSERT` attributes, whose `SCALE` is
the placeholder `1:1` and whose `TITLE`/`OWNER`/`FILENAME` are literally `XXX`. So the drawing states no
scale and dimensions nothing, and every number below is a **measurement of its geometry in drawing units**.

What it draws, region by region (all measured, none guessed):

- a **wing panel** between x 247.00 and x 1166.67, y 581.84 to 805.80 — rectangular with a rounded tip;
- the **fuselage side view** (fin and rudder at x 151, cowl and spinner at x 1152) and the **fuselage plan
  view** (y 457 to 575, 118 units wide), to the same scale as each other;
- the **tailplane** as two mirrored halves (`8C1`, `C69`) and the **fin** inside the side view;
- the **main wheel** as a part (`443`–`447`), and a separate lens that is the wing's **root rib section**;
- the title-block frame on layer `LINES`.

**The measurements.** Units are the drawing's; a handle is the DWG entity the number was read from. `k` and
`ky` are the two scale factors derived below.

| figure | where in the drawing | drawing units | metres |
|---|---|---|---|
| overall length | side view, spinner apex `1D8` (x 1152.69) → rudder trailing edge `48C` (x 151.27) | 1001.43 | 1.136, published — **sets `k`** |
| wingspan | wing panel, root `710` (x 247.00) → tip outline `85F` (x 1166.67), × 2 | 1839.34 | 1.700, published — **sets `ky`** |
| wing chord | leading edge `E6C` (y 805.80) → trailing edge `710` (y 581.84) | 223.96 | 0.2541 at `k` |
| wing mean chord | that rectangle plus the rounded tip (x 1045.09 → 1166.67) | 217.61 | 0.2469 at `k` (published 0.2471, **0.1 %**) |
| wing area | **not dimensioned**; from the planform | 400 240 u² | 0.4196 at `k` × the published span (published 0.420) |
| tip rounding | `85F` cap, x 1045.09 → 1166.67 | 121.58 (13.2 % of the half span) | 0.1379 |
| front spar | `739`, y 768.88 | 16.5 % of chord | 0.0419 aft of the LE |
| rear spar | `771` / `76B`, y 634.50 | 76.5 % of chord | |
| flap/aileron chord | rear spar 634.50 → trailing edge 581.84 | 52.66 (23.5 % of chord) | 0.0597 |
| wing station | the roof's front corner, where the windshield ends (x 919.73, arc `4F4`…`509`) | 232.97 behind the spinner (23.3 % of the length) | 0.2643 |
| fuselage width | plan view, `9C9` (y 457.13) and `ABE` (y 575.13) at x 857.45…955.15 | 118.0 | 0.1339 |
| greenhouse | windshield base `42D` (982.9, 324.0) → roof front (919.7) → roof rear (`4DB`, x 617.4) | 365.5 (36.5 % of the length) | 0.4147 |
| windshield rake | `42D`: base (982.9, 324.0), top (914.8, 383.6) | 68.1 × 59.6 | **41.2° above the horizontal**, 48.8° from vertical |
| tailplane span | halves `8C1` and `C69`, 233.74 each | 467.47 (0.2542 of the span) | **0.432** at `ky` |
| tailplane chord | `8C1`, y 46.03 … 171.22 | 125.19 | 0.1420 at `k`; mean 0.0930 |
| tailplane area | enclosed area of `8C1` + `C69` | 38 296 u² | **0.0402** at `k·ky` |
| elevator chord | hinge pair `C66`/`C68` (y 118.52) → outline edge 46.03 | 52.70 (**42.1 %** of the tail chord) | 0.0598 |
| fin height | side view outline, y 290 … 485 | 195 | 0.2212 |
| fin chord | side view outline, x 147 … 334 | 189 | 0.2144 |
| rudder chord | hinge post `201`/`200` (x 234.4 … 238.9) → trailing edge 151.3 | 83.16 (**44.0 %** of the fin chord) | 0.0943 |
| fin area | side view outline, 65 % of its 189 × 195 box | 24 100 u² | **0.031** at `k²` |
| main wheel | circles `443`/`445`/`446`/`447`, centre (924.52, 129.62) | r = 37.5 | 0.0425 — the published 6.25 in (0.0794) **wins** |
| main gear station | the same circles | 228.17 behind the spinner (22.8 % of the length) | 0.2588; **0.088 ahead of the CG** with the published CG |

**The scale arithmetic, and why there are two factors.** Neither is a convenience; each is fixed by one of
FMS's published figures, and the only dimension the drawing disagrees with is the span.

- `k = 1.136 m / 1001.43 u = 1.1344 mm per drawing unit`, fixed by the published **length**.
- `ky = 1.700 m / 1839.34 u = 0.9242 mm per drawing unit`, fixed by the published **span**.

The split is forced by the drawing disagreeing with FMS on one ratio and agreeing on two. At `k` the drawn
airframe would span **2.087 m — 22.7 % longer than the published 1.700 m** — while (a) its chord over that
drawn span gives a mean chord of 0.2469 m against the published `0.420 / 1.700 = 0.2471 m`, **0.1 %**, and
(b) its length is 1.136 m by construction, because that is what `k` is. So the drawing's *chord* and
*length* are this airframe's and only its *span* is stretched: the published span wins, the spanwise
dimensions ride `ky`, and everything else rides the drawing's own scale. Two independent cross-checks say
the reading is right rather than tuned: the wing's area at `k` and the published span comes out **0.4196 m²
against the published 0.420 m²**, and the main wheel lands **0.088 m ahead of the CG** on the published CG
against the 0.09 m the gear group had already estimated.

**What the drawing does not provide** — and what therefore keeps its current estimate and its existing
label: any **dimension text at all** (so no figure is "measured" in the metrological sense), a
**dimensioned wing area**, the **propeller** (not drawn), the **gear track** (the plan view is a bare
fuselage and there is no front view), the **tail wheel** (no wheel but the main is drawn anywhere in the
file), the **cabin's height** (no front view, and no floor line is labelled — the fuselage's depth at the
cabin, y 201 … 385, is 184 units = 0.209 m, which is only the bound), the **aileron/flap spanwise split**
(both bays are drawn but nothing labels them; `derivatives.aileronSpanFraction` 0.40 and
`control.flaps.spanwiseFraction` 0.60 stay the file's), and the **tailplane's station** (the stabilizer is
not in the side view), so `tailGeometry`'s 0.64 m arm stays the estimate it was.

**What changed in the data file.** Only the three figures the drawing settles, plus the prose that quoted
the old ones. `geometry.horizontalTailSpan` 0.44 → **0.432 m**, `horizontalTailArea` 0.061 → **0.0402 m²**,
`verticalTailArea` 0.044 → **0.031 m²**; the group is still `estimated` (F1: one provenance for six
numbers, and the drawing is not FMS's airframe), and its `assumption` now names `Reference/Super_Cub.dwg`,
the two scale factors by value, which three figures are published and which three are measured off it, and
where it disagrees with FMS. `tailGeometry`, `lateral`, `control.controlSurfaceChordM`, `slipstream`,
`derivatives` and `notes` stopped quoting the old tail figures in the same edit — the tail's mean chord is
0.0930 m, not 0.139 m, and the tailplane is 0.432 m wide, not 0.44.

**The drawing's tail is smaller than the estimate it replaced, and that is the finding.** The Ranger's tail
volume coefficients, carried over to size this airframe's tail (L2), are what the old 0.061 / 0.044 m²
were; the drawing's elliptical, pointed tailplane is 34 % smaller and its fin 30 % smaller, which takes
`horizontalTailVolume` from 0.376 to **0.247** and `verticalTailVolume` from 0.039 to **0.028**. The
drawing is the only source for those surfaces, so its planform is what the file carries — but the *arm* is
the other half of a tail volume and the drawing does not fix it, so a later unit should decide the pair
together rather than move one. Nothing else moved: aspect ratio 6.881, mean chord 0.2471 m, wing loading
5.00 kg/m², stall 7.56 m/s, static thrust 18.53 N, the 4.41° rest attitude and the resting 13.6 % on the
tail wheel are all still the numbers L2–L6 recorded.

**The guards are tests, through the public interface** (`tests/unit/aircraft.test.ts`, 5 new): the tail
carried at the **proportion the drawing draws** — `horizontalTailSpan / wingspan` = 467.47 / 1839.34 and
`horizontalTailArea / wingArea` = 38296 / 400240, both read off the outlines, so a future edit cannot drift
the figures behind a scale factor nobody re-checked — plus the three metres themselves and their chord
(0.090 … 0.096 m); the three **published** figures still exactly 1.700 / 0.420 / 1.136; the group still
`estimated` with an `assumption` that names the drawing, `AC1014`, both scale factors by value and the
three published figures; an assumption present on **every** group this airframe labels `estimated`; and the
loader still accepting the file and carrying the measured figures through unchanged. The RED run was
observed first — `npx vitest run tests/unit/aircraft.test.ts`, **2 failed | 71 passed**, failing on the old
0.44 m span ratio and on the missing `Super_Cub.dwg` — and green after the data change: **73 passed**.

**One pin outside this unit's original surfaces moved with the data, under a grant.** The smaller tail
changes `Cm0` (0.014165 → 0.009926) and therefore the scripted demo's Cub run: `tests/demo.test.ts` pinned
the indicated airspeed at t=2 as `toBeCloseTo(11.8, 1)` and the run reads **11.7**. The parent widened the
allowed edit surfaces to that file on the rule that the tail figures come from the owner's drawing and the
demo pin is a derived reading, so the **pin follows the data and never the other way round** — reverting a
measured figure to keep a stale assertion green is the failure mode this project keeps refusing. Changed,
and nothing else in that file: the assertion's reading `11.8` → `11.7` (no tolerance added), the comment's
figure beside it, and a sentence in that comment saying why the number moved (the stabiliser and fin are the
drawing's outlines now, `Cm0` followed, the airspeed followed `Cm0`). Nothing the Ranger owns was re-pinned.

Verification, all green: `npx vitest run` **581 passed | 3 skipped (584)**, 33 files, exit 0;
`npx tsc --noEmit` exit 0.

For T4: the panel numbers are 1.700 m span, a **rectangular** wing of 0.2541 m chord with a **0.1379 m
rounded tip** (no taper — `WING_TAPER_RATIO` is still the Ranger's), spars at **16.5 % and 76.5 %** of the
chord, flap and aileron cut to **23.5 %** of it (0.0597 m, from the rear spar to the trailing edge), the
wing's leading edge **0.2643 m behind the spinner** (23.3 % of the length), a windshield raked **41.2° above
the horizontal** from 0.1926 m behind the nose to its top at 0.2699 m, a greenhouse 0.4147 m long, a
fuselage 0.1339 m wide, a tailplane of 0.432 m span over a 0.1420 m root chord with a 42.1 % elevator, and
— at the 0.64 m arm the file still carries — a fin 0.2212 m tall and 0.2144 m long at the root with a
44.0 % rudder. The structure each surface is drawn from (ribs on a 62.95-unit pitch, spars, hinge lines) is
in the DWG itself, but the **shapes the data cannot carry** — the rounded tip, the elliptical tailplan, the
cabin's curvature — are the drawing's and are not modelled yet: they are what T4's mesh is for. The
measurement table above is here so that unit does not have to convert the drawing again.

**L8** (T4's mesh done; the commits are the parent's, so the row stays at `—`).

The owner's words, verbatim:

> "Subí un archivo de un PA18, no es el de FMS directamente pero te puedes basar en el y ajustar las
> proporciones, haz eso primero"

and the file is L7's: `Reference/Super_Cub.dwg`. L7 measured it and wrote the numbers down; this
entry is the **mesh** those numbers were for. The 3D viewer no longer draws the PA-18 as a
Cub-proportioned Ranger: selecting it builds a Super Cub — a tube-and-fabric fuselage with a boxy
cabin under a 41.2° windshield, a round cowling, a high wing seated on the cabin's roof, the drawn
tail and a single-colour livery with no checker block — and the HUD's `Mesh` row stopped
apologising because there is nothing left to apologise for. The Ranger is unchanged, vertex for
vertex, and the differential below is the proof rather than the promise.

**The seam is one shape profile per airframe, and no builder knows an aircraft's name.**
`src/render/geometry.ts` declares `ShapeProfile` — the fuselage's station table, the hull's width
and depth shares, the wing's chord share, taper and tip rounding, how the wing is mounted on the
cabin, the tailplane and fin planforms, where the elevator hinges, the cabin's layout and section
radii, the nose treatment, the palette and the marking set — with `RANGER_PROFILE` holding exactly
the values the file already had (the same constants, not rounder ones) and `CUB_PROFILE` holding
the drawing's. `airframeDimensions` resolves the profile once and puts it on the dimensions, so
every builder reads `dimensions.profile` and nothing else about shape: no `if (aircraft === …)`, no
second copy of the file, and a third airframe is a third profile row. A builder that needed a
different *rule* rather than a different *number* declares it in the profile too — the elevator's
hinge kind and the cowling's kind are the two that did (below).

**The profile is selected by the airframe's own name, and an unknown one is an error.** The schema
has no field for shapes (`validateAircraft` refuses an unknown top-level key), so `shapeProfileFor`
matches the `name` the data file already carries and throws
`airframeDimensions: no shape profile for aircraft "<name>"; the profiles this file can draw are …`
for one nobody registered — a Cub-proportioned Ranger was the lie this seam removes, and a silent
fallback would have reinstated it. That gap is **F4**: a `shapes` group in the schema is the proper
home and is not in this slice's surfaces.

**What came from the drawing, and what did not.** The Cub's profile is L7's measurement table,
carried onto the published figures:

| figure | the profile's value | where it comes from |
|---|---|---|
| cabin layout | windshield base `0.169548 L` (0.1926 m), roof front `0.23755 L` (0.2699 m), roof rear `0.534526 L` (0.6073 m, handle `4DB`), rear ramp `0.624526 L`, wing's leading edge `0.232637 L` (0.2643 m) | the drawing's own stations ÷ its 1001.43-unit length; the greenhouse is **36.5 %** of the length (0.4147 m) |
| windshield rake | **41.19°** above the horizontal, measured on the built greenhouse | 68.1 units of run over 59.6 of rise; L7 rounds it to **41.2°** |
| cabin rise | `0.468764` of the fuselage's depth, i.e. a 0.08049 m greenhouse over a 0.1717 m hull | **derived, not drawn**: the drawn 59.6-unit rise through the cabin model's own 0.16 front-edge fraction. The drawing draws no front view and dimensions no cabin depth; its 184-unit cabin depth (0.209 m) is a bound the 0.1717 m hull respects |
| fuselage | 118 plan-view units = **0.1339 m** wide (7.87 % of the span), 15 stations, round cowl and boxy cabin | the plan view at the drawing's own scale; the section judgements (as deep as it is wide at the cowl, flat slab sides at the cabin) are L7's two shapes |
| fuselage depth | `0.101` of the span (0.1717 m) | **not drawn** — the data file's existing estimate, unchanged |
| wing | chord `0.145329` of the span (**0.2471 m**, the published mean), tip corner `0.4423` of the chord, taper 1, `onRoof` | the drawing's rectangle is 223.96 units (0.2541 m) and its *mean*, tip included, is 217.61 (0.2469 m) — 0.1 % from the published 0.2471 (L7's cross-check), so the published mean is drawn; the tip cap is 121.58 units spanwise, 13.2 % of the half span |
| tailplane | span `0.432` m, root chord **0.1420 m** (taper `0.3105`), area `0.0402` m², tip corner `0.12` | outlines `8C1`/`C69` (233.74 + 233.74 units of span, 125.19 of chord), the published area solved onto the drawn chord |
| fin | height **0.2212 m** (`0.512` of the tailplane's span), root chord **0.2144 m** (taper `0.3073`), area `0.031` m² | the **side view's** fin-and-rudder outline, 189 × 195 units — **not** the detached part `D8E`, which L7 warns is not the installed shape |
| elevator | hinge at `0.421` of each station's own chord | the drawing measures 52.70 of its 125.19-unit chord; see the finding below |
| gear | mains `0.09` m ahead of the CG, tail wheel own radius, track unchanged | the data file's estimates. The drawing's wheel circles sit 228.17 units (0.25883 m) behind the spinner against the 0.25678 m the data's 0.09 m arm gives — **2 mm apart**, the cross-check L7 recorded |
| lights | lens `0.0504` of the main wheel's radius | **declared shape, not measured**: see the finding below |
| livery | one body colour (`0xe8b21a`), one accent band, no checker block | "a single-colour airframe with its own trim"; the palette is the profile's, and `markings.wingTipCheckers` is `false` |

Where the drawing gives nothing — the cabin's height, the hull's depth, the gear's track, the tail
wheel, the propeller — the model keeps the data file's estimate and the file's own prose keeps its
label. Nothing is presented as measured, and no number was invented to make a shape close.

**Two findings, both reported by making the builder honest rather than by bending a number.**

- **The elevator cannot be placed the way the Ranger's is.** The data file's estimated elevator
  chord is 0.070 m and the Cub's drawn tailplane tapers to a 0.0441 m tip chord, so a hinge placed
  a fixed chord behind the leading edge — the Ranger's straight line — would run past the trailing
  edge outboard and leave the outer half of the tail with **no elevator at all**. The drawing
  measures the elevator at 42.1 % of the chord at every station, so the Cub's profile declares
  `hinge: 'chordFraction'` and `elevatorGeometry` swings it on a swept hinge, the way the rudder
  already did; the glazing's painted hinge ribbon is that same constant fraction. The Ranger's
  profile declares `'constantChord'`, keeps its own expression and its own vertices, and its hinge
  fits inside its tip chord — both are asserted.
- **The cowl's front face has to sit behind the propeller disc.** The profile's station table
  puts the spinner's base where the disc stands (0.067 L, half a spinner cone behind the tip — the
  Ranger's own convention) and the cowl's face 5 mm aft of it (0.0715 L). It was written at 0.065 L
  first, which put the face **2.4 mm in front of the disc** — the blade roots inside the cowling —
  and the guard below measures the relation on the two meshes rather than trusting the table.
- **The navigation lamps cannot be a share of the Cub's wheels.** `NAV_LIGHT_RADIUS_TO_WHEEL_RADIUS`
  is 0.12 of the *wheel* radius; on the Ranger's 0.028 m wheel that is a 3.4 mm lens, and on the
  PA-18's 0.0794 m balloon tyres it is a 9.5 mm lens whose fairing pushed the assembled model
  **4 mm wider than FMS's published 1.700 m span**. The ratio is now the profile's: the Ranger keeps
  its 0.12, and the Cub declares 0.0504 — a 4 mm lens — so the whole model measures exactly its
  published span. The value is a declared shape, named as such; FMS publishes no lamp.

**The Ranger did not move a single vertex.** A `git archive 5cfea87` tree and this working tree
(with `node_modules` symlinked) each built the Ranger's assembled model and dumped every mesh's
position and colour attributes in traversal order, plus every number in `airframeDimensions`:
**35,555 position/colour lines — 106,665 scalar values — and 39 mesh headers, 0 differing**, vertex
counts equal. The dimensions differ only by the fields this entry adds (`profile`, `stations`,
`wing.cornerToTipChord`, `tailplane.cornerToTipChord`): **0 numbers changed of the 119 it had,
216 added**. The
Ranger's own tests were not edited and none of their numbers moved.

**The guards are tests, through the public interface** (`tests/render/geometry.test.ts`,
`airframe.test.ts`, `hud.test.ts`): the profile seam (each airframe reads its own, the profiles
differ, an unknown name throws naming the aircraft and the profiles it knows); the Cub's cabin at
the drawn stations and 36.5 % of the length; the **windshield rake measured on the built
greenhouse** — 41.2° on the Cub, 42.6° on the Ranger, and the glazing sitting on that plane within
0.3°; the cabin a box (corner 0.12 of its half width) against the Ranger's 0.35; the wing **on** the
roof (its lowest skin is the crown, the strut tips meet it) against the Ranger's flush crown (its
top skin is the roof), with the Ranger's own 0.009954 m step pinned; the Cub's wing area equal to
its published 0.420 m² to 12 decimals; the stabiliser at 0.432 m over a 0.1420 m root chord and the
fin at 0.2212 m over 0.2144 m, at the published areas; the elevator's hinge kind on both aircraft;
the marking set (the Cub's checker geometry is **empty**, the Ranger's is not); one colour on the
Cub's fuselage skin against the Ranger's two; no non-finite vertex anywhere on **either** assembled
model, part by part; the Cub's whole model inside its published span and length; the disc and the
outer blades ahead of the cowl's face on **both** aircraft; and the `Mesh` row naming each
aircraft's own shapes with no apology. The RED run was observed **against the base commit** — the new
test files copied into a `git archive 5cfea87` tree, where the seam does not exist: **5 failed | 107
passed | 3 skipped**, `geometry.test.ts` failing to load on `(0 , shapeProfileFor) is not a
function` and the airframe and HUD tests failing on `dimensions.profile` being undefined and on the
row still disclaiming the shapes. Green after it: `geometry.test.ts` **50 passed**, the three files
**162 passed | 3 skipped**, the full suite **602 passed | 3 skipped (605)** across 33 files.

Verification, all green: `npx vitest run` **602 passed | 3 skipped (605)**, 33 files, exit 0;
`npx tsc --noEmit` exit 0; `npm run sign-off` **17 passed**, exit 0.

**What is still not drawn, and what is stale outside this unit's surfaces.** The Cub's **flap** is
not modelled: the geometry has no flap part (the Ranger has no flap, and adding one is a part in
`AirframePartName` plus its own builder) — the data declares the flap, the core flies it and the HUD
shows it, but the wing is drawn clean, and the drawn flap bay (23.5 % of the chord, from the rear
spar) is the drawing's own statement of where the surface is. **Closed by L9**, and not as a member
of `AirframePartName` after all: that list is the parts *every* model builds, and the Ranger must
have none, so the flap lives beside `parts` the way the wheels do. Three prose places now describe a
world that no longer exists and are **outside this task's edit surfaces**, reported rather than
edited: `src/data/aircraft/registry.ts`'s `shapesSource()` and `SHAPES_SOURCE_ID` (the renderer no
longer draws one model's shapes for both airframes, so the function and its docblock should go —
`tests/unit/aircraft.test.ts` still asserts its Ranger entry, so removing it is a change to that
test too), and the suite docblock of `tests/render/cameras.test.ts` ("`src/render/geometry.ts` still
draws the Ranger's *shapes* whatever airframe it is handed"), which its own tests no longer say.

**L9** (T4's flap done; the commits are the parent's, so the row stays at `—`).

The owner's words, verbatim:

> "Eliminalos y también agrega que los flaps tengan movimiento visible, en el hud aparece que estan
> en aterrizaje o despegue o limpios pero no se ven en el modelo, el feedback visual es importante
> para mi"

He was right about the model, not just about the wing: the data declared the flap, the core flew it
and the HUD printed `landing`, `takeoff` or `clean`, and the wing under all three was drawn **clean**
— L8 recorded exactly that as the one shape still missing. The mesh now carries the surface, and the
surface is driven by the number the core integrates.

**What it is, in numbers, every one of them the airframe's own.** `control.flaps` gives the chord,
the spanwise share and the two stops; `flapDimensions` turns them into the panel's bay and
`flapDeflectionRad` turns the throw into the angle:

| figure | value | where it comes from |
|---|---|---|
| flap chord | **0.070 m** — 28.3 % of the 0.24706 m visible chord | `control.flaps.controlSurfaceChordM`: the number `flapDeflectionRad` divides the declared throw by |
| hinge line | **x = −0.09456 m**, the panel's trailing edge one flap chord forward | the wing's own bay edge: `hingeX = leadingEdgeX − (chord − flapChord)` |
| span | **z 0 … 0.51 m per side**, 0.60 of the 0.85 m semi-span | `control.flaps.spanwiseFraction`, measured from the centreline |
| deflection, takeoff | **16.6015°** | `flapDeflectionRad(PA18, 0.5)`: the 20 mm stop over the chord |
| deflection, landing | **34.8499°** | `flapDeflectionRad(PA18, 1)`: the 40 mm stop over the chord |
| trailing-edge drop at the landing stop | **40.0 mm**, measured on the built surface | the declared throw, drawn |

**Which source the geometry follows, and why.** The owner's `Reference/Super_Cub.dwg` cuts both the
flap and the aileron at **23.5 %** of its chord (0.0597 m, L7), while the data file carries 0.070 m;
and the drawing labels **no spanwise split** between the two bays at all (L7 says so). The mesh
follows the **data** on both counts, and the docblock of `flapDimensions` says so in full:

- the **chord**, because it is the denominator of the angle the core computes. The 40 mm landing
  throw over 0.0597 m is **42.0°**, so a flap drawn to the drawing would swing through an angle the
  physics never flies, beside an HUD printing the data's 34.8°. The surface drawn is the surface
  flown.
- the **span**, because the data is the only place the split is written down: `spanwiseFraction`
  0.60 here, with `aileronSpanFraction` 0.40 stating the same division from the aileron's side. Both
  are labelled `estimated` in the file and both stayed estimates; nothing was invented to close the
  gap, and the inboard edge is the centreline because the file measures its share from there and
  declares no inboard margin.

**File by file.**

| file | what changed |
|---|---|
| `src/render/geometry.ts` | `FlapDimensions` (a `SurfaceDimensions` plus its two stations and the declared share); `AirframeDimensions.flaps?`, **absent** on an airframe without the group; private `flapDimensions(aircraft, wing)`, which reads the group and refuses a chord that does not fit the panel it is cut from; `flapGeometry(dimensions, side)`, an `aileronGeometry` for the inboard slice, on the same hinge frame and the same 6 % pride |
| `src/render/airframe.ts` | `FlapAssembly` and `AirframeModel.flaps?`; the two surfaces are built and mounted **only** when the dimensions declare them; `update` drives both from `flapDeflectionRad(aircraft, controls.flap ?? 0)` |
| `src/render/viewer.ts` | the bare-throttle fallback stick now carries `flap: 0`, so a caller with no lever flies a clean wing. The browser's own path needed nothing: `Pilot.controls()` has carried `flap` since F2 closed and `Viewer.render` already handed the whole stick to `update` |
| `tests/render/geometry.test.ts` | the tyre's vertex count, the flap's dimensions and hinge, and the built surface's rotation |
| `tests/render/airframe.test.ts` | the part's presence on the Cub and absence on the Ranger, the lever through the pilot's stick at both settings, and the assembled vertices at clean and full |

**Why the flaps are not a member of `AirframePartName`.** Every name in `parts` is a part **every**
model builds — the Ranger builds `wingTipCheckers` empty rather than not at all. The flap is the
opposite case: the Ranger must have **no** flap, so the assembly sits beside `parts` the way the
wheels do (`wheels`, `thirdWheel`), and `model.flaps` is `undefined` on it. An airframe without
`control.flaps` gets no pivot, no mesh and no group at all — the same rule the HUD row and the `F`
key already follow, made structural.

**The surface is a rigid part on its hinge, not an animation.** Both flaps swing on their own
`hinge-flapLeft` / `hinge-flapRight` pivot about the hinge frame's `+z`, the single rotation the
ailerons and the elevator already use, and the deflection is a **pure function of the lever**: no
easing and no state, so nothing lags the physics. A closed lever is 0 rad on the frame it closes,
and a lever between the stops is that position — 0.75 gives `flapDeflectionRad(PA18, 0.75)`. The
surface is a millimetre proud of the panel's trailing edge and thickened by 6 % about the wing's
mid-plane (the aileron's own rule), so it cannot z-fight with the wing it lies on; the test measures
the movement itself, and at the landing stop the trailing edge on both wings is **40.0 mm** lower
than clean, which is the declared throw drawn.

**The Ranger did not move.** A `git archive 8520a3f` tree and this working tree (with `node_modules`
symlinked) each built the Ranger's assembled model and dumped every mesh's position and colour
attributes in traversal order plus every number in `airframeDimensions`: **17,928 lines each, and
the only three differing hunks are the three tyres**, which the same request changed on purpose
(`odd/tasks/airframe-fidelity.md` L26). Every other vertex and colour is identical to the last
digit, the model's 25 top-level children match, `model.flaps` is `undefined` in both trees, and all
**335** dimension numbers agree — the `flaps` key is written only for an airframe that declares it,
so the Ranger's dimensions did not even gain a field.

**Guards, through the public interface.** Written before the implementation and observed red —
`npx vitest run tests/render/geometry.test.ts tests/render/airframe.test.ts` → **7 failed | 140
passed | 3 skipped**: the tyre's count (`expected 3264 to be 1728`) and six flap assertions
(`the Cub declares control.flaps: expected undefined to be defined`, `this model has no flaps`, and
the same on the assembled model). One harness error was corrected on the way to green rather than a
fix count: the tyre test had assumed the merged, non-indexed vertex list, while the single lathe is
an **indexed** geometry of 343 shared vertices — the count that "one lathe gives" is
`(48 + 1) × 7`. Green after it: **148 passed | 3 skipped**. The tests pin the tyre's vertex count
on the mains and the third wheel of both aircraft; the flap's chord, span and hinge against the file
and the panel; two loud refusals — a builder asked for a flap on an airframe that has none, and a
flap chord that loads against the wing's mean chord but not against the narrower panel the mesh
draws, both by name; the surface's own rotation about the hinge (every vertex at `2 d sin(δ/2)`,
the trailing edge 40 mm down at the landing stop); the flap part's presence on the Cub and its
complete absence on the Ranger; the lever through `Pilot.controls()` at both declared settings and
at 0.75; and the assembled vertices at clean against full. Every vertex of both models finite is
the existing test, which now covers the flaps because they are in the group.

Verification, all green: `npx vitest run` **610 passed | 3 skipped (613)** across 33 files;
`npx tsc --noEmit` exit 0; `npm run sign-off` **17 passed**.

**Still not drawn, and named.** The wing has no **cut** bay: the control surfaces are separate parts
laid proud on a complete rectangle, which is the owner's own reading of the wing ("es un rectángulo
completo más los alerones", T13) and now applies to the flap as much as to the aileron. The flap's
inboard edge sits on the centreline because that is what `spanwiseFraction` states; the drawing
fixes neither that margin nor the split, so if the owner's photograph shows a gap between the two
flaps it is a measurement away, not a shape this file invented.

**L10** (T4's shapes corrected to the owner's photograph; the commits are the parent's, so the row
stays at `—`).

The owner's words, verbatim:

> "La cola del cub se ve un poco rara, pensé que la forma era diferente. […] Así debería de verse la
> cola, de hecho así se debería de ver todo el avión, es muy cuadrado y la cabina está rara modelada
> también"

and the reference he attached: a photograph of a real Super Cub in flight, copied for this unit at
`/tmp/rc-ref/cub-tail.png` (700 × 474; the original is a Windows screenshot outside the repository
and was never read). It is a **yellow/blue** airframe, which is **not** this project's FMS scheme:
the photograph was used for **shape** only, and the paint is still the data file's and the profile's
(`CUB_LIVERY`, one body colour, no checker block). What it shows that the mesh did not:

1. the fin and rudder are **one curved outline** — a leading edge that rises out of a **dorsal
   fillet** blending into the spine, a **rounded top**, and a rudder trailing edge that is itself a
   gentle curve;
2. the stabiliser is **rounded**: an elliptical-ish planform whose tips close on themselves and
   whose elevator trailing edge is a curve, not a rectangle with cut corners;
3. the rear fuselage has **no straight edges**: its top line drops away from the cabin's roof along
   one continuous curve and its belly rises to meet it, and its sections get **rounder aft**;
4. the cabin is a **rounded greenhouse** — deep, with glazing whose corners are radii and a section
   that turns into the deck instead of meeting it at an edge.

**Curves are geometry.** Nothing here subdivides a box or smooths a normal. The two families the
builders did not have are declared on the profiles and built from sampled points the loft already
knows how to draw:

| shape | before (`89a69d5`) | after |
|---|---|---|
| stabiliser planform | linear taper to a 0.0441 m tip chord plus a 0.12-of-tip-chord corner arc — a squared tip | `chord(z) = rootChord · (1 − u)^0.5` to the tip: the chord **falls to zero over the last few per cent of the span** (`0.0201 m` at 98 %, `0` at the tip) and the trailing edge is a curve |
| elevator | the same, hinged on a swept line at 42.1 % of each station's chord, stopping where the corner began | the same share at the **root**, on **one straight hinge** out to the tip's own leading edge; it covers **98.2 %** of the tail span and its trailing edge is the planform's curve |
| fin and rudder | straight swept leading edge, vertical trailing edge, squared top, two corner arcs | a leading edge sampled on `x(v) = leadingEdgeX − (rootChord − tipChord)·v^1.2`, a rounded top, and a trailing edge that bows **15.0 mm** aft at mid height — sampled, not one segment |
| rear fuselage | five stations from the cabin's rear to the tailpost: four straight panels meeting at four kinks | `cubAftStations` — **twenty-four stations** sampled from explicit formulas, top line `1 − 0.42 s^1.7`, belly `−1 + 0.76 s^1.35`, width, shoulder and belly radii all curving; the sections' radii share goes from 0.82 to **1.81** of the half width toward the tail |
| cabin section | `cornerToHalfWidth` 0.12 — a box with clipped corners | **0.5**: a 33 mm flat roof, a crown and a belly turning on the same radius, and the glazing's own arcs follow it because they are lofted over the same ring |
| cabin-fuselage sections | shoulder/belly 0.22/0.30: slab sides and clipped corners | 0.34/0.46 under the greenhouse, rising aft with the ship — still flat enough for the accent band to be painted on it |

**Every one of those numbers is a declared shape, and the areas the file publishes stayed the
contract.** The curves do move the silhouettes, and here is by how much and why:

| surface | declared (L7) | drawn now | difference | why |
|---|---|---|---|---|
| tailplane | 0.0402 m² | **0.040900 m²** | **+1.74 %** | `root·(1−u)^0.5` encloses `2/3` of the root-chord rectangle where the nominal taper encloses `0.655`; the curve is the drawing's outline and the nominal taper is still what `span·(root+tip)/2` equals |
| fin | 0.031 m² | **0.031781 m²** | **+2.52 %** | the leading edge's arc adds area and the trailing edge's bow and the rounded top take some back; the two exponents were read off the silhouette against the published area rather than tuned to a vertex count |

The tests state those tolerances (3 % and 5 %) and measure the drawn outline by integrating it, not
by trusting the dimension that produced it. A rounded tip is not licence to shrink a tail: the
Cub's stabiliser is 0.7 mm² *larger* than declared, and the fin 2.5 %, both inside the boxes.

**Two findings, both closed by building the honest part instead of bending a number.**

- **A rounded planform has no bay, so its elevator cannot be a bay filler.** The Ranger's tailplane
  is cut at the elevator's hinge inboard and the elevator fills that hole; its vertices *are* the
  panel's skin. The Cub's panel is the full chord at every station, so an elevator laid on it would
  z-fight and a deflection would cut into it. The Cub's elevator is therefore built the way the
  ailerons and the flaps are — thickened 6 % about the mid-plane — and **not** the millimetre past
  the trailing edge the aileron takes: the root's trailing edge *is* the published tail tip, and a
  millimetre there made the whole model 1.137 m long instead of FMS's 1.136. The test for that
  length already existed and caught it on the first GREEN run.
- **A rudder cannot hinge on a curve.** On the trapezium the drawn 44 % share of each station's
  chord is a straight raked line, because the taper and the sweep are one relation. On a curved
  outline that same share is itself a curve, so the hinge is the **straight line** between the
  root's and the top's hinge points — what a real rudder hangs on — and the fin's aft edge is that
  same line, so a deflection opens no gap. The 42.1 % and 44.0 % the drawing measures are hence the
  **root's** shares on the curved tail, and the surfaces grow slightly outboard of them.

**S7, applied to the field this change orphaned.** The Cub's profile carried
`tailplane.tipCornerToTipChord: 0.12`, which the rounded planform never reads. Rather than leave a
number no builder uses, `ShapeProfile.tailplane.tipCornerToTipChord` became optional: the Ranger
declares its 0.09 and the Cub declares no corner at all, and `PanelDimensions.cornerToTipChord` is
documented as the cornered family's — 0 on a panel that has none. No other airframe's number moved.

**File by file.** `src/render/geometry.ts`: `PanelDimensions.tipCurveExponent` and
`FinDimensions.outline` (`FinOutline`); `ShapeProfile.tailplane.tipCurveExponent` and
`ShapeProfile.fin.outline`; `cubAftStations` and the re-cut `CUB_FUSELAGE_STATIONS`;
`panelPlanformAt`/`panelRoundStart` dispatch on the family (`panelChordAt` follows it, so the
aileron, the flap and the elevator all read the same planform); `tailplaneGeometry`'s rounded
station list; `elevatorGeometry`'s straight hinge and proud surface; `finLeadingEdgeAt`,
`finTrailingEdgeAt`, `finChordAt` and the new `finHingeLine`; `finGeometry` and `rudderGeometry`
sample their curves (`FIN_LEADING_EDGE_SAMPLES` 8, `FIN_TRAILING_EDGE_SAMPLES` 7); the hinge ribbon
in `panelLinesGeometry` takes a fraction per station on the rounded tail and the rudder's hinge bar
reads `finHingeLine`. `CUB_PROFILE`: `tipCurveExponent` 0.5, `fin.outline` {1.2, 0.07},
`cornerToHalfWidth` 0.5, and prose that no longer calls the cabin a box.
`src/render/airframe.ts` needed **no change**: it builds the same parts from the same functions.

**The Ranger did not move a single vertex or a single number.** A `git archive 89a69d5` tree and this
working tree (with `node_modules` symlinked) each built the Ranger's assembled model and dumped every
mesh's position and colour attributes in traversal order, plus every number in `airframeDimensions`,
at 17 significant digits: **18,937 lines each — 346 dimension numbers and 26,792 vertex/colour
scalars across 30 meshes — and 0 differing**. Bit-identical, not "within tolerance": the two new
fields are absent on every Ranger panel, so the cornered path is the code that ran before.

**What is still not drawn, and is reported rather than fixed.** The fin's plate still starts at the
**bottom** of the tail cone (`fin.baseY`), so 74 mm of its 221 mm height is buried and the *visible*
fin is the plate's upper part — the L8 shape, untouched here, and it is the reason the fin's drawn
area is measured against the 189 × 195 box rather than against the visible silhouette. The tail's
root-share hinge noted above is the second: a drawing that measures the share at one station and a
hinge that must be straight cannot both be drawn. Nothing under `src/data/`, `src/core/` or
`src/app/` was touched, and no data field had to move for any curve.

**The guards are tests, through the public interface** (`tests/render/geometry.test.ts`, 8 new and
one rewritten): the cabin's corner is **a large share of its half width** (declared and measured on
the lofted ring, and the belly's arc has points between its keel and its turn-under); the
stabiliser's chord falls below a quarter of the root at 98 % of the span and to **0** at the tip, its
trailing edge is **0.15 root chords** aft of the root-to-tip line at mid span, and the drawn planform
integrates to within **3 %** of 0.0402 m²; the fin's leading edge leaves its straight root-to-tip line
by more than **3 %** of the root chord (4.48 % drawn) and its trailing edge bows at least 2 mm while
staying on `tailX`; **six or more** of the built plate's vertices lie exactly on that curve and the
plate runs forward of the fin's leading edge by more than **0.4 dorsal-fillet runs**; the fin's drawn
chord integrates to within **5 %** of 0.031 m²; the Cub's elevator reaches more than **95 %** of the
tail span, is finite vertex by vertex and hinges in the tailplane's mid-plane; the rear fuselage's top
line drops and its belly rises at every one of 600 samples, the slope changes at **twenty or more**
stations (the table this replaced had four kinks) and the line departs the straight chord between its
ends by more than 5 mm; the sections get rounder from the cabin to the tailpost; and the **Ranger
keeps no such family at all** — no curve exponent, no outline, a squared tailplane tip and a straight
fin sweep with a vertical trailing edge. The RED run was observed **before** the implementation —
`npx vitest run tests/render/geometry.test.ts` → **5 failed | 58 passed (63)**, failing on the cabin's
0.12 corner (`expected 0.11999999999999998 to be greater than 0.4`), the square tailplane tip
(`expected 0.04391587498378557 to be less than 0.0355038365339777`), the straight fin leading edge
(`expected 0 to be greater than 0.006432561917267991`) and the four-kink aft body
(`expected 4 to be greater than or equal to 20`). Green after it: **63 passed**. Two harness errors
were corrected on the way to green, each reported here rather than hidden: the cabin's ring was
selected at `1e-9` against a **float32** position attribute (`NaN` ratios until the tolerance became
`1e-6`), and the stabiliser's departure was asserted with the wrong sign — forward is `+x`, so an
edge that lies *aft* of the straight line is a **smaller** x, and the assertion now measures
`straight − drawn`.

Verification, all green: `npx tsc --noEmit` exit 0; `npx vitest run` **623 passed | 3 skipped (626)**
across 33 files, exit 0; `npm run sign-off` **17 passed**, exit 0, its 8 rows unchanged.

**L11** (L10's reported defect closed: the fin is seated on the airframe it stands on; the commits are
the parent's, so the row stays at `—`).

L10 closed with the tail's curves and reported one thing it did not fix: the fin's plate started at
`baseY` = the **bottom** of the tail cone, so a third of it was drawn *inside* the fuselage and the
model showed only the plate's upper part. The parent read that as the likely cause of the owner's
"la cola del cub se ve un poco rara" and sent it back, correctly: it was a defect, not a style
choice. Measured before this entry, the plate's base sat **70.4 mm below the skin at the tailpost and
95.5 mm below it at the fin's leading edge**, so the fin that was visible was **126–151 mm deep**
where the drawing measures **221 mm** — between 32 % and 43 % of the drawn fin inside the hull.

**The rule is now declared, not implied: where a fin's plate starts is its profile's `base`.**
`ShapeProfile.fin.base` is `'tailCone' | 'skin'`, `FinDimensions.base` carries it, and the two
families are different rules, not different numbers:

| base | what the plate's bottom edge is | who declares it |
|---|---|---|
| `tailCone` | the straight line at `baseY`, the tail cone's **bottom**: the lower part of the plate is buried in the hull | the Ranger. Its mesh is what it has always been, and the differential below is the proof |
| `skin` | `fuselageTopAt` — the fuselage's **own top line** — sampled along it from the rudder's hinge forward to the fillet's forward end | the PA-18, which is the airframe the owner is looking at |

**The Cub's fin now stands on the airframe.** `fin.baseY` is the skin at the fin's leading-edge
station (**0.07487 m**), the bottom edge follows the spine aft to the hinge, the top edge is that same
spine plus `fin.height`, and the dorsal fillet is the ridge rising out of it forward of the leading
edge. Nothing is sectioned away and nothing floats: **every point of the outline is at or above the
skin at its own station, and the shallowest points are exactly on it** — the outline's minimum depth
is `0` to twelve decimals.

**The two drawn numbers now both mean the visible fin, and neither moved** (requirement 2):

| number | before | now |
|---|---|---|
| the fin's depth above the fuselage | 126–151 mm, because a third was buried | **221.18 mm at every station** — the drawing's 195 units, read where it matters |
| the visible area | 0.031 was the *nominal* taper's, and the visible silhouette was not measured | **0.031954 m²** for the fin and rudder outlines together, **+3.08 %** over the declared 0.031, the excess being the dorsal fillet the drawing does not separate and the leading edge's arc |
| the plate's bounding box in `y` | 0.2212 m (the buried plate's extent) | **0.2161 m** — the one number that moved, and it moved because the base is no longer a straight line: the box is shorter than the fin by the 5.3 mm the spine drops between the fin's highest and lowest base points (11.3 mm of drop under the whole base, 1.9 mm across the flat top) |

So the declared `height` and `area` are now the *visible* fin's, which is what L7's drawing measured;
the bounding box is not the height any more and the test that used to read it now measures the depth
above the skin instead (`gives the fin the drawn height and root chord, from the side view`).

**The rudder is hinged to the fin it is now seated on.** `finHingeAt` is the one hinge both plates
and the hinge ribbon read: on a seated fin its root is the skin at its own station, its top is that
same skin plus the height, and the **straight line** between them is the axis the surface swings
about — so the fin's aft edge and the rudder's forward edge are one line, the two outlines share their
first point exactly, and the rudder's own bottom edge is the skin between the hinge and its bowed
trailing edge. No gap under the rudder, no overlap onto the fin, and no curve in the hinge.

**What the tail now looks like from the side, which is the point** (0.478 m of it, from the cabin's
rear to the tailpost): the spine drops away from the cabin in one continuous curve to a **small round
section 37 mm wide and 70 mm deep at the tailpost**; out of that spine a **dorsal fillet** rises
forward of the fin and runs into the fin's leading edge, which arcs up and **139 mm aft** over the
fin's height — a raked leading edge, not a strake; the top is a **rounded 15 mm flat** that follows
the spine it stands on (dropping 1.9 mm over that flat) and sits **221 mm above the skin**; the
trailing edge is the rudder's hinge, raking 67 mm forward as it descends, with the rudder's own
trailing edge **bowing 15 mm aft** at mid height so the aft-most point of the whole model is still
exactly the station the published 1.136 m puts it at. The fin's silhouette is a deep, swept, rounded
surface standing on the fuselage, not two thirds of one with the rest inside it.

**The joint at the top of the hinge, measured and reported rather than smoothed over.** Both plates
round their own top corners, and where they meet the silhouette dips by the rudder's corner radius:
**11.6 mm** on the Cub, against **11.2 mm** on the Ranger — the same construction, drawn that way
since the fin existed. It is the one thing this entry leaves alone: it is not the burial the parent
sent back, and changing the rule would move the Ranger's vertices, which the differential forbids.

**The seam the tests measure is public.** The two outlines were pulled out of the builders into
`finOutline(dimensions)` and `rudderOutline(dimensions)`, and the hinge into `finHingeAt(dimensions,
v)`, which the plate builders, the hinge ribbon and the tail lens all read. The extraction was done
first and verified byte for byte (the differential below) so the RED could name the seating defect
instead of an import error.

**File by file.** `src/render/geometry.ts`: `FinDimensions.base` and `ShapeProfile.fin.base`
(the Ranger declares `tailCone`); `airframeDimensions` reads `baseY` from the skin on a seated fin,
from the tail cone on a buried one, and gains the `frame` local the deck, the fin and the tail lens
all measure the spine through; `seatedFinOutline` and `seatedRudderOutline` (new, above);
`finOutline`/`rudderOutline`/`finHingeAt` extracted and exported; `finGeometry`/`rudderGeometry` are
now their outline plus the plate; the rudder's swing axis comes from the two ends of `finHingeAt`;
the hinge ribbon and the rudder's hinge bar read it too; the tail lens reads the fin's top **at its
own station** (`fuselageTopAt(x) + height`), which moves it with the top it sits on. No change to
`src/core/`, `src/data/`, `src/app/` or `src/render/airframe.ts`.

**The Ranger did not move a single vertex — or a single existing number.** A `git archive 89a69d5`
tree and this working tree (with `node_modules` symlinked) each built the Ranger's assembled model
and dumped every mesh's position and colour attributes in traversal order: **18,591 lines each —
0 differing**. The dimension dump differs by exactly the two keys this entry adds — `fin.base` and
`profile.fin.base`, both `tailCone` — and by **no number at all**.

**The guards are tests, through the public interface** (`tests/render/geometry.test.ts`, 2 new and 2
re-pointed): the Cub's fin declares `base: 'skin'`; **every point of its outline is at or above the
skin at its own station and the shallowest are exactly on it**; the **built plate** is checked vertex
by vertex against the same line, which is where the tolerance is stated — the plate's own bevel,
`fin.thickness × 0.25` = **2.1 mm**, the only thing the extrusion's bevel band can put below an
outline, and it reaches it only at the fillet's cusp; the **depth above the skin is the declared
0.22118 m, to twelve decimals**, and it is that same depth along the whole top edge; the **visible
area** — the shoelace area of both outlines, fillet included — is within **6 %** of the declared
0.031 m²; the rudder's outline is above the skin too, and both outlines **start at the same point**,
the hinge's base, which is on the skin to twelve decimals; the built rudder, back in the airframe's
axes, is within its own bevel of the skin; and the **Ranger still declares the buried base and its
outline's lowest point is still `fin.baseY`**. The RED run was observed before the seated
construction was written — `npx vitest run tests/render/geometry.test.ts` → **3 failed | 63 passed**:
`expected -0.007064702287522429 to be greater than or equal to -0.0005` (the outline's bottom edge
7.1 mm below the skin), `expected 0.011345010101424358 to be close to +0` (the rudder's lowest point
11.3 mm *above* the skin, because the hinge still used the buried base) and `expected 0 to be greater
than or equal to 6` (no plate vertex on the leading edge's arc while the base was still a straight
line). Two more corrections were made on the way to green and are named as such: `finHingeAt` was
first written with the tail-cone `y` (which is what the 11.3 mm was reporting), and one superseded
assertion — the plate's bounding-box height — was re-pointed at the depth above the skin, because the
box is no longer the fin's height now that its base follows the spine.

Verification, all green: `npx tsc --noEmit` exit 0; `npx vitest run` **626 passed | 3 skipped (629)**
across 33 files, exit 0; `npm run sign-off` **17 passed**, exit 0, its 8 rows unchanged.

**L12** (S5's instrument: the drawing became a measurement; no shape changed).

The owner's words, verbatim:

> "Ya te agregué el plano, se llama piper pa 18 super cub, es un JPG. Haz lo que dijiste que sería lo
> mejor"

and the file: **`Reference/piper_pa_18_super_cub.jpg`**, 977 × 1237, greyscale line art — two mirrored
side views and a top view with the wing planform and the stabiliser. It is **git-ignored and stays
that way**.

Every fidelity round before this one was judged by the owner's eye, because nothing in the repository
could measure how close the drawn mesh is to the drawing: the render tests assert *our reading* of the
numbers, so they can be green while the shape is wrong. This unit builds the **instrument, not the
shape** — a reference contour in metres, a silhouette of the built mesh, and an error in millimetres per
station — and nothing under `src/` changed. What it produces is a baseline: from here a reshape is
measured instead of argued.

**The four pieces.**

| file | what it is |
|---|---|
| `tools/fit/pa18-reference.json` | the committed extraction: five curves in metres, the two views' own pixels-per-metre, and the provenance (source, threshold, exclusions, limits). Readable without the JPG — every number is already in metres |
| `tools/fit/extract-reference.mjs` | the one-time extraction, kept so the JSON is reproducible. It needs `sharp`, installed into a throwaway `/tmp` directory (`PA18_SHARP_BASE`) and **never** added to this repository; it is `.mjs`, so `tsc` does not read it and the repo takes no dependency |
| `tools/fit/silhouette.ts` | the built model, projected orthographically onto the side and top planes and rasterised into masks at one pixel per millimetre — Node only, no GPU, no dependency |
| `tools/fit/compare.ts` | reference against silhouette: per-station error in millimetres, per-curve and overall RMS, the worst station, and the overlay PNG. `tools/fit/png.ts` writes the PNG with `zlib` and draws its labels with a 5 × 7 bitmap font |
| `tests/fit.test.ts` | the baseline: today's error, pinned curve by curve to a tenth of a millimetre, in the test's own message |

**The calibration, and the fact that the two views disagree.** Each view is scaled by **one** published
figure, exactly as the prompt requires and as `L7` scaled the DWG — never by an average of the two.

| view | pixels | dimension that fixes it | px/m |
|---|---|---|---|
| side (rows 0–259; the second copy at 305–567) | 678 | overall length, published 1.136 m (spinner apex → rudder trailing edge) | **596.83** |
| top (rows 615–1236) | 953 | wingspan, published 1.700 m (tip to tip) | **560.59** |

They **disagree by −6.07 %**, and both numbers are reported and none is averaged:
* at the side view's 596.83 px/m the drawn airframe would span **1.5968 m**, not 1.700;
* at the top view's 560.59 px/m its own length is **1.0988 m**, not 1.136 — so that view is drawn 3.3 %
short *within itself*, and every longitudinal station taken from it carries that, in the JSON and here.

The two side views are one drawing **mirrored about x = 467.5 px** with a vertical offset of 308.5 px,
and over the fuselage's whole top line they agree to **0.73 px** — that agreement is what says the
mirror is right, and it is asserted.

**The extraction, and how the rest of the drawing is excluded.** The drawing is line art: the outline
lines are 1–3 px thick and the things that would capture a read are solid blocks (the tyres, the
registration number, the glazing) or other structures (the propeller, the gear, the stabiliser). So:

- the **fuselage's top line** is the airframe's uppermost ink in the side view's columns between the
  cowl and the fin's leading edge — the propeller, the spinner and the fin are outside that window, and
  the number, the livery band and the window frames are inside the silhouette and never above it;
- the **belly line** is tracked from a seed under the rear fuselage on the running median of the last
  fifteen columns, accepting only thin runs within 3 px of it. The gear's strut **meets** the belly at
  the wheel and both are continuous from there, so continuity alone cannot choose; the median can,
  because the belly stays put while the strut diverges. The tyre, the step, the fittings and the tail
  wheel are excluded by that window, and the read stops at 1.07 m rather than inventing the tailpost;
- the **fin and rudder outline** is the same top-of-column read in the fin's window, taken from the
  **second** side view because the first one's fin is **cropped by the image's top edge**, and mirrored
  back through the axis and the offset above. Its top profile is the whole outline the drawing gives:
  the leading edge's arc, the rounded top and the rudder's bowed trailing edge;
- the **wing and tailplane planforms** are read row by row in the top view, the outermost ink of a row
  being the outline, with every column within 34 px (wing) and 32 px (tailplane) of the centreline
  refused because the hull's lines run the full length of that view. Inverting the half-span profile
  gives the leading and trailing edge at each spanwise station; the rib, spar and hinge lines never
  reach the outline, and the watermark is excluded by row.

**What the extraction cannot capture, written down rather than smoothed over:** the fin's **bottom
edge** (the stabiliser is drawn across it, so its base is hidden at every station); the first view's fin
above the image's edge (hence the second view); **±1 px ≈ ±1.7 mm** per station, the read taking the
outermost pixel of a 1–3 px line; and — the largest — the fact that **the drawing states no dimensions
at all** and is a *different* PA-18 from the FMS airframe, so every curve is a proportion carried onto
the published 1.700 m and 1.136 m and **no pixel of it is a published figure**. All of that is in the
JSON's `limits` and `measuredFrom`, and the exclusions are in `exclusions`.

**The silhouette is the mesh, not the dimensions.** `buildSilhouettes` builds the airframe the way the
viewer builds it (`buildAirframe`), walks its world matrices, and fills each triangle into a mask in the
**drawing's** frame (`x` aft of the spinner tip, `y` up from the thrust line, `z` out from the
centreline). 4,332 triangles are rasterised; the masks measure a **1.699 m** span and a **1.135 m**
length, which is the pixel grid of a 1.700 m span, not a shortage. Gear, wheels, the propeller and the
external hardware are outside the silhouette because the drawing's belly line is above them, and the
parts that are inside are listed in the report (`hull`, `wing`, `tailplane`, `fin`, `structure`).

**Today's error, and the baseline is literally today's error.** 613 stations over seven curves:

| curve | RMS (mm) | worst (mm) | where | what it is |
|---|---|---|---|---|
| side top line | 35.4 | **71.5** | 0.560 m | the drawing's wing-root fairing has blended into the spine; the model's wing still stands on the roof at 0.166 m above the thrust line |
| side belly line | 32.8 | **52.4** | 0.064 m | the drawing's blunt cowl is already full depth 64 mm behind the spinner; the model's hull is still the spinner's base ring |
| fin top line | 50.4 | **128.2** | 1.131 m | the drawing's rudder closes its top with one long bowed edge; the model's is the flat top of two plates |
| wing leading edge | 27.0 | 76.9 | 0.846 m | the drawing's tip cap is one big ellipse; the model's is a cornered tip |
| wing trailing edge | 18.5 | 44.9 | 0.850 m | the same tip |
| tailplane leading edge | 80.8 | 91.9 | 0.000 m | the drawing's stabiliser sits 0.903–1.072 m aft of the nose with a 0.170 m root chord; the data puts a 0.142 m chord flush with the tailpost |
| tailplane trailing edge | 34.7 | 63.4 | 0.000 m | the same |
| **all stations** | **35.9** | **128.2** | 1.131 m | |

Two stations of the tailplane's planform have **no model edge at all** — the drawing's stabiliser is
0.457 m across and the data's 0.432 m — and they are counted as unmeasured, never as a pass.

The four findings worth carrying into a reshape, none acted on here: the **wing's leading edge is 25 mm
aft** of the drawing's and its chord 0.2471 m against the drawing's 0.2587 m; the drawing's **fin is
shorter than the model's** — its top peaks 0.235 m above the thrust line where the model's reaches
0.279 m, and its own height above its own spine is 0.150 m against the data's declared 0.2212 m; the
drawing's **stabiliser is 0.457 m across with a 0.170 m root chord**, 28 mm of chord and ~90 mm of
station away from the data; and the **cabin's rear edge is a vertical step** at 0.607 m where the
drawing's roof runs into the spine as a curve. Every one of those is a proportion of *another* Cub, so
the instrument says where the mesh and the drawing differ — the owner's eye still decides which is
right.

**The overlay is the picture this tool exists for.** `comparePa18({ overlayPath })` writes one PNG with
both views on **calibrated axes at one scale (600 px/m)**, the drawing in blue and the mesh in red,
gridded and labelled every 0.1 m, with the numbers above the top panel. The test writes it into a fresh
temp directory and reports the path; `PA18_FIT_OUT=<path> npx vitest run tests/fit.test.ts` puts it
where a human will look. The extraction was accepted by **looking at its own working overlay**:
`tools/fit/extract-reference.mjs` draws the five curves back over the JPG at the drawing's own pixel
scale (`/tmp/pa18-fit-side.png`, `/tmp/pa18-fit-top.png`) and each one sits on the line it was read
from.

**The guards.** `tests/fit.test.ts`, five tests: the calibration (both px/m, both published dimensions,
the −6.07 % disagreement, the 1.0988 m in-view length, the 0.73 px mirror agreement, and that the
source is not in git and the curves are *not* the FMS airframe's); the extraction (station counts 171 /
190 / 48 / 81 / 23, the planform reaching the tip, and the exclusions and limits saying what they must);
that the silhouette is the mesh (1.699 m span, 1.135 m length, 4,332 triangles, gear and propeller
outside); the pinned error table above; and the overlay (PNG signature, its IHDR equal to the reported
size, 600 px/m, both panels). The RED was observed before the tooling existed — `npx vitest run
tests/fit.test.ts` → **`Cannot find module '../tools/fit/compare' … Does the file exist?`, no tests** —
and green after it with the observed values pinned in place of the placeholders: **5 passed**. Two
harness errors were corrected on the way to green and are named as such: the first version listed one
entry per *vertex* where the rasteriser expected one per *triangle* (nothing filled at all), and the
first planform read had the leading and trailing edge inverted, because rows in that view run toward
the nose.

Verification, all green: `npx tsc --noEmit` exit 0; `npx vitest run` **631 passed | 3 skipped (634)**
across 34 files, exit 0; `npm run sign-off` **17 passed**, exit 0, its 8 rows unchanged. Nothing under
`src/`, no data file and no `package.json` entry changed: the tool is `tools/fit/` and its baseline is
`tests/fit.test.ts`.

**L13** (S5's instrument corrected, and T4's mesh refitted to the three-view; the commits are the
parent's, so the rows stay at `—`).

L12 built the instrument and reported a baseline: **35.9 mm overall over 613 stations, worst
128.2 mm**. This entry uses it. It fixed the instrument first — one real defect and one unreadable
panel — and then refitted the mesh to the contour in the order the measurement said to: **18.3 mm
overall, worst 76.9 mm**. The Ranger did not move a vertex.

**The instrument's defect, and the honest baseline it was hiding.** `silhouette.ts`'s `union`
returned `{ ...a, data }`: the mask's reads (`topAt`, `bottomAt`, `covers`) are closures over the
pixels of the mask they were built with, so a union's methods answered from the **left operand's**
array. Only the `airframe` shape unions families (`hull`, `wing`, `tailplane`, `fin`, `structure`),
so `airframe.topAt` returned the *hull's* line alone — the wing standing above the cabin and the fin
rising off the tail were never in the top line the suite measured. Measured against the base mesh
with the defect fixed, that curve reads **41.7 mm**, not the reported 35.4: the corrected baseline
is **37.7 mm overall**. The fix is one factory (`maskFrom`) that both `rasterise` and `union` build
their masks through, so a mask's reads are bound to its own pixels; the top-line comparison now
measures the airframe's uppermost structure, which is what the drawing's side view draws (its wing
root section included).

**The top-view panel, remade.** The parent could not tell span from chord on it: it drew two pairs
of curves on axes titled only `Z (M)` and `X (M)`, and a wing 1.70 m across and 0.25 m deep reads as
a featureless bar. The panel is still at **one metric scale with the side view** (600 px/m, so a
span deficit has to read as a span deficit), and it now states its reading: span across the page and
station down, the model's own fuselage plan drawn grey between the outline pairs, the centreline,
and the span, chord and stabiliser span **dimensioned from the drawing's curves**
(`WING SPAN 1.700 M (TIP TO TIP)`, `WING CHORD 0.259 M`, `STABILISER SPAN 0.457 M`, `STAB CHORD
0.169 M`), plus a scale bar. The report carries both panels' axes in words
(`report.overlay.panels`), so a test asserts the plan panel's horizontal axis is the span and its
vertical axis the station, and that both are the same 600 px/m — instead of trusting a picture.
The overlay is `/tmp/pa18-fit-overlay-l13.png`, 1166 × 1317 px, 34 KB.

**The refit, and what each change was for.** Every change is a shape a profile declares; no data
file, no core, no app was touched.

| what the drawing said | what the mesh did | file |
|---|---|---|
| its cowl is full depth 64 mm behind the spinner, 0.029 m over the axis and 0.076 under it | the spinner is 50 mm long (profile `0.33`, was half a prop radius), the cowl's face one step behind the disc, and the cowl section is **asymmetric about the thrust line** — the engine sits high, the lower lip reaches down | `CUB_FUSELAGE_STATIONS`, `nose.spinnerLengthToPropRadius` |
| its hood is low at the firewall (0.052 m) and its spine rises to 0.086 at the cabin's rear | the hull's top line **ramps through the cabin** instead of jumping to a full-height deck at the firewall −28 mm was the windshield's base error | `CUB_FUSELAGE_STATIONS`, `cabin.base: 'skin'` |
| its belly is deepest at 0.27–0.31 m (−0.095 m) and rises without a flat run to the thrust line by 0.98 m | the cabin's bottom deepened to −1.105 of the half height and the aft belly's rise is `−0.502 · (1 − s/0.65)^1.15`; it used to hold a full-depth keel to 0.72 m and still sit 48 mm low at the tailpost | `CUB_FUSELAGE_STATIONS`, `cubAftStations` |
| the cabin's greenhouse is a rounded crown under a thin wing section (~15 mm over 0.24 m) | the Cub's wing section is **6 % of the chord** (Ranger unchanged at 10 %), the crown lowered to 0.1278 m so the wing's top peaks at the drawing's **0.1416 m**, and the flat crown now ends at the **wing's trailing edge** — the DWG's `4DB` roof rear gave way to the three-view's top line | `wing.thicknessToChord`, `cabin.riseToFuselageDepth`, `roofRearIsWingTrailingEdge` |
| its rudder's trailing edge **rakes forward with height** from the tailpost, and the aft-most point of the airframe is that edge at its base | `finTrailingEdgeAt` is `tailX + rake · v^1.5` (0.26 of the root chord) instead of a mid-height bow; the aft-most point is still the published 1.136 m, now at the rudder's base instead of mid-height | `fin.outline.trailingEdgeRake` |
| its stabiliser ends at 1.0721 m on its own 1.0988 m aircraft — 1.1084 m carried onto the published 1.136 m | the tailplane's trailing edge is at **0.9757 L**, 27.6 mm short of the tailpost, and no longer flush with the rudder | `tailplane.trailingEdgeToLength` |
| a rounded planform cannot carry a chord-fraction hinge | the elevator hinges on the one straight line such a planform allows — its root **mid-chord** (0.0708 m, against the data's 0.070 m chord) | `elevator.hinge: 'midChord'` |

**The numbers, before and after, and whose residual is whose.** Both columns are the same
instrument; "before" is the base mesh measured with the corrected one.

| curve | before: RMS / worst (station) | after: RMS / worst (station) | what is left, and whose |
|---|---|---|---|
| side top line | 41.7 / 71.5 (0.5600) | **9.8 / 24.4** (0.5345) | the drawing's **wing incidence**: its upper surface falls to 0.110 m at the trailing edge while the mesh's symmetric section on a flat seat is level. A shape not modelled (see below) |
| side belly line | 32.8 / 52.4 (0.0637) | **2.1 / 11.1** (0.2547) | one bump in the drawing under the cabin — a step or a strut fitting — 11 mm below its own belly line |
| fin top line | 50.4 / 128.2 (1.1310) | **22.4 / 57.6** (1.0807) | the drawing's **fin height**: 0.150 m above its own spine against the 0.2212 m the declared 0.031 m² needs. The trailing edge now follows the drawn rake from 1.10 m aft (at 1.116 m it is 1.2 mm off) |
| wing leading edge | 27.0 / 76.9 (0.8455) | **27.0 / 76.9** (0.8455) | the top view's **3.3 % scale error** (8.1 mm of the 25.5 mm at the root), the **two drawings' leading-edge disagreement** (17.4 mm: the DWG's 0.2643 m against the three-view's 0.2471 m carried) and the drawing's **larger chord** (0.2587 m raw, against the published 0.2471 m that governs) |
| wing trailing edge | 18.5 / 44.9 (0.850) | **18.5 / 44.9** (0.850) | the same chord (the drawing's wing is 12–20 mm wider) and the drawing's **elliptical tip cap**, whose chord is still 0.103 m at 99.5 % of the span where the drawn panel's corner has narrowed to 0.055 |
| tailplane leading edge | 80.8 / 91.9 (0.000) | **54.2 / 63.9** (0.000) | 29.8 mm of the 63.9 is the top view's **3.3 % scale error**; the rest is the drawing's **larger stabiliser chord** (0.1695 m raw, 0.1752 carried, against the data's 0.1420 m from the DWG's 0.0402 m²) |
| tailplane trailing edge | 34.7 / 63.4 (0.000) | **27.9 / −64.9** (0.2141) | at the root the **whole** residual is the 3.3 % carry (35.4 mm measured, 36.3 predicted); the worst station is the tip, where the drawing's chord is broader |
| **all stations** | **37.7 / 128.2 over 613** | **18.3 / 76.9 (wing leading edge)** | — |

No curve got worse in exchange for another: every one either fell or is the planform pair whose
residual is the drawing's own, and those two fell at the root and traded at the tip.

**The floor, stated in the drawing's terms and not argued away.** Three published figures govern —
1.700 m, 1.136 m, 0.420 m² — and none moved. What the three-view cannot buy is written here:

- **The top view is 3.3 % short in length** (1.0988 m drawn against 1.136 m published). Its
  longitudinal stations are compared raw, so ~37 mm at the tail of every planform curve is the
  drawing's own inconsistency. The mesh now sits on the stations those proportions give when carried
  onto the published length, and the summary line says so; it was **not** moved to chase the raw
  number.
- **The drawing's wing is wider than the published area.** Its top-view chord is 0.2587 m
  (0.2675 carried) against the 0.420 / 1.700 = 0.2471 m the published area gives. The published
  area is a governing fact, so the wing's chord was not widened, and the leading and trailing edges'
  residuals are that disagreement plus the scale error.
- **The two owner drawings disagree about the tail by 30–55 %.** The DWG's fin is 0.031 m² and its
  stabiliser 0.0402 m²; the three-view's fin stands 0.150 m above its spine (≈0.021 m²) and its
  stabiliser is 0.1695 m in chord. The data file carries the DWG's figures and they are what the
  physics flies, so the mesh draws them: the fin's top stayed 0.2212 m above its skin (57.6 mm above
  the three-view at its worst) and the stabiliser kept its 0.1420 m root chord (33 mm shorter than
  the drawing's). The fields that would settle it are **`geometry.verticalTailArea`** and
  **`geometry.horizontalTailArea` / `horizontalTailSpan`**, and what settles them is the FMS
  airframe's own three-view or a measurement of the two surfaces — `src/data/` is out of this unit's
  surfaces, so the fields are reported, not bent.
- **The wing's incidence is a shape the mesh does not have.** The three-view draws the root
  section's upper surface falling from 0.1416 m at 15 % of the chord to 0.110 m at the trailing
  edge — about 5° of incidence over a cambered section. The mesh's section is symmetric on a flat
  seat, so from 0.40 m aft it is 10–24 mm high and that is the top line's remaining error. Adding
  incidence would re-seat the ailerons, the flaps and the struts on the tilted chord line, and it is
  a shape the profile could declare (`wing.incidenceRad`) — a follow-up, not a number to fake with
  a lower crown, which would break the flat roof the wing stands on.

**What the refit cost, said out loud, because it is a shape and not a rounding.**
- The **windshield's rake** is 39.5°, not 41.2°: the crown it rises to dropped 39 mm so the wing's
  top could meet the drawing's peak. The three-view's own base-to-top line is 40.2°, so the ramp is
  0.7° from the drawing it is measured against and 1.7° from the DWG the number came from.
- The **fin's drawn outline** is 0.0276 m² against the declared 0.031 (−11 %): the raked trailing
  edge takes what the mid-height bow used to add (+3 %). That is the direction the three-view's own
  fin is smaller in; the tolerance in the test moved from 5 % to 12 % and the number is pinned, not
  hidden.
- The **elevator's hinge** is the mid-chord (0.5) instead of the drawing's 42.1 % share, because one
  straight hinge cannot follow a planform whose chord curves: 0.0708 m against the data's 0.070 m.

**The Ranger did not move, and the differential is exact zeros.** A `git archive ca137f6` tree and
this working tree (with `node_modules` symlinked) each built the Ranger's assembled model, walked its
world matrices and dumped every mesh's vertices and colours at 17 significant digits, plus every
number in `airframeDimensions`: **30 meshes, 18,560 position/colour lines, 0 differing** — and the
dimensions' one line differs only by the fields this entry adds (`cabin.deckFrontY`, `deckRearY`,
`sillToHeight`, all equal to `deckY`'s 0.055449), with **no existing number changed**.

**The guards are tests, through the public interface.** The RED was observed **against the base
commit**: the new `tests/render/geometry.test.ts` and `tests/fit.test.ts` copied into the
`ca137f6` tree → **10 failed | 66 passed**: the pin (`expected 41.65 to be close to 9.8`), the
cabin's greenhouse fraction, the rake (`41.19` against `39.5`), the elevator's share (`0.421`
against `0.5`), the fin's trailing edge (`expected −0.7742 to be close to −0.7892`, the bow), the
fin's drawn area (0.0318 against the 0.031 box), the aft belly (`−0.0206` at the tailpost), the
roof's rear (`−0.2604` against the wing's trailing edge — the DWG's `4DB`) and the stabiliser's
station (`1.136` against `1.1084`). Green after it: **70 passed** in `geometry.test.ts`, and the
suite below. New and re-pointed assertions, each measuring the built part:

- the **flat roof over the wing's seat**: every greenhouse station between the roof's front and its
  rear tops out at exactly `cabin.roofY`, the roof's rear *is* the wing's trailing edge, the wing's
  lowest skin is that level, and its top is the drawing's 0.142 m on a 0.0148 m section;
- the **fin's height above its own skin** (0.2212 m, measured on the built plate, not its bounding
  box) and the **rudder's trailing edge station**: the aft-most point of the outlines *and* of the
  built rudder is `tailX`, the published 1.136 m aft of the nose, with the rake moving forward from
  there at every step up;
- the **stabiliser's station**: 1.1084 m aft of the nose, 27.6 mm short of the tailpost, and the
  built tailplane's own trailing edge;
- the **belly**: never falls, and reaches the thrust line before the tailpost;
- the **overlay's plan panel**: two panels, one 600 px/m scale, the horizontal axis the span
  ("wingtip to wingtip") and the vertical the station ("aft of the nose"), with a 300 px = 0.50 m
  scale bar;
- the **pinned error table** above, curve by curve, and the 3.3 % carry asserted as the tailplane's
  root residual: `|error − (carry − 1) · station · 1000| < 3 mm`.

Verification, all green: `npx tsc --noEmit` exit 0; `npx vitest run` **636 passed | 3 skipped (639)**
across 34 files, exit 0; `npm run sign-off` **17 passed**, exit 0, its 8 rows unchanged. The overlay
the numbers come from: `PA18_FIT_OUT=/tmp/pa18-fit-overlay-l13.png npx vitest run tests/fit.test.ts`,
the path in the report.

**What is outside this unit's surfaces and stays there.** `tests/render/hud.test.ts`'s docblock still
says "its 41.2° windshield" (line 350); it is prose, the suite passes, and it is reported rather than
edited. Nothing under `src/core/`, `src/data/` or `src/app/` was touched, and no data field had to
move for any shape — the three data figures that would settle the two drawings' disagreement are
named above.

**L14** (S5's ruling applied: the tail is the three-view's outlines, and the areas are theirs; the commits are the parent's, so the rows stay at `—`).

The owner gave the repository **two** drawings of the same tail, and they disagree. `Reference/Super_Cub.dwg`
(`L7`) is a structure-and-parts layout with **no dimension text at all** — one MTEXT, a title block whose
`SCALE` is the placeholder `1:1`, not one `DIMENSION` entity among its 1182 — and its tail figures (tailplane
0.432 m over 0.0402 m², fin 0.031 m²) are a **65 % fill of outlined boxes**. `Reference/piper_pa_18_super_cub.jpg`
(`L12`) is a genuine three-view, traced row by row into `tools/fit/pa18-reference.json`, and it draws the
outlines themselves. **The three-view governs**: an area *is* the outline that encloses it, and a box fill that
dimensions nothing is not a measurement of a shape. The DWG's three figures are history from here, and that is
recorded where the data's provenance lives — the `geometry` group's own `assumption` states both sets, old beside
new, and says why the trace won.

**What the tail is now, and every number the ruling moved.**

| figure | DWG (history) | three-view (now) | where it comes from |
|---|---|---|---|
| tailplane span | 0.432 m | **0.4567 m** | 2 × 0.22833 m: the top view's outline, whose span axis is already the published 1.700 m |
| tailplane area | 0.0402 m² | **0.067998 m²** | 2 ∫ chord dz over that outline, carried onto the published length (+69 %) |
| tailplane root chord | 0.1420 m | **0.1752 m** | 0.16946 m as drawn × 1.0338 carry; its mean chord 0.1489 m, aspect ratio 3.07 |
| tailplane planform | linear taper + a 0.12 corner | **the traced rows** | full chord across the inner 0.469 of the semi-span, then an elliptical tip whose leading edge moves 0.600 of the root chord aft as the chord closes |
| fin height above its skin | 0.2212 m | **0.1534 m** | the side view's own silhouette: 0.2346 m at its apex over a base line at 0.082 m (−31 %) |
| fin root chord | 0.2144 m | **0.2367 m** | the traced outline's chord at its base, tailpost to leading edge |
| fin area | 0.031 m² | **0.022344 m²** | ∫ (leading − trailing) dv × height over that outline (−28 %) |
| fin outline | a sweep exponent + a rake | **the traced edges at 17 heights** | the drawing's own leading arc, rounded apex and trailing edge sweeping 0.086 m forward from the tailpost |

**The shape is stored as the trace, not as a law fitted to it.** `PanelDimensions.planform` and
`ShapeProfile.tailplane.planform` replace the fitted `root * (1 − u) ** 0.5` curve with the drawing's own
rows (`PanelPlanformPoint`: spanwise fraction, chord over the root chord, and the leading edge's aft shift),
and `FinOutline`'s two power laws become two sampled edges (`FinEdgePoint`: height fraction and how far
forward of the tailpost). Both tables are the JSON's numbers divided by its own root chord and semi-span, and
`tests/fit.test.ts` compares them with `tools/fit/pa18-reference.json` row by row, so the copy cannot drift.
The two fitted fields that the tables supersede — `tipCurveExponent` and the fin's `leadingEdgeSweepExponent` /
`trailingEdgeRake` — are **deleted**, not left dead, and the `fin.base` declaration with them: a traced outline
starts and ends on the fuselage, so "seated on the skin" stopped being a second fact. The `seatedFinOutline` /
`seatedRudderOutline` pair went with it (the traced plate *is* the seated plate), and the Ranger keeps the
buried trapezium it has always drawn, untouched.

**The areas drive the size, so the plate drawn and the surface flown cannot drift apart.** On a traced planform
the root chord is `area / span / (the table's own mean chord)`; on a traced fin it is
`area / height / (∫ (leading − trailing) dv)`. The data file's areas therefore *are* the areas the drawn
outlines enclose — exactly, by construction, and the test measures the built panel and the two plate outlines
and finds the ratio 1.0000. Nothing is cranked to make a tally come out; the two directions (`+69 %` on the
stabiliser, `−28 %` on the fin) are simply what the drawing's outline is.

**The two tails the drawing puts back in proportion, and what that does to the physics.** Only three derived
numbers of the whole airframe moved, and here they are with both values:

| derived | before | after |
|---|---|---|
| `horizontalTailVolume` | 0.247946 | **0.419398** |
| `verticalTailVolume` | 0.027787 | **0.020028** |
| `Cm0` (`zeroLiftPitchMoment`) | 0.009948 | **0.015506** |

and one reading that follows them: the scripted demo's Cub run reads **11.8 m/s** at t=2 where it read 11.7
(`tests/demo.test.ts`, re-pinned — no tolerance touched). Everything else the accessors report is unchanged:
aspect ratio 6.881, mean chord 0.2471 m, wing loading 5.00 kg/m², stall 7.56 m/s, static thrust 18.53 N, the
4.4112° rest attitude, the 13.6 % on the tail wheel, wheelbase, clearances, inertia. The tail lift slope stays
at 3.5 /rad: the traced tail's aspect ratio is 3.07 against the 3.2 the slope was solved for, which is a
coincidence and not a re-derivation, and the `derivatives` group now says so instead of naming the DWG's 4.65.

**The nose step.** The model held the hood at 0.0519 m until the windshield's base at 0.1926 m and then climbed
16 mm onto the glazing in one station, while the drawing rises smoothly from 0.0478 m at 0.163 m to 0.0712 m at
the base. Three fixed the model's side of it: the hood's own stations now take the trace's three readings
(0.557 / 0.635 / 0.829 of the half height at t = 0.1435 / 0.15 / 0.1695, in `CUB_FUSELAGE_STATIONS`); the
greenhouse's **front ring** starts on the hood instead of a sixth of the way up the rise
(`ShapeProfile.cabin.frontEdgeShare` — 0.02 on the Cub, and the Ranger declares 0.16 so its mesh is byte for
byte the one it had); and the windshield's rake follows: **35.7°**, down from 39.5°, against the three-view's
own 40.2° silhouette. The 4.5° it gives up is the hood coming onto the drawing's line, and the pin says so.
Measured: the model's top line agrees with the drawing to **≤ 1.8 mm from 0.168 m to 0.218 m** and its rise per
station never changes by more than 2.5 mm — the step is gone, not moved.

**The fuselage's aft spine is the traced fin's base line.** The drawing's fin outline begins and ends on the
fuselage, at 0.0854 m and 0.0787 m above the thrust line, and its top is a *constant depth above that line*.
`cubAftStations`' top line is now `1.04 − 0.123 · s^1.2` — that same line to within 0.3 mm — where the old
formula dropped 42 % of the half height and put the tailpost 29 mm low. `L13` had raised this and put it back
because it lifted a fin that was already 44 % too tall; with the traced height the two agree, and the fin's
top line falls from 22.4 mm to 1.0 mm. The cabin's rear deck follows it (+3.5 mm), and the greenhouse's rear
ramp with it.

**The instrument now separates the drawing's own scale error from the mesh's.** The top view is 3.3 % short in
length (1.0988 m drawn against 1.136 m published), so every planform station read off it is that far from where
a mesh on the published length must sit. `compare.ts` gained `carry`, and every `CurveError` now carries
`floorRmsMm` / `shapeRmsMm`: the floor is `reference · (carry − 1)` per station, and the summary prints both
beside each planform curve. A residual can therefore be split instead of argued about.

| curve | before: RMS / worst (mm) | after: RMS / worst (mm) | of which the drawing's carry | of which ours |
|---|---|---|---|---|
| side top line | 9.8 / 24.4 (0.5345) | **9.7 / 25.1** (0.5345) | — | the wing's seat: the drawing draws incidence, the section is symmetric (`L13`) |
| side belly line | 2.1 / 11.1 (0.2547) | **2.1 / 10.8** (0.2547) | — | one bump in the drawing under the cabin |
| fin top line | 22.4 / 57.6 (1.0807) | **1.0 / 3.4** (1.1360) | — | the mask's last column is a pixel short of the tailpost: 1 station unmeasured |
| wing leading edge | 27.0 / 76.9 (0.8455) | 27.0 / 76.9 (0.8455) | 8.2 | 19.1: the drawing's wider chord and its tip cap |
| wing trailing edge | 18.5 / 44.9 (0.8500) | 18.5 / 44.9 (0.8500) | 16.6 | 8.1: the same |
| tailplane leading edge | 54.2 / 63.9 (0.0000) | **31.6 / 34.1** (0.2141) | 31.1 | **0.6** |
| tailplane trailing edge | 27.9 / −64.9 (0.2141) | **35.3 / 36.2** (0.1177) | 36.0 | **0.7** |
| **all stations** | **18.3 / 76.9 over 613** | **15.8 / 76.9 (wing leading edge) over 614** | — | — |

The trailing edge's RMS **rose** from 27.9 to 35.3 and that is the honest direction: the data's triangle used
to cut diagonally across the drawing's outline, averaging part of the drawing's own 3.3 % carry away. Split by
the new instrument, the two stabiliser edges were **28.5 mm and 49.7 mm of shape** before and are **0.6 mm and
0.7 mm** now; the whole of what is left is the floor. The unmeasured station count went
from four to three, and in the right places: the stabiliser used to be 0.432 m wide, so its two outermost traced
rows had no model edge at all, and with the traced 0.4567 m only the tip row is left — one station on each of
its two curves. The fin gains one: its outline now reaches the tailpost exactly, where the mask's last column
ends half a pixel inside the published length (1.6990 m of span, 1.1350 m of length).

**The Ranger did not move a single vertex, and the differential is exact zeros.** A `git archive 94c24d1` tree
and this working tree (with `node_modules` symlinked) each built the Ranger's assembled model, walked its world
matrices and dumped every mesh's vertices and colours at 17 significant digits: **18,941 lines each, 0 differing**.
The dimension dump differs only by the two keys this entry deletes/adds — `fin.base` gone, `cabin.frontEdgeShare`
0.16 added — and by **no existing number**.

**The guards are tests, through the public interface** (`tests/render/geometry.test.ts`, `tests/fit.test.ts`,
`tests/unit/aircraft.test.ts`, `tests/demo.test.ts`): the stabiliser **is** the traced planform — every traced
row's chord and leading-edge shift read back off the built panel at that station, the chord 0.758 of the root at
three quarters of the semi-span (a linear taper would carry 0.25), the tip closing on zero chord, and the drawn
area equal to the declared one to 1e−6; the fin's two edges sit on the trace's own top outline within **3.1 mm** up to
nine tenths of the height (above that the outline turns over, and the silhouette curve is the measurement
there), its height is the depth the plate reaches above the skin (0.1534 m, not its bounding box), its
trailing edge starts at the tailpost and sweeps 0.086 m forward with height, and the area between the two
edges is the data file's to 2e−4; the two plates stand
on the skin with nothing buried and their two outlines enclose 0.0223441 m² against the declared 0.022344
(+0.0003 %, the rounding of the shared hinge line); the hood rises on the drawing's
line and never steps; `tests/fit.test.ts` compares `CUB_PROFILE`'s two tables with `pa18-reference.json` row by
row and pins every curve at both its total and its floor; the data group carries both sets of figures and the
ruling that chose between them; and the Ranger still declares no planform, no outline, and the buried fin base
its mesh has always had. The RED was observed **against the base commit**: these three test files copied into a
`git archive 94c24d1` tree → **16 failed | 141 passed**, failing on the 0.432 m stabiliser, the 0.2212 m fin,
the elevator's 0.5 share, the missing traced tables, the 39.5° rake, the DWG-only assumption and the 9.1 mm hood
step. Green after it: **157 passed** across those three files.

Verification, all green: `npx tsc --noEmit` exit 0; `npx vitest run` **639 passed | 3 skipped (642)** across 34
files, exit 0; `npm run sign-off` **17 passed**, exit 0, its 8 rows unchanged. The overlay these numbers come from:
`PA18_FIT_OUT=/tmp/pa18-fit-overlay-l14.png npx vitest run tests/fit.test.ts` — 1166 × 1330 px, 36 KB, 4,800
triangles rasterised, the fin and the stabiliser now sitting on the drawing in both panels.

**One pin outside this unit's surfaces was forced, and is re-read under a grant.** `tests/unit/ground.test.ts`
pinned a taildragger's nose heading after half a second of full pedal at `toBeCloseTo(0.487, 2)`; it now reads
**0.4812763315828355**. The cause is measured, not guessed: with **only** this entry's data file copied into the
base tree, that tree's own test reads the same 0.481276 — the tail's areas move `Cm0`, the ground solver's pitch
attitude follows it, and the tail wheel's grip turns the nose 1.2 % less. No `src/core/` line is involved. The
parent granted the one-line re-read, so the two assertions now pin **0.4813** at the same two decimals their
neighbours use (no tolerance widened, no other assertion touched, and nothing of the Ranger's), and the comment
beside them names the cause: the traced tail areas, `Cm0` from 0.009948 to 0.015506, and the reading that
followed. `npx vitest run` is **639 passed | 3 skipped (642)** across 34 files, exit 0.

**Still not drawn, and reported rather than bent.** The wing's **tip cap** (its 76.9 mm worst station) is the
drawing's elliptical cap against the published area's chord: a shape, not a tolerance, and the wing is outside
this unit's request. The wing's **incidence** — the drawing's upper surface falling 32 mm to its trailing edge
— is still a shape the mesh does not have, and it is the top line's remaining 25 mm. The three-view's **top
view is 3.3 % short in length**; every planform residual carries it, and the report now states that share
instead of asking a reader to know it.

**L15** (F5 closed: the tail wheel gets a vertical station of its own, and the Cub stands like a taildragger; the commits are the parent's, so the rows stay at `—`).

The owner looked at the PA-18 in the browser and said it sits almost level — "an inverted tricycle" — where a
taildragger's tail should hang low and its nose should be up. The reading was correct and the cause was one
number, not a mesh: `src/core/aircraft.ts` declared a single `axleHeightBelowCg` (0.12 m) and `gearStations`
applied it to **both** axles, so it cancelled out of `restingPitchRad`'s
`tan t = (z_main − z_third) / (x_main − x_third)` and the only thing tilting the airframe was the difference
between the two **tyre radii**. Measured: `atan((0.1994 − 0.1400) / 0.77)` = **4.4112°**, an airframe 1.7°
from level. A real Super Cub sits its three-point attitude at 10–11°, and the reason is mechanical: its tail
wheel rides a short leg at a different *height* from the tall main gear. The gear schema carried two
horizontal stations and one vertical one.

**F5 — the gear has no vertical station for the tail wheel.** `axleHeightBelowCg` is documented as "CG to the
axle line", singular, and there is only one of it. Two wheels of one axle drop cannot stand an airframe
nose-up: the drop cancels and the attitude is left to the tyre sizes. **CLOSED (see L15).** The cure is one
optional field rather than a second model, because the geometry was already right for two stations — only the
data was not there.

**The schema change, and why it stays the tricycle's non-event.** `GearParams.tailWheelAxleHeightBelowCg`,
optional, `taildragger`-only, **defaulting to `axleHeightBelowCg` when absent** — so the Ranger's file, and any
other file, means exactly what it meant before. `axleHeightBelowCg` is now documented and read as the
**mains'** drop; the taildragger's third station takes the new value, a tricycle's nose wheel keeps the common
one, because on a tricycle it is the same gear. Validation follows the convention the arms already set: a
value that is present must be positive and finite (`gear tailWheelAxleHeightBelowCg must be positive`, refused
for `0`, `-0.037`, `NaN`, `Infinity` and `'0.037'`), and a file whose layout has no tail wheel is refused for
carrying one — `a tricycle gear has a nose wheel ahead of the CG, not a tail wheel` — exactly as the other
layout's arms are. A tricycle reads `NaN` there, never a zero: zero is a real station and a negative reads as
the opposite direction.

**The number, derived rather than dialled.** With the mains at 0.120 m below the CG under a 0.0794 m balloon
tyre and the tail wheel's own 0.020 m, a 10.4776° stance needs
`0.1994 − 0.77 tan(10.4776°) − 0.020` = **0.037 m**: the tail wheel's axle sits 37 mm below the CG where the
mains' sits 120 mm, an 83 mm shorter leg, which is what a Cub's tailpost looks like beside its gear.
`0.037` is the stored value and the band it lands in is the point: 0.0436 m would be exactly 10°, 0.0297 m
exactly 11°, and the file's own prose now states both vertical stations, the old attitude beside the new, and
that the tail leg is its own station rather than a placeholder.

| derived (PA-18) | before (one axle drop) | now (two stations) | where |
|---|---|---|---|
| `restingPitchRad` | 4.411224° | **10.477621°** | `src/core/ground.ts`, from the stations |
| `restHeight` | 0.191887 m | **0.179709 m** | same expression, `−x_main sin t + z_main cos t` |
| horizontal arm to the mains | 0.10507 m | **0.12476 m** | `x cos t + z sin t` |
| horizontal arm to the tail wheel | −0.66722 m | **−0.65830 m** | the same, third station |
| tail-wheel share at rest | 13.6050 % | **15.9325 %** | `staticWheelLoads` |
| each main | 43.20 % | **42.03 %** | the rest of a 20.594 N weight |
| resting loads | 8.8961 / 8.8961 / 2.8018 N | **8.6564 / 8.6564 / 3.2811 N** | the solver agrees to five decimals |
| tail-wheel contact, below the CG | 0.140 m | **0.057 m** | mains unchanged at 0.1994 m |

**The split is the one number that moved further than the band the work was given, and it is reported rather
than bent.** At a fixed pair of arms the tail-wheel share rises monotonically with nose-up pitch — the
mains' horizontal arm grows while the tail's shortens — so the 10–11° stance the owner asked for can only give
**about 15.74 % to 16.14 %** (share 0.15741 at 10 deg, 0.16142 at 11 deg), whatever the vertical station is:
15.93 % at 0.037 m against the 13.61 % the flat pose
gave, i.e. 0.93 points above the 10–15 % a bush plane's gear is rigged to and well inside what a Cub with a
forward CG carries on its tail. Bringing it back to 13.6 % needs the mains' arm, not this field: at 10.4776°
the share is 13.6 % only if `mainWheelArmAheadOfCg` **shrinks** from 0.09 m to ≈0.0685 m — the mains 22 mm
closer to the CG than the station the owner's three-view places (0.30 m behind the spinner, 0.26 of the
published length) and the mesh's gear leg is built on. A shorter main arm also shortens the 0.77 m wheelbase,
which is a second airframe, not a stance. It is reported to the parent with both numbers instead of being traded for the stance.

**The render follows for free, and that is the test.** No line of `src/render/` needed changing: `gearDimensions`
already built `thirdAxleY` from `third.axleDrop`, so the tail leg shortened from −0.120 m to −0.037 m and the
tail wheel drew at its own station, and `restHeight` places the model. The new guard measures it through the
public builders: the Cub's tail-wheel contact point is at **0.057 m** below the CG (it was 0.140 m) with its
mains still at 0.1994 m, while the Ranger's nose and main contacts are still the 0.105 m axle drop plus the
0.028 m tyre = **0.133 m**, unchanged, and its `tailWheelAxleHeightBelowCg` is `NaN`. `airframeDimensions`
reports `thirdAxleY` −0.037 m against the mains' −0.120 m on the Cub and one −0.105 m line on the Ranger, and
the assembled model's tail wheel is placed on it.

**Pins re-read, old beside new, no tolerance widened.** `tests/unit/ground.test.ts`: rest attitude
`4.4112° → 10.4776°` (and the 10–11° band asserted beside it), `restHeight` 0.1919 → **0.1797** m, the resting
split 0.1361 → **0.1593**, the horizontal arms 0.10507/−0.66722 → **0.12476/−0.65830**, half a second of full
pedal at 3 m/s `0.4813 → 0.4305` rad (the stance puts 15.9 % on the tail wheel instead of 13.6 %, and the same
pedal turns the nose 10.5 % less), and the unbraked 6 s roll `> 0.5 m/s` (0.528 measured) → **0.4406 m/s**
pinned as a number, because a 0.5 m/s floor was the flat stance's measurement and not a rule.
`tests/render/airframe.test.ts` pinned the drawn mesh's deepest point at under 0.5 mm absolute; a tyre rigidly
attached to the airframe dips `r(1 − cos p)` below the plane, which was 0.235 mm at 4.4112° and is **1.325 mm**
at 10.4776°, so the bound is now derived from the main wheel radius and the rest attitude (measured dip
1.217 mm, the polygon's inscribed vertices a little shallower than the circle) instead of a constant that
would have to be loosened. `tests/demo.test.ts`: the Cub's t=2 IAS **11.8 → 11.7 m/s** (the steeper stance puts
more angle of attack on the wing through the ground run, and the drag it adds costs 0.1 m/s) and the flapped
run still reads 11.3; the rest-attitude assertion went from "more than 4°" to the **10.4776°** pin with the
10–11° band around it. `tests/unit/aircraft.test.ts` and `tests/render/geometry.test.ts` gained the schema and
station guards above.

**The Ranger did not move, and the differential is exact zeros.** A `git archive 86bd686` tree and this working
tree (with `node_modules` symlinked) each built the Ranger's assembled model, walked every mesh and dumped its
vertices and colours at 17 significant digits plus every gear-derived number and every `airframeDimensions`
field: **18,560 vertex lines, 8,232 vertex-colour lines and 30 material colours — 27,353 lines each, 0
differing**, with `restingPitchRad` exactly 0, `restHeight` 0.133 m, loads 4.4850 / 4.4850 / 1.7192 N,
`axleY` = `thirdAxleY` = −0.105 m, and no dimension changed. The new field is absent from the Ranger's file,
its `NaN` is never read, and its third wheel keeps the common drop by the tricycle branch.

**The guards are tests, through the public interface.** `tests/unit/aircraft.test.ts` pins the two vertical
stations (0.120 / 0.037 m, and the stations `gearStations` reports), the default when a taildragger omits the
field (the drop falls back to 0.12 m and the old 4.4112° comes back with it), the tricycle's refusal and the
`NaN`, and the four bad values; `tests/unit/ground.test.ts` pins the stance, the band, the rest height, the
split, the contact point that moved (and the Ranger's that did not); `tests/render/geometry.test.ts` and
`tests/render/airframe.test.ts` pin that the tail axle and the drawn tail wheel are on −0.037 m while the
mains are on −0.120 m. The RED was observed **against the base commit**: those five test files copied into a
`git archive 86bd686` tree → **11 failed | 280 passed | 3 skipped (294)**, failing on the absent field, the
4.411223° stance, the 0.105070 m horizontal arm, the 0.140 m tail contact, the demo's 4.4° assumption and the
`NaN` stations. Green after it, on the four focused files: **277 passed | 3 skipped (280)**.

**L16** (T4's breadth: the hull's plan view is traced, and every fuselage section is measured; the commits are the parent's, so the row stays at `—`).

**The defect, and why every refit since `L12` could not see it.** The fidelity rounds were measured
against the owner's three-view with seven error curves over five traced ones — the side view's top line,
its belly line, the fin's outline and two planforms, each read along its own edges — and every one of them
lies **in the side plane or along it**. The hull's *breadth* was never among them, so it could keep matching the drawing to 15.8 mm while
the aircraft still read wrong beside it, exactly as the parent diagnosed: a side silhouette cannot see
width. What the width actually was:

- one scalar — 118 plan-view units, **0.1339 m**, from a single cota in the DWG (`L7`);
- times `CUB_FUSELAGE_STATIONS`, whose section proportions are the **Cessna 150's** (`FUSELAGE_STATIONS`,
  read off the AeroBrat plan's formers F1–F10).

So the cowl's widening, the cabin's breadth and the tail's taper were a trainer's, scaled. Measured
against the three-view's own plan outline, the mesh that flew until this entry reads **18.3 mm RMS**, and
**17.4 mm of it behind the cowl** (worst 27.8 mm at 0.753 m): the hull keeps its cabin's full 0.0665 m a
side where the drawing has already tapered to 0.041 m at the cabin's rear and 0.009 at the tailpost, so
the whole aft body is 19–28 mm too wide a side from 0.55 m aft — and 6.7 mm too wide at the windshield's
shoulder, which the drawing narrows to 0.060.

**The trace: the drawing's widest clean central body line, and the sentence that says so.**
`tools/fit/pa18-reference.json` gains a sixth curve, `fuselagePlanWidth`: 176 stations from 0.0357 m aft
of the nose to 1.0043 m, in metres of half width. Reading it is not the job reading a planform is,
because the top view draws the hull **through** the aircraft — and that is the assumption this entry
commits to in the JSON's own `hullRead`:

| what the row carries | why one rule cannot read it |
|---|---|
| the wing's and the stabiliser's ribs | they are longitudinal lines at a fixed spanwise station — ±35 px in the tail, 0.0625 m half width — so an "outermost ink" read follows a rib, not a hull |
| the cabin's lining, 27 px from the axis | inside the hull where the cabin is widest |
| the cowl's cheeks, 21 px | inside the hull at the nose |
| the spars, the hinges, the wing's and the windshield's leading edges | **chordwise** lines: they appear as one long ink run in a row, and the 3 px thickness filter drops the row rather than inventing a station there |

So the read is: the outermost thin ink within 48 px of the view's axis, **seeded** on the value the rows
agree on — the cabin, **39.5 px over 141 consecutive rows**, the one section whose interior lines are all
unambiguously inboard of it — and **tracked** from there aft and forward on the running median of the last
seven rows within 10 px, both sides averaged so a half-pixel axis error cancels. Three noise rules, each
stated: a row must agree with a neighbour within 3 px (a JPEG speck is not a line), a row is replaced by
its three-row median, and a row that departs from **both** of its far neighbourhoods (8–14 rows, 14–25 mm)
by more than 2.5 px while those agree with each other is a crossing fitting and is dropped. And the read
**stops at its own minimum**: at 1.0043 m the drawing's hull closes on its centreline, and everything aft
of that is the fin, the rudder's horn and the tail light, which the track follows as readily.

What comes out is the drawing's outline, steps and all: the cowl **0.0660 m** a side, the windshield's
shoulder **0.0571–0.0598**, the cabin's box **0.0696** — 0.139 m across, its widest — a **+0.0107 m step**
where the box begins at the wing's trailing edge (0.0589 → 0.0696 m), a **−0.0054 m** one where the cowl's
rear ends at 0.145 m, and the taper to **0.0238 m at 0.8 L** and **0.0071 at the read's stop**. The
section table carries the widths at its own stations on the published length: 0.0419 m at the cabin's
rear (0.625 L), 0.0101 at 0.9 L and 0.0086 at the tailpost, where the drawing has closed. Nothing is smoothed into a
curve by hand; the station table below is those values at a 10 mm pitch, and the panel between two of its
rows is within 1.5 mm of the trace everywhere.

**The sections, and what each one is now fitted to.** `FuselageStation` splits into two families, because
an airframe whose sections nobody has drawn and an airframe whose box *has* been traced cannot share one:

| family | what it declares | who |
|---|---|---|
| `FractionalFuselageStation` | half width over the fuselage's half width, top and bottom over its half height — one width, one height, the section's proportions station by station | the Ranger, unchanged to the last vertex; and the Cub's three **spinner rings**, because the drawing draws the spinner as a solid block and its cone is a declared shape |
| `MeasuredFuselageStation` | `halfWidthToLength`, `topToLength`, `bottomToLength`: the box itself, each over the **published length** | the Cub, from the cowl's face to the tailpost |

One dimension scales all three axes, so a published length edited in a data file still moves the whole
measured hull with it, and the two corner radii stay shares of the section's own half width — that is the
section's *character* and not a measurement of it: a **round cowl** (0.98–1.0, so the engine sits inside
it), **slab sides** under the cabin (0.34/0.46) and a **cone that gets rounder aft** (0.34+0.56 s^1.1 over
0.48+0.44 s^1.1), which `L7`/`L10` read off the two drawings and this entry keeps exactly.

Where each column comes from:

| column | source | what is *not* it |
|---|---|---|
| `halfWidthToLength` | the new plan trace, **carried onto the published length** (the top view draws the aircraft 1.0988 m long, so its stations are 3.3 % short — the same correction the stabiliser's trailing edge takes, `L14`) | a scalar width; the data's 0.1339 m is now the *unit of the spinner's rings* and nothing else |
| `topToLength` | the traced `sideTopLine` from the cowl to the windshield's base, and from the cabin's rear ramp aft | under the cabin the wing is that view's top line (its upper surface, 0.128–0.142 m), so the hull's top through the greenhouse is the deck `L13` fitted (`CUB_CABIN_TOP`) — a declared shape, labelled as one |
| `bottomToLength` | the traced `sideBellyLine` the whole length, clamped at the thrust line once the read reaches it | — |

`cubAftStations()` keeps its method — twenty-four explicit samples between the cabin's rear and the
tailpost, no smoothing, no normal pass, no second sweep over the vertices — and is now fed **the measured
curves** instead of three formulas: the plan's taper, the belly's rise and the spine. The samples are the
same twenty-four stations and the same explicit construction; what changed is that every number in them is
the drawing's.

**A new arbiter curve, so this cannot be argued about again.** `compare.ts` gains its sixth measurement
and its first **across the span**: `fuselage half width`, the drawing's plan half width at 176 stations
against the built model's plan silhouette at the same stations (`Mask.halfWidthAt`, new: the largest `|z|`
of a covered pixel in a column). It carries a floor like the planforms, computed **exactly** rather than
from a slope: the top view's station `x` is the aircraft's `x / carry`, so the width the drawing puts at
`x / carry` is what a mesh on the published length should read at `x` — which also models the two steps,
where a slope cannot. The overlay's plan panel draws both outlines, blue over red, so a cowl that is too
narrow or a tail that tapers like another aircraft's is a picture as well as a table
(`/tmp/pa18-fit-overlay-l16.png`, 1166 × 1350, 4,938 triangles rasterised).

**Before and after, the same instrument on both.** "Before" is `aa658a9`'s mesh measured through this
entry's own tooling (a `git archive` tree with `tools/fit` copied in):

| curve | before: RMS / worst (mm) | after: RMS / worst (mm) |
|---|---|---|
| **fuselage half width** | **18.3 / −45.5 at 0.046** (the nose; 27.8 mm behind the cowl) | **6.8 / −45.5 at 0.046** |
| — of which the drawing's carry | 3.0 | 3.0 |
| — of which the mesh's shape | 16.4 | **6.2** |
| — behind the cowl's face (171 stations) | 17.4 / 27.8 | **2.7 / 15.0** |
| side top line | 9.7 / 25.1 (0.534) | 9.9 / 25.8 (0.534) |
| side belly line | 2.1 / 10.8 (0.255) | **1.5 / 6.7** (0.124) |
| fin top line | 1.0 / 3.4 (1.136) | 1.2 / −3.8 (1.035) |
| wing leading edge | 27.0 / 76.9 | 27.0 / 76.9 |
| wing trailing edge | 18.5 / 44.9 | 18.5 / 44.9 |
| tailplane leading / trailing | 31.6 / 35.3 | 31.6 / 35.3 |
| **all stations** | **16.4 over 790** | **14.3 over 790** |

The top line's 0.1–0.7 mm and the fin's 0.2 mm are not a shape that got worse: the mask's one-millimetre
grid is anchored on the **model's own bounding box**, whose top moved 0.9 mm when the fin's base line
became the traced spine, so every station's reading shifts by up to a pixel. The belly halves because it
is now the drawing's own line rather than `L10`'s formula through it.

**What the width touched, and how each was re-seated.** The three parts the task named all read the
fuselage's width, and none of them is on a scalar any more:

| part | before | after |
|---|---|---|
| the **struts**' roots | z = ±0.066929, the data's half width for every station | **±0.069570**, the hull's own half width at each root's station: the brace is back on the skin it is bolted to (2.6 mm out a side). On the Ranger that station's share is exactly 1.0, so its roots are the same two points they have always been |
| the **cabin greenhouse** | one width for the whole cabin, 0.98 × the hull's at its middle station: **0.065590 m** a side | the hull's own half width at its own front and rear stations, interpolated: **0.059310 at the windshield's base, 0.068178 at the middle, 0.041126 at the cabin's rear** — a greenhouse that follows the hull it sits on, instead of one that overhangs the windshield by 9 mm a side and hangs 11 mm out over the tapered rear. Declared as `cabin.widthFrom: 'deck' \| 'hull'`; the Ranger keeps `'deck'`, whose front and rear are the middle's number to the last bit |
| the **wing's seat** | the cabin's crown, `roofY` 0.12779 | unchanged to 1e-7: the crown is the deck plus the greenhouse's height, and the deck at the cabin's middle did not move. The wing still peaks at the drawing's 0.1423 m |

Everything else that reads a section follows it: the livery stripe's slab, the panel lines, the
greenhouse's glazing (lofted over the same ring), the fin's base line and the deck. Two readers were left
alone **on purpose** and are reported: the main gear legs' inboard ends (`fuselageWidth * 0.4`) and the
exhaust (`* 0.3`) are external hardware hung off the airframe's centre, both well inside either hull, and
moving them would have been a change nobody asked for.

**The Ranger did not move a single vertex, and the differential is exact zeros.** An `aa658a9` tree and
this working tree (with `node_modules` symlinked) each built the Ranger's assembled model, walked every
world matrix and dumped every mesh's vertices and colours at 17 significant digits plus every number in
`airframeDimensions`: **18,560 position lines, 8,232 colour lines, 30 mesh headers — 0 differing**, and
the dimension dump differs only by the **three keys this entry adds** (`cabin.halfWidthFront`,
`cabin.halfWidthRear`, both 0.0663558, and `profile.cabin.widthFrom` `deck`): 353 keys became 356, and no
existing number changed.

**Two findings, both measured, neither bent.**

- **The nose is the plan curve's worst station, and it is a length, not a breadth.** Five stations read
  −34.5 to −45.5 mm between 0.036 m and 0.052 m: the drawing's cowl is already 0.058–0.066 m a side
  **36 mm behind the tip**, while the model's spinner is a 50 mm cone 0.017–0.031 m wide there. That is
  `nose.spinnerLengthToPropRadius` (0.33 of the prop radius — `L13`'s declared shape), not the hull's
  breadth, and it is reported rather than tuned with the width's ruler. Behind the cowl's face the curve
  is 2.7 mm RMS; its 15.0 mm worst is the cabin's box step arriving 17 mm aft, which is the carry.
- **F6 — the greenhouse's base is a line the hull does not follow.** `cabinDeckAt` interpolates a straight
  deck from the cabin's front to its rear, and the hull's own crown under it dips: at 0.273 m aft of the
  nose the greenhouse's floor is **16.77 mm above the hull's crown**, so a slit of that height runs under
  the cabin's glazing between two surfaces that should meet. It is not a width effect (the Ranger's is
  exactly 0.00 mm, because its deck *is* its hull's top) and it is not new — it has been there since the
  deck became a line — but this entry is the first that can measure it. **CLOSED — see `L17`.** The cure is a
  declaration beside `base: 'skin'`: a `deckFrom: 'line' | 'skin'` whose `'skin'` makes the greenhouse's
  floor `fuselageTopAt` station by station — which also lowers the greenhouse's base by up to 16.8 mm
  inside the cabin and takes the windshield's rake with it, and that rake is pinned (`35.7°`). So it is a
  shape decision for the owner's eye, not a number to bend in this unit.

**The guards are tests, through the public interface** (`tests/fit.test.ts`, `tests/render/geometry.test.ts`):
the new curve's provenance (`hullRead`: its window, centre, tolerance, the seed's 39.5 px over 141 rows,
568 rows read, and the assumption's own sentences — *widest clean central body line*, *neither step is
smoothed*, *NOT separable from the wing*); the exclusions naming the ribs and the limits naming the
spanwise value and the centreline stop; the curve's 176 stations, its first and last, and its three
plateaus with the steps between them (0.0660 / 0.0598 / 0.0696, the cabin's +0.0125 m step); **every row of
the four measured tables against the JSON unit for unit** (the plan table carried, the two side tables not,
and the cabin's two ends on the trace's own top line); the sections **being** that box — 0.0696 m a side at
the wing's chord, 0.0660 at the cowl, 0.0605 at the windshield's base, 0.0520 at 0.5 L, 0.0490 at 0.55 L,
0.0101 at 0.9 L, with their ratios that no single width times a share could give — and the Ranger's hull still
exactly the data's half width at that station; the new error curve's own pins (6.8 mm RMS, 3.0 of it the
carry, 6.2 the shape, 45.5 mm at 0.046, 171 stations behind the cowl at 2.7 mm); and the re-pinned table
above. Six pins moved for reasons this entry caused and each says so in place: the side top line's 9.7 →
9.9 (the mask's grid anchor), the belly's worst 10.8 → 6.7 at a different station (the belly is the
drawing's line), the fin's 3.4 → −3.8 (it stands on the measured spine), the hood's 4 mm bound → 5 mm (the
line is now a sampled measurement, 1.5 mm of chord error at a 10 mm pitch), the aft body's "drops at every
sample" → "never rises, and falls 10.9 mm" (the drawing's spine has a three-pixel plateau), and the fin's
drawn area ratio `toBeCloseTo(1, 4)` → `|ratio − 1| < 2e-4` (0.99990: the plate's base moved 1.1 mm with
the spine). The RED was observed **against the base commit**: `tests/fit.test.ts` and
`tests/render/geometry.test.ts` copied into an `aa658a9` tree (with this entry's `tools/fit` and JSON) →
**3 failed | 78 passed (81)**, failing on `CUB_PLAN_HALF_WIDTH is not iterable`, on the Cub's cabin being
the data's 0.066929 m instead of the measured 0.069569, and on the pinned top line. Green after it:
**81 passed** across those two files, and the full suite below.

Verification, all green: `npx tsc --noEmit` exit 0; `npx vitest run` **645 passed | 3 skipped (648)**
across 34 files (646 → 648: the two new tests), exit 0; `npm run sign-off` **17 passed**, exit 0, its 8
rows unchanged. Nothing under `src/core/`, `src/data/` or `src/app/` was touched, and no data field moved:
the two numbers a later unit could argue with are `nose.spinnerLengthToPropRadius` (the 50 mm spinner the
plan read now puts at 36 mm) and F6's deck.

**What is still not drawn, and named.** The **deck under the greenhouse** (F6) and the **spinner's
length** against the drawing's blunter cowl mouth are the two shapes this entry measured and did not
change. The `fuselageWidth` the data file carries is now only the spinner's ring scale and the anchor the
gear and exhaust are hung from; the hull's breadth is the trace's, at every station.

**L17** (F6 closed: the greenhouse sits on the hull's own skin; the commits are the parent's, so the rows stay at `—`).

The owner, looking at the model in the browser:

> "Tiene como un hoyo en medio de la cabina"

**The defect, reproduced in numbers before anything was edited.** `cabinDeckAt` interpolated the
greenhouse's base as a straight chord between the cabin's two ends, and the hull's crown under it dips
through the cabin's middle. Measured over the cabin's whole station range (2,001 samples from
`cabin.frontX` to `cabin.rearX`, `cabinDeckAt(cabin, x) − fuselageTopAt(frame, x)`), the floor stood
**above** the crown everywhere between the two ends that the chord and the skin share:

| station | chord | skin | gap |
|---|---|---|---|
| 0.1926 m (windshield's base) | 0.071157 | 0.071157 | **0.0000 mm** |
| 0.2699 m (roof's front ring) | 0.073911 | 0.057694 | **16.2170 mm** |
| **0.27272 m — the peak** | 0.0740566 | 0.0572235 | **16.7895 mm** |
| 0.5113 m (roof's rear ring) | 0.082520 | 0.072855 | **9.6655 mm** |
| 0.6262 m (rear ramp) | 0.086618 | 0.080898 | **5.7203 mm** |
| 0.7095 m (the cabin's rear) | 0.089584 | 0.089584 | **0.0000 mm** |

That is `F6`'s 16.77 mm at 0.273 m reproduced to 0.02 mm (the difference is the sample the earlier number
was read at): a slit 16.8 mm high under the glazing at 24.0 % of the length, which is what the owner read
as a hole. Nothing else was wrong — the greenhouse's crown, widths and sill were all where they were.

**The cure, and why it is exact rather than fitted.** `ShapeProfile.cabin` gains
`deckFrom: 'line' | 'skin'` beside `base`. The Super Cub declares `'skin'`, the Ranger `'line'`, and
`cabinDeckAt` reads the samples when `CabinDimensions.deckSamples` is present:

- **`'line'`** — unchanged arithmetic: `deckFrontY + (deckRearY − deckFrontY) · t`. On the Ranger the two
  ends are the same number, so this is `cabin.deckY` to the last bit.
- **`'skin'`** — the floor **is** `fuselageTopAt` at every station. The samples are the hull's own station
  table's rows inside the cabin plus the cabin's two ends — **twelve** of them — because that table is
  piecewise linear in `x`, so the linear interpolation between its own breakpoints *is* the line and not a
  curve fitted to it. Measured after: the largest deviation across the cabin is **2.8e-17 m**, and the
  cabin's five rings' floors are on the crown to the same order.

`deckSamples` is **absent** on the Ranger, so its dimensions gain no key at all (`deckFrom` is a profile
key, and the profile is reported in the dimensions — see the differential below).

**What moved, ring by ring** — the base drops into the crown, the crown stays. Widths did not move: the
greenhouse is still the hull's own width at every station (`widthFrom: 'hull'`), 0.059310 / 0.068178 /
0.041126 m a side at the front, middle and rear.

| ring | floor | crown | rise above its own deck | sill (glazing's lower edge) |
|---|---|---|---|---|
| front, 0.1926 m | 0.071157 (0.00 mm) | 0.072289 (0.00 mm) | 56.63 → 56.63 mm | 0.074555 (0.00 mm) |
| roof's front, 0.2699 m | 0.073911 → **0.057694** (−16.22) | 0.127790 (0.00) | 53.88 → **70.10** | 0.077144 → **0.061900** (−15.24) |
| roof's rear, 0.5113 m | 0.082520 → **0.072855** (−9.67) | 0.127790 (0.00) | 45.27 → **54.94** | −9.09 |
| rear ramp, 0.6262 m | 0.086618 → **0.080898** (−5.72) | 0.108027 → 0.105282 (−2.75) | 41.17 → **46.89** | −5.38 |
| rear, 0.7095 m | 0.089584 (0.00) | 0.093405 (0.00) | 38.21 → 38.21 | 0.00 |

The greenhouse's **height** therefore stops being a field that lies: `roofY − cabinDeckAt(cabin, middle)`
is now **0.0588931 m**, exactly `riseToFuselageDepth × fuselageDepth`, where the chord had lifted the base
11.47 mm and left the drawn greenhouse 47.42 mm deep. At the dip's bottom the base drops its full
16.79 mm and the drawn rise there grows by it. The **roof does not move** — 0.127790 m, the wing's seat,
one 0.0148 m section under the drawing's own 0.141581 m peak — because the roof is what the wing stands on,
not a share of the deck.

**The cabin still reads as a cabin, measured on the built mesh.** Five rings on the crown, the glazing
proud of it by **2.304–3.815 mm** at its four stations, the frame's lowest member **0.992 mm** above the
skin, the sill **2.292 mm** above it at the cabin's rear (its tightest station, where the rise is smallest)
and 4.2 mm at the dip's bottom, and the greenhouse's own floor 0.000 mm off the crown at every ring. No
step, no hole, and no coplanar front-facing pair: the greenhouse's floor faces **down** into the hull and
the crown faces up, so the two are the same surface from opposite sides — which is the Ranger's own
seating, and not a z-fight. The glazing and the frame stand *outside* the section at every station, as the
sill band always did.

**The windshield's rake, re-derived rather than inherited: it does not move, and here is why.**

| | value |
|---|---|
| on the old straight chord (`L14`'s pin) | **35.6954°** |
| on the skin (`F6`) | **35.6954°** — bit-identical |
| the drawing's own line between the same two stations | **40.504°** (`L13`/`L14` recorded 40.2° from the JPG's own pixels: 0.3° apart, inside the trace's ±1 px) |
| what the ramp gives up | **4.809°**, and as a height: **+1.13 mm** at its base, **−9.36 mm** at the roof's front, worst **−12.46 mm** at 0.2536 m, **6.55 mm RMS** over 78 stations |

Neither of the ramp's two points was ever on the chord: its base is the hull's own top at the windshield's
base under **both** rules (0.000 mm of difference — the chord and the skin share the cabin's two ends), and
its top is the roof, which is the wing's seat and enters the deck's arithmetic nowhere. So the skin cannot
move the line, and the pin is re-read to four decimals (`expect(rake).toBeCloseTo(35.6954, 3)`) instead of
being carried at one. The residual against the drawing is the **wing's section**: the ramp climbs to the
roof, the wing's underside, while the drawn top line over the cabin is the wing's *upper* surface — which
is why the worst station is where that line turns up into the wing's leading edge.

**The three-view's own side profile, and what it cannot say.** The seating improves the airframe's
silhouette against the drawing, and that is measurable: the **side top line** falls from **9.8 to 9.4 mm
RMS**, its worst from 25.8 mm at 0.534 m to **25.06 mm at 0.509 m**. The cause is the cabin's rear ramp,
which stood on the chord's extra 9.7 mm at the roof's rear and 5.7 mm at 0.6262 m and now stands on the
drawing's own crown. The roof's line is one section under the drawn peak (13.79 mm, pinned); the windshield
is 35.6954° against the drawn 40.504°. What the drawing does **not** give is a 3D fact and is declared
shape, named as one: the **deck through the cabin** (the side view draws the wing across it, which is why
`CUB_CABIN_TOP` is a fit and not a read), the **roof's cross-crown** (no front view in the drawing), and
the **door and pane layout** (the drawing draws glass as solid ink, and `sillToHeight`/the pane divisions
are declared shares).

**The Ranger did not move, and the differential is exact zeros.** A `git archive a2a86c9` tree and this
working tree (with `node_modules` symlinked) each built the Ranger's assembled model from its own strip
state, walked every world matrix and dumped every mesh's vertices and colours at 17 significant digits plus
every number in `airframeDimensions`: **18,560 position lines, 8,232 colour lines, 30 mesh headers, 357
dimension keys — 0 numbers differing**, and the only line in either dump that is not in the other is the
**one profile key this entry adds** (`dimensions.profile.cabin.deckFrom line`). `deckSamples` is absent on
this airframe, so not one of the Ranger's `cabin` keys changed.

**The guards are tests, through the public interface** (`tests/render/geometry.test.ts`,
`tests/render/airframe.test.ts`, `tests/fit.test.ts`): the Cub's `deckFrom` is `'skin'` and its floor is
the skin across 2,001 stations to < 1e−9 m, with the defect's own station seated; `roofY − cabinDeckAt`
at the cabin's middle **is** the declared height; the sill is above the skin at every station (> 2 mm);
the Ranger's `deckFrom` is `'line'` and `cabinDeckAt` is `cabin.deckY` at every station; on the
**assembled** Cub model the cabin's five rings' floors are on the crown to six decimals (float32's own
limit), the glazing's and the frame's lowest vertex stand outside the hull at every one of their stations,
the crown is still the wing's seat at 0.12779 m, and the Ranger's greenhouse stands on its one constant
deck; the windshield's two points are both on the skin and the rake is 35.6954°, with the drawing's 40.504°
and the 4.81° gap between them; and the ramp's own residual against the traced line — 6.55 mm RMS, worst
−12.46 mm at 0.2536 m — is pinned station by station, while the error table's side top line re-reads 9.4 /
25.06 at 0.509 m and the overall 14.2 mm.

The RED was observed **before the implementation**: `npx vitest run tests/render/geometry.test.ts
tests/render/airframe.test.ts tests/fit.test.ts` → **5 failed | 178 passed | 3 skipped (186)**, failing on
the missing `deckFrom`, on the 16.79 mm slit read through the dimensions, on the 11.47 mm inflated greenhouse
height, and on the assembled cabin's floor standing 16.217 mm over the crown at the roof's front ring.
Green after it: **183 passed | 3 skipped**.

Verification, all green: `npx tsc --noEmit` exit 0; `npx vitest run` → **654 passed | 3 skipped (657)**
across 34 files, exit 0 (648 → 657: the nine new tests); `npm run sign-off` **17 passed**, exit 0, its 8
rows unchanged. The overlay: `PA18_FIT_OUT=/tmp/pa18-fit-overlay-f6.png npx vitest run tests/fit.test.ts`
→ **12 passed**, the PNG **1166 × 1350**, 39,623 bytes, 4,938 triangles rasterised (unchanged: the cabin's
rings and their point count are the same, only their height moved), 790 stations over 8 curves.

Nothing under `src/core/`, `src/data/` or `src/app/` was touched, and **no data field moved**: the seating
is the shape profile's declaration (`src/render/geometry.ts`), which is where the shapes the data file
cannot carry live. The one thing this entry leaves as it was is the **spinner's length** — `L16`'s other
open item, untouched here.
