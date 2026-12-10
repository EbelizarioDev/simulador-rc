/**
 * The sound and the picture are one number, and the page wires them together.
 *
 * Two things are pinned here that neither the audio core nor the adapter can
 * pin alone.
 *
 * **The derivation is shared.** The mesh turns the propeller at
 * `propellerRevolutionsPerSecond(aircraft, throttle)` in `src/render/airframe.ts`,
 * and the sound asks the same function for the shaft rate it turns into a motor
 * tone and a blade-pass frequency. Measuring the *mesh* — how far the propeller
 * actually rotated in a frame — against that function is what makes "the picture
 * and the sound cannot drift" a check instead of an intention: change one number
 * in the picture, or give the audio a second derivation, and this fails.
 *
 * **The page wires it.** The adapter cannot be mounted in Node (`WebGLRenderer`
 * needs a canvas and a context), so the call sites in `src/app/main.ts` are read
 * the way `tests/render/airframe.test.ts` and `tests/render/world.test.ts` read
 * them: audio is built for the selected airframe, unlocked from a real user
 * gesture (`keydown` and `pointerdown`, the two the page already has), updated
 * once a frame from the state the core returned, silenced on `R`, retuned on `M`,
 * and the readings it needs are the ones the HUD already reads — never a second
 * derivation of the airspeed.
 *
 * **The wind's two references are pinned here, and only here.** `src/core/audio.ts`
 * may not import the renderer, so it declares the camera distances the wind is
 * mixed against as its own numbers: the chase camera's standoff and the fixed side
 * view's declared lateral standoff. This file is where those numbers are held to
 * `src/render/cameras.ts`, and where the *actual* distance each view ends up at is
 * measured through the placements themselves — so the pin is a measurement of the
 * views, not a restatement of a constant. The chase view's own smoothing is excluded
 * from what it listens from, on purpose: a camera lag is a picture decision, and the
 * wind the owner accepted in that view must not move when it does.
 */

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { AIRCRAFT } from '../../src/app/flight';
import {
  WIND_LISTENER_FAR_M,
  WIND_LISTENER_GAIN_FLOOR,
  WIND_LISTENER_NEAR_M,
  windListenerGain,
} from '../../src/core/audio';
import { NEUTRAL_CONTROLS } from '../../src/core/forces';
import { vec3 } from '../../src/core/frames';
import { initialState, type FlightState } from '../../src/core/simulation';
import { aircraftById } from '../../src/data/aircraft/registry';
import { buildAirframe, propellerRevolutionsPerSecond } from '../../src/render/airframe';
import {
  CHASE_BACK_M,
  CHASE_UP_M,
  CameraRig,
  SIDE_VIEW_POSITION,
  cockpitEye,
  type CameraMode,
} from '../../src/render/cameras';
import { nedToThree } from '../../src/render/frame';
import { airframeDimensions } from '../../src/render/geometry';

const PA18 = aircraftById('pa18-super-cub-1700').aircraft;

const MAIN = readFileSync(new URL('../../src/app/main.ts', import.meta.url), 'utf8');

const CORE_AUDIO = readFileSync(new URL('../../src/core/audio.ts', import.meta.url), 'utf8');

/** The block of `main.ts` from one listener to the next, so a call site has a home. */
function listenerSource(event: string, next: string): string {
  const start = MAIN.indexOf(`addEventListener('${event}'`);
  expect(start, `main.ts has no ${event} listener`).toBeGreaterThan(0);
  const end = MAIN.indexOf(next, start);
  expect(end, `main.ts has no ${next} after the ${event} listener`).toBeGreaterThan(start);
  return MAIN.slice(start, end);
}

describe('the propeller rate the picture and the sound share', () => {
  it('is the airframe\'s own design rpm times the throttle, for both aircraft', () => {
    for (const aircraft of [AIRCRAFT, PA18]) {
      expect(propellerRevolutionsPerSecond(aircraft, 1)).toBeCloseTo(
        aircraft.thrust.designRpm / 60,
        12,
      );
      expect(propellerRevolutionsPerSecond(aircraft, 0.5)).toBeCloseTo(
        aircraft.thrust.designRpm / 120,
        12,
      );
      // A closed lever does not turn a propeller: this is the shaft rate in the
      // glide, and it is why the glide is silent.
      expect(propellerRevolutionsPerSecond(aircraft, 0)).toBe(0);
    }
    expect(propellerRevolutionsPerSecond(AIRCRAFT, 1)).toBe(150);
    expect(propellerRevolutionsPerSecond(PA18, 1)).toBeCloseTo(138.33333333333334, 12);
  });

  it('is what the mesh actually turns, measured on the model', () => {
    const seconds = 0.1;
    for (const aircraft of [AIRCRAFT, PA18]) {
      const model = buildAirframe(aircraft);
      for (const throttle of [0.25, 0.6, 1]) {
        const controls = { ...NEUTRAL_CONTROLS, throttle };
        const before = model.propeller.rotation.x;
        model.update(initialState(), seconds, controls);
        const turned = Math.abs(model.propeller.rotation.x - before);
        // Revolutions over the interval, from the rotation the mesh was given.
        const measured = turned / (2 * Math.PI * seconds);
        expect(measured).toBeCloseTo(propellerRevolutionsPerSecond(aircraft, throttle), 6);
      }
    }
  });
});

