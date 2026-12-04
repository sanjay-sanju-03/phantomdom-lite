/**
 * Cross-realm regression test for dark-pattern checks (Req 4.8, 4.9).
 *
 * jsdom does not implement named-property clobbering, so this is a regression test only and not proof of
 * protection; proof comes from the live srcdoc iframe check in task 20.
 *
 * Realm: the document under test is the `contentDocument` of an iframe created inside the jsdom test document, so
 * its nodes come from a different jsdom window than the `Node`/`Element` constructors that darkPatternChecks.ts
 * imports. A separate `new JSDOM(...)` window is NOT used: jsdom is only a transitive vitest dependency here and has
 * no type declarations, so importing it would break `tsc --noEmit`. The iframe route is used alone.
 *
 * Document construction, variant 1 ("clobbering document that slipped through"): the page (decline button and
 * urgency paragraph) is first run through `prepareDocument` WITHOUT the form, the form markup (six controls named
 * getAttribute, hasAttribute, querySelectorAll, matches, children, attributes, plus a pre-checked marketing checkbox
 * with a label[for]) is then inserted into that string, and `stampIds` stamps the result. This guarantees the form
 * is present whatever the sanitizer does with it. Variant 2 sends the full page through plain `prepareDocument`;
 * it is probed by the test below, which asserts what actually happens: in this repo (jsdom) the form SURVIVES the
 * sanitizer, including all six named controls, and the same three findings are reported.
 */
import { afterEach, describe, expect, it } from "vitest";
import darkPatternSource from "../src/engine/darkPatternChecks.ts?raw";
import { runDarkPatternChecks } from "../src/engine/darkPatternChecks";
import { prepareDocument, stampIds } from "../src/engine/sanitize";
import type { LocatedFinding } from "../src/engine/types";

const OPTIN = "phantom-prechecked-optin";
const SHAMING = "phantom-confirm-shaming";
const URGENCY = "phantom-urgency-cue";
const CLOBBER_NAMES = ["getAttribute", "hasAttribute", "querySelectorAll", "matches", "children", "attributes"];

const FORM = `<form id="f" action="#">${CLOBBER_NAMES.map(
  (name) => `<input name="${name}" type="text" aria-label="${name}">`,
).join("")}<input id="optin" name="offers" type="checkbox" checked><label for="optin">Send me offers and newsletters from partners</label></form>`;

const NEXT_TO_FORM = `<button id="decline" type="button">No thanks, I don't like saving money</button><p id="timer">Offer ends in 04:59 - hurry</p>`;

function page(body: string): string {
  return `<!DOCTYPE html><html><head><title>t</title></head><body><main><h1>Title</h1>${body}</main></body></html>`;
}

/** Stamped HTML that keeps the six-control form (variant 1). */
function stampedWithForm(): string {
  const withoutForm = prepareDocument(page(NEXT_TO_FORM));
  // prepareDocument already stamps data-pd-id on h1, so anchor on the closing tag; stampIds re-stamps the result.
  const withForm = withoutForm.replace("</main>", `${FORM}</main>`);
  if (withForm === withoutForm) throw new Error("Form was not inserted");
  return stampIds(withForm);
}

const iframes: HTMLIFrameElement[] = [];

function foreignDocument(html: string): Document {
  const iframe = document.createElement("iframe");
  document.body.appendChild(iframe);
  iframes.push(iframe);
  const doc = iframe.contentDocument;
  if (doc === null) throw new Error("iframe has no contentDocument");
  doc.open();
  doc.write(html);
  doc.close();
  return doc;
}

function sameRealmDocument(html: string): Document {
  return new DOMParser().parseFromString(html, "text/html");
}

function stampOf(doc: Document, selector: string): string {
  const stamp = doc.querySelector(selector)?.getAttribute("data-pd-id");
  if (stamp === null || stamp === undefined) throw new Error(`No stamped element for ${selector}`);
  return stamp;
}

function run(doc: Document): LocatedFinding[] {
  let results: LocatedFinding[] = [];
  expect(() => {
    results = runDarkPatternChecks(doc);
  }).not.toThrow();
  return results;
}

