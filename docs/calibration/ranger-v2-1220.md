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
| Turn radius at 30° bank, 13 m/s | **31 m (30–32)** — provisional, not measured | Derived: V²/(g·tan φ) at 30.6° and 13.3 m/s gives 30.7 m, fact-checked against the model in §8; the 31 m figure and its band were invented to calibrate against, pending the owner's stopwatch (§7.4) |
| Spiral from 30° of bank, hands off | **3–12° of bank after 10 s, never steeper than the entry** — provisional, not measured | Invented for the same reason; it replaces a first figure of 25° that measurement showed to be unphysical (§7.4, §8 note 4). Asserted by `tests/scenario/spiral.test.ts` |
| Despegue: velocidad a la que se va | **8.36–9.09 m/s** | ASUMIDO — provisional, no medido: 1.15–1.25 × la pérdida de 7.27 m/s de esta tabla, es decir CL 0.98–0.83 de CL_max, el margen con el que un entrenador rota en vez de arrancar el ala del piso. Lo reemplaza la medición de §7.8 |
| Despegue: carrera desde soltar hasta irse | **6.08–7.60 m** | ASUMIDO — provisional, no medido: el empuje estático de §4 (0.93 W) descargando linealmente a cero en la velocidad de paso de 19.05 m/s, contra la masa de 1.090 kg, la resistencia a la rodadura de 0.03 W (0.321 N) y el arrastre a α = 0, integrado hasta la velocidad de la fila de arriba. Lo reemplaza §7.8 |
| Despegue: tiempo hasta irse | **1.30–1.48 s** | ASUMIDO — provisional, no medido: la carrera de arriba sobre su propia aceleración, sin medición en el Ranger. Lo reemplaza §7.8 |
| Despegue: actitud al irse | **7.41–9.33°** | ASUMIDO — provisional, no medido: la curva de sustentación a las dos velocidades de la banda, el ángulo que sostiene el peso a cada una. Quedarse corto significa irse por velocidad y no por actitud (§8 nota 6). Lo reemplaza §7.8 |
| Aterrizaje: hundimiento en el toque | **0–1.0 m/s** | ASUMIDO — provisional, no medido: el hundimiento de mejor planeo de esta tabla como techo — un flare que hunde más no frenó nada. Lo reemplaza §7.8 |
| Aterrizaje: velocidad en el toque | **7.27–8.966 m/s** | ASUMIDO — provisional, no medido: de la pérdida de esta tabla como piso a la velocidad de mejor planeo como techo; tocar más lento es tocar por debajo de 1 g. Lo reemplaza §7.8 |
| Aterrizaje: actitud en el toque | **6.33 ± 2°** | ASUMIDO — provisional, no medido: la curva de sustentación a la velocidad del toque, como comprobación cruzada del hundimiento y no como objetivo propio. Lo reemplaza §7.8 |
| Aterrizaje: calle de frenada | **8.89–13.34 m** | ASUMIDO — provisional, no medido: la parada del freno del grupo `gear` desde 6 m/s llevada a la velocidad del toque por (8.34/6)², ±20 %. Lo reemplaza §7.8 |
| Rodadura en pista: radio mínimo de giro de la rueda de nariz | **1.43–1.58 m** | ASUMIDO — provisional, no medido: batalla / tan(20°) de la geometría del tren (1.5067 m), ±5 % — el límite del varillaje, no una medición del avión. Lo reemplaza §7.8 |
| Hands-off level flight | altitude drift under 0.05 m and speed drift under 0.05 m/s over 30 s at 50 % throttle, still air | Owner requirement S9 — pinned by `tests/unit/simulation.test.ts`, not by a coefficient |

Stall speed arithmetic (so it can be checked): V = √(2W / (ρ·S·CL_max)) with W = 10.69 N
(1.090 kg × g), ρ = 1.225 kg/m³, S = 0.254 m², CL_max = 1.3 → √(21.38 / 0.4045) = **7.27 m/s**.
CL_max 1.2 gives 7.57 m/s and CL_max 1.4 gives 7.00 m/s, hence the ±0.5 band on a 7.3 m/s
target.

## 4. Power-system cross-check

No-load rpm = 1200 KV × 11.1 V = 13 320 rpm; under load ≈ 0.7 × no-load ≈ 9 300 rpm =
155 rev/s; pitch speed = 155 × 0.127 m (5 in) = **19.7 m/s**. A propeller delivers roughly
80 % of pitch speed in level flight → **~16–18 m/s max level speed**, consistent with the
target above. That band is the optimistic end of its own rule of thumb: 0.80 × 19.7 is
15.8 m/s, and the measured answer is **15.70 m/s at 82 % of A12's 19.05 m/s pitch speed**
(§8 note 5). Static thrust for this combination is of order 0.8–0.9 of weight, which is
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
| A16 | Lateral-directional set — `lateral.cnBetaPerRad` 0.09, `clBetaPerRad` −0.09, `rollDampingPerRad` −0.45, `yawDampingPerRad` −0.108, and `rudderEffectiveness` 0.45 | Estimated, and **calibrated against provisional targets, not against measurements** (T6d): §8 records a sustained turn of 1.1° of sideslip on a 31.8 m radius and a bank that rolls out from 30° to 6.4° in ten seconds. The ratio of yaw damping to weathercock stability is 1.2, where it was ten, and a light aircraft carries them within a factor of about two. What settles it is the owner's §7.4 flight — the timed circle, whether the ball sits centred, and whether the bank holds or steepens when the sticks are released — because the targets themselves (31 m, 1.0–3.0° of sideslip, 3–12° of bank) are invented. The first invented spiral figure, 25° after ten seconds, demanded `Cl_β ≈ −0.01` and was discarded |

