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
| Zero-lift pitching moment | Cm0 = −(wing + slipstream·tail)·α_trim − the thrust line's moment, at the trim angle | **+0.02759** (nose-up), the term that lets the airframe trim at a positive α. It was **+0.01963** while the solve left the motor out; with the propeller's slipstream stiffening the tail and the thrust line 0.02 m above the CG pushing the nose down, the same trimmed angle needs the extra 0.008 (T13). The trim point below did not move with it |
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
| Aterrizaje: actitud en el toque | **5.49 ± 2°** | ASUMIDO — provisional, no medido: la curva de sustentación a la velocidad del toque, como comprobación cruzada del hundimiento y no como objetivo propio. Lo reemplaza §7.8 |
| Aterrizaje: calle de frenada | **9.65–14.48 m** | ASUMIDO — provisional, no medido: la parada del freno del grupo `gear` desde 6 m/s llevada a la velocidad del toque por (8.72/6)², ±20 %. Lo reemplaza §7.8 |
| Rodadura en pista: radio mínimo de giro de la rueda de nariz | **0.37–0.41 m** | ASUMIDO — provisional, no medido: batalla / tan(20°) de la geometría del tren (0.143 / tan 20° = 0.3918 m), ±5 % — el límite del varillaje, no una medición del avión; con las ruedas principales a 0.023 m detrás del CG los neumáticos llegan a su límite antes que el varillaje, así que el radio medido (0.6234 m) queda por encima de la banda (MISS). Lo reemplaza §7.8 |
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
| A11 | Tail lift slope 3.5/rad, downwash reduction 0.6, surface effectiveness (elevator **0.70**, aileron 0.57, rudder 0.45), aileron moment arm 0.35 of the semi-span, CY_beta −0.35 | Estimates, not measured. Aileron raised from 0.40 to 0.57 against the owner's approximate 3 s full roll from level cruise (see §7.3). **Elevator raised from the textbook 0.5 to 0.70 (T4), and this one is fitted, not measured:** it is the smallest value at which the owner's three inverted-flight observations hold with the shipped 10 mm throw — inverted level flight on a partial push (the demand falls from 113 % of the throw to 80 %), the outside loop closing from inverted level flight in 8.02 s, and a tighter inside loop (4.14 s and 14.58 m with `T`+`Down`, from 5.78 s and 18.35 m). The closure threshold measured by bisection is 0.6979, so 0.70 is the smallest value the file can carry at two decimals. Nothing else was touched to get there: no throw, no thrust, no trim, no other aircraft. Pitch stiffness and the three control powers are **derived** from them plus the tail and wing geometry. Settled by a flight-test identification pass: a pull test and a roll/yaw rate measurement |
| A12 | Static full-throttle rpm 9000, for a 3S outrunner turning the published 10×5 prop. Gives a pitch speed of 0.127 m × 150 rev/s = 19.05 m/s, so thrust falls to nothing at 19 m/s and the model's top level speed lands near 16 m/s | Estimated, not measured. The falloff is **derived** as `1 / pitch speed`; the old hand-written 0.35 put that zero at 2.86 m/s, below the airframe's own stall speed, which left the model unable to hold level flight at any speed. Settled by a tachometer reading on the bench |
| A13 | Aerodynamic centre at **0.25 of the mean chord** from the leading edge (the classic quarter chord) — `derivatives.aerodynamicCentreFraction` | Estimated, not published. The CG (24–29 % MAC) measured against it sets the wing's own share of pitch stiffness, `CL_α (h − h_ac) = +0.064 / rad`: the CG sits behind the aerodynamic centre, so the wing alone is destabilising and the tail is what makes the aircraft stable. It also sets the static margin, so a wrong h_ac moves the static margin, not just the total stiffness. **Unsettled until measured**: settled by a wind-tunnel or flight-test identification pass that separates the wing's pitch moment from the tail's |
| A14 | Cruise throttle at **0.5** — `thrust.cruiseThrottleFraction`, the lever position the trim solve balances thrust against drag at | Owner-reported requirement, not a measured detent: "at 50 % of the throttle the Ranger flies completely level, neither climbing nor sinking" (S9), still air, no trim. Settled by marking the lever position on the real transmitter at which the owner's Ranger holds height hands-off, and comparing against the trim speed of §2 |
| A15 | Thrust line — the model used to run it **through the CG**, so thrust added **no** pitch moment. **Corrected by T13**: the thrust now acts at the motor point mass's own station, `0.02 m` above the CG, so it supplies a nose-down `T × 0.02 m` — 0.12 N·m at 7.3 m/s in the takeoff run — and the propeller's slipstream now raises the tailplane's dynamic pressure as well. Both terms vanish **exactly** at closed throttle (`tailSlipstreamFactor` returns 1, the thrust moment is the zero vector), and `Cm0` moved **0.01963 → 0.02759** so that S9's hands-off level flight still holds with the powerplant's moments in the balance. That `Cm0` move is why the power-off trim sits at 2.19° of attitude instead of 1.56°, and why the glide and the whole strip moved with it | Not measured. The immersion fraction is derived, not measured: the contracted tube against the tailplane's span gives **0.52** of the tail in the jet, and nothing in the data file is a number. Settled by a power-off pitch-up measurement that separates the airframe's own moment from the thrust contribution, by re-trimming the model at 0 % and 100 % throttle and comparing the angle, and by a static pull test that fixes the induced velocity directly |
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

**Model:** **1.48 m/s at 14.03 m/s**, which is **100 m in 67.6 s**. §8 shows no power system in
this data set can do six metres a second, and this one does not: the row is a **MISS** against the
51–54 s window it printed before T13, which was a tolerance around the model's own earlier reading
of 52.9 s and not a measurement of anything. What moved it is the propeller and not the test: the
slipstream over the tailplane raises its dynamic pressure, a stiffer tail stiffens the pitch axis,
so the climb now trims at **1.21° of attitude instead of 1.56°**, carries the weight at a smaller
lift coefficient and therefore has to fly faster — **14.03 m/s where it used to settle at 13.47**
— where the linear thrust unloading leaves it less excess thrust. A blown tail is a stiffer tail,
and a stiffer tail trims faster.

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

**Model: provisional, not measured on the real airframe.** A held full-aileron roll from
level cruise takes **3.012 s** by integrating the body roll rate `p` to 360°, which is
**119.5 °/s averaged over the turn** and inside §3's **2.8–4.0 s** provisional band. It was
**4.032 s** before the aileron calibration. The target for that calibration is the owner's own
**«unos 3 segundos»** for a full roll at full aileron from level: an approximate count, not a
stopwatch measurement. Aileron effectiveness 0.57 is the value whose measured roll is nearest
**3.0 s** on the hundredth (0.56 gives 3.056 s, 0.57 gives 3.012 s and 0.58 gives 2.968 s); it is not a fitted
coefficient, and its precision is no better than the owner's count. This is a full turn about
the body axis, not necessarily a wings-level exit.

The initial response is now **0.348 s** to 30° of bank, and **90.33 °/s** averaged over the
preceding 0.1 s (was **0.496 s** and **60.90 °/s**), which reaches the bottom of §3's 90–130 °/s
band at cruise. The roll is still not level: with no pitch correction it loses **30.77 m** (was
**47.97 m**) and accelerates from **13.56 to 24.73 m/s**. The owner's **«Baja bastante si no
corrijo»** — it descends noticeably without correction — is consistent with that and is left in
the model rather than smoothed away. See §8 note 3 for why Euler attitude is not used to time it.

**Owner comparison:** Time the real roll again and note entry speed, height loss and any elevator
input. The band and the aileron value are provisional estimates around an approximate count, not
real-aircraft measurements.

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