function expectThreeFindings(doc: Document, results: LocatedFinding[]): void {
  const optin = stampOf(doc, "#optin");
  const decline = stampOf(doc, "#decline");
  const timer = stampOf(doc, "#timer");
  const expected = [
    [optin, OPTIN],
    [decline, SHAMING],
    [timer, URGENCY],
  ].sort((a, b) => Number(a[0]) - Number(b[0]) || (a[1] < b[1] ? -1 : 1));
  expect(results.map((r) => [r.stampedId, r.finding.ruleId])).toEqual(expected);
  for (const [stamp, rule] of expected) {
    expect(results.find((r) => r.stampedId === stamp)?.finding.id).toBe(`${rule}::${stamp}`);
  }
}

afterEach(() => {
  for (const iframe of iframes.splice(0)) iframe.remove();
});

describe("runDarkPatternChecks across realms", () => {
  it("uses a different realm for the iframe document", () => {
    const doc = foreignDocument(stampedWithForm());
    expect(doc.defaultView).not.toBe(window);
    expect(doc.createElement("div") instanceof Element).toBe(false);
  });

  it("keeps the six-control form in the stamped document", () => {
    const doc = foreignDocument(stampedWithForm());
    for (const name of CLOBBER_NAMES) {
      expect(doc.querySelectorAll(`#f [name="${name}"]`)).toHaveLength(1);
    }
    expect(doc.querySelector("#f #optin")).not.toBeNull();
  });

  it("reports exactly the opt-in, shaming and urgency findings with correct stampedIds", () => {
    const doc = foreignDocument(stampedWithForm());
    const results = run(doc);
    expect(results).toHaveLength(3);
    expectThreeFindings(doc, results);
  });

  it("marks every finding as a suspected mimic with the heuristic explanation", () => {
    const results = run(foreignDocument(stampedWithForm()));
    expect(results).toHaveLength(3);
    for (const { finding } of results) {
      expect(finding.category).toBe("mimic");
      expect(finding.severity).toBe("suspected");
      expect(finding.suspected).toBe(true);
      expect(finding.explanation.startsWith("Possible pattern: heuristic, verify manually.")).toBe(true);
    }
  });

  it("returns results deep-equal to a same-realm run on the same HTML", () => {
    const html = stampedWithForm();
    const foreign = run(foreignDocument(html));
    const local = run(sameRealmDocument(html));
    expect(foreign).toHaveLength(3);
    expect(foreign).toEqual(local);
  });

  it("reports the same findings when the full page goes through plain prepareDocument", () => {
    const html = prepareDocument(page(`${FORM}${NEXT_TO_FORM}`));
    const doc = foreignDocument(html);
    // Observed behavior (jsdom, DOMPurify 3 + defensive pass): the six-control form SURVIVES prepareDocument.
    expect(doc.getElementById("f")).not.toBeNull();
    for (const name of CLOBBER_NAMES) {
      expect(doc.querySelectorAll(`#f [name="${name}"]`)).toHaveLength(1);
    }
    const results = run(doc);
    expect(results).toHaveLength(3);
    expectThreeFindings(doc, results);
    expect(results).toEqual(run(sameRealmDocument(html)));
  }, 30000);
});

describe("darkPatternChecks.ts source", () => {
  const code = darkPatternSource
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((line) => line.replace(/(^|\s)\/\/.*$/, "$1"))
    .join("\n");

  it("has no instanceof", () => {
    expect(code).not.toMatch(/\binstanceof\b/);
  });

  it("does not read .elements, .action, .labels or .form members", () => {
    expect(code).not.toMatch(/\.elements\b/);
    expect(code).not.toMatch(/\.action\b/);
    expect(code).not.toMatch(/\.labels\b/);
    expect(code).not.toMatch(/\.form\b/);
  });

  it("calls getAttribute and hasAttribute only through .call(", () => {
    expect(code).not.toMatch(/\.(?:getAttribute|hasAttribute)\s*\(/);
    // Prototype references are allowed: `Element.prototype.getAttribute`, used later as `dom.getAttribute.call(`.
    expect(code).toMatch(/\.getAttribute\.call\(/);
    expect(code).toMatch(/\.hasAttribute\.call\(/);
  });
});