## 6. Stabilisation — resolved, out of v1

The RTF and combo versions ship with the **Reflex V3** gyro. The owner flies his Ranger
**without it, even in wind**, and knows the airframe's limits, so v1 models the bare
airframe and his verification against the real aircraft is fair: both are unassisted.

Stabilisation becomes a feature of its own when the catalogue grows, attached to the
aircraft that have it — the E-flite Apprentice's **SAFE** is the reference case, and it is
not the same system as a simple rate damper, so it deserves its own design pass rather than
a flag on the v1 airframe.

## 7. Verification loop with the owner

This section is the instrument, not a wish list. Eight items you can fly: each states the
procedure, the number the model currently predicts with its tolerance, and the decision that
number settles. Fill in the **your measurement** line as you go. A blank is evidence too — it
means the item was not flown, which is different from "it agrees".

**La tabla, sin abrir un test:** `npm run sign-off` recorre estos ocho renglones e imprime, para
cada uno, el número que el modelo predice medido en ese momento por el arnés de escenarios, la
banda de este documento y un `PASS`/`MISS` contra ella; el marcador `prov.` señala las filas
cuyo objetivo es provisional e inventado, no medido en el avión real.

**Instruments, when the phone is all you carry.** Video at 30 or 60 fps is the finest clock in
the list: counting frames gives you 17–33 ms, tighter than any tolerance below. A stopwatch is
enough for the climb and the turn. Ground distances (glide, speed runs, the 100 m reference)
come from the phone's GPS walked once over the field, or from pacing. A barometric altimeter
app resolves a few tenths of a metre but drifts with the weather, so use it for "roughly how
high", never as the tolerance. Every item is measured in **still air** — early morning, before
the thermals start — and at the rates you actually fly: aileron low (8 mm), elevator low
(10 mm), rudder high (15 mm).

### 7.1 Hands-off level flight at 50 % throttle (S9)

**Do:** take it up, set the lever to the half mark you fly, hold it level, and let go of the
elevator for 30 s. Watch the nose against the horizon. Phone: prop the phone so it sees the
model and the horizon, record the 30 s, and compare the first and last frames. A metre or two
of climb or sink is visible and is a "no".

**Model:** 0.00000 m of height and 0.00000 m/s of speed over 30 s; tolerance ±0.05 m and
±0.05 m/s. This is not "roughly level": the airframe is trimmed for exactly this condition, so
the prediction is a number, not a tendency.

**Unlocks:** the trim solve itself — `Cm0`, the static margin and A14's cruise throttle. A
"no" here is the most serious defect the model can have: it means the airframe's own zero-lift
moment or its static margin is wrong, which moves every other row of §8 with it, and nothing
below can be trusted until this one is fixed.

**Your measurement:** ______

### 7.2 Timed climb to 100 m

**Do:** from level flight at cruise, open the throttle fully, climb straight ahead without
touching the elevator, and time from opening the throttle to passing 100 m. Judge the height
against a reference you measure once: 100 m of ground paced or walked with the phone's GPS,
then a pole, mast or treeline at the far end flown over; or read it off the model's apparent
size, because a 1.22 m wing spans about 13 pixels at 100 m in a fixed-zoom 1080p clip. Video
and count frames if you want the time to a tenth of a second.

**Model:** 1.89 m/s at 13.47 m/s, which is **100 m in about 53 s** (tolerance 51–54 s). §8 shows
no power system in this data set can do six metres a second.

**Unlocks:** A12's propeller unloading versus the §3 climb row. **Under 20 s on the real
aircraft falsifies A12, not the §3 row** — it means a 10 × 5 prop at 13 m/s holds far more
thrust than the linear falloff to the 19.05 m/s pitch speed says. Around 50 s means §3's 6–9 m/s
was never this airframe's, and the row changes while the model stays.

**Your measurement:** ______

### 7.3 Full 360° roll at cruise

**Do:** at cruise, level, hold the aileron fully over (low rate, 8 mm) and time one complete
roll, back to wings level. Phone: video it and count the frames from wings-level to wings-level;
hold the stick over for the whole 360°, because stopping the roll when you want it is your job
and not the aeroplane's.

**Model:** **ASUMIDO — provisional, no medido.** A held full-aileron roll from level cruise takes
the model **4.01 s**, measured by integrating the body roll rate `p` to 360°: the airframe's
rotation about its own longitudinal axis, wings level to wings level, which is the turn you time.
That is **89.7 °/s averaged over the whole turn**. The band is **2.8–4.0 s**, which is §3's own
roll-rate target of 90–130 °/s turned into a time (360/130 to 360/90) and not a band drawn around
the model, so the prediction is a **MISS by 0.3 %** — 0.01 s past the 4.00 s edge.

Two instruments were available and they disagree by 22 %, which is information rather than noise.
Integrating the *attitude* — the roll of the relative quaternion's Z-Y-X Euler decomposition —
gives **3.28 s**, and that reading is the wrong one: the same held roll drops the nose 83°, where
the decomposition trades roll for yaw, and at the instant it claims 360° the airframe has rolled
262°. The body rate is what stays a roll angle through the whole manoeuvre.

