# Browser probes (throwaway)

Scripts used to check behavior in real browsers. They are not part of the app and are not run by `npm test`. They use headless Chrome or Edge over the DevTools protocol. Playwright is not used. All paths below are relative to the repository root.

Requirements: Node 22 or later (global `WebSocket` and `fetch`), and a Chromium-based browser (Chrome or Edge).

## Runner
`cdpRun.mjs` starts a headless browser with a temporary profile directory, opens a URL, waits until the page's `#status` text contains "done" (150 s limit), and writes `<outPrefix>.txt` (`#text`), `<outPrefix>.json` (`#json`) and `<outPrefix>.console.txt`. It kills only the browser process tree it started (by PID) and deletes its `spike-profile-*` directory on exit.

```
npm run spike:axe        # serves this folder on http://localhost:5199 (vite dev)
node scripts/axeIframeSpike/cdpRun.mjs "<browser exe>" http://localhost:5199/<probe>.html <outPrefix>
```
Exit code: 0 done, 2 the page never reported "done", 1 runner failure.

## Probes (each is an `.html` plus a `.js` file that imports the real `src/` code)
- `index.html` + `spike.js`: the original axe-in-iframe spike (task 2). Shows that `axe.run` on an iframe's `contentDocument` from the parent page audits the parent page.
- `adapterProbe`: the real `prepareDocument` and `runAxeInAuditFrame` against a live sandboxed preview.
- `checksProbe`: the keyboard and dark-pattern checks and `analyze` against live previews, including forms with controls named like DOM members.
- `clobberProbe`: whether DOM clobbering is real in the browser and `prepareDocument` survives it.
- `samplesProbe`: `analyze` on the three built-in samples (finding counts per rule).
- `fixturesProbe`: records the raw axe nodes per sample, used to write `tests/fixtures/axe-*.json`.
- `cspProbe` + `cspListener.mjs`: a local HTTP listener logs every request while a hostile payload (bypassing the sanitizer) runs in the preview frame. Variants include diagnostic-only ones with the sandbox or the CSP removed.

## UI smoke test
`uiSmoke.mjs` drives the BUILT app (served by `vite preview`) in a headless browser: keyboard path, paste dialog, preview frame attributes, Spirit Vision scans for the three samples and a pasted document, selection and scroll, switching Spirit Vision off, export download (file name, SHA-256, second export identical), console errors, network requests, and screenshots at 1280 px and 600 px.

```
npm run build
node node_modules/vite/bin/vite.js preview --port 4173 --strictPort --host 127.0.0.1
node scripts/axeIframeSpike/uiSmoke.mjs "<browser exe>" http://127.0.0.1:4173/ <outPrefix>
```
It writes `<outPrefix>.json`, `<outPrefix>-1280.png` and `<outPrefix>-600.png`. Typical browser paths on Windows: `C:\Program Files\Google\Chrome\Application\chrome.exe` and `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`.

## Notes
- The runners create `spike-profile-*` directories in the system temp folder and remove them on exit. If a run is killed, delete leftovers by hand.
- Results are only valid for the browser versions that were run. See `docs/KIRO_USAGE.md` for what was measured.

## Findings from the original spike (task 2)
- `axe.run(iframe.contentDocument)` from the parent page audits the parent page. axe-core's `_isContextProp` tests `instanceof window.Node`; a `Document` from another realm fails, so axe treats the argument as options and uses the global document. `axe.run(doc, { elementRef: true })` throws `TypeError: axe.run arguments are invalid`.
- Running axe in the preview iframe's own realm failed under the planned sandbox and CSP: `EvalError` under `default-src 'none'`, script injection blocked without `allow-scripts`, and timers stalled so `axe.run` hung.
- A hidden audit frame with `sandbox="allow-scripts"` only, a per-scan CSP nonce and `postMessage` results worked in headless Chrome 158 and Edge 159: `image-alt`, `label` and `color-contrast` were reported with every selector resolving in the preview, and 0 nodes were located in the parent page. This is the design that the app uses.
- Details and the later probes are logged in `docs/KIRO_USAGE.md`.
