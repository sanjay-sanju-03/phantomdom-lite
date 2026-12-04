import { describe, expect, it } from "vitest";
import { suggestedFixFor } from "../src/engine/fixes";
import {
  findPositiveTabindexFindings,
  findRoleNotFocusableFindings,
  runKeyboardChecks,
} from "../src/engine/keyboardChecks";
import { prepareDocument } from "../src/engine/sanitize";
import type { LocatedFinding } from "../src/engine/types";

const POSITIVE = "phantom-positive-tabindex";
const ROLE = "phantom-role-not-focusable";

function parse(html: string): Document {
  return new DOMParser().parseFromString(html, "text/html");
}

/** Sanitizes and stamps the body markup, then parses the result. */
function build(body: string): Document {
  return parse(prepareDocument(`<!DOCTYPE html><html><head><title>t</title></head><body>${body}</body></html>`));
}

function stampOf(doc: Document, id: string): string {
  const el = doc.getElementById(id);
  if (el === null) throw new Error(`Test element #${id} is missing after sanitizing.`);
  const stamp = el.getAttribute("data-pd-id");
  if (stamp === null) throw new Error(`Test element #${id} has no data-pd-id.`);
  return stamp;
}

function forElement(doc: Document, results: LocatedFinding[], id: string): LocatedFinding[] {
  const stamp = stampOf(doc, id);
  return results.filter((r) => r.stampedId === stamp);
}

function expectShape(doc: Document, located: LocatedFinding, id: string, ruleId: string): void {
  const el = doc.getElementById(id);
  const stamp = el?.getAttribute("data-pd-id");
  expect(stamp).toBeTruthy();
  expect(located.stampedId).toBe(stamp);
  const f = located.finding;
  expect(f.ruleId).toBe(ruleId);
  expect(f.id).toBe(`${ruleId}::${stamp}`);
  expect(f.category).toBe("banshee");
  expect(f.severity).toBe(ruleId === POSITIVE ? "moderate" : "serious");
  expect(f.suspected).toBe(false);
  expect(f.suggestedFix).toBe(suggestedFixFor(ruleId));
  expect(typeof f.htmlSnippet).toBe("string");
  expect(f.htmlSnippet.startsWith(`<${el?.tagName.toLowerCase()}`)).toBe(true);
  expect(f.htmlSnippet).not.toContain("</");
  expect(f.htmlSnippet).not.toContain("CHILD-MARKER");
}

describe("findPositiveTabindexFindings", () => {
  it.each(["1", "5", "+2"])("flags tabindex=%j", (value) => {
    const doc = build(`<div id="t" tabindex="${value}">x<b>CHILD-MARKER</b></div>`);
    const results = findPositiveTabindexFindings(doc);
    expect(results).toHaveLength(1);
    expectShape(doc, results[0], "t", POSITIVE);
    expect(results[0].finding.evidence).toBe(`tabindex="${value}"`);
  });

  it('flags tabindex=" 3 " (trimmed before parsing)', () => {
    // The sanitizer already trims attribute values, so set the padded value after parsing.
    const doc = build(`<div id="t" tabindex="3">x<b>CHILD-MARKER</b></div>`);
    doc.getElementById("t")?.setAttribute("tabindex", " 3 ");
    const results = findPositiveTabindexFindings(doc);
    expect(results).toHaveLength(1);
    expectShape(doc, results[0], "t", POSITIVE);
    expect(results[0].finding.evidence).toBe('tabindex=" 3 "');
  });

  it.each(["0", "-1", "", "abc", "1.5"])("does not flag tabindex=%j", (value) => {
    const doc = build(`<div id="t" tabindex="${value}">x</div>`);
    expect(findPositiveTabindexFindings(doc)).toEqual([]);
  });

  it("does not flag an absent tabindex", () => {
    expect(findPositiveTabindexFindings(build(`<div id="t">x</div>`))).toEqual([]);
  });

  it("flags 1 but not 0 on adjacent elements", () => {
    const doc = build(`<div id="a" tabindex="0">a</div><div id="b" tabindex="1">b</div>`);
    const results = findPositiveTabindexFindings(doc);
    expect(results.map((r) => r.stampedId)).toEqual([stampOf(doc, "b")]);
  });
});