It is also not a level roll, which is the figure's second caveat and the reason the average sits
where it does. Holding the aileron with the elevator at trim lets the nose down, so the airframe
loses 48 m and accelerates from 13.6 to 28.1 m/s; its rate climbs from **60.9 °/s** at 30° of bank,
to **68 °/s** with the wing vertical, to **139 °/s** by the end of the turn. At cruise the airframe
carries 60.9 °/s, a third below §3's band, and only the dive brings the whole-turn average up to
that band's lower edge.

**The previous 5.7 s (tolerance 5.4–5.9 s) is retired as arithmetic on the small-bank rate — 360°
over the 61–68 °/s the airframe carries before the roll builds speed — and so is the 3.7 s recorded
in §8 note 3, which is this same attitude integration (3.28 s today) and therefore not a
measurement of the turn you time either.**

**Unlocks:** either §3's 90–130 °/s band or A11's aileron authority. A real roll near 4 s means the
band and the model agree, and what changes is nothing in §3; a real roll near 3 s means the model's
`Cl_δa` — A11's 0.4 effectiveness on an 8 mm throw — is too weak and gets recalibrated against your
time; a real roll of 5–6 s means §3's row was the invention, as the retired 5.7 s was, and the
airframe really does carry only 60–70 °/s.

**Your measurement:** ______

### 7.4 Sustained 30° bank turn, watched against the ball

**Do:** hold 30° of bank at cruise for a full circle with the elevator and aileron you need to
keep it there, and look at the ball: centred, or sitting off to one side? Time the circle.
Phone: video the turn and count frames for the 360°; the ball is visible in the same clip. Then
release both sticks in a 30° bank and watch the bank for ten seconds: does it fall back toward
wings level, or does it steepen into a spiral?

**Model:** **ASUMIDO — provisional, no medido.** The turn settles into **1.1° of sideslip**
(tolerance 1.0–3.0°) on a **31.8 m radius** (30–32 m) at 30.6° of bank and 13.32 m/s, where a
coordinated turn at that bank and speed is 30.7 m; a circle takes **about 15 s** against the
**14.5 s** a coordinated one would take. Hands off from 30° of bank it rolls out instead of
deepening: **6.4° of bank after ten seconds** with 3.0 m of height lost, never steeper than the
entry (tolerance 3–12°).

Every target in that paragraph was invented by the author of this document to give the
lateral coefficients something to be calibrated against — none is a measurement of the real
Ranger. The first spiral figure invented for it, 25° of bank after ten seconds, was discarded
when measurement showed it needs `Cl_β ≈ −0.01`: no dihedral effect at all, which is the
opposite of what an earlier note in §8 said about −0.05 being too weak for a high wing. The
band is 3–12° instead, wide on purpose, because the honest criterion is "stable and rolls out",
not a fabricated 25.0.

**Unlocks:** A16's lateral set — `Cn_r`, `Cn_β`, `Cl_β`, `Cn_δr`, `Cl_p` — as one job (task
T6d, now done: `yawDampingPerRad` −0.6 was ten times `cnBetaPerRad` 0.06, and a steady turn could
only balance that ratio with a skid; the set in the parameters file turns at a degree of sideslip
and rolls out of a bank). What your flight decides is the magnitudes. A ball sitting visibly off
to one side, or a bank that steepens on its own, means the invented numbers are wrong and A16's
candidates go back to the bench; a centred ball and a slow roll-out means the set is close and
what is left to fix is the band, not the aircraft.

**Your measurement:** ______

### 7.5 Best glide with the throttle cut

**Do:** climb to a comfortable height, cut the throttle, and hold the elevator where the model
glides best — a little faster than a hang, no hunting — then measure the distance covered over
the ground from the cut to touchdown. Phone: the field's own dimensions, or the distance walked
with GPS afterwards. Do it in still air, and if there is wind, say so: ground distance in wind
is not the glide ratio, and the honest reading needs the calm morning or both directions
averaged.

**Model:** **9.37 : 1** at 8.97 m/s with a 0.95 m/s sink — from 100 m, 937 m of ground. The
speed you hold is worth a lot: hands off at the trim attitude the same airframe glides only
7.48 : 1, so 748 m. Both are the model answering honestly; the difference is the pilot.

**Unlocks:** A5 — `CD0` 0.04 and the Oswald efficiency 0.75 — which is the drag polar every
other row leans on. A close match means the polar is trustworthy and the misses in 7.2 and 7.3
are power-system and control-authority problems, not drag problems. A miss means the polar is
re-derived first, before anything else is touched.

**Your measurement:** ______

### 7.6 Stall, and which wing drops

**Do:** at a safe height, throttle closed, pull the elevator back slowly — not a snap — and
hold until the wing gives up. Note three things: the speed it happens at if you can judge it,
whether the nose falls before or after the wing drops, and **which wing drops**, whether it does
it the same way every time, and how much height the recovery costs. Phone: video it; the wing
drop lasts a frame or two, and the frame count is what tells you which wing went first.

**Model:** the wing reaches `CL_max` at **5.68 m/s** in a full power-off pull (tolerance
5.4–5.9 m/s), below the 7.27 m/s at which the same wing carries the weight in 1 g flight — a
dynamic pull-down, explained in §8 note 2 — and the nose drops about 0.2 s after the wing gives
up. **The model has no asymmetric-stall term: the lift curve is symmetric, so it cannot drop a
wing at all.** Your answer here is not a calibration reading; it is the specification for a term
that does not exist yet.

