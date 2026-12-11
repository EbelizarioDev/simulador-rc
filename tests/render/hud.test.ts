/**
 * The HUD overlay.
 *
 * It is HTML on purpose: the numbers have to be legible while the aircraft is
 * small on the screen, and they have to be the same numbers the terminal demo
 * shows. Two rows carry S2's honesty requirement and are pinned here — airspeed
 * as a multiple of the derived stall speed, so the pilot judges the model against
 * its own wing, and the gear state, so "it is not rotating" is visible instead of
 * being a feeling.
 */

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { STILL_AIR } from '../../src/core/atmosphere';
import {
  FLAP_SETTINGS,
  flapDeflectionRad,
  flapSettingPosition,
  validateAircraft,
  type Aircraft,
} from '../../src/core/aircraft';
import { NEUTRAL_CONTROLS } from '../../src/core/forces';
import { rotateBodyToWorld, vec3 } from '../../src/core/frames';
import { contactOffsets, restHeight, restingPitchRad } from '../../src/core/ground';
import { FIXED_STEP_SECONDS, initialState } from '../../src/core/simulation';
import { AIRCRAFT, AppFlight, stripState, windyAir } from '../../src/app/flight';
import {
  INPUT_ROW_LABEL,
  PROGRESS_ROW_LABEL,
  groupRows,
  hudRows,
  inputNoticeRow,
  progressRow,
  rowGroup,
  type HudRow,
} from '../../src/app/hud';
import { STORAGE_UNAVAILABLE_NOTICE } from '../../src/persistence';
import { Pilot, disconnectNotice } from '../../src/app/input';
import { ceilingAlpha, readingsFrom, type Readings } from '../../src/app/readings';
import type { GamepadLike, GamepadRegistration } from '../../src/io/gamepad';
import type { ConsoleAxes, ReportProfile } from '../../src/io/reports';

/** The airframe that has the flaps, read through the loader the app itself uses. */
const PA18: Aircraft = validateAircraft(
  JSON.parse(
    readFileSync(
      new URL('../../src/data/aircraft/pa18-super-cub-1700.json', import.meta.url),
      'utf8',
    ),
  ),
);

/** A registered console, from the synthetic authored fixture the io tests use. */
const CONSOLE_PAD = 'synthetic-console';
const CONSOLE_PROFILE = (
  JSON.parse(
    readFileSync(new URL('../fixtures/hid/console.json', import.meta.url), 'utf8'),
  ) as { readonly profile: ReportProfile<ConsoleAxes> }
).profile;
const CONSOLE_REGISTRATION: GamepadRegistration = {
  kind: 'console',
  padId: CONSOLE_PAD,
  profile: CONSOLE_PROFILE,
};

/** A console whose throttle stick is fully up: the ratchet winds on while it holds. */
const CONSOLE_PUSHED: GamepadLike = {
  index: 0,
  id: CONSOLE_PAD,
  connected: true,
  axes: [0.5, 0.9, 0.5, 0.5],
};

const DEGREES = 180 / Math.PI;

/**
 * `clean` and every stop the PA-18's own `settingsMm` names, read out of the
 * airframe rather than written here: no angle is hardcoded in this test.
 */
function flapStops(aircraft: Aircraft): readonly (readonly [string, number])[] {
  return [
    ['clean', 0],
    ...FLAP_SETTINGS.map(
      (setting) => [setting, flapSettingPosition(aircraft, setting)] as const,
    ),
  ];
}

function parked(air = STILL_AIR): Readings {
  return readingsFrom(AIRCRAFT, stripState(AIRCRAFT), NEUTRAL_CONTROLS, 0, air);
}

/**
 * The HUD lines of any airframe, parked, with the lever set where a pilot put it.
 * The airframe is handed to `hudRows` because a row says which setting the lever
 * is in, and only the airframe knows what its settings are called.
 */
function rowsAt(aircraft: Aircraft, flap: number): readonly HudRow[] {
  return hudRows(
    readingsFrom(
      aircraft,
      stripState(aircraft),
      { ...NEUTRAL_CONTROLS, flap },
      0,
      STILL_AIR,
    ),
    'chase',
    aircraft,
  );
}

