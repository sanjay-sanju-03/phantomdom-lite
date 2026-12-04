// Throwaway helper: run a page in a real (headless) browser over the DevTools protocol.
// No dependencies; needs Node 22+ (global WebSocket/fetch) and a Chromium-based browser.
// Usage: node scripts/axeIframeSpike/cdpRun.mjs "<browser exe>" <url> <outPrefix>
// Waits until the page's #status text contains "done" (max 150 s), then writes
// <outPrefix>.txt (#text), <outPrefix>.json (#json) and <outPrefix>.console.txt.
// Exit code: 0 done, 2 page never reported "done", 1 runner failure.
// Cleanup: kills ONLY the browser process tree this script started, by PID (taskkill /PID <pid> /T /F on Windows).
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [exe, url, outPrefix] = process.argv.slice(2);
const port = 9300 + Math.floor(Math.random() * 500);
const profile = mkdtempSync(join(tmpdir(), "spike-profile-"));
const proc = spawn(exe, [
  "--headless=new", "--disable-gpu", "--no-first-run", `--user-data-dir=${profile}`,
  `--remote-debugging-port=${port}`, "about:blank",
], { stdio: "ignore" });
const spawnedPid = proc.pid;
// Some browsers (Edge on Windows) start a launcher that exits after spawning the real browser, so the
// browser PID is also read from the browser's own debug endpoint (SystemInfo.getProcessInfo) on our random port.
let realBrowserPid;

function killTree() {
  const pids = [...new Set([spawnedPid, realBrowserPid].filter((p) => p !== undefined))];
  for (const pid of pids) {
    if (process.platform === "win32") {
      spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      try { process.kill(-pid, "SIGKILL"); } catch { try { process.kill(pid, "SIGKILL"); } catch { /* already gone */ } }
    }
  }
}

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

let exitCode = 1;
try {
  const target = await getTarget();
  const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  console.log(`Browser: ${version.Browser}`);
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

  const bws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((res, rej) => { bws.onopen = res; bws.onerror = rej; });
  let bid = 1;
  const bpending = new Map();
  bws.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id && bpending.has(msg.id)) { bpending.get(msg.id)(msg); bpending.delete(msg.id); } };
  const bsend = (method) => new Promise((res) => { const id = bid++; bpending.set(id, res); bws.send(JSON.stringify({ id, method })); });
  const procInfo = await bsend("SystemInfo.getProcessInfo");
  realBrowserPid = procInfo.result?.processInfo?.find((p) => p.type === "browser")?.id;
  console.log(`Browser PIDs: spawned=${spawnedPid} real=${realBrowserPid}`);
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
  exitCode = status.includes("done") ? 0 : 2;
  if (exitCode === 2) console.log("TIMED OUT: the page never reported done");
  await Promise.race([bsend("Browser.close"), sleep(2000)]);
  ws.close();
} catch (e) {
  console.error(`cdpRun failed: ${e instanceof Error ? e.message : String(e)}`);
  exitCode = 1;
} finally {
  killTree();
  for (let i = 0; i < 10; i++) { await sleep(500); try { rmSync(profile, { recursive: true, force: true }); break; } catch { /* browser still releasing files */ } }
}
process.exit(exitCode);