**Unlocks:** two decisions. The speed settles A4's `CL_max` against §3's stall row. The wing drop
opens a new task of its own — a small roll moment at α past the ceiling, the model of what
happens when one wing keeps flying — and no coefficient in this file can be tuned to reproduce
it, so a "the left wing goes every time" becomes a named task in `odd/tasks/flight-core.md`
rather than a value in a table.

**Your measurement:** ______

### 7.7 Maximum level speed at full throttle

**Do:** full throttle, level, and work the elevator until the model neither climbs nor sinks,
then let the speed build for ten seconds or more and hold that condition. There is no airspeed
indicator on the model, so measure the speed over the ground: fly straight past two marks a
known distance apart (100 m paced or GPS-walked) and time the pass, or video it and count
frames. Fly the run in both directions and average the two times, which removes most of the
wind.

**Model:** **15.70 m/s (56.5 km/h)**, with the elevator 0.137 of full travel forward of centred,
holding altitude to **1.4 cm** and the speed to 0.05 m/s across a 10 s window. Tolerance
15.6–15.8 m/s (56.2–56.9 km/h).

**Unlocks:** A12's 9000 rpm estimate and with it the pitch speed. The model tops out at 82 % of
its 19.05 m/s pitch speed, which is what the 80 % rule of thumb in §4 predicts; at the 17 m/s
target the airframe's drag is 1.98 N and the propeller makes only 1.07 N, so reaching 17 m/s
needs about 10 000 rpm rather than 9 000 (§8 note 5). A measured 17 m/s says the real motor turns
faster than A12 assumes — a tachometer on the bench settles that directly — and a measured
15.5 m/s says the §3 row was the optimistic one. Either way the answer is one number, and it
picks which of the two moves.

**Your measurement:** ______

### 7.8 Takeoff run, rotation, nosewheel authority, and the landing

**Do:** on your strip, three things, and the landing too if the field allows it. Time the run
from the moment you release to the moment the wheels are off — the distance and the time, and the
speed if the video gives it to you, because counting frames is worth 17–33 ms. Note how much
elevator it takes to rotate: whether the 10 mm of the low rate you fly is enough, or whether you
have to go to more. Note whether the nose wheel lifts before the mains. Then taxi slowly, at
walking pace, and work the rudder: how much pedal it takes to correct a metre or two of offset,
and whether the nosewheel turns toward its stop without the airframe resenting it. Land and
measure the other end: the ground roll from touchdown to a full stop, paced or GPS-walked.

**Model:** **ASUMIDO — provisional, no medido.** Full throttle from rest, elevator neutral until
**8.36 m/s** — the bottom of the derived lift-off band — and half elevator held from there: off
the ground in **27.43 m** and **3.18 s** at **13.44 m/s**, nose **3.65°** up, climbing **+1.78 m/s**
five seconds after lift-off with the speed then 10.51 m/s, 2.93 m/s slower than at lift-off. The
nose wheel leaves first, at 13.11 m/s and 24.46 m, 0.33 m/s before the mains. How much of that is
the elevator's is a sweep, not a number: at 0.2 the run is 41.48 m, 4.18 s, off at 14.51 m/s and
2.29°; at 1.0 it is 18.47 m, 2.49 s, off at 12.18 m/s and 5.70°. Hands off, with the elevator
centred, the model takes itself off at 0.9 of throttle or more — **110.11 m in 8.93 s at
15.35 m/s** at 0.9, **74.65 m in 6.38 s at 15.42 m/s** at 1.0, and nothing at 0.5 or 0.8 within
60 s — because the same positive `Cm0` that S9's hands-off level flight needs will not let the
nose sit down once the wing has the speed. The climb five seconds after lift-off has **no band,
and should not have one**: the excess-power identity that explains the climb in §8 is a steady
rate, and this is a transient, so a band there would be invented and would compare nothing.

**La predicción falla su propia banda, y ése es el valor del ítem.** All four bands are derived
from §3 and §4, written in §3 and marked provisional there: lift-off speed **8.36–9.09 m/s**
(1.15–1.25 × the 7.27 m/s stall), ground run **6.08–7.60 m**, time to lift-off **1.30–1.48 s**,
pitch at lift-off **7.41–9.33°**. Measured: **13.44 m/s, which is 1.85 × the stall speed and
48 % above the top of its band**; **27.43 m of run, 3.6 × the top**; **3.18 s**; and **3.65°
against a floor of 7.41°**, so the model leaves the ground 48 % fast and 3.8° flat — on speed,
not on attitude. A miss this large is information rather than a failure: it is the one thing on
the strip the model can be asked to explain, and the explanation is what the strip is for.

**Qué está mal, y localizado.** The thrust chain of §4, evaluated at the speed the model actually
leaves at, predicts **29.13 m** against the **27.43 m** measured — 6 % — so thrust, mass and tyres
are doing their job: it is not A9, not A12 and not the rolling resistance. What is left is the
elevator. Full up holds only **5.70°** of pitch at 12.18 m/s, and the wing reaches only
**CL 0.54–0.70 of 1.3**, so the tail cannot rotate the airframe far enough to leave at a plausible
attitude and the model leaves as soon as the wing can carry it. Two candidates, one measurement:
**A11's elevator authority** — a 0.5 surface effectiveness — or **the 10 mm low-rate throw** the
parameter file turns into 0.167 rad. **That is the question this item asks you, and it has two
answers:** if your Ranger rotates on 10 mm of elevator, the throw is right and A11's effectiveness
is too weak; if it needs visibly more travel to put the nose up, the number to move is the throw
and not the coefficient.

