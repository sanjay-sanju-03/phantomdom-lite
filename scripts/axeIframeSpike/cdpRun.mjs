// Throwaway helper: run the spike page in a real (headless) browser over the DevTools protocol.
// No dependencies; needs Node 22+ (global WebSocket/fetch) and a Chromium-based browser.
// Usage: node scripts/axeIframeSpike/cdpRun.mjs "<browser exe>" http://localhost:5199/ <outPrefix>
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [exe, url, outPrefix] = process.argv.slice(2);
const port = 9300 + Math.floor(Math.random() * 500);
const profile = mkdtempSync(join(tmpdir(), "spike-profile-"));
const proc = spawn(exe, [
  "--headless=new", "--disable-gpu", "--no-first-run", `--user-data-dir=${profile}`,
  `--remote-debugging-port=${port}`, "about:blank",
], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getTarget() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((t) => t.type === "page");
      if (page) return page;
    } catch { /* browser not ready */ }
    await sleep(250);
  }
  throw new Error("browser debugging endpoint did not come up");
}

const target = await getTarget();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let nextId = 1;
const pending = new Map();
const consoleLines = [];
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); return; }
  if (msg.method === "Log.entryAdded") consoleLines.push(`[log:${msg.params.entry.level}] ${msg.params.entry.text} ${msg.params.entry.url ?? ""}`);
  if (msg.method === "Runtime.consoleAPICalled") consoleLines.push(`[console.${msg.params.type}] ${msg.params.args.map((a) => a.value ?? a.description).join(" ")}`);
  if (msg.method === "Runtime.exceptionThrown") consoleLines.push(`[exception] ${msg.params.exceptionDetails.text} ${msg.params.exceptionDetails.exception?.description ?? ""}`);
};
const send = (method, params = {}) => new Promise((res) => { const id = nextId++; pending.set(id, res); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true })).result?.result?.value;

await send("Runtime.enable"); await send("Log.enable"); await send("Page.enable");
await send("Page.navigate", { url });

let status = "";
const deadline = Date.now() + 150000;
while (Date.now() < deadline) {
  status = (await evaluate("document.getElementById('status') && document.getElementById('status').textContent")) ?? "";
  if (status.includes("done")) break;
  await sleep(500);
}
const text = await evaluate("document.getElementById('text').textContent");
const json = await evaluate("document.getElementById('json').textContent");
writeFileSync(`${outPrefix}.txt`, `${status}\n${text}\n`);
writeFileSync(`${outPrefix}.json`, json ?? "");
writeFileSync(`${outPrefix}.console.txt`, consoleLines.join("\n"));
console.log(status);
console.log(text);
ws.close(); proc.kill();
process.exit(0);