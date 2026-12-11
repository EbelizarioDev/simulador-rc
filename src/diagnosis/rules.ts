/**
 * The five diagnosis rules (M8). Each reads only the frame fields it declares in `cites`.
 * Aft CG is not here: the CG is fixed in the model, so no recorded quantity could back it.
 */

import { thrustAvailableNewtons } from '../core/aircraft';
import type { TelemetryFrame } from '../sim/telemetry';
import { degrees, fixed, plain } from './format';
import { DIAGNOSIS_THRESHOLDS as T } from './thresholds';
import type { DiagnosisRule } from './types';

const heightOf = (frame: TelemetryFrame): number => -frame.position.z;

/** First index that is on the strip after an airborne one, or null (same rule as the lessons). */
function touchdownIndex(frames: readonly TelemetryFrame[]): number | null {
  for (let index = 1; index < frames.length; index += 1) {
    if (heightOf(frames[index]!) <= T.groundHeightM && heightOf(frames[index - 1]!) > T.groundHeightM) return index;
  }
  return null;
}

/** First stretch where `holds` is true on consecutive frames for at least `minSeconds`. */
function sustained(
  frames: readonly TelemetryFrame[],
  holds: (frame: TelemetryFrame) => boolean,
  minSeconds: number,
): { start: number; end: number } | null {
  let start = -1;
  for (let index = 0; index <= frames.length; index += 1) {
    const on = index < frames.length && holds(frames[index]!);
    if (on && start < 0) start = index;
    if (!on && start >= 0) {
      const end = index - 1;
      if (frames[end]!.time - frames[start]!.time >= minSeconds) return { start, end };
      start = -1;
    }
  }
  return null;
}

/** Component of a world (north, east) vector across the runway, m/s or m. */
const across = (north: number, east: number, headingRad: number): number =>
  -north * Math.sin(headingRad) + east * Math.cos(headingRad);

const stall: DiagnosisRule = {
  id: 'stall',
  cites: ['angleOfAttack', 'airspeed', 'channels'],
  evaluate(frames, { aircraft }) {
    const limit = aircraft.lift.alphaStall;
    const run = sustained(frames, (frame) => frame.angleOfAttack > limit, T.stallMinSeconds);
    if (run === null) return null;
    let peak = 0;
    for (let index = run.start; index <= run.end; index += 1) peak = Math.max(peak, frames[index]!.angleOfAttack);
    const first = frames[run.start]!;
    return {
      ruleId: 'stall',
      time: first.time,
      text: `Entraste en pérdida: ángulo de ataque ${fixed(degrees(peak), 1)}° sobre un límite de ${fixed(degrees(limit), 1)}°, a ${fixed(first.airspeed, 1)} m/s, con el elevador en ${fixed(first.channels.elevator, 2)}.`,
    };
  },
};

const excessSink: DiagnosisRule = {
  id: 'excess-sink',
  cites: ['velocity', 'position'],
  evaluate(frames) {
    const touch = touchdownIndex(frames);
    if (touch === null) return null;
    const touchTime = frames[touch]!.time;
    let sink = 0;
    for (let index = 0; index <= touch; index += 1) {
      const frame = frames[index]!;
      if (frame.time >= touchTime - T.sinkWindowSeconds) sink = Math.max(sink, frame.velocity.z);
    }
    if (sink <= T.maxSinkRateMs) return null;
    return {
      ruleId: 'excess-sink',
      time: touchTime,
      text: `Tocaste con ${fixed(sink, 2)} m/s de descenso; el límite es ${plain(T.maxSinkRateMs)}.`,
    };
  },
};

const crosswind: DiagnosisRule = {
  id: 'crosswind',
  cites: ['wind', 'position', 'sideslip'],
  evaluate(frames, { runwayHeadingRad }) {
    let strongest = 0;
    let peakSideslip = 0;
    let leftAt: number | null = null;
    for (const frame of frames) {
      strongest = Math.max(strongest, Math.abs(across(frame.wind.x, frame.wind.y, runwayHeadingRad)));
      peakSideslip = Math.max(peakSideslip, Math.abs(frame.sideslip));
      const offset = Math.abs(across(frame.position.x, frame.position.y, runwayHeadingRad));
      if (leftAt === null && offset > T.maxOffsetM) leftAt = frame.time;
    }
    if (strongest <= T.crosswindMinMs || leftAt === null) return null;
    return {
      ruleId: 'crosswind',
      time: leftAt,
      text: `El viento cruzado de ${fixed(strongest, 1)} m/s te sacó del eje de pista por más de ${plain(T.maxOffsetM)} m, con ${fixed(degrees(peakSideslip), 1)}° de derrape.`,
    };
  },
};

const thrustLost: DiagnosisRule = {
  id: 'thrust-lost',
  cites: ['damage', 'thrust', 'throttle', 'airspeed'],
  evaluate(frames, { aircraft }) {
    const lost = (frame: TelemetryFrame): boolean => {
      const { damage } = frame;
      if (!damage.modelled) return false;
      if (!(damage.zones.propeller > 0 || damage.zones.motorMount > 0)) return false;
      if (!(frame.throttle > 0.1)) return false;
      return frame.thrust < T.thrustShortfallFraction * thrustAvailableNewtons(aircraft, frame.throttle, frame.airspeed);
    };
    const run = sustained(frames, lost, T.thrustLostMinSeconds);
    if (run === null) return null;
    const first = frames[run.start]!;
    const motor = first.damage.modelled && first.damage.zones.motorMount > first.damage.zones.propeller;
    return {
      ruleId: 'thrust-lost',
      time: first.time,
      text: `Tras el daño en ${motor ? 'el soporte del motor' : 'la hélice'} el empuje cayó a ${fixed(first.thrust, 1)} N con el acelerador al ${fixed(first.throttle * 100, 0)} %.`,
    };
  },
};

const approachSlow: DiagnosisRule = {
  id: 'approach-slow',
  cites: ['airspeed', 'position'],
  evaluate(frames) {
    const touch = touchdownIndex(frames);
    if (touch === null) return null;
    const touchTime = frames[touch]!.time;
    let slowest = Number.POSITIVE_INFINITY;
    for (let index = 0; index <= touch; index += 1) {
      const frame = frames[index]!;
      if (frame.time >= touchTime - T.approachWindowSeconds) slowest = Math.min(slowest, frame.airspeed);
    }
    if (!(slowest < T.minApproachAirspeedMs)) return null;
    return {
      ruleId: 'approach-slow',
      time: touchTime,
      text: `Llegaste lento a la toma: ${fixed(slowest, 1)} m/s en los ${plain(T.approachWindowSeconds)} s previos; el mínimo es ${plain(T.minApproachAirspeedMs)}.`,
    };
  },
};

/** The registry, in tie-break order. */
export const DIAGNOSIS_RULES: readonly DiagnosisRule[] = Object.freeze([
  stall,
  excessSink,
  crosswind,
  thrustLost,
  approachSlow,
]);