describe('the page wires the sound into the frame', () => {
  it('builds one rig for the selected airframe, out of the browser\'s own context', () => {
    expect(MAIN).toMatch(/import\s*\{[^}]*\bAudioRig\b[^}]*\}\s*from\s*'\.\/audio';/);
    expect(MAIN).toMatch(/\bbrowserAudioContext\b/);
    const built = /new AudioRig\(([^)]*)\)/.exec(MAIN);
    expect(built, 'main.ts no longer builds an AudioRig').not.toBeNull();
    expect((built as RegExpExecArray)[1]).toMatch(/selected\.aircraft/);
  });

  it('unlocks the sound from a real user gesture, once the page has one', () => {
    // Browsers refuse to start audio without a gesture, so the two gestures the
    // page already listens for are what unlock it.
    expect(listenerSource('keydown', "addEventListener('keyup'")).toMatch(/audio\.unlock\(\)/);
    const pointer = MAIN.slice(MAIN.indexOf("addEventListener('pointerdown'"));
    expect(MAIN).toMatch(/addEventListener\('pointerdown'/);
    expect(pointer.slice(0, 400)).toMatch(/audio\.unlock\(\)/);
  });

  it('updates the sound once a frame from the state the core returned', () => {
    const frame = MAIN.slice(MAIN.indexOf('const frame = ('), MAIN.indexOf('host.scheduleFrame(frame)'));
    const call = /audio\.update\(([\s\S]*?)\);/.exec(frame);
    expect(call, 'main.ts no longer updates the sound on the frame path').not.toBeNull();
    const args = ((call as RegExpExecArray)[1] as string).split(',');
    // The lever the core is being handed, the airspeed the HUD reads, where the
    // camera is listening from, and the real time of the frame — the adapter
    // clamps the last one itself.
    expect(args[0]).toMatch(/flight\.controls\.throttle/);
    expect(args[1]).toMatch(/readings\.airspeed/);
    expect(args[2]).toMatch(/listenerDistance/);
    expect(args[3]).toMatch(/elapsed/);
    // One reading per frame, shared with the HUD, so the airspeed the owner hears
    // is the airspeed the instruments show.
    expect(frame).toMatch(/const readings = flight\.readings\(\);/);
    expect(frame).toMatch(/hudRows\(readings,/);
  });

  it('reads the listener\'s distance after `viewer.render` has placed the camera', () => {
    const frame = MAIN.slice(MAIN.indexOf('const frame = ('), MAIN.indexOf('host.scheduleFrame(frame)'));
    // The distance is a *measurement of the placed camera*, not a mode name and
    // not a constant: it has to be read after the frame's own render, because
    // that is the call that puts the camera where this frame's camera is.
    expect(frame).toMatch(
      /const listenerDistance = viewer\.cameras\.listenerDistanceTo\(flight\.state\);/, //
    );
    const render = frame.indexOf('viewer.render(');
    const read = frame.indexOf('const listenerDistance');
    const update = frame.indexOf('audio.update(');
    expect(render, 'main.ts no longer renders on the frame path').toBeGreaterThan(0);
    expect(render).toBeLessThan(read);
    expect(read).toBeLessThan(update);
    // And the measurement's own frame path is untouched: the sampler is still fed
    // the host's clock, once, before any of this frame's work — the P protocol's
    // samples are not moved by the extra read.
    expect(frame.match(/perf\.sample\(/g) ?? []).toHaveLength(1);
    expect(frame.indexOf('perf.sample(')).toBeLessThan(render);
    expect(frame).toMatch(/perf\.sample\(now\);/);
    expect(frame).toMatch(/\.\.\.perfRows\(/);
  });

  it('silences the sound on a reset and retunes it on an aircraft change', () => {
    // The reset branch and the aircraft-change branch, read where they live in the
    // frame and in the keyboard listener, so a call that is merely present
    // somewhere in the file cannot pass.
    const resetStart = MAIN.indexOf('if (pilot.takeReset())');
    expect(resetStart, 'main.ts no longer handles a reset').toBeGreaterThan(0);
    const reset = MAIN.slice(resetStart, MAIN.indexOf('if (pilot.windOn', resetStart));
    expect(reset, 'the reset block no longer reaches the sound').toMatch(/audio\.reset\(\)/);

    const keyboard = MAIN.indexOf("addEventListener('keydown'");
    const change = MAIN.slice(
      MAIN.indexOf('AIRCRAFT_KEY', keyboard),
      MAIN.indexOf("addEventListener('keyup'", keyboard),
    );
    expect(change, 'an aircraft change no longer retunes the sound').toMatch(
      /audio\.setAircraft\(selected\.aircraft\)/,
    );
  });
});

/**
 * The wind's listening point: one derivation, two declared references, no table.
 *
 * `src/core/audio.ts` may not import the renderer, and S8's "reduced in the lateral /
 * ground-pilot view" must not become a per-view gain table. So the core declares two
 * distances it can defend on its own — the chase camera's standoff and the side
 * view's declared lateral standoff — and this file is where those declarations are
 * held to the renderer's own constants. Below that, the *actual* distance each view
 * ends up at is measured through the public placements, because a pin on a constant
 * is not a measurement of the view.
 */
describe('the wind\'s two references, declared in the core and pinned to the renderer', () => {
  it('takes the near reference from the chase camera\'s own standoff', () => {
    // Full wind where the owner accepted it: behind and above the model, at the
    // distance the chase camera actually sits.
    expect(WIND_LISTENER_NEAR_M).toBeCloseTo(Math.hypot(CHASE_BACK_M, CHASE_UP_M), 12);
    expect(WIND_LISTENER_NEAR_M).toBeCloseTo(2.563201123595259, 12);
    expect(windListenerGain(WIND_LISTENER_NEAR_M)).toBe(1);
  });

  it('takes the far reference from the side view\'s declared lateral standoff', () => {
    // `SIDE_VIEW_POSITION` is [20, 1.2, 8]: 8 m is its declared standoff from the
    // strip's centreline, and the floor is the gain reached there.
    expect(WIND_LISTENER_FAR_M).toBe(8);
    expect(WIND_LISTENER_FAR_M).toBe(SIDE_VIEW_POSITION[2]);
    expect(WIND_LISTENER_GAIN_FLOOR).toBeCloseTo(WIND_LISTENER_NEAR_M / WIND_LISTENER_FAR_M, 12);
    expect(WIND_LISTENER_GAIN_FLOOR).toBeCloseTo(0.32, 2);
  });

  it('keeps that coupling out of the core, so the renderer cannot import it back', () => {
    expect(CORE_AUDIO).toMatch(/export function windListenerGain\(/);
    // No import of the renderer, static or dynamic: the two distances above are
    // the *only* coupling, and this file is its pin.
    expect(CORE_AUDIO).not.toMatch(/from\s+'[^']*\/render\//);
    expect(CORE_AUDIO).not.toMatch(/import\(\s*'[^']*\/render\//);
    expect(CORE_AUDIO).not.toMatch(/\bCameraRig\b/);
  });
});

describe('where each view actually listens, through its own placement', () => {
  const DIMENSIONS = airframeDimensions(AIRCRAFT);
  /** A stationary, level aircraft on the strip: the camera distances are its own. */
  const LEVEL: FlightState = initialState({ position: vec3(0, 0, 0) });

  /** A rig settled in `mode`, so what it reports is the placement's own arithmetic. */
  function settled(mode: CameraMode, state: FlightState = LEVEL): CameraRig {
    const rig = new CameraRig(16 / 9, DIMENSIONS);
    while (rig.mode !== mode) {
      rig.cycle();
    }
    for (let frame = 0; frame < 200; frame += 1) {
      rig.update(state, 0.05);
    }
    return rig;
  }

  it('listens 2.5632 m behind the model in the chase view: the full wind', () => {
    const rig = settled('chase');
    const distance = rig.listenerDistanceTo(LEVEL);
    // A settled chase camera is at its own station, so the attributed distance is
    // both the placement's own standoff and the settled camera's distance.
    expect(distance).toBeCloseTo(
      rig.camera.position.distanceTo(nedToThree(LEVEL.position)),
      12,
    );
    expect(distance).toBeCloseTo(Math.hypot(CHASE_BACK_M, CHASE_UP_M), 9);
    expect(distance).toBeCloseTo(2.563201123595259, 9);
    expect(windListenerGain(distance)).toBe(1);
  });

  it('listens at the model in the cockpit view, so the wind stays full', () => {
    const rig = settled('cockpit');
    const distance = rig.listenerDistanceTo(LEVEL);
    // The eye is inside the canopy, a fraction of a metre from the model's own
    // origin — nearer than the near reference, which is full wind by definition.
    expect(distance).toBeCloseTo(cockpitEye(DIMENSIONS).length(), 9);
    expect(distance).toBeLessThan(WIND_LISTENER_NEAR_M);
    expect(windListenerGain(distance)).toBe(1);
  });

  it('listens 21.574 m away in the side view: the ground observer, at the floor', () => {
    const rig = settled('side');
    const distance = rig.listenerDistanceTo(LEVEL);
    // 20 m up the strip, 1.2 m high, 8 m to the side, from an aircraft at the
    // origin — past the declared far reference, so the gain is the floor itself.
    expect(distance).toBeCloseTo(Math.hypot(20, 1.2, 8), 9);
    expect(distance).toBeCloseTo(21.574058496258882, 9);
    expect(distance).toBeGreaterThan(WIND_LISTENER_FAR_M);
    expect(windListenerGain(distance)).toBe(WIND_LISTENER_GAIN_FLOOR);
    // This is the owner's observation as a number: the side view is 0.3204 of the
    // chase view's wind, i.e. it is quieter, and the chase view is untouched.
    const chase = windListenerGain(settled('chase').listenerDistanceTo(LEVEL));
    expect(windListenerGain(distance)).toBeLessThan(chase);
    expect(windListenerGain(distance)).toBeCloseTo(chase * WIND_LISTENER_GAIN_FLOOR, 12);
  });

  it('follows the free view\'s own orbit distance, so zoom is heard as distance', () => {
    const rig = settled('free');
    // The orbit opens from the side view, so the free view starts as far as it does.
    const opened = rig.listenerDistanceTo(LEVEL);
    expect(opened).toBeCloseTo(rig.orbit.distance, 9);
    expect(opened).toBeCloseTo(21.574058496258882, 9);
    expect(windListenerGain(opened)).toBe(WIND_LISTENER_GAIN_FLOOR);

    // Twenty-three notches of 1.1 brings the orbit closer than the near reference.
    for (let notch = 0; notch < 23; notch += 1) {
      rig.orbitZoom(1);
    }
    rig.update(LEVEL, 0.1);
    const close = rig.listenerDistanceTo(LEVEL);
    expect(close).toBeCloseTo(rig.orbit.distance, 9);
    expect(close).toBeLessThan(WIND_LISTENER_NEAR_M);
    // Full wind again, from the same view, because the *distance* is what is
    // heard: there is no per-view gain for a zoom to be an exceptions list against.
    expect(windListenerGain(close)).toBe(1);
    expect(windListenerGain(close)).toBeGreaterThan(windListenerGain(opened));
  });

  it('never attenuates the following view, whatever the chase camera is doing', () => {
    // The chase camera is a first-order filter of its station (`CHASE_LAG_SECONDS`),
    // so in flight it trails the model and the *camera* is up to 4.7 m away. The
    // listener this view attributes is the station, so the wind the owner accepted
    // stays at exactly full level at every speed — a visual smoothing constant does
    // not decide a level. Measured over 3 s of level flight north at each speed, on
    // 1/60 s frames.
    const gains: number[] = [];
    for (const speed of [0, 5, 10, 20, 25]) {
      const rig = new CameraRig(16 / 9, DIMENSIONS);
      let state = initialState({ position: vec3(0, 40, 0) });
      for (let frame = 0; frame < 200; frame += 1) {
        rig.update(state, 1 / 60);
      }
      for (let frame = 1; frame <= 180; frame += 1) {
        state = initialState({ position: vec3((speed * frame) / 60, 40, 0) });
        rig.update(state, 1 / 60);
      }

      const attributed = rig.listenerDistanceTo(state);
      expect(attributed).toBeCloseTo(Math.hypot(CHASE_BACK_M, CHASE_UP_M), 9);
      expect(windListenerGain(attributed)).toBe(1);
      gains.push(windListenerGain(attributed));

      if (speed > 0) {
        // And the exclusion is real: the camera itself is farther, and the wind at
        // the camera's own position would have been attenuated.
        const placed = rig.camera.position.distanceTo(nedToThree(state.position));
        expect(placed).toBeGreaterThan(attributed + 0.1);
        expect(windListenerGain(placed)).toBeLessThan(1);
      }
    }
    expect(gains).toEqual([1, 1, 1, 1, 1]);
  });
});
