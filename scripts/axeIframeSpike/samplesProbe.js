// Throwaway real-browser acceptance probe for the built-in samples (task 13). Run with cdpRun.mjs in headless Chrome / Edge.
// Production path: prepareDocument -> live srcdoc preview (sandbox allow-same-origin + CSP, probe code) -> analyze (real audit frame).
import { SAMPLES } from "../../src/samples";
import { prepareDocument } from "../../src/engine/sanitize";
import { analyze } from "../../src/engine/analyze";

const record = { userAgent: navigator.userAgent, samples: [] };
const statusEl = document.getElementById("status");
const textEl = document.getElementById("text");
const jsonEl = document.getElementById("json");
const previews = document.getElementById("previews");

function makePreview(stamped) {
  const f = document.createElement("iframe");
  f.title = "probe preview";
  f.setAttribute("data-probe-preview", "1");
  f.style.cssText = "width:600px;height:400px";
  f.setAttribute("sandbox", "allow-same-origin");
  const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:;">`;
  const loaded = new Promise((res) => f.addEventListener("load", () => res(), { once: true }));
  f.srcdoc = stamped.replace("<head>", "<head>" + csp);
  previews.appendChild(f);
  return loaded.then(() => f);
}
function tally(list) {
  const out = {};
  for (const l of list) out[l.finding.ruleId] = (out[l.finding.ruleId] || 0) + 1;
  return out;
}
function render(status) {
  statusEl.textContent = `Status: ${status}`;
  textEl.textContent = JSON.stringify(record, null, 2);
  jsonEl.textContent = JSON.stringify(record);
}

async function main() {
  render("running");
  for (const s of SAMPLES) {
    const rec = { id: s.id, name: s.name };
    let preview = null;
    try {
      const stamped = prepareDocument(s.html);
      preview = await makePreview(stamped);
      const t0 = performance.now();
      const res = await analyze(preview.contentDocument, stamped, preview.clientWidth);
      rec.elapsedMs = Math.round(performance.now() - t0);
      rec.status = res.status;
      if (res.status === "success") {
        rec.totalFindings = res.findings.length;
        rec.byRule = tally(res.findings);
        rec.axeRuleIds = Object.keys(rec.byRule).filter((r) => !r.startsWith("phantom-")).sort();
        rec.phantomRuleIds = Object.keys(rec.byRule).filter((r) => r.startsWith("phantom-")).sort();
        rec.details = res.findings.map((l) => `${l.finding.ruleId}@${l.stampedId} [${l.finding.category}/${l.finding.severity}] ${l.finding.selector}`);
      } else {
        rec.error = { cause: res.error.cause, stage: res.error.stage, message: res.error.message };
        rec.partialByRule = tally(res.partialFindings);
      }
      rec.auditFramesLeft = document.querySelectorAll("iframe:not([data-probe-preview])").length;
    } catch (e) {
      rec.status = "probe-error";
      rec.error = { message: String(e && e.message) };
    } finally {
      if (preview) preview.remove();
    }
    record.samples.push(rec);
    render(`finished ${s.id}`);
  }
  record.finished = true;
  render("done");
}
main().catch((e) => { record.fatal = String(e && e.message); render("done (fatal error)"); });