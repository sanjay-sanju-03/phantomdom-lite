// Throwaway CSP-enforcement probe against the REAL preview builder (src/ui/previewDocument.ts). Probe code, not production.
// The hostile payload bypasses the sanitizer (stampIds only). Every request to the local listener is logged by cspListener.mjs.
// Variants: "production" = SANDBOX_VALUE + buildSrcdoc (the real preview). The "diag-*" variants are DIAGNOSTIC ONLY, used to tell
// which control blocked what; "diag-control" has neither control and proves the listener can receive requests.
import { stampIds } from "../../src/engine/sanitize";
import { SANDBOX_VALUE, buildSrcdoc } from "../../src/ui/previewDocument";

const port = new URLSearchParams(location.search).get("port");
const GIF = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
const hostile = (v) => {
  const u = (name) => `http://127.0.0.1:${port}/${v}/${name}`;
  return `<!DOCTYPE html><html><head><title>hostile</title></head><body>
<script>fetch("${u("script-fetch")}",{mode:"no-cors"});new Image().src="${u("script-image")}";navigator.sendBeacon("${u("script-beacon")}","x");</script>
<img src="${u("img")}" alt="">
<div style="background:url(${u("css-attr")});width:20px;height:20px">a</div>
<style>.b{background:url(${u("css-style")});}</style><p class="b">b</p>
<img src="${GIF}" alt="" onload="new Image().src='${u("handler-onload")}'">
</body></html>`;
};
const variants = [
  { id: "production", sandbox: SANDBOX_VALUE, csp: true, note: "real preview: sandbox allow-same-origin + CSP" },
  { id: "diag-sandbox-only", sandbox: SANDBOX_VALUE, csp: false, note: "DIAGNOSTIC: sandbox without CSP" },
  { id: "diag-csp-only", sandbox: null, csp: true, note: "DIAGNOSTIC: CSP without sandbox attribute" },
  { id: "diag-control", sandbox: null, csp: false, note: "DIAGNOSTIC CONTROL: neither (proves the listener receives requests)" },
];
const record = { userAgent: navigator.userAgent, port, variants: [] };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function render(status) {
  document.getElementById("status").textContent = `Status: ${status}`;
  document.getElementById("text").textContent = JSON.stringify(record, null, 2);
  document.getElementById("json").textContent = JSON.stringify(record);
}
async function main() {
  render("running");
  for (const v of variants) {
    const stamped = stampIds(hostile(v.id));
    const f = document.createElement("iframe");
    f.title = `probe ${v.id}`;
    f.style.cssText = "width:300px;height:150px";
    if (v.sandbox !== null) f.setAttribute("sandbox", v.sandbox);
    const loaded = new Promise((res) => f.addEventListener("load", () => res(), { once: true }));
    f.srcdoc = v.csp ? buildSrcdoc(stamped) : stamped;
    document.getElementById("previews").appendChild(f);
    await loaded;
    await sleep(2500);
    record.variants.push({ id: v.id, note: v.note, sandboxAttr: f.getAttribute("sandbox"), cspInSrcdoc: /Content-Security-Policy/.test(f.getAttribute("srcdoc")), loaded: true });
    f.remove();
    render(`finished ${v.id}`);
  }
  await sleep(1000);
  record.finished = true;
  render("done");
}
main().catch((e) => { record.fatal = String(e && e.message); render("done (fatal error)"); });