describe("findRoleNotFocusableFindings: flagged", () => {
  const cases: [string, string, string][] = [
    ["span role=link", `<span id="t" role="link">x</span>`, "link"],
    ["div role=button", `<div id="t" role="button">x</div>`, "button"],
    ["a without href role=button", `<a id="t" role="button">x</a>`, "button"],
    ["uppercase role", `<span id="t" role="LINK">x</span>`, "link"],
    ["multi-token role", `<span id="t" role="button foo">x</span>`, "button"],
  ];

  it.each(cases)("flags %s without tabindex", (_name, markup, role) => {
    const doc = build(markup.replace(">x<", ">x<b>CHILD-MARKER</b><"));
    const results = findRoleNotFocusableFindings(doc);
    expect(results).toHaveLength(1);
    expectShape(doc, results[0], "t", ROLE);
    expect(results[0].finding.evidence).toContain(`role="${role}" without tabindex on <`);
  });

  it("flags tabindex=-1 (documented decision)", () => {
    const doc = build(`<span id="t" role="link" tabindex="-1">x</span>`);
    const results = findRoleNotFocusableFindings(doc);
    expect(results).toHaveLength(1);
    expectShape(doc, results[0], "t", ROLE);
    expect(results[0].finding.evidence).toBe(`role="link" with tabindex="-1" on <span>`);
  });

  it("flags empty and non-numeric tabindex", () => {
    const doc = build(`<span id="a" role="button" tabindex="">x</span><span id="b" role="button" tabindex="abc">x</span>`);
    expect(findRoleNotFocusableFindings(doc)).toHaveLength(2);
  });
});

describe("findRoleNotFocusableFindings: not flagged", () => {
  it("accepts tabindex=0", () => {
    expect(findRoleNotFocusableFindings(build(`<span id="t" role="button" tabindex="0">x</span>`))).toEqual([]);
  });

  it("leaves positive tabindex to the positive-tabindex rule", () => {
    const doc = build(`<span id="t" role="button" tabindex="2">x</span>`);
    expect(findRoleNotFocusableFindings(doc)).toEqual([]);
    const results = findPositiveTabindexFindings(doc);
    expect(results).toHaveLength(1);
    expect(results[0].finding.ruleId).toBe(POSITIVE);
  });

  const native: [string, string][] = [
    ["button", `<button id="t" role="link">x</button>`],
    ["a[href]", `<a id="t" href="#x" role="button">x</a>`],
    ["input text", `<input id="t" type="text" role="button">`],
    ["select", `<select id="t" role="button"><option>a</option></select>`],
    ["textarea", `<textarea id="t" role="button"></textarea>`],
    ["summary", `<details><summary id="t" role="button">x</summary></details>`],
  ];
  it.each(native)("does not flag native %s", (_name, markup) => {
    expect(findRoleNotFocusableFindings(build(markup))).toEqual([]);
  });

  it("does not flag input type=hidden", () => {
    expect(findRoleNotFocusableFindings(build(`<input id="t" type="hidden" role="button">`))).toEqual([]);
  });

  it.each(["tab", "checkbox", "menuitem", ""])("does not flag role=%j", (role) => {
    expect(findRoleNotFocusableFindings(build(`<span id="t" role="${role}">x</span>`))).toEqual([]);
  });

  it("does not flag elements without a role", () => {
    expect(findRoleNotFocusableFindings(build(`<span id="t">x</span>`))).toEqual([]);
  });
});

describe("hidden or disabled elements", () => {
  const cases: [string, string][] = [
    ["hidden", `<span id="t" role="button" hidden>x</span>`],
    ["aria-hidden", `<span id="t" role="button" aria-hidden="true">x</span>`],
    ["disabled", `<span id="t" role="button" disabled>x</span>`],
  ];
  it.each(cases)("does not flag %s", (_name, markup) => {
    const doc = build(markup);
    expect(doc.getElementById("t")).not.toBeNull();
    expect(findRoleNotFocusableFindings(doc)).toEqual([]);
    expect(runKeyboardChecks(doc)).toEqual([]);
  });

  // Computed style needs a document with a view, as in the real preview iframe. A DOMParser document has none.
  const styleCases: [string, string][] = [
    ["display:none", `<span id="t" role="button" style="display:none">x</span>`],
    ["visibility:hidden", `<span id="t" role="button" style="visibility:hidden">x</span>`],
  ];
  it.each(styleCases)("does not flag inline %s in a document with a view", (_name, markup) => {
    const frame = document.createElement("iframe");
    document.body.appendChild(frame);
    try {
      const frameDoc = frame.contentDocument;
      if (frameDoc === null) throw new Error("iframe document unavailable");
      frameDoc.open();
      frameDoc.write(prepareDocument(`<!DOCTYPE html><html><body>${markup}</body></html>`));
      frameDoc.close();
      expect(frameDoc.defaultView).not.toBeNull();
      expect(frameDoc.getElementById("t")).not.toBeNull();
      expect(findRoleNotFocusableFindings(frameDoc)).toEqual([]);
      expect(runKeyboardChecks(frameDoc)).toEqual([]);
    } finally {
      frame.remove();
    }
  });
});

