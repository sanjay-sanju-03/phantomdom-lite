/**
 * Unit tests for the three built-in samples (Req 1.8, 1.10, 1.11, 5.9, 5.10).
 *
 * Limitation: jsdom cannot run the audit frame (real layout, computed contrast, real axe in an iframe), so this
 * file does NOT prove the real axe audit of any sample. It checks the sample markup, the sanitizer and stamping
 * on it, and the two engine heuristics that work on parsed DOM. The real-browser audit per sample and browser is
 * run and recorded separately.
 */
import { describe, expect, it } from "vitest";
import { runDarkPatternChecks } from "../src/engine/darkPatternChecks";
import { runKeyboardChecks } from "../src/engine/keyboardChecks";
import { prepareDocument, validateInputSize } from "../src/engine/sanitize";
import type { LocatedFinding } from "../src/engine/types";
import { DEFAULT_SAMPLE_ID, getSample, SAMPLES, type Sample } from "../src/samples";

const PNG_PREFIX = "data:image/png";

function parse(html: string): Document {
  return new DOMParser().parseFromString(html, "text/html");
}

function all(doc: Document): Element[] {
  return Array.from(doc.querySelectorAll("*"));
}

function prepared(sample: Sample): Document {
  return parse(prepareDocument(sample.html));
}

function ruleIds(results: LocatedFinding[]): string[] {
  return results.map((r) => r.finding.ruleId);
}

function count(results: LocatedFinding[], ruleId: string): number {
  return results.filter((r) => r.finding.ruleId === ruleId).length;
}

const grimmart = getSample("grimmart-checkout");
const moonlit = getSample("moonlit-signup");
const lantern = getSample("lantern-books");

describe("sample registry", () => {
  it("has exactly three samples in the expected order with the expected names", () => {
    expect(SAMPLES.map((s) => s.id)).toEqual(["grimmart-checkout", "moonlit-signup", "lantern-books"]);
    expect(SAMPLES.map((s) => s.name)).toEqual(["Grimmart Checkout", "Moonlit Signup", "Lantern Books"]);
  });

  it("defaults to Grimmart Checkout and getSample resolves each id", () => {
    expect(DEFAULT_SAMPLE_ID).toBe("grimmart-checkout");
    for (const sample of SAMPLES) {
      expect(getSample(sample.id)).toBe(sample);
    }
  });

  it("getSample throws for an unknown id", () => {
    expect(() => getSample("nope" as Sample["id"])).toThrow(/Unknown sample/);
  });

  it("every description is non-empty", () => {
    for (const sample of SAMPLES) {
      expect(sample.description.trim().length).toBeGreaterThan(0);
    }
  });
});

