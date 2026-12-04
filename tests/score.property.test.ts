import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { meterScore } from "../src/engine/score";
import type { Finding, Severity } from "../src/engine/types";
import { fcConfig } from "./fcConfig";

// Feature: phantomdom, Property 2: Meter score is bounded, zero for no findings, and monotonic
// **Validates: Requirements 8.1, 8.2, 8.3, 13.3**

const severityArb: fc.Arbitrary<Severity> = fc.constantFrom(
  "critical",
  "serious",
  "moderate",
  "minor",
  "suspected",
);

const findingArb: fc.Arbitrary<Finding> = fc
  .record({
    ruleId: fc.string({ minLength: 1, maxLength: 12 }),
    severity: severityArb,
    category: fc.constantFrom("poltergeist", "banshee", "mimic"),
    selector: fc.string({ maxLength: 20 }),
  })
  .map(({ ruleId, severity, category, selector }) => ({
    id: `${ruleId}|${selector}`,
    ruleId,
    category,
    severity,
    suspected: category === "mimic",
    title: ruleId,
    explanation: "",
    evidence: "",
    selector,
    htmlSnippet: "",
    suggestedFix: "",
  }));

const findingsArb = fc.array(findingArb, { maxLength: 60 });

describe("Property 2: Meter score is bounded, zero for no findings, and monotonic", () => {
  it("score is an integer in [0, 100]", () => {
    fc.assert(
      fc.property(findingsArb, (findings) => {
        const score = meterScore(findings);
        expect(Number.isInteger(score)).toBe(true);
        expect(score).toBeGreaterThanOrEqual(0);
        expect(score).toBeLessThanOrEqual(100);
      }),
      fcConfig,
    );
  });

  it("score is 0 with no findings", () => {
    expect(meterScore([])).toBe(0);
  });

  it("adding findings never lowers the score", () => {
    fc.assert(
      fc.property(findingsArb, findingsArb, (base, extra) => {
        expect(meterScore(base.concat(extra))).toBeGreaterThanOrEqual(meterScore(base));
      }),
      fcConfig,
    );
  });

  it("adding a single finding never lowers the score", () => {
    fc.assert(
      fc.property(findingsArb, findingArb, (base, one) => {
        expect(meterScore([...base, one])).toBeGreaterThanOrEqual(meterScore(base));
      }),
      fcConfig,
    );
  });

  it("score is independent of finding order", () => {
    fc.assert(
      fc.property(
        findingsArb.chain((list) =>
          fc.tuple(fc.constant(list), fc.shuffledSubarray(list, { minLength: list.length, maxLength: list.length })),
        ),
        ([list, permuted]) => {
          expect(meterScore(permuted)).toBe(meterScore(list));
        },
      ),
      fcConfig,
    );
  });
});
