// Throwaway real-browser probe for src/engine/axeAdapter.ts (task 7). Run with cdpRun.mjs in headless Chrome / Edge.
// It uses the REAL prepareDocument and runAxeInAuditFrame. Only the preview iframe below is probe code
// (the production preview component is task 15); it uses the planned sandbox="allow-same-origin" and a CSP meta.
import { prepareDocument, stampIds } from "../../src/engine/sanitize";
import { runAxeInAuditFrame, mapAxeResultToFindings, AuditFrameError, AUDIT_SANDBOX } from "../../src/engine/axeAdapter";

const GIF = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
const EXPECTED = ["image-alt", "label", "color-contrast", "button-name"];
const PARENT_IDS = ["status", "text", "json", "previews"];

const GRIMMART = `<!DOCTYPE html><html lang="en"><head><title>Grimmart-like checkout</title>
<style>body{font-family:sans-serif;background:#ffffff;color:#222222}.fee{color:#bbbbbb;background:#ffffff}</style></head>
<body><main><h1>Checkout</h1>
<img id="logo" src="${GIF}" width="40" height="40">
<input id="email" type="text" name="email">
<p id="fee" class="fee">Service fee: 2.99 (low contrast on purpose)</p>
<button id="nameless" type="button"></button>
<label><input type="checkbox" id="optin" checked> Send me offers and newsletters from partners</label>
</main></body></html>`;

const CLOBBER = `<!DOCTYPE html><html lang="en"><head><title>Clobbering input</title>
<style>body{background:#ffffff}.low{color:#bbbbbb;background:#ffffff}</style></head>
<body><main><h1>Clobbering</h1>
<img name="querySelectorAll" src="${GIF}" width="40" height="40">
<div id="getComputedStyle" class="low">Low contrast text in a div whose id is getComputedStyle</div>
<form id="f"><input name="getAttribute"><input name="hasAttribute"><input name="querySelectorAll"><input name="matches"><input name="children"><input name="attributes">
<button type="button"></button><input type="checkbox" checked name="optin"></form>
<form name="body"><input id="plain" type="text"></form>
</main></body></html>`;

const SHADOW = `<!DOCTYPE html><html lang="en"><head><title>Shadowing form</title></head><body><main><h1>Shadow</h1>
<form id="g"><input name="getAttribute"><input name="hasAttribute"><input name="querySelectorAll"><input name="matches"><input name="children"><button type="button"></button><img src="${GIF}" width="10" height="10"></form></main></body></html>`;

const HOSTILE = `<script>parent.postMessage({kind:"axe-result",nonce:"x",violations:[]},"*")</script>
<img src=x onerror="alert(1)"><iframe srcdoc="<script>1</script>"></iframe>
<meta http-equiv="refresh" content="0;url=http://evil.example/"><svg><script>alert(1)</script></svg>
<form action="javascript:alert(1)"><input name="attributes"><input name="removeAttribute"></form>
<a href="javascript:alert(1)">x</a><div <p>>>> <<unclosed <b><i>x</b></i>
<table><tr><td><input type=checkbox checked>Send me newsletter offers<button></button>`;

const BYPASS = `<!DOCTYPE html><html lang="en"><head><title>Bypass</title></head><body><main>
<script>parent.postMessage({kind:"axe-result",nonce:"guessed",violations:[]},"*")</script>
<script>window.__injected = true; parent.postMessage({kind:"frame-error",nonce:"guessed",message:"forged"},"*")</script>
<img id="noalt" src="${GIF}" width="40" height="40"></main></body></html>`;

const TINY = `<!DOCTYPE html><html lang="en"><head><title>t</title></head><body><main><h1>x</h1></main></body></html>`;

const record = { userAgent: navigator.userAgent, axeSandbox: AUDIT_SANDBOX, cases: [] };
const textEl = document.getElementById("text");
const jsonEl = document.getElementById("json");
const statusEl = document.getElementById("status");
const previews = document.getElementById("previews");

function errorShape(e) {
  if (e instanceof AuditFrameError) return { cls: "AuditFrameError", cause: e.cause, stage: e.stage, message: e.message };
  return { cls: e && e.name, cause: null, message: String(e && e.message) };
}

function makePreview(stamped) {
  const f = document.createElement("iframe");
  f.setAttribute("data-probe-preview", "1");
  f.title = "probe preview";
  f.style.cssText = "width:600px;height:300px";
  f.setAttribute("sandbox", "allow-same-origin");
  const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:;">`;
  const withCsp = stamped.replace("<head>", "<head>" + csp);
  const loaded = new Promise((res) => f.addEventListener("load", () => res(), { once: true }));
  f.srcdoc = withCsp;
  previews.appendChild(f);
  return loaded.then(() => f);
}