function flying(velocity = vec3(12, 0, -1.5)): Readings {
  return readingsFrom(
    AIRCRAFT,
    initialState({ position: vec3(0, 0, -40), velocity }),
    NEUTRAL_CONTROLS,
    0,
    STILL_AIR,
  );
}

function row(rows: readonly HudRow[], label: string): HudRow {
  const found = rows.find((candidate) => candidate.label === label);
  if (found === undefined) {
    throw new Error(`no HUD row labelled ${label}; got ${rows.map((r) => r.label).join(', ')}`);
  }
  return found;
}

describe('the HUD', () => {
  it('shows airspeed against the derived stall speed', () => {
    const readings = flying();
    const airspeed = row(hudRows(readings, 'chase'), 'Airspeed');
    expect(airspeed.value).toContain('m/s');
    expect(airspeed.value).toContain('km/h');
    expect(airspeed.value).toContain(
      `${readings.airspeedVs.toFixed(2)} Vs`,
    );
    expect(readings.airspeedVs).toBeCloseTo(readings.airspeed / readings.stallSpeedMs, 9);
  });

  it('says the wheels are on the strip or in the air, per wheel', () => {
    const strip = row(hudRows(parked(), 'chase'), 'Gear');
    expect(strip.value).toContain('ON THE STRIP');
    expect(strip.value).toContain('nose DOWN');
    expect(strip.value).toContain('mains DOWN');

    const airborne = row(hudRows(flying(), 'chase'), 'Gear');
    expect(airborne.value).toContain('AIRBORNE');
  });

  it('reads "rotating" when only the nose wheel is off the plane', () => {
    // 0.12 rad of nose-up, and the CG at the height that puts the MAINS on the
    // plane rather than a hand-picked one. That derivation is not decoration: the
    // state used to be written at z = -0.143 (the resting height plus a centimetre)
    // and the nose 0.456 m ahead of the CG, which lifted the nose 55 mm and left
    // the mains rolling; with the owner's 0.12 m nose arm the same attitude lifts it
    // 14 mm, and the old height had the mains 8.2 mm off the plane — the HUD said
    // AIRBORNE, which is the reading this test refuses to let it invent.
    const pitch = 0.12;
    // The quaternion takes the half angle, about +Y: nose up in body axes.
    const attitude = { w: Math.cos(pitch / 2), x: 0, y: Math.sin(pitch / 2), z: 0 };
    const plantedMainsZ = rotateBodyToWorld(attitude, contactOffsets(AIRCRAFT).mainLeft).z;
    const state = initialState({
      position: vec3(0, 0, -plantedMainsZ),
      velocity: vec3(9, 0, 0),
      attitude,
    });
    const readings = readingsFrom(AIRCRAFT, state, NEUTRAL_CONTROLS, 0, STILL_AIR);
    expect(readings.wheels.nose).toBe(true);
    expect(readings.wheels.mainLeft).toBe(false);
    expect(readings.wheels.mainRight).toBe(false);
    expect(readings.airborne).toBe(false);
    const gear = row(hudRows(readings, 'chase'), 'Gear');
    expect(gear.value).toContain('ROTATING');
  });

  it('says a buried airframe is below the strip, not parked on it', () => {
    // The ground model deliberately does not solve a contact deeper than 5 mm, so
    // an airframe that tumbled onto its back rests with a wheel under the plane.
    const state = initialState({
      position: vec3(0, 0, -0.1),
      attitude: { w: Math.cos(-0.3), x: 0, y: Math.sin(-0.3), z: 0 },
    });
    const readings = readingsFrom(AIRCRAFT, state, NEUTRAL_CONTROLS, 0, STILL_AIR);
    expect(readings.altitude).toBeLessThan(0);
    expect(readings.airborne).toBe(false);
    const gear = row(hudRows(readings, 'chase'), 'Gear');
    expect(gear.value).toContain('BELOW THE STRIP');
  });

  it('does not invent an angle of attack while parked', () => {
    const angles = row(hudRows(parked(windyAir()), 'chase'), 'Angle of attack');
    expect(angles.value).toBe('--');
    const moving = row(hudRows(flying(), 'chase'), 'Angle of attack');
    expect(moving.value).toContain('\u00b0');
  });

  it('flags a stalled wing', () => {
    const alpha = ceilingAlpha(AIRCRAFT) + 0.05;
    const stalled = readingsFrom(
      AIRCRAFT,
      initialState({
        position: vec3(0, 0, -40),
        velocity: vec3(
          9 * Math.cos(alpha),
          0,
          9 * Math.sin(alpha),
        ),
      }),
      NEUTRAL_CONTROLS,
      0,
      STILL_AIR,
    );
    expect(stalled.stalled).toBe(true);
    const flag = hudRows(stalled, 'chase').find((candidate) => candidate.flag === true);
    expect(flag?.label).toBe('STALL');
    expect(hudRows(flying(), 'chase').some((candidate) => candidate.flag === true)).toBe(
      false,
    );
  });

  it('shows the throttle, the three stick positions and the brake', () => {
    const readings = readingsFrom(
      AIRCRAFT,
      initialState({ position: vec3(0, 0, -40), velocity: vec3(12, 0, 0) }),
      { throttle: 0.5, elevator: 0.25, aileron: -0.5, rudder: 0.125 },
      0.75,
      STILL_AIR,
    );
    const rows = hudRows(readings, 'chase');
    expect(row(rows, 'Throttle').value).toContain('50');
    expect(row(rows, 'Sticks').value).toContain('+0.25');
    expect(row(rows, 'Sticks').value).toContain('-0.50');
    expect(row(rows, 'Sticks').value).toContain('+0.13');
    expect(row(rows, 'Brakes').value).toContain('75');
  });

  it('names the camera view and the wind state', () => {
    expect(row(hudRows(parked(), 'cockpit'), 'Camera').value).toContain('cockpit');
    expect(row(hudRows(parked(), 'side'), 'Camera').value).toContain('side');
    expect(row(hudRows(parked(), 'chase'), 'Camera').value).toContain('chase');
    expect(row(hudRows(parked(STILL_AIR), 'chase'), 'Wind').value).toContain('off');
    expect(row(hudRows(parked(windyAir()), 'chase'), 'Wind').value).toContain('on');
  });

  it('labels the free view, with the mouse it is driven by', () => {
    const free = row(hudRows(parked(), 'free'), 'Camera');
    expect(free.value).toContain('free');
    expect(free.value).toContain('left-drag');
    expect(free.value).toContain('wheel');
    expect(free.value).toContain('right-drag');
    // The cycle hint lists the four views in the order `C` walks them.
    expect(free.value).toContain('chase \u00b7 cockpit \u00b7 side \u00b7 free');
  });

  it('prints a compass heading and a signed vertical speed', () => {
    const rows = hudRows(flying(vec3(0, 12, 2)), 'chase');
    expect(row(rows, 'Heading').value).toMatch(/^0\d\d\u00b0$/);
    expect(row(rows, 'Vertical speed').value).toContain('-');
    expect(row(rows, 'Altitude').value).toContain('m');
  });

  it('has no flap row at all on an airframe that declares no flaps', () => {
    // A row that said `clean` forever would be a lie about an airframe that has no
    // flaps, so the Ranger gets no row rather than a placeholder one.
    const rows = hudRows(parked(), 'chase');
    expect(rows.some((candidate) => /flap/i.test(candidate.label))).toBe(false);
    expect(rows.some((candidate) => /flap/i.test(candidate.value))).toBe(false);
  });

  it('gives an airframe with flaps a flap row, beside the other control surfaces', () => {
    const rows = rowsAt(PA18, 0);
    const flap = row(rows, 'Flaps');
    // Label style is the panel's, and the row sits with `Sticks` and `Throttle`:
    // one capitalised word, right after the surfaces it belongs to.
    expect(flap.label).toBe('Flaps');
    expect(rows.findIndex((candidate) => candidate.label === 'Flaps')).toBe(
      rows.findIndex((candidate) => candidate.label === 'Sticks') + 1,
    );
  });

  it('names the flap setting, not the lever, and states its deflection in degrees', () => {
    for (const [name, stop] of flapStops(PA18)) {
      const value = row(rowsAt(PA18, stop), 'Flaps').value;
      expect(value, name).toContain(name);
      // The angle is the airframe's own: `asin(throw / c')`, through the core.
      const degrees = flapDeflectionRad(PA18, stop) * DEGREES;
      expect(value, name).toContain(`${degrees.toFixed(1)}\u00b0`);
      // And never the other stop's name: `clean` must not read like `landing`.
      for (const [other, otherStop] of flapStops(PA18)) {
        if (other !== name && otherStop !== stop) {
          expect(value, `${name} reads as ${other}`).not.toContain(other);
        }
      }
    }
    // The declared stops really are two readings, not one label twice.
    expect(flapDeflectionRad(PA18, flapSettingPosition(PA18, 'takeoff'))).toBeLessThan(
      flapDeflectionRad(PA18, flapSettingPosition(PA18, 'landing')),
    );
  });
});

