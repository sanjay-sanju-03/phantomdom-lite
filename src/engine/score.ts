import type { Finding } from "./types";

/**
 * Meter formula (illustrative count and severity visualization, not a
 * compliance or risk score):
 *
 *   total = sum of SEVERITY_WEIGHTS[finding.severity] over every observed Finding
 *   score = Math.round(100 * (1 - exp(-total / SATURATION)))
 *
 * Every weight is a non-negative integer, so adding a Finding never lowers
 * `total`. The mapping is monotone non-decreasing, and Math.round preserves
 * that. `total` of 0 gives exactly 0, and the result is always in [0, 100]
 * (it approaches 100 but saturates instead of exceeding it). Only the
 * Findings passed in are used; there is no dismissal or other hidden input.
 */
export const SEVERITY_WEIGHTS: Readonly<Record<Finding["severity"], number>> = {
  critical: 10,
  serious: 7,
  moderate: 4,
  minor: 2,
  suspected: 2,
};

/** Total weight at which the score reaches about 63. */
export const SATURATION = 30;

/** Accepts any readonly list of objects carrying a `severity` (so `readonly Finding[]` works). */
export function meterScore(findings: readonly Pick<Finding, "severity">[]): number {
  let total = 0;
  for (const finding of findings) {
    total += SEVERITY_WEIGHTS[finding.severity];
  }
  return Math.round(100 * (1 - Math.exp(-total / SATURATION)));
}