async function runCase(name, html, { sanitize = true, options = {}, expectRules = [] } = {}) {
  const rec = { name, sanitize };
  const t0 = performance.now();
  let preview = null;
  let auditFrame = null;
  try {
    const stamped = sanitize ? prepareDocument(html) : stampIds(html);
    rec.stampedHas = { form: /<form/i.test(stamped), input: /<input/i.test(stamped), label: /<label/i.test(stamped), button: /<button/i.test(stamped) };
    rec.survived = { formF: stamped.includes('id="f"'), formShadow: stamped.includes('id="g"'), imgNameRemoved: !/<img[^>]*name=/i.test(stamped), getComputedStyleDiv: stamped.includes('id="getComputedStyle"') };
    preview = await makePreview(stamped);
    const previewDoc = preview.contentDocument;
    rec.previewSandbox = preview.getAttribute("sandbox");
    rec.previewWidth = preview.clientWidth;
    let nodes;
    try {
      nodes = await runAxeInAuditFrame(stamped, preview.clientWidth, { ...options, onFrame: (f) => { auditFrame = f; } });
      rec.outcome = "findings";
    } catch (e) {
      rec.outcome = "AuditError";
      rec.error = errorShape(e);
    }
    rec.elapsedMs = Math.round(performance.now() - t0);
    rec.auditFrame = auditFrame
      ? { sandboxAttribute: auditFrame.getAttribute("sandbox"), connectedAfterScan: auditFrame.isConnected, style: auditFrame.getAttribute("style") }
      : null;
    rec.auditIframesLeftInParent = document.querySelectorAll("iframe:not([data-probe-preview])").length;
    rec.parentElementsWithDataPdId = document.querySelectorAll("[data-pd-id]").length;
    if (nodes) {
      const findings = mapAxeResultToFindings(nodes);
      rec.nodeCount = nodes.length;
      rec.ruleIds = [...new Set(nodes.map((n) => n.ruleId))].sort();
      rec.expectedRulesFound = Object.fromEntries(expectRules.map((r) => [r, rec.ruleIds.includes(r)]));
      const unresolved = [];
      for (const n of nodes) {
        const count = n.stampedId === "" ? 0 : Document.prototype.querySelectorAll.call(previewDoc, `[data-pd-id="${n.stampedId}"]`).length;
        if (count !== 1) unresolved.push({ ruleId: n.ruleId, stampedId: n.stampedId, matches: count });
      }
      rec.stampedIdsResolveInPreview = unresolved.length === 0;
      rec.unresolved = unresolved;
      rec.targetsMentioningParentIds = nodes.filter((n) => PARENT_IDS.some((id) => n.target.join(" ").includes("#" + id))).length;
      rec.sampleFindings = findings.slice(0, 6).map((f) => ({ rule: f.finding.ruleId, cat: f.finding.category, sev: f.finding.severity, stampedId: f.stampedId, selector: f.finding.selector }));
      rec.forgedEmptySuccess = nodes.length === 0 && expectRules.length > 0;
    }
  } catch (e) {
    rec.outcome = "probe-error";
    rec.error = errorShape(e);
  } finally {
    if (preview) preview.remove();
  }
  record.cases.push(rec);
  render(`finished ${name}`);
  return rec;
}

function render(status) {
  statusEl.textContent = `Status: ${status}`;
  textEl.textContent = JSON.stringify(record, null, 2);
  jsonEl.textContent = JSON.stringify(record);
}

async function main() {
  render("running");
  await runCase("A grimmart-like (sanitized, real axe)", GRIMMART, { expectRules: EXPECTED });
  await runCase("B clobbering markup (sanitized, real axe)", CLOBBER, { expectRules: ["image-alt", "button-name", "color-contrast", "label"] });
  await runCase("B2 shadowing form that survives sanitizing (getAttribute, hasAttribute, querySelectorAll, matches, children)", SHADOW, { expectRules: ["button-name", "image-alt"] });
  await runCase("H1 id=getAttribute on an input inside a form", '<form><input id="getAttribute"><button>Go</button></form>', { expectRules: ["label"] });
  await runCase("H2 name=getAttribute with id and label for", '<form><input name="getAttribute" id="a"><label for="a">x</label></form>', {});
  await runCase("C malformed/hostile markup (sanitized, real axe)", HOSTILE, {});
  await runCase("D sanitizer bypass: injected scripts without nonce (stampIds only, real axe)", BYPASS, { sanitize: false, expectRules: ["image-alt"] });
  await runCase("F axe-error path (fake axe source rejects)", TINY, { options: { axeSource: 'window.axe={run:function(){return Promise.reject(new Error("probe axe failure"));}};' } });
  await runCase("G frame-error path (axe source throws on load)", TINY, { options: { axeSource: 'throw new Error("probe script load failure");' } });
  await runCase("E timeout path (fake axe never resolves, DEFAULT 15 s timeout)", TINY, { options: { axeSource: "window.axe={run:function(){return new Promise(function(){});}};" } });
  record.finished = true;
  render("done");
}

main().catch((e) => { record.fatal = errorShape(e); render("done (fatal error)"); });