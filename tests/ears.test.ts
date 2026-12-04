import { afterEach, describe, expect, it, vi } from "vitest";
import { runDarkPatternChecks } from "../src/engine/darkPatternChecks";
import {
  EMPTY_FINDINGS_TEXT,
  EXPORT_FILENAME,
  LIMITATIONS_NOTE,
  MAX_EVIDENCE_ENTRIES,
  MIMIC_DISCLAIMER,
  escapeMarkdown,
  exportMarkdown,
  fenceFor,
} from "../src/engine/ears";
import earsSource from "../src/engine/ears.ts?raw";
import { suggestedFixFor } from "../src/engine/fixes";
import { runKeyboardChecks } from "../src/engine/keyboardChecks";
import { prepareDocument } from "../src/engine/sanitize";
import type { Category, Finding } from "../src/engine/types";

const OPTIONS = { documentName: "Sample page" };

function make(ruleId: string, id: string, overrides: Partial<Finding> = {}): Finding {
  const category: Category = overrides.category ?? "poltergeist";
  return {
    id,
    ruleId,
    category,
    severity: category === "mimic" ? "suspected" : "serious",
    suspected: category === "mimic",
    title: `Title of ${ruleId}`,
    explanation: `Explanation of ${ruleId}`,
    evidence: `evidence for ${id}`,
    selector: `div#${id}`,
    htmlSnippet: `<div id="${id}">`,
    suggestedFix: `Fix for ${ruleId}`,
    ...overrides,
  };
}

interface Block {
  fence: string;
  body: string;
}

/** Splits output into fenced blocks and the lines outside them. A closing fence is a run of backticks at least as long as the opener. */
function parseFences(output: string): { blocks: Block[]; outside: string[] } {
  const blocks: Block[] = [];
  const outside: string[] = [];
  const lines = output.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const open = /^(`{3,})text$/.exec(lines[i]);
    if (open === null) {
      outside.push(lines[i]);
      continue;
    }
    const body: string[] = [];
    i++;
    while (i < lines.length && !(/^`+$/.test(lines[i]) && lines[i].length >= open[1].length)) {
      body.push(lines[i]);
      i++;
    }
    blocks.push({ fence: open[1], body: body.join("\n") });
  }
  return { blocks, outside };
}