**Model:** **9.31 : 1** at 9.23 m/s with a 0.99 m/s sink — from 100 m, 931 m of ground. The
speed you hold is worth a lot: hands off at the power-off trim attitude the same airframe glides
only **7.97 : 1**, so 797 m. Both are the model answering honestly; the difference is the pilot.
Both numbers moved with the powerplant in T13, and for the reason worth knowing: `Cm0` grew from
0.01963 to 0.02759 so that S9's hands-off level flight at half throttle still balances with the
slipstream's and the thrust line's moments in it, and with the motor off that same `Cm0` sits the
airframe at **2.19° of attitude instead of 1.56°**. The hands-off glide improved from 7.48 : 1 for
it, because it now flies closer to the angle a glide wants; the held best glide did not move with `Cm0` either — 9.37 → 9.36 : 1, at 8.97 → 9.07 m/s —
because at that elevator position the wing is doing the same work. T4 then moved the *elevator
position* it is held at: 0.6 → 0.40 of travel, because the same stick now carries more moment, and
the ratio went 9.36 → 9.31 : 1 at 9.07 → 9.23 m/s. That is the solved position moving, not the
polar. With the throttle closed the propeller's terms are exactly zero, so what
moved is the trim the airframe is calibrated to, not a term leaking into the glide.

**Unlocks:** A5 — `CD0` 0.04 and the Oswald efficiency 0.75 — which is the drag polar every
other row leans on. A close match means the polar is trustworthy and the climb miss in 7.2 and the low initial roll rate in 7.3
are power-system and control-authority problems, not drag problems. A miss means the polar is
re-derived first, before anything else is touched.

**Your measurement:** ______

### 7.6 Stall, and which wing drops

**Do:** at a safe height, throttle closed, pull the elevator back slowly — not a snap — and
hold until the wing gives up. Note three things: the speed it happens at if you can judge it,
whether the nose falls before or after the wing drops, and **which wing drops**, whether it does
it the same way every time, and how much height the recovery costs. Phone: video it; the wing
drop lasts a frame or two, and the frame count is what tells you which wing went first.

**Model:** the wing reaches `CL_max` at **6.27 m/s** in a full power-off pull, below the 7.27 m/s
at which the same wing carries the weight in 1 g flight — a dynamic pull-down, explained in §8
note 2 — and it is 0.37 m/s above the 5.4–5.9 m/s window this row was checked against, so the
sign-off row is a MISS: the pull reaches the ceiling faster with T4's elevator authority (it was
5.71 m/s at the textbook 0.5). The nose does not drop a fifth of a second after the wing gives up
any more either — it keeps rotating to 66.6° of pitch and comes down a second later. **The model has no asymmetric-stall term: the lift curve is symmetric, so it cannot drop a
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

