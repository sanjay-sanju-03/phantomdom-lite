import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { dedupeFindings, orderFindings } from "../src/engine/analyze";
import type { LocatedFinding } from "../src/engine/types";
import { fcConfig } from "./fcConfig";

const findingArb = fc.record({
  id: fc.constantFrom("a", "b", "c", "f-1", "f-2"),
  ruleId: fc.constantFrom("r1", "r2", "r3", "image-alt", "phantom-positive-tabindex"),
  category: fc.constantFrom("poltergeist", "banshee", "mimic"),
  severity: fc.constantFrom("critical", "serious", "moderate", "minor", "suspected"),
  suspected: fc.boolean(),
  title: fc.string({ maxLength: 8 }),
  explanation: fc.string({ maxLength: 8 }),
  evidence: fc.string({ maxLength: 8 }),
  selector: fc.string({ maxLength: 8 }),
  htmlSnippet: fc.string({ maxLength: 8 }),
  suggestedFix: fc.string({ maxLength: 8 }),
});

const stampedIdArb = fc.oneof(
  { weight: 8, arbitrary: fc.constantFrom("0", "1", "2", "3", "10") },
  { weight: 1, arbitrary: fc.constant("") },
  { weight: 1, arbitrary: fc.constantFrom("x", "abc", "1a", " ") },
);

const locatedArb: fc.Arbitrary<LocatedFinding> = fc.record({
  finding: findingArb,
  stampedId: stampedIdArb,
});

const listArb = fc.array(locatedArb, { maxLength: 30 });

const keyOf = (l: LocatedFinding): string => JSON.stringify([l.finding.ruleId, l.stampedId]);

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

describe("Feature: phantomdom, Property 4: Dedupe is idempotent", () => {
  /** **Validates: Requirements 4.6, 13.5** */
  it("dedupeFindings is idempotent, keeps first occurrences in order, and does not mutate", () => {
    fc.assert(
      fc.property(listArb, (xs) => {
        const snapshot = structuredClone(xs);
        deepFreeze(xs);
        const once = dedupeFindings(xs);
        expect(xs).toEqual(snapshot);
        expect(dedupeFindings(once)).toEqual(once);

        const keys = once.map(keyOf);
        expect(new Set(keys).size).toBe(keys.length);
        expect(new Set(keys)).toEqual(new Set(xs.map(keyOf)));

        const expected: LocatedFinding[] = [];
        const seen = new Set<string>();
        for (const x of xs) {
          if (seen.has(keyOf(x))) continue;
          seen.add(keyOf(x));
          expected.push(x);
        }
        expect(once.length).toBe(expected.length);
        once.forEach((entry, i) => expect(entry).toBe(expected[i]));
      }),
      fcConfig,
    );
  });

  it("orderFindings is idempotent, does not mutate, and returns a permutation", () => {
    fc.assert(
      fc.property(listArb, (xs) => {
        const snapshot = structuredClone(xs);
        deepFreeze(xs);
        const ordered = orderFindings(xs);
        expect(xs).toEqual(snapshot);
        expect(orderFindings(ordered)).toEqual(ordered);
        expect(ordered.length).toBe(xs.length);
        const counts = new Map<LocatedFinding, number>();
        for (const x of xs) counts.set(x, (counts.get(x) ?? 0) + 1);
        for (const o of ordered) counts.set(o, (counts.get(o) ?? 0) - 1);
        expect([...counts.values()].every((n) => n === 0)).toBe(true);
      }),
      fcConfig,
    );
  });
});
