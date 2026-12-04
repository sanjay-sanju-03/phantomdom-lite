import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { KEYBOARD_FOCUS_RULE_IDS, categoryForRuleId, mapAxeResultToFindings } from "../src/engine/axeAdapter";
import type { RawAxeNodeResult } from "../src/engine/types";
import { fcConfig } from "./fcConfig";

// Feature: phantomdom, Property 6: Axe violation mapping preserves fields losslessly
// **Validates: Requirements 3.2**
describe("Property 6: Axe violation mapping preserves fields losslessly", () => {
  const knownRuleIds = [
    "image-alt",
    "color-contrast",
    "label",
    "button-name",
    "link-name",
    "tabindex",
    "nested-interactive",
    "scrollable-region-focusable",
  ];

  // Strings with markup characters, entities, quotes, newlines, and lengths past the 300-char snippet cap.
  const markupString = fc.oneof(
    fc.string({ maxLength: 40 }),
    fc.string({ unit: "binary", maxLength: 40 }),
    fc
      .array(fc.constantFrom("<", ">", "&", "&amp;", "\"", "'", "<script>", "</div>", "<!--", "\n", " ", "a"), {
        maxLength: 30,
      })
      .map((parts) => parts.join("")),
    fc.string({ minLength: 301, maxLength: 400 }),
  );

  const rawNodeArb: fc.Arbitrary<RawAxeNodeResult> = fc.record({
    stampedId: fc.string({ maxLength: 12 }),
    ruleId: fc.oneof(fc.constantFrom(...knownRuleIds), fc.string({ maxLength: 20 })),
    impact: fc.constantFrom("critical", "serious", "moderate", "minor", undefined),
    help: markupString,
    target: fc.array(fc.string({ maxLength: 20 }), { maxLength: 4 }),
    failureSummary: markupString,
    htmlSnippet: markupString,
  });

  const NAMED_IMPACTS = ["critical", "serious", "moderate", "minor"];

  it("produces one finding per raw node, in order, with fields carried over unmodified", () => {
    fc.assert(
      fc.property(fc.array(rawNodeArb, { maxLength: 15 }), (raw) => {
        const snapshot = JSON.stringify(raw);
        const result = mapAxeResultToFindings(raw);

        expect(result).toHaveLength(raw.length);
        raw.forEach((node, i) => {
          const { stampedId, finding } = result[i];
          expect(stampedId).toBe(node.stampedId);
          expect(finding.ruleId).toBe(node.ruleId);
          expect(finding.explanation).toBe(node.help);
          expect(finding.evidence).toBe(node.failureSummary);
          expect(finding.htmlSnippet).toBe(node.htmlSnippet);
          expect(finding.selector).toBe(node.target.join(" "));
          if (typeof node.impact === "string" && NAMED_IMPACTS.includes(node.impact)) {
            expect(finding.severity).toBe(node.impact);
          }
        });
        // Input is not mutated.
        expect(JSON.stringify(raw)).toBe(snapshot);
      }),
      fcConfig,
    );
  });
});