**Model:** **15.70 m/s (56.5 km/h)**, with the elevator 0.103 of full travel forward of centred,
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
the ground in **9.23 m** and **1.656 s** at **9.76 m/s**, nose **6.65°** up, climbing **+2.51 m/s**
five seconds after lift-off. It was 12.88 m, 2.008 s, 10.91 m/s, 4.48° and +2.41 m/s while the
mains were the photograph-scaled 0.094 m behind the CG: the factory lateral reference's **0.023 m**
moved the static split from 43.9 % on the nose to **16.1 %**, and with the mains almost under the CG
the elevator only has to unload a nose wheel carrying 1.72 N. That is what halved the run — the gear
stations, not a recalibration. **T4's elevator calibration then took the other 28 %:** A11's
surface effectiveness went from the textbook 0.5 to the fitted 0.70 (outer loop, inversion, see
§7.3's neighbour note below), so the same fixed half stick carries 40 % more pitch moment and
rotates the airframe earlier. The nose wheel leaves first, at **8.60 m/s**, 1.16 m/s before the
mains, with **6.46 m** of the run behind it: the airframe then covers **2.77 m** rotating onto its
main wheels before it is off — rotation-to-lift-off distance, which is lift-off distance minus
nose-up distance and adds no band of its own. How much of that is the elevator's is a sweep, not a
number: the run shortens, the lift-off speed drops and the attitude steepens with stick in, and with
the elevator fully back the nose wheel unloads at **8.50 m/s** — the bottom of the 8.5–9 m/s at
which a trainer rotates, where the 0.094 m arm left it at 10.43 m/s — and the airframe follows at
**9.06 m/s**, inside the derived 1.15–1.25 × band at its top edge. Hands off, with the elevator
centred, the model takes itself off from 0.8 of throttle upward (48.99 m, 41.96 m and 37.04 m at
0.8, 0.9 and 1, all at 14.0–14.3 m/s) and will not leave at half within 60 s, because the same
positive `Cm0` that S9's hands-off level flight needs will not let the nose sit down once the wing
has the speed. The climb five seconds after lift-off has **no band, and should not have one**: the
excess-power identity that explains the climb in §8 is a steady rate, and this is a transient, so a
band there would be invented and would compare nothing.

**La predicción falla su propia banda, y ése es el valor del ítem.** All four bands are derived
from §3 and §4, written in §3 and marked provisional there: lift-off speed **8.36–9.09 m/s**
(1.15–1.25 × the 7.27 m/s stall), ground run **6.08–7.60 m**, time to lift-off **1.30–1.48 s**,
pitch at lift-off **7.41–9.33°**. Measured: **9.76 m/s, which is 1.34 × the stall speed and 7 %
above the top of its band** (it was 1.50 × and 20 % before T4); **9.23 m of run, 1.21 × the top**
(1.7 × before); **1.656 s**; and **6.65° against a floor of 7.41°**, so the pilot's half-stick
takeoff still leaves the ground 0.8° flat — on speed, not on attitude. (Full stick now
*over-rotates* past the band: 10.63°, above its 9.33° top, where it used to land inside at 9.03°.)
Your own reading of this row
is what the model is furthest from: your Ranger is off in about **3 m** at full power (note 7), and
9.23 m is roughly **3 ×** that. A miss this large is information rather than a failure: it is the
one thing on the strip the model can be asked to explain, and the explanation is what the strip is
for.

**Qué está mal, y localizado.** The thrust chain of §4, evaluated at the speed the model actually
leaves at, still predicts the measured run to **0.8 %** — 9.30 m derived at 9.76 m/s against 9.23 m
measured — so thrust, mass and tyres are doing their job: it is not A9, not A12 and not the rolling
resistance. What is late is the rotation, and the gear's own numbers say by how much: the nose wheel
carries **1.72 N** at the 0.12 m arm in front of the CG, so its nose-down moment is **0.206 N·m**, and
the stick reaches that moment at **8.50 m/s** — which is why full back stick unloads the nose there
and half stick waits until 9.76 m/s. At **7.3 m/s**, where a Ranger of this size leaves the ground,
the stick is still short of that balance. The slipstream (T13) is what makes any of this reachable at
all: the contracted tube is **0.52** of the tailplane's span where it meets it, so half a tail sits in
the jet, and the same jet that multiplies the elevator's moment multiplies the tail's own stiffness.
The **8.5–9 m/s** at which the diagnosis expected the nose wheel to unload would need **0.63–0.84** of
the tailplane immersed; the disc against the span gives 0.52. That is why the unload lands on the
band's bottom rather than inside it, and why the half-stick takeoff still leaves above the band's top.

**Tres candidatos, en el orden en que los separa tu cronómetro.** **First, A11's elevator
authority** — a 0.5 surface effectiveness, from which `Cm_δe` is derived: if your Ranger rotates on
the 10 mm of elevator you fly, the throw is right and this coefficient is too weak. **T4 has now
moved it to 0.70**, on the inverted-flight evidence rather than on your strip timing, and the
half-stick takeoff came from 1.50 × to 1.34 × the stall speed with it: if your runway run still
looks long, the number that moves next is the blown wing. **Second,
whether the published 10 mm of low rate is really what you fly** — the parameter file turns it into
0.167 rad, and if your rotation needs visibly more travel, the number to move is the throw and not
the coefficient. **Third, the blown wing this model does not have** — the same propeller that
stiffens the tail throws its jet over the wing on a model of this size, and a wing carrying extra
dynamic pressure climbs out of a shorter run than this airframe can. The first two are A11; the
third is a term that does not exist yet and would be its own task, not a coefficient in a table.

**Aterrizaje y rodadura, contra bandas igual de provisionales.** Best-glide approach at its own
best-glide elevator (0.40 of travel, solved by the sweep: it was 0.6 at the textbook elevator
because the same stick now trims a slower glide), throttle closed, **flare solved the same way** —
the stick that leaves the wheels with the least sink, **0.50** — and full brakes from touchdown: the
wheels meet at **0.43 m/s** of sink, **8.72 m/s** and **5.47°** nose up, and the aircraft stops in
**12.83 m**. The flare used to be a fixed **0.85**, chosen by hand, and with the fitted elevator
that input over-rotates and sinks **2.212 m/s**, twice the 1.0 m/s limit: it is a stick position in a
scenario, not a property of the airframe, so it is solved per airframe now instead of frozen. The
solved flare is better than the old one — 0.43 m/s against 0.61 — and the limit was not touched.
Against the bands — sink **0–1.0 m/s**, speed **7.27–9.245 m/s**, attitude **5.49 ± 2°** as a
cross-check, rollout **9.65–14.48 m** — all four are inside, and the rollout is the same brake that
stops the airframe in **5.9685 m from 6 m/s** on the contact-level test, taken to the speed at which
it touches down (12.83 m against 12.60 m scaled, 1.8 %). It does not bounce. On
the taxi: full throttle from 3 m/s covers 9.22 m
in 1.33 s up to 10 m/s, and it stops in 1.5250 m from 3 m/s, **5.9685 m from 6 m/s** — the
contact-level test's own 5.968 m — and 10.4992 m from 8 m/s. With the pedal centred it holds the
centreline to 0.10 mm over 8 s at 3 m/s and 0.37 mm at 8 m/s, which is not a steering result but the
absence of one: this model has no thrust asymmetry, no P-factor and no crosswind, and what is left is
the contact solve's own creep over the 0.143 m wheelbase. Correcting a stated 0.2 m offset and 3° of
heading takes a peak of **0.4785** of pedal at both 3 and 8 m/s, ends 0.02 mm off at taxi speed and
0.42 mm at 8 m/s, and overshoots 0.217 m and 0.253 m. The tightest nose-wheel turn is **0.6234 m** at
1.5 m/s — 1.59 × the linkage's own `wheelbase / tan(20°) = 0.3918 m`, because the nose wheel carries
16.1 % of the weight and its lateral grip runs out before the linkage reaches its stop — and it opens
once the tyres are the limit: 1.9899 m at 3 m/s and 5.0733 m at 5 m/s, wings within 1° of level
throughout. With the brakes on and the pedal on the stop at walking pace the airframe does go over —
the owner's own ruling, `odd/tasks/airframe-fidelity.md` L20 — and that is a consequence of the same
two stations: braking puts the load on the 0.12 m nose arm, and a hard pedal then rolls it over the
outer main in 2.20 s at 1.5 m/s, where 0.2 of pedal never leaves 0.00° of roll in eight seconds.

**Un alto completo en el pasto era un lanzamiento, y el alto no era un alto.** El dueño, verbatim:
"hay un bug nuevo en el que si te detienes completamente en el pasto, y vuelves a avanzar despacio, el
avión sale disparado por los aires." Within the model there is one surface, so the grass is the strip
and what the report pins is the sequence. Flown as he flew it — a slow taxi turn onto the grass at
0.273 throttle and -0.572 of pedal for 2.08 s, full brakes to a stop for 1.2 s, then 0.191 of throttle
with the feet off — the airframe left the ground: **16.7 m/s of climb, past 90° of pitch and 9.5 m of
CG height in 2.8 s**, from a standstill, and `NaN` with the throttle at 0.3 instead of 0.191.
The mechanism is a contact-solver fiction, not a tuning error. Three coplanar contacts cannot put an
airframe on a plane exactly, so the solve repairs nine nanometres of height residue through the normal
rate (`4.1e-9 / 0.004 = 1.03e-6 m/s`); because the two mains straddle the plane in opposite directions
that repair is a **rocking** — measured on the step after the stop, roll rate -7.27e-6 rad/s with the CG
carrying (1.0e-7, -9.65e-7, -8.5e-8) m/s — and nothing in the friction damps it, because all three
contact points are at rest to their own 2.2e-9 m/s. The aerodynamic moment then read that 1 µm/s
airspeed as **40.0 degrees of attack and -82.2 of sideslip** and the propeller's slipstream term turned
it into **8.60 N·m**, out of a flow the jet delivers 3.2 Pa of. Fixed where it was made, in the contact
solver: a tyre's friction is static below its cap, so a contact set whose three points are all inside
**10 µm/s** (`REST_SPEED_M`, `src/core/ground.ts`) is held exactly still — zero velocity, zero rates,
the same zero an untouched trajectory has — and the aerodynamic guard at zero airspeed then applies.
The stopped airframe is now at rest to the last digit (0, 0, 0), and the same gentle throttle takes it
along the grass to **3.499 m/s in 2.8 s with 9.7e-8 m/s of climb and 0.00° of pitch**. **No §7.8 number
moved**: the takeoff run and rotation, the landing, the 1.5250 / 5.9685 / 10.4992 m stops, the 0.10 mm
and 0.37 mm of centreline drift and the 2.20 s tip-over are the figures above unchanged, because the
rule only touches a contact set already inside ten micrometres per second. What changed is the resting
measurement the sweep study quotes: a ten-second rest now drifts **exactly 0** from twenty sweeps up,
where it used to drift 9.20e-12 m at twenty and 1.97e-16 m at thirty, and below twenty sweeps the
unconverged residual is larger than the resting resolution and creeps **2.97e-4 m** in ten seconds.

**Unlocks:** for the takeoff, the **blown wing A11's elevator authority cannot fix** — T4 already
spent that coefficient on the inverted-flight evidence, and the strip timing you send is what says
whether the remaining gap is the wing or the 10 mm low-rate throw; a miss on the derived bands also
moves §3's nine provisional strip rows, which is the second
thing your number buys. For the landing and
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
asymmetric-stall term, 7.7 at A12's rpm, 7.8 at A11's elevator authority, at the 10 mm low-rate
throw or at the blown wing the model does not have, and at the `gear` group behind the landing and
the taxi. A "yes" is equally useful — it promotes an estimate in
§5 to a measurement, and the assumption stops being a risk. A blank is honest and worth saying
out loud: it means the item was not flown.

### Ranger aerobatics: viewer keyboard diagnosis (S1–S3)

`tests/scenario/ranger-aerobatics.test.ts` drives `Pilot` and `AppFlight` in still air at 250 Hz.
Start at the Ranger's hands-off 50% trim, **13.56 m/s**, zero vertical velocity, at 400 m in the
harness for ground clearance only. No dive, speed-up run, animation or prescribed attitude.
`Down` (pull) and `Right` (roll) reach **+1**, identical to the corresponding absolute full stick.
This is the flown **10 mm elevator (9.59°)** and **8 mm aileron (8.36°)**, using the current chord
estimates. Key release centres the channel without a device. No extra surface travel is called for.

| Run | Loop from level: hold `Down` and start holding `W` at the pull | Roll from level: hold `Right`, leave power at 50% |
|---|---|---|
| Original A11: elevator 0.50, aileron 0.40 | `W` starts at 55.4% on the first integrated step; full power in 0.45 s. No closure in 10 s; path climbs through at most 78.3°. Highest point +32.99 m at 4.81 m/s after the failed attempt. | 30° bank in 0.496 s, 60.5°/s body rate there; integrated 360° of body roll in 4.032 s, with 47.97 m of height loss. |
| Rejected trial A11: elevator 0.60, aileron 0.60; same inputs | Path closes in 4.768 s; 16.03 m vertical extent, 5.12 m/s at the top, exit 0.71 m below entry. | 30° bank in 0.332 s at 93.9°/s; body roll in 2.888 s, with 28.69 m of height loss. |
| A11 at 0.57 aileron, elevator still 0.50; same inputs | Unchanged from original; S2 remained open. | 30° bank in 0.348 s at 88.79°/s; body roll in 3.012 s, with 30.77 m of height loss. |
| **Shipped A11 from T4: elevator 0.70, aileron 0.57; same inputs** | **Closes in 4.192 s**; **14.54 m** vertical extent, **5.81 m/s** at the top, exit **1.02 m** below entry. The loop is 27 % quicker and 56 % shorter than the attempt that never closed, and S2 stops being open. | Unchanged from the 0.57 row, because the aileron did not move: 30° bank in 0.348 s at 88.79°/s, body roll in 3.012 s, 30.77 m of height loss. |

Vertical extent is maximum minus minimum height during the observation, not a circular diameter or
an estimate for the real airplane. Roll time integrates the body rate; it is not a level axial
roll or a promise that the wings return exactly to level when the integral reaches 360°.

Throttle timing still matters as well as pitch authority, though it no longer decides whether the
loop closes: ten discrete `W` presses applied at the pull before the first physics step, instead of
a normal held-key ramp, close it in **4.136 s** with **14.58 m** of vertical extent and **5.98 m/s**
at the top; the held key's 0.45 s ramp costs **65 ms** and 4.2 % of the speed at the top. The
instant-command figure is a diagnostic, not an instruction to tap ten keys in one browser frame.

**Roll only; leave pitch open.** The first pass moved aileron effectiveness 0.40 → 0.41, which
took the model from **4.032 to 3.948 s** and out of the `MISS`, but the owner flew it and could
not tell it apart from the original — 3.95 s is not «unos 3 segundos». The second pass picks the
value whose shipped roll is nearest **3.0 s**: 0.55 gives **3.100 s**, 0.56 gives **3.056 s**,
0.57 gives **3.012 s**, 0.58 gives **2.968 s** and 0.60 gives **2.888 s**, so **0.57** is the
nearest hundredth and is the value installed. It is a
42.5 % increase in `Cl_δa` at the same 8 mm throw, chosen against an approximate owner count and
not a measurement. Keyboard authority, measured throws, `Cl_p` and damping are unchanged.

**Pitch was left open in that pass, and T4 closed it on inverted-flight evidence instead.** The
rejected 0.60 global gain then moved half-stick takeoff from 12.88 to 10.71 m, power-off dynamic
stall entry from 5.71 to 5.91 m/s, and the unchanged flare recipe from **0.61 to 1.46 m/s** of
touchdown sink (limit 1.0). At 0.51 the loop closed in 5.884 s with just 3.21 m/s at the top, the
landing sank 0.666 m/s and the half-stick nose-up station moved from 6.98 to 6.91 m. The reason
neither was installed then is that a fixed open-loop flare input cannot absorb more pitch
authority by itself: it over-rotates and the wheels meet the strip harder. **That is the input
that was wrong, not the authority.** T4 solves the flare for the airframe (least sink) and
installs 0.70, which is what the inverted-flight reproduction needs; the landing meets its 1.0 m/s
limit at 0.43 m/s with a 0.50 flare, and the takeoff, stall and glide rows move with it — see
§7.8 and note 6.

### Ranger inverted flight and the outside loop (S4)

`tests/scenario/inverted-flight.test.ts` is the reproduction, and since T4 it asserts the three
things the owner says his Ranger does: «si es capaz de volar invertido sin problema, incluso puede
hacer un loop invertido», «Bastante, pero se mantiene» for the push that holds height inverted, and
«Desde invertido, empujando» for the outside loop. Everything flies through `Pilot` → `AppFlight`
at 250 Hz in still air from the hands-off 50 % trim, exactly as the loop section above does.

| Reading | Textbook A11 (elevator 0.50) | Shipped (elevator 0.70) |
|---|---|---|
| Push that holds inverted level flight at 13.56 m/s | **113 % of the low-rate throw** at full throttle, 114 % at cruise — past the stop, so it cannot hold it | **80.4 %** at full throttle and **81.6 %** at cruise: a big push with a fifth of the throw still in hand |
| Held at the elevator stop, at 13.56 m/s | settles at −6.87°, CL **−0.290** against the −0.374 the height needs: sinks | settles at −10.29°, CL **−0.558**: climbs, and stops at 75 % of the −13.75° negative stall |
| Sustained inverted level flight, cruise throttle | impossible | **holds it on 0.80 of the push**: 0.05 m/s of mean climb over 20 s, alpha −8.06°, CL −0.383 against −0.377 needed. 0.70 of the push sinks 1.82 m/s — «bastante», and it has to be |
| Outside loop from inverted level flight at 18 m/s, full push | sweeps **20.3°** and settles 17.78 m up: never closes | **closes in 8.016 s**, 360.1°, **28.18 m** of height, 21.87 m/s top speed and 2.66 m/s at the apex, exiting 5.16 m higher. Bisection puts the closure threshold at **0.69785**, so 0.70 is the smallest value the airframe file can carry at two decimals |
| Outside loop at cruise throttle | 13.5° | **58.4°**, 25.85 m, 18.14 m/s top: the loop needs the power the owner says it does («Depende de la maniobra») |
| Outside loop from the keyboard roll-in entry | sweeps 77.3° and dives: 68.12 m lost | **tumbles** — the path passes the vertical and reverses (−849.7° of net sweep over 20 s), 59.16 m of extent, 22.90 m/s — and **closes in 18.28 s at cruise throttle**. Recorded, not tuned away: the entry is a 52° inverted dive, not the level entry the owner describes |
| Inside loop with `T`+`Down` from level trim | 5.776 s, 18.35 m, 3.55 m/s over the top | **4.136 s, 14.58 m, 5.98 m/s**: 28 % quicker and 21 % lower, which is the «bastante más cerrado» of S2 |

**What the value costs, and why it is still the value.** The same coefficient is what the strip
reads. The half-stick takeoff comes from 12.88 m to **9.23 m** and from 1.50 × to 1.34 × the stall
speed; the power-off dynamic stall entry from 5.71 to **6.27 m/s**, which pushes §7.6's sign-off row
out of its 5.4–5.9 m/s window into a MISS; full up on the strip now over-rotates to **10.63°**,
above the 7.41–9.33° band it used to land inside; and a full pull at idle now carries the nose to
**66.6°** before it pitches over, instead of dropping it a fifth of a second after the wing gives
up. None of those bands was widened to accommodate it. The outside loop it buys also runs through
a stalled top (2.66 m/s at the apex, alpha reaching −19.1° past the negative stall), which is worth
knowing before flying it: the model closes the path, it does not fly a round circle.

**Before/after is kept on purpose.** `inverted-flight.test.ts` flies both coefficients side by side
and pins the closure sweep at 0.5, 0.6, 0.65 and 0.69, so the value can be re-read against the
airframe file instead of trusted. **This is a fit to three qualitative owner observations, not a
measurement of the real Ranger.** A pull test on his airframe would replace it, and the same file
is where that number would land.

**Owner trial (simulator):** Select the Ranger, switch wind off and disconnect the controller.
Climb to a safe height, settle wings level near 50% gas and about 13.6 m/s with near-zero climb.
From that condition pull with `Down` while holding `W` to increase power; release `W` at full gas
and, if the loop closes, release `Down` as the flight path comes level. Record entry and top speeds,
entry/maximum/minimum heights, whether it closes and elapsed time. Repeat independently from level
cruise at 50% holding `Right`; record time to 30° bank, time through the roll, and height lost.
Recover rather than holding a failed maneuver near the ground. Compare recordings at the same
entry conditions and note whether the real aircraft's throttle was moved quickly or gradually;
its reported tighter loop is qualitative, not a measured radius. Its roll reference is also
qualitative: «unos 3 segundos» at full aileron from level, and «baja bastante si no corrijo» for
the uncorrected height loss — the model is tuned to that count, not to a stopwatch.

## 8. Measured results — M0 model against the §3 targets

Measured by `tests/scenario/`, in still air, from the trim state — except the strip rows, which
start from rest on the ground. Every number below is produced by a scenario that asserts it, so a
change to the model shows up as a failing test instead of drifting out of the table; where a
number was measured without being asserted, its note says so. The one number that is **not** the
model's is the owner's own reading of the takeoff in note 7, and it is labelled there.

| Metric | Target (§3) | Measured | Verdict |
|---|---|---|---|
| Hands-off level flight, 50 % throttle, still air | 0 m and 0 m/s over 30 s | 0.00000 m, speed constant to the fifth decimal | **met** (S9, `tests/unit/simulation.test.ts`) |
| Climb, full throttle | 6–9 m/s | **1.48 m/s** at 14.03 m/s, 100 m in 67.6 s | **not met** — the propeller's slipstream moved it; see note 1 |
| Glide, best glide speed | ratio 9 ± 1.5, sink ~1.0 m/s at ~9 m/s | **9.31 : 1**, sink 0.99 m/s at 9.23 m/s, on the solved 0.40 elevator | **met** |
| Glide, hands off at the trim attitude | — | **7.97 : 1**, on a power-off trim that moved from 1.56° to 2.19° of attitude when `Cm0` did | informational: the airframe's glide is only as good as the speed the pilot holds |
| Stall, power off, full pull | 7.3 m/s ± 0.5 (1 g, derived) | lift ceiling reached at **6.27 m/s** (5.71 at the textbook elevator), **0.37 m/s above the sign-off window** | dynamic pull-down, not a 1 g stall — see note 2 |
| Roll rate at cruise | 90–130 °/s | **90.33 °/s** mean before 30° of bank in **0.348 s**, **93.30 °/s** with the wing vertical, **119.5 °/s** mean over a held body roll (**3.012 s**) | **met at the band's lower edge** at cruise; whole-roll time inside the provisional 2.8–4.0 s band, with height loss and speed gained in the dive — see note 3 |
| Turn radius, 30° bank at cruise | 31 m (30–32, provisional) | **31.8 m** at 30.6° bank and 13.32 m/s, with **1.1° of sideslip** | **conditionally met against a provisional target** — see note 4 |
| Hands-off spiral from 30° of bank at cruise | bank decreases to 3–12° in 10 s and never passes its entry (provisional) | **30.0° → 6.4°** in ten seconds, 3.0 m of height lost, no steepening | **conditionally met against a provisional target** — see note 4 |
| Max level speed | ~17 m/s (61 km/h) | **15.70 m/s** (56.5 km/h) at full throttle, elevator 0.103 forward of centred | **not met**, 8 % below — see note 5 |
| Takeoff: ground run to lift-off | 6.08–7.60 m (provisional) | **9.23 m** in **1.656 s**, off at 9.76 m/s and 6.65° nose up, with the nose wheel off at **6.46 m** and **2.77 m** of rotation after it (12.88 m, 2.008 s and 5.90 m before T4) | **not met against a provisional target**, 1.21 × the top — see note 6 |
| Takeoff: speed at lift-off | 8.36–9.09 m/s (provisional) | **9.76 m/s** = 1.34 × the 7.27 m/s stall, 7 % above the band's top (1.50 × before T4) | **not met against a provisional target** — see note 6 |
| Takeoff: pitch at lift-off | 7.41–9.33° (provisional) | **6.65°** nose up at half stick, below the band: it leaves on speed, not on attitude. Full stick now over-rotates past it at **10.63°** (it reached 9.03°, inside, before T4) | **not met against a provisional target** at the flown rotation, 0.8° flat — see note 6 |
| Takeoff: climb five seconds after lift-off | none claimed | **+2.51 m/s** five seconds after the wheels leave, and the airframe *gains* 0.48 m/s over the same five seconds where it used to trade 0.95 m/s | informational: the excess-power identity is a steady rate and this is a transient — see note 6 |
| Landing: sink at touchdown | 0–1.0 m/s (provisional) | **0.43 m/s** through the solved 0.50 flare (0.61 through the fixed 0.85, which now sinks 2.212) | **met against a provisional target** — see note 6 |
| Landing: speed at touchdown | 7.27–9.245 m/s (provisional) | **8.72 m/s** | **met against a provisional target** — see note 6 |
| Landing: attitude at touchdown | 5.49 ± 2° (provisional, cross-check) | **5.47°** nose up | **met**, and it is a cross-check on the sink rather than a target of its own — see note 6 |
| Landing: rollout from touchdown to stop | 9.65–14.48 m (provisional) | **12.83 m**: the same brake that stops it in 5.9685 m from 6 m/s, at the speed it touches down | **met against a provisional target** — see note 6 |
| Rollout: stop from 6 m/s, throttle closed, full brake | 5.968 m — the contact-level test's own number | **5.9685 m**, with 1.5250 m from 3 m/s and 10.4992 m from 8 m/s | informational: the brake limits the stop, not the grip — see note 6 |
| Rollout: centreline with the pedal centred | — | **0.10 mm** of drift over 8 s at 3 m/s, 0.37 mm at 8 m/s | informational: no thrust asymmetry, no P-factor or crosswind in this model; what is left is the contact solve's creep — see note 6 |
| Rollout: tightest nose-wheel turn | 0.37–0.41 m (provisional) | **0.6234 m** at 1.5 m/s, 1.59 × `wheelbase / tan 20°` = 0.3918 m because the tyres limit it before the linkage does; 1.9899 m at 3 m/s and 5.0733 m at 5 m/s | **not met against a provisional target** — see note 6 |
| Rollout: tip-over under a hard pedal | none claimed (the owner's ruling: it can tip) | **180° of roll in 2.20 s** at 1.5 m/s with the brakes on, against **0.00°** on 0.2 of pedal | informational: the owner's instability, measured — see note 6 |
| Grounded replay: ten minutes of taxiing, 150 000 steps | 18 000 ms of CPU — its own budget, not the air case's 3 000 ms | **6 620–7 375 ms** alone, **10 297–10 673 ms** with the suite in the same process | **met**; the air budget would fail this replay by 1.9 × — see note 6 |
| Wing drop in the stall | ask the owner (§7.6) | not modelled | the lift curve is symmetric; there is no asymmetric-stall term |

**Note 1 — the climb target is out of reach of the declared power system, and the slipstream moved
the number without moving the powerplant.** In the settled climb the scenario asserts the
excess-power identity `(T − D)·V / W` rather than the rate alone, so the measured **1.48 m/s at
14.03 m/s** — **100 m in 67.6 s** — is the thrust the propeller makes minus the drag along the
path, over the weight, and it cannot be a numerical accident. To climb 6 m/s at that speed the
propeller would have to hold several times the thrust that the linear unloading leaves it at 70 %
of the 19.05 m/s pitch speed. Two candidate explanations, and only a field measurement separates
them: the 6–9 m/s figure ignored that climb is limited by excess *power* rather than
thrust-to-weight, or A12's linear unloading is too pessimistic about a 10 × 5 prop at 13 m/s. The
owner's timed climb to 100 m settles it; if the real Ranger does not climb 6 m/s either, §3's row
is what changes, not the model.

What moved the row between T12 and T13 is the propeller and not the test: the slipstream over the
tailplane raises its dynamic pressure, a stiffer tail stiffens the pitch axis, so the climb now
trims at **1.21° of attitude instead of 1.56°**, carries the weight at a smaller lift coefficient
and therefore has to fly faster — 14.03 m/s where it settled at 13.47 — where the unloading leaves
it less excess thrust. The row was 1.89 m/s and 52.9 s.

**Note 2 — 6.27 m/s is a dynamic pull-down, not the 1 g stall speed.** A full pull rotates
the nose up faster than the flight path turns down, so the wing reaches `CL_max` while the
aircraft is still being decelerated through a descending path — at a speed below the 7.27 m/s
at which the wing can carry the weight in 1 g flight. The scenario asserts the relation
(crossing speed **below** the derived 1 g speed, `α` at or past the ceiling) rather than equality,
because a 6 g pull and a slow deceleration reach the same `CL_max` at different speeds and both
are correct. The number is 5.71 m/s at the textbook elevator effectiveness and **6.27** at T4's
fitted 0.70, because the pull rotates the airframe faster and reaches the ceiling while it is
still faster: §7.6's 5.4–5.9 m/s window was what the old value was checked against, so the
sign-off row is a **MISS** now and the window was not widened. The recovery changed shape with
it: at 0.5 the nose was already pitching down a fifth of a second after the ceiling (−0.30 rad/s);
at 0.70 it is still rotating up (+6.03 °/s), carries the nose to **66.6°** of pitch, and pitches
over a second later (−190.6 °/s) into a settled 7.3 m/s full-up descent.

**Note 3 — the roll now matches the owner's approximate 3 s; the rate still depends on the dive.**
A11 0.40 → 0.57 raises `Cl_δa` by 42.5 % at the same 8 mm throw, without changing `Cl_p = −0.45`
or the T6d lateral stability terms. The mean before 30° goes from **60.90 to 90.33 °/s** — from a
third below §3's band to its bottom edge — and the first sample at or beyond vertical from
**67.89 to 93.30 °/s**. The whole body roll goes from **4.032 to 3.012 s**, **119.5 °/s** averaged.
The owner's count is «unos 3 segundos», so this is agreement with an approximate reference and not
a calibration against a measured time; the 0.41 intermediate step (3.948 s) was flown and read as
no change at all, which is why the number moved the rest of the way. Sign-off still times the
integrated body rate, not Euler attitude: the attitude reading now gives **2.716 s** with only
**310°** of real body roll, the 0.40 baseline gave **4.592 s** with **439°**, and before T13 the
same extraction ran the other way at **3.28 s** with **262°**. Three different answers from one
instrument, in both directions, is why the body rate is the definition. The 5.7 s §7.3 used to
print was arithmetic on the small-bank rate and the 3.7 s was an Euler estimate. The whole-roll
average still benefits from the speed the airframe gains as the nose drops; what the 3 s proves is
the time about the longitudinal axis, not a 119 °/s roll held at constant cruise speed.

**Note 4 — the turn was 30 % wide because it skidded; it is now nearly coordinated, against a
provisional target.** Holding 30.6° of bank at cruise — a pilot holding the bank with the
aileron and the height with the elevator — the aircraft settles into **1.1° of sideslip** on a
**31.8 m radius** at 13.32 m/s, where a coordinated turn at the same bank and speed is 30.7 m:
a 3.8 % skid, not a 30 % one. The set that does it is `cnBetaPerRad` **0.09** (was 0.06),
`yawDampingPerRad` **−0.108** (was −0.6) and `clBetaPerRad` **−0.09** (was −0.05), with
`rollDampingPerRad` −0.45 and `pitchDampingPerRad` −6 untouched; the old ratio of yaw damping to
weathercock stability was ten to one, and a steady turn could only balance it with a large
sideslip. `Cn_δr` and `Cl_δa` did not move during T6d; only `Cl_δa` changed in the later aerobatics calibration. The spiral half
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
approach at its own best-glide elevator (0.6) with the throttle closed, flaring at 1 m to 0.85 and
braking fully from touchdown; a taxi at 3 m/s. Every band is derived from what §3 and §4 already
state and is marked provisional in §3 — §3 had no strip row before this measurement, so the owner's
§7.8 reading is what replaces them.

The takeoff is the miss, and its shape is what points at the cause. Ground run **9.23 m** against a
derived 6.08–7.60 m, **1.21 × the top**; lift-off at **9.76 m/s**, which is **1.34 × the 7.27 m/s
stall speed and 7 % above a band built from 1.15–1.25 × stall**; time to lift-off **1.656 s**
against 1.30–1.48 s; pitch at lift-off **6.65°** against a floor of 7.41°, **0.8° flat**. It was
12.88 m, 10.91 m/s (1.50 ×), 2.008 s and 4.48° before T4 fitted A11's elevator effectiveness; the
same fixed half stick now carries 40 % more pitch moment and the run shortens with it, which is a
consequence of the inverted-flight calibration and not a takeoff calibration. The two
events the rotation is made of are 30 % of that run: the nose wheel is off at **6.46 m**, and the
**2.77 m** from there to the mains leaving is the rotation distance, measured as lift-off distance
minus nose-up distance. Full stick shortens the same window to **1.23 m** (nose wheel off at
**6.25 m**, mains at **7.49 m**), so the stick does not only shorten the run — it shortens the
rotation by a factor of 2.2.
Nose-wheel and main stations (`odd/tasks/airframe-fidelity.md` L15 and L18): the owner's measure puts
the nose axle 0.12 m ahead of the CG, and the factory lateral reference puts the main axles **0.023 m**
behind it, which is a **0.143 m** wheelbase and a static split of **16.1 %** on the nose. The
photograph-scaled 0.094 m mains' arm made that split 43.9 % and the run 24.25 m; with the mains almost
under the CG the elevator has a quarter of the load to unload, and the takeoff, the roll-out, the turn
radius and the tip-over in this section all move with it. So at the pilot's half stick the airframe
leaves on speed and not on attitude: it runs until the wing can carry it and then goes, which is what
the pitch figure and the run figure say together. The owner has a reading of this row as well — his
Ranger is off the ground in about **3 m** at full power (**note 7**) — and 12.88 m is roughly four
times it.

The thrust chain is not the problem, and that is why this note can name the rotation instead of
shrugging. Evaluating §4's static thrust unloading linearly to zero at the 19.05 m/s pitch speed,
against the 1.090 kg mass, the gear's **0.321 N** of rolling resistance and the airframe's drag at
α = 0, still predicts the measured run to **0.8 %** once it is asked at the speed the model actually
leaves at (9.30 m against 9.23 m). Thrust, mass and tyres are doing their job. What is late is the
rotation, and the budget says it in one line: the nose wheel carries **1.72 N** at the 0.12 m arm in
front of the CG, so its nose-down moment is **0.206 N·m**, and the sweep says where the stick reaches
it — with the elevator fully back the nose wheel unloads at **8.50 m/s**, the bottom of the 8.5–9 m/s
at which a trainer rotates, and the airframe follows at 9.06 m/s, inside the 1.15–1.25 × band at its
top edge. At half stick the same balance waits
until 9.76 m/s. It was 10.43 m/s with the 43.9 % nose, so the corrected stations put the full-stick
rotation on the band's edge and the half-stick takeoff 7 % above its top (it was 20 % at the
textbook elevator and 50 % before the station fix).

Why the slipstream could not close the remaining gap is geometry rather than tuning. The
contracted tube is **0.52** of the tailplane's span where it meets it, so half a tail sits in the
jet, and the same jet that multiplies the elevator's moment multiplies the tail's own stiffness,
so the angle the stick can reach barely moves. The **8.5–9 m/s** band would need **0.63–0.84** of
the tailplane immersed; the disc against the span gives 0.52, which is why the full-stick unload
lands on the band's bottom rather than inside it. Three candidates follow, in the order the owner's
stopwatch separates them: **A11's elevator authority**, which **T4 has already moved from 0.5 to
0.70** on the inverted-flight evidence rather than on this row (and the half-stick takeoff came
from 1.50 × to 1.34 × the stall speed with it); **whether the published 10 mm low-rate throw is
the one he really flies** — the parameter file turns it into 0.167 rad; and **the blown wing this
model does not have**, the same jet over the wing and not only over the tail, which is what
explains a three-metre takeoff in an airframe this size. If the real Ranger rotates on 10 mm, the
throw stands and the remaining gap is the wing; if it needs visibly more travel, the throw is the
wrong number. The half-stick rotation recipe itself is left alone rather than re-solved toward the
band, and the nose wheel lifting 1.16 m/s before the mains does not
change the reading: the model rotates late at the stick the pilot flies, not unevenly.

Hands off, the elevator is not neutral, and the strip shows it. With the elevator centred the
model takes itself off from 0.8 of throttle upward and does not leave at half within 60 s. That is
the same positive `Cm0` S9 requires for hands-off level flight, seen from the ground, and it is
recorded rather than filed down: an airframe that will not fly hands-off level needs a different
`Cm0`, and one that does will rotate itself once the wing has the speed. The climb five seconds
after lift-off is measured at **+2.41 m/s** and carries **no band on purpose** — the
`(T − D)·V / W` identity of note 1 is a steady rate, this is a transient, and a band drawn around
it would be invented and would compare nothing.

The landing meets its provisional bands without flattering them, and the comparisons carry the
weight. Best-glide approach, the **solved** flare (0.50, the stick that leaves the least sink), full brakes
from touchdown: the wheels meet the strip at **0.43 m/s** of sink, **8.72 m/s** and **5.47°** nose up,
and the aircraft stops in **12.83 m** —
inside the 9.65–14.48 m band, 1.8 % off the contact-level scaling, and on the same brake that stops it
in **5.9685 m** from 6 m/s on the contact-level test. The flare was a fixed 0.85 until T4: with the
fitted elevator that open-loop input over-rotates and sinks **2.212 m/s**, past the 1.0 m/s limit, so
the scenario solves it the way it already solved the approach elevator instead of holding a stick
position that belonged to the old airframe. Two independent scenarios agreeing on the brake
is stronger than either asserting it. From 3 m/s it stops in 1.5250 m and from 8 m/s in 10.4992 m,
and the brake (0.040 N·m per main) is what limits the stop rather than the grip, which is what the
numbers say.

The taxi is where the model is honest about what it does not have. Full throttle from 3 m/s
reaches 10 m/s in **9.22 m and 1.33 s**. With the pedal centred the aircraft holds the
centreline to **0.10 mm** over 8 s (0.37 mm at 8 m/s), which is not a steering result but the
absence of one: **this model has no thrust asymmetry, no P-factor and no crosswind**, so nothing
pushes it off the line and the owner's taxi will not be this tidy — what is left is the contact
solve's own creep over the 0.143 m wheelbase. Correcting a stated 0.2 m offset and 3° of
heading entry takes a peak of **0.4785** of pedal at both 3 and 8 m/s, ends **0.02 mm** off at taxi
speed (0.42 mm at 8 m/s) with overshoots of 0.217 m and 0.253 m. The tightest nose-wheel turn is
**0.6234 m** at 1.5 m/s, **1.59 ×** the linkage's own `wheelbase / tan 20° = 0.3918 m`: the nose
wheel carries 16.1 % of the weight, so its lateral grip runs out before the linkage reaches its stop
and the row MISSes its own band. It opens to **1.9899 m at 3 m/s** and **5.0733 m at 5 m/s** once the
tyres, not the linkage, are what limits the turn, and the wings stay within 1° of level throughout.

And the instability the owner ruled on is in the model, measured rather than asserted: with the
brakes on the pedal stops and 1.5 m/s of taxi speed, the airframe **rolls 180° in 2.20 s** (34.97°
of the first two seconds), where 0.2 of pedal never leaves **0.00°** of roll in eight seconds. The
brake is what makes it happen — braking puts the load on the 0.12 m nose arm, and a hard pedal then
rolls the airframe over the outer main — and with the brakes released the same full pedal never
exceeds 0.00°. That is `odd/tasks/airframe-fidelity.md` L20 (`"si lo giras con mucha fuerza se
puede volcar"`) pinned as a test, and nothing was made stable to hide it.

Last, the cost, because ten minutes spent on the wheels is a different budget from ten minutes in
the air: **150 000 steps over 2 243 m** cost **6 620–7 375 ms** of CPU alone and **10 297–10 673 ms**
with the rest of the suite in the same process, against a stated **18 000 ms** of its own. The air
budget's 3 000 ms would fail that replay by **1.9 ×**, which is why the grounded case states a
budget instead of inheriting one. This is **R3-002** of the T6c slice-1 review, closed.

**Note 7 — what the owner said, in his own words, which is a different kind of evidence from a
stopwatch.** Flying his own Ranger, his judgement of this row was:

> El avión se siente muy pesado, el ranger normalmente se eleva a toda potencia en 3 metros aproximadamente

That is an observation from flying his own Ranger, not a timed measurement against a marked
distance: he says *aproximadamente*, and there is no stopwatch and no painted three metres behind
the number. It is evidence of a different kind from the strip rows above — what the aircraft does
every time he opens the throttle, rather than one run somebody timed — and it is stronger than a
tolerance in one respect and weaker in another: stronger because a three-metre takeoff at full
power happens in front of him every flight and he would notice if it did not, weaker because
"about 3 m" cannot separate 2.8 from 3.4. Read that way it carries two claims, and the model has a
measured answer to each. **"Se siente muy pesado"** is the rotation budget: the nose wheel carries
**1.72 N** at the 0.12 m arm in front of the CG, so its nose-down moment is **0.206 N·m**, and the
stick only reaches that balance at **8.50 m/s** — so at the 7.3 m/s a Ranger of this size leaves the
ground at the stick is still short, and the airframe has to be flown off on speed: **9.76 m/s** at
the pilot's half stick, 1.34 × the stall, 9.23 m of run, in the rows above. **"en 3 metros
aproximadamente"** is the run, and 9.23 m is roughly **3 ×** it — it was 12.88 m before T4's elevator
calibration and 24.25 m and 8 × before the
main axles moved to 0.023 m behind the CG, which is itself the evidence that the gear stations, not
the tail, set this row. Neither claim is disputed here
and neither is tuned away: the three candidate causes, and the order his own stopwatch separates
them in, are at the end of note 6 and in §7.8 — **A11's elevator authority**, **whether the
published 10 mm low-rate throw is really what he flies**, and **the blown wing this model does not
have**.

### Tail hard point (M10, ADR 0007)

The aft fuselage now meets the strip at a declared, estimated `tailHardPoint` (body x -0.6079 m,
z +0.0148 m, from the drawn tail cap; to be measured). With the mains on the plane it touches at
**11.43°** nose up, above the 10.63° full-stick lift-off pitch in the table above, so **no takeoff
number in §8 moved**. What moved is a hard, bouncing landing that pitches past it: the
`excess-sink` failing diagnosis fixture and the `approach-and-landing` failing lesson fixture now
pivot on the tail from 5.7 s (the first scores 0.163 of `tail` damage); both still fail and give the
same findings; the lesson's pinned touchdown x moves 0.13 mm and its worst bounce from 6.229 m
to 6.264 m. The other nine diagnosis fixtures only gained the `tail: 0` field.

## 9. Asymmetries — derived, estimated, or declared not modelled

S6 of `odd/tasks/realism-pass.md` draws this line: **every asymmetry enters only when it is derived
from the airframe's geometry or measured on the owner's aircraft, and everything else is declared
not modelled.** Nothing in this section is a new term — no coefficient was added for it and no
estimate is promoted to a measurement — it is the inventory, so a later round cannot slip a realism
effect in while claiming this file already said it was there.

| Asymmetry | Status | Where it comes from |
|---|---|---|
| Thrust line above the CG | **modelled, derived** | A15: the motor's own point mass sits 0.02 m above the CG, so thrust supplies a nose-down `T × 0.02 m` — 0.12 N·m at 7.3 m/s in the takeoff run — and the term is exactly zero at closed throttle |
| Propeller slipstream over the tailplane | **modelled, derived** | A15: the contracted tube is 0.52 of the tailplane's span where it meets it, and the model averages the blown and unblown halves. Derived from the disc, the tailplane's span and the 1.03 m station, not declared |
| Elevator, aileron and rudder power | **modelled, derived from geometry through an estimate** | A6/A7 turn the published throws into angles (elevator 0.167 rad, aileron 0.146, rudder 0.216), and `derivatives.ts` builds `Cm_δe`, `Cl_δa` and `Cn_δr` from the tail volumes, the aileron's share of the chord and its arm as a fraction of the semi-span — geometry, times A11's estimated surface effectiveness (0.70 / 0.57 / 0.45). The elevator's 0.70 is fitted to the owner's qualitative inverted-flight answers, not measured |
| Static load split and braking load transfer | **modelled, derived** | The 0.12 m nose arm and the 0.023 m mains' arm give a 0.143 m wheelbase and **16.1 %** of the weight on the nose; braking moves the load onto that arm, which is what rolls the airframe over the outer main in 2.20 s at 1.5 m/s on a hard pedal |
| Nose-wheel steering geometry | **modelled, derived** | `wheelbase / tan(20°) = 0.3918 m`, the linkage's own limit; the measured 0.6234 m turn is the tyres reaching their grip first |
| Lateral set: `Cl_β` −0.09, `Cn_β` 0.09, the damping terms | **modelled, estimated, not measured** | A16: textbook magnitudes calibrated against the provisional §3 targets. Settled by the owner's §7.4 flight, not by a measurement in hand |
| P-factor — asymmetric blade loading at angle of attack | **not modelled** | The propeller's force is along body X; no term turns it with `α` |
| Torque reaction and the swirl the slipstream carries | **not modelled** | Already declared in the tailplane's own assumption text beside `tailSlipstreamFactor`: the atmosphere is a translating air mass and nothing rotates it behind the propeller |
| The slipstream over the wing and the fuselage | **not modelled** | Same place: the jet reaches the tailplane only, which is the third candidate cause of the takeoff MISS in note 6 and §7.8 |
| The reduced angle of attack a blown tail sees | **not modelled** | Same place: the model raises the tail's dynamic pressure, it does not turn the flow the tail meets |
| The vertical fin inside the slipstream | **not modelled** | Same place |
| Thrust asymmetry in yaw | **not modelled** | The motor's station is `y = 0`, so `r × F` has a pitch component only: thrust cannot yaw this airframe |
| Asymmetric stall, the wing drop at the lift ceiling | **not modelled** | §7.6: the lift curve is symmetric, so the model cannot drop a wing at all. The owner's answer to §7.6 is the specification for a term that does not exist yet |
| Propeller gyroscopic precession | **not modelled** | `rigid-body.ts` carries the inertia cross-product term and nothing gyroscopic from the rotor |
| Crosswind | **modelled in the air, absent from the ground rows** | A crosswind is the air mass's own velocity and reaches every surface through the aerodynamics; there is no separate ground-side crosswind term, and the §7.8 taxi rows are flown in the still air the harness uses, which is why their 0.10 mm of drift is the contact solve's creep and not a steering result |

## 10. Turbulence as a declared day, measured by trajectory dispersion

S6 asks for gusts as **declared, reproducible day data whose intensity is measured by trajectory
dispersion**, never an "effects" dial. The measurement is `tests/scenario/gusts.test.ts`; it adds no
runtime behaviour, no coefficient and no dial, and the declared day itself — the 2.5 m/s steady wind
and the 1.5 m/s RMS per axis that `src/app/flight.ts` and `tools/demo/flight.ts` already offer — is
unchanged.

**Configuration.** The trim state (the start every air scenario uses), the sticks held fixed at the
trim throttle for the whole run, and twelve fixed seeds (`1 … 12`) of one declared day: identical
mean wind, identical gust RMS, the seed fixing only the frequencies and phases. The horizon is 20 s,
sampled at the 40 fixed simulated times `t = 0.5 … 20 s` (`t = 0` is the same state for every run and
is excluded). It is open-loop flight: no pilot, no re-trim, no feedback.

**The statistic.** For seed `s`, its **radial separation** is
`sqrt(mean_k |p_s(t_k) - p_mean(t_k)|²)` — the RMS distance, over the sample times, between that
seed's position and the position of the constant-mean-wind trajectory (the same day with
`turbulence: 0`). The **ensemble RMS radial distance** is the same number pooled over the twelve
seeds. The **terminal endpoint dispersion** is `sqrt(mean_s |p_s(T) - mean_s p_s(T)|²)` at
`T = 20 s`: how far the endpoints are spread about their own centroid, which needs no reference path
at all.

