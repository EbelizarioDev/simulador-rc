# Calibration baseline — FMS Ranger V2 1220 mm

The flight model is calibrated against one real airframe: the owner's **FMS Ranger V2,
1220 mm** (EPO foam, electric, tricycle gear, no flaps), a model based on the Cessna 152.
Every target below is either **published**, **derived** (arithmetic shown, auditable) or
**estimated** (to be confirmed by the owner or by M0). Nothing here is a guess presented as
a fact.

## 1. Published specifications

| Item | Value | Source |
|---|---|---|
| Wingspan | 1220 mm (48 in) | FMS product page / manual MAN-G0275 |
| Overall length | 947 mm | FMS manual MAN-G0275 |
| Wing area | 25.4 dm² (393.7 in²) | FMS manual |
| Wing loading | 39.4 g/dm² | FMS manual |
| Flying weight | ~1000 g land · 1200 g with floats | FMS manual (~1000 g) vs retailer sheets (1200 g, floats) |
| Motor | 3136-1200KV outrunner | FMS manual |
| ESC | Predator 20 A | FMS manual |
| Propeller | 10 × 5, 2 blades | FMS manual |
| Battery | 3S 1300 mAh 25C (11.1 V) | FMS manual |
| Servos | 4 × 9 g (aileron ×2, elevator, rudder) | FMS manual |
| CG | 50–60 mm from leading edge | FMS manual |
| Material | EPO (expanded polyolefin) | FMS manual |
| Gear | Tricycle, steerable nosewheel | FMS manual / product page |
| Flaps | **None** | Retailer spec sheet (hobbyzone) |
| Control throws (high / low) | elevator 15 / 10 mm · aileron 10 / 8 mm · rudder 15 / 12 mm | Manual MAN-G0275, dual-rate table |
| Owner's flown rates | aileron low (8 mm) · elevator low (10 mm) · rudder high (15 mm) | Owner report |
| Stabiliser | Reflex V3 gyro in RTF / combo versions | FMS product page |

**Weight resolution**: 1200 g corresponds to the float configuration. The published wing
loading 39.4 g/dm² only closes with 1000 g on 25.4 dm² (1000 / 25.4 = 39.37), so the
land configuration weight is taken as **1.000 kg**. The owner, however, flies a 3S 2200 mAh
50C pack (~200 g) instead of the recommended 1300 mAh pack (~110 g), so the **calibration
mass is 1.090 kg** — the value in the parameter file. Settled by a kitchen scale. The float configuration is real — the
V2 ships with floats — but **out of v1 scope**: floats need a water surface and a distinct
surface regime (buoyancy, planing, water rudder), and v1 has one field with a paved strip
and grass. The v1 gear axis is tricycle / conventional only; the axis is named so a third
value can be added without refactoring.

Cessna 152 reference (context only — the model is *based on*, not a scale replica):
span 10.16 m, wing area 14.9 m², length 7.34 m, empty 490 kg, gross 757 kg, cruise 198 km/h,
aspect ratio ≈ 6.9.

## 2. Derived values

| Quantity | Derivation | Result |
|---|---|---|
| Wing area | — | S = 0.254 m² |
| Aspect ratio | b²/S = 1.22² / 0.254 | **5.86** |
| Mean chord | S/b = 0.254 / 1.22 | **208 mm** |
| Wing loading | m/S = 1.090 / 0.254 | **4.29 kg/m²** (the published 39.4 g/dm² is the stock 1300 mAh pack) |
| Static thrust | 0.93 × W | **9.9 N** — owner-bounded: close to 1:1, cannot hover, so strictly below weight |
| Flown deflections | asin(throw / surface chord) | aileron 0.146 rad · elevator 0.167 rad · rudder 0.216 rad |
| CG as % MAC | 50–60 mm over 208 mm chord | **24–29 % MAC** |
| Wing pitch stiffness | CL_α (h − h_ac) = 4.5 × (0.264 − 0.25) | **+0.064 / rad** — destabilising, because the CG sits behind the quarter chord |
| Pitch stiffness | wing + tail = +0.064 − 0.786 | **−0.722 / rad** |
| Static margin | −Cm_α / CL_α = 0.722 / 4.5 | **16.1 % MAC** — positive, and plausible for a trainer |
| Zero-lift pitching moment | Cm0 = −Cm_α · α_trim | **+0.0196** (nose-up), the term that lets the airframe trim at a positive α |
| Trim point at 50 % throttle | T·cos α = D and L + T·sin α = W solved together in u = qS and α, bisected inside u ≥ W/CL_max | **V\* = 13.56 m/s · CL\* = 0.3722 · α\* = 1.56° (0.02716 rad) · u\* = 28.61 · T\* = 1.43 N** |
| Scale vs Cessna 152 | 1.22 m over 10.16 m | ≈ **1:8.3** span |

