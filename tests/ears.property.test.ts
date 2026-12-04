import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fc from "fast-check";
import { EMPTY_FINDINGS_TEXT, LIMITATIONS_NOTE, exportMarkdown } from "../src/engine/ears";
import type { Category, Finding, Severity } from "../src/engine/types";
import { fcConfig } from "./fcConfig";

// Feature: phantomdom, Property 3: Export is deterministic with one requirement per distinct rule ID
// **Validates: Requirements 9.4, 9.9, 9.10, 13.4**

const OPTIONS = { documentName: "Sample" };

const categoryArb: fc.Arbitrary<Category> = fc.constantFrom("poltergeist", "banshee", "mimic");
const severityArb: fc.Arbitrary<Severity> = fc.constantFrom("critical", "serious", "moderate", "minor", "suspected");

const HOSTILE_RULE_IDS = ["a`b", "x|y", "# h", "<img>", "r1", "r10", "R2", "r2", "``", "a\nb", "> q", "- d"];
const HOSTILE_UNITS = ["`", "``", "\n", "\r", "\r\n", "|", "<", ">", "#", "-", " ", "a", "b", "&", "\u2028", "*", "_", "1"];

const textArb: fc.Arbitrary<string> = fc.oneof(
  fc.string({ maxLength: 20 }),
  fc.string({ unit: fc.constantFrom(...HOSTILE_UNITS), maxLength: 20 }),
  fc.constantFrom("", "# heading", "> quote", "- item", "<b>x</b>", "a|b", "```", "line1\nline2", "### R1. `x`", "```text\n```"),
);

const ruleIdArb: fc.Arbitrary<string> = fc.oneof(
  fc.constantFrom(...HOSTILE_RULE_IDS),
  fc.string({ minLength: 1, maxLength: 6 }),
);

const idArb: fc.Arbitrary<string> = fc.oneof(
  fc.constantFrom("e1", "e2", "e3"),
  fc.string({ minLength: 1, maxLength: 8 }),
);

function findingArbWith(text: fc.Arbitrary<string>, ruleId: fc.Arbitrary<string>, id: fc.Arbitrary<string>): fc.Arbitrary<Finding> {
  return fc
    .record({
      id,
      ruleId,
      category: categoryArb,
      severity: severityArb,
      title: text,
      explanation: text,
      evidence: text,
      selector: text,
      htmlSnippet: text,
      suggestedFix: text,
    })
    .map((f) => ({ ...f, suspected: f.category === "mimic" }));
}

const findingArb = findingArbWith(textArb, ruleIdArb, idArb);
const findingsArb = fc.array(findingArb, { maxLength: 12 });

const LETTERS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ ".split("");
const lettersArb = fc.string({ unit: fc.constantFrom(...LETTERS), maxLength: 12 });
const lettersFindingArb = findingArbWith(
  lettersArb,
  fc.oneof(fc.constantFrom("r1", "r10", "R2"), fc.string({ unit: fc.constantFrom(...LETTERS), minLength: 1, maxLength: 6 })),
  fc.oneof(fc.constantFrom("e1", "e2"), fc.string({ unit: fc.constantFrom(...LETTERS), minLength: 1, maxLength: 6 })),
);

