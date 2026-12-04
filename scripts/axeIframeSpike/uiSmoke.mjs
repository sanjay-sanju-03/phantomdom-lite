// Throwaway headless smoke test of the BUILT UI (served by `vite preview`) over the DevTools protocol. No dependencies.
// Usage: node scripts/axeIframeSpike/uiSmoke.mjs "<chrome exe>" http://localhost:4173/ <outPrefix>
// Writes <outPrefix>.json, <outPrefix>-1280.png and <outPrefix>-600.png. Kills only the browser tree it started (by PID).
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [exe, url, outPrefix] = process.argv.slice(2);
const port = 9300 + Math.floor(Math.random() * 500);
const profile = mkdtempSync(join(tmpdir(), "spike-profile-"));
const proc = spawn(exe, ["--headless=new", "--disable-gpu", "--no-first-run", `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, "about:blank"], { stdio: "ignore" });
const spawnedPid = proc.pid;
let realBrowserPid;
function killTree() {
  for (const pid of new Set([spawnedPid, realBrowserPid].filter((p) => p !== undefined))) {
    if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
    else { try { process.kill(-pid, "SIGKILL"); } catch { /* gone */ } }
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getTarget() {
  for (let i = 0; i < 60; i++) {
    try { const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); const p = list.find((t) => t.type === "page"); if (p) return p; } catch { /* not ready */ }
    await sleep(250);
  }
  throw new Error("debugging endpoint did not come up");
}

const result = { url, checks: {} };
let exitCode = 1;
try {
  const target = await getTarget();
  const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  result.browser = version.Browser;
  const bws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((res, rej) => { bws.onopen = res; bws.onerror = rej; });
  const bpending = new Map(); let bid = 1;
  bws.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id && bpending.has(msg.id)) { bpending.get(msg.id)(msg); bpending.delete(msg.id); } };
  const bsend = (method, params = {}) => new Promise((res) => { const id = bid++; bpending.set(id, res); bws.send(JSON.stringify({ id, method, params })); });
  realBrowserPid = (await bsend("SystemInfo.getProcessInfo")).result?.processInfo?.find((p) => p.type === "browser")?.id;

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let nid = 1; const pending = new Map();
  const consoleMsgs = []; const exceptions = []; const requests = []; const failed = [];
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); return; }
    const p = msg.params || {};
    if (msg.method === "Runtime.consoleAPICalled") consoleMsgs.push({ type: p.type, text: p.args.map((a) => a.value ?? a.description).join(" ") });
    if (msg.method === "Log.entryAdded") consoleMsgs.push({ type: "log:" + p.entry.level, text: `${p.entry.text} ${p.entry.url ?? ""}` });
    if (msg.method === "Runtime.exceptionThrown") exceptions.push(`${p.exceptionDetails.text} ${p.exceptionDetails.exception?.description ?? ""}`);
    if (msg.method === "Network.requestWillBeSent") requests.push(p.request.url);
    if (msg.method === "Network.loadingFailed") failed.push(`${p.errorText} ${p.blockedReason ?? ""}`);
  };
  const send = (method, params = {}) => new Promise((res) => { const id = nid++; pending.set(id, res); ws.send(JSON.stringify({ id, method, params })); });
  const evaluate = async (expression) => { const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "evaluate failed"); return r.result?.result?.value; };
  const key = async (name, opts = {}) => {
    const map = { Tab: [9, "Tab", ""], Enter: [13, "Enter", "\r"], " ": [32, "Space", " "], Escape: [27, "Escape", ""] };
    const [vk, code, text] = map[name];
    const base = { key: name, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: opts.shift ? 8 : 0 };
    await send("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", ...base, text });
    await send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
    await sleep(120);
  };
  const waitFor = async (expr, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await evaluate(expr)) return true; await sleep(150); } return false; };

  await send("Page.enable"); await send("Runtime.enable"); await send("Log.enable"); await send("Network.enable");
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url });
  const iframeReady = await waitFor(`(() => { const f = document.querySelector('iframe[title="Sanitized static preview"]'); return !!(f && f.contentDocument && f.contentDocument.readyState === 'complete' && f.contentDocument.body && f.contentDocument.body.children.length > 0); })()`);
  await sleep(500);
  const desc = `(el) => el ? { tag: el.tagName, id: el.id || null, text: (el.textContent || '').trim().slice(0, 40), role: el.getAttribute('role'), inDialog: !!el.closest('[role=dialog]') } : null`;

  // 1. load, console, requests
  const origin = new URL(url).origin;
  const classify = (u) => (u.startsWith("data:") || u.startsWith("about:") || u.startsWith("blob:")) ? "non-network" : (u.startsWith(origin) || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(u)) ? "local" : "NON-LOCAL";
  result.checks.load = { iframeReady, title: await evaluate("document.title"), h1: await evaluate("document.querySelector('h1')?.textContent") };
  result.checks.console = { errorsAndWarnings: consoleMsgs.filter((c) => /error|warn/.test(c.type)), exceptions };
  result.checks.network = { urls: [...new Set(requests)].map((u) => ({ url: u.length > 120 ? u.slice(0, 117) + "..." : u, kind: classify(u) })), failed };

  // 2a. skip link first in tab order
  await evaluate("document.activeElement && document.activeElement.blur(); window.scrollTo(0,0); true");
  await key("Tab");
  result.checks.skipLink = await evaluate(`(${desc})(document.activeElement)`);
  // 2b. switch
  await evaluate("document.querySelector('[role=switch]').focus(); true");
  const sw = async () => evaluate("(() => { const s = document.querySelector('[role=switch]'); return { checked: s.getAttribute('aria-checked'), text: s.textContent.trim() }; })()");
  const swSeq = [{ step: "initial", ...(await sw()) }];
  await key("Enter"); swSeq.push({ step: "after Enter", ...(await sw()) });
  await key("Enter"); swSeq.push({ step: "after Enter again", ...(await sw()) });
  await key(" "); swSeq.push({ step: "after Space", ...(await sw()) });
  await key(" "); swSeq.push({ step: "after Space again", ...(await sw()) });
  result.checks.switch = swSeq;
  // 2c. dialog
  await evaluate("[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Paste HTML').focus(); true");
  const dlg = { shellInertBefore: await evaluate("document.querySelector('.app-shell').hasAttribute('inert')") };
  await key("Enter");
  dlg.opened = await waitFor("!!document.querySelector('[role=dialog]')", 3000);
  dlg.focusOnOpen = await evaluate(`(${desc})(document.activeElement)`);
  dlg.shellInertWhileOpen = await evaluate("document.querySelector('.app-shell').hasAttribute('inert')");
  const tabs = [];
  for (let i = 0; i < 8; i++) { await key("Tab"); tabs.push(await evaluate(`(${desc})(document.activeElement)`)); }
  for (let i = 0; i < 8; i++) { await key("Tab", { shift: true }); tabs.push(await evaluate(`(${desc})(document.activeElement)`)); }
  dlg.tabSequence = tabs.map((t) => `${t.tag}${t.id ? "#" + t.id : ""}:${t.text.slice(0, 18)}${t.inDialog ? "" : " [OUTSIDE]"}`);
  dlg.allTabStopsInsideDialog = tabs.every((t) => t.inDialog);
  await key("Escape");
  dlg.closed = !(await evaluate("!!document.querySelector('[role=dialog]')"));
  dlg.focusAfterClose = await evaluate(`(${desc})(document.activeElement)`);
  dlg.shellInertAfterClose = await evaluate("document.querySelector('.app-shell').hasAttribute('inert')");
  result.checks.dialog = dlg;

  // 3. preview iframe
  const frameInfo = `(() => { const f = document.querySelector('iframe[title="Sanitized static preview"]'); const srcdoc = f.getAttribute('srcdoc'); const d = new DOMParser().parseFromString(srcdoc, 'text/html'); const first = d.head.firstElementChild; return { sandbox: f.getAttribute('sandbox'), hasSrcAttr: f.hasAttribute('src'), metaFirstChildOfHead: !!first && first.tagName === 'META' && first.getAttribute('http-equiv') === 'Content-Security-Policy', csp: first ? first.getAttribute('content') : null, scriptElements: d.querySelectorAll('script').length, srcdocLength: srcdoc.length, revision: document.querySelector('[data-revision]').getAttribute('data-revision'), srcdocHead: srcdoc.slice(0, 80) }; })()`;
  const before = await evaluate(frameInfo);
  await evaluate("(() => { const s = document.querySelector('#sample-select'); const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; setter.call(s, 'moonlit-signup'); s.dispatchEvent(new Event('change', { bubbles: true })); return s.value; })()");
  const changed = await waitFor(`document.querySelector('[data-revision]').getAttribute('data-revision') !== '${before.revision}'`, 15000);
  await waitFor(`(() => { const f = document.querySelector('iframe[title="Sanitized static preview"]'); return !!(f && f.contentDocument && f.contentDocument.readyState === 'complete' && f.contentDocument.title === 'Moonlit Signup'); })()`, 15000);
  const after = await evaluate(frameInfo);
  result.checks.preview = { before, after, revisionChanged: changed, srcdocChanged: before.srcdocLength !== after.srcdocLength || before.srcdocHead !== after.srcdocHead, sandboxExact: before.sandbox === "allow-same-origin" && after.sandbox === "allow-same-origin" };
  await evaluate("(() => { const s = document.querySelector('#sample-select'); const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; setter.call(s, 'grimmart-checkout'); s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()");
  await sleep(1500);

  // 3b. Spirit Vision end to end (real audit frame in the built UI)
  const FR = `document.querySelector('iframe[title="Sanitized static preview"]')`;
  const setSample = async (id) => { const rev = await evaluate("document.querySelector('[data-revision]').getAttribute('data-revision')"); await evaluate(`(() => { const s = document.querySelector('#sample-select'); const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; setter.call(s, '${id}'); s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`); await waitFor(`document.querySelector('[data-revision]').getAttribute('data-revision') !== '${rev}'`, 15000); await waitFor(`(() => { const f = ${FR}; return !!(f && f.contentDocument && f.contentDocument.readyState === 'complete' && f.contentDocument.body && f.contentDocument.body.children.length > 0); })()`, 15000); await sleep(400); };
  const setSwitch = async (on) => { const cur = await evaluate("document.querySelector('[role=switch]').getAttribute('aria-checked')"); if ((cur === "true") !== on) await evaluate("document.querySelector('[role=switch]').click(); true"); };
  const settled = `!!document.querySelector('.findings-ledger__list, .findings-ledger__empty, .findings-ledger__error')`;
  const phantomAttrs = `(() => { const d = ${FR}.contentDocument; let n = 0; for (const e of d.querySelectorAll('*')) for (const a of e.attributes) if (a.name.startsWith('data-phantom')) n++; return { attrs: n, styles: d.querySelectorAll('style[data-phantom-style], style[id*=phantom]').length, elements: d.querySelectorAll('[data-phantom-index]').length }; })()`;
  const ledger = `(() => { const cards = [...document.querySelectorAll('.finding-card')]; return { cards: cards.length, ghosts: cards.map((c) => c.querySelector('.finding-card__ghost').textContent.trim()), emptyText: document.querySelector('.findings-ledger__empty .findings-ledger__message')?.textContent ?? null, error: document.querySelector('.findings-ledger__error')?.textContent ?? null, meter: document.body.textContent.match(/\\d+ of 100/)?.[0] ?? null }; })()`;
  const sv = {};
  await setSwitch(false); await setSample("grimmart-checkout");
  const pristine = await evaluate(`${FR}.contentDocument.documentElement.outerHTML`);
  sv.pristineAttrs = await evaluate(phantomAttrs);
  for (const [id, label] of [["grimmart-checkout", "grimmart"], ["moonlit-signup", "moonlit"], ["lantern-books", "lantern"]]) {
    await setSwitch(false); await setSample(id);
    const basePre = await evaluate(`${FR}.contentDocument.documentElement.outerHTML`);
    await setSwitch(true);
    const ok = await waitFor(settled, 30000);
    const r = { settled: ok, ledger: await evaluate(ledger), preview: await evaluate(phantomAttrs) };
    if (r.ledger.cards > 0) {
      const lastIdx = r.ledger.cards;
      const sel = await evaluate(`(() => { const f = ${FR}; const d = f.contentDocument; const w = f.contentWindow; const y0 = w.scrollY; const btns = document.querySelectorAll('.finding-card__select'); btns[btns.length - 1].click(); return y0; })()`);
      await sleep(1200);
      r.select = await evaluate(`(() => { const f = ${FR}; const d = f.contentDocument; const w = f.contentWindow; const el = d.querySelectorAll('[data-phantom-selected]'); const rect = el[0]?.getBoundingClientRect(); return { selectedCount: el.length, selectedIndex: el[0]?.getAttribute('data-phantom-index') ?? null, listIndexClicked: ${lastIdx}, pressed: document.querySelectorAll('.finding-card__select[aria-pressed=true]').length, scrollYBefore: ${sel}, scrollY: w.scrollY, targetInViewport: rect ? rect.bottom > 0 && rect.top < w.innerHeight : null, innerHeight: w.innerHeight }; })()`);
    }
    await setSwitch(false);
    await sleep(500);
    r.afterOff = { phantom: await evaluate(phantomAttrs), documentEqualsPreOverlay: (await evaluate(`${FR}.contentDocument.documentElement.outerHTML`)) === basePre, ledgerCards: await evaluate("document.querySelectorAll('.finding-card').length") };
    sv[label] = r;
  }
  // pasted tiny document, Spirit Vision on
  await setSwitch(false);
  await evaluate("[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Paste HTML').click(); true");
  await waitFor("!!document.querySelector('[role=dialog]')", 3000);
  const revBefore = await evaluate("document.querySelector('[data-revision]').getAttribute('data-revision')");
  await evaluate("(() => { const t = document.querySelector('#paste-text'); const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; setter.call(t, '<!doctype html><html lang=\"en\"><head><title>Tiny</title></head><body><main><h1>Tiny page</h1><button></button></main></body></html>'); t.dispatchEvent(new Event('input', { bubbles: true })); return true; })()");
  await evaluate("[...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent.trim() === 'Preview this HTML').click(); true");
  const pastedLoaded = await waitFor(`document.querySelector('[data-revision]').getAttribute('data-revision') !== '${revBefore}' && !document.querySelector('[role=dialog]')`, 15000);
  await waitFor(`(() => { const f = ${FR}; return !!(f && f.contentDocument && f.contentDocument.title === 'Tiny' && f.contentDocument.readyState === 'complete'); })()`, 15000);
  const tinyPre = await evaluate(`${FR}.contentDocument.documentElement.outerHTML`);
  await setSwitch(true);
  const tinySettled = await waitFor(settled, 30000);
  sv.pasted = { pastedLoaded, settled: tinySettled, ledger: await evaluate(ledger), preview: await evaluate(phantomAttrs) };
  await setSwitch(false); await sleep(500);
  sv.pasted.afterOff = { phantom: await evaluate(phantomAttrs), documentEqualsPreOverlay: (await evaluate(`${FR}.contentDocument.documentElement.outerHTML`)) === tinyPre };
  await setSample("grimmart-checkout");
  await setSwitch(true); await waitFor(settled, 30000); await sleep(500);
  sv.finalState = { ledger: await evaluate(ledger), preview: await evaluate(phantomAttrs), bodyBannedPhrases: await evaluate("/page is accessible|fake countdown|illegal|deceptive intent/i.test(document.body.textContent)") };
  result.checks.spiritVision = sv;
  // 3c. Export (Spirit Vision is on for Grimmart here)
  const dlDir = mkdtempSync(join(tmpdir(), "phantom-export-"));
  await bsend("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: dlDir, eventsEnabled: false });
  const exp = {};
  exp.buttonBefore = await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Export Kiro requirements'); return b ? { ariaDisabled: b.getAttribute('aria-disabled'), described: document.getElementById(b.getAttribute('aria-describedby') || '')?.textContent ?? null } : null; })()`);
  const takeDownload = async () => {
    await evaluate("[...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Export Kiro requirements').click(); true");
    for (let i = 0; i < 40; i++) { const f = readdirSync(dlDir).filter((n) => !n.endsWith(".crdownload")); if (f.length) { await sleep(300); const file = join(dlDir, f[0]); const buf = readFileSync(file); rmSync(file); return { name: f[0], buf }; } await sleep(250); }
    return null;
  };
  const d1 = await takeDownload(); const d2 = await takeDownload();
  if (d1) {
    const text = d1.buf.toString("utf8");
    exp.fileName = d1.name; exp.bytes = d1.buf.length; exp.sha256 = createHash("sha256").update(d1.buf).digest("hex");
    exp.second = d2 ? { name: d2.name, sha256: createHash("sha256").update(d2.buf).digest("hex"), identical: Buffer.compare(d1.buf, d2.buf) === 0 } : null;
    exp.first40Lines = text.split("\n").slice(0, 40);
    exp.hasLimitationsNote = text.includes("Automated checks miss issues that need human judgment.") && text.includes("not a full accessibility or legal compliance assessment");
    exp.mimicDisclaimerCount = text.split("Possible pattern: heuristic, verify manually.").length - 1;
    exp.mimicRuleHeadings = (text.match(/phantom-[a-z-]+/g) ?? []).filter((v, i, a) => a.indexOf(v) === i);
    const sections = text.split(/\n(?=### R\d+\.)/).slice(1); const mimicSections = sections.filter((s) => s.includes("Category: mimic")); exp.mimicRequirements = { total: mimicSections.length, withDisclaimer: mimicSections.filter((s) => s.includes("Possible pattern: heuristic, verify manually.")).length };
    exp.bannedPhrases = /page is accessible|fake countdown|illegal|deceptive intent/i.test(text);
    exp.distinctRuleIds = new Set(text.match(/`[a-z][a-z-]+`/g) ?? []).size;
  } else exp.noDownload = true;
  try { rmSync(dlDir, { recursive: true, force: true }); } catch { /* best effort */ }
  result.checks.export = exp;
  // select card 1 so the screenshots show a selected finding
  await evaluate("document.querySelector('.finding-card__select').click(); true");
  await sleep(1000);
  result.checks.selectedForShots = await evaluate("({ selectedInPreview: document.querySelector('iframe[title=\"Sanitized static preview\"]').contentDocument.querySelectorAll('[data-phantom-selected]').length, pressed: document.querySelectorAll('.finding-card__select[aria-pressed=true]').length })");
  // 4. screenshots
  for (const w of [1280, 600]) {
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(900);
    const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
    const file = `${outPrefix}-${w}.png`;
    writeFileSync(file, Buffer.from(shot.result.data, "base64"));
    result.checks["screenshot" + w] = { file, bytes: Buffer.from(shot.result.data, "base64").length, layout: await evaluate("(() => { const p = document.querySelector('.preview-panel').getBoundingClientRect(); const f = document.querySelector('.findings-ledger').getBoundingClientRect(); return { previewLeft: Math.round(p.left), previewWidth: Math.round(p.width), findingsLeft: Math.round(f.left), findingsTop: Math.round(f.top), previewBottom: Math.round(p.bottom), horizontalScroll: document.documentElement.scrollWidth > document.documentElement.clientWidth }; })()") };
  }
  // late console/network snapshot
  result.checks.consoleFinal = { errorsAndWarnings: consoleMsgs.filter((c) => /error|warn/.test(c.type)), exceptions };
  result.checks.networkFinal = { urls: [...new Set(requests)].map((u) => ({ url: u.length > 120 ? u.slice(0, 117) + "..." : u, kind: classify(u) })), failed };
  result.checks.allConsole = consoleMsgs;
  exitCode = 0;
  await Promise.race([bsend("Browser.close"), sleep(2000)]);
  ws.close();
} catch (e) {
  result.fatal = e instanceof Error ? e.message : String(e);
  exitCode = 1;
} finally {
  killTree();
  for (let i = 0; i < 10; i++) { await sleep(500); try { rmSync(profile, { recursive: true, force: true }); break; } catch { /* browser still releasing files */ } }
}
writeFileSync(`${outPrefix}.json`, JSON.stringify(result, null, 2));
console.log(`done exit=${exitCode}`);
process.exit(exitCode);