Note the model's aspect ratio (5.86) is **lower** than the real 152's (≈6.9): the model's
wing is stubbier than the aircraft it evokes. The simulator must model the *model*, not the
152; the 152 only supplies the archetype (high wing, docile, tricycle trainer).

**Trim balance, both equations**: thrust acts along body X, which at angle of attack α sits
α above the flight path, so steady level flight needs `T·cos α = D` **and**
`L + T·sin α = W`. Balancing lift against weight alone leaves the upward component of thrust
(≈ 0.04 N at α\*) unaccounted for, and the assembled model answers with a steady 1.4 cm/s
climb: 0.46 m in 30 s. That is neither of the owner's "ni subir ni bajar", so the trim solve
carries both equations, with the induced drag priced at the `CL` the balance actually
produces. The resulting state is an exact equilibrium of the core: 30 s of hands-off
integration at 50 % throttle in still air move the altitude and the speed by **0**, and the
check in §3 fails if that ever stops being true.

**Known omission, stated rather than hidden**: the thrust line is assumed to pass through the
CG, so thrust contributes no pitching moment. The point-mass data puts the motor 2 cm above
the CG, and thrust along +X above the CG is a nose-down moment of `T × 0.02 m`. At half
throttle that is **0.1 N·m** if the propeller were making its static thrust (4.97 N), which at
the trim dynamic pressure is **1.3°** of trim angle; at the trim speed the prop has unloaded
to 1.43 N, so the omission is really **0.029 N·m, about 0.4°**. It is not modelled, and it is
not silently dropped — A15 says how it gets settled.

## 3. Calibration targets

| Metric | Target | Basis |
|---|---|---|
| All-up mass | 1.090 kg | Published 1.000 kg on the stock 1300 pack, plus the owner's 2200 pack |
| Wing area | 0.254 m² | Published |
| CG | 24–29 % MAC | Published range, converted |
| Stall speed | **7.3 m/s ± 0.5** | Derived, CL_max 1.2–1.4 at 1.090 kg |
| Cruise speed | ~13 m/s (47 km/h) | Estimate — owner to confirm |
| Max level speed | ~17 m/s (61 km/h) | Derived from pitch speed (§4) |
| Climb rate | 6–9 m/s | Estimate from thrust-to-weight — owner to confirm |
| Glide ratio | ~9 : 1 (±1.5) | Derived, CD0 0.04, e 0.75 |
| Sink rate at best glide | ~1.0 m/s | Derived from glide ratio at ~9 m/s |
| Roll rate at cruise | 90–130 °/s | Estimate — owner to confirm |
| Turn radius at 30° bank, 13 m/s | ~30 m | Derived: V²/(g·tan φ) — the model reaches 39 m while skidding; see §8 |
| Hands-off level flight | altitude drift under 0.05 m and speed drift under 0.05 m/s over 30 s at 50 % throttle, still air | Owner requirement S9 — pinned by `tests/unit/simulation.test.ts`, not by a coefficient |

Stall speed arithmetic (so it can be checked): V = √(2W / (ρ·S·CL_max)) with W = 10.69 N
(1.090 kg × g), ρ = 1.225 kg/m³, S = 0.254 m², CL_max = 1.3 → √(21.38 / 0.4045) = **7.27 m/s**.
CL_max 1.2 gives 7.57 m/s and CL_max 1.4 gives 7.00 m/s, hence the ±0.5 band on a 7.3 m/s
target.

## 4. Power-system cross-check