/** Findings plus a permutation of the same findings, drawn from fast-check so it is seeded. */
const findingsWithShuffleArb = findingsArb.chain((list) =>
  fc.tuple(fc.constant(list), fc.shuffledSubarray(list, { minLength: list.length, maxLength: list.length })),
);

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g;
const HEADING = /^### R(\d+)\. (`+) (.*) \2$/;
const FENCE_OPEN = /^(`{3,})text$/;

interface Heading {
  n: number;
  ref: string;
}

/** Requirement headings outside fenced blocks, so fenced evidence that imitates a heading is not counted. */
function parseHeadings(markdown: string): Heading[] {
  const headings: Heading[] = [];
  let closing: string | null = null;
  for (const line of markdown.split("\n")) {
    if (closing !== null) {
      if (line === closing) closing = null;
      continue;
    }
    const open = FENCE_OPEN.exec(line);
    if (open) {
      closing = open[1];
      continue;
    }
    const m = HEADING.exec(line);
    if (m) headings.push({ n: Number(m[1]), ref: m[3] });
  }
  return headings;
}

function codeUnitSorted(values: readonly string[]): string[] {
  return [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

describe("Property 3: export is deterministic with one requirement per distinct rule ID", () => {
  it("heading regex matches the implementation output on a fixed sample", () => {
    const sample: Finding[] = [
      { id: "e1", ruleId: "r10", category: "banshee", severity: "serious", suspected: false, title: "T", explanation: "E", evidence: "### R9. `fake`", selector: "s", htmlSnippet: "", suggestedFix: "F" },
      { id: "e1", ruleId: "a`b", category: "mimic", severity: "suspected", suspected: true, title: "T", explanation: "E", evidence: "ev", selector: "s", htmlSnippet: "", suggestedFix: "F" },
      { id: "e2", ruleId: "r1", category: "poltergeist", severity: "minor", suspected: false, title: "T", explanation: "E", evidence: "ev", selector: "s", htmlSnippet: "", suggestedFix: "F" },
    ];
    const out = exportMarkdown(sample, OPTIONS);
    expect(out).toContain("### R1. `` a`b ``");
    expect(parseHeadings(out)).toEqual([
      { n: 1, ref: "a`b" },
      { n: 2, ref: "r1" },
      { n: 3, ref: "r10" },
    ]);
  });

  it("(a) is byte-identical across calls and on a deep clone", () => {
    fc.assert(
      fc.property(findingsArb, (findings) => {
        const first = exportMarkdown(findings, OPTIONS);
        expect(exportMarkdown(findings, OPTIONS)).toBe(first);
        expect(exportMarkdown(structuredClone(findings), OPTIONS)).toBe(first);
      }),
      fcConfig,
    );
  });

  it("(b) does not depend on input order", () => {
    fc.assert(
      fc.property(findingsWithShuffleArb, ([findings, shuffled]) => {
        expect(exportMarkdown(shuffled, OPTIONS)).toBe(exportMarkdown(findings, OPTIONS));
      }),
      fcConfig,
    );
  });

  it("(c) emits exactly one consecutive R<n> heading per distinct ruleId, in code-unit order", () => {
    // Findings sharing ruleId and id collapse to one, but that collapse keeps one finding per ruleId,
    // so the set of distinct ruleIds is the same before and after it.
    fc.assert(
      fc.property(findingsArb, (findings) => {
        const distinct = codeUnitSorted([...new Set(findings.map((f) => f.ruleId))]);
        const headings = parseHeadings(exportMarkdown(findings, OPTIONS));
        expect(headings.length).toBe(distinct.length);
        expect(headings.map((h) => h.n)).toEqual(distinct.map((_, i) => i + 1));
        expect(headings.map((h) => h.ref)).toEqual(distinct.map((r) => r.replace(CONTROL_CHARS, " ")));
      }),
      fcConfig,
    );
  });

  describe("(d) no timestamps or randomness", () => {
    beforeAll(() => {
      vi.useFakeTimers();
    });
    afterAll(() => {
      vi.useRealTimers();
    });

    it("adds no date, GMT, or epoch-like number when the input has none", () => {
      fc.assert(
        fc.property(fc.array(lettersFindingArb, { maxLength: 10 }), (findings) => {
          const out = exportMarkdown(findings, OPTIONS);
          expect(out).not.toMatch(/\d{4}-\d{2}-\d{2}/);
          expect(out).not.toContain("GMT");
          expect(out).not.toMatch(/\d{10,13}/);
        }),
        fcConfig,
      );
    });

    it("gives the same output at two different system times", () => {
      fc.assert(
        fc.property(findingsArb, (findings) => {
          vi.setSystemTime(new Date("2001-02-03T04:05:06Z"));
          const early = exportMarkdown(findings, OPTIONS);
          vi.setSystemTime(new Date("2031-12-30T23:59:58Z"));
          expect(exportMarkdown(findings, OPTIONS)).toBe(early);
        }),
        fcConfig,
      );
    });
  });

  it("(e) ends with exactly one newline, has no CR, and states limitations (and the empty text when empty)", () => {
    fc.assert(
      fc.property(findingsArb, (findings) => {
        const out = exportMarkdown(findings, OPTIONS);
        expect(out.endsWith("\n")).toBe(true);
        expect(out.endsWith("\n\n")).toBe(false);
        expect(out).not.toContain("\r");
        expect(out).toContain(LIMITATIONS_NOTE);
        if (findings.length === 0) expect(out).toContain(EMPTY_FINDINGS_TEXT);
        else expect(out).not.toContain(EMPTY_FINDINGS_TEXT);
      }),
      fcConfig,
    );
    const empty = exportMarkdown([], OPTIONS);
    expect(empty).toContain(EMPTY_FINDINGS_TEXT);
    expect(empty).toContain(LIMITATIONS_NOTE);
  });

  it("(f) does not mutate its input", () => {
    fc.assert(
      fc.property(findingsArb, (findings) => {
        const before = structuredClone(findings);
        const frozen = deepFreeze(findings);
        exportMarkdown(frozen, OPTIONS);
        expect(frozen).toEqual(before);
      }),
      fcConfig,
    );
  });
});
