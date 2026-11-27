/**
 * The HUD overlay: the terminal demo's instruments, in HTML.
 *
 * `hudRows` is pure and returns labelled text, so the numbers can be tested in
 * Node; `HudOverlay` is the few lines of DOM that put them on the screen. That
 * split is deliberate: the row that must never drift is the airspeed one, which
 * reads the airspeed as a multiple of the airframe's **derived** stall speed, the
 * same way the terminal demo does. The owner judges the model against its own
 * wing, not against a number this file invents.
 *
 * The angle of attack reads `--` while parked, for the reason the terminal demo
 * documents: a parked airframe in a crosswind has no flight path to measure, so
 * `atan2(w, u)` would report noise as if it were an angle.
 */

import type { CameraMode } from '../render/cameras';
import type { Readings } from './readings';

const RADIANS_TO_DEGREES = 180 / Math.PI;

/** One line of the overlay. `flag` marks the one row that is a warning. */
export interface HudRow {
  readonly label: string;
  readonly value: string;
  readonly flag?: boolean;
}

function degrees(radians: number): number {
  return radians * RADIANS_TO_DEGREES;
}

/** A fixed number of decimals, or `--` if the number is not finite. */
function fixed(value: number, digits: number): string {
  return Number.isFinite(value) ? value.toFixed(digits) : '--';
}

/** A fixed number of decimals that always shows its sign, and never `-0.0`. */
function signed(value: number, digits: number): string {
  const rounded = Number(value.toFixed(digits));
  return `${rounded >= 0 ? '+' : ''}${rounded.toFixed(digits)}`;
}

/** A compass heading: three digits and a degree sign, 000 at north. */
function compass(radians: number): string {
  const degrees = Math.round(radians * RADIANS_TO_DEGREES) % 360;
  return `${(degrees < 0 ? degrees + 360 : degrees).toString().padStart(3, '0')}\u00b0`;
}

/** Whether the angle of attack means anything in this state. */
function alphaMeaningful(readings: Readings): boolean {
  return readings.airborne || readings.groundSpeed > 0.2;
}

/**
 * How far a contact point has to be under the plane before the HUD calls the
 * airframe buried instead of parked. It is the ground model's own contact
 * envelope (`src/core/ground.ts`): a wheel shallower than 5 mm is still solved as
 * touching, and a wheel deeper than that is a state no solved step of the model
 * produces. Below this, "on the strip" would be a lie about a tumbled wreck.
 */
export const BELOW_STRIP_TOLERANCE_M = 0.005;

/**
 * How the gear reads: which wheels are off the plane, and what that means.
 *
 * `BELOW THE STRIP` is not decoration. The ground model deliberately does not
 * solve a contact deeper than five millimetres (see `src/core/ground.ts`), so an
 * airframe that tumbled onto its back can rest with a contact point under the
 * plane. Without this row the HUD would say `ON THE STRIP` while the model is
 * visibly buried nose-first — which is exactly the moment a pilot is looking for
 * an explanation.
 */
function gearState(readings: Readings): string {
  const word = (off: boolean): string => (off ? 'UP' : 'DOWN');
  const mainsUp = readings.wheels.mainLeft && readings.wheels.mainRight;
  const anyUp = readings.wheels.nose || readings.wheels.mainLeft || readings.wheels.mainRight;
  const state = readings.airborne
    ? 'AIRBORNE'
    : readings.altitude < -BELOW_STRIP_TOLERANCE_M
      ? 'BELOW THE STRIP (tumbled)'
      : anyUp
        ? 'ROTATING (nose off)'
        : 'ON THE STRIP';
  return `nose ${word(readings.wheels.nose)}   mains ${word(mainsUp)}   ${state}`;
}

/** Every instrument line, in the order the overlay shows them. */
export function hudRows(readings: Readings, camera: CameraMode): readonly HudRow[] {
  const rows: HudRow[] = [];
  if (readings.stalled && alphaMeaningful(readings)) {
    rows.push({
      label: 'STALL',
      value: 'angle of attack past the wing\u2019s CL max',
      flag: true,
    });
  }

  rows.push({
    label: 'Airspeed',
    value: `${fixed(readings.airspeed, 1)} m/s   ${fixed(
      readings.airspeed * 3.6,
      0,
    )} km/h   ${fixed(readings.airspeedVs, 2)} Vs`,
  });
  rows.push({
    label: 'Altitude',
    value: `${fixed(readings.altitude, 2)} m   (lowest wheel)`,
  });
  rows.push({
    label: 'Vertical speed',
    value: `${signed(readings.verticalSpeed, 1)} m/s`,
  });
  rows.push({
    label: 'Attitude',
    value: `${signed(degrees(readings.pitch), 1)}\u00b0 pitch   ${signed(
      degrees(readings.bank),
      1,
    )}\u00b0 bank`,
  });
  rows.push({ label: 'Heading', value: compass(readings.heading) });
  rows.push({
    label: 'Angle of attack',
    value: alphaMeaningful(readings)
      ? `${signed(degrees(readings.angleOfAttack), 1)}\u00b0`
      : '--',
  });
  rows.push({
    label: 'Throttle',
    value: `${fixed(readings.controls.throttle * 100, 0)} %   thrust ${fixed(
      readings.thrust,
      1,
    )} N`,
  });
  rows.push({
    label: 'Sticks',
    value: `elev ${signed(readings.controls.elevator, 2)}   ail ${signed(
      readings.controls.aileron,
      2,
    )}   rud ${signed(readings.controls.rudder, 2)}`,
  });
  rows.push({ label: 'Gear', value: gearState(readings) });
  rows.push({
    label: 'Brakes',
    value:
      readings.brakes > 0.001 ? `on ${fixed(readings.brakes * 100, 0)} %` : 'off',
  });
  rows.push({
    label: 'Wind',
    value:
      readings.windSpeed > 0
        ? `on   ${fixed(readings.windSpeed, 1)} m/s now`
        : 'off',
  });
  rows.push({ label: 'Camera', value: cameraState(camera) });

  return rows;
}

/**
 * How the view reads: the mode, the cycle, and — in `free`, the only view with a
 * mouse — the three gestures that drive it. The gestures are named here and not
 * only in the page's legend because a camera the user has to guess at is a camera
 * they will not use.
 */
function cameraState(camera: CameraMode): string {
  const cycle = '[C: chase \u00b7 cockpit \u00b7 side \u00b7 free]';
  return camera === 'free'
    ? `${camera}   left-drag orbits \u00b7 wheel zooms \u00b7 right-drag pans   ${cycle}`
    : `${camera}   ${cycle}`;
}

/** The DOM half: one text line per row, rebuilt only when the frame updates. */
export class HudOverlay {
  private readonly element: HTMLElement;

  constructor(element: HTMLElement) {
    this.element = element;
  }

  update(rows: readonly HudRow[]): void {
    const fragment = document.createDocumentFragment();
    for (const row of rows) {
      const line = document.createElement('div');
      const label = document.createElement('span');
      label.className = 'label';
      // The panel is `white-space: pre`, so the padding lines the columns up.
      label.textContent = `${row.label.padEnd(16, ' ')}`;
      const value = document.createElement('span');
      if (row.flag === true) {
        value.className = 'flag';
      }
      value.textContent = row.value;
      line.append(label, value);
      fragment.append(line);
    }
    // Rebuilding rather than patching: the STALL row appears and disappears, and
    // a dozen short nodes at 25 Hz is not a cost worth a stale-node bug.
    this.element.replaceChildren(fragment);
  }
}
