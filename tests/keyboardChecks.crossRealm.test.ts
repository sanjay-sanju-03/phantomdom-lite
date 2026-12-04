/**
 * Cross-realm regression test for keyboard checks (Req 4.8, 4.9).
 *
 * jsdom does not implement named-property clobbering, so this is a regression test only and not proof of
 * protection; proof comes from the live srcdoc iframe check in task 20.
 *
 * Realm: the document under test is the `contentDocument` of an iframe created inside the jsdom test document, so
 * its nodes come from a different jsdom window than the `Node`/`Element` constructors that keyboardChecks.ts
 * imports. A separate `new JSDOM(...)` window is NOT used: jsdom is only a transitive vitest dependency here and has
 * no type declarations, so importing it would break `tsc --noEmit`. The iframe route is used alone.
 *
 * Document construction (variant 1, "clobbering document that slipped through"): the page is first run through
 * `prepareDocument` WITHOUT the six-control form, the form markup is then inserted into that stamped HTML string, and
 * `stampIds` stamps the result. This route guarantees the form is present whatever the sanitizer does with it, and is
 * what a clobbering document would look like if it reached the checks. Variant 2 sends the same page through plain
 * `prepareDocument`; it was observed that in this repo (jsdom) the six-control form SURVIVES the sanitizer, and the
 * test asserts that.
 */
import { afterEach, describe, expect, it } from "vitest";
import keyboardChecksSource from "../src/engine/keyboardChecks.ts?raw";
import { runKeyboardChecks } from "../src/engine/keyboardChecks";
import { prepareDocument, stampIds } from "../src/engine/sanitize";

const POSITIVE = "phantom-positive-tabindex";
const ROLE = "phantom-role-not-focusable";
const CLOBBER_NAMES = ["getAttribute", "hasAttribute", "querySelectorAll", "matches", "children", "attributes"];

const FORM = `<form id="f" action="#">${CLOBBER_NAMES.map(
  (name) => `<input name="${name}" type="text" aria-label="${name}">`,
).join("")}<input id="pos" name="q" type="text" tabindex="3" aria-label="query"></form>`;

const LINK = `<span id="lnk" role="link">Help</span>`;

function page(body: string): string {
  return `<!DOCTYPE html><html><head><title>t</title></head><body><main><h1>Title</h1>${body}</main></body></html>`;
}

/** Stamped HTML that keeps the six-control form (variant 1). */
function stampedWithForm(): string {
  const withoutForm = prepareDocument(page(LINK));
  return stampIds(withoutForm.replace("</main>", `${FORM}</main>`));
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

afterEach(() => {
  for (const iframe of iframes.splice(0)) iframe.remove();
});

describe("runKeyboardChecks across realms", () => {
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
  });

  it("reports the real findings with correct stampedIds and does not throw", () => {
    const html = stampedWithForm();
    const doc = foreignDocument(html);
    const posStamp = stampOf(doc, "#pos");
    const linkStamp = stampOf(doc, "#lnk");

    let results: ReturnType<typeof runKeyboardChecks> = [];
    expect(() => {
      results = runKeyboardChecks(doc);
    }).not.toThrow();

    expect(results.map((r) => [r.stampedId, r.finding.ruleId])).toEqual(
      [
        [posStamp, POSITIVE],
        [linkStamp, ROLE],
      ].sort((a, b) => Number(a[0]) - Number(b[0])),
    );
    const pos = results.find((r) => r.finding.ruleId === POSITIVE);
    expect(pos?.finding.id).toBe(`${POSITIVE}::${posStamp}`);
    expect(pos?.finding.evidence).toBe('tabindex="3"');
    expect(pos?.finding.selector).toBe("input#pos");
    expect(pos?.finding.htmlSnippet.startsWith("<input")).toBe(true);
    const link = results.find((r) => r.finding.ruleId === ROLE);
    expect(link?.finding.id).toBe(`${ROLE}::${linkStamp}`);
    expect(link?.finding.selector).toBe("span#lnk");
  });

  it("returns results deep-equal to a same-realm run on the same HTML", () => {
    const html = stampedWithForm();
    const foreign = runKeyboardChecks(foreignDocument(html));
    const local = runKeyboardChecks(sameRealmDocument(html));
    expect(foreign).toHaveLength(2);
    expect(foreign).toEqual(local);
  });

  it("reports the real findings when the form is sent through plain prepareDocument", () => {
    const html = prepareDocument(page(`${FORM}${LINK}`));
    const doc = foreignDocument(html);

    // Observed behavior (jsdom, DOMPurify 3 + defensive pass): the six-control form SURVIVES prepareDocument.
    expect(doc.getElementById("f")).not.toBeNull();

    let results: ReturnType<typeof runKeyboardChecks> = [];
    expect(() => {
      results = runKeyboardChecks(doc);
    }).not.toThrow();

    const linkStamp = stampOf(doc, "#lnk");
    expect(results.some((r) => r.stampedId === linkStamp && r.finding.ruleId === ROLE)).toBe(true);
    expect(results.some((r) => r.stampedId === stampOf(doc, "#pos") && r.finding.ruleId === POSITIVE)).toBe(true);
    expect(results).toHaveLength(2);
    expect(results).toEqual(runKeyboardChecks(sameRealmDocument(html)));
  });
});

describe("keyboardChecks.ts source", () => {
  const code = keyboardChecksSource
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((line) => line.replace(/(^|\s)\/\/.*$/, "$1"))
    .join("\n");

  it("has no instanceof", () => {
    expect(code).not.toMatch(/\binstanceof\b/);
  });

  it("does not read .elements or .action members", () => {
    expect(code).not.toMatch(/\.elements\b/);
    expect(code).not.toMatch(/\.action\b/);
  });

  it("calls getAttribute only through .call(", () => {
    const calls = code.match(/\.getAttribute\b(?!\.call\()/g) ?? [];
    // The single permitted non-call reference captures the prototype method: `Element.prototype.getAttribute`.
    expect(calls).toHaveLength(1);
    expect(code).toMatch(/Element\.prototype\.getAttribute\b/);
    expect(code).not.toMatch(/\b(el|node|element)\.getAttribute\s*\(/);
  });
});