No-load rpm = 1200 KV × 11.1 V = 13 320 rpm; under load ≈ 0.7 × no-load ≈ 9 300 rpm =
155 rev/s; pitch speed = 155 × 0.127 m (5 in) = **19.7 m/s**. A propeller delivers roughly
80 % of pitch speed in level flight → **~16–18 m/s max level speed**, consistent with the
target above. Static thrust for this combination is of order 0.8–0.9 of weight, which is
what makes the "almost vertical climb" marketing claim plausible.

## 5. Assumptions to verify (not published)

| # | Assumption | How it gets settled |
|---|---|---|
| A1 | Horizontal tail: span ~0.42 m, area ~0.036 m², moment arm ~0.55 m | Scaled or measured from photographs during M0; record the measurement |
| A2 | Vertical tail: area ~0.022 m², moment arm ~0.55 m | Same |
| A3 | Inertia tensor from a point-mass distribution over the published geometry | Derived, documented in the parameters file |
| A4 | CL_max 1.2–1.4 (EPO wing, semi-flat-bottom, slight washout) | Bounded by the stall-speed target |
| A5 | CD0 ≈ 0.04 (EPO surface, fixed tricycle gear) | Bounded by the glide-ratio target |
| A6 | Control throws | **Resolved** from the manual's dual-rate table: elevator 15/10 mm, aileron 10/8 mm, rudder 15/12 mm; flown at aileron low, elevator low, rudder high |
| A7 | Control-surface chords (aileron 55 mm, elevator 60 mm, rudder 70 mm) | Only used to turn the published millimetre throws into angles. Measured with a rule |
| A8 | Pack weights (1300 mAh ≈ 110 g, 2200 mAh ≈ 200 g) | Settled by weighing both packs |
| A9 | Static thrust ≈ 0.93 W | Owner observation: thrust-to-weight near 1:1 and no hover, so below weight. A luggage-scale pull test pins it |
| A10 | Reflex V3 gyro is **not** modelled in v1 — see §6 | Resolved: the owner flies without it |
| A11 | Tail lift slope 3.5/rad, downwash reduction 0.6, surface effectiveness (elevator 0.5, aileron 0.4, rudder 0.45), aileron moment arm 0.35 of the semi-span, CY_beta −0.35 | Textbook values for a high-wing trainer, not measured. Pitch stiffness and the three control powers are **derived** from them plus the tail and wing geometry. Settled by a flight-test identification pass: a pull test and a roll/yaw rate measurement |
| A12 | Static full-throttle rpm 9000, for a 3S outrunner turning the published 10×5 prop. Gives a pitch speed of 0.127 m × 150 rev/s = 19.05 m/s, so thrust falls to nothing at 19 m/s and the model's top level speed lands near 16 m/s | Estimated, not measured. The falloff is **derived** as `1 / pitch speed`; the old hand-written 0.35 put that zero at 2.86 m/s, below the airframe's own stall speed, which left the model unable to hold level flight at any speed. Settled by a tachometer reading on the bench |
| A13 | Aerodynamic centre at **0.25 of the mean chord** from the leading edge (the classic quarter chord) — `derivatives.aerodynamicCentreFraction` | Estimated, not published. The CG (24–29 % MAC) measured against it sets the wing's own share of pitch stiffness, `CL_α (h − h_ac) = +0.064 / rad`: the CG sits behind the aerodynamic centre, so the wing alone is destabilising and the tail is what makes the aircraft stable. It also sets the static margin, so a wrong h_ac moves the static margin, not just the total stiffness. **Unsettled until measured**: settled by a wind-tunnel or flight-test identification pass that separates the wing's pitch moment from the tail's |
| A14 | Cruise throttle at **0.5** — `thrust.cruiseThrottleFraction`, the lever position the trim solve balances thrust against drag at | Owner-reported requirement, not a measured detent: "at 50 % of the throttle the Ranger flies completely level, neither climbing nor sinking" (S9), still air, no trim. Settled by marking the lever position on the real transmitter at which the owner's Ranger holds height hands-off, and comparing against the trim speed of §2 |
| A15 | Thrust line through the CG — thrust adds **no** pitch moment. It is a known omission: the motor point mass sits 2 cm above the CG, so a real thrust line adds a nose-down `T × 0.02 m`, i.e. 0.1 N·m at the half-throttle static thrust (1.3° of trim angle) or 0.029 N·m at the trim speed (0.4°) | Not measured, not modelled. Settled by a power-off pitch-up measurement that separates the airframe's own moment from the thrust contribution, or by re-trimming the model at 0 % and 100 % throttle and comparing the angle. Until then the trim angle carries this bias |
| A16 | Lateral-directional coefficients — `lateral.cnBetaPerRad` +0.06, `clBetaPerRad` −0.05, `rollDampingPerRad` −0.45, `yawDampingPerRad` −0.6, and `rudderEffectiveness` 0.45 | Estimated, and **not yet a matched set**: §8 records that a steady turn settles into about 8° of sideslip instead of a coordinated 0°, and that the rudder cannot remove it. Cn_r is ten times Cn_β here, while a light aircraft carries them within a factor of about two; lowering Cn_r to a textbook −0.12 removes the sideslip (0.7° measured) but the airframe then spirals in, because Cl_β −0.05 is too weak for a high-wing trainer's dihedral effect. The three have to be settled together, against the measured roll rate, the turn radius **and** the absence of a spiral — task T6d |