/**
 * The flap lever, from the keyboard: `F` is the one key that moves it, it walks
 * the airframe's own declared settings and nothing else, and a press steps it
 * once even if the browser repeats the key.
 */
describe('the flap lever on the keyboard', () => {
  it('steps clean, then every declared setting, then clean again', () => {
    const pilot = new Pilot(PA18);
    const stops = flapStops(PA18).map(([, stop]) => stop);
    const seen = [pilot.flap];
    for (let press = 0; press < stops.length + 1; press += 1) {
      pilot.press('KeyF');
      pilot.release('KeyF');
      seen.push(pilot.flap);
    }
    // Wrapped: one full cycle returns to clean and on to the first setting.
    expect(seen).toEqual([...stops, stops[0], stops[1]]);
    expect(stops[1]).toBe(flapSettingPosition(PA18, 'takeoff'));
    expect(stops[2]).toBe(flapSettingPosition(PA18, 'landing'));
  });

  it('does not skip a setting while the key repeats, and steps once per press', () => {
    const pilot = new Pilot(PA18);
    // A held key: the browser's `keydown` repeats, `src/app/main.ts` drops
    // `event.repeat`, and the pilot treats a still-held key as the same press.
    pilot.press('KeyF');
    pilot.press('KeyF');
    pilot.press('KeyF');
    expect(pilot.flap).toBe(flapSettingPosition(PA18, 'takeoff'));
    pilot.release('KeyF');
    pilot.press('KeyF');
    expect(pilot.flap).toBe(flapSettingPosition(PA18, 'landing'));
  });

  it('leaves the lever on the control input the core is handed', () => {
    const pilot = new Pilot(PA18);
    pilot.press('KeyF');
    expect(pilot.controls().flap).toBe(flapSettingPosition(PA18, 'takeoff'));
    // Not read back out of the renderer or the HUD: it is the pilot's own state.
    expect(pilot.controls().flap).toBe(pilot.flap);
  });

  it('does nothing at all on an airframe without flaps', () => {
    const pilot = new Pilot();
    expect(pilot.flap).toBe(0);
    for (let press = 0; press < 3; press += 1) {
      pilot.press('KeyF');
      pilot.release('KeyF');
    }
    expect(pilot.flap).toBe(0);
    expect(pilot.controls().flap).toBe(0);
  });

  it('puts the lever back to clean on a reset, with the stick', () => {
    const pilot = new Pilot(PA18);
    pilot.press('ArrowRight');
    pilot.press('KeyF');
    pilot.release('KeyF');
    expect(pilot.flap).toBeGreaterThan(0);
    pilot.centre();
    expect(pilot.flap).toBe(0);
    expect(pilot.controls().flap).toBe(0);
    expect(pilot.aileron).toBe(0);
    // And the reset the viewer runs puts the flight itself back to clean.
    const flight = new AppFlight();
    flight.reset();
    expect(flight.controls.flap).toBe(0);
  });
});

