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
| Stabiliser | Reflex V3 gyro in RTF / combo versions | FMS product page |

**Weight resolution**: 1200 g corresponds to the float configuration. The published wing
loading 39.4 g/dm² only closes with 1000 g on 25.4 dm² (1000 / 25.4 = 39.37), so the
land configuration weight is taken as **1.000 kg**. The float configuration is real — the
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
| Wing loading | m/S = 1.000 / 0.254 | **3.94 kg/m²** (39.4 g/dm² ✓ matches published) |
| CG as % MAC | 50–60 mm over 208 mm chord | **24–29 % MAC** |
| Scale vs Cessna 152 | 1.22 m over 10.16 m | ≈ **1:8.3** span |

Note the model's aspect ratio (5.86) is **lower** than the real 152's (≈6.9): the model's
wing is stubbier than the aircraft it evokes. The simulator must model the *model*, not the
152; the 152 only supplies the archetype (high wing, docile, tricycle trainer).

## 3. Calibration targets

| Metric | Target | Basis |
|---|---|---|
| All-up mass | 1.000 kg | Published (land config) |
| Wing area | 0.254 m² | Published |
| CG | 24–29 % MAC | Published range, converted |
| Stall speed | **7.0 m/s ± 0.5** | Derived, CL_max 1.2–1.4 |
| Cruise speed | ~13 m/s (47 km/h) | Estimate — owner to confirm |
| Max level speed | ~17 m/s (61 km/h) | Derived from pitch speed (§4) |
| Climb rate | 6–9 m/s | Estimate from thrust-to-weight — owner to confirm |
| Glide ratio | ~9 : 1 (±1.5) | Derived, CD0 0.04, e 0.75 |
| Sink rate at best glide | ~1.0 m/s | Derived from glide ratio at ~9 m/s |
| Roll rate at cruise | 90–130 °/s | Estimate — owner to confirm |
| Turn radius at 30° bank, 13 m/s | ~30 m | Derived: V²/(g·tan φ) |

Stall speed arithmetic (so it can be checked): V = √(2W / (ρ·S·CL_max)) with W = 9.81 N,
ρ = 1.225 kg/m³, S = 0.254 m², CL_max = 1.3 → √(19.62 / 0.4045) = **6.96 m/s**. CL_max 1.2
gives 7.25 m/s and CL_max 1.4 gives 6.71 m/s, hence the ±0.5 band on a 7.0 m/s target.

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
| A6 | Control throws | **Not published.** Measured from the owner's airframe or set to the largest deflection that still meets the roll/pitch rate targets |
| A7 | Reflex V3 gyro is **not** modelled in v1 — see §6 | Owner decision |

## 6. Open item with the owner

The RTF and combo versions ship with the **Reflex V3** gyro/stabiliser. If the owner flies
with stabilisation active (especially self-levelling), a simulator with no gyro will feel
**harder** than the real aircraft, and that is a difference in the airframe-electronics, not
in the flight model. Recommendation: v1 models the bare airframe with no stabilisation,
because the lesson arc exists to expose exactly the errors a gyro hides. Verify the Ranger
against the sim with the gyro **off** on the real aircraft.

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
