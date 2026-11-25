# Simulador-RC

A flight simulator for RC pilots, built from the physics up. The milestone this repository
reaches today is the **headless flight core**: no renderer, no UI, no input device yet — a
deterministic 6DOF model of one real airframe that can explain a crash instead of hiding it.

The reference airframe is the owner's **FMS Ranger V2 1220 mm** (EPO foam, electric, tricycle
gear, no flaps), the way he flies it: 3S 2200 mAh pack, no gyro. Every coefficient in the model
is either published, derived from geometry in code, or an estimate with the assumption written
down next to it.

## Run it

Node 22+ and pnpm (developed on Node 26 / pnpm 12):

```
pnpm install
pnpm test        # 207 tests: unit + calibration scenarios
pnpm run typecheck
```

Nothing else is needed: the core imports no framework, reads no clock and touches no DOM.

## Layout

| Path | What lives there |
|---|---|
| `src/core/aero.ts` | lift, drag, the stall break, thrust falloff |
| `src/core/derivatives.ts` | stability and control derivatives, derived from tail and wing geometry |
| `src/core/forces.ts` | body-frame forces and moments, rate damping, thrust lag |
| `src/core/rigid-body.ts` | the rotational equation with the full inertia tensor |
| `src/core/simulation.ts` | the fixed 1/250 s 6DOF integrator and `FlightState` |
| `src/core/atmosphere.ts` | still air, wind, seeded gusts as a function of simulated time |
| `src/core/trim.ts` | the trim point the airframe holds hands-off, solved once per airframe, and `Cm0` derived from it |
| `src/sim/telemetry.ts` | the telemetry frame and its 5 s ring buffer at 100 Hz |
| `src/sim/replay.ts` | replay from an input script on the core's own fixed step; ten minutes of flight takes ~0.4 s here against M1's one-second criterion |
| `src/data/aircraft/` | the airframe parameters, each value with provenance and assumption |
| `tests/unit/` | one module at a time, plus the conventions they pin |
| `tests/scenario/` | calibration scenarios: each one flies the aircraft and asserts what it measures |

## Where the truth lives, in reading order

1. `GLOSSARY.md` — the vocabulary. Use these words.
2. `docs/plan.md` — the milestones, and what is deliberately out of scope.
3. `docs/calibration/ranger-v2-1220.md` — §2 the derived numbers, §3 the targets, §8 what the
   model actually measured, and where it misses.
4. `odd/tasks/flight-core.md` — the tasks of this milestone and the log of why each decision
   went the way it did.
5. `docs/adr/` — the decisions that are expensive to reverse.

## Rules the code follows

- **Nothing derivable is stored.** Tail volume, static margin, thrust falloff, `Cm0`: derived in
  code from geometry, so two numbers cannot silently disagree.
- **No wall clock in the core.** Wind and gusts are functions of the state's own simulated time,
  so a replay lands on the same gust at the same instant.
- **Body frame: X forward, Y right, Z down** (right-handed, aligned with NED). Angle of attack is
  `atan2(w, u)`. Sign conventions are pinned by tests, not by comments.
- **Units are SI everywhere.** Newtons, metres, radians, seconds.
- **A scenario that cannot be measured honestly does not get written.** Takeoff and landing are
  waiting on a ground model, not faked.
