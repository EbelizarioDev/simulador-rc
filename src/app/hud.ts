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
 * The flap row has a second rule of its own: it shows the **setting** a pilot
 * would name — `clean`, or the name the data file gave the stop — and the
 * deflection in degrees the airframe's own chord and throw give. It shows the
 * lever only where the lever is between two stops nobody declared, because a
 * number the flying pilot cannot see on his transmitter is not a setting. And an
 * airframe that declares no flaps gets no row at all: a row reading `clean`
 * forever would be a lie about an aircraft that has none.
 *
 * The angle of attack reads `--` while parked, for the reason the terminal demo
 * documents: a parked airframe in a crosswind has no flight path to measure, so
 * `atan2(w, u)` would report noise as if it were an angle.
 *
 * **One row is the disconnect announcement (S7).** When the pilot loses the radio or
 * the console it was flying, its failsafe centres the sticks and closes the lever;
 * this row says which device went and that the keyboard is still there. It is the
 * same `flag` styling the stalled-wing row wears and the same panel — no second
 * element, no overlay, no clock — and its text is the pilot's, so an announcement
 * that has not been cleared yet is still on screen when the device comes back.
 *
 * **One row is the progress notice (M9, T3).** A browser that keeps no progress, a
 * write that failed and a stored record this page will not write over are all said
 * in one flagged row labelled `Progreso`, carrying the keeper's own sentence. Like
 * the disconnect it is a value the page reads at the HUD's cadence: nothing here
 * formats a reason, and the flight is never interrupted by one.
 *
 * **Two rows say which aircraft this is.** `Aircraft` names the model the owner
 * selected, so he can never be unsure which one he is looking at. `Mesh` names the
 * model whose *shapes* are being drawn — each airframe's own since T4, so the two rows
 * agree and neither apologises: the Cub is a Cub, not a Cub-proportioned Ranger. The
 * row still reads the shapes from the profile the renderer built them from, so a future
 * airframe that had to fall back on another model's shapes would be named as such
 * rather than passed off as its own. The gear row reads the wheel the airframe has
 * (`wheelIds`), not the tricycle's trio.
 */

import type { CameraMode } from '../render/cameras';
import { shapeProfileFor } from '../render/geometry';
import {
  FLAP_SETTINGS,
  flapDeflectionRad,
  flapPosition,
  flapSettingPosition,
  hasFlaps,
  wheelIds,
  type Aircraft,
} from '../core/aircraft';
import { aircraftLabel } from '../data/aircraft/registry';
import { MAX_DIAGNOSIS_LINES } from '../diagnosis/engine';
import type { Finding } from '../diagnosis/types';
import { AIRCRAFT } from './flight';
import { configurationEntryOf } from './configuration';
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

/**
 * The name of the setting the lever is in: `clean` at 0, and each declared setting
 * under the name the data file gave it, at its own stop. A lever held between two
 * stops is not a setting the airframe declares, so it says where it is instead of
 * rounding to the nearest one and reporting a stop the pilot never selected.
 *
 * `tools/demo/hud.ts` carries the same rule for the terminal HUD: the two HUDs are
 * separate entry points whose readings are held equal by
 * `tests/render/readings.test.ts`, so the rule that names a setting is written the
 * same way on both sides rather than exported across them.
 */
export function flapSettingName(aircraft: Aircraft, lever: number): string {
  if (lever === 0) {
    return 'clean';
  }
  for (const setting of FLAP_SETTINGS) {
    if (lever === flapSettingPosition(aircraft, setting)) {
      return setting;
    }
  }
  return `lever ${lever.toFixed(2)}`;
}

/**
 * The label the disconnect announcement wears. It names the pilot's input channel
 * rather than an error: the flight is still flying, on the keyboard.
 */
export const INPUT_ROW_LABEL = 'INPUT';

/**
 * The label the diagnosis rows wear (M8, S5). It is the debrief's own word, so the explanation the
 * pilot reads in free flight is recognisably the one the debrief gives him after a lesson.
 */
export const DIAGNOSIS_ROW_LABEL = 'Diagnóstico';

