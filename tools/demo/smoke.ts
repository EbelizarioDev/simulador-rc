/**
 * Smoke mode: fly the demo's scripted takeoff without a human and without a TTY.
 *
 * This is the path a person and a test both use to check that the demo still
 * works. It runs the *same* `DemoFlight` and the same fixed 250 Hz `step()` the
 * interactive mode runs — one physics path, with a script instead of a keyboard
 * — prints one summary line per simulated second, and finishes on its own with
 * an exit status.
 *
 * The script is a takeoff the way the takeoff scenario flies one: full throttle
 * from rest, elevator neutral until the bottom of the airframe's own lift-off
 * band (1.15 x the derived 1 g stall speed), then half up to rotate and hold the
 * climb; a gentle left turn later, so the run also exercises roll and yaw. The
 * lift-off is not scripted — it is the first second the model reports every wheel
 * clear of the strip, which is what makes this a check on the airframe rather
 * than a check on an animation.
 */

import { FIXED_STEP_SECONDS } from '../../src/core/simulation';
import { flapPosition, hasFlaps } from '../../src/core/aircraft';
import type { ControlInputs } from '../../src/core/forces';
import type { DemoFlight, Readings } from './flight';

/** Displayed and reported seconds are the core's own step, rounded once. */
export const STEPS_PER_SECOND = Math.round(1 / FIXED_STEP_SECONDS);

/** Simulated seconds the smoke run flies when the flag names none. */
export const DEFAULT_SMOKE_SECONDS = 20;

/** The multiple of the 1 g stall speed the scripted rotation starts at. */
export const SMOKE_ROTATION_MULTIPLE = 1.15;

/** The rotation input: half of the elevator's travel, the takeoff scenario's. */
export const SMOKE_ROTATION_ELEVATOR = 0.5;

/**
 * The climb input once the wheels are clear: a fifth of the elevator's travel.
 *
 * Deliberately much less than the rotation input. Holding the rotation input
 * after lift-off makes the model *zoom* — measured, half up held from the wheels
 * leaving takes it to 42 deg of pitch and 7.8 m/s before it settles — which is
 * the airframe answering a stick nobody would keep holding, not a takeoff. A
 * fifth up is the stick a pilot relaxes to: measured, the model settles into a
 * 2-3 m/s climb between 11 and 12.5 m/s, nose 13-18 deg up.
 */
export const SMOKE_CLIMB_ELEVATOR = 0.1;

/** The gentle left turn window, simulated seconds. */
export const SMOKE_TURN_START_SECONDS = 12;
export const SMOKE_TURN_END_SECONDS = 13.2;

/** Aileron held during that window: left, 0.25 of travel. */
export const SMOKE_TURN_AILERON = -0.25;

/** What the smoke run measured, for the caller's exit status and for a test. */
export interface SmokeResult {
  /** Simulated seconds asked for and flown. */
  readonly seconds: number;
  /** Core steps taken; `seconds * STEPS_PER_SECOND` on a clean run. */
  readonly steps: number;
  /** First simulated second the model reported every wheel clear, or null. */
  readonly liftOffSecond: number | null;
  /** Lowest wheel's height above the strip at the end, metres. */
  readonly finalAltitudeM: number;
}

/**
 * The scripted pilot: a pure function of what the instruments read, so the run
 * has no hidden state and two runs are byte-identical.
 *
 * `flap` is the lever the script holds for the whole run, 0 = clean. It is a
 * parameter and not a default hidden here because a flaps-down run is only
 * meaningful on an airframe that declares flaps, and `runSmoke` refuses the other
 * combination through the core's own `flapPosition`.
 */
export function scriptedControls(readings: Readings, flap = 0): ControlInputs {
  const rotationSpeed = readings.stallSpeedMs * SMOKE_ROTATION_MULTIPLE;
  const rotating = readings.airspeed >= rotationSpeed;
  const turning =
    readings.time >= SMOKE_TURN_START_SECONDS && readings.time < SMOKE_TURN_END_SECONDS;
  return {
    throttle: 1,
    elevator: readings.airborne
      ? SMOKE_CLIMB_ELEVATOR
      : rotating
        ? SMOKE_ROTATION_ELEVATOR
        : 0,
    aileron: turning ? SMOKE_TURN_AILERON : 0,
    rudder: 0,
    flap,
  };
}

/** A token padded to a fixed column, so the report reads as a table. */
function column(token: string, width: number): string {
  return token.padStart(width);
}

/** A number that never prints `-0.0`, so the report has no cosmetic noise. */
function number(value: number, digits: number): string {
  return Number(value.toFixed(digits)).toFixed(digits);
}

/**
 * One summary line, in stable `key=value` tokens a test can parse.
 *
 * `flapped` decides whether the flap column exists at all, and it comes from the
 * airframe (`hasFlaps`), never from the lever: a report whose columns move breaks
 * every consumer that parses it or compares it with the last one, so an airframe
 * that declares no flaps keeps exactly the columns it always printed — and one
 * that declares flaps prints the lever, clean or not.
 */
