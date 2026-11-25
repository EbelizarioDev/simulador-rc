# Simulador-RC

A flight simulator for RC pilots, built from the physics up. The milestone this repository
reaches today is the **headless flight core**: no renderer, no UI, no device model yet — a
deterministic 6DOF model of one real airframe that can explain a crash instead of hiding it.
There is one way to fly it today, and it is a terminal demo (see [Fly it](#fly-it)), because
the owner judges the model by flying it and a renderer is milestone M2.

The reference airframe is the owner's **FMS Ranger V2 1220 mm** (EPO foam, electric, tricycle
gear, no flaps), the way he flies it: 3S 2200 mAh pack, no gyro. Every coefficient in the model
is either published, derived from geometry in code, or an estimate with the assumption written
down next to it.

## Run it

Node 22.18+ and pnpm (developed on Node 26 / pnpm 12): `node` strips TypeScript types on its
own from 22.18, and `tools/demo/hooks.mjs` completes the core's extensionless imports so
`npm run demo` needs no bundler and no extra dependency.

```
pnpm install
pnpm test        # 263 tests: unit, calibration scenarios and the demo smoke run
pnpm run typecheck
```

Nothing else is needed: the core imports no framework, reads no clock and touches no DOM.

## Fly it

There is no renderer yet, so the demo is a terminal one: the airframe, the strip and the
keyboard, plus the instruments and a text horizon, so "does it feel right" can be judged by
eye and not only by numbers.

```
npm run demo              # fly it: raw-mode keyboard, 250 Hz physics, 25 Hz display
npm run demo -- --wind    # the same, with the model's wind and seeded gusts on
npm run demo -- --smoke   # no TTY needed: scripted takeoff, one line per simulated second
```

The airframe starts at rest on its wheels at the origin, nose down a strip that runs north
(heading 360/000). No wind by default; `--wind` (or `G` in the air) turns on the model's
steady 2.5 m/s wind with the seeded gusts, and the HUD then shows the wind it is flying in.

Keys — hold a key to ramp a control, release and it stays where you left it, the way a
transmitter's gimbal does. A terminal has no key-release event, so a held key repeats and a
single press is one notch of travel:

| Key | What it does |
|---|---|
| `W` / `S` | throttle up / down |
| `UP` / `DOWN` | elevator up / down (pitch) |
| `LEFT` / `RIGHT` | aileron left / right (roll) |
| `A` / `D` | rudder left / right (yaw, and the nose wheel on the strip) |
| `B` | brakes on / off (ramps to the full pedal) |
| `G` | wind and seeded gusts on / off |
| `R` | reset to the strip, at rest, sticks centred |
| `Q` or `Ctrl-C` | quit |

The HUD shows airspeed (with the 1 g stall speed as `Vs`), height of the lowest wheel above
the strip, vertical speed, pitch, bank, heading, angle of attack, throttle, the three control
positions, the brake, thrust, per-wheel gear state (`nose`/`mains`, and whether that is
`ON THE STRIP`, `ROTATING` or `AIRBORNE`), the wind when it is on, and a text attitude
indicator: nine rows of sky and ground around a horizon that tilts with bank and drops with
pitch, against a fixed wing reference. A `*** STALL ***` flag appears when the angle of
attack is past the wing's own `CL_max` angle; angle of attack reads `--` while parked,
because a crosswind at rest has no flight path to measure.

The loop advances the core's own `step()` at the fixed 1/250 s step from accumulated real
time and redraws at 25 Hz: the simulation never runs faster than the clock, never silently
drops steps, and there is no second integration path anywhere in the demo. The terminal is
restored (cursor shown, raw mode off, alternate screen left) on quit, on Ctrl-C and on
`SIGINT`/`SIGTERM`.

`--smoke` is the same flight without a human: a scripted takeoff (full throttle, rotate at
1.15 x the derived stall speed, climb, a left turn), one summary line per simulated second,
no TTY required, and it exits `0` — or `1` if the scripted takeoff never leaves the strip.
Two runs print byte-identical output, because the core has no clock and the demo adds none.
`tests/demo.test.ts` runs it end to end and asserts the airframe really leaves the ground.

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
| `tools/demo/` | the terminal demo: fixed-step real-time loop, keyboard, HUD, smoke mode |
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
