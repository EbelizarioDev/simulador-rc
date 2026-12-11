/**
 * The diagnosis contract (M8, ADR-0003).
 *
 * A rule explains a flight from the telemetry buffer and may cite only quantities the frame
 * carries. Each rule declares the frame fields it cites; `tests/unit/diagnosis.test.ts` proves
 * both that those fields exist in a real frame and that the rule reads nothing else.
 */

import type { Aircraft } from '../core/aircraft';
import type { TelemetryFrame } from '../sim/telemetry';

/** A field of the telemetry frame, the only things a rule may cite. */
export type FrameField = keyof TelemetryFrame;

/** What a rule needs besides the frames: the airframe it flew and the strip it flew over. */
export interface DiagnosisContext {
  readonly aircraft: Aircraft;
  /** Runway heading, radians clockwise from north (the lessons fly north, 0). */
  readonly runwayHeadingRad: number;
}

/** One explanation: which rule, when the cause began, and the sentence the pilot reads. */
export interface Finding {
  readonly ruleId: string;
  /** Simulated time of the frame the cause is pinned to, seconds. */
  readonly time: number;
  readonly text: string;
}

export interface DiagnosisRule {
  readonly id: string;
  /** The frame fields this rule reads (the frame's `time` stamp is always allowed). */
  readonly cites: readonly FrameField[];
  /** The finding for this buffer, or null when the rule does not apply. */
  readonly evaluate: (frames: readonly TelemetryFrame[], context: DiagnosisContext) => Finding | null;
}