**Aterrizaje y rodadura, contra bandas igual de provisionales.** Best-glide approach at elevator
0.7, throttle closed, flare at 1 m to elevator 0.85, full brakes from touchdown: the approach is
8.9640 m/s with 0.9162 m/s of sink, the flare lasts 1.52 s, and the wheels meet at **0.4446 m/s**
of sink, **8.3425 m/s** and **6.0673°** nose up, stopping in **11.3081 m**. It does not bounce
(max rebound 4.167e-6 m). The same approach flown to the ground with no flare touches at 0.9775 m/s,
8.9805 m/s and 1.3808° and rolls 12.6759 m, so the flare takes the sink to **0.455×** what it would
have been — the flare is doing something, and the number says what. Against the bands — sink
**0–1.0 m/s**, speed **7.27–8.966 m/s**, attitude **6.33 ± 2°** as a cross-check, rollout
**8.89–13.34 m** — all four are inside, and the rollout is 0.98 × the 11.538 m the 6 m/s
contact-level stop scales to by (8.34/6)². On the taxi: full throttle from 3 m/s covers 9.2189 m
in 1.328 s up to 10 m/s, and it stops in 1.5250 m from 3 m/s, **5.9685 m from 6 m/s** — the
contact-level test's own 5.968 m — and 10.3676 m from 8 m/s. With the pedal centred it holds the
centreline to 4.1e-15 m over 8 s at 3 m/s, which is not a steering result but the absence of one:
this model has no thrust asymmetry, no P-factor and no crosswind. Correcting a stated 0.2 m offset
and 3° of heading takes a peak of **0.4785** of pedal at both 3 and 8 m/s, ends 3 µm off and
overshoots 0.208 m and 0.233 m. The tightest nose-wheel turn is **1.5097 m** at 1.5 and 2 m/s,
+0.2 % of the linkage's own `wheelbase / tan(20°) = 1.5067 m`, and it opens once the tyres limit
it: 2.0870 m at 3 m/s and 5.3633 m at 5 m/s, wings within 1° of level throughout.

**Unlocks:** for the takeoff, **A11's elevator authority against the 10 mm low-rate throw** — the
pair above, and your strip timing is what separates them; a miss on the derived bands also moves
§3's nine provisional strip rows, which is the second thing your number buys. For the landing and
the taxi, the **`gear` group** — wheel stations, half-track, tyre friction 0.6, rolling resistance
0.03, the brake's 0.040 N·m per main and the 20° steering stop — every one of them scaled from
photographs and from the Cessna 152 rather than measured, and settled by a tape measure on your
airframe, a plumb line for the CG height, and a timed stop from a known taxi speed.

**Your measurement:** ______

### Reporting back

Send back the eight lines above as you filled them, with the conditions for each: wind and
roughly how still, air temperature, the rate settings, the pack, and whether anything was
changed on the airframe. Those conditions are part of the number, or the number cannot be read.

Every "no" becomes a calibration task with a name in `odd/tasks/flight-core.md` and a row in §8
that is wrong, never an opinion about whether the model "feels" right: 7.1 points at the trim
solve, 7.2 at A12, 7.3 at A11's aileron authority, 7.4 at A16, 7.5 at A5, 7.6 at A4 plus a new
asymmetric-stall term, 7.7 at A12's rpm, 7.8 at A11's elevator authority or the 10 mm low-rate
throw and at the `gear` group behind the landing and the taxi. A "yes" is equally useful — it promotes an estimate in
§5 to a measurement, and the assumption stops being a risk. A blank is honest and worth saying
out loud: it means the item was not flown.

## 8. Measured results — M0 model against the §3 targets

Measured by `tests/scenario/`, in still air, from the trim state — except the strip rows, which
start from rest on the ground. Every number below is produced by a scenario that asserts it, so a
change to the model shows up as a failing test instead of drifting out of the table; where a
number was measured without being asserted, its note says so.

