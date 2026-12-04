# Kiro usage

## PBT counterexamples

- **Property 8: Missing axe impact defaults to minor severity** (`tests/axeAdapter.property.test.ts`, seed 20261204).
  Shrunk counterexample: `[[""]]` (one node with `impact: ""`). `severityForImpact` used `impact ?? "minor"`, so
  only `null` and `undefined` defaulted; `""` (and any other unrecognized string) became the severity. Fixed in
  `src/engine/axeAdapter.ts`: only the four named impacts pass through, everything else maps to `"minor"`.

## Findings and decisions

### axe cannot audit an iframe's `contentDocument` from the parent page (spike, task 2)
- `axe.run(iframe.contentDocument)` audits the parent page. axe-core's `_isContextProp` checks `contextList instanceof window.Node`; a `Document` from another realm fails that check, so axe treats the argument as options and falls back to the global `document`. `axe.run(doc, { elementRef: true })` throws `TypeError: axe.run arguments are invalid`.
- Running axe inside the visible preview iframe's own realm fails under the planned sandbox and CSP: `default-src 'none'` blocks `eval` and `Function` (`EvalError`), injecting a `<script>` is blocked by the sandbox without `allow-scripts`, and with that sandbox timers do not fire in the frame, so `axe.run` hangs.
- A separate hidden audit frame with `sandbox="allow-scripts"` only, a per-scan CSP nonce and results returned by `postMessage` reported `image-alt`, `label` and `color-contrast` for the sample, with every selector resolving in the preview. This was run in headless Chrome 158 and Edge 159 over the DevTools protocol (`scripts/axeIframeSpike/cdpRun.mjs`), not with Playwright. It was not run in the user's own browser window.
- Decision: use the hidden audit frame (option 3). The spec was updated to match.

### DOMPurify `SANITIZE_DOM` dropped ids such as `close`
- With DOMPurify's default `SANITIZE_DOM`, `id` and `name` values that match built-in document or form properties (for example `id="close"`) are removed. This breaks `label for` and `#id` CSS on ordinary pages.
- Evidence: against the earlier `sanitize.ts`, the new tests for ids `close`, `title`, `location`, `cookie`, `forms`, `images`, `links`, `body` and `URL`, and for `name="action"` on an input, failed (10 failures). `all` and `domain` already survived under jsdom.
- Fix: `SANITIZE_DOM: false`; `name` is removed from every `img` and `form`; the defensive pass and `stampIds` call DOM members through their prototypes. `SANITIZE_NAMED_PROPS` was not used because it renames ids.
- jsdom does not implement named-property clobbering, so the jsdom clobbering tests are regression tests only. In headless Chrome 158 and Edge 159 a direct `form.getAttribute(...)` on a form with a control named `getAttribute` throws `TypeError`, and `prepareDocument` handled the probe inputs without throwing. Clobbering inside a live `srcdoc` iframe document is not yet verified (planned in task 20).

### Known limitation: axe throws on forms whose controls shadow DOM members (B2)
- A pasted form with a control named (by `name` or by `id`) like a DOM method, for example `getAttribute`, survives sanitizing and makes axe throw inside the audit frame: `TypeError: e.getAttribute is not a function`. The scan ends as `AuditError` with cause `axe-error`; it does not hang and never returns a success.
- Checked in headless Chrome 158 and Edge 159 with `<form><input id="getAttribute"><button>Go</button></form>` and `<form><input name="getAttribute" id="a"><label for="a">x</label></form>`: both ended as `axe-error` in both browsers.
- Decision: accept the limitation (not working around it). The `axe-error` message now says that the axe scan failed, that the other checks still ran, that retrying will probably give the same result, and that simplifying the markup may help. `analyze` returns the keyboard and dark-pattern findings together with the error (`partialFindings`), implemented in task 10. The limitation is documented in the README.

### Property test finding (see "PBT counterexamples" above)
- Property 8 found that `impact: ""` and other unrecognized impact strings were not mapped to `minor`. Fixed in `src/engine/axeAdapter.ts`.

## Incidents

### Git root was the C: drive (near miss, nothing pushed)
- The project folder sat inside a git repository whose root was `C:/` and whose remote belonged to an unrelated project; `git status` listed 317 entries across the drive. A planned `git add -A` and `git push` would have staged and published unrelated files. They were not run. A new repository was created with `git init -b main` inside the PhantomDOM folder, and `git rev-parse --show-toplevel` is checked before git commands.