// Feature: phantomdom, Property 7: Keyboard/focus rule IDs map to Banshee, all others to Poltergeist
// **Validates: Requirements 3.3, 3.4**
describe("Property 7: Keyboard/focus rule IDs map to Banshee, all others to Poltergeist", () => {
  const requiredIds = [
    "tabindex",
    "focus-order-semantics",
    "scrollable-region-focusable",
    "nested-interactive",
    "frame-focusable-content",
    "accesskeys",
  ];
  const keyboardIds = [...KEYBOARD_FOCUS_RULE_IDS];
  const phantomIds = [
    "phantom-positive-tabindex",
    "phantom-role-not-focusable",
    "phantom-prechecked-optin",
    "phantom-confirm-shaming",
    "phantom-urgency-cue",
  ];

  // Near-misses of keyboard ids: case changes, padding, prefixes, suffixes.
  const nearMissArb = fc
    .tuple(
      fc.constantFrom(...keyboardIds),
      fc.constantFrom(
        (s: string) => s.toUpperCase(),
        (s: string) => ` ${s}`,
        (s: string) => `${s} `,
        (s: string) => `\t${s}\n`,
        (s: string) => `x${s}`,
        (s: string) => `${s}-extra`,
        (s: string) => s.slice(1),
        (s: string) => s.slice(0, -1),
        (s: string) => `${s}\u0000`,
      ),
    )
    .map(([id, transform]) => transform(id));

  const nonKeyboardIdArb = fc
    .oneof(
      fc.string({ maxLength: 30 }),
      fc.string({ unit: "binary", maxLength: 30 }),
      nearMissArb,
      fc.constantFrom(...phantomIds),
      fc.constantFrom("", "tabindex-extra", "xtabindex", "Tabindex", "TABINDEX", "image-alt", "color-contrast"),
    )
    .filter((id) => !KEYBOARD_FOCUS_RULE_IDS.has(id));

  it("includes the required six keyboard/focus rule IDs", () => {
    for (const id of requiredIds) {
      expect(KEYBOARD_FOCUS_RULE_IDS.has(id)).toBe(true);
    }
  });

  it("maps every keyboard/focus rule ID to banshee", () => {
    for (const id of KEYBOARD_FOCUS_RULE_IDS) {
      expect(categoryForRuleId(id)).toBe("banshee");
    }
  });

  it("maps every other string to poltergeist, never mimic", () => {
    fc.assert(
      fc.property(nonKeyboardIdArb, (id) => {
        expect(categoryForRuleId(id)).toBe("poltergeist");
        expect(categoryForRuleId(id)).not.toBe("mimic");
      }),
      fcConfig,
    );
  });

  it("gives each mapped finding the category of its rule ID", () => {
    const ruleIdArb = fc.oneof(fc.constantFrom(...keyboardIds), nonKeyboardIdArb);
    const nodeArb: fc.Arbitrary<RawAxeNodeResult> = fc.record({
      stampedId: fc.string({ maxLength: 12 }),
      ruleId: ruleIdArb,
      impact: fc.constantFrom("critical", "serious", "moderate", "minor", undefined),
      help: fc.string({ maxLength: 40 }),
      target: fc.array(fc.string({ maxLength: 20 }), { maxLength: 3 }),
      failureSummary: fc.string({ maxLength: 40 }),
      htmlSnippet: fc.string({ maxLength: 40 }),
    });
    fc.assert(
      fc.property(fc.array(nodeArb, { maxLength: 10 }), (raw) => {
        const result = mapAxeResultToFindings(raw);
        expect(result).toHaveLength(raw.length);
        result.forEach(({ finding }, i) => {
          expect(finding.category).toBe(categoryForRuleId(raw[i].ruleId));
          expect(finding.category).not.toBe("mimic");
        });
      }),
      fcConfig,
    );
  });
});

// Feature: phantomdom, Property 8: Missing axe impact defaults to minor severity
// **Validates: Requirements 3.5**
describe("Property 8: Missing axe impact defaults to minor severity", () => {
  const NAMED = ["critical", "serious", "moderate", "minor"] as const;

  // The RawAxeNodeResult type only allows the four names, null and undefined. Values outside that set are
  // cast through `unknown` in this test only, to model whatever a future axe version might send.
  const invalidImpactArb: fc.Arbitrary<unknown> = fc.oneof(
    fc.constantFrom<unknown>(undefined, null, "", " ", "\t\n", "info", "CRITICAL", "Serious", " minor", "minor ", "none"),
    fc.string({ maxLength: 20 }).filter((s) => !(NAMED as readonly string[]).includes(s)),
    fc.string({ unit: "binary", maxLength: 20 }).filter((s) => !(NAMED as readonly string[]).includes(s)),
  );

  const nodeWith = (impact: unknown): RawAxeNodeResult => ({
    stampedId: "1",
    ruleId: "image-alt",
    impact: impact as RawAxeNodeResult["impact"],
    help: "help",
    target: ["img"],
    failureSummary: "summary",
    htmlSnippet: "<img>",
  });

  it("maps a missing or unrecognized impact to exactly minor, never suspected", () => {
    fc.assert(
      fc.property(fc.array(invalidImpactArb, { minLength: 1, maxLength: 10 }), (impacts) => {
        const result = mapAxeResultToFindings(impacts.map(nodeWith));
        expect(result).toHaveLength(impacts.length);
        for (const { finding } of result) {
          expect(finding.severity).toBe("minor");
          expect(finding.severity).not.toBe("suspected");
          expect(finding.suspected).toBe(false);
        }
      }),
      fcConfig,
    );
  });

  it("maps each of the four named impacts to itself, never suspected", () => {
    fc.assert(
      fc.property(fc.constantFrom(...NAMED), (impact) => {
        const [{ finding }] = mapAxeResultToFindings([nodeWith(impact)]);
        expect(finding.severity).toBe(impact);
        expect(finding.severity).not.toBe("suspected");
      }),
      fcConfig,
    );
  });
});
