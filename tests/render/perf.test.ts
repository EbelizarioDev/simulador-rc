/**
 * The frame-cadence sampler is wired into the page, and nothing else in the page moved.
 *
 * The sampler itself is pure and tested in `tests/app/perf.test.ts`; what cannot be mounted in
 * Node is the page. `FrameSampler` has to be started by the keyboard the page already listens to,
 * fed once a frame from the **host's own clock**, and shown in the HUD that already exists — and
 * the cheap ways to get that wrong are: a second listener, a `P` smuggled into the pilot's key map
 * so it also moves the aircraft, a sampler that measures the physics-clamped `elapsed` instead of
 * the real interval, rows that reach the document at frame rate instead of HUD rate, or a viewer
 * whose constructor grew an argument to be asked how big its buffer is.
 *
 * The documentation half of the close is here for the same reason: the statements this task
 * reconciles were stale text, and text is what keeps them true or false. The input close (T6) is
 * pinned here the same way, beside the page it documents.
 */

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { AIRCRAFT } from '../../src/app/flight';
import { KEY_ACTIONS, Pilot } from '../../src/app/input';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');

const MAIN = read('../../src/app/main.ts');
const HUD = read('../../src/app/hud.ts');
const INDEX = read('../../index.html');
const README = read('../../README.md');
const VITE = read('../../vite.config.ts');
const PLAN = read('../../docs/plan.md');
const ADR = read('../../docs/adr/0005-model-fidelity-and-appearance.md');

/** The block of `main.ts` from one listener to the next, so a call site has a home. */
function listenerSource(event: string, next: string): string {
  const start = MAIN.indexOf(`addEventListener('${event}'`);
  expect(start, `main.ts has no ${event} listener`).toBeGreaterThan(0);
  const end = MAIN.indexOf(next, start);
  expect(end, `main.ts has no ${next} after the ${event} listener`).toBeGreaterThan(start);
  return MAIN.slice(start, end);
}

/** The frame callback, from its declaration to the line that asks for the next one. */
function frameSource(): string {
  const start = MAIN.indexOf('const frame = (');
  expect(start, 'main.ts no longer has a frame callback').toBeGreaterThan(0);
  const end = MAIN.indexOf('host.scheduleFrame(frame)', start);
  expect(end).toBeGreaterThan(start);
  return MAIN.slice(start, end);
}

