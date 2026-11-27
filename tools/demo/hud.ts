/**
 * The HUD: instruments, a text attitude indicator and the key legend.
 *
 * Plain ANSI and plain characters on purpose. There is no renderer yet (that is
 * milestone M2), so the point of this file is that the owner can *see* the
 * attitude and read the numbers that matter while flying with the keyboard:
 * airspeed against stall speed, height above the strip, vertical speed, pitch
 * and bank, heading, the three control positions, the gear state and the brake.
 *
 * The attitude display is a grid of characters in view degrees: a cell is sky or
 * ground depending on which side of the horizon line it falls on. The line's
 * slope is `tan(bank)` and its centre is offset by `-pitch`, which is exactly the
 * picture a horizon makes when the airframe under it pitches and banks — roll
 * right and the right end of the horizon climbs, pitch up and the whole horizon
 * drops below the fixed reference.
 */

import {
  WIND_MEAN,
  WIND_TURBULENCE,
  type DemoFlight,
  type Readings,
} from './flight';
import { KEY_LEGEND_LINE } from './input';
import {
  FLAP_SETTINGS,
  flapDeflectionRad,
  flapPosition,
  flapSettingPosition,
  hasFlaps,
  wheelIds,
  type Aircraft,
} from '../../src/core/aircraft';
import { aircraftLabel } from '../../src/data/aircraft/registry';
import { magnitude } from '../../src/core/frames';

const DEGREES = 180 / Math.PI;
const RADIANS = Math.PI / 180;

/** Attitude grid: nine rows by thirty-three columns, a cell every 2.5 degrees. */
const ATTITUDE_ROWS = 9;
const ATTITUDE_COLUMNS = 33;
const CELL_DEGREES = 2.5;

/** The bank the picture stops tilting at: `tan(90°)` is not a horizon. */
const MAX_DRAWABLE_BANK_DEGREES = 75;

/** Convert radians to degrees, for the numbers the HUD prints. */
export function degrees(radians: number): number {
  return radians * DEGREES;
}

/** A fixed-width right-aligned number. */
function fixed(value: number, digits: number, width: number): string {
  return value.toFixed(digits).padStart(width, ' ');
}

/** A fixed-width number that always shows its sign, and never prints `-0.0`. */
function signed(value: number, digits: number, width: number): string {
  const rounded = Number(value.toFixed(digits));
  const text = rounded.toFixed(digits);
  return (rounded >= 0 ? `+${text}` : text).padStart(width, ' ');
}

/**
 * The name of the setting the lever is in: `clean` at 0, and each declared setting
 * under the name the data file gave it, at its own stop. A lever held between two
 * stops is not a setting the airframe declares, so it says where it is instead of
 * rounding to the nearest one and reporting a stop nobody selected.
 *
 * `src/app/hud.ts` carries the same rule for the overlay: the two HUDs are separate
 * entry points whose readings are held equal by `tests/render/readings.test.ts`, so
 * the rule that names a setting is written the same way on both sides rather than
 * exported across them.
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

/** A compass heading: three digits, 000 at north. */
function compass(radians: number): string {
  const degrees = Math.round(radians * DEGREES) % 360;
  return (degrees < 0 ? degrees + 360 : degrees).toString().padStart(3, '0');
}

/** One line of the artificial horizon, row 0 at the top. */
function attitudeRow(row: number, pitchDegrees: number, slope: number): string {
  const elevation = ((ATTITUDE_ROWS - 1) / 2 - row) * CELL_DEGREES;
  let line = '';
  for (let column = 0; column < ATTITUDE_COLUMNS; column += 1) {
    const horizontal = (column - (ATTITUDE_COLUMNS - 1) / 2) * CELL_DEGREES;
    const horizon = slope * horizontal - pitchDegrees;
    if (Math.abs(elevation - horizon) <= CELL_DEGREES / 2) {
      line += '-';
    } else if (elevation > horizon) {
      line += ' '; // sky
    } else {
      line += '#'; // ground
    }
  }
  return line;
}

/**
 * The text artificial horizon: nine rows, sky above the horizon line and ground
 * below it, with the fixed aircraft reference drawn at the centre.
 */
export function attitudeRows(pitchRadians: number, bankRadians: number): string[] {
  const pitchDegrees = pitchRadians * DEGREES;
  const bankDegrees = Math.min(
    MAX_DRAWABLE_BANK_DEGREES,
    Math.max(-MAX_DRAWABLE_BANK_DEGREES, bankRadians * DEGREES),
  );
  const slope = Math.tan(bankDegrees * RADIANS);
  const rows: string[] = [];
  for (let row = 0; row < ATTITUDE_ROWS; row += 1) {
    rows.push(attitudeRow(row, pitchDegrees, slope));
  }

  // The aircraft reference: a centre dot with two wing stubs, drawn over the
  // picture so the pilot can read the horizon's offset and tilt against it.
  const centreRow = Math.floor(ATTITUDE_ROWS / 2);
  const centreColumn = Math.floor(ATTITUDE_COLUMNS / 2);
  const reference = rows[centreRow] as string;
  const cells = reference.split('');
  cells[centreColumn] = '+';
  for (const offset of [-4, -3, -2, 2, 3, 4]) {
    const column = centreColumn + offset;
    if (column >= 0 && column < ATTITUDE_COLUMNS) {
      cells[column] = '=';
    }
  }
  rows[centreRow] = cells.join('');
  return rows;
}