## 6. Stabilisation — resolved, out of v1

The RTF and combo versions ship with the **Reflex V3** gyro. The owner flies his Ranger
**without it, even in wind**, and knows the airframe's limits, so v1 models the bare
airframe and his verification against the real aircraft is fair: both are unassisted.

Stabilisation becomes a feature of its own when the catalogue grows, attached to the
aircraft that have it — the E-flite Apprentice's **SAFE** is the reference case, and it is
not the same system as a simple rate damper, so it deserves its own design pass rather than
a flag on the v1 airframe.

## 7. Verification loop with the owner

The owner can falsify this model directly. After M0, he flies the simulated Ranger and
reports against the table in §3, from his own experience of the real one:

1. Does it stall where yours stalls, and does the wing drop the way yours drops?
2. Does it climb at the rate yours climbs?
3. Cut the throttle at altitude: does it glide as far as yours glides?
4. Is the roll rate recognisable at cruise?
5. With the tricycle gear, does the takeoff run and the nosewheel authority feel right?
6. Hands off at half throttle, in still air: does it hold its height, neither climbing nor sinking? That is the one target the owner stated as a requirement rather than a measurement (S9), so a "no" there is the most serious kind of calibration bug.

Numbers the owner can measure on his own bench and field, so the estimate becomes a
measurement rather than a preference:

- **Climb rate**: time from release to 100 m of altitude in still air. §8 shows the model
  cannot climb 6 m/s with this power system; if the real one does it in under 20 s, the
  propeller model (A12) is what is wrong, not the target.
- **Roll rate**: time a full 360° roll at cruise with the aileron held over. The model takes
  a shade under 6 s.
- **Turn**: hold a 30° bank turn and look at the ball — the model skids about 8° because of
  A16, and a real high-wing trainer does not.

Any "no" is a calibration bug with a named target, not an opinion.

## 8. Measured results — M0 model against the §3 targets

Measured by `tests/scenario/`, in still air, from the trim state. Every number below is
produced by a scenario that asserts it, so a change to the model shows up as a failing test
instead of drifting out of the table.

| Metric | Target (§3) | Measured | Verdict |
|---|---|---|---|
| Hands-off level flight, 50 % throttle, still air | 0 m and 0 m/s over 30 s | 0.00000 m, speed constant to the fifth decimal | **met** (S9, `tests/unit/simulation.test.ts`) |
| Climb, full throttle | 6–9 m/s | **1.89 m/s** at 13.47 m/s | **not met** — see note 1 |
| Glide, best glide speed | ratio 9 ± 1.5, sink ~1.0 m/s at ~9 m/s | **9.37 : 1**, sink 0.95 m/s at 8.97 m/s | **met** |
| Glide, hands off at the trim attitude | — | 7.48 : 1 at 13.5 m/s | informational: the airframe's glide is only as good as the speed the pilot holds |
| Stall, power off, full pull | 7.3 m/s ± 0.5 (1 g, derived) | lift ceiling reached at **5.68 m/s** | dynamic pull-down, not a 1 g stall — see note 2 |
| Roll rate at cruise | 90–130 °/s | **61.5 °/s** to 30° of bank, 67 °/s sustained | **not met**, 30 % below the band — see note 3 |
| Turn radius, 30° bank at cruise | ~30 m | **39.4 m** at 30.6° bank and 13.26 m/s | **not met**, 30 % wide — see note 4 |
| Max level speed | ~17 m/s | not measured | pending: needs a level-flight sweep with the elevator holding altitude |
| Takeoff run, rotation, nosewheel authority | — | not measurable | pending T6c: v1 has no ground contact, wheels or friction |
| Wing drop in the stall | ask the owner (§7.1) | not modelled | the lift curve is symmetric; there is no asymmetric-stall term |