/**
 * Which aircraft the owner is flying, said out loud.
 *
 * Two rows carry this slice's honesty requirement: the airframe's own name, so he
 * can never be unsure which model he selected, and the name of the model whose
 * *shapes* the renderer draws — each airframe's **own** since T4, because
 * `src/render/geometry.ts` builds the Cub from the owner's drawing (its stations, its
 * 41.2° windshield, its round cowl, its drawn tail and its single-colour livery) rather
 * than scaling the Ranger's shapes to the Cub's dimensions. So the row names the model
 * being drawn and no longer disclaims it: a Cub passing itself off as a PA-18 was the lie
 * this row existed to prevent, and the shapes stopped being the lie.
 */
describe('the HUD names the aircraft it is flying', () => {
  it('names the selected airframe, and the model whose shapes are drawn', () => {
    const ranger = rowsAt(AIRCRAFT, 0);
    expect(row(ranger, 'Aircraft').value).toContain('Ranger V2 1220');
    const rangerMesh = row(ranger, 'Mesh');
    expect(rangerMesh.value).toContain('Ranger V2 1220');
    expect(rangerMesh.value).not.toContain('not modelled');
    expect(rangerMesh.flag).toBeUndefined();

    const cub = rowsAt(PA18, 0);
    expect(row(cub, 'Aircraft').value).toContain('PA-18 Super Cub 1700');
    const cubMesh = row(cub, 'Mesh');
    // Since T4 the Cub's shapes are the Cub's own, so the row names it — and it is no
    // longer the Ranger's model with an apology attached.
    expect(cubMesh.value).toContain('PA-18 Super Cub 1700');
    expect(cubMesh.value).not.toContain('Ranger');
    expect(cubMesh.value).not.toContain('not modelled');
    expect(cubMesh.flag).toBeUndefined();
    // The two rows agree, which is the whole point: what is on screen is what is flown.
    expect(cubMesh.value).toBe(`${row(cub, 'Aircraft').value.split('   [')[0]} shapes`);
  });

  it('reads the gear off the wheel that airframe has, not the tricycle trio', () => {
    expect(row(rowsAt(AIRCRAFT, 0), 'Gear').value).toContain('nose DOWN');
    expect(row(rowsAt(PA18, 0), 'Gear').value).toContain('tail DOWN');
  });
});

