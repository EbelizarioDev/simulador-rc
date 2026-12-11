/**
 * Measurements shared by the graders of lessons 2–5. Pure functions over recorded telemetry:
 * nothing here reads the viewer, the clock or the simulation, and nothing retains or mutates
 * the caller's samples.
 */
import type { TelemetryFrame } from '../sim/telemetry';
import type { Quat } from '../core/frames';
import type { LessonAttemptContext, LessonInvalidReason, LessonRequirements } from './lesson';

/** The recorded fields the flight lessons read; full telemetry frames work too. */
export type FlightSample = Pick<TelemetryFrame, 'time' | 'position' | 'velocity' | 'attitude' | 'airspeed' | 'sideslip'>;

export const DEGREES_PER_RADIAN = 180 / Math.PI;

/** Wrap an angle to (−π, π]. */
export const wrapRadians = (angle: number): number => Math.atan2(Math.sin(angle), Math.cos(angle));

/** Height of the centre of gravity above the strip, metres (NED: up is −z). */
export const heightOf = (sample: Pick<FlightSample, 'position'>): number => -sample.position.z;

/** Nose heading (0 = north, positive toward the east), pitch (nose up positive) and bank (right wing down positive), radians. */
export function attitudeAngles({ w, x, y, z }: Quat): { headingRad: number; pitchRad: number; bankRad: number } {
  // Rotated body axes, as the world frame sees them: nose (X), right wing (Y), belly (Z).
  const nose = { x: 1 - 2 * (y * y + z * z), y: 2 * (x * y + w * z), z: 2 * (x * z - w * y) };
  const right = { y: 1 - 2 * (x * x + z * z), z: 2 * (y * z + w * x) };
  const down = { z: 1 - 2 * (x * x + y * y) };
  return {
    headingRad: Math.atan2(nose.y, nose.x),
    pitchRad: Math.asin(Math.min(1, Math.max(-1, -nose.z))),
    bankRad: Math.atan2(right.z, down.z),
  };
}

const finite = (...values: readonly number[]) => values.every(Number.isFinite);

/** The timeline starts at 0, increases strictly, has no gap above `maxGapSeconds`, and carries only finite numbers. */
export function validFlightTimeline(samples: readonly FlightSample[], maxGapSeconds: number): boolean {
  if (samples[0]?.time !== 0) return false;
  let previous: number | undefined;
  for (const { time, position: p, velocity: v, attitude: q, airspeed, sideslip } of samples) {
    if (!finite(time, p.x, p.y, p.z, v.x, v.y, v.z, q.w, q.x, q.y, q.z, airspeed, sideslip)) return false;
    if (previous !== undefined && (time <= previous || time - previous > maxGapSeconds)) return false;
    previous = time;
  }
  return true;
}

/** Why the attempt is invalid before any phase is read, in the order lesson 1 uses: conditions, then a crash. */
export function invalidReasonOf(
  context: LessonAttemptContext, required: LessonRequirements,
): Extract<LessonInvalidReason, 'conditions' | 'crashed'> | null {
  const valid = context.aircraftId === required.aircraftId && context.configurationId === required.configurationId
    && context.windOn === required.windOn && context.cameraMode === required.cameraMode;
  return !valid ? 'conditions' : context.crashed ? 'crashed' : null;
}

/** Where a lesson that starts in the air places the airframe, and how far an attempt may start from it. */
export interface StartPlacement {
  readonly northM: number;
  readonly eastM: number;
  readonly heightM: number;
  readonly airspeedMs: number;
  readonly headingDeg: number;
  readonly tolerance: {
    readonly positionM: number;
    readonly heightM: number;
    readonly airspeedMs: number;
    readonly headingDeg: number;
  };
}

/** Whether the first sample is at the declared placement, so an attempt cannot begin from a friendlier spot. */
export function startedAtPlacement(first: FlightSample, start: StartPlacement): boolean {
  const { tolerance } = start;
  const headingError = Math.abs(wrapRadians(attitudeAngles(first.attitude).headingRad - start.headingDeg / DEGREES_PER_RADIAN));
  return Math.hypot(first.position.x - start.northM, first.position.y - start.eastM) <= tolerance.positionM
    && Math.abs(heightOf(first) - start.heightM) <= tolerance.heightM
    && Math.abs(first.airspeed - start.airspeedMs) <= tolerance.airspeedMs
    && headingError * DEGREES_PER_RADIAN <= tolerance.headingDeg;
}

/** Largest departure of the height from the first sample's height, metres. */
export function maxHeightDeviation(samples: readonly FlightSample[]): number {
  const reference = heightOf(samples[0]!);
  return samples.reduce((largest, sample) => Math.max(largest, Math.abs(heightOf(sample) - reference)), 0);
}

/** Net signed change of heading over the samples, radians (right turns positive), summed sample to sample. */
export function netHeadingChange(samples: readonly FlightSample[]): number {
  let total = 0;
  let previous: number | undefined;
  for (const { attitude } of samples) {
    const heading = attitudeAngles(attitude).headingRad;
    if (previous !== undefined) total += wrapRadians(heading - previous);
    previous = heading;
  }
  return total;
}

export type TurnDirection = 'left' | 'right';

/** The side a net heading change turned toward; null when it did not turn at all. */
export const directionOf = (changeRad: number): TurnDirection | null => changeRad < 0 ? 'left' : changeRad > 0 ? 'right' : null;

/** Largest absolute bank over the samples, degrees. */
export const peakBankDegrees = (samples: readonly FlightSample[]): number =>
  samples.reduce((largest, { attitude }) => Math.max(largest, Math.abs(attitudeAngles(attitude).bankRad) * DEGREES_PER_RADIAN), 0);

/** Smallest airspeed over the samples, m/s. */
export const minAirspeed = (samples: readonly FlightSample[]): number =>
  samples.reduce((smallest, { airspeed }) => Math.min(smallest, airspeed), Number.POSITIVE_INFINITY);