describe("elements without data-pd-id", () => {
  it("are skipped without throwing", () => {
    const doc = parse(
      `<!DOCTYPE html><html><body><span role="link">x</span><div tabindex="3">y</div></body></html>`,
    );
    expect(() => runKeyboardChecks(doc)).not.toThrow();
    expect(findPositiveTabindexFindings(doc)).toEqual([]);
    expect(findRoleNotFocusableFindings(doc)).toEqual([]);
    expect(runKeyboardChecks(doc)).toEqual([]);
  });
});

describe("runKeyboardChecks", () => {
  const body =
    `<div id="b" tabindex="4">b</div>` +
    `<span id="both" role="link" tabindex="-1">x</span>` +
    `<span id="a" role="button">a</span>` +
    `<div id="c" tabindex="2">c</div>`;

  it("combines both rules sorted by numeric stampedId then ruleId, without duplicate ids", () => {
    const doc = build(body);
    const results = runKeyboardChecks(doc);
    expect(results.map((r) => r.finding.id)).toEqual([
      `${POSITIVE}::${stampOf(doc, "b")}`,
      `${ROLE}::${stampOf(doc, "both")}`,
      `${ROLE}::${stampOf(doc, "a")}`,
      `${POSITIVE}::${stampOf(doc, "c")}`,
    ]);
    expect(new Set(results.map((r) => r.finding.id)).size).toBe(results.length);
    const nums = results.map((r) => Number(r.stampedId));
    expect([...nums].sort((x, y) => x - y)).toEqual(nums);
  });

  it("sorts numerically, not lexically, when ids pass 9", () => {
    const filler = Array.from({ length: 12 }, () => `<p>f</p>`).join("");
    const doc = build(`<div id="early" tabindex="1">e</div>${filler}<div id="late" tabindex="1">l</div>`);
    const results = runKeyboardChecks(doc);
    expect(results.map((r) => r.stampedId)).toEqual([stampOf(doc, "early"), stampOf(doc, "late")]);
    expect(Number(results[1].stampedId)).toBeGreaterThan(10);
  });

  it("orders two rules on one element by ruleId", () => {
    // Positive tabindex excludes the role rule for the same element (tabindex >= 0), so two rules cannot
    // currently co-occur on one element; each applicable rule is still reported for its own element.
    const doc = build(`<span id="p" role="button" tabindex="3">p</span><span id="r" role="button">r</span>`);
    const results = runKeyboardChecks(doc);
    expect(forElement(doc, results, "p").map((r) => r.finding.ruleId)).toEqual([POSITIVE]);
    expect(forElement(doc, results, "r").map((r) => r.finding.ruleId)).toEqual([ROLE]);
  });

  it("returns Banshee findings only, never suspected", () => {
    for (const r of runKeyboardChecks(build(body))) {
      expect(r.finding.category).toBe("banshee");
      expect(r.finding.severity).not.toBe("suspected");
      expect(r.finding.suspected).toBe(false);
    }
  });

  it("is repeatable: two runs give deep-equal results", () => {
    const doc = build(body);
    expect(runKeyboardChecks(doc)).toEqual(runKeyboardChecks(doc));
  });

  it("returns [] for an empty document and for a document without relevant elements", () => {
    expect(runKeyboardChecks(parse(""))).toEqual([]);
    expect(runKeyboardChecks(build(`<p>hello</p><button>ok</button><a href="#x">go</a>`))).toEqual([]);
  });

  it("avoids overclaiming words in finding text", () => {
    const results = runKeyboardChecks(build(body));
    expect(results.length).toBeGreaterThan(0);
    for (const { finding } of results) {
      const text = `${finding.title} ${finding.explanation} ${finding.evidence}`.toLowerCase();
      for (const word of ["wcag conformance", "compliant", "accessible page", "illegal"]) {
        expect(text).not.toContain(word);
      }
    }
  });
});