### vitest worker out-of-memory crash and the worker cap (not proven fixed)
- One `npm test` run ended with `Fatal error: Out of memory: HashMap::Initialize` in a vitest fork worker (6 of 7 test files and 105 of 106 tests reported passing, 1 unhandled error). At that moment about 935 MB of 8 GB RAM was free and 16 headless browser processes left over from earlier runs were still alive. The failing file was not identified and the cause was not proven.
- Mitigation: `test.maxWorkers: 2` in `vite.config.ts` (the option name was read from the installed vitest 4.1.12 type declarations; `poolOptions`, `maxThreads` and `maxForks` are not in them). Peak concurrent node processes during a run dropped from 9 to 4 or 5, and the run time did not change (about 16.5 s of vitest time). The crash has not recurred in runs since the cap was added (the number of runs was not tracked). It is not shown to be fixed.

### Leaked headless browser processes
- `cdpRun.mjs` called `proc.kill()`, which does not end the browser's process tree on Windows, so headless browsers stayed alive and used memory.
- A first fix (`taskkill /PID <spawned pid> /T /F`) still left 12 Edge processes, because Edge's launcher exits after starting the real browser and the real browser is no longer a child of the spawned PID.
- Final fix: the runner reads the real browser PID from the browser's own debugging endpoint (`SystemInfo.getProcessInfo`), calls `Browser.close`, and kills both PIDs with `taskkill /PID ... /T /F` (never by image name). After the fix, no process with `spike-profile-` in its command line remained after the Chrome and Edge runs that were checked.

## Not done or not verified yet
- The Kiro hook (task 4) has not been created and has not been verified.
- Playwright is not installed and was not used; browser checks so far used headless Chrome 158 and Edge 159 over the DevTools protocol and were not run in the user's own browser window.
- CSP enforcement was measured for the preview frame only (see the CSP probe below). The audit frame's own CSP was not probed in a browser.
- The overlay, findings ledger, Haunt Meter, scan wiring and export button are implemented (tasks 16 to 18). The built UI was checked in headless Chrome 158 and Edge 159 only, not in a headed browser, and not with a manual keyboard-only pass. No axe self-audit of PhantomDOM's own UI has been run yet (task 21).
- The optional property tests P9, P10, P11, P12, P13, P14, P15, P16, P17, P18 and P19 were not written. Properties P1 to P8 were run.
- A commit named "Add npm test hook for src/engine" exists in the history (8334f39), but it contains only a change to `src/engine/darkPatternChecks.ts` and no hook file. No hook file exists under `.kiro/`, and no hook run has been observed, so the hook is not verified.
- Real-browser checks of the engine checks ran only in headless Chrome 158 and Edge 159, with one input per case; they are not a substitute for the live-preview check planned in task 20.