/**
 * The diagnosis as HUD rows: one flagged row per finding, in the engine's order (earliest cause
 * first) and never more than `MAX_DIAGNOSIS_LINES`. Flagged on purpose — that is the panel's warning
 * styling and the group that stays on screen with a closed menu, because an explanation of what just
 * happened is worth more than the instrument it would have covered.
 *
 * These rows carry no lifetime of their own: the engine reads the flight's five-second buffer, so a
 * row disappears when its cause leaves that buffer, five seconds after the pilot could first see it.
 * There is no timer and no clock here, only the recording.
 */
export function diagnosisRows(findings: readonly Finding[]): readonly HudRow[] {
  return findings.slice(0, MAX_DIAGNOSIS_LINES).map(({ text }) => ({ label: DIAGNOSIS_ROW_LABEL, value: text, flag: true }));
}

/**
 * The label the storage notice wears (M9, T3, S7). The pilot's own word for what it is about, so
 * a browser that keeps no progress says so where he already reads the instruments.
 */
export const PROGRESS_ROW_LABEL = 'Progreso';

/**
 * The keeper's notice as HUD rows (M9, T3, S7): one flagged row when there is something to say
 * about the progress — the browser keeps nothing, the last attempt could not be saved, or a stored
 * record could not be read — and no row at all when there is not.
 *
 * It is the same `flag` the stalled wing, the lost device and the diagnosis wear, so it is drawn in
 * the panel's always group and a closed menu cannot hide it; it is the keeper's own sentence, so
 * the wording lives where the reason does and this function only says where it goes.
 */
export function progressRow(notice: string | null): readonly HudRow[] {
  return notice === null ? [] : [{ label: PROGRESS_ROW_LABEL, value: notice, flag: true }];
}

/**
 * The disconnect announcement as one flagged row: the text is `Pilot`'s
 * (`disconnectNotice`), and this function only says where it goes and how it is
 * styled — the `flag` the overlay already draws in its warning class.
 */
