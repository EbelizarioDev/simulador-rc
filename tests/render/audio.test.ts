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
 */

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { AIRCRAFT } from '../../src/app/flight';
import { buildAirframe, propellerRevolutionsPerSecond } from '../../src/render/airframe';
import { NEUTRAL_CONTROLS } from '../../src/core/forces';
import { initialState } from '../../src/core/simulation';
import { aircraftById } from '../../src/data/aircraft/registry';

const PA18 = aircraftById('pa18-super-cub-1700').aircraft;

const MAIN = readFileSync(new URL('../../src/app/main.ts', import.meta.url), 'utf8');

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
    // The lever the core is being handed, the airspeed the HUD reads, and the
    // real time of the frame — the adapter clamps the latter itself.
    expect(args[0]).toMatch(/flight\.controls\.throttle/);
    expect(args[1]).toMatch(/readings\.airspeed/);
    expect(args[2]).toMatch(/elapsed/);
    // One reading per frame, shared with the HUD, so the airspeed the owner hears
    // is the airspeed the instruments show.
    expect(frame).toMatch(/const readings = flight\.readings\(\);/);
    expect(frame).toMatch(/hudRows\(readings,/);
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