/**
 * Switching airframe in the browser's flight.
 *
 * The switch is a reset onto the strip with the new airframe: time zero, at rest,
 * sticks centred and the flaps up. Carrying the old state across would fly a
 * nose-up Ranger attitude on PA-18 gear, and a lever position the new aircraft may
 * not even declare — which the core refuses rather than ignoring.
 */
describe('switching aircraft in the browser flight', () => {
  it('puts the new airframe on the strip at rest, sticks centred and flaps up', () => {
    const flight = new AppFlight();
    flight.controls = { throttle: 0.8, elevator: 0.4, aileron: -0.3, rudder: 0.2, flap: 0 };
    flight.brakes = 1;
    for (let step = 0; step < 250; step += 1) {
      flight.stepOnce();
    }
    expect(flight.state.time).toBeCloseTo(1, 9);

    flight.selectAircraft(PA18);
    expect(flight.aircraft.name).toContain('PA-18');
    expect(flight.state.time).toBe(0);
    expect(flight.state.velocity).toEqual(vec3(0, 0, 0));
    expect(flight.state.rates).toEqual(vec3(0, 0, 0));
    // The new airframe's own strip state: its gear's rest height and rest pitch,
    // which for this taildragger is nose-up rather than level.
    expect(flight.state.position.z).toBeCloseTo(-restHeight(PA18), 9);
    expect(flight.state.attitude.w).toBeCloseTo(Math.cos(restingPitchRad(PA18) / 2), 12);
    expect(flight.state.attitude.y).toBeCloseTo(Math.sin(restingPitchRad(PA18) / 2), 12);
    expect(flight.controls).toEqual(NEUTRAL_CONTROLS);
    expect(flight.brakes).toBe(0);
    // And its instruments read the new airframe, finite height included.
    const readings = flight.readings();
    expect(Number.isFinite(readings.altitude)).toBe(true);
    expect(readings.altitude).toBeCloseTo(0, 6);
  });

  it('does not carry the old aircraft’s state into the one it switches to', () => {
    const flight = new AppFlight(false, PA18);
    flight.controls = { ...NEUTRAL_CONTROLS, throttle: 0.6, flap: 0.5 };
    for (let step = 0; step < 100; step += 1) {
      flight.stepOnce();
    }
    expect(flight.state.time).toBeCloseTo(100 * FIXED_STEP_SECONDS, 9);

    flight.selectAircraft(AIRCRAFT);
    // The Ranger rests level, and the PA-18's flap stop is not a position this
    // airframe can fly at all: stepping it must not throw.
    expect(flight.state.attitude.w).toBeCloseTo(1, 12);
    expect(flight.state.attitude.x).toBeCloseTo(0, 12);
    expect(flight.state.attitude.y).toBeCloseTo(0, 12);
    expect(flight.state.attitude.z).toBeCloseTo(0, 12);
    expect(flight.state.position.z).toBeCloseTo(-restHeight(AIRCRAFT), 9);
    expect(flight.controls.flap).toBe(0);
    expect(() => flight.stepOnce()).not.toThrow();
  });
});

