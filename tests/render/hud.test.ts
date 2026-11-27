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

import { describe, expect, it } from 'vitest';

import { STILL_AIR } from '../../src/core/atmosphere';
import { NEUTRAL_CONTROLS } from '../../src/core/forces';
import { rotateBodyToWorld, vec3 } from '../../src/core/frames';
import { contactOffsets } from '../../src/core/ground';
import { initialState } from '../../src/core/simulation';
import { AIRCRAFT, stripState, windyAir } from '../../src/app/flight';
import { hudRows, type HudRow } from '../../src/app/hud';
import { ceilingAlpha, readingsFrom, type Readings } from '../../src/app/readings';

function parked(air = STILL_AIR): Readings {
  return readingsFrom(AIRCRAFT, stripState(AIRCRAFT), NEUTRAL_CONTROLS, 0, air);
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
});