function headings(output: string): string[] {
  return parseFences(output).outside.filter((l) => /^### R\d+\. /.test(l));
}

function ruleIdsInOrder(output: string): string[] {
  return headings(output).map((h) => /^### R\d+\. ` (.*) `$/.exec(h)?.[1] ?? "<unparsed>");
}

function sections(output: string): string[] {
  return output.split(/^(?=### R\d+\. )/m).slice(1);
}

function count(output: string, label: string): number {
  const m = new RegExp(`^- ${label}: (\\d+)$`, "m").exec(output);
  if (m === null) throw new Error(`missing line for ${label}`);
  return Number(m[1]);
}

afterEach(() => {
  vi.useRealTimers();
});

describe("exporter: empty findings (Req 9.8, 9.11)", () => {
  const out = exportMarkdown([], OPTIONS);

  it("states that nothing was found, keeps the limitations note, and has no requirements", () => {
    expect(out).toContain(EMPTY_FINDINGS_TEXT);
    expect(EMPTY_FINDINGS_TEXT).toBe("No automated findings were detected in this scan.");
    expect(out).toContain(LIMITATIONS_NOTE);
    expect(count(out, "Total findings")).toBe(0);
    for (const c of ["poltergeist", "banshee", "mimic"]) expect(count(out, c)).toBe(0);
    expect(headings(out)).toEqual([]);
    expect(out).not.toMatch(/^### /m);
  });

  it("makes no accessibility, compliance, conformance or safety claim", () => {
    const lower = out.toLowerCase();
    for (const phrase of [
      "is accessible",
      "page is accessible",
      "fully accessible",
      "compliant",
      "conforms",
      "conformance",
      "passes wcag",
      "wcag 2",
      "safe",
    ]) {
      expect(lower).not.toContain(phrase);
    }
    // "legal" is allowed only inside the exact limitations sentence.
    expect(out.replace(LIMITATIONS_NOTE, "").toLowerCase()).not.toContain("legal");
    expect(out.toLowerCase().split("legal").length - 1).toBe(1);
    expect(LIMITATIONS_NOTE).toContain("not a full accessibility or legal compliance assessment");
  });

  it("keeps the limitations note when there are findings too", () => {
    expect(exportMarkdown([make("r1", "a")], OPTIONS)).toContain(LIMITATIONS_NOTE);
    expect(exportMarkdown([make("r1", "a")], OPTIONS)).not.toContain(EMPTY_FINDINGS_TEXT);
  });
});

describe("exporter: counts (Req 9.3)", () => {
  it("counts per category in fixed header order and counts duplicates once", () => {
    const findings = [
      make("m1", "m1::1", { category: "mimic" }),
      make("b1", "b1::1", { category: "banshee" }),
      make("p1", "p1::1"),
      make("p1", "p1::2"),
      make("p2", "p2::1"),
      make("p1", "p1::1"), // duplicate ruleId and id
      make("p1", "p1::1", { evidence: "second copy" }), // duplicate ruleId and id, other text
    ];
    const out = exportMarkdown(findings, OPTIONS);
    expect(count(out, "Total findings")).toBe(5);
    expect(count(out, "poltergeist")).toBe(3);
    expect(count(out, "banshee")).toBe(1);
    expect(count(out, "mimic")).toBe(1);
    const order = ["- Total findings:", "- poltergeist:", "- banshee:", "- mimic:"].map((s) => out.indexOf(s));
    expect(order.every((n) => n >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
});

describe("exporter: one requirement per distinct ruleId (Req 9.3)", () => {
  const findings = [
    make("r2", "r2::1"),
    make("Z-rule", "Z::1"),
    make("a-rule", "a::1"),
    make("a-rule", "a::2"),
    make("Z-rule", "Z::2"),
    make("Z-rule", "Z::3"),
    make("r2", "r2::1", { evidence: "duplicate" }),
    make("a-rule", "a::3"),
  ];
  const out = exportMarkdown(findings, OPTIONS);

  it("emits exactly one heading per ruleId with correct distinct element counts", () => {
    expect(headings(out)).toHaveLength(3);
    const byRule = new Map(
      sections(out).map((s) => [/^### R\d+\. ` (.*) `$/m.exec(s)?.[1], Number(/^- Affected elements: (\d+)$/m.exec(s)?.[1])]),
    );
    expect(byRule.get("Z-rule")).toBe(3);
    expect(byRule.get("a-rule")).toBe(3);
    expect(byRule.get("r2")).toBe(1);
  });

  it("orders requirements by ruleId in code-unit order and numbers them R1..Rn", () => {
    expect(ruleIdsInOrder(out)).toEqual(["Z-rule", "a-rule", "r2"]);
    expect(headings(out).map((h) => /^### (R\d+)\./.exec(h)?.[1])).toEqual(["R1", "R2", "R3"]);
    const numeric = exportMarkdown([make("r2", "x"), make("r10", "y")], OPTIONS);
    expect(ruleIdsInOrder(numeric)).toEqual(["r10", "r2"]);
  });

  it("uses EARS wording with WHEN and SHALL in each requirement", () => {
    for (const s of sections(out)) expect(s).toMatch(/WHEN .*, THE .* SHALL /);
  });
});

describe("exporter: determinism and no timestamp (Req 9.3, 9.8)", () => {
  const findings = [
    make("b", "b::2", { category: "banshee" }),
    make("a", "a::1"),
    make("b", "b::1", { category: "banshee" }),
    make("c", "c::1", { category: "mimic" }),
    make("a", "a::2"),
  ];

  it("is byte-identical across calls and for shuffled input", () => {
    const first = exportMarkdown(findings, OPTIONS);
    expect(exportMarkdown(findings, OPTIONS)).toBe(first);
    expect(exportMarkdown([...findings].reverse(), OPTIONS)).toBe(first);
    const permuted = [findings[3], findings[0], findings[4], findings[2], findings[1]];
    expect(exportMarkdown(permuted, OPTIONS)).toBe(first);
  });

  it("contains no date, time or time zone text", () => {
    const out = exportMarkdown(findings, OPTIONS);
    expect(out).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(out).not.toMatch(/\d{1,2}:\d{2}/);
    expect(out).not.toMatch(/GMT|UTC|\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b/);
    expect(out).not.toMatch(/\b(generated|exported|timestamp)\b/i);
  });

  it("does not depend on the system clock", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2020-01-02T03:04:05Z"));
    const a = exportMarkdown(findings, OPTIONS);
    vi.setSystemTime(new Date("2031-12-30T23:59:58Z"));
    const b = exportMarkdown(findings, OPTIONS);
    expect(b).toBe(a);
  });

  it("does not reference Date, Math.random, crypto or toLocale in its source", () => {
    const code = earsSource.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(code.length).toBeGreaterThan(500);
    expect(code).not.toMatch(/\bDate\b/);
    expect(code).not.toMatch(/Math\s*\.\s*random/);
    expect(code).not.toMatch(/crypto/i);
    expect(code).not.toMatch(/toLocale/);
  });
});

describe("exporter: mimic and suspected wording from real findings (Req 9.7)", () => {
  const body = `
    <form>
      <label><input type="checkbox" id="news" checked> Send me marketing newsletter</label>
      <button type="button">No, I don't want to save</button>
      <p>Hurry, offer ends 10:00</p>
      <div tabindex="3">Positive tab order</div>
    </form>`;
  const html = prepareDocument(`<!DOCTYPE html><html><head><title>t</title></head><body>${body}</body></html>`);
  const doc = new DOMParser().parseFromString(html, "text/html");
  const located = [...runKeyboardChecks(doc), ...runDarkPatternChecks(doc)];
  const out = exportMarkdown(
    located.map((l) => l.finding),
    OPTIONS,
  );
  const parts = sections(out);
  const sectionFor = (ruleId: string): string => {
    const s = parts.find((p) => p.startsWith(`### R`) && p.split("\n")[0].includes(` ${ruleId} `));
    if (s === undefined) throw new Error(`no requirement for ${ruleId}`);
    return s;
  };

  it("produced the expected real findings", () => {
    const ids = new Set(located.map((l) => l.finding.ruleId));
    for (const id of [
      "phantom-positive-tabindex",
      "phantom-prechecked-optin",
      "phantom-confirm-shaming",
      "phantom-urgency-cue",
    ]) {
      expect(ids.has(id)).toBe(true);
    }
  });

  it("gives each mimic requirement the disclaimer, suspected, verify manually and a review request", () => {
    expect(MIMIC_DISCLAIMER).toBe("Possible pattern: heuristic, verify manually.");
    for (const id of ["phantom-prechecked-optin", "phantom-confirm-shaming", "phantom-urgency-cue"]) {
      const s = sectionFor(id);
      expect(s).toContain(MIMIC_DISCLAIMER);
      expect(s).toContain("suspected");
      expect(s).toContain("verify manually");
      expect(s).toMatch(/\breview\b/);
      expect(s).not.toContain("SHALL satisfy");
    }
  });

  it("leaves the disclaimer and suspected wording out of non-mimic requirements", () => {
    const s = sectionFor("phantom-positive-tabindex");
    expect(s).not.toContain(MIMIC_DISCLAIMER);
    expect(s).not.toContain("suspected");
    expect(s).toContain("SHALL satisfy");
  });

  it("never states intent, legality or detection of a specific pattern", () => {
    const lower = out.toLowerCase();
    for (const word of ["fake countdown", "illegal", "deceptive intent", "dark pattern detected", "manipulative", "scam"]) {
      expect(lower).not.toContain(word);
    }
    expect(lower).not.toMatch(/\b(intent|intentional|unlawful|violat\w*|decepti\w*|fraud\w*)\b/);
  });
});

describe("exporter: Markdown safety (Req 9.9)", () => {
  it("fenceFor is longer than the longest backtick run and at least 3", () => {
    expect(fenceFor("")).toBe("```");
    expect(fenceFor("a`b")).toBe("```");
    expect(fenceFor("a```b")).toBe("````");
    expect(fenceFor("a`````b `` c")).toBe("``````");
  });

  it("round-trips evidence with backtick runs of 1, 3 and 5 inside longer fences", () => {
    const cases = ["a`b", "x```y", "z`````w", "mix ` ``` ````` end", "line1\n```\nline3\n`````\nline5"];
    for (const evidence of cases) {
      const out = exportMarkdown([make("r", "r::1", { evidence })], OPTIONS);
      const { blocks } = parseFences(out);
      const hit = blocks.find((b) => b.body === evidence);
      expect(hit, `evidence ${JSON.stringify(evidence)}`).toBeDefined();
      expect(hit?.fence.length).toBe(fenceFor(evidence).length);
      expect(hit?.fence.length).toBeGreaterThan(Math.max(...(evidence.match(/`+/g) ?? [""]).map((r) => r.length)));
    }
  });

  const hostileEvidence = [
    "</script><img onerror=1>",
    "# heading",
    "> quote",
    "- item",
    "| a | b |",
    "[x](javascript:alert(1))",
    "<!-- c -->",
  ].join("\n");

  it("keeps hostile text inside fences or escaped so it cannot start Markdown or HTML structure", () => {
    const hostileTitle = "# heading\n> quote [x](javascript:alert(1)) <!-- c --> </script><img onerror=1>";
    const out = exportMarkdown(
      [
        make("r1", "r1::1", {
          evidence: hostileEvidence,
          htmlSnippet: hostileEvidence,
          suggestedFix: hostileEvidence,
          title: hostileTitle,
          explanation: "- item\n| a | b |\n# heading",
        }),
      ],
      { documentName: "# Title *x* [a](b)" },
    );
    const { blocks, outside } = parseFences(out);
    expect(blocks.filter((b) => b.body === hostileEvidence)).toHaveLength(3);

    const allowed =
      /^(# PhantomDOM requirements|## (Limitations|Requirements)|### R\d+\. ` .* `|- (Total findings|poltergeist|banshee|mimic|Rule reference|Category|Affected elements): .*)$/;
    for (const line of outside) {
      if (/^[#>\-<|]/.test(line)) expect(line, `line "${line}"`).toMatch(allowed);
      expect(line).not.toContain("](");
      const noInlineCode = line.replace(/(`+) .* \1/g, "");
      expect(noInlineCode, `line "${line}"`).not.toMatch(/(?<!\\)</);
      expect(noInlineCode).not.toMatch(/(?<!\\)\[/);
    }
    expect(headings(out)).toHaveLength(1);
    expect(out).toContain("Document: \\# Title \\*x\\* \\[a\\]\\(b\\)");
  });

  it("escapeMarkdown escapes the documented characters and turns line breaks into spaces", () => {
    for (const ch of "\\`*_{}[]()<>#+-.!|~&") expect(escapeMarkdown(`a${ch}b`)).toBe(`a\\${ch}b`);
    expect(escapeMarkdown("plain text 123")).toBe("plain text 123");
    expect(escapeMarkdown("a\nb")).toBe("a b");
    expect(escapeMarkdown("a\r\nb\rc\u2028d\u2029e")).toBe("a b c d e");
    expect(escapeMarkdown("a\n# b")).toBe("a \\# b");
  });

  it("reports the exact number of omitted elements and keeps very long evidence intact", () => {
    const long = "x".repeat(100_000);
    const findings = Array.from({ length: MAX_EVIDENCE_ENTRIES + 3 }, (_, i) =>
      make("many", `many::${String(i).padStart(2, "0")}`, { evidence: i === 0 ? long : `e${i}` }),
    );
    const out = exportMarkdown(findings, OPTIONS);
    expect(out).toContain("- Affected elements: 8");
    expect(out).toContain("and 3 more.");
    expect(out.match(/^\d+\\\. Selector: /gm)).toHaveLength(MAX_EVIDENCE_ENTRIES);
    expect(parseFences(out).blocks.some((b) => b.body === long)).toBe(true);

    const exact = exportMarkdown(findings.slice(0, MAX_EVIDENCE_ENTRIES), OPTIONS);
    expect(exact).not.toMatch(/and \d+ more/);
  });

  it("never emits carriage returns, U+2028 or U+2029", () => {
    const nasty = "a\r\nb\rc\u2028d\u2029e";
    const out = exportMarkdown(
      [
        make("r\r\nx\u2028y", "id::1", {
          evidence: nasty,
          htmlSnippet: nasty,
          suggestedFix: nasty,
          title: nasty,
          explanation: nasty,
          selector: nasty,
        }),
      ],
      { documentName: nasty },
    );
    expect(out).not.toContain("\r");
    expect(out).not.toContain("\u2028");
    expect(out).not.toContain("\u2029");
  });
});

describe("exporter: static text only (Req 9.3, 9.10)", () => {
  it("includes the finding's suggested fix verbatim, fenced, and adds no alt text of its own", () => {
    const fix = suggestedFixFor("image-alt");
    const finding = make("image-alt", "image-alt::4", {
      title: "Images must have alternative text",
      evidence: '<img src="a.png">',
      htmlSnippet: '<img src="a.png">',
      suggestedFix: fix,
    });
    const out = exportMarkdown([finding], OPTIONS);
    expect(parseFences(out).blocks.some((b) => b.body === fix)).toBe(true);
    expect(out).toContain(`\`\`\`text\n${fix}\n\`\`\``);
    const altValues = [...out.matchAll(/alt="([^"]*)"/g)].map((m) => m[1]);
    const fixAltValues = [...fix.matchAll(/alt="([^"]*)"/g)].map((m) => m[1]);
    expect(altValues).toEqual(fixAltValues);
    expect(new Set(altValues)).toEqual(new Set(["[describe the image]", ""]));
  });
});

describe("exporter: output format (Req 9.3)", () => {
  it("uses the required filename", () => {
    expect(EXPORT_FILENAME).toBe("phantomdom-requirements.md");
  });

  it("ends with a single newline and uses only \\n", () => {
    const outputs = [
      exportMarkdown([], OPTIONS),
      exportMarkdown([make("r", "r::1", { evidence: "e\r\n" })], OPTIONS),
      exportMarkdown([make("r", "r::1", { suggestedFix: "fix\n\n\n" })], { documentName: "  " }),
    ];
    for (const out of outputs) {
      expect(out.endsWith("\n")).toBe(true);
      expect(out.endsWith("\n\n")).toBe(false);
      expect(out).not.toContain("\r");
    }
    expect(outputs[2]).toContain("Document: Untitled document");
  });
});