/**
 * S7's announcement — "Centrar, cortar gas y avisar" — as the pilot sees it.
 *
 * The failsafe itself is the pilot's and is pinned in
 * `tests/render/gamepad.test.ts`; what this file pins is that it reaches the screen
 * through the panel that already exists: one **flagged** row, in the styling the
 * stalled-wing row uses, carrying the lost device's id and the three things the
 * failsafe did. No second panel, no overlay, no clock: the row is a value the HUD
 * reads at its own 25 Hz, so it is still there when the device comes back — an
 * announcement that vanished on reattach could be missed inside one HUD period.
 */
describe('a lost device is announced in the HUD', () => {
  const NOTICE = disconnectNotice('synthetic-radio');

  it('says which device went and what the failsafe did, word for word', () => {
    expect(NOTICE).toBe(
      '"synthetic-radio" lost \u00b7 sticks centred \u00b7 throttle closed \u00b7 keyboard available',
    );
    expect(INPUT_ROW_LABEL).toBe('INPUT');
  });

  it('is one flagged row in the existing panel, with no second element to keep in step', () => {
    const rows = hudRows(parked(), 'chase', AIRCRAFT, NOTICE);
    const announced = rows.filter((candidate) => candidate.label === INPUT_ROW_LABEL);
    expect(announced).toHaveLength(1);
    expect(announced[0]).toEqual({ label: 'INPUT', value: NOTICE, flag: true });
    // The same `flag` the overlay already renders with its `.flag` class: `STALL`
    // is the other row that wears it, and this one is styled by nothing new.
    expect(inputNoticeRow(NOTICE)).toEqual(announced[0]);
    expect(rows.filter((candidate) => candidate.flag === true)).toEqual([announced[0]]);
  });

  it('sits at the top of the panel, above the instruments it explains', () => {
    const rows = hudRows(parked(), 'chase', AIRCRAFT, NOTICE);
    expect(rows.findIndex((candidate) => candidate.label === INPUT_ROW_LABEL)).toBe(2);
    expect(rows[0]?.label).toBe('Aircraft');
    expect(rows[1]?.label).toBe('Mesh');
  });

  it('adds no row at all when no device was lost', () => {
    const rows = hudRows(parked(), 'chase', AIRCRAFT);
    expect(rows.some((candidate) => candidate.label === INPUT_ROW_LABEL)).toBe(false);
    expect(hudRows(parked(), 'chase').some((candidate) => candidate.flag === true)).toBe(false);
  });

  it('shows one row and a centred aircraft across repeated loss polls, and after reattach', () => {
    const pilot = new Pilot(AIRCRAFT, [CONSOLE_REGISTRATION]);
    pilot.pollGamepads([CONSOLE_PUSHED]);
    pilot.tick(0.5);
    expect(pilot.throttle).toBeCloseTo(0.5, 12);

    pilot.pollGamepads([]);
    const notice = pilot.deviceNotice;
    expect(notice).toBe(disconnectNotice(CONSOLE_PAD));
    for (let frame = 0; frame < 5; frame += 1) {
      pilot.pollGamepads([]);
    }
    // And the owner plugs it back in between two HUD ticks.
    pilot.pollGamepads([CONSOLE_PUSHED]);

    const readings = readingsFrom(
      AIRCRAFT,
      stripState(AIRCRAFT),
      pilot.controls(),
      0,
      STILL_AIR,
    );
    const rows = hudRows(readings, 'chase', AIRCRAFT, pilot.deviceNotice);
    expect(rows.filter((candidate) => candidate.label === INPUT_ROW_LABEL)).toHaveLength(1);
    expect(row(rows, INPUT_ROW_LABEL).value).toBe(notice ?? '');
    // The instruments agree with the failsafe: the lever row reads zero, and the
    // sticks row is centred rather than frozen where the pad died.
    expect(row(rows, 'Throttle').value).toContain('0 %');
    expect(row(rows, 'Sticks').value).toBe('elev +0.00   ail +0.00   rud +0.00');

    // The ordinary reset handling is what takes the row away.
    pilot.press('KeyR');
    expect(pilot.takeReset()).toBe(true);
    expect(pilot.deviceNotice).toBe(notice);
    pilot.centre();
    expect(pilot.deviceNotice).toBeUndefined();
    expect(
      hudRows(parked(), 'chase', AIRCRAFT, pilot.deviceNotice).some(
        (candidate) => candidate.label === INPUT_ROW_LABEL,
      ),
    ).toBe(false);
  });
});