| Metric | Target (§3) | Measured | Verdict |
|---|---|---|---|
| Hands-off level flight, 50 % throttle, still air | 0 m and 0 m/s over 30 s | 0.00000 m, speed constant to the fifth decimal | **met** (S9, `tests/unit/simulation.test.ts`) |
| Climb, full throttle | 6–9 m/s | **1.89 m/s** at 13.47 m/s | **not met** — see note 1 |
| Glide, best glide speed | ratio 9 ± 1.5, sink ~1.0 m/s at ~9 m/s | **9.37 : 1**, sink 0.95 m/s at 8.97 m/s | **met** |
| Glide, hands off at the trim attitude | — | 7.48 : 1 at 13.5 m/s | informational: the airframe's glide is only as good as the speed the pilot holds |
| Stall, power off, full pull | 7.3 m/s ± 0.5 (1 g, derived) | lift ceiling reached at **5.68 m/s** | dynamic pull-down, not a 1 g stall — see note 2 |
| Roll rate at cruise | 90–130 °/s | **60.9 °/s** average to 30° of bank in 0.496 s, **68 °/s** once the wing is vertical, **89.7 °/s** averaged over a whole held roll (**4.01 s**) | **not met** at cruise, 32 % below the lower edge; the whole-turn average touches the edge only because the roll dives — see note 3 |
| Turn radius, 30° bank at cruise | 31 m (30–32, provisional) | **31.8 m** at 30.6° bank and 13.32 m/s, with **1.1° of sideslip** | **conditionally met against a provisional target** — see note 4 |
| Hands-off spiral from 30° of bank at cruise | bank decreases to 3–12° in 10 s and never passes its entry (provisional) | **30.0° → 6.4°** in ten seconds, 3.0 m of height lost, no steepening | **conditionally met against a provisional target** — see note 4 |
| Max level speed | ~17 m/s (61 km/h) | **15.70 m/s** (56.5 km/h) at full throttle, elevator 0.137 forward of centred | **not met**, 8 % below — see note 5 |
| Takeoff: ground run to lift-off | 6.08–7.60 m (provisional) | **27.43 m** in **3.18 s**, off at 13.44 m/s and 3.65° nose up | **not met against a provisional target**, 3.6 × the top — see note 6 |
| Takeoff: speed at lift-off | 8.36–9.09 m/s (provisional) | **13.44 m/s** = 1.85 × the 7.27 m/s stall, 48 % above the band's top | **not met against a provisional target** — see note 6 |
| Takeoff: pitch at lift-off | 7.41–9.33° (provisional) | **3.65°** nose up, below the band: it leaves on speed, not on attitude | **not met against a provisional target**, 3.8° flat — see note 6 |
| Takeoff: climb five seconds after lift-off | none claimed | **+1.78 m/s** at 10.51 m/s, 2.93 m/s slower than at lift-off | informational: the excess-power identity is a steady rate and this is a transient — see note 6 |
| Landing: sink at touchdown | 0–1.0 m/s (provisional) | **0.4446 m/s**, 0.455 × what the same approach sinks with no flare | **met against a provisional target** — see note 6 |
| Landing: speed at touchdown | 7.27–8.966 m/s (provisional) | **8.3425 m/s** | **met against a provisional target** — see note 6 |
| Landing: attitude at touchdown | 6.33 ± 2° (provisional, cross-check) | **6.0673°** nose up | **met**, and it is a cross-check on the sink rather than a target of its own — see note 6 |
| Landing: rollout from touchdown to stop | 8.89–13.34 m (provisional) | **11.3081 m**, 0.98 × the 11.538 m the 6 m/s stop scales to | **met against a provisional target** — see note 6 |
| Rollout: stop from 6 m/s, throttle closed, full brake | 5.968 m — the contact-level test's own number | **5.9685 m**, with 1.5250 m from 3 m/s and 10.3676 m from 8 m/s | informational: the brake limits the stop, not the grip — see note 6 |
| Rollout: centreline with the pedal centred | — | **4.1e-15 m** of drift over 8 s at 3 m/s | informational: no thrust asymmetry, no P-factor and no crosswind in this model — see note 6 |
| Rollout: tightest nose-wheel turn | 1.43–1.58 m (provisional) | **1.5097 m** at 1.5 and 2 m/s, +0.2 % of `wheelbase / tan 20°` = 1.5067 m; 2.0870 m at 3 m/s and 5.3633 m at 5 m/s once the tyres limit it | **met against a provisional target** — see note 6 |
| Grounded replay: ten minutes of taxiing, 150 000 steps | 18 000 ms of CPU — its own budget, not the air case's 3 000 ms | **6 620–7 375 ms** alone, **10 297–10 673 ms** with the suite in the same process | **met**; the air budget would fail this replay by 1.9 × — see note 6 |
| Wing drop in the stall | ask the owner (§7.6) | not modelled | the lift curve is symmetric; there is no asymmetric-stall term |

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

**Note 3 — the model rolls slower than the target band at cruise, and reaches its edge only by
diving.** 60.9 °/s average to 30° of bank in 0.496 s, and 68 °/s with the wing vertical — measured
in the core, and asserted since T12 by the sign-off report, `tools/sign-off/report.test.ts` —
against 90–130 °/s. T6d moved `clBetaPerRad`, `cnBetaPerRad` and `yawDampingPerRad`; it did not
touch `Cl_δa` = 0.166 /rad from the flown 8 mm aileron or `Cl_p` = −0.45. The rate answers to the
whole set rather than to one coefficient: with this lateral set and `clBetaPerRad` returned to
−0.05 the average to 30° measures 64.4 °/s, and the set this file carried before T6d measured
61.5 °/s. Rolling inside the band would still need about 35 % more aileron authority or 35 % less
damping; both are estimates (A11), and the target is an estimate too, so nothing is tuned here
until the owner times a real roll.

The whole turn is the row §7.3 asks the owner to time, and integrating the **body roll rate `p`**
to 360° gives **4.01 s** — 89.7 °/s averaged over the roll (T12). That is the honest instrument:
the attitude quaternion's Z-Y-X Euler roll reads **3.28 s**, 22 % earlier, because the held roll
drops the nose 83° and the decomposition stops being a roll there — at the instant it claims 360°
the airframe has rolled 262°. The 68 °/s is the rate with the wing vertical, not a sustained one:
the roll dives (48 m of height, 13.6 → 28.1 m/s) and the rate climbs to 139 °/s by the end of the
turn, which is the only reason the whole-turn average reaches §3's band at 89.7 °/s. **The 5.7 s
of §7.3 is retired as arithmetic on the small-bank rate — 360° over the 61–68 °/s the airframe
carries before the roll builds speed — and the 3.7 s this note used to print with it is the same
attitude integration that reads 3.28 s today, retired with it for the reason above; neither was
ever a measurement of the turn the owner times.** That gap belongs to A11, not to T6d, and it is
written down rather than smoothed.

