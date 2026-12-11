import type { TelemetryFrame } from '../sim/telemetry';
import { DIAGNOSIS_RULES } from './rules';
import type { DiagnosisContext, Finding } from './types';

/** The most explanations shown at once (owner decision, docs/wayfinder/m8-diagnosis.md Q13). */
export const MAX_DIAGNOSIS_LINES = 3;

/**
 * Every rule that fires on this buffer, earliest cause first, at most three. `ruleIds` limits the
 * rules to the ones a lesson asks for; an id no rule declares is a typo and throws, never a silent
 * skip. Rules with equal times keep the registry's order.
 */
export function diagnose(
  frames: readonly TelemetryFrame[],
  context: DiagnosisContext,
  ruleIds?: readonly string[],
): Finding[] {
  if (ruleIds !== undefined) {
    for (const id of ruleIds) {
      if (!DIAGNOSIS_RULES.some((rule) => rule.id === id)) throw new Error(`Unknown diagnosis rule "${id}".`);
    }
  }
  const findings: Finding[] = [];
  for (const rule of DIAGNOSIS_RULES) {
    if (ruleIds !== undefined && !ruleIds.includes(rule.id)) continue;
    const finding = rule.evaluate(frames, context);
    if (finding !== null) findings.push(finding);
  }
  return findings
    .map((finding, order) => ({ finding, order }))
    .sort((a, b) => a.finding.time - b.finding.time || a.order - b.order)
    .slice(0, MAX_DIAGNOSIS_LINES)
    .map(({ finding }) => finding);
}