describe('P starts a measurement from the keyboard the page already has', () => {
  it('uses the existing keydown listener, and does not add a second one', () => {
    expect(MAIN.match(/addEventListener\('keydown'/g) ?? []).toHaveLength(1);
    const keyboard = listenerSource('keydown', "addEventListener('keyup'");
    expect(keyboard, 'the keydown listener does not know P').toMatch(/PERF_KEY/);
  });

  it('starts the run before the stick is handed the key', () => {
    const keyboard = listenerSource('keydown', "addEventListener('keyup'");
    const start = keyboard.indexOf('perf.start(');
    const press = keyboard.indexOf('pilot.press(');
    expect(start, 'main.ts never starts a run').toBeGreaterThan(0);
    // Before `pilot.press`, and P is not a flight key: see the next test.
    expect(press).toBeGreaterThan(0);
    expect(start).toBeLessThan(press);
    // The five-key branch chain (`C`, `M`, `P`) cannot have swallowed the flight keys.
    expect(keyboard).toMatch(/pilot\.press\(event\.code\);/);
  });

  it('keeps P out of the pilot and out of the key map', () => {
    expect(KEY_ACTIONS.KeyP).toBeUndefined();
    // And the press is inert in the pilot: no throttle, no flap, no reset request.
    const pilot = new Pilot(AIRCRAFT);
    pilot.press('KeyP');
    expect(pilot.throttle).toBe(0);
    expect(pilot.flap).toBe(0);
    expect(pilot.takeReset()).toBe(false);
  });

  it('starts the run with the host clock, the aircraft and the real frame size', () => {
    const started = /perf\.start\(([\s\S]*?)\);/.exec(MAIN);
    expect(started, 'main.ts no longer starts a run').not.toBeNull();
    const args = (started as RegExpExecArray)[1] as string;
    // The injected clock — never a clock of the sampler's own.
    expect(args).toMatch(/host\.now\(\)/);
    // The aircraft the owner is flying, so a result cannot outlive its label.
    expect(args).toMatch(/selected\.label/);
    // The CSS viewport and the actual WebGL drawing buffer, read at the press.
    expect(args).toMatch(/cssWidth:\s*window\.innerWidth/);
    expect(args).toMatch(/cssHeight:\s*window\.innerHeight/);
    expect(args).toMatch(/bufferWidth:\s*canvas\.width/);
    expect(args).toMatch(/bufferHeight:\s*canvas\.height/);
  });
});

describe('the frame feeds the sampler and the HUD shows it', () => {
  it('samples every frame from the same host clock the frame already read', () => {
    const frame = frameSource();
    expect(frame).toMatch(/const now = host\.now\(\);/);
    const sample = /perf\.sample\(([^)]*)\);/.exec(frame);
    expect(sample, 'the frame does not sample').not.toBeNull();
    expect(((sample as RegExpExecArray)[1] as string).trim()).toBe('now');
    // Never the clamped `elapsed`: a 250 ms cap would report a stutter as a good frame.
    expect(frame).not.toMatch(/perf\.sample\(elapsed\)/);
    // Raw frame to frame, before the frame's own work: it is the interval that is measured.
    expect(frame.indexOf('perf.sample(')).toBeLessThan(frame.indexOf('if (now - lastHud'));
  });

  it('puts the three rows in the HUD that exists, at the cadence it already runs at', () => {
    const frame = frameSource();
    const hud = frame.slice(frame.indexOf('if (now - lastHud'));
    expect(hud).toMatch(/hud\.update\(/);
    expect(hud).toMatch(/hudRows\(readings,/);
    expect(hud, 'the perf rows do not reach the HUD').toMatch(/\.\.\.perfRows\(/);
    // One DOM write per HUD tick: the sampler cannot update the panel at frame rate.
    expect(frame.match(/hud\.update\(/g) ?? []).toHaveLength(1);
    // No new panel and no change to the overlay: the rows are data, appended by main.
    expect(INDEX).not.toMatch(/id="(?:perf|fps|frame)(?:-[a-z]+)?"/);
    expect(HUD).not.toMatch(/perf/i);
  });

  it('cancels the run in flight wherever the page changes the view or the flight', () => {
    const resizeStart = MAIN.indexOf('const resize = (');
    expect(resizeStart, 'main.ts no longer resizes the viewer').toBeGreaterThan(0);
    const resize = MAIN.slice(resizeStart, MAIN.indexOf("addEventListener('resize'", resizeStart));
    expect(resize, 'a resize does not cancel the run').toMatch(/perf\.cancel\('resize'\)/);
    expect(resize).toMatch(/viewer\.resize\(window\.innerWidth, window\.innerHeight\)/);

    const keyboard = listenerSource('keydown', "addEventListener('keyup'");
    const aircraft = MAIN.slice(
      MAIN.indexOf('new SelectorPanel('),
      MAIN.indexOf("addEventListener('keyup'"),
    );
    expect(aircraft, 'an aircraft change does not cancel the run').toMatch(
      /perf\.cancel\('aircraft'\)/,
    );

    const resetStart = MAIN.indexOf('if (pilot.takeReset())');
    expect(resetStart, 'main.ts no longer handles a reset').toBeGreaterThan(0);
    const reset = MAIN.slice(resetStart, MAIN.indexOf('if (pilot.windOn', resetStart));
    expect(reset, 'a reset does not cancel the run').toMatch(/perf\.cancel\('reset'\)/);
  });
});

describe('the disconnect announcement reuses the HUD and its flag styling', () => {
  it('passes the pilot’s notice into the one HUD update, at the HUD’s own cadence', () => {
    const frame = frameSource();
    const hud = frame.slice(frame.indexOf('if (now - lastHud'));
    expect(hud).toMatch(/hud\.update\(/);
    // The row is data the pilot owns, handed to the rows the HUD already builds —
    // never a second DOM write and never a write at frame rate.
    expect(hud).toMatch(/pilot\.deviceNotice/);
    expect(frame.match(/hud\.update\(/g) ?? []).toHaveLength(1);
    expect(frame.match(/pilot\.deviceNotice/g) ?? []).toHaveLength(1);
  });

  it('adds no panel and no overlay for it', () => {
    // The `#error` overlay the page already has is for a missing WebGL context; the
    // failsafe gets a row, not a dialog.
    expect(INDEX).not.toMatch(/id="(?:notice|disconnect|gamepad|input)(?:-[a-z]+)?"/);
    expect(INDEX).not.toMatch(/class="(?:notice|warning|failsafe)"/);
    // And the flag is still the overlay's single styling path.
    expect(HUD).toMatch(/if \(row\.flag === true\) \{\s*value\.className = 'flag';/);
  });
});

describe('the viewer and the physics are untouched by the measurement', () => {
  it('constructs and drives the viewer exactly as it did', () => {
    const built = /new Viewer\(([\s\S]*?)\);/.exec(MAIN);
    expect(built, 'main.ts no longer constructs a Viewer').not.toBeNull();
    expect(((built as RegExpExecArray)[1] as string).replace(/\s+/g, ' ').trim()).toBe(
      'canvas, flight.aircraft, () => flight.atmosphere',
    );
    expect(MAIN).toMatch(
      /viewer\.render\(\s*flight\.state,\s*Math\.min\(Math\.max\(elapsed, 0\), MAX_FRAME_SECONDS\),\s*flight\.controls,\s*flight\.damage,?\s*\)/,
    );
    // No new door into the renderer: the buffer size comes from the canvas the page owns.
    expect(MAIN).not.toMatch(/viewer\.renderer|viewer\.canvas|viewer\.gl\b/);
  });

  it('leaves the keys, the sound and the reset wired as they were', () => {
    const keyboard = listenerSource('keydown', "addEventListener('keyup'");
    // The gesture that unlocks the sound is still the first thing the listener does.
    expect(keyboard.indexOf('audio.unlock()')).toBeLessThan(keyboard.indexOf('event.repeat'));
    expect(keyboard).toMatch(/event\.code === CAMERA_KEY[\s\S]*viewer\.cycleCamera\(\)/);
    // An aircraft change is one seam, shared by the selector panel and the `M` key.
    const seam = MAIN.slice(MAIN.indexOf('new SelectorPanel('), MAIN.indexOf("addEventListener('keyup'"));
    expect(seam).toMatch(/viewer\.setAircraft\(aircraft\)/);
    expect(seam).toMatch(/audio\.setAircraft\(aircraft\)/);
    expect(seam).toMatch(/pilot\.useAircraft\(aircraft\)/);
    expect(seam).toMatch(/pilot\.centre\(\)/);

    const keyup = MAIN.slice(MAIN.indexOf("addEventListener('keyup'"));
    expect(keyup).toMatch(/pilot\.release\(event\.code\)/);

    const frame = frameSource();
    expect(frame).toMatch(/audio\.update\(/);
    expect(frame).toMatch(/audio\.reset\(\)/);
  });
});

describe('the documentation the close reconciles', () => {
  it('stops saying the repository ships no texture and that the Cub is a Ranger', () => {
    expect(README).not.toMatch(/No texture is shipped/);
    expect(README).not.toMatch(/Cub-proportioned Ranger/);
    expect(README).not.toMatch(/until the Cub's own three-view is drawn/);
    expect(INDEX).not.toMatch(/until the PA-18's own are modelled/);
    expect(VITE).not.toMatch(/ships no binary asset/);
  });

  it('declares the P protocol in the page legend and in the README', () => {
    expect(INDEX).toMatch(/<b>P<\/b> measures 8 s of frame time/);
    expect(README).toMatch(/8 s of frame time/);
    expect(README).toMatch(/drawing buffer/);
    expect(README).toMatch(/1920/);
    // Both aircraft, and the hardware the number is recorded against.
    expect(README).toMatch(/Ranger V2 1220[\s\S]{0,800}PA-18 Super Cub 1700/);
    expect(README).toMatch(/GPU/);
  });

  it('no longer promises an integrated-GPU budget or an edge distance that is not built', () => {
    expect(PLAN).not.toMatch(/integrated GPU/i);
    expect(PLAN).toMatch(/owner's machine/);
    expect(PLAN).toMatch(/1080p/);
    expect(PLAN).toMatch(/30 m/);
    expect(ADR).toMatch(/[Ee]dge distance[^.]*not built/);
  });
});

describe('the help text the input close reconciles', () => {
  it('keeps every key in the page legend, with the behaviour the keys have', () => {
    for (const key of ['W/S', 'A/D', 'F', 'B', 'G', 'R', 'M', 'C', 'I', 'P']) {
      expect(INDEX, `the legend no longer names ${key}`).toContain(`<b>${key}</b>`);
    }
    // The arrows are the elevator stick and the ailerons, and say which way they go.
    expect(INDEX).toMatch(/nose down \/ <b>&darr;<\/b> nose up/);
    expect(INDEX).toMatch(/<b>&larr;\/&rarr;<\/b> aileron/);
    expect(INDEX).toMatch(/<b>A\/D<\/b> rudder \/ nose wheel/);
    expect(INDEX).toMatch(/<b>C<\/b> camera: chase/);
    expect(INDEX).toMatch(/<b>P<\/b> measures 8 s of frame time/);
    // The throttle is a lever that ramps while held; "notches" alone was a half truth.
    expect(INDEX).toMatch(/throttle: one notch, ramps while held, stays put/);
    // And a calibrated device flies beside the keys, with its lost-device failsafe stated.
    expect(INDEX).toMatch(/device: a calibrated radio or controller flies beside the keys/);
    expect(INDEX).toMatch(/lost device: sticks centre, throttle closes, the HUD announces/);
    // The panel closes two ways, and the legend says what `Esc` undoes.
    expect(INDEX).toMatch(/<b>Esc<\/b> closes it &mdash; <b>Esc<\/b> puts the previous device back/);
    // The eyes on the calibration panel get the same rule as the code: a radio's
    // throttle is a lever, so it has no centre endpoint to capture.
    expect(INDEX).toMatch(/radio's throttle is[\s\S]{0,60}a lever with a low and a high end and no centre/);
  });

  it('states the keyboard/device arbitration and the console ratchet as they now behave', () => {
    // The old sentence said the keys never overwrite a device, which was the opposite
    // of `Pilot.settleStick`: a held key owns its channel.
    expect(README).not.toMatch(/keys never[\s\n]+overwrite/);
    expect(README).toMatch(/a stick key owns[\s\n]+its channel \*\*only while it is held\*\*/);
    expect(README).toMatch(/falls back to the device's own[\s\n]+position/);
    expect(README).toMatch(/`W`\/`S` own the throttle only while held/);
    // The console's virtual ratchet holds, and the radio's axis is direct (S6).
    expect(README).toMatch(/throttle is a virtual ratchet/);
    expect(README).toMatch(/\*\*holds\*\* where it was left/);
    expect(README).toMatch(/radio's\*\* throttle axis is that lever, mapped directly/);
  });

  it('carries a repeatable acceptance procedure for both device classes, hardware not claimed', () => {
    expect(README).toMatch(/### Accept a real radio and a console controller \(S3\)/);
    // Both classes, by the labels the panel itself uses.
    expect(README).toMatch(/`Radio` or `Console pad`/);
    // The steps S3 names: connect, calibrate, apply, ratchet, fly, disconnect.
    expect(README).toMatch(/\*\*Connect the device\.\*\*/);
    expect(README).toMatch(/\*\*Apply and fly it\.\*\*/);
    expect(README).toMatch(/\*\*Verify the ratchet \(console\)\.\*\*/);
    expect(README).toMatch(/\*\*Verify the disconnect failsafe \(both classes\), in flight\.\*\*/);
    expect(README).toMatch(/sticks\s+centred · throttle closed · keyboard available/);
    // What the owner has to write down, so the run is evidence and not an impression.
    expect(README).toMatch(/\*\*browser and version\*\*[\s\S]{0,120}\*\*operating system\*\*[\s\S]{0,120}\*\*device model\*\*/);
    // And the repository does not pretend it ran any of it.
    expect(README).toMatch(/\*\*None of it has been run in this repository\.\*\*/);
    expect(README).toMatch(/no browser here has ever been handed a real transmitter/);
  });
});