**Note 4 — the turn was 30 % wide because it skidded; it is now nearly coordinated, against a
provisional target.** Holding 30.6° of bank at cruise — a pilot holding the bank with the
aileron and the height with the elevator — the aircraft settles into **1.1° of sideslip** on a
**31.8 m radius** at 13.32 m/s, where a coordinated turn at the same bank and speed is 30.7 m:
a 3.8 % skid, not a 30 % one. The set that does it is `cnBetaPerRad` **0.09** (was 0.06),
`yawDampingPerRad` **−0.108** (was −0.6) and `clBetaPerRad` **−0.09** (was −0.05), with
`rollDampingPerRad` −0.45 and `pitchDampingPerRad` −6 untouched; the old ratio of yaw damping to
weathercock stability was ten to one, and a steady turn could only balance it with a large
sideslip. `Cn_δr` and `Cl_δa` are still derived from geometry and did not move. The spiral half
is no longer a claim in prose: `tests/scenario/spiral.test.ts` releases the aircraft from 30° of
bank at cruise and asserts that the bank decreases at every sample, never rises above its entry,
and lands between 3 and 12° after ten seconds; it measures **30.0° → 6.4°** with 3.0 m lost.

The numbers in this note that come from §3 — 31 m, 1.0–3.0° of sideslip and 3–12° of bank — are
**provisional and invented by the author of this document, not measured**, and the calibration
is only as good as they are. The first spiral figure invented for the row was 25° of bank after
ten seconds, and the invention was what was wrong, not the physics: meeting it needs
`Cl_β ≈ −0.01`, i.e. no dihedral effect at all, whereas a high-wing trainer carries something
like −0.05 to −0.12. An earlier version of this note argued that −0.05 was itself too weak for a
high wing; the measurement replaced that argument, and the provisional spiral target now asks
for what a stable aircraft released in a bank actually does.

**Note 5 — the top level speed is the propeller's, not the airframe's.** The scenario holds
full throttle and bisects the elevator on the climb rate — nine halvings, so the level
position is known to 0.0002 of full travel — and then measures the settled state: **15.70 m/s**
with the height held to **1.4 cm across a ten-second window** and the speed to 0.0001 m/s. It
asserts the same identity note 1 uses instead of the number alone. There the motor makes 1.75 N,
the thrust along the path is `T cos α = 1.7485 N` at α = 0.37°, and the drag is `1.7491 N`: the
two agree to **6 × 10⁻⁴ N**, four hundredths of a percent, and `L + T sin α = 10.6892 N` is the
weight to the fifth digit. The number cannot be an artefact of the sweep, because every other
elevator either climbs or sinks — 0.05 more back pressure climbs 0.86 m/s, 0.05 less sinks
1.15 m/s.

The gap to ~17 m/s is arithmetic, not a missing effect. The measured speed is **82 % of the
19.05 m/s pitch speed**, which is precisely what §4's rule of thumb ("roughly 80 % of pitch
speed in level flight") describes — and 0.80 × 19.05 is 15.2 m/s, so §4's own arithmetic
underwrites 15–16 m/s and the 16–18 m/s it rounds up to is where the §3 row came from. At the
target the chain is short: at 17 m/s the wing carries the weight at `CL` 0.238, `q·S 45.0 N`,
`CD 0.0441`, so the drag is **1.98 N**, while the propeller at 17 m/s makes
`9.94 × (1 − 17/19.05) = 1.07 N` — **54 % of the drag, 0.91 N short**. Holding 17 m/s level
would need the thrust to unload to zero at 21.2 m/s instead of 19.05, which is **10 030 static
rpm** at the published 0.127 m pitch, **11 % above A12's 9 000**.

So the two candidates are A12's rpm estimate and §3's row, and one tachometer settles it: at a
measured 9 000 rpm the row is the optimistic one and 17 m/s becomes ~15.5; at ~10 000 rpm the
propeller model is what has to move and the row is reachable. The owner's straight-line speed
in 7.7 separates the same two without a bench. Nothing is tuned in the meantime — the airframe
is the airframe, and the elevator sweep that finds the level condition is not allowed to also
pick the answer.

**Note 6 — the takeoff misses its own derived band, and the strip localises the fault in one
place instead of many.** The three strip scenarios fly the sticks a pilot flies: full throttle
from rest with the elevator neutral until 8.36 m/s and half elevator held from there; a best-glide
approach at elevator 0.7 with the throttle closed, flaring at 1 m to 0.85 and braking fully from
touchdown; a taxi at 3 m/s. Every band is derived from what §3 and §4 already state and is marked
provisional in §3 — §3 had no strip row before this measurement, so the owner's §7.8 reading is
what replaces them.