export function inputNoticeRow(notice: string): HudRow {
  return { label: INPUT_ROW_LABEL, value: notice, flag: true };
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
function gearState(readings: Readings, aircraft: Aircraft): string {
  const word = (off: boolean): string => (off ? 'UP' : 'DOWN');
  const ids = wheelIds(aircraft);
  // The solver's order is the two mains, then the third wheel the layout names:
  // `nose` on a tricycle, `tail` on a taildragger.
  const third = ids[2] ?? 'nose';
  const mainsUp = readings.wheels.mainLeft === true && readings.wheels.mainRight === true;
  const thirdUp = readings.wheels[third] === true;
  const anyUp = ids.some((id) => readings.wheels[id] === true);
  const state = readings.airborne
    ? 'AIRBORNE'
    : readings.altitude < -BELOW_STRIP_TOLERANCE_M
      ? 'BELOW THE STRIP (tumbled)'
      : anyUp
        ? `ROTATING (${third} off)`
        : 'ON THE STRIP';
  return `${third} ${word(thirdUp)}   mains ${word(mainsUp)}   ${state}`;
}

/**
 * What the model on the screen *is*.
 *
 * The renderer builds each airframe from its own shape profile — the Ranger's stations and
 * cabin, the Cub's drawing-measured ones (`src/render/geometry.ts`) — so the shapes on the
 * screen are the selected aircraft's own. The row names them from that profile rather than
 * from a label the app keeps in step by hand: if an airframe ever fell back to another
 * model's shapes, this is the row that would say so, because `shapeProfileFor` throws for an
 * airframe no profile claims instead of drawing one silently.
 */
function meshRow(aircraft: Aircraft): HudRow {
  const profile = shapeProfileFor(aircraft);
  return { label: 'Mesh', value: `${profile.label} shapes` };
}

/** One contextual line; a healthy flight adds no permanent HUD clutter. */
export function flightStatusRow(crashed: boolean, restarted: boolean, propellerLost = false): HudRow | undefined {
  if (crashed) return { label: 'Flight', value: 'Crashed — press R to restart' };
  if (propellerLost) return { label: 'Flight', value: 'Propeller lost — glide and land' };
  if (restarted) return { label: 'Flight', value: 'Restarted on the strip' };
  return undefined;
}

/** Every instrument line, in the order the overlay shows them. */
export function hudRows(
  readings: Readings,
  camera: CameraMode,
  aircraft: Aircraft = AIRCRAFT,
  inputNotice?: string,
): readonly HudRow[] {
  const rows: HudRow[] = [];
  rows.push({
    label: 'Aircraft',
    value: `${aircraftLabel(aircraft)}   [M: next aircraft]`,
  });
  rows.push(meshRow(aircraft));
  if (inputNotice !== undefined) {
    // Above the instruments, because it explains them: the sticks it reports are
    // centred and the lever it reports is closed. It stays until the pilot resets,
    // which is why it is a value and not a message with a lifetime of its own.
    rows.push(inputNoticeRow(inputNotice));
  }
  const configuration = configurationEntryOf(aircraft);
  if (configuration !== undefined) {
    // What the axes changed, read from the contract: the label and the derived
    // values the data side computed at load, never numbers typed here.
    rows.push({
      label: 'Config',
      value: `${configuration.configuration.label}   [N: next configuration]`,
    });
    rows.push({
      label: 'Derived',
      value: `${fixed(configuration.derived.wingLoading, 1)} kg/m\u00b2   stall ${fixed(
        configuration.derived.stallSpeed,
        1,
      )} m/s`,
    });
  }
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
  if (hasFlaps(aircraft)) {
    const lever = flapPosition(aircraft, readings.controls.flap ?? 0);
    rows.push({
      label: 'Flaps',
      value: `${flapSettingName(aircraft, lever)}   ${fixed(
        degrees(flapDeflectionRad(aircraft, lever)),
        1,
      )}\u00b0`,
    });
  }
  rows.push({ label: 'Gear', value: gearState(readings, aircraft) });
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

/**
 * Where a row is drawn. The page starts with the few rows a pilot reads every
 * second (`always`) and a toolbar; the rest sit behind a button each.
 *
 * - `always`: airspeed, altitude, every flagged row (a stall, a lost device, a
 *   diagnosis — they must never be hidden by a closed menu) and the frame-time
 *   measurement, which the owner just asked for with `P`.
 * - `aircraft`: which aircraft, which shapes, which configuration and its derived
 *   values — the rows the Aircraft menu explains.
 * - `instruments`: everything else.
 */
export type RowGroup = 'always' | 'aircraft' | 'instruments';

const ALWAYS_LABELS: readonly string[] = ['Airspeed', 'Altitude'];
const AIRCRAFT_LABELS: readonly string[] = ['Aircraft', 'Mesh', 'Config', 'Derived'];
const FRAME_ROW_PREFIX = 'Frame ';

/** The group a row belongs to. */
export function rowGroup(row: HudRow): RowGroup {
  if (row.flag === true || ALWAYS_LABELS.includes(row.label) || row.label.startsWith(FRAME_ROW_PREFIX)) {
    return 'always';
  }
  return AIRCRAFT_LABELS.includes(row.label) ? 'aircraft' : 'instruments';
}

/** The rows split by group, each in the order `hudRows` gave them. */
export function groupRows(rows: readonly HudRow[]): Readonly<Record<RowGroup, readonly HudRow[]>> {
  const groups: Record<RowGroup, HudRow[]> = { always: [], aircraft: [], instruments: [] };
  for (const row of rows) {
    groups[rowGroup(row)].push(row);
  }
  return groups;
}

/** The targets the groups are drawn into; a missing one falls back to the main panel. */
export interface HudTargets {
  readonly aircraft?: HTMLElement;
  readonly instruments?: HTMLElement;
}

/** The DOM half: one text line per row, rebuilt only when the frame updates. */
export class HudOverlay {
  private readonly element: HTMLElement;

  private readonly targets: HudTargets;

  constructor(element: HTMLElement, targets: HudTargets = {}) {
    this.element = element;
    this.targets = targets;
  }

  update(rows: readonly HudRow[]): void {
    const groups = groupRows(rows);
    const main: HudRow[] = [...groups.always];
    for (const group of ['aircraft', 'instruments'] as const) {
      const target = this.targets[group];
      if (target === undefined) {
        main.push(...groups[group]);
      } else {
        this.draw(target, groups[group]);
      }
    }
    this.draw(this.element, main);
  }

  private draw(element: HTMLElement, rows: readonly HudRow[]): void {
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
    element.replaceChildren(fragment);
  }
}
