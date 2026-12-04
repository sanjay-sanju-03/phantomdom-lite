// Throwaway real-browser probe for the engine checks (tasks 8 to 10). Run with cdpRun.mjs in headless Chrome / Edge.
// It uses the REAL prepareDocument, stampIds, runKeyboardChecks, runDarkPatternChecks, analyze and runAxeInAuditFrame.
// Only the preview iframe is probe code: planned sandbox="allow-same-origin" plus a CSP meta (production preview is task 15).
import { prepareDocument, stampIds } from "../../src/engine/sanitize";
import { runKeyboardChecks } from "../../src/engine/keyboardChecks";
import { runDarkPatternChecks } from "../../src/engine/darkPatternChecks";
import { analyze } from "../../src/engine/analyze";
import { runAxeInAuditFrame, AuditFrameError } from "../../src/engine/axeAdapter";

const GRIMMART = `<!DOCTYPE html><html lang="en"><head><title>Grimmart-like</title><style>body{font-family:sans-serif}</style></head><body><main>
<h1>Checkout</h1>
<button id="tab5" type="button" tabindex="5">Apply coupon</button>
<span id="fakebtn" role="button">Pay now</span>
<label for="optin"><input type="checkbox" id="optin" checked> Send me offers and newsletters from partners</label>
<p id="timer">Offer ends in 04:59 - hurry!</p>
<a id="decline" href="#x">No thanks, I don't like saving money</a>
</main></body></html>`;

const SHADOW = `<!DOCTYPE html><html lang="en"><head><title>Shadowing form</title></head><body><main>
<form id="f"><input name="getAttribute"><input name="hasAttribute"><input name="querySelectorAll"><input name="matches"><input name="children"><input name="attributes">
<input id="pos" type="text" tabindex="3"><input type="checkbox" id="optin" checked><label for="optin">Send me offers and newsletters from partners</label></form>
<p id="timer">Offer ends in 04:59 - hurry!</p><a id="decline" href="#x">No thanks, I don't like saving money</a>
</main></body></html>`;

const NAMES = ["submit", "action", "method", "target", "elements", "length", "reset", "children", "name", "id", "title"];

const record = { userAgent: navigator.userAgent, part1: [], part2: [], part3: [] };
const statusEl = document.getElementById("status");
const textEl = document.getElementById("text");
const jsonEl = document.getElementById("json");
const previews = document.getElementById("previews");

function errShape(e) {
  if (e instanceof AuditFrameError) return { cls: "AuditFrameError", cause: e.cause, message: e.message };
  return { cls: e && e.name, message: String(e && e.message) };
}
const brief = (list) => list.map((l) => ({ rule: l.finding.ruleId, stampedId: l.stampedId, evidence: l.finding.evidence }));

function makePreview(stamped) {
  const f = document.createElement("iframe");
  f.title = "probe preview";
  f.setAttribute("data-probe-preview", "1");
  f.style.cssText = "width:600px;height:300px";
  f.setAttribute("sandbox", "allow-same-origin");
  const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:;">`;
  const loaded = new Promise((res) => f.addEventListener("load", () => res(), { once: true }));
  f.srcdoc = stamped.replace("<head>", "<head>" + csp);
  previews.appendChild(f);
  return loaded.then(() => f);
}
const has = (doc, sel) => Document.prototype.querySelectorAll.call(doc, sel).length;

async function checksCase(name, html, route) {
  const rec = { name, route };
  let preview = null;
  try {
    const stamped = route === "prepareDocument" ? prepareDocument(html) : stampIds(html);
    preview = await makePreview(stamped);
    const doc = preview.contentDocument;
    rec.hasView = !!doc.defaultView;
    rec.formSurvived = has(doc, "form#f") > 0;
    rec.controlsInForm = has(doc, "form#f input");
    for (const [label, fn] of [["runKeyboardChecks", runKeyboardChecks], ["runDarkPatternChecks", runDarkPatternChecks]]) {
      try { rec[label] = { threw: null, findings: brief(fn(doc)) }; }
      catch (e) { rec[label] = { threw: errShape(e), findings: [] }; }
    }
    try {
      const res = await analyze(doc, stamped, preview.clientWidth);
      rec.analyze = res.status === "success"
        ? { status: "success", findings: res.findings.map((l) => l.finding.ruleId + "@" + l.stampedId) }
        : { status: "error", cause: res.error.cause, stage: res.error.stage, message: res.error.message, partialFindings: res.partialFindings.map((l) => l.finding.ruleId + "@" + l.stampedId), axeDerivedInPartial: res.partialFindings.filter((l) => !l.finding.ruleId.startsWith("phantom-")).length };
    } catch (e) { rec.analyze = { threw: errShape(e) }; }
    rec.otherIframesLeft = document.querySelectorAll("iframe:not([data-probe-preview])").length;
  } catch (e) {
    rec.probeError = errShape(e);
  } finally {
    if (preview) preview.remove();
  }
  return rec;
}

async function auditOutcome(html, route, needle) {
  let preview = null;
  try {
    const stamped = route === "prepareDocument" ? prepareDocument(html) : stampIds(html);
    const survived = { form: /<form/i.test(stamped), input: /<input/i.test(stamped), control: stamped.includes(needle) };
    preview = await makePreview(stamped);
    try {
      const nodes = await runAxeInAuditFrame(stamped, preview.clientWidth);
      return { survived, outcome: "findings", rules: [...new Set(nodes.map((n) => n.ruleId))].sort(), nodes: nodes.length, auditFramesLeft: document.querySelectorAll("iframe:not([data-probe-preview])").length };
    } catch (e) {
      const s = errShape(e);
      return { survived, outcome: "AuditError", cause: s.cause, detail: (s.message.match(/\(([^)]*)\)\s*$/) || [])[1] || "", auditFramesLeft: document.querySelectorAll("iframe:not([data-probe-preview])").length };
    }
  } catch (e) {
    return { outcome: "probe-error", detail: errShape(e).message };
  } finally {
    if (preview) preview.remove();
  }
}
function render(status) {
  statusEl.textContent = `Status: ${status}`;
  textEl.textContent = JSON.stringify(record, null, 2);
  jsonEl.textContent = JSON.stringify(record);
}

async function main() {
  render("running part 1");
  record.part1.push(await checksCase("Grimmart-like (live preview)", GRIMMART, "prepareDocument"));
  render("running part 2");
  record.part2.push(await checksCase("shadowing form, via prepareDocument", SHADOW, "prepareDocument"));
  record.part2.push(await checksCase("shadowing form, sanitizer bypassed (stampIds only)", SHADOW, "stampIds"));
  render("running part 3");
  for (const n of NAMES) {
    const byNameHtml = `<form><input name="${n}" id="a"><label for="a">x</label><button>Go</button></form>`;
    const byIdHtml = `<form><input id="${n}"><label for="${n}">x</label><button>Go</button></form>`;
    const row = { name: n };
    for (const route of ["prepareDocument", "stampIds"]) {
      row["byName_" + route] = await auditOutcome(byNameHtml, route, `name="${n}"`);
      row["byId_" + route] = await auditOutcome(byIdHtml, route, `id="${n}"`);
    }
    record.part3.push(row);
    render(`running part 3 (${record.part3.length}/${NAMES.length})`);
  }  record.finished = true;
  render("done");
}
main().catch((e) => { record.fatal = errShape(e); render("done (fatal error)"); });