function summaryLine(second: number, readings: Readings, flapped: boolean): string {
  const degrees = 180 / Math.PI;
  return [
    column(`${second}s`, 4),
    column(`wheels=${readings.airborne ? 'air' : 'ground'}`, 12),
    column(`ias=${number(readings.airspeed, 1)}`, 7),
    column(`alt=${number(readings.altitude, 2)}`, 8),
    column(`vs=${number(readings.verticalSpeed, 2)}`, 8),
    column(`pitch=${number(readings.pitch * degrees, 1)}`, 9),
    column(`bank=${number(readings.bank * degrees, 1)}`, 9),
    column(`hdg=${Math.round((readings.heading * degrees) % 360).toString().padStart(3, '0')}`, 7),
    column(`aoa=${number(readings.angleOfAttack * degrees, 1)}`, 6),
    column(`thr=${Math.round(readings.controls.throttle * 100)}%`, 6),
    column(`elev=${number(readings.controls.elevator, 2)}`, 9),
    column(`ail=${number(readings.controls.aileron, 2)}`, 8),
    column(`rud=${number(readings.controls.rudder, 2)}`, 8),
    column(`brk=${readings.brakes > 0 ? 'on' : 'off'}`, 7),
    ...(flapped ? [column(`flap=${number(readings.controls.flap ?? 0, 2)}`, 9)] : []),
    column(`stalled=${readings.stalled ? 'yes' : 'no'}`, 12),
  ].join(' ');
}

/**
 * The column line the report has always printed, byte for byte, so an airframe
 * with no flaps is compared with the old report and comes out identical.
 */
const HEADER_COLUMNS =
  '#   t        wheels    ias     alt       vs    pitch     bank     hdg    aoa    thr     elev      ail      rud     brk      stalled';

/** The same line plus the flap column, for an airframe that declares flaps. */
const HEADER_COLUMNS_FLAPPED =
  '#   t        wheels    ias     alt       vs    pitch     bank     hdg    aoa    thr     elev      ail      rud     brk     flap      stalled';

/** The four header lines, then the run. Written before the first step. */
function writeHeader(write: (line: string) => void, flapped: boolean): void {
  write('# simulador-rc terminal demo - smoke mode');
  write(
    `# fixed ${STEPS_PER_SECOND} Hz core step, still air, scripted: full throttle, rotate at ` +
      `${SMOKE_ROTATION_MULTIPLE.toFixed(2)} Vs, climb, left turn at ${SMOKE_TURN_START_SECONDS} s`,
  );
  write('# one summary line per simulated second; t=0 is the state before the first step');
  write(flapped ? HEADER_COLUMNS_FLAPPED : HEADER_COLUMNS);
}

/**
 * Fly the scripted run for `seconds` simulated seconds, writing the report as it
 * goes. The report carries no wall-clock anywhere, so the same arguments always
 * produce the same bytes.
 *
 * `flap` is the lever the whole run holds, 0 = clean. It is resolved through the
 * airframe before the first step, so a flaps-down run of an airframe that declares
 * no flaps is refused with the core's own message instead of flying clean and
 * reporting a flap it never had.
 *
 * The report's columns come from the airframe too: the flap column is printed by
 * an airframe that declares flaps and omitted by one that does not, so the Ranger's
 * report stays the exact bytes its consumers already parse.
 */
export function runSmoke(
  flight: DemoFlight,
  seconds: number,
  write: (line: string) => void,
  flap = 0,
): SmokeResult {
  const steps = Math.round(seconds * STEPS_PER_SECOND);
  const lever = flapPosition(flight.aircraft, flap);
  const flapped = hasFlaps(flight.aircraft);
  writeHeader(write, flapped);

  let liftOffSecond: number | null = null;
  write(summaryLine(0, flight.readings(), flapped));

  for (let index = 1; index <= steps; index += 1) {
    flight.controls = scriptedControls(flight.readings(), lever);
    flight.stepOnce();

    if (index % STEPS_PER_SECOND === 0) {
      const second = index / STEPS_PER_SECOND;
      const readings = flight.readings();
      if (liftOffSecond === null && readings.airborne) {
        liftOffSecond = second;
      }
      write(summaryLine(second, readings, flapped));
    }
  }

  const final = flight.readings();
  if (liftOffSecond === null && final.airborne) {
    liftOffSecond = Math.round(final.time);
  }
  write(
    `-- ${seconds.toFixed(1)} s simulated (${steps} steps), ` +
      `${liftOffSecond === null ? 'never left the strip' : `lift-off at t=${liftOffSecond} s`}, ` +
      `lowest wheel ${final.altitude.toFixed(2)} m above the strip at the end`,
  );

  return {
    seconds,
    steps,
    liftOffSecond,
    finalAltitudeM: final.altitude,
  };
}