/**
 * Menus: the page starts with the few rows read every second, and the rest sit
 * behind a toolbar button each. Warnings are never behind a closed menu.
 */
describe('the HUD rows are grouped behind menus', () => {
  const rows = (): readonly HudRow[] => hudRows(parked(), 'chase', AIRCRAFT, 'Pad lost');

  it('keeps airspeed, altitude, warnings and the frame test always visible', () => {
    const always = groupRows(rows()).always.map((row) => row.label);
    expect(always).toEqual(expect.arrayContaining(['Airspeed', 'Altitude', INPUT_ROW_LABEL]));
    expect(rowGroup({ label: 'STALL', value: 'x', flag: true })).toBe('always');
    expect(rowGroup({ label: 'Frame time', value: 'x' })).toBe('always');
  });

  it('puts the aircraft rows behind the aircraft menu and the instruments behind theirs', () => {
    const groups = groupRows(rows());
    expect(groups.aircraft.map((row) => row.label)).toEqual(
      expect.arrayContaining(['Aircraft', 'Mesh', 'Config', 'Derived']),
    );
    expect(groups.instruments.map((row) => row.label)).toEqual(
      expect.arrayContaining(['Attitude', 'Heading', 'Throttle', 'Sticks', 'Gear', 'Camera']),
    );
  });

  it('loses no row and duplicates none', () => {
    const all = rows();
    const groups = groupRows(all);
    expect(groups.always.length + groups.aircraft.length + groups.instruments.length).toBe(
      all.length,
    );
  });

  it('starts with at most a handful of rows on screen', () => {
    expect(groupRows(hudRows(parked(), 'chase', AIRCRAFT)).always.length).toBeLessThanOrEqual(3);
  });
});

/**
 * The storage notice as a HUD row (M9, T3, S7).
 *
 * A browser that keeps nothing (private mode, a refused database) must say so and keep flying:
 * one **flagged** row in the panel the page already has, labelled `Progreso`, carrying the
 * keeper's own sentence — the same `flag` styling the stalled wing and the lost device wear, no
 * second element and no overlay. When the progress is kept there is no row at all.
 */
describe('the progress notice is one flagged row in the panel already there', () => {
  it('adds no row at all when the browser keeps the progress', () => {
    expect(progressRow(null)).toEqual([]);
  });

  it('is one flagged row labelled Progreso, carrying the keeper’s own sentence', () => {
    const rows = progressRow(STORAGE_UNAVAILABLE_NOTICE);
    expect(PROGRESS_ROW_LABEL).toBe('Progreso');
    expect(rows).toEqual([{ label: 'Progreso', value: STORAGE_UNAVAILABLE_NOTICE, flag: true }]);
    // Flagged, so a closed menu can never hide it.
    expect(rowGroup(rows[0]!)).toBe('always');
    expect(groupRows(rows).always).toEqual(rows);
  });
});