The takeoff is the miss, and its shape is what points at the cause. Ground run **27.43 m** against
a derived 6.08–7.60 m, **3.6 × the top**; lift-off at **13.44 m/s**, which is **1.85 × the
7.27 m/s stall speed and 48 % above a band built from 1.15–1.25 × stall**; time to lift-off
**3.18 s** against 1.30–1.48 s; pitch at lift-off **3.65°** against a floor of 7.41°, **3.8° flat**.
So the airframe leaves on speed and not on attitude: it runs until the wing can carry it and then
goes, which is what the pitch figure and the run figure say together.

The thrust chain is not the problem, and that is why this note can name the elevator instead of
shrugging. Evaluating §4's static thrust unloading linearly to zero at the 19.05 m/s pitch speed,
against the 1.090 kg mass, the gear's **0.321 N** of rolling resistance and the airframe's drag at
α = 0, **predicts 29.13 m at the 13.44 m/s the model actually leaves at — 6 % from the 27.43 m
measured.** Thrust, mass and tyres are doing their job. What cannot do its job is the tail: full
up holds only **5.70°** of pitch at 12.18 m/s, and the whole sweep says so — 0.2 gives 41.48 m,
4.18 s, 14.51 m/s, 2.29°; 1.0 gives 18.47 m, 2.49 s, 12.18 m/s, 5.70° — and at that attitude the
wing reaches only **CL 0.54–0.70 of 1.3**. Two candidates follow, and only the owner's stopwatch
separates them: **A11's elevator authority** (0.5 surface effectiveness, from which `Cm_δe` is
derived) or **the 10 mm low-rate throw** the parameter file turns into 0.167 rad. If the real
Ranger rotates on 10 mm, the throw stands and A11's effectiveness is too weak; if it needs
visibly more travel, the throw is the wrong number. Nothing is tuned in the meantime, and the
nose wheel lifting 0.33 m/s before the mains does not change the reading: the model rotates
late, not unevenly.

Hands off, the elevator is not neutral, and the strip shows it. At 0.9 and 1.0 of throttle the
model takes itself off with the elevator centred — **110.11 m in 8.93 s at 15.35 m/s** and
**74.65 m in 6.38 s at 15.42 m/s** — and at 0.5 or 0.8 it does not leave within 60 s. That is the
same positive `Cm0` S9 requires for hands-off level flight, seen from the ground, and it is
recorded rather than filed down: an airframe that will not fly hands-off level needs a different
`Cm0`, and one that does will rotate itself once the wing has the speed. The climb five seconds
after lift-off is measured at **+1.78 m/s** with the speed then 10.51 m/s and carries **no band on
purpose** — the `(T − D)·V / W` identity of note 1 is a steady rate, this is a transient, and a
band drawn around it would be invented and would compare nothing.

The landing meets its provisional bands without flattering them, and the comparisons carry the
weight. Approach 8.9640 m/s at 0.9162 m/s of sink, 1.52 s of flare, touchdown at **0.4446 m/s**,
**8.3425 m/s** and **6.0673°** nose up, stopping in **11.3081 m**; maximum rebound 4.167e-6 m, so
there is no bounce to hide behind. The same approach flown to the ground with no flare touches at
0.9775 m/s, 8.9805 m/s and 1.3808° and rolls 12.6759 m: the flare takes the sink to **0.455×**
what it would have been. The rollout is **0.98 ×** the 11.538 m the 6 m/s contact-level stop
scales to by (8.34/6)², and the stop from 6 m/s measures **5.9685 m** — the contact-level test's
own 5.968 m to the millimetre. Two independent scenarios agreeing on the brake is stronger than
either asserting it. From 3 m/s it stops in 1.5250 m and from 8 m/s in 10.3676 m, and the brake
(0.040 N·m per main) is what limits the stop rather than the grip, which is what the numbers
say.

The taxi is where the model is honest about what it does not have. Full throttle from 3 m/s
reaches 10 m/s in **9.2189 m and 1.328 s**. With the pedal centred the aircraft holds the
centreline to **4.1e-15 m** over 8 s, which is not a steering result but the absence of one:
**this model has no thrust asymmetry, no P-factor and no crosswind**, so nothing pushes it off
the line and the owner's taxi will not be this tidy. Correcting a stated 0.2 m offset and 3° of
heading entry takes a peak of **0.4785** of pedal at both 3 and 8 m/s, ends **3 µm** off with
overshoots of 0.208 m and 0.233 m. The tightest nose-wheel turn is **1.5097 m** at 1.5 and 2 m/s,
**+0.2 %** of the linkage's own `wheelbase / tan 20° = 1.5067 m` — the kinematic limit, reached
because at those speeds the tyres still have grip — and it opens to **2.0870 m at 3 m/s** and
**5.3633 m at 5 m/s** once the tyres, not the linkage, are what limits the turn. The wings stay
within 1° of level throughout.

Last, the cost, because ten minutes spent on the wheels is a different budget from ten minutes in
the air: **150 000 steps over 2 243 m** cost **6 620–7 375 ms** of CPU alone and **10 297–10 673 ms**
with the rest of the suite in the same process, against a stated **18 000 ms** of its own. The air
budget's 3 000 ms would fail that replay by **1.9 ×**, which is why the grounded case states a
budget instead of inheriting one. This is **R3-002** of the T6c slice-1 review, closed.

Sources: FMS 1220mm Ranger V2 manual (MAN-G0275) · FMS product page · hobbyzone /
hobbiesdirect / wheelspin spec sheets · Cessna 152 spec sheets (AOPA, Wikipedia,
flugzeuginfo).