### Engine checks, analyze and exporter (tasks 8 to 12)
- Final state after task 12: 19 test files, 546 tests passing and 1 skipped (the preview sandbox constant test, which waits for task 15); `tsc` clean; production build passes. Properties P3 (export determinism, one requirement per rule id) and P4 (dedupe idempotence) passed at seed 20261204 with 100 runs and found no counterexample.
- Defects found by unit tests and fixed in code (assertions were not weakened): `phantom-role-not-focusable` flagged `<input type="hidden" role="button">` (`keyboardChecks.ts`, found by `tests/keyboardChecks.test.ts`); U+2028 and U+2029 stayed inside fenced blocks of the exported Markdown (`ears.ts` `normalizeNewlines`, found by `tests/ears.test.ts`). Property 3 did not catch the second defect because it asserts only on `\r`.
- `analyze` returns `{ status: "error", error, partialFindings }` when the audit frame fails; `partialFindings` holds only keyboard and dark-pattern findings. The statement in the axe-error message "The other checks still ran" is true except when a check group also throws; in that case `analyze` returns the check failure message instead.
- Real-browser check in headless Chrome 158.0.8127.108 and Edge 159.0.4402.36 (`scripts/axeIframeSpike/checksProbe.js`, run with `cdpRun.mjs`; not Playwright; not run in the user's own browser window):
  - On Grimmart-like HTML in a live `srcdoc` preview, `runKeyboardChecks` and `runDarkPatternChecks` did not throw and found the positive tabindex, the non-focusable `role="button"` span, the pre-checked marketing checkbox, the urgency cue and the confirm-shaming text. `analyze` returned success.
  - On a form whose controls are named `getAttribute`, `hasAttribute`, `querySelectorAll`, `matches`, `children` and `attributes`: with the sanitizer in the path, DOMPurify removes the whole form (so its contents are not audited); with the sanitizer bypassed (`stampIds` only), the checks did not throw and found the findings inside and next to the form, and `analyze` returned `AuditError(axe-error)` with the four keyboard and dark-pattern findings as `partialFindings` and no axe-derived finding.
  - For each of the names `submit`, `action`, `method`, `target`, `elements`, `length`, `reset`, `children`, `name`, `id`, `title`, used as `name` on an input (with `id="a"` and a `label for`) and as `id` on an input, the audit returned findings (no `AuditError`) in both browsers, both with and without the sanitizer; the form and control were present in the audited HTML in all cases. Names that axe itself calls on elements, such as `getAttribute`, remain the known B2 limitation; other method names were not individually tested against axe.
  - No audit frame was left in the parent after `analyze`, and no process with `spike-profile-` remained after any run.
- Two defects reported by that browser run were then fixed in `src/engine/darkPatternChecks.ts`: (1) the pre-checked opt-in finding repeated the label text when the checkbox sat inside a `label` whose `for` pointed at the same checkbox (seen in Chrome 158 and Edge 159: "... partners ... partners"), fixed by counting each label element once, compared by node identity; (2) the term list had "newsletter" but not "newsletters", fixed by adding only "newsletters" to `MARKETING_TERMS`. The unit test that pinned the old plural behavior was replaced, a test that words which merely contain a term are still not flagged was added, and a test for the single-count label text was added. Run against the previous version of the file, the two new behavior tests fail (2 failures) and pass against the fixed file.
- Sanitizer behavior seen in real browsers: DOMPurify drops a whole `<form>` (including its controls) when a control is named `attributes`, `removeAttribute` and similar members it checks; in jsdom the same form survives because jsdom does not implement named-property clobbering.

- jsdom versus real browsers (sanitizer): in jsdom a form with controls named `attributes`, `removeAttribute` and similar survives `prepareDocument`, because jsdom does not implement named-property clobbering; in headless Chrome 158 and Edge 159 DOMPurify removes the whole form with its controls. jsdom tests therefore must not be read as proof of what happens in a browser.
- Common colliding names probe (headless Chrome 158 and Edge 159, `scripts/axeIframeSpike/checksProbe.js`): for `submit`, `action`, `method`, `target`, `elements`, `length`, `reset`, `children`, `name`, `id` and `title`, used as `name` on an input and as `id` on an input, the audit returned findings and no `AuditError`, with and without the sanitizer, and the form and control were present in the audited HTML. Names that axe itself calls on elements, such as `getAttribute`, remain the known limitation; other method names were not individually tested against axe.

### Samples, UI shell and preview (tasks 13 to 15)
- Final state after task 15: 22 test files, 647 tests passing, none skipped; `tsc` clean; production build passes. The skipped sandbox test was replaced by tests of `SANDBOX_VALUE` (exactly `allow-same-origin`), `PREVIEW_CSP` (exactly `default-src 'none'; style-src 'unsafe-inline'; img-src data:;`) and a check that the audit frame CSP starts with the same text. No property test counterexamples occurred in these tasks.
- Real-browser acceptance of the three samples (headless Chrome 158.0.8127.108 and Edge 159.0.4402.36, `scripts/axeIframeSpike/samplesProbe.js` with `cdpRun.mjs`; not Playwright; not run in the user's own browser window). Production path: `prepareDocument`, a live `srcdoc` preview, `analyze` with the real audit frame. No sample ended in an `AuditError` in either browser, no audit frame was left behind, and no process with `spike-profile-` remained. Identical results in both browsers:
  - Grimmart Checkout: 26 findings. Axe rules: `button-name`, `color-contrast`, `image-alt`, `label`, `landmark-one-main` (1), `region` (15), `tabindex`. Check rules: `phantom-confirm-shaming`, `phantom-prechecked-optin`, `phantom-role-not-focusable`, `phantom-urgency-cue` (2). The positive tabindex appears once, as the axe `tabindex` finding, because the check's duplicate is collapsed.
  - Moonlit Signup: 16 findings, no dark-pattern finding. Axe rules: `button-name`, `color-contrast` (2), `image-alt`, `label` (2), `landmark-one-main`, `region` (8), `tabindex`.
  - Lantern Books: 0 findings from axe and from the checks.
  - Grimmart and Moonlit have no landmarks, so `landmark-one-main` and `region` account for 16 and 9 of their findings.
- Build output: one JavaScript file and one CSS file in `dist/assets`, plus `index.html`, no extra chunks. The `http(s)://` strings in the JavaScript are XML namespace identifiers (w3.org) and a React error-message URL; none is fetched. Axe is not in this bundle yet because nothing in the UI imports the adapter; the single-bundle check has to be repeated when the audit is wired in (task 17).
- jsdom does not enforce `sandbox`, CSP or `inert`, so the preview and dialog tests check attributes, strings and parsed structure only.

### Sample landmarks (after tasks 13 to 15)
- Grimmart Checkout and Moonlit Signup now wrap their content in `<main>` (Grimmart also has a `<header>`); no intended defect was touched and no axe rule was filtered. No test needed changing.
- Real-browser re-run (headless Chrome 158.0.8127.108 and Edge 159.0.4402.36, `samplesProbe.js` with `cdpRun.mjs`), identical in both browsers, no `AuditError`, no audit frame left behind:
  - Grimmart Checkout: 10 findings: `image-alt` 1, `color-contrast` 1, `label` 1, `button-name` 1, `tabindex` 1, `phantom-urgency-cue` 2, `phantom-prechecked-optin` 1, `phantom-confirm-shaming` 1, `phantom-role-not-focusable` 1. `landmark-one-main` and `region` no longer appear (they were 16 of the earlier 26).
  - Moonlit Signup: 7 findings: `image-alt` 1, `color-contrast` 2, `label` 2, `button-name` 1, `tabindex` 1; no dark-pattern finding (they were 9 of the earlier 16 landmark findings).
  - Lantern Books: 0 findings.
  - No other axe rule fired after the change.

### UI smoke test and CSP probe (headless Chrome 158.0.8127.108 only)
- Smoke test of the BUILT UI served by `vite preview` on 127.0.0.1 (`scripts/axeIframeSpike/uiSmoke.mjs`, DevTools protocol, not Playwright). First run: 1 console error, a 404 for `/favicon.ico`. Fix: an inline `<link rel="icon" href="data:,">` in `index.html` (no request). Second run, measured:
  - 0 console errors or warnings, 0 uncaught exceptions. Requests: the document, one JS file and one CSS file, all local, plus one `data:` PNG (not a network request). No non-local request and no failed load.
  - The skip link ("Skip to main content") is the first element reached by Tab. The Spirit Vision switch (`aria-checked`) flipped on Enter, flipped back on Enter, flipped on Space and back on Space (one toggle per key press).
  - Paste dialog: opens with focus on the textarea; the app shell has `inert` while it is open (and not before or after); 8 Tab and 8 Shift+Tab presses never left the dialog; Escape closes it and focus returns to the "Paste HTML" button.
  - Preview iframe: `sandbox` is exactly `allow-same-origin`, it has no `src` attribute, its srcdoc has the CSP meta as the first child of `head` with content `default-src 'none'; style-src 'unsafe-inline'; img-src data:;`, and no script elements. Choosing another sample changed `data-revision` (1 to 2) and the srcdoc.
  - Screenshots at 1280 and 600 px width were saved outside the repo (`%TEMP%\ui-smoke2-1280.png`, `%TEMP%\ui-smoke2-600.png`). At 1280 px the preview and findings panels are side by side; at 600 px they are stacked; no horizontal scrolling at either width.
- CSP-enforcement probe against the real preview builder (`scripts/axeIframeSpike/cspProbe.js`, a local HTTP listener on a free port logging every request, hostile payload built with `stampIds` only so the sanitizer was bypassed): an inline `<script>` without nonce (fetch, image and beacon to the listener), an `<img src="http://127.0.0.1:PORT/...">`, CSS `background:url(...)` in a `style` attribute and in a `<style>` element, and an `onload` handler on a data image.
  - Production configuration (sandbox `allow-same-origin` plus the CSP): 0 requests reached the listener. Console messages: scripts and the handler were blocked by the sandbox ("Blocked script execution ... allow-scripts permission is not set"); the three remote image and CSS requests were blocked by the CSP (`img-src data:`).
  - Diagnostic variants (not production): sandbox only (no CSP): 3 requests arrived (the remote image and both CSS backgrounds), no script request arrived; CSP only (no sandbox attribute): 0 arrived, the CSP blocked the inline script, the inline handler and the three image and CSS requests; neither control: 7 requests arrived (script fetch, script image, script beacon, image, both CSS backgrounds, handler), which shows the listener receives requests.
  - Result: enforced for these payloads in Chrome 158. Not measured: other payload types (for example `<link>`, `@font-face`, iframes, form posts), Edge, other browsers.
- No process with `spike-profile-` remained after any run; the preview server, the probe dev server and the listener were stopped.

### Overlay, findings ledger, Haunt Meter, scan wiring (tasks 16 and 17)

Measured in headless Chrome 158.0.8127.108 against `vite preview` of the production build, driven over the DevTools protocol (`scripts/axeIframeSpike/uiSmoke.mjs`). Not run in a visible browser window, not run in Edge for the UI, no manual keyboard-only pass of the new ledger.

- Spirit Vision on, real hidden audit frame: Grimmart Checkout 10 ledger items (10 elements with `data-phantom-index` in the preview, Haunt Meter 86 of 100), Moonlit Signup 7 items (7 elements, 87 of 100), Lantern Books 0 items with the empty text "Automated checks found nothing here. Manual review is still needed." A pasted tiny document gave 1 item.
- Selecting the last item set exactly one `data-phantom-selected` and `aria-pressed` on one card. Grimmart scrolled the preview from 0 to 200 px, Moonlit from 0 to 3 px (target already near view; the in-viewport check passed, the scroll distance is weak evidence there).
- Spirit Vision off: 0 `data-phantom-*` attributes, 0 overlay style elements, and the preview document HTML equal to its pre-overlay HTML for all three samples and the pasted document.
- 0 console errors or warnings, 0 exceptions, 4 requests (all local or `data:`), no visible text matching "page is accessible", "fake countdown", "illegal" or "deceptive intent".
- Recorded axe fixtures (`tests/fixtures/axe-*.{chrome,edge}.json`) were captured in Chrome 158 and Edge 159 by `fixturesProbe`, via the DevTools protocol, not Playwright. Grimmart 5 axe nodes, Moonlit 7, Lantern 0, identical in both browsers. The stamped-HTML hash from the browser matches the jsdom hash.
- Build output: one JS file (about 984 KB, axe-core included through `?raw`) and one CSS file. No dynamic `import()`. Every `http(s)://` string in the bundle is an XML namespace, a license or documentation link, or React's error URL.
- Incident: the temp drive filled up (`ENOSPC`) from leaked `spike-profile-*` directories (about 2 GB). The probe runners now delete their profile directory on exit.
- Deviations: `impactFor` was added to `src/engine/fixes.ts` because findings carry no impact text. The empty state shows the user's sentence plus the spec sentence as a muted line.


### Export, retry rule and checkpoint (tasks 17.3 rework, 18 and 19)

Measured with `scripts/axeIframeSpike/uiSmoke.mjs` against `vite preview` of the production build, in headless Chrome 158.0.8127.108 and headless Edge 159.0.4402.36, both over the DevTools protocol. Not run in a visible browser window. No manual keyboard-only pass of the export button; the button's focusability is covered by a jsdom test only.

- Spirit Vision on for Grimmart Checkout, then "Export Kiro requirements": the browser saved `phantomdom-requirements.md`, 9573 bytes, SHA-256 `67dddcfdf2592bba6cecd607e95fb843c88aae004414bcb5f476d4237e59c506`. A second export had the same bytes. Chrome and Edge produced the same hash.
- The file contains the limitations note. All 3 Mimic requirements contain "Possible pattern: heuristic, verify manually." No banned phrase appears in it.
- UI results are the same in both browsers: Grimmart 10 items, Moonlit 7, Lantern 0 (empty text), pasted document 1. After Spirit Vision off, the preview HTML equals its pre-overlay HTML. 0 console errors or warnings, 0 exceptions, 4 requests, all local or `data:`.
- Retry in the ledger error state appears only for `timeout`, `frame-error` and a rejected `analyze`, not for `axe-error`. Covered by component and App tests.
- The export includes all findings of the current successful scan (the ledger filters do not apply). It is disabled with a visible reason when Spirit Vision is off, while scanning, and after an AuditError; partial findings are never exported.
- Build: one JS file (988,272 bytes) and one CSS file (11,979 bytes), no extra chunks. The only `import(` match in the JS is the `@import(` string inside the CSS sanitizer regex. Every `http(s)://` string is an XML namespace (w3.org), a license or documentation link (mozilla.org MPL, dequeuniversity.com, github.com dequelabs and core-js) or React's error URL.
- Screenshots with overlay on and finding 1 selected: `%TEMP%\ui7-chrome-1280.png`, `%TEMP%\ui7-chrome-600.png` (Chrome), `%TEMP%\ui7-edge-1280.png`, `%TEMP%\ui7-edge-600.png` (Edge).
- Probe cleanup: the first Edge run left one `spike-profile-` directory because Edge still held files 500 ms after being killed. The runners now retry the deletion for up to 5 s. A rerun left 0 directories.
- Observation at that time: the Export button sat below all finding cards. It was later moved next to the Haunt Meter (see the next section).

### Export button moved, deploy config (tasks 18 rework and 23)
- The Export button now renders in the findings header next to the Haunt Meter (DOM order: title, meter, export button, filters, cards) in every ledger state. A new test checks that order. The full suite passed. Not measured: that the button is visible without scrolling on Grimmart at 1280x900, and that the header wraps without horizontal scroll at 600 px. Those need a browser run, which was skipped because free disk space was 1061 MB, under the 1.5 GB limit set for browser and clean-install runs.
- One existing test, `tests/ui/preview.test.tsx` ("shows an alert with Try again after the timeout ..."), failed once in a full run with `Error: no iframe` and passed on rerun alone and in the next full run. It does not touch the ledger or export button. The cause is not shown; it looks like a timing flake under load.
- `vercel.json` and `engines.node` were added. The clean-install check (`npm ci` and `npm run build` on npm 10 and npm 11) was not run for the same disk reason. See the README "Deploy" section.

## Models and modes (as configured by the user)
- Spec and build work: Claude Sonnet 5.5, Medium effort, as configured by the user. The agent can see the model name in its session; it cannot see the effort setting.
- Documentation: the user planned Haiku with Low effort. The task 22 documents in the commit that added this section were written in a session that reported Sonnet 5.5, so Haiku is not claimed for them.
- Delegation: spec documents were written by the requirements-first workflow sub-agent; each implementation task was run by a task-execution sub-agent, one sub-task at a time, with status updates through the task tools.

## Specs and steering used
- Steering files in `.kiro/steering/`: product, tech, design, testing.
- Spec in `.kiro/specs/phantomdom/`: `requirements.md`, `design.md`, `tasks.md`. The spec was changed several times after real-browser results (audit frame instead of in-realm axe, prototype-call rule, Haunt Meter wording, empty-state wording, conditional retry).

## Defects found, and by what
- By property tests: Property 8 counterexample `[[""]]` (empty impact string not mapped to `minor`). Logged under "PBT counterexamples". P1 to P7 found no counterexample at seed 20261204.
- By unit tests: DOMPurify `SANITIZE_DOM` dropping ids such as `close`; `phantom-role-not-focusable` flagging `<input type="hidden">`; U+2028/U+2029 inside exported fenced blocks; `clearOverlay` removing the style marker attribute before the style element, which left a `<style>` behind (found by the overlay tests).
- By real-browser probes (headless Chrome and Edge over the DevTools protocol): axe auditing the parent page instead of the preview (cross-realm `instanceof`); in-realm axe failing under the sandbox and CSP; the duplicated label text and the missing "newsletters" term in the dark-pattern check; axe throwing on controls named like DOM methods; DOMPurify removing forms with controls named `attributes` in real browsers only; a 404 for `/favicon.ico`.
- By process failures: git root was the C: drive (near miss); a vitest worker out-of-memory crash; leaked headless browser processes and about 2 GB of leaked profile directories that filled the disk.
- A single full-suite flake in `tests/ui/preview.test.tsx` (cause not shown).
- Not covered: PhantomDOM's own UI has not been axe-audited (task 21), and the optional properties P9 to P19 were not written.

## Agent hook status
Agent hook: not verified. There is no file under `.kiro/hooks/`. Commit 8334f39 is named "Add npm test hook for src/engine" but contains only a source change. No hook run has been observed.

## What I would do differently
- Probe real browsers before writing the audit design; the cross-realm and sandbox problems were found late and cost several spec rewrites.
- Check `git rev-parse --show-toplevel` and free disk space from the first session.
- Make the probe runners delete their profile directories from the start.
- Keep jsdom-only checks clearly separate from real-browser claims in the tests and docs.
- Move the Export button next to the meter at first build instead of after review.