**Note 1 — the climb target is out of reach of the declared power system.** In the settled
climb the motor makes 2.91 N at 13.47 m/s (0.93 W of static thrust, unloading to nothing at
the 19.05 m/s pitch speed), the drag along the flight path is 1.41 N, and the 1.50 N left
over buys exactly the measured climb: `(T − D)·V / W = 1.50 × 13.47 / 10.69 = 1.89 m/s`. The
scenario asserts that identity, so the number cannot be a numerical accident. To climb 6 m/s
at the same speed the propeller would have to hold **6.1 N** there — nearly its static
thrust at 70 % of pitch speed. Two candidate explanations, and only a field measurement
separates them: the 6–9 m/s figure ignored that climb is limited by excess *power* rather
than thrust-to-weight, or A12's linear unloading is too pessimistic about a 10 × 5 prop at
13 m/s. The owner's timed climb to 100 m settles it; if the real Ranger does not climb
6 m/s either, §3's row is what changes, not the model.

**Note 2 — 5.68 m/s is a dynamic pull-down, not the 1 g stall speed.** A full pull rotates
the nose up faster than the flight path turns down, so the wing reaches `CL_max` while the
aircraft is still being decelerated through a descending path — at a speed below the 7.27 m/s
at which the wing can carry the weight in 1 g flight. The scenario asserts the relation
(crossing speed **below** the derived 1 g speed, `α` at or past the ceiling, nose dropping a
fifth of a second later) rather than equality, because a 6 g pull and a slow deceleration
reach the same `CL_max` at different speeds and both are correct.

**Note 3 — the model rolls slower than the target band.** 61.5 °/s average to 30° of bank,
67 °/s sustained, against 90–130 °/s. The chain is visible: `Cl_δa` = 0.166 /rad from the
flown 8 mm aileron, `Cl_p` = −0.45, which gives a steady rate of 1.20 rad/s at the trim
speed. Rolling inside the band would need about 35 % more aileron authority or 35 % less
damping; both are estimates (A11), and the target is an estimate too, so nothing is tuned
here until the owner times a real roll.

**Note 4 — the turn is 30 % wider than its bank implies, because it skids.** Holding 30° of
bank at cruise (a quarter of the aileron, a little up elevator) the aircraft settles into
**7.9° of sideslip** and a 39.4 m radius, where a coordinated turn at the same bank and speed
is 30.3 m. Root cause, measured rather than guessed: `yawDampingPerRad` −0.6 is ten times
`cnBetaPerRad` 0.06, so a steady turn needs a large sideslip to balance the yaw damping, and
the rudder's authority (0.45 effectiveness on 15 mm) is too small to supply that balance
instead. Dropping Cn_r to −0.12 removes the sideslip — 0.7° measured — but the airframe then
spirals in from 30° of bank to 75° with 115 m of height lost in ten seconds, because
`clBetaPerRad` −0.05 is far too weak for a high-wing trainer's dihedral effect. The four
lateral coefficients have to be recalibrated together, so this is **task T6d**, not a
one-line data edit: the fix that removes the skid is the fix that uncovers the spiral.

Sources: FMS 1220mm Ranger V2 manual (MAN-G0275) · FMS product page · hobbyzone /
hobbiesdirect / wheelspin spec sheets · Cessna 152 spec sheets (AOPA, Wikipedia,
flugzeuginfo).