describe.each(SAMPLES.map((s) => [s.name, s] as const))("%s: static safety and hygiene", (_name, sample) => {
  const raw = parse(sample.html);

  it("is non-empty, well under the size limit, and passes validateInputSize", () => {
    expect(sample.html.trim().length).toBeGreaterThan(0);
    expect(validateInputSize(sample.html)).toBeNull();
    expect(new TextEncoder().encode(sample.html).length).toBeLessThan(20_000);
  });

  it("prepareDocument does not throw", () => {
    expect(() => prepareDocument(sample.html)).not.toThrow();
  });

  it("has no script, iframe, object, embed, link, base or meta http-equiv elements", () => {
    expect(raw.querySelectorAll("script")).toHaveLength(0);
    expect(raw.querySelectorAll("iframe, object, embed, link, base, meta[http-equiv]")).toHaveLength(0);
  });

  it("has no on* attributes, javascript: URLs, external URLs or form actions", () => {
    for (const el of all(raw)) {
      for (const attr of Array.from(el.attributes)) {
        expect(attr.name.toLowerCase().startsWith("on"), `${el.tagName} ${attr.name}`).toBe(false);
        expect(attr.value, `${el.tagName} ${attr.name}`).not.toMatch(/javascript:/i);
        expect(attr.value, `${el.tagName} ${attr.name}`).not.toMatch(/https?:/i);
        expect(attr.value.trim(), `${el.tagName} ${attr.name}`).not.toMatch(/^\/\//);
      }
    }
    expect(raw.querySelectorAll("form[action]")).toHaveLength(0);
  });

  it("has no external URLs, @import or non-PNG url(...) in style text or style attributes", () => {
    const cssTexts = [
      ...Array.from(raw.querySelectorAll("style")).map((s) => s.textContent ?? ""),
      ...Array.from(raw.querySelectorAll("[style]")).map((e) => e.getAttribute("style") ?? ""),
    ];
    for (const css of cssTexts) {
      expect(css).not.toMatch(/https?:|\/\//i);
      expect(css).not.toMatch(/@import/i);
      for (const match of css.matchAll(/url\(\s*(['"]?)([^)'"]*)\1\s*\)/gi)) {
        expect(match[2].startsWith(PNG_PREFIX)).toBe(true);
      }
      expect((css.match(/url\(/gi) ?? []).length).toBe((css.match(/url\(\s*['"]?data:image\/png/gi) ?? []).length);
    }
  });

  it("has unique id values", () => {
    const ids = Array.from(raw.querySelectorAll("[id]")).map((e) => e.getAttribute("id"));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("uses data:image/png for every img src", () => {
    for (const img of Array.from(raw.querySelectorAll("img"))) {
      expect((img.getAttribute("src") ?? "").startsWith(PNG_PREFIX)).toBe(true);
    }
  });

  it('has lang="en" and a non-empty title', () => {
    expect(raw.documentElement.getAttribute("lang")).toBe("en");
    expect((raw.querySelector("title")?.textContent ?? "").trim().length).toBeGreaterThan(0);
  });

  it("keeps the same id set after sanitizing and stamps data-pd-id in document order", () => {
    const doc = prepared(sample);
    const idsOf = (d: Document): string[] =>
      Array.from(d.querySelectorAll("[id]"))
        .map((e) => e.getAttribute("id") ?? "")
        .sort();
    expect(idsOf(doc)).toEqual(idsOf(raw));
    const elements = all(doc);
    elements.forEach((el, index) => {
      expect(el.getAttribute("data-pd-id")).toBe(String(index + 1));
    });
    const stamps = elements.map((e) => e.getAttribute("data-pd-id"));
    expect(new Set(stamps).size).toBe(stamps.length);
  });

  it("never uses overclaiming wording", () => {
    const text = `${sample.html}\n${sample.description}`.toLowerCase();
    for (const phrase of [
      "fake countdown",
      "illegal",
      "deceptive intent",
      "dark pattern",
      "wcag",
      "compliant",
      "page is accessible",
    ]) {
      expect(text, phrase).not.toContain(phrase);
    }
  });
});

const CLOBBER_NAMES = [
  "getAttribute",
  "hasAttribute",
  "querySelectorAll",
  "querySelector",
  "matches",
  "children",
  "attributes",
  "setAttribute",
  "removeAttribute",
  "remove",
  "closest",
  "contains",
  "getElementsByTagName",
  "getElementById",
  "id",
  "name",
  "title",
  "length",
  "elements",
  "action",
  "method",
  "target",
  "submit",
  "reset",
  "style",
  "className",
  "innerHTML",
  "outerHTML",
  "tagName",
  "nodeType",
  "parentNode",
  "textContent",
];

describe("no control or element shadows a DOM member (jsdom-level check of the 13.1 acceptance rule)", () => {
  const forbidden = new Set([...CLOBBER_NAMES, ...CLOBBER_NAMES.map((n) => n.toLowerCase())]);

  it.each(SAMPLES.map((s) => [s.name, s] as const))("%s", (_name, sample) => {
    const raw = parse(sample.html);
    const candidates = Array.from(raw.querySelectorAll("input, select, textarea, button, [name], [id]"));
    for (const el of candidates) {
      for (const attr of ["name", "id"]) {
        const value = el.getAttribute(attr);
        if (value !== null) {
          expect(forbidden.has(value), `${el.tagName} ${attr}="${value}"`).toBe(false);
        }
      }
    }
  });
});

describe("Grimmart Checkout through the real checks", () => {
  const doc = prepared(grimmart);
  const keyboard = runKeyboardChecks(doc);
  const dark = runDarkPatternChecks(doc);

  it("yields one positive-tabindex and one role-not-focusable keyboard finding", () => {
    expect(count(keyboard, "phantom-positive-tabindex")).toBe(1);
    expect(count(keyboard, "phantom-role-not-focusable")).toBe(1);
    expect(keyboard).toHaveLength(2);
  });

  it("yields exactly the three dark-pattern rules, with urgency firing for the timer and the stock count", () => {
    expect([...new Set(ruleIds(dark))].sort()).toEqual([
      "phantom-confirm-shaming",
      "phantom-prechecked-optin",
      "phantom-urgency-cue",
    ]);
    expect(count(dark, "phantom-prechecked-optin")).toBe(1);
    expect(count(dark, "phantom-confirm-shaming")).toBe(1);
    expect(count(dark, "phantom-urgency-cue")).toBe(2);
    expect(dark).toHaveLength(4);
  });

  it("evidence quotes the expected texts", () => {
    const evidenceOf = (ruleId: string): string[] =>
      dark.filter((r) => r.finding.ruleId === ruleId).map((r) => r.finding.evidence);
    const optin = evidenceOf("phantom-prechecked-optin");
    expect(optin.filter((e) => e.includes("Send me offers and newsletters from our partners"))).toHaveLength(1);
    expect(evidenceOf("phantom-confirm-shaming")[0]).toContain("No thanks, I don't like saving money");
    const urgency = evidenceOf("phantom-urgency-cue");
    expect(urgency.some((e) => e.includes("Offer ends in 04:59"))).toBe(true);
    expect(urgency.some((e) => e.includes("Only 3 left"))).toBe(true);
  });

  it("contains the markup that real axe rules are expected to flag (markup facts only; axe rule ids are verified in the real-browser run)", () => {
    const raw = parse(grimmart.html);
    expect(raw.querySelectorAll("img:not([alt])").length).toBeGreaterThan(0);
    const labelled = new Set(Array.from(raw.querySelectorAll("label[for]")).map((l) => l.getAttribute("for")));
    const unlabelled = Array.from(raw.querySelectorAll("input")).filter((i) => !labelled.has(i.getAttribute("id")));
    expect(unlabelled.length).toBeGreaterThan(0);
    const emptyButtons = Array.from(raw.querySelectorAll("button")).filter(
      (b) => (b.textContent ?? "").trim() === "" && !b.hasAttribute("aria-label") && !b.hasAttribute("aria-labelledby"),
    );
    expect(emptyButtons.length).toBeGreaterThan(0);
    expect(raw.querySelector(".fee")).not.toBeNull();
    expect(raw.querySelector("style")?.textContent ?? "").toMatch(/\.fee\s*\{[^}]*color:\s*#bbbbbb[^}]*background:\s*#ffffff/);
  });
});

describe("Moonlit Signup through the real checks", () => {
  const doc = prepared(moonlit);

  it("yields no dark-pattern (mimic) finding", () => {
    expect(runDarkPatternChecks(doc)).toEqual([]);
  });

  it("yields one phantom-positive-tabindex finding", () => {
    expect(count(runKeyboardChecks(doc), "phantom-positive-tabindex")).toBe(1);
  });

  it("contains an unlabeled input, an img without alt and an empty button (markup facts only)", () => {
    const raw = parse(moonlit.html);
    const labelled = new Set(Array.from(raw.querySelectorAll("label[for]")).map((l) => l.getAttribute("for")));
    expect(Array.from(raw.querySelectorAll("input")).some((i) => !labelled.has(i.getAttribute("id")))).toBe(true);
    expect(raw.querySelectorAll("img:not([alt])").length).toBeGreaterThan(0);
    expect(
      Array.from(raw.querySelectorAll("button")).some(
        (b) => (b.textContent ?? "").trim() === "" && !b.hasAttribute("aria-label"),
      ),
    ).toBe(true);
  });
});

describe("Lantern Books through the real checks", () => {
  const raw = parse(lantern.html);
  const doc = prepared(lantern);

  it("yields no keyboard and no dark-pattern findings", () => {
    expect(runKeyboardChecks(doc)).toEqual([]);
    expect(runDarkPatternChecks(doc)).toEqual([]);
  });

  it("has no tabindex, no role on spans and no checkbox", () => {
    expect(raw.querySelectorAll("[tabindex]")).toHaveLength(0);
    expect(raw.querySelectorAll("span[role]")).toHaveLength(0);
    expect(raw.querySelectorAll("input[type='checkbox']")).toHaveLength(0);
  });

  it("has exactly one main, h1, header and footer", () => {
    for (const tag of ["main", "h1", "header", "footer"]) {
      expect(raw.querySelectorAll(tag), tag).toHaveLength(1);
    }
  });

  it("gives every input and select a matching label[for]", () => {
    const labelled = new Set(Array.from(raw.querySelectorAll("label[for]")).map((l) => l.getAttribute("for")));
    const controls = Array.from(raw.querySelectorAll("input, select"));
    expect(controls.length).toBeGreaterThan(0);
    for (const control of controls) {
      const id = control.getAttribute("id");
      expect(id).toBeTruthy();
      expect(labelled.has(id)).toBe(true);
    }
  });

  it("gives every img a non-empty alt", () => {
    const images = Array.from(raw.querySelectorAll("img"));
    expect(images.length).toBeGreaterThan(0);
    for (const img of images) {
      expect((img.getAttribute("alt") ?? "").trim().length).toBeGreaterThan(0);
    }
  });
});

describe.each(SAMPLES.map((s) => [s.name, s] as const))("%s: determinism and locatability", (_name, sample) => {
  const doc = prepared(sample);

  it("two runs of each check are deeply equal", () => {
    expect(runKeyboardChecks(doc)).toEqual(runKeyboardChecks(doc));
    expect(runDarkPatternChecks(doc)).toEqual(runDarkPatternChecks(doc));
  });

  it("every finding stampedId resolves to exactly one element", () => {
    for (const located of [...runKeyboardChecks(doc), ...runDarkPatternChecks(doc)]) {
      expect(doc.querySelectorAll(`[data-pd-id="${located.stampedId}"]`)).toHaveLength(1);
    }
  });
});
