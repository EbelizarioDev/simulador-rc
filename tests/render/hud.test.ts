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
import { vec3 } from '../../src/core/frames';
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

  it('reads "rotating" when only the nose wheel is off the plane', () => {    const state = initialState({
      position: vec3(0, 0, -0.143),
      velocity: vec3(9, 0, 0),
      // 0.12 rad nose up: the quaternion takes the half angle.
      attitude: { w: Math.cos(0.06), x: 0, y: Math.sin(0.06), z: 0 },
    });
    const readings = readingsFrom(AIRCRAFT, state, NEUTRAL_CONTROLS, 0, STILL_AIR);
    expect(readings.wheels.nose).toBe(true);
    expect(readings.wheels.mainLeft).toBe(false);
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
    expect(row(hudRows(parked(STILL_AIR), 'chase'), 'Wind').value).toContain('off');
    expect(row(hudRows(parked(windyAir()), 'chase'), 'Wind').value).toContain('on');
  });

  it('prints a compass heading and a signed vertical speed', () => {
    const rows = hudRows(flying(vec3(0, 12, 2)), 'chase');
    expect(row(rows, 'Heading').value).toMatch(/^0\d\d\u00b0$/);
    expect(row(rows, 'Vertical speed').value).toContain('-');
    expect(row(rows, 'Altitude').value).toContain('m');
  });
});