/** How the gear reads: which wheels are off the plane, and what that means. */
function gearState(readings: Readings, aircraft: Aircraft): string {
  const word = (off: boolean): string => (off ? 'UP  ' : 'DOWN');
  // The solver's order is the two mains, then the third wheel the layout names.
  // Reading the tricycle's `nose` off a taildragger is what made its own wheel
  // invisible, so the wheel is asked for rather than assumed.
  const third = wheelIds(aircraft)[2] ?? 'nose';
  const mainsUp = readings.wheels.mainLeft === true && readings.wheels.mainRight === true;
  const anyUp = wheelIds(aircraft).some((id) => readings.wheels[id] === true);
  const state = readings.airborne
    ? 'AIRBORNE'
    : anyUp
      ? `ROTATING (${third} off)`
      : 'ON THE STRIP';
  return `${third} ${word(readings.wheels[third] === true)} mains ${word(mainsUp)} -> ${state}`;
}

/** The wind line: the mean and the gust envelope when it is on, "off" when it is not. */
function windLine(readings: Readings, windOn: boolean): string {
  const mean = magnitude(WIND_MEAN);
  if (!windOn) {
    return `  WIND  off  (G: the model wind, ${mean.toFixed(1)} m/s from ${compass(
      Math.atan2(-WIND_MEAN.y, -WIND_MEAN.x),
    )} deg plus seeded gusts)`;
  }
  const from = Math.atan2(-readings.wind.y, -readings.wind.x);
  return `  WIND  mean ${fixed(mean, 1, 4)} m/s toward ${compass(Math.atan2(WIND_MEAN.y, WIND_MEAN.x))} deg, gusts ${WIND_TURBULENCE.toFixed(1)} m/s RMS  -  now ${fixed(readings.windSpeed, 1, 4)} m/s from ${compass(from)} deg`;
}

/** The whole frame, ready to write to the terminal (the caller homes the cursor). */
export function renderScreen(flight: DemoFlight, windOn: boolean): string {
  const readings = flight.readings();
  // A parked airframe in a crosswind sees that wind from the side, so `atan2(w,
  // u)` has no flight-path direction to measure and reads noise (measured, 165
  // deg at rest under the demo's wind). The number is honest about the air, not
  // about the wing, so it is shown as not-defined until there is motion.
  const alphaMeaningful = readings.airborne || readings.groundSpeed > 0.2;
  const lines: string[] = [];
  lines.push(
    ' SIMULADOR-RC - terminal demo - strip 360/000 - physics 250 Hz, display 25 Hz',
  );
  lines.push(` AIRCRAFT ${aircraftLabel(flight.aircraft)}   (M: next aircraft)`);
  lines.push(` ${'-'.repeat(76)}`);
  lines.push(
    `  IAS ${fixed(readings.airspeed, 1, 6)} m/s ${fixed(
      readings.airspeed / readings.stallSpeedMs,
      2,
      4,
    )} Vs     ALT ${fixed(readings.altitude, 2, 6)} m     VS ${signed(
      readings.verticalSpeed,
      2,
      6,
    )} m/s`,
  );
  lines.push(
    `  PITCH ${signed(degrees(readings.pitch), 1, 5)} deg   BANK ${signed(
      degrees(readings.bank),
      1,
      5,
    )} deg   HDG ${compass(readings.heading)} deg   AOA ${
      alphaMeaningful ? `${signed(degrees(readings.angleOfAttack), 1, 4)} deg` : ' -- deg'
    }`,
  );
  lines.push(
    `  THR ${fixed(readings.controls.throttle * 100, 0, 3)}%   ELEV ${signed(
      readings.controls.elevator,
      2,
      5,
    )}   AIL ${signed(readings.controls.aileron, 2, 5)}   RUD ${signed(
      readings.controls.rudder,
      2,
      5,
    )}   BRK ${readings.brakes > 0.001 ? `on ${fixed(readings.brakes * 100, 0, 3)}%` : 'off'}`,
  );
  lines.push(`  GEAR  ${gearState(readings, flight.aircraft)}   THRUST ${fixed(readings.thrust, 1, 5)} N`);
  if (hasFlaps(flight.aircraft)) {
    // Only an airframe that declares flaps gets this line: a FLAPS row reading
    // `clean` forever would be a lie about an aircraft that has none.
    const lever = flapPosition(flight.aircraft, readings.controls.flap ?? 0);
    lines.push(
      `  FLAPS ${flapSettingName(flight.aircraft, lever).padEnd(8)}${
        fixed(degrees(flapDeflectionRad(flight.aircraft, lever)), 1, 5)
      } deg`,
    );
  }
  lines.push(windLine(readings, windOn));
  lines.push(` ${'-'.repeat(76)}`);
  lines.push(
    `  ATTITUDE  (text horizon, +-${((ATTITUDE_COLUMNS - 1) / 2) * CELL_DEGREES} x +-${
      ((ATTITUDE_ROWS - 1) / 2) * CELL_DEGREES
    } deg)${readings.stalled && alphaMeaningful ? '                  *** STALL ***' : ''}`,
  );
  for (const row of attitudeRows(readings.pitch, readings.bank)) {
    lines.push(`    ${row}`);
  }
  lines.push(` ${'-'.repeat(76)}`);
  lines.push(`  ${KEY_LEGEND_LINE}`);
  const thirdWheel = wheelIds(flight.aircraft)[2] ?? 'nose';
  lines.push(
    `  ${thirdWheel} wheel ${
      readings.controls.rudder === 0 ? 'centred' : 'steering'
    }   time ${fixed(readings.time, 1, 6)} s`,
  );
  return lines.join('\n');
}

