// Throwaway spike v2. Plain JS on purpose: scripts/ is outside tsconfig "include".
// Mode A: axe from the parent against iframe.contentDocument (the original approach), with location diagnostics.
// Mode B: fallback 1, run axe in the iframe's own realm (eval / Function / script injection from the parent).
// Mode C: fallback 2, hidden audit frame, sandbox="allow-scripts" only, CSP nonce, results via postMessage.
import axe from "axe-core";
import axeSource from "axe-core/axe.min.js?raw";

const CSP_BASE = "default-src 'none'; style-src 'unsafe-inline'; img-src data:;";
const SANDBOX_PLANNED = "allow-same-origin";
const TIMEOUT_MS = 30000;
const EXPECTED_RULES = ["image-alt", "label", "color-contrast"];
const CONTROL_RULE = "button-name"; // deliberate violation that exists only inside the iframe sample
const CONTROL_ID = "iframe-only-control";

const statusEl = document.getElementById("status");
const textEl = document.getElementById("text");
const jsonEl = document.getElementById("json");
const framesEl = document.getElementById("frames");

const GIF = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";

function buildSample(csp, tail) {
  const cspMeta = csp ? `<meta http-equiv="Content-Security-Policy" content="${csp}">` : "";
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
${cspMeta}
<title>Spike sample</title>
<style>body{font-family:sans-serif;background:#ffffff}</style></head>
<body>
<main>
<h1>Spike sample</h1>
<img id="iframe-img" src="${GIF}" width="40" height="40">
<input id="iframe-input" type="text" name="email">
<p id="iframe-lowcontrast" style="color:#bbbbbb;background:#ffffff">Low contrast paragraph text.</p>
<button id="${CONTROL_ID}" type="button"></button>
</main>${tail || ""}</body></html>`;
}

function errorInfo(e) {
  return e instanceof Error
    ? { name: e.name, message: e.message, stack: e.stack ?? null }
    : { name: typeof e, message: String(e), stack: null };
}

function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function loadFrame({ sandbox, srcdoc, offscreen, title }) {
  const f = document.createElement("iframe");
  f.title = title;
  // Off-screen, not display:none, so axe still evaluates layout and color contrast.
  f.style.cssText = offscreen
    ? "position:absolute;left:-10000px;top:0;width:800px;height:600px;border:0"
    : "width:600px;height:260px";
  if (sandbox !== null) f.setAttribute("sandbox", sandbox);
  const loaded = new Promise((resolve) => f.addEventListener("load", () => resolve(f), { once: true }));
  f.srcdoc = srcdoc;
  framesEl.appendChild(f);
  return withTimeout(loaded, TIMEOUT_MS, "iframe load");
}

function whereFn(frameDoc) {
  return (n) => {
    const el = n.element;
    if (!el) return "unknown";
    if (el.ownerDocument === frameDoc) return "iframe";
    if (el.ownerDocument === document) return "parent";
    return "other";
  };
}

function summarize(out, where) {
  const violations = out.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    nodes: v.nodes.map((n) => ({ target: n.target, where: where(n), html: n.html.slice(0, 100) })),
  }));
  return { reportedUrl: out.url, violations };
}

function verdict(violations, inFrameLabel) {
  const ids = new Set();
  let parentNodes = 0;
  for (const v of violations) {
    for (const n of v.nodes) {
      if (n.where === inFrameLabel) ids.add(v.id);
      if (n.where === "parent") parentNodes += 1;
    }
  }
  const found = Object.fromEntries(EXPECTED_RULES.map((r) => [r, ids.has(r)]));
  return {
    expectedRulesFoundInFrame: found,
    controlRuleFoundInFrame: ids.has(CONTROL_RULE),
    nodesLocatedInParentDocument: parentNodes,
    pass: EXPECTED_RULES.every((r) => ids.has(r)) && parentNodes === 0,
  };
}

// ---------- Mode A ----------
async function modeA() {
  const frame = await loadFrame({
    sandbox: SANDBOX_PLANNED,
    srcdoc: buildSample(CSP_BASE),
    offscreen: false,
    title: "Mode A preview (sandboxed srcdoc)",
  });
  const doc = frame.contentDocument;
  const rec = {
    sandbox: frame.getAttribute("sandbox"),
    csp: CSP_BASE,
    contentDocumentAccessible: doc !== null,
    controlElementOnlyInIframe:
      doc !== null && doc.getElementById(CONTROL_ID) !== null && document.getElementById(CONTROL_ID) === null,
    runs: {},
  };
  if (doc === null) return { rec, previewDoc: null };
  const calls = {
    "A1 axe.run(doc) [original call, 1 arg]": { call: () => axe.run(doc), locate: "url" },
    "A2 axe.run(doc, {elementRef:true})": { call: () => axe.run(doc, { elementRef: true }), locate: "element" },
    "A3 axe.run({include:[doc.documentElement]}, {elementRef:true})": {
      call: () => axe.run({ include: [doc.documentElement] }, { elementRef: true }),
      locate: "element",
    },
  };
  for (const [name, { call, locate }] of Object.entries(calls)) {
    try {
      const out = await withTimeout(call(), TIMEOUT_MS, name);
      // A1 cannot request elementRef (no options argument), so locate by the document URL axe reports.
      const where = locate === "url"
        ? () => (out.url === location.href ? "parent" : out.url === doc.URL ? "iframe" : "other")
        : whereFn(doc);
      const s = summarize(out, where);
      rec.runs[name] = { ...s, verdict: verdict(s.violations, "iframe") };
    } catch (e) {
      rec.runs[name] = { error: errorInfo(e) };
    }
  }
  return { rec, previewDoc: doc };
}

// ---------- Mode B ----------
async function tryRealm(label, sandbox, csp) {
  const rec = { label, sandbox, csp, cspViolations: [], attempts: {}, axeInRealm: null };
  const frame = await loadFrame({ sandbox, srcdoc: buildSample(csp), offscreen: false, title: `Mode B ${label}` });
  const doc = frame.contentDocument;
  const win = frame.contentWindow;
  rec.contentDocumentAccessible = doc !== null;
  if (doc === null || win === null) return rec;
  doc.addEventListener("securitypolicyviolation", (e) => {
    rec.cspViolations.push({ directive: e.violatedDirective, blockedURI: e.blockedURI, sample: e.sample });
  });
  const attempts = {
    "contentWindow.eval(axeSource)": () => win.eval(axeSource),
    "new contentWindow.Function(axeSource)()": () => new win.Function(axeSource)(),
    "inject <script> text into iframe document": () => {
      const s = doc.createElement("script");
      s.textContent = axeSource;
      doc.head.appendChild(s);
    },
  };
  for (const [name, fn] of Object.entries(attempts)) {
    if (typeof win.axe !== "undefined") {
      rec.attempts[name] = { skipped: "axe already defined in iframe realm" };
      continue;
    }
    try {
      fn();
      rec.attempts[name] = { threw: null, axeDefinedAfter: typeof win.axe };
    } catch (e) {
      rec.attempts[name] = { threw: errorInfo(e), axeDefinedAfter: typeof win.axe };
    }
  }
  const probes = { timeoutFiredInFrame: false, microtaskFiredInFrame: false, probeError: null };
  try {
    win.setTimeout(() => { probes.timeoutFiredInFrame = true; }, 10);
    win.Promise.resolve().then(() => { probes.microtaskFiredInFrame = true; });
  } catch (e) {
    probes.probeError = errorInfo(e);
  }
  rec.probes = probes;
  await sleep(300); // securitypolicyviolation events and probes are asynchronous
  if (typeof win.axe === "undefined") {
    rec.axeInRealm = "not run: axe is undefined in the iframe realm";
    return rec;
  }
  try {
    const out = await withTimeout(win.axe.run(doc, { elementRef: true }), 10000, "iframe-realm axe.run");
    const s = summarize(out, whereFn(doc));
    rec.axeInRealm = { ...s, verdict: verdict(s.violations, "iframe") };
  } catch (e) {
    rec.axeInRealm = { error: errorInfo(e) };
  }
  return rec;
}

async function modeB() {
  const out = {};
  const variants = [
    ["PLANNED sandbox + CSP", SANDBOX_PLANNED, CSP_BASE],
    ["DIAGNOSTIC ONLY: sandbox, no CSP", SANDBOX_PLANNED, null],
    ["DIAGNOSTIC ONLY: CSP, no sandbox attribute", null, CSP_BASE],
  ];
  for (const [label, sandbox, csp] of variants) {
    try {
      out[label] = await tryRealm(label, sandbox, csp);
    } catch (e) {
      out[label] = { error: errorInfo(e) };
    }
  }
  return out;
}

// ---------- Mode C ----------
async function modeC(previewDoc) {
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
  const csp = `${CSP_BASE} script-src 'nonce-${nonce}';`;
  const N = JSON.stringify(nonce);
  const escapedAxe = axeSource.replace(/<\/script/gi, "<\\/script");
  const errorHook = `window.addEventListener("error",function(e){parent.postMessage({kind:"frame-error",nonce:${N},message:String(e.message)},"*")});parent.postMessage({kind:"frame-boot",nonce:${N}},"*");`;
  const runner =
    `(function(){var N=${N};axe.run(document,{elementRef:false}).then(function(o){parent.postMessage({kind:"axe-result",nonce:N,url:o.url,` +
    `violations:o.violations.map(function(v){return{id:v.id,impact:v.impact,nodes:v.nodes.map(function(n){return{target:n.target,html:n.html.slice(0,100)}})}})},"*")},` +
    `function(e){parent.postMessage({kind:"axe-error",nonce:N,name:e&&e.name,message:String(e&&e.message),stack:(e&&e.stack)||null},"*")})})();`;
  const tail =
    `<script nonce="${nonce}">${errorHook}</script>` +
    `<script nonce="${nonce}">${escapedAxe}</script>` +
    `<script nonce="${nonce}">parent.postMessage({kind:"frame-axe-defined",nonce:${N},axeType:typeof axe},"*")</script>` +
    `<script nonce="${nonce}">${runner}</script>`;
  const rec = {
    sandbox: "allow-scripts",
    csp,
    axeSourceChars: axeSource.length,
    events: [],
  };
  const events = [];
  let wake;
  const arrived = new Promise((r) => { wake = r; });
  const onMsg = (ev) => {
    const d = ev.data;
    if (d && d.nonce === nonce) {
      events.push({ data: d, origin: ev.origin, source: ev.source });
      if (d.kind === "axe-result" || d.kind === "axe-error") wake();
    }
  };
  window.addEventListener("message", onMsg);
  try {
    const frame = await loadFrame({
      sandbox: "allow-scripts",
      srcdoc: buildSample(csp, tail),
      offscreen: true,
      title: "Mode C hidden audit frame",
    });
    rec.sandboxAttributeActuallySet = frame.getAttribute("sandbox");
    await withTimeout(arrived, TIMEOUT_MS, "postMessage result from audit frame");
    rec.messageOrigins = events.map((e) => e.origin);
    rec.allMessagesFromAuditFrameWindow = events.every((e) => e.source === frame.contentWindow);
    rec.frameErrors = events.filter((e) => e.data.kind === "frame-error").map((e) => e.data.message);
    const res = events.find((e) => e.data.kind === "axe-result");
    const err = events.find((e) => e.data.kind === "axe-error");
    if (err) {
      rec.axeError = err.data;
    } else if (res) {
      const violations = res.data.violations.map((v) => ({
        id: v.id,
        impact: v.impact,
        nodes: v.nodes.map((n) => ({
          target: n.target,
          where: "audit-frame",
          html: n.html,
          resolvesInPreviewDocument:
            previewDoc !== null && n.target.length === 1 && previewDoc.querySelector(n.target[0]) !== null,
        })),
      }));
      rec.reportedUrl = res.data.url;
      rec.violations = violations;
      rec.verdict = verdict(violations, "audit-frame");
    }
  } catch (e) {
    rec.error = errorInfo(e);
  } finally {
    window.removeEventListener("message", onMsg);
    rec.eventKinds = events.map((e) => e.data.kind);
    rec.axeDefinedInFrame = events.filter((e) => e.data.kind === "frame-axe-defined").map((e) => e.data.axeType);
  }
  return rec;
}

// ---------- main ----------
const result = {
  userAgent: navigator.userAgent,
  axeVersion: axe.version,
  controlIdExistsInParent: document.getElementById(CONTROL_ID) !== null,
  modeA: null,
  modeB: null,
  modeC: null,
};

function line(label, v) {
  if (!v) return `${label}: n/a`;
  if (v.error) return `${label}: ERROR ${v.error.name}: ${v.error.message}`;
  const ids = v.violations.map((x) => `${x.id}(${x.nodes.map((n) => `${n.where}:${n.target.join(" ")}`).join(", ")})`);
  return `${label}: pass=${v.verdict.pass} found=${JSON.stringify(v.verdict.expectedRulesFoundInFrame)} control=${v.verdict.controlRuleFoundInFrame} parentNodes=${v.verdict.nodesLocatedInParentDocument}\n    ${ids.join("\n    ")}`;
}

function render(status) {
  statusEl.textContent = `Status: ${status}`;
  const lines = [`User agent: ${result.userAgent}`, `axe version: ${result.axeVersion}`];
  if (result.modeA) {
    lines.push("", `MODE A sandbox=${result.modeA.sandbox} contentDocumentAccessible=${result.modeA.contentDocumentAccessible} controlOnlyInIframe=${result.modeA.controlElementOnlyInIframe}`);
    for (const [k, v] of Object.entries(result.modeA.runs)) lines.push(line(`  ${k}`, v));
  }
  if (result.modeB) {
    lines.push("", "MODE B (axe in iframe realm)");
    for (const [k, v] of Object.entries(result.modeB)) {
      if (v.error) { lines.push(`  [${k}] ERROR ${v.error.name}: ${v.error.message}`); continue; }
      lines.push(`  [${k}]`);
      for (const [a, r] of Object.entries(v.attempts)) {
        lines.push(`    ${a}: ${r.skipped ? r.skipped : r.threw ? `THREW ${r.threw.name}: ${r.threw.message}` : `ok, typeof axe = ${r.axeDefinedAfter}`}`);
      }
      lines.push(`    CSP violations: ${JSON.stringify(v.cspViolations)}`);
      lines.push(`    frame-realm probes: ${JSON.stringify(v.probes)}`);
      lines.push(typeof v.axeInRealm === "string" ? `    ${v.axeInRealm}` : line("    axe in realm", v.axeInRealm));
    }
  }
  if (result.modeC) {
    lines.push("", `MODE C sandbox=${result.modeC.sandboxAttributeActuallySet ?? result.modeC.sandbox}`);
    lines.push(`  event kinds seen from frame: ${JSON.stringify(result.modeC.eventKinds)} axe typeof in frame: ${JSON.stringify(result.modeC.axeDefinedInFrame)}`);
    if (result.modeC.error) lines.push(`  ERROR ${result.modeC.error.name}: ${result.modeC.error.message}`);
    else if (result.modeC.axeError) lines.push(`  axe error in frame: ${JSON.stringify(result.modeC.axeError)}`);
    else lines.push(line("  audit frame", result.modeC));
    if (result.modeC.frameErrors) lines.push(`  frame errors: ${JSON.stringify(result.modeC.frameErrors)}`);
  }
  textEl.textContent = lines.join("\n");
  jsonEl.textContent = JSON.stringify(result, null, 2);
}

async function main() {
  let previewDoc = null;
  render("running mode A...");
  try {
    const a = await modeA();
    result.modeA = a.rec;
    previewDoc = a.previewDoc;
  } catch (e) {
    result.modeA = { error: errorInfo(e) };
  }
  render("running mode B...");
  try {
    result.modeB = await modeB();
  } catch (e) {
    result.modeB = { error: errorInfo(e) };
  }
  render("running mode C...");
  try {
    result.modeC = await modeC(previewDoc);
  } catch (e) {
    result.modeC = { error: errorInfo(e) };
  }
  render("done");
}

main();