// Throwaway: checks, in a real browser, that DOM clobbering is real and that prepareDocument survives it.
import { prepareDocument } from "../../src/engine/sanitize";

const wrap = (b) => `<!DOCTYPE html><html><head><title>t</title></head><body>${b}</body></html>`;
const NAMES_NOT_CHECKED_BY_DOMPURIFY = ["localName", "getAttribute", "hasAttribute", "remove", "outerHTML", "querySelectorAll", "matches", "children"];
const cases = {
  imgFormDocumentClobber: wrap(`<img name="querySelectorAll"><form name="body"><input id="i1" name="q"></form><p>x</p>`),
  formControlsRemoveAttributeAndAttributes: wrap(`<form action="javascript:alert(1)"><input name="removeAttribute"><input name="attributes"></form><p>after</p>`),
  formControlsShadowingUncheckedMembers: wrap(
    `<form id="f" onsubmit="alert(1)" action="http://evil.example/" target="_blank" data-pd-id="999" data-phantom-index="3">` +
      NAMES_NOT_CHECKED_BY_DOMPURIFY.map((n) => `<input name="${n}">`).join("") + `</form><p>after</p>`),
};

const result = { userAgent: navigator.userAgent, rawParseIsClobbered: {}, prepareDocument: {} };

// 1. Prove clobbering is real in this browser by parsing the RAW html.
const raw = new DOMParser().parseFromString(cases.imgFormDocumentClobber, "text/html");
result.rawParseIsClobbered.documentBodyIsHTMLBodyElement = raw.body instanceof HTMLBodyElement;
result.rawParseIsClobbered.documentQuerySelectorAllIsFunction = typeof raw.querySelectorAll === "function";
const rawForm = new DOMParser().parseFromString(cases.formControlsShadowingUncheckedMembers, "text/html").getElementById("f");
try { rawForm.getAttribute("id"); result.rawParseIsClobbered.formGetAttributeDirectCall = "worked"; }
catch (e) { result.rawParseIsClobbered.formGetAttributeDirectCall = `threw ${e.name}: ${e.message}`; }
result.rawParseIsClobbered.formGetAttributeViaPrototype = Element.prototype.getAttribute.call(rawForm, "id");

// 2. Run the real module.
for (const [name, html] of Object.entries(cases)) {
  const rec = {};
  try {
    const out = prepareDocument(html);
    const d = new DOMParser().parseFromString(out, "text/html");
    rec.threw = null;
    rec.documentBodyIsHTMLBodyElement = d.body instanceof HTMLBodyElement;
    rec.documentQuerySelectorAllIsNodeList = d.querySelectorAll("*") instanceof NodeList;
    rec.containsJavascriptUrl = out.toLowerCase().includes("javascript:");
    rec.forms = Array.from(d.querySelectorAll("form")).map((f) => ({
      hasName: Element.prototype.hasAttribute.call(f, "name"),
      hasAction: Element.prototype.hasAttribute.call(f, "action"),
      hasOnsubmit: Element.prototype.hasAttribute.call(f, "onsubmit"),
      hasTarget: Element.prototype.hasAttribute.call(f, "target"),
      hasDataPhantom: Element.prototype.hasAttribute.call(f, "data-phantom-index"),
      inputCount: Element.prototype.querySelectorAll.call(f, "input").length,
    }));
    rec.imgsWithName = Array.from(d.querySelectorAll("img")).filter((i) => Element.prototype.hasAttribute.call(i, "name")).length;
    const ids = Array.from(d.querySelectorAll("*")).map((el) => Element.prototype.getAttribute.call(el, "data-pd-id"));
    rec.stampedIdsAreDocumentOrder = ids.every((v, i) => v === String(i + 1));
    rec.formsSurvivedAtAll = d.querySelectorAll("form").length;
  } catch (e) {
    rec.threw = `${e.name}: ${e.message}`;
  }
  result.prepareDocument[name] = rec;
}

document.getElementById("text").textContent = JSON.stringify(result, null, 2);
document.getElementById("json").textContent = JSON.stringify(result);
document.getElementById("status").textContent = "Status: done";