| Measured | Value |
|---|---|
| Per-seed RMS radial separation, 20 s | **3.02–79.19 m** across the twelve seeds, mean 30.73 m |
| Ensemble RMS radial distance, 20 s | **38.19 m** |
| Terminal endpoint dispersion, 20 s | **78.37 m** |
| Ensemble RMS at 5 / 10 / 15 / 20 s | **2.99 / 8.97 / 20.78 / 38.19 m** |
| Terminal dispersion at 5 / 10 / 15 / 20 s | **4.70 / 18.58 / 43.85 / 78.37 m** |
| Constant-mean-wind vs still air, RMS / endpoint | **18.29 m / 35.02 m** — the baseline the ensemble is measured against |
| Declared 1.5 → 3.0 m/s RMS per axis | ensemble **38.19 → 102.07 m**, terminal **78.37 → 144.31 m** |
| Declared RMS zero | **0 m exactly**, both statistics |
| Repeatability | the same twelve seeds twice give identical traces and identical statistics |

The numbers are large because the flight is open-loop: a gust leaves the airframe in a shallow bank,
the bank turns the path, and the headings accumulated by 20 s are what the terminal figure mostly
measures. That is why the horizon is part of the statistic and the growth at 5, 10, 15 and 20 s is
tabled with it rather than quoting only the last row. Nothing here is a target and nothing was tuned
toward it: the measurement exists so that "the gusty day is 1.5 m/s RMS per axis" is a number with a
reproducible dispersion behind it instead of a description.

Sources: FMS 1220mm Ranger V2 manual (MAN-G0275) · FMS product page · hobbyzone /
hobbiesdirect / wheelspin spec sheets · Cessna 152 spec sheets (AOPA, Wikipedia,
flugzeuginfo).
