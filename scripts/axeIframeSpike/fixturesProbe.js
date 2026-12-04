// Throwaway fixture capture (task 16.3). Records raw runAxeInAuditFrame nodes per sample in the real browser.
import { SAMPLES } from "../../src/samples";
import { prepareDocument } from "../../src/engine/sanitize";
import { runAxeInAuditFrame } from "../../src/engine/axeAdapter";

const record = { capturedAt: new Date().toISOString(), userAgent: navigator.userAgent, samples: [] };
const sha256 = async (s) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
function render(status) {
  document.getElementById("status").textContent = `Status: ${status}`;
  document.getElementById("text").textContent = JSON.stringify(record, null, 2);
  document.getElementById("json").textContent = JSON.stringify(record);
}
async function main() {
  render("running");
  for (const s of SAMPLES) {
    const stamped = prepareDocument(s.html);
    const f = document.createElement("iframe");
    f.title = "probe preview"; f.style.cssText = "width:600px;height:400px"; f.setAttribute("sandbox", "allow-same-origin");
    const loaded = new Promise((r) => f.addEventListener("load", () => r(), { once: true }));
    f.srcdoc = stamped.replace("<head>", `<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:;">`);
    document.getElementById("previews").appendChild(f);
    await loaded;
    const rec = { id: s.id, stampedHtmlSha256: await sha256(stamped), stampedHtmlLength: stamped.length };
    try { rec.nodes = await runAxeInAuditFrame(stamped, f.clientWidth); } catch (e) { rec.error = String(e && e.message); }
    f.remove();
    record.samples.push(rec);
  }
  record.finished = true;
  render("done");
}
main().catch((e) => { record.fatal = String(e && e.message); render("done (fatal error)"); });
