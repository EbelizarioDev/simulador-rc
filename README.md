# Simulador-RC

A flight simulator for RC pilots, built from the physics up. What exists today is the
**headless flight core** — a deterministic 6DOF model of one real airframe that can explain a
crash instead of hiding it — and the first slice of milestone M2: a 3D viewer in the browser that
flies that same model with no second physics path anywhere (see [Fly it](#fly-it)). The five-lesson
training arc is in the viewer too (see [Try the lesson arc](#try-the-lesson-arc-m7)); there is no airframe
editor yet; what M3 adds is the input layer — a radio and a console
controller, calibrated by the owner on the page itself. The owner judges the model by flying it, so
both ways of flying it exist and they fly the same model.

The reference airframe is the owner's **FMS Ranger V2 1220 mm** (EPO foam, electric, tricycle
gear, no flaps), the way he flies it: 3S 2200 mAh pack, no gyro. Beside it — never instead of it —
sits his second model, the **FMS PA-18 Super Cub 1700 mm** (taildragger, flaps, 6.25 in balloon
tyres): two data files read by the same typed accessors, and `M` chooses which one you fly. Every
coefficient in the model is either published, derived from geometry in code, or an estimate with
the assumption written down next to it.

**Fly it in the browser:** <https://ebelizariodev.github.io/simulador-rc/> (GitHub Pages, published
from `main`; see [Publish it](#publish-it)).

## Run it

Node 22.18+ and pnpm (developed on Node 26 / pnpm 12): `node` strips TypeScript types on its
own from 22.18, and `tools/demo/hooks.mjs` completes the core's extensionless imports so
`npm run demo` needs no bundler and no extra dependency.

```
pnpm install
pnpm test          # 1563 passing tests (+ 3 skipped): unit, calibration, geometry, audio, perf, render and demo
pnpm run typecheck
pnpm run dev       # the 3D viewer, at the URL Vite prints (http://localhost:5173 by default)
pnpm run build     # the same viewer as a static bundle in dist/ — no runtime download of anything
```

The 3D viewer needs `three` and Vite; the flight core still imports no framework, reads no clock
and touches no DOM, and `tests/unit/simulation.test.ts` fails if anything under `src/` ever reads
one. The viewer's real time comes from `index.html`, which is the only file in the program that
knows what time it is.

## Fly it

Two ways to fly the same aircraft, and the same 250 Hz core step behind both.

### The 3D viewer (M2, slice 1)

The page opens on one question, **¿Con qué vas a volar?**, with three big buttons (M10): **Teclado**
(or `Esc`) closes it and you are already flying the default configuration with the key legend on
screen; **Mando** and **Radio** open the calibration panel with that device class chosen. Nothing is
stored, so it asks again on every load; arrows or Tab move between the buttons, Enter or Space choose.
Behind it the page is clean: airspeed and altitude, plus a toolbar. **Instruments** opens the rest of the
readings, **Aircraft** the model and configuration selector, **Controls** the key legend, and **Input**
the calibration panel (the same one `I` opens). Warnings (a stall, a lost device, a diagnosis) and the
frame test stay on screen whatever is closed.

```
npm run dev        # then open http://localhost:5173
```

A ground plane with a 120 m runway strip running north from the origin, a horizon in fog, a sun
with a shadow, and the owner's aircraft built from the dimensions in its own data file — the Ranger
from `src/data/aircraft/ranger-v2-1220.json` or the PA-18 Super Cub from
`src/data/aircraft/pa18-super-cub-1700.json`, whichever he selected: tapered fuselage, high wing with
the published span and area, tailplane, fin, propeller disc at the published diameter, three wheels
on the published stations and a canopy. The finish is generated in code and **shipped as versioned
images for the airframe**: `src/assets/airframe/` holds a livery, a roughness map and a bump map per
aircraft, painted by `tools/art/generate.ts`, reproducible byte for byte, each file beside a
`.provenance.md` sidecar that names the generator and records that no third-party asset went into it
(ADR 0005). The **airfield** is still code: the grass is a `DataTexture` generated at runtime, the
runway markings are geometry, and no image file is loaded for it from anywhere. No CDN, no GLTF, no
download at runtime: `three` is the only dependency the scene adds.

The aircraft is placed from `FlightState` — position, attitude and nothing else — and the physics
runs at the core's fixed 1/250 s step behind the same real-time accumulator the terminal demo uses.
There is no rotation animation and no "feel better" fudge: the model's known takeoff MISS (late,
flat rotation: see `docs/calibration/ranger-v2-1220.md` §7.8) is what you will see.

The page also makes a sound, and **every bit of it is synthesised in code**: no sample, no
recording, no fetched asset, no new dependency. Three voices follow the state the core returned.
The motor's tone sits on the propeller shaft's own rate — the same derivation the mesh's propeller
turns by — so it is `designRpm / 60` times the throttle the model is being handed: 150 Hz on the
Ranger and 138 Hz on the Cub at full throttle. The propeller adds a blade-pass tone at the blade
count times that rate (300 Hz and 277 Hz), which is what two blades passing a point *means*. The
wind's level follows the **indicated** airspeed, the air-relative speed the HUD shows and not the
ground speed, so an airframe parked in a gale still hears the wind. Close the throttle and the motor and the
propeller fall to nothing while the wind stays: that is the glide, and it is the one thing the sound
exists to say that the numbers do not.

**The wind is heard from where you are watching it.** Its level follows the indicated airspeed and
then the listener's *actual distance* from the model: full from `chase` (2.56 m behind and above, and
its own placement's station rather than a camera still catching up, so that view's wind is exactly
full at every speed) and from `cockpit` (the listener sits at the model), about a third of that from
`side` — the external ground observer standing beside the strip, at a declared floor of
0.32 = 2.56 m / 8 m — and in `free` whatever the orbit's own distance makes it, so zooming in is
heard as getting closer and pulling out as moving away. That is one inverse-distance rule with two
declared references in `src/core/audio.ts`, not a gain per view, and the motor and the propeller are
not attenuated by it at all: they are the model's voice, not the camera's.

**The sound starts on a real gesture.** Browsers refuse to start audio outside one, so nothing is
played until the first key press or mouse click on the page, and it stays on from there. It is
silenced on `R` (back on the strip at rest, on that frame) and retuned on `M` to the aircraft you
switched to, at that aircraft's own rpm and blade count. **A browser without Web Audio flies exactly
as it did — silently**; the rig reports itself unavailable and does nothing at all.

Where those frequencies come from is stated rather than dressed up: they are the **kinematics of
derived data**. `designRpm` is itself an estimate for the Ranger (9 000 rpm) and arithmetic for the
Cub (8 300 rpm, from its data file), there is no tachometer reading and no acoustic measurement of
either model in this repository, so 150 Hz / 300 Hz are what that number and that blade count
describe — not a claim about how the owner's aeroplane sounds. The three levels, the wind's filter
and the envelope (a first-order spool with an 80 ms time constant, stepped from the same 0.25 s
frame cap the physics uses) are declared **timbre choices** in `src/core/audio.ts`, kept as named
constants so they can be changed in one place.

| Key | What it does |
|---|---|
| `W` / `S` | throttle up / down |
| `UP` / `DOWN` | elevator: `UP` pitches the nose down (stick forward), `DOWN` pitches it up |
| `LEFT` / `RIGHT` | aileron left / right (roll) |
| `A` / `D` | rudder left / right (yaw, and the nose wheel on the strip) |
| `F` | flaps: clean, then each setting the aircraft declares, then clean again |
| `B` | brakes on / off (ramps to the full pedal) |
| `G` | wind and seeded gusts on / off |
| `R` | reset to the strip, at rest, sticks centred, flaps up |
| `M` | next aircraft: the registry's other model, back on the strip at rest |
| `C` | cycle the camera: chase, cockpit, side, free |
| `P` | measure 8 s of frame time — the protocol is [below](#measure-the-frame-rate-s7) |
| `I` | calibrate a radio or controller — [below](#calibrate-a-radio-or-controller-s4); session only |

`M` picks which aircraft you fly. The list lives in `src/data/aircraft/registry.ts`, keyed by a stable
id and loaded through the same validation the flight model uses, so adding a third model is a row
there plus its data file — nothing in the app names an airframe. Switching is not a reskin: the new
aircraft's own data, gear, HUD and physics, back on the strip at rest with the sticks centred and the
flaps up, and the model rebuilt from the new dimensions. Its HUD row says which aircraft you are
flying, and a second row says whose **shapes** are on the screen: each airframe is drawn from its own
profile in `src/render/geometry.ts` — the Ranger's traced stations and cabin, the Cub's
drawing-measured ones — and that row reads the profile the model was built from, so a model that ever
fell back on another aircraft's shapes would be named as such instead of passed off as its own.

The three sticks are **digital and spring-loaded** on a keyboard: a key puts its channel at full
deflection and letting go springs it back to centre, the way a transmitter stick does, because a key
has no proportional travel and there is no half stick to give it. The elevator keys are the elevator
stick itself: `UP` is the stick pushed forward and the nose goes **down**, `DOWN` is the stick pulled
back and the nose goes up. The throttle is a lever and not a stick — `W`/`S` move it one notch per
press and it ramps while a key is held, and it stays where you leave it — and `B` ramps the brake to
the pedal. A device, when there is one, hands over an absolute position, and the keyboard
arbitrates one channel at a time, reversibly (see the note in `src/app/input.ts`): a stick key owns
its channel **only while it is held**, and on release the channel falls back to the device's own
position; `W`/`S` own the throttle only while held, and letting go hands it back to the device's
lever, which has kept moving underneath. A **radio's** throttle axis is that lever, mapped directly;
a **console controller's** throttle is a virtual ratchet — the stick sweeps it at one full throttle
per second and it **holds** where it was left when the stick springs back to centre (S6). None of
that is guessed: only a pad `I` has calibrated is read at all, because no axis index, inversion or
endpoint of a device is invented in this repository. A device lost mid-flight is the failsafe (S7):
the sticks centre, the throttle closes, the HUD announces which device went, and the session and the
keyboard keep flying — a key that was already held when the device went has to be pressed again.

### Compare Ranger aerobatics

In still air and with room to recover, settle the Ranger in level cruise at about 50% throttle
and 13.6 m/s. Hold `Down` and add power with `T` (full throttle at once) or `W` (the normal ramp) as
the climb starts; do not dive to build speed. In a separate run at the same cruise entry, hold
`Right` to measure the roll. Both keys already command the same surface travel as a fully deflected
calibrated stick. A full roll from level cruise takes about **3 s** at 50% throttle, measured about
the body's roll axis, and it descends noticeably if the nose is not corrected — both as the owner
flies it. The loop now closes from level cruise with either key: **4.14 s and 14.6 m tall with `T`**,
4.19 s with the `W` ramp, against 5.78 s and 18.4 m before the elevator calibration. Inverted, hold
`UP` (push) and the model sustains inverted level flight on about **80 % of the push** — it flies the
outside loop from inverted level flight in 8.0 s of path — as the owner describes it. See the
[calibration runs and trial instructions](docs/calibration/ranger-v2-1220.md#ranger-aerobatics-viewer-keyboard-diagnosis-s1s3)
for before/after measurements, the owner's approximate 3 s reference, the inverted-flight section,
and why the elevator **effectiveness** (A11, 0.5 → 0.70) is fitted to the owner's qualitative
answers rather than measured: it is the smallest value at which his inverted-flight observations
hold, and no throw, thrust, trim or other aircraft was touched.

### Try the lesson arc (M7)

Open **Lección** (top left). The menu lists the five lessons in order and **Práctica libre**:

1. Despegue controlado · 2. Vuelo recto y nivelado · 3. Viraje coordinado con altura constante ·
4. Aproximación y aterrizaje · 5. Circuito completo: despegue, circuito y aterrizaje.

Only lesson 1 is open at the start; each next lesson shows 🔒 *(bloqueada)* until you pass the one before
it, and the pass is remembered by this browser. **Práctica libre** is open from the
start and is the ordinary free flight: the **Aircraft menu** keeps the selector with all eight Ranger
configurations (and the Cub), and nothing is graded there.

Pick a lesson to read its provisional pass criteria before flying, then press **Empezar**. Every lesson is
flown with the **default Ranger** (foam / electric / tricycle), in still air, from the pilot-station view:
starting an attempt switches the selector to that configuration for you, and a pass is never recorded in any
other one (the attempt is declared invalid if the conditions change). Lessons 1 and 5 start on the runway;
lessons 2–4 start in the air at the placement their criteria describe (heading north, over the threshold,
or on final 80 m out). Lesson 2 opens **already at cruise power**: the throttle is at the Ranger's own
cruise setting (0,5) and the aircraft starts trimmed there, so you only correct heading and height.
Lessons 3 and 4 open with the throttle closed and you open it yourself (`W`/`T`). The brakes (`B`) work
in every lesson.

Press **Finalizar** when you have flown the exercise and the debrief compares each phase with its target using
the measured numbers (e.g. runway run vs. climb for lesson 1; approach, touchdown and rollout for 4 and 5).
Landing lessons (4 and 5) end by themselves once the aircraft has stopped after touching down, because the
rollout is part of the grade. **Cancelar y salir** abandons an attempt without a pass. After either action,
free flight resumes on the runway with your previous settings.

**The debrief explains the attempt (M8).** When an attempt has been graded, the debrief ends with a
`Diagnóstico` section: every diagnosis rule the lesson asks for that fired on the flight's own last five
seconds — the wing stalling, a touchdown with too much sink, an approach that arrived too slow, thrust lost
to damage — earliest cause first and never more than three lines. A flight no rule explains has no such
section at all, and a cancelled attempt is not explained, because it was not graded. The explanation is read
from the same recording the grade is, so it can never change the grade.

**Your progress is kept in this browser (M9).** The line above the lesson list summarises it
(`N de 5 lecciones aprobadas`), and every lesson you have flown shows `Intentos` and its best result under
its title — `Mejor intento: aprobado`, or e.g. `Mejor intento: 1 de 2 criterios cumplidos` (the raw measures
stay in the debrief). Progress is stored in this browser's IndexedDB, so it survives a reload, and a lesson
passed under criteria that later changed still counts as passed and says `con criterios anteriores` beside
its status. It is per browser: another browser, another profile or private mode starts at zero.

**Export it, and carry it to another browser (M9).** **Exportar progreso**, beside the summary, downloads
the whole record as `simulador-rc-progreso-AAAA-MM-DD.json` (today's date, taken by the page — the flight
core never reads a clock). **Importar progreso** opens a picker for a JSON file and reads it strictly: a
malformed, unsupported or oversized file is refused with its reason and nothing at all is touched. For a
file it accepts, an in-page confirmation names both sides — `Tu progreso actual: 3 de 5 lecciones aprobadas,
12 intentos.` / `El archivo: 1 de 5 lecciones aprobadas, 4 intentos.` — and **Reemplazar** replaces this
browser's progress with the file's: a lesson the file does not hold as passed stops being passed, and a
lesson it holds opens the next one. **Cancelar** or `Esc` changes nothing, and **Exportar el actual primero**
downloads what you have before you decide. Importing waits while a lesson attempt is running, and when this
browser's stored progress could not be read at all the confirmation says so and an import is the way to
replace it. The export works even when the browser keeps nothing (the HUD's `Progreso` row says so), so the
file is what carries your progress between browsers.

### Try impact damage (M5)

Take off, then descend near the strip with one wing low. A tip strike can pitch the nose down;
look for a marker on the damaged zone. A damaged wing loses lift; bent gear affects steering and
rollout. Propeller damage reduces thrust. If the propeller is destroyed, the blades disappear,
the HUD says “Propeller lost — glide and land,” and opening the throttle produces no thrust.
Keep enough airspeed to glide to a landing; the flight ends only if the motor mount is destroyed.
Press `R` to return to the strip with the propeller restored and no damage or crash notice.
Changing aircraft also starts a clean flight. Impact thresholds are provisional, not measured
failure loads for either model.

### Aircraft configurations (M4)

The Ranger is one of **eight generated configurations**, not eight authored aircraft. Three axes each
contribute deltas to the base trainer (`src/data/config/{structure,power,gear}.json`), and
`src/data/config/index.ts` crosses them and validates every result with the core's own loader.

| Axis | Items | What moves |
| --- | --- | --- |
| Structure | foam (default) / balsa | balsa is lighter with lower drag and a lower damage threshold (a proxy for M5) |
| Power | electric (default) / nitro | nitro answers the throttle slowly: thrust response 0.25 s instead of 0.02 s (provisional) |
| Gear | tricycle (default) / conventional | conventional is a taildragger: other contact points, ground handling and rest attitude |

The default, **foam / electric / tricycle**, is a named constant and is the base trainer bit for bit,
because lessons are graded in it. The **Aircraft menu** (toolbar button, top left) picks the model — Ranger or Cub — and, for the
Ranger, one item per axis, so any of the eight combinations is a few clicks. Each change puts the
aircraft back on the strip at rest, and the Cub shows no axes because it has no variants. The HUD rows `Config` and `Derived` show the selection and the values
computed from its geometry at load (wing loading, stall speed): only the structure axis changes them,
the other two change how it flies. Fuel burn, the CG drift of a nitro tank and balsa stiffness have no
seam in the rigid-body core and are recorded as `unmodelled` in the data files, not faked.

### Calibrate a radio or controller (S4)

`I` opens the calibration screen, and `I` — or `Esc`, or the panel's own buttons — closes it. It is
a **right-hand panel over the scene, not a modal dialog**: the simulation, the HUD and the
disconnect failsafe keep running behind it, and the keyboard keeps flying while it is open. The
panel draws at the HUD's own 25 Hz from the same gamepad snapshot the flight polls, so it adds no
animation frame, no timer and no clock.

Four steps, one explanation at a time, with the live raw and applied numbers always visible:

1. **Connect a device.** Plug in or pair the radio or the controller, switch it on and move a stick:
a browser only reports a pad after it has sent at least one input. Both classes are explained here.
2. **Find each channel.** Choose the **raw axis index** for aileron, elevator, rudder and throttle
(labeled *throttle stick* on a console, whose throttle is a virtual ratchet, not a lever). Move one
stick at a time; the axis whose raw number changes is the one to assign. Nothing is read from
`Gamepad.mapping`, from an array position or from a controller's model.
3. **Invert and set endpoints.** Invert any channel whose applied number moves the wrong way, then
hold each stick at its low end, its centre and its high end and press **Set** beside that endpoint.
A radio's throttle is a lever: it has a low and a high end and **no centre**, because a phantom
midpoint would fold a deadzone into a direct throttle.
4. **Review and use.** A table of every channel's raw and applied value, updated live. **Applied**
is the channel value the pilot receives; expo (30 %), dual rate and trim shape it afterwards, and
the HUD's `Sticks` row shows the result.

**Use this device** validates the mapping with the same validator the flight uses
(`GamepadAdapter`, and through it the recorded-report rules of `src/io/reports.ts`) and hands the
registration to the pilot, which flies it on the next poll through the existing keyboard/device
arbitration. A broken mapping is refused with that validator's own message — a duplicate axis, a
missing channel or endpoints that are not strictly increasing — and **never replaces a working
registration**. `Cancel` or `Esc` puts the previous device back; `Close` keeps what was applied.

Three limits, stated rather than dressed up. **Nothing is saved:** no device profile is written to
any storage, and closing the page forgets the calibration (S4 — saved profiles are out of scope).
**Re-entering starts from the device's last values**, not from a synthetic guess: the panel seeds
itself from the registration the page is flying, and a *different* pad starts empty rather than
inheriting one transmitter's endpoints. And **no real device has been calibrated in this
repository** — the recorded fixtures under `tests/fixtures/hid/` are synthetic and say so; the first
real calibration is the owner's (T7). The [acceptance procedure](#accept-a-real-radio-and-a-console-controller-s3)
below is how he takes it.

### Accept a real radio and a console controller (S3)

S3's acceptance is two real devices flying this trainer in a browser — a radio **and** a console
controller — the console's ratchet holding throttle with no input, and a device leaving mid-flight
without losing the session. **None of it has been run in this repository.** The recorded streams
under `tests/fixtures/hid/` are synthetic and say so, `GAMEPAD_PROFILES` in `src/app/main.ts` is
empty on purpose, and no browser here has ever been handed a real transmitter. This procedure is the
owner's to run, and what he records is its evidence. Run it once per device class and keep the two
records separate: a transmitter and a gamepad are two calibrations, not one result.

1. **Start the trainer.** `pnpm install`, then `pnpm run dev`, and open the URL Vite prints. Click
the page once (or press a key): no browser starts the sound without a gesture, and the page must
have focus to hear the keys; the pads are polled once per animation frame while it runs.
2. **Connect the device.** For the **radio**, plug the trainer cable into the transmitter and the
computer, switch the transmitter on, and select its USB/HID trainer mode if it has one. For the
**console controller**, pair it or plug it in. Then **move a stick** (or press a button): a browser
only lists a pad after it has sent at least one input, so a connected but untouched pad may not
appear yet.
3. **Open calibration and choose the class.** Press `I`, then `Radio` or `Console pad`. The panel
names the pad the browser reported and says whether the page is already flying it. `I` closes it and
keeps what was applied; `Esc` closes it and puts the previous registration back.
4. **Assign the four axes.** Move one stick at a time — aileron, elevator, rudder, and throttle (a
radio's lever, a console's throttle stick) — and give each channel the raw axis index whose number
changed. Nothing is inferred from the pad's model, its standard mapping or an array position.
5. **Invert and capture endpoints.** Invert any channel whose applied number moves the wrong way.
Hold each stick at its low end, its centre and its high end and press **Set** beside each endpoint;
a radio's throttle is a lever, so it has a low and a high end and no centre. Read the live table:
raw is what the browser reported, applied is what the pilot receives, and the HUD's `Sticks` row
shows it after expo (30 %), dual rate and trim.
6. **Apply and fly it.** Keep both hands off the flight keys when you press **Use this device**, then
press them again once it is applied: applying rebuilds the pilot, so a key that was held through it
is no longer held. A refused mapping leaves the previous one working. Then fly: each stick must move
the surface its label says, in the direction the keys give it, and the throttle must follow the
radio's lever or the console's ratchet. Put a keyboard key down and release it and confirm the
channel falls back to the device instead of to centre.
7. **Verify the ratchet (console).** With the throttle stick, sweep the lever up and return the
stick to centre: the throttle must **stay** where it was left, with no input, and the motor must keep
the note it had. Sweep down and it holds the lower value the same way; full deflection moves one full
throttle per second.
8. **Verify the disconnect failsafe (both classes), in flight.** Unplug the radio, switch it off, or
remove the console controller's battery or pairing. Within a frame the sticks must centre, the
throttle must read zero, and the HUD must carry one announcement naming the device, ending
`sticks centred · throttle closed · keyboard available`. The session must keep running, the keyboard
must fly it again (a key held at the moment of the loss has to be pressed again), and the
announcement must stay until `R` or `M`. Reconnect and, if the browser reports it under a new id,
calibrate it again.
9. **Record the run.** Write down the **browser and version**, the **operating system**, the
**device model** and how it was connected (cable, or wireless with its adapter), the axis indices,
inversions and endpoints that were applied, and what was observed at each step above — pass or fail
in your own words, with the exact announcement the HUD showed. That record, one per device class, is
S3's evidence; this repository holds none of it.

`F` is a **ratchet**, not a spring: one press steps the flap lever to the next setting the airframe
itself declares, and past its longest setting back to clean, so the stops come from the data file
and never from an angle written in the code. Flaps are only on the aircraft that have them — the
Ranger carries none, so on it `F` does nothing at all and its HUD has no flap row, rather than a row
that would say `clean` forever about an aircraft with no flaps to lower.

The four views are `chase` (behind and above the model), `cockpit` (at the pilot's eye, banking
with it), `side` (the **external ground observer**: a fixed point beside the strip that turns to keep
the model in frame — the one to judge a flare from, and the one whose wind is the quieter mix) and
`free`, an orbit rig you drive yourself: **left-drag** orbits the aircraft
around a focus point, the **wheel** changes the distance between 0.5 m and 200 m, and
**right-drag** slides the focus point so you can look at the model off-centre. `free` is fixed to
the world, not to the airframe, so a banked aircraft stays banked in frame, and the focus follows
the model as you fly it on the keyboard. The first time you select it, it opens from the `side`
view, so the switch is not a jump to somewhere meaningless.

The HUD shows airspeed
both in m/s and as a multiple of the **derived** 1 g stall speed, height of the lowest wheel above
the strip, vertical speed, pitch, bank, heading, angle of attack, throttle and thrust, the three
control positions, the flap setting and its deflection in degrees when the airframe has flaps,
per-wheel gear state (`ON THE STRIP`, `ROTATING`, `AIRBORNE`, or
`BELOW THE STRIP` after a tumble), the brake, the wind, the camera in use, the aircraft being
flown and the model whose shapes are actually drawn.

**In free flight the HUD also explains** (M8, S5): about four times a second, the five diagnosis rules read
the flight's last five seconds and whatever fired becomes a flagged warning row — at most three, earliest
cause first — so a message stays on screen while its cause is inside that five-second buffer and disappears
with it, without a timer the pilot has to dismiss. During a graded lesson attempt those rows stay off the
panel: the debrief owns the explanation there, and it is the one the lesson's own rules give.

### Measure the frame rate (S7)

S7's budget is **60 fps at 1080p on the owner's machine**, and this repository cannot measure it: the
software rasteriser under `tools/` shades a picture on the CPU and knows nothing about a browser, a
compositor or a GPU. So the browser measures itself, through a protocol declared in `src/app/perf.ts`
so that two runs compare the same thing, and it reports a **p95-equivalent** frame rate because a
percentile divided into 1000 ms is an equivalent, not a rate anybody observed. `P` is the whole
interface: no GPU timer, no new dependency, no panel.

1. Fly to the view and the aircraft you want to measure and **let the scene settle**. After `M` the
   new airframe's livery and roughness maps are uploaded and its shaders compiled, so the frames
   straight after a switch are upload cost rather than aeroplane.
2. Set the **actual drawing buffer** to 1920 x 1080. The row prints both numbers —
   `1512 x 864 CSS   1920 x 1080 drawing buffer` — because the second pair is the WebGL buffer
   (CSS size times the device pixel ratio), and a CSS window size is not 1080p. Zoom the browser out
   or set the pixel ratio until the second pair reads `1920 x 1080`.
3. Press **`P`**. It measures 8 s: the first 2000 ms are discarded (uploads, shader compile, the
   environment bake), the next 6000 ms are collected, and the run finalises on the first frame after
   8000 ms. `P` again restarts it. **Resizing the window, `M` or `R` cancels a run in flight**, because
   the frames would no longer be the ones being measured; `M` after a completed run leaves the result
   on screen, labelled with the aircraft it measured, until the next `P`.
4. Run it on **both aircraft** — the Ranger V2 1220 and the PA-18 Super Cub 1700 — and record, next to
   the numbers, the machine: browser and version, GPU and driver, CPU, and the two resolutions the row
   printed. Record every number the row reports: `n`, mean frame time, the nearest-rank `p50`/`p95`/`max`
   in milliseconds, the mean fps (`1000 / mean`), the p95-equivalent fps (`1000 / p95`, labelled as
   such) and the interruption count.
5. A **stutter is not an outlier to delete**. An interval that is not finite or not positive, or that
   is longer than the loop's own 250 ms frame cap, invalidates the run and is counted; fewer than 100
   collected frames, or a buffer that filled, invalidates it too. The row then says why and publishes
   no number — report it as interrupted and take the run again once the machine is quiet. Never quote
   the mean of a run that was invalidated.

Two limits, stated rather than implied. It is **not GPU time**: a frame interval contains the browser's
work, the compositor, the display's vertical sync and whatever else the machine was doing. And it is
**not a supported minimum**: one run on one machine at one buffer size is the claim, and no supported
hardware list is derived from it. **No 60 fps at 1080p has been measured in this repository yet** —
that measurement is the owner's to take with the protocol above, and until he takes it S7 is an open
measurement and not a result.

### The terminal demo

The other way is a terminal one, and it is the one that runs headless: the airframe, the strip and
the keyboard, plus the instruments and a text horizon, so "does it feel right" can be judged by
eye and not only by numbers. Its smoke mode is what `tests/demo.test.ts` runs.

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
| `F` | flaps: clean, each setting the aircraft declares, clean again |
| `B` | brakes on / off (ramps to the full pedal) |
| `G` | wind and seeded gusts on / off |
| `R` | reset to the strip, at rest, sticks centred, flaps up |
| `M` | next aircraft: the registry's other model, back on the strip at rest |
| `Q` or `Ctrl-C` | quit |

The HUD shows airspeed (with the 1 g stall speed as `Vs`), height of the lowest wheel above
the strip, vertical speed, pitch, bank, heading, angle of attack, throttle, the three control
positions, the flap setting and its deflection (`FLAPS takeoff 16.6 deg`) on an airframe that has
flaps, the brake, thrust, per-wheel gear state (`nose`/`mains` on the Ranger, `tail`/`mains` on the
Cub, and whether that is `ON THE STRIP`, `ROTATING` or `AIRBORNE`), the wind when it is on, the
name of the aircraft being flown (`AIRCRAFT`, with `M` to change it), and a text attitude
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

## Publish it

`.github/workflows/pages.yml` publishes every push to `main`: it installs with the lockfile, runs
the typecheck and the tests, builds, and deploys `dist/` to GitHub Pages. `vite build` uses the
base path `/simulador-rc/` (the dev server keeps `/`), so `pnpm run build && pnpm run preview`
shows the bundle exactly as Pages serves it. Pages has to be enabled once in the repository
settings with **GitHub Actions** as the source.

The acceptance check for a release is a real person, not a test: `docs/newcomer-trial.md`.

## Licence

The code, data and documents are MIT (`LICENSE`). The airframe textures in `src/assets/airframe/`
are CC-BY 4.0; each one's provenance sidecar carries the attribution line. See
`docs/adr/0006-publication-licence.md`.

## Layout

| Path | What lives there |
|---|---|
| `src/core/aero.ts` | lift, drag, the stall break, thrust falloff |
| `src/core/derivatives.ts` | stability and control derivatives, derived from tail and wing geometry |
| `src/core/forces.ts` | body-frame forces and moments, rate damping, thrust lag |
| `src/core/rigid-body.ts` | the rotational equation with the full inertia tensor |
| `src/core/simulation.ts` | the fixed 1/250 s 6DOF integrator and `FlightState` |
| `src/core/atmosphere.ts` | still air, wind, seeded gusts as a function of simulated time |
| `src/core/audio.ts` | the sound as numbers: shaft and blade-pass frequencies, the wind from the airspeed, the envelope, seeded noise |
| `src/core/trim.ts` | the trim point the airframe holds hands-off, solved once per airframe, and `Cm0` derived from it |
| `src/sim/telemetry.ts` | the telemetry frame and its 5 s ring buffer at 100 Hz |
| `src/sim/replay.ts` | replay from an input script on the core's own fixed step; ten minutes of flight takes ~0.4 s here against M1's one-second criterion |
| `src/data/aircraft/` | the airframe parameters, each value with provenance and assumption |
| `src/render/` | the 3D scene: airframe geometry from the data file, world, cameras, viewer |
| `src/app/` | the browser app: the one physics path, the input ramp, the fixed-step clock, the HUD, the synthesised sound, and the frame-time sampler |
| `index.html` | the page, and the only place in the program that reads a clock |
| `tools/demo/` | the terminal demo: fixed-step real-time loop, keyboard, HUD, smoke mode |
| `tests/unit/` | one module at a time, plus the conventions they pin |
| `tests/scenario/` | calibration scenarios: each one flies the aircraft and asserts what it measures |
| `tests/render/` | the airframe's own dimensions, the frame mapping, the cameras, the HUD and the loop |

## Where the truth lives, in reading order

1. `GLOSSARY.md` — the vocabulary. Use these words.
2. `docs/plan.md` — the milestones, and what is deliberately out of scope.
3. `docs/calibration/ranger-v2-1220.md` — §2 the derived numbers, §3 the targets, §8 what the
   model actually measured, and where it misses.
4. `odd/tasks/flight-core.md` — the tasks of the flight core and the log of why each decision
   went the way it did.
5. `odd/tasks/render-3d.md` — the same, for the 3D viewer.
6. `docs/adr/` — the decisions that are expensive to reverse.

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
