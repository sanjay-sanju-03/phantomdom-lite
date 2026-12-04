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
- Decision: accept the limitation (not working around it). The `axe-error` message now says that the axe scan failed, that the other checks still ran, that retrying will probably give the same result, and that simplifying the markup may help. The design now requires `analyze` to return the keyboard and dark-pattern findings together with the error (`partialFindings`); that is specified but not implemented yet (task 10). The limitation is to be documented in the README.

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
- CSP enforcement in the audit frame has not been shown by a probe yet (planned in task 20).
- The `analyze` module, the UI, the preview component and the export are not implemented yet.