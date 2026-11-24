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
| Scale vs Cessna 152 | 1.22 m over 10.16 m | ≈ **1:8.3** span |

Note the model's aspect ratio (5.86) is **lower** than the real 152's (≈6.9): the model's
wing is stubbier than the aircraft it evokes. The simulator must model the *model*, not the
152; the 152 only supplies the archetype (high wing, docile, tricycle trainer).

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
| Turn radius at 30° bank, 13 m/s | ~30 m | Derived: V²/(g·tan φ) |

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

Any "no" is a calibration bug with a named target, not an opinion.

Sources: FMS 1220mm Ranger V2 manual (MAN-G0275) · FMS product page · hobbyzone /
hobbiesdirect / wheelspin spec sheets · Cessna 152 spec sheets (AOPA, Wikipedia,
flugzeuginfo).
