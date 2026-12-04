# Implementation Plan: PhantomDOM-lite

## Overview

The plan scaffolds the project and then proves in a real browser that axe-core can audit a sandboxed `srcdoc` document, before any feature depends on it. The spike showed that running axe against the visible preview does not work, so axe runs in a separate hidden Audit_Frame (`sandbox="allow-scripts"` only, nonce CSP, `postMessage` results keyed by `data-pd-id`). The plan then builds the pure engine (contrast, score, sanitize and stamping, fixes, audit frame adapter, checks, analyze, export) with tests beside each module. The manual Kiro hook step comes right after the sanitize tests, so it can fire on later engine saves. The React UI follows (shell, preview, overlay, ledger, export), then a headless Chrome and Edge browser check, the self-audit, documentation (including the spike write-up), and the final verification. Language is TypeScript (strict), as used in the design. Checkpoints separate the stages so you can approve between them.

`suggestedFixFor` (fixes.ts) is built before the axe adapter and checkers because every Finding carries a `suggestedFix`. Unit-test sub-tasks that carry core acceptance criteria are required (sanitize, stamping and security, audit protocol, sandbox and CSP strings, keyboard checks including the cross-realm test, analyze, overlay mapping). Property tests P1 to P5 (design Properties 1 to 5) are required. Design Properties 6 to 19 are optional.

All property tests use fast-check with a fixed seed and at least 100 runs. Any counterexample goes under "PBT counterexamples" in `docs/KIRO_USAGE.md`. Never report a command as passing unless it exited with code 0.

## Tasks

- [x] 1. Scaffold the project, test tooling, and design tokens
  - [x] 1.1 Scaffold Vite + React + TypeScript (strict) with npm
    - Create `package.json`, `tsconfig.json` (strict), `vite.config.ts`, `index.html`, `src/main.tsx`
    - Add dependencies: react, react-dom, axe-core, dompurify; dev: vitest, jsdom, fast-check, @testing-library/react, @testing-library/user-event, @types/dompurify
    - Scripts: `test` as `vitest --run`, `build` as `tsc --noEmit && vite build`
    - Add a shared fast-check config in `tests/fcConfig.ts` with a fixed seed and `numRuns >= 100`
    - Keep `.kiro/` out of `.gitignore`; add `.gitignore` for `node_modules` and `dist`
    - _Requirements: 13.1, 13.8, 14.1, 12.3_
  - [x] 1.2 Create design tokens and base CSS
    - `src/styles/tokens.css` with all CSS variables from Requirement 10.2
    - `src/styles/base.css`: system sans-serif and monospace stacks, 3px focus-yellow outline on focusable controls, animations at most 400 ms, `prefers-reduced-motion: reduce` disabling animation and transitions
    - No external fonts or assets
    - _Requirements: 10.2, 11.5, 11.6, 11.7, 12.3_
  - [x] 1.3 Define shared engine types
    - `src/engine/types.ts` with `Category`, `Severity`, `Finding`, `AuditError`, `AuditResult`, `RawAxeNodeResult`, `InputValidationError` as in the design
    - _Requirements: 3.2, 5.5, 7.1_

- [x] 2. Checkpoint - Scaffolding and axe-in-iframe spike
  - [x] 2.1 Write the axe-in-sandboxed-iframe spike in `scripts/axeIframeSpike`
    - Create a throwaway spike page and script that loads a small self-contained HTML sample into an iframe through `srcdoc`
    - Use the same restrictive `sandbox` value planned for the preview: never `allow-scripts` together with `allow-same-origin`, and no forms, popups, or top navigation
    - Include the same CSP `meta` element as the preview (`default-src 'none'`, inline styles, `data:` images)
    - From the parent page, run axe-core against the iframe's `contentDocument` after the frame `load` event and print the violations count, or the exact error if it fails
    - Run it in a real browser: use Playwright only if it is installed; otherwise ask the user to open the spike page manually in a real browser and report the output
    - Never claim the spike ran unless it was actually run in a real browser
    - _Requirements: 2.8, 2.9, 2.10, 2.11, 3.1, 3.7_
  - [x] 2.2 Record the spike result
    - Result, recorded verbatim: "axe.run(iframe.contentDocument) audits the parent due to a cross-realm instanceof check; option 2 fails under the sandbox/CSP; option 3 works in Chrome 158 and Edge 159."
    - Option 1 is `axe.run` in the parent against the iframe `contentDocument`. Option 2 is axe inside the visible preview's own realm. Option 3 is the separate hidden Audit_Frame with `sandbox="allow-scripts"` only and a nonce CSP. Option 3 is the adopted design (Requirements 2.15 to 2.23).
    - Evidence was gathered in headless Chrome 158 and headless Edge 159 over the DevTools protocol, driven by `scripts/axeIframeSpike/cdpRun.mjs`. It was not gathered with Playwright. It was NOT verified in the user's own browser window.
    - Carry the result into `docs/KIRO_USAGE.md` and `scripts/axeIframeSpike/README.md` (task 22.3, Requirements 14.10 and 14.11)
    - Whether this sub-task is marked complete is the orchestrator's decision; its checkbox is left unchanged here
    - _Requirements: 3.1, 3.7, 14.10_
  - [x] 2.3 Scaffold checkpoint
    - Ensure `npm test` and `npm run build` run with the scaffold, ask the user if questions arise.
    - _Requirements: 13.8, 14.8_

- [x] 3. Contrast, score, sanitize, and stamping modules
  - [x] 3.1 Implement `src/engine/contrast.ts`
    - `relativeLuminance`, `contrastRatio`, and exported `DESIGN_TOKEN_TEXT_PAIRS` listing every interface text foreground/background pair
    - _Requirements: 10.1, 10.3_
  - [x] 3.2 Write unit test that every token text pair meets AA
    - Fail with the pair name and ratio if below 4.5:1; adjust tokens if a pair fails
    - _Requirements: 10.4, 10.5_
  - [x] 3.3 Write property test for contrast ratio
    - **Property 1: Contrast ratio is symmetric, bounded, and reflexive**
    - **Validates: Requirements 10.1, 10.4, 13.2**
  - [x] 3.4 Implement `src/engine/score.ts`
    - `meterScore(findings)` returns an integer in [0, 100], 0 for empty, non-decreasing as Findings are added, based only on observed Findings; document the formula in a code comment
    - _Requirements: 8.1, 8.2, 8.3, 8.6_
  - [x] 3.5 Write property test for the meter
    - **Property 2: Meter score is bounded, zero for no findings, and monotonic**
    - **Validates: Requirements 8.1, 8.2, 8.3, 13.3**
  - [x] 3.6 Implement `src/engine/sanitize.ts` including stamping
    - `validateInputSize` (empty or whitespace-only, over 204,800 UTF-8 bytes)
    - `sanitize`: DOMPurify first, then the defensive pass covering every item in Requirements 2.2 to 2.6, including `nonce` attributes and every `meta` element with `http-equiv`; returns a new string; throws on internal failure
    - `stampIds`: runs after `sanitize`; assigns a deterministic `data-pd-id` (`1..n`) to every element in document order; overwrites any user-supplied `data-pd-id`; idempotent on already-stamped input
    - `prepareDocument`: `sanitize` then `stampIds`; the single stamped HTML string that both the preview frame and the Audit_Frame receive
    - User-supplied `data-pd-id` and `nonce` attributes and every `meta http-equiv` are removed before stamping
    - _Requirements: 1.6, 1.7, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.19, 12.2_
  - [x] 3.7 Write unit tests for sanitization and input validation
    - Scripts, handlers, `javascript:`/`vbscript:`/non-image `data:` URLs, embeds, `base`, meta refresh, form targets, external URLs, `@import`, external `url(...)`; allowed raster `data:image` kept; empty and oversize inputs; input string unchanged
    - _Requirements: 1.6, 1.7, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7_
  - [x] 3.8 Write property test for sanitize
    - **Property 5: Sanitize removes unsafe content without mutating its input**
    - **Validates: Requirements 2.2, 2.3, 2.7, 13.6**
  - [x] 3.9 Write unit tests for stamping and the pre-stamp security removals
    - Pasted `script` elements, a `script` carrying a `nonce` attribute (including a guessed or copied nonce), and `meta http-equiv` are removed by `prepareDocument` before stamping, so none appears in the output
    - `stampIds` is deterministic for the same input; IDs are `1..n` in document order across every element; stamping already-stamped input yields identical output (idempotent); a user-supplied `data-pd-id` (duplicate or non-numeric) is overwritten so no two elements share an ID
    - Both frames receive the same stamped string (`prepareDocument` output is the single source)
    - _Requirements: 2.2, 2.19, 13.9_
  - [ ]* 3.10 Write property test for stamping
    - **Property 19: Stamping is deterministic, unique, and idempotent**
    - **Validates: Requirements 2.19, 13.10**

- [ ] 4. Create the Kiro hook through Kiro's own UI (manual step by the user)
  - Create one hook in Kiro's hook UI that runs `npm test` when files matching `src/engine/**` are saved
  - Save an engine file and confirm the hook fires; if it does not fire, do not claim it
  - Record the outcome in `docs/KIRO_USAGE.md` as verified only if it was observed to fire; otherwise record it as not verified
  - _Requirements: 14.2, 14.3, 14.4_

- [x] 5. Checkpoint - Contrast, score, sanitize, stamping
  - Ensure all tests pass, ask the user if questions arise. Log any property counterexample in `docs/KIRO_USAGE.md`.

- [x] 6. Static fix library
  - [x] 6.1 Implement `src/engine/fixes.ts`
    - `suggestedFixFor(ruleId)` returns static text only for axe rules in use, the two keyboard rules, and the three dark-pattern rules; fallback text for unknown rule IDs; no generated alt or label text
    - _Requirements: 7.7_
  - [x]* 6.2 Write unit tests for the fix library
    - Every known rule ID returns non-empty text; unknown ID returns the fallback; text never contains invented alt or label content
    - _Requirements: 7.7_

- [x] 7. Axe adapter and hidden audit frame
  - [x] 7.1 Extend types and implement the pure parts of `src/engine/axeAdapter.ts`
    - Extend `src/engine/types.ts` with `LocatedFinding`, `AuditErrorCause`, the `AuditFrameMessage` union, and `stampedId` on `RawAxeNodeResult`, as in the design
    - `KEYBOARD_FOCUS_RULE_IDS` constant (at least `tabindex`, `focus-order-semantics`, `scrollable-region-focusable`, `nested-interactive`, `frame-focusable-content`, `accesskeys`) and `categoryForRuleId`
    - Pure `mapAxeResultToFindings`: one `LocatedFinding` per raw node, keyed by `data-pd-id` (`stampedId`), with `target` kept for display only; missing impact maps to `minor`
    - _Requirements: 3.2, 3.3, 3.4, 3.5, 3.6, 2.20_
  - [x] 7.2 Implement nonce, audit document, and frame sandbox constants
    - `generateNonce` using `crypto.getRandomValues` (16 bytes, base64), new per scan
    - `buildAuditSrcdoc(stampedHtml, nonce, axeSource)`: CSP `meta` with `default-src 'none'`, `style-src 'unsafe-inline'`, `img-src data:`, and `script-src 'nonce-<N>'`; three nonce'd script blocks (error hook, axe source, runner); axe source from a Vite `import axeSource from "axe-core/axe.min.js?raw"` with any closing script sequence escaped; the runner calls `axe.run(document)` in the frame's own realm and posts `AuditFrameMessage` values only
    - Exported `AUDIT_SANDBOX` constant whose only token is `allow-scripts`; frame styling off-screen (`position:absolute; left:-10000px`) and never `display:none`, with width set equal to the preview width
    - _Requirements: 2.15, 2.16, 2.17, 2.18, 2.20, 12.9_
  - [x] 7.3 Implement message validation and `runAxeInAuditFrame`
    - `validateAuditMessage(data, expectedNonce)`: schema check and nonce check, returns a message or an `AuditErrorCause`
    - `runAxeInAuditFrame(stampedHtml, previewWidthPx, options?)`: creates the off-screen frame, accepts a message only when `event.source === frame.contentWindow` and the nonce matches, accepts at most one result message per scan, times out after about 15 s (default 15000 ms), removes the frame and listener in a `finally` block on success, error, and timeout
    - Every failure rejects with an `AuditError` carrying a cause (`timeout`, `bad-source`, `bad-nonce`, `malformed-message`, `axe-error`, `frame-error`, `frame-load`); never returns a fabricated or partial success
    - _Requirements: 2.21, 2.22, 2.23, 3.1, 3.7_
  - [x]* 7.4 Write property test for axe mapping
    - **Property 6: Axe violation mapping preserves fields losslessly**
    - **Validates: Requirements 3.2**
  - [x]* 7.5 Write property test for category mapping
    - **Property 7: Keyboard/focus rule IDs map to Banshee, all others to Poltergeist**
    - **Validates: Requirements 3.3, 3.4**
  - [x]* 7.6 Write property test for default severity
    - **Property 8: Missing axe impact defaults to minor severity**
    - **Validates: Requirements 3.5**
  - [x] 7.7 Write unit tests for the audit protocol
    - Use a fake frame and dispatched message events with a shortened timeout
    - Wrong `source` is ignored; wrong nonce is ignored; malformed message gives `malformed-message`; a second result message is ignored; no message gives `timeout`; an `axe-error` message gives an error, never a success
    - The frame and listener are removed after every scan (success, error, timeout)
    - Required rule IDs are members of `KEYBOARD_FOCUS_RULE_IDS`
    - _Requirements: 2.21, 2.22, 2.23, 3.6, 3.7_
  - [x] 7.8 Write unit tests for the sandbox and CSP strings
    - `AUDIT_SANDBOX` is exactly `allow-scripts` and never contains `allow-same-origin`, `allow-forms`, `allow-popups`, or `allow-top-navigation`
    - `buildAuditSrcdoc` output contains `default-src 'none'` and `script-src 'nonce-<N>'` for the given nonce; closing script sequences in the axe source are escaped; the frame style is off-screen and not `display:none`; `generateNonce` returns different values on repeated calls
    - _Requirements: 2.10, 2.15, 2.16, 2.17, 12.9_

- [x] 8. Keyboard checks
  - [x] 8.1 Implement `src/engine/keyboardChecks.ts`
    - `findPositiveTabindexFindings` (`phantom-positive-tabindex`), `findRoleNotFocusableFindings` (`phantom-role-not-focusable`), `runKeyboardChecks`; all Banshee
    - Run in the parent against the preview document. Identify nodes with `nodeType`, `tagName`, and `ownerDocument.defaultView.getComputedStyle`. Never use `instanceof` against parent-realm constructors on iframe nodes. Return `LocatedFinding` values keyed by the target's `data-pd-id`
    - For every pasted element, call DOM methods through prototypes (for example `Element.prototype.getAttribute.call(el, ...)`) or document-level queries on the preview document. Never call methods or read named properties directly on pasted elements (`el.getAttribute(...)`, `form.querySelectorAll(...)`, `form.elements`, `form.action`, `form.attributes`), because a pasted control's `name` can shadow that member on its form
    - _Requirements: 4.1, 4.2, 4.8, 4.9_
  - [ ]* 8.2 Write property test for positive tabindex
    - **Property 10: Positive tabindex is flagged, non-positive is not**
    - **Validates: Requirements 4.1**
  - [ ]* 8.3 Write property test for role without focusability
    - **Property 11: Non-native, non-focusable role=button/link elements are flagged**
    - **Validates: Requirements 4.2**
  - [x] 8.4 Write unit tests for keyboard checks
    - Native `button`, `a[href]`, `input` not flagged; `tabindex="0"` and `-1` boundaries; `role="link"` span flagged
    - _Requirements: 4.1, 4.2_
  - [x] 8.5 Write cross-realm unit test for keyboard checks
    - Run `runKeyboardChecks` against a document from a different realm (an iframe `contentDocument` in jsdom, or a separately constructed jsdom window) and assert the expected findings and `stampedId` values, proving there is no `instanceof` dependency on parent-realm constructors
    - The test document must also contain a `<form>` whose controls are named `getAttribute`, `hasAttribute`, `querySelectorAll`, `matches`, `children`, and `attributes` (one control per name), with the real findings coming from elements inside or next to that form (for example a positive `tabindex` on a control inside the form). Assert the checks do not throw and still report the real findings with the correct `stampedId` values
    - jsdom does not implement named-property clobbering, so this is a regression test only and not proof of protection; proof comes from the live srcdoc iframe check in task 20.
    - _Requirements: 4.8, 4.9_

- [x] 9. Dark-pattern heuristics
  - [x] 9.1 Implement `src/engine/darkPatternChecks.ts`
    - Exported `MARKETING_TERMS`, `CONFIRM_SHAMING_PHRASES`, `URGENCY_WORDS`; exactly three heuristics (`phantom-prechecked-optin`, `phantom-confirm-shaming`, `phantom-urgency-cue`) and `runDarkPatternChecks`
    - Run in the parent against the preview document. Identify nodes with `nodeType`, `tagName`, and `ownerDocument.defaultView.getComputedStyle`. Never use `instanceof` against parent-realm constructors on iframe nodes. Return `LocatedFinding` values keyed by the target's `data-pd-id`
    - For every pasted element, call DOM methods through prototypes (for example `Element.prototype.getAttribute.call(el, ...)`) or document-level queries on the preview document. Never call methods or read named properties directly on pasted elements (`el.getAttribute(...)`, `form.querySelectorAll(...)`, `form.elements`, `form.action`, `form.attributes`), because a pasted control's `name` can shadow that member on its form
    - Every Mimic Finding: `suspected: true`, `severity: "suspected"`, explanation starting "Possible pattern: heuristic, verify manually.", exact triggering text in `evidence`; no "fake countdown detected", no claims about timers resetting, intent, or legality
    - _Requirements: 4.8, 4.9, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8_
  - [ ]* 9.2 Write property test for the pre-checked opt-in heuristic
    - **Property 14: Pre-checked opt-in heuristic fires exactly on checked-and-marketing-labeled checkboxes**
    - **Validates: Requirements 5.2, 5.11, 5.12**
  - [ ]* 9.3 Write property test for the urgency-cue heuristic
    - **Property 15: Urgency-cue heuristic fires exactly on timer-or-count patterns paired with an urgency word**
    - **Validates: Requirements 5.4, 5.13**
  - [ ]* 9.4 Write property test for Mimic finding shape
    - **Property 16: Mimic findings always carry the suspected shape**
    - **Validates: Requirements 5.5, 5.6, 5.7, 5.8**
  - [x] 9.5 Write unit tests for false-positive boundaries
    - Unchecked marketing checkbox; checked "Remember my shipping address"; "Store opens 9:00 to 17:00"; "3 items in cart"; neutral "No thanks" and "Skip"; positive cases for each heuristic
    - _Requirements: 5.2, 5.3, 5.4, 5.11, 5.12, 5.13, 5.14_
  - [x] 9.6 Write cross-realm unit test for dark-pattern checks
    - Run `runDarkPatternChecks` against a document from a different realm (iframe or separate jsdom window) and assert the expected findings keyed by `data-pd-id`, proving there is no `instanceof` dependency
    - The test document must also contain a `<form>` whose controls are named `getAttribute`, `hasAttribute`, `querySelectorAll`, `matches`, `children`, and `attributes` (one control per name), with the real findings coming from elements inside or next to that form (for example a pre-checked marketing checkbox inside the form). Assert the checks do not throw and still report the real findings with the correct `stampedId` values
    - jsdom does not implement named-property clobbering, so this is a regression test only and not proof of protection; proof comes from the live srcdoc iframe check in task 20.
    - _Requirements: 4.8, 4.9_

- [x] 10. Analyzer: orchestration, dedupe, stable IDs
  - [x] 10.1 Implement `src/engine/analyze.ts`
    - Signature `analyze(previewDoc, stampedHtml, previewWidthPx, options?)`, where the optional fourth argument is `{ runAxe?: typeof runAxeInAuditFrame; axeOptions?: RunAxeOptions }` (injectable audit-frame runner; jsdom tests pass a fake): runs `runAxeInAuditFrame(stampedHtml, previewWidthPx)`, `runKeyboardChecks(previewDoc)`, and `runDarkPatternChecks(previewDoc)`, then merges, dedupes, orders, and assigns IDs; never rejects, every failure becomes `{ status: "error" }`
    - When the audit frame fails, catch `AuditFrameError` and call `toAuditError()`; `analyze` still runs `runKeyboardChecks` and `runDarkPatternChecks` and returns `{ status: "error", error, partialFindings }`, where `partialFindings` holds only deduped, ordered keyboard and dark-pattern findings. Never fabricate axe findings and never return a success status
    - `AuditError.stage` also includes `"keyboard"` and `"dark-pattern"`. If a check group throws (alone, or while axe also fails), return that stage (keyboard if both) with cause `frame-error`, `partialFindings` from the group that completed (never axe findings), and the message "The {keyboard|dark-pattern|keyboard and dark-pattern} checks could not finish on this HTML.{ The accessibility scan (axe) also failed.} Results may be incomplete. Try again." (exact template from `analyze.ts`)
    - `deriveFindingId(ruleId, stampedId)` lives in `src/engine/findingId.ts` and is re-exported by `analyze.ts`; `axeAdapter.ts`, `keyboardChecks.ts`, and `darkPatternChecks.ts` import it from `findingId.ts`. `dedupeFindings` (by `(ruleId, data-pd-id)`, idempotent), `orderFindings` (numeric `data-pd-id` which is document order, then `ruleId`)
    - Collapse keyboard-check Findings that duplicate an equivalent axe Finding on the same element
    - _Requirements: 3.7, 4.3, 4.4, 4.5, 4.6, 4.7, 12.4_
  - [x] 10.2 Write property test for dedupe idempotence
    - **Property 4: Dedupe is idempotent**
    - **Validates: Requirements 4.6, 13.5**
  - [ ]* 10.3 Write property test for duplicate collapse
    - **Property 12: Duplicate rule-ID-and-target findings collapse to one**
    - **Validates: Requirements 4.3, 4.4**
  - [ ]* 10.4 Write property test for stable IDs and order
    - **Property 13: Finding IDs and ordering are stable across repeated scans**
    - **Validates: Requirements 4.5, 4.7**
  - [ ]* 10.5 Write property test for axe failure
    - **Property 9: Axe failure never yields a success result**
    - **Validates: Requirements 3.7**
  - [x] 10.6 Write unit tests for analyze
    - Axe and keyboard duplicate on one `data-pd-id` yields one Finding; ID format stable; ordering follows numeric `data-pd-id`; a failing audit frame (mocked) returns `status: "error"`, the error cause, AND the keyboard and dark-pattern findings in `partialFindings`, with no axe-derived finding among them
    - _Requirements: 3.7, 4.3, 4.5, 4.7_

- [x] 11. Requirements exporter
  - [x] 11.1 Implement `src/engine/ears.ts`
    - `exportMarkdown(findings: readonly Finding[], options: ExportOptions)` takes plain Findings (callers pass `located.map((l) => l.finding)`); `options` carries the document name. Also `fenceFor`, `escapeMarkdown`; document name, total and per-category counts, one EARS-style requirement per distinct `ruleId` with affected-element count and rule reference, fenced evidence, review-request wording with the exact disclaimer for Mimic rules, limitations note, no timestamps, empty-findings text
    - _Requirements: 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9, 9.10, 9.11_
  - [x] 11.2 Write property test for export determinism
    - **Property 3: Export is deterministic with one requirement per distinct rule ID**
    - **Validates: Requirements 9.4, 9.9, 9.10, 13.4**
  - [ ]* 11.3 Write property test for fence and escaping
    - **Property 17: Export fence length and escaping are safe for any evidence**
    - **Validates: Requirements 9.5, 9.6**
  - [ ]* 11.4 Write property test for the Mimic disclaimer
    - **Property 18: Mimic-derived export requirements always carry the review disclaimer**
    - **Validates: Requirements 9.7**
  - [x]* 11.5 Write unit tests for the exporter
    - Empty-findings output states no automated findings and keeps the limitations note; counts per category; no timestamp
    - _Requirements: 9.3, 9.8, 9.11_

- [x] 12. Checkpoint - Engine complete
  - Ensure all tests pass, ask the user if questions arise.

- [x] 13. Samples
  - [x] 13.1 Write the three fictional sample HTML files in `src/samples/`
    - `grimmart-checkout.html`, `moonlit-signup.html`, `lantern-books.html` plus an `index.ts` exporting them (default Grimmart Checkout); contents per Requirements 1.9 to 1.11; no scripts, no real brands, self-contained CSS only
    - ACCEPTANCE RULE: every built-in sample must complete a real axe audit without an `AuditError`, verified in headless Chrome and Edge over the DevTools protocol (not Playwright) by running the production path (`prepareDocument`, a live srcdoc preview, `runAxeInAuditFrame`/`analyze`) per sample and per browser. Record browser versions and the rule IDs found per sample. If the check cannot be run, record it as "not run", never as passed
    - Samples must not contain form controls whose `name` or `id` equals a DOM method that axe calls (such as `getAttribute`)
    - Grimmart Checkout must still produce the intended accessibility findings (`image-alt`, `label`, `color-contrast`, `button-name` where applicable) and the three dark-pattern findings
    - _Requirements: 1.1, 1.8, 1.9, 1.10, 1.11_
  - [x] 13.2 Write unit tests for samples
    - Exactly three samples; no `script` elements; Grimmart yields at least one Finding per heuristic; Lantern yields zero dark-pattern Findings and zero keyboard-check Findings; Moonlit has a positive `tabindex`
    - Test the acceptance rule from 13.1 as far as jsdom allows: no sample has a form control whose `name` or `id` equals a DOM method axe calls (such as `getAttribute`), and Grimmart's expected axe rule IDs and three dark-pattern findings are present in the recorded results. The real-browser audit per sample and browser is run and recorded in task 20; if not run, it is recorded as "not run"
    - The per-sample real-browser audit was already run in task 13 (headless Chrome 158 and Edge 159, `scripts/axeIframeSpike/samplesProbe.js` with `cdpRun.mjs`); task 20.1 repeats it on the final build.
    - _Requirements: 1.8, 5.9, 5.10, 1.10, 1.11_

- [x] 14. UI shell, sample selection, and paste dialog
  - [x] 14.1 Build the app shell
    - `src/ui/App.tsx` and `main.tsx` wiring; `header`, `main`, `footer` landmarks; heading hierarchy; two-column layout at 900 px and wider with visible divider, stacked below; footer with offline/privacy note, axe-core (MPL-2.0) and DOMPurify credits, and "Automated checks are not a full audit."
    - Initial state selects Grimmart Checkout and shows an instruction of at most two sentences about Spirit Vision
    - _Requirements: 1.2, 11.1, 11.9, 11.10, 11.11, 12.5_
  - [x] 14.2 Build `InputPanel` and `PasteDialog`
    - Sample selector with three options; selecting clears previous Findings; Paste HTML dialog with labeled text area, submit, cancel; submitted text goes through `prepareDocument` and the App keeps the stamped HTML; focus moves in, Tab trapped, Escape closes and returns focus to the trigger; validation messages for empty and over-200 KB input that keep the previous document; sanitizer errors shown with retry
    - _Requirements: 1.1, 1.3, 1.4, 1.5, 1.6, 1.7, 2.13, 2.19, 11.2, 11.3, 11.4_
  - [x] 14.3 Build `SpiritVisionSwitch`
    - `role="switch"`, accessible name, visible "Spirit Vision: On" or "Spirit Vision: Off" text, Space and Enter operable, wired into the header and App state
    - _Requirements: 6.1, 6.2, 11.2_
  - [x] 14.4 Write UI tests for the shell
    - Sample selection changes the document; paste dialog opens, validates, closes on Escape, restores focus; switch toggles by keyboard and its label matches state; landmarks and footer text present
    - _Requirements: 1.1, 1.3, 1.4, 1.6, 1.7, 6.1, 6.2, 11.1, 11.3, 11.4, 11.11_

- [x] 15. Sandboxed preview
  - [x] 15.1 Implement preview document builder
    - `src/ui/previewDocument.ts`: `SANDBOX_VALUE` whose only token is `allow-same-origin` (no scripts, forms, popups, or top navigation) and `buildSrcdoc` injecting the CSP meta (`default-src 'none'`, inline styles, `data:` images) into the stamped HTML. The visible preview is unchanged by the Audit_Frame design
    - _Requirements: 2.8, 2.9, 2.10, 2.11_
  - [x] 15.2 Build `PreviewFrame`
    - `iframe` with `srcdoc` and sandbox; label "Sanitized static preview: scripts and live behavior do not run"; load detection with timeout; frame-load failure shows an error with retry and no Findings; exposes the frame document and its current width to the App; no network requests, no `localStorage` for user HTML
    - The Audit_Frame is not owned by this component. The audit pipeline (task 17.4) creates it per scan through `runAxeInAuditFrame` and removes it after every scan
    - _Requirements: 2.8, 2.12, 2.14, 12.1, 12.2, 12.4, 12.8_
  - [x] 15.3 Write unit tests for the preview
    - Preview sandbox string is exactly `allow-same-origin` and omits `allow-scripts`, `allow-forms`, `allow-popups`, `allow-top-navigation`
    - Audit frame sandbox string (from `AUDIT_SANDBOX`) is exactly `allow-scripts` and omits `allow-same-origin`; neither frame ever pairs `allow-scripts` with `allow-same-origin`
    - Preview srcdoc contains the CSP; label text present; load failure shows retry and no Findings
    - _Requirements: 2.9, 2.10, 2.11, 2.12, 2.14, 2.15_

- [x] 16. Overlay and data-pd-id mapping
  - [x] 16.1 Implement `src/engine/overlay.ts`
    - `clearOverlay`, `applyOverlay`, `selectFinding` as in the design. Elements are located by `doc.querySelector('[data-pd-id="<stampedId>"]')`, never by the axe `selector`; an unresolved ID is reported as a mapping error, not dropped
    - `data-phantom-category` and `data-phantom-index` on targets, exactly one scoped `<style>`, distinct outline style or shape plus text label per category (not color alone), `pointer-events: none` on decoration, single `data-phantom-selected`
    - Set and remove `data-phantom-category`, `data-phantom-index`, and `data-phantom-selected` with `Element.prototype.setAttribute.call` and `Element.prototype.removeAttribute.call`; locate elements with document-level `querySelector` on the preview document; never call methods or read named properties directly on pasted elements
    - `previewHandle` in App is currently discarded (`const [, setPreviewHandle]`); name it when consuming it.
    - _Requirements: 4.9, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 7.2, 7.3, 13.10_
  - [x] 16.2 Write unit tests for the overlay
    - Repeated `applyOverlay` leaves one `<style>` and no stale attributes; `clearOverlay` removes all `data-phantom-*` but keeps `data-pd-id`; selection moves between elements; style contains `pointer-events: none` and a text label for each category; an unresolved `data-pd-id` is reported
    - Run `applyOverlay`, `clearOverlay`, and `selectFinding` on a document containing a form whose controls are named `getAttribute`, `setAttribute`, `removeAttribute`, `hasAttribute`, `querySelectorAll`, `matches`, `children`, and `attributes`; assert no throw and that `data-phantom-*` attributes are applied and removed correctly. jsdom does not implement named-property clobbering, so this is a regression test only and not proof of protection
    - _Requirements: 4.9, 6.4, 6.5, 6.6, 6.7, 6.9, 7.3_
  - [x] 16.3 Capture recorded axe result fixtures for the three samples
    - Use the DevTools-protocol runner (`scripts/axeIframeSpike/cdpRun.mjs` or a successor under `scripts/`) in headless Chrome and Edge to run the real Audit_Frame document for each sample, built from the same stamped HTML that `prepareDocument` produces, and save the raw per-node results as JSON fixtures under `tests/fixtures/`
    - Record the browser version and capture date in each fixture. Never write or fake fixture content by hand. If no browser is available, record the fixtures as "not captured" and do not proceed to 16.4 as if they existed
    - _Requirements: 13.10, 13.11_
  - [x] 16.4 Write mapping test against the recorded fixtures
    - For each of the three samples, every `stampedId` in the recorded axe result resolves to exactly one element in the stamped preview document (`document.querySelectorAll('[data-pd-id="..."]').length === 1`), and `applyOverlay` places a `data-phantom-index` on that element
    - State in the test file header that the fixtures were captured through the DevTools-protocol runner, not Playwright
    - _Requirements: 13.10_

- [x] 17. Findings ledger, cards, meter, and audit wiring
  - [x] 17.1 Build `FindingCard`
    - Category name with distinct icon, severity text, evidence and `htmlSnippet` rendered as text, plain-language impact, "Copy suggested fix" button that copies static text and confirms in text; no dismiss, auto-fix, or undo controls
    - _Requirements: 7.4, 7.5, 7.6, 7.14, 11.8_
  - [x] 17.2 Build `MeterDisplay`
    - The visible name is "Haunt Meter", with the value shown as text such as "42 of 100". It is a weighted count of findings only, never labeled an accessibility score, risk rating, or compliance rating
    - Tooltip with EXACTLY this text: "A weighted count of findings. Not an accessibility score, and not a compliance or risk rating." It opens on hover and on keyboard focus (a focusable "What is this?" info button, or the meter itself), the trigger has `aria-describedby` pointing at the tooltip text, Escape dismisses it, and the text is available to assistive technology
    - The word "score" (any case) must not appear in any visible UI text of the meter, including the label, value text, `aria-label`, and `aria-valuetext`. The one allowed place is inside the exact tooltip sentence above, which is shown only on hover or focus. The internal function name `meterScore` and the test names are not visible UI text and stay unchanged
    - Component test: render the meter; assert the exact tooltip text appears on hover and on keyboard focus and is linked by `aria-describedby`; assert no element in the visible rendered text outside the tooltip contains "score" (case-insensitive); assert the meter is hidden while the axe scan failed
    - _Requirements: 8.4, 8.5_
  - [x] 17.3 Build `FindingsLedger`
    - Numbered items matching `data-phantom-index`; labeled keyboard-operable category and severity filters; shown and total counts; no-match message with clear-filters control; loading, error (retry only for `timeout`, `frame-error`, or a rejected `analyze`; none for `axe-error`), spirit-off prompt, and no-findings state as a two-line state ("Automated checks found nothing here. Manual review is still needed." followed by the muted line "No automated findings detected in this scan. This is not proof of accessibility.", plus the human-judgment note)
    - On an `AuditResult` error, the ledger shows a plain notice that the axe scan could not run (the `AuditError` message) together with `partialFindings` and the limitations note, and hides the meter while the scan failed. The retry action is shown only when the `AuditError` cause is `timeout` or `frame-error`, or when `analyze` itself rejected. For cause `axe-error` no retry action is shown and the notice keeps the existing message (other checks still ran; retrying will probably give the same result; simplifying the markup may help)
    - _Requirements: 6.11, 7.1, 7.8, 7.9, 7.10, 7.11, 7.12, 7.13, 12.5, 12.7_
  - [x] 17.4 Wire the audit pipeline into the App
    - Spirit Vision on: loading state, `analyze(previewDoc, stampedHtml, previewWidthPx)`, which creates the Audit_Frame for the scan and removes it afterwards; `applyOverlay`; ledger and meter update. Off: `clearOverlay` and hide Findings. Repeated scans clear first. Selecting a card calls `selectFinding` and `scrollIntoView` on the target. Analyzer, audit-frame, and frame-load errors surface as recoverable errors with retry where retry can help
    - Once the UI imports the audit adapter, re-run the dist checks: axe is in the single main JS bundle via ?raw, no extra chunks, and grep dist for http:// and https:// and explain every hit.
    - _Requirements: 2.22, 2.23, 6.3, 6.4, 6.9, 7.2, 7.3, 7.11, 7.12, 12.4_
  - [x] 17.5 Write UI tests for the ledger and audit flow
    - Switch on exposes numbered Findings and off hides them (with `analyze` stubbed); selection calls `scrollIntoView` (mocked) and sets `data-phantom-selected`; filters narrow the list with counts; `htmlSnippet` containing markup renders as text; copy button copies and confirms; loading, error, and no-findings states render; on an error result the notice with the `AuditError` message, the partial findings, the limitations note, and, for `timeout` or `frame-error`, a retry action show and the meter is hidden; retry is shown for `timeout` and `frame-error` and absent for `axe-error`, each tested; no dismiss, auto-fix, or undo control exists
    - _Requirements: 6.3, 6.11, 7.1, 7.2, 7.5, 7.6, 7.8, 7.9, 7.10, 7.11, 7.12, 7.13, 7.14_

- [x] 18. Export button
  - [x] 18.1 Add the "Export Kiro requirements" button
    - Calls `exportMarkdown` with the current Findings and document name, downloads `phantomdom-requirements.md` through a Blob URL created locally
    - _Requirements: 9.1, 9.2, 12.1_
  - [x] 18.2 Write UI test for the export action
    - Activating the button produces a download named `phantomdom-requirements.md` with the exporter's text (mock `URL.createObjectURL` and anchor click)
    - _Requirements: 9.1, 9.2_

- [x] 19. Checkpoint - UI complete
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 20. Headless browser check: cross-realm and end-to-end audit
  - [ ] 20.1 Update the DevTools-protocol runner to exercise the production path
    - Update `scripts/axeIframeSpike/cdpRun.mjs` (or add a successor under `scripts/`) so it loads the built app or the production `buildAuditSrcdoc` output and runs, in headless Chrome and headless Edge over the DevTools protocol (not Playwright): the cross-realm check (axe against `iframe.contentDocument` from the parent audits the parent, shown as the control), and the end-to-end Audit_Frame scan for each sample
    - Assert, per browser: expected rules reported (for example `image-alt`, `label`, `color-contrast`), 0 nodes located in the parent page, every returned `data-pd-id` resolves in the preview, the Audit_Frame is removed after the scan
    - Also add a live srcdoc iframe clobbering check in headless Chrome and Edge over the DevTools protocol (not Playwright), reusing `scripts/axeIframeSpike/clobberProbe.html` and `clobberProbe.js` (extend them or add a successor next to them; do not delete them). It loads pasted HTML into a LIVE `iframe.srcdoc` preview (`sandbox="allow-same-origin"`, no scripts, after `prepareDocument`) and covers: `<img name="querySelectorAll">`, `<form name="body">`, `<div id="getComputedStyle">`, and a shadowing form (controls named `getAttribute`, `hasAttribute`, `querySelectorAll`, `matches`, `children`, `attributes`). It runs the REAL engine checks (`runKeyboardChecks`, `runDarkPatternChecks`, `applyOverlay`) against the live preview document and reports pass or fail per case per browser, with browser versions
    - Add a CSP-enforcement probe, in headless Chrome and Edge over the DevTools protocol (not Playwright). In the AUDIT FRAME, deliberately SKIP the sanitizer (use `stampIds` only) and include (a) a `<script>` WITHOUT the nonce that calls `parent.postMessage("PWNED","*")`, and (b) an inline handler that does the same, for example `<img src="x" onerror="parent.postMessage('PWNED','*')">` and a `<button onclick=...>` that the probe clicks (or another element that fires its handler automatically). The parent page listens on `window` for any message (any source) whose data equals the string "PWNED", and the probe reports per browser whether it arrived. If CSP is enforced it must NOT arrive; "arrived" is a failure. Record the result per browser with versions; if the probe cannot be run, record "not run", never passed. The earlier bypass case in `scripts/axeIframeSpike/adapterProbe.js` used a forged message with a wrong nonce, which the parent ignores anyway, so it does not prove CSP enforcement
    - Existing evidence for the audit-frame browser check (task 7) is `scripts/axeIframeSpike/adapterProbe.html`, `scripts/axeIframeSpike/adapterProbe.js`, and the fixed `scripts/axeIframeSpike/cdpRun.mjs` (kills the browser tree by PID, discovers the real browser PID over CDP because Edge's launcher exits, prints the browser version, exits with code 2 if the page never reports done). Reuse or extend these; do not rewrite from scratch
    - Exit non-zero if a browser is missing or an assertion fails; print browser versions
    - Per-sample real-browser audit on the final build: run analyze() in the real hidden audit frame (headless Chrome and Edge, reusing adapterProbe and cdpRun.mjs) on all three samples. Each must complete without AuditError. Grimmart must show its expected findings. Lantern must show zero findings. If axe flags Lantern, fix the sample markup; never filter rules. Record 'not run' if no browser is available.
    - _Requirements: 4.9, 13.10, 13.11, 2.15, 2.20, 2.22_
  - [ ] 20.2 Run the browser check and record results
    - Also record the live srcdoc clobbering check results per case per browser. If that check could not be run, record it as "not run", never as passed
    - Also record the CSP-enforcement probe result per browser with versions ("arrived" is a failure; "not run" if it could not be run)
    - Cite `scripts/axeIframeSpike/adapterProbe.html`, `adapterProbe.js`, and `cdpRun.mjs` as the evidence used, and show after each run that no process with `spike-profile-` in its command line remains
    - Run it in headless Chrome and Edge and record browser versions and per-sample results for `docs/KIRO_USAGE.md` and README. State plainly that it is headless Chrome and Edge over the DevTools protocol, not Playwright, and was not run in the user's own browser window
    - List what was not checked: other browsers, pasted documents with unusual structure, layout differences between the Audit_Frame and the preview after resize, overlay behavior after scroll, resize, and repeated scans, click-to-highlight, keyboard-only demo path, reduced motion
    - If a browser is unavailable or the check fails, record "not run" or the exact failure and do not claim a pass
    - _Requirements: 13.11, 14.9_

- [ ] 21. Self-audit
  - [ ] 21.1 Write a self-audit script `scripts/selfAudit.mjs`
    - Runs only if Playwright is installed; otherwise exits with a clear "not run" message and non-claiming output
    - Runs axe against PhantomDOM's own UI and against the real iframe document with Spirit Vision on; prints serious and critical results
    - _Requirements: 11.12, 11.14_
  - [ ] 21.2 Run the self-audit and record results
    - Fix serious or critical issues in PhantomDOM's UI, or record them as open issues
    - Record results and the checks not performed (overlay after scroll, resize, and repeated scans; click-to-highlight; keyboard-only demo path; reduced motion) in the notes for README and `docs/KIRO_USAGE.md`; if Playwright is missing, record "not run"
    - _Requirements: 11.12, 11.13, 11.14_

- [ ] 22. Documentation
  - [x] 22.1 Write `README.md`
    - One-line pitch, screenshot placeholders, problem and checks, install/run/test/build commands, architecture and data flow including the isolated preview and the hidden Audit_Frame, limitations, axe-core and DOMPurify credits and licenses, project license, "Built with Kiro" section linking `.kiro/` and `docs/KIRO_USAGE.md`, and a list of unverified items
    - Known limitations: (1) a pasted form whose controls are named (by `name` or `id`) like DOM methods such as `getAttribute` makes axe throw inside the audit frame; the scan ends as an axe-error notice, the keyboard and dark-pattern checks still run, retrying will probably not help, simplify the markup; verified in headless Chrome 158 and Edge 159 only. (2) Sanitizer behaviors: the sanitized document always starts with a doctype, `<meta charset>` is dropped, a disallowed `<a href>` becomes `#`, DOMPurify removes forms whose controls shadow `attributes`, `removeAttribute`, or similar members entirely, and elements inside `<template>` are not stamped
    - Also: (a) in real browsers (headless Chrome 158 and Edge 159) DOMPurify removes a whole form, including its controls, when a control is named `attributes`, `removeAttribute`, or similar members its clobbering check tests, while jsdom keeps the form; (b) common colliding names (`submit`, `action`, `method`, `target`, `elements`, `length`, `reset`, `children`, `name`, `id`, `title`) used as `name` or `id` on a form control did not break axe in headless Chrome 158 and Edge 159, with and without the sanitizer; only names axe itself calls (for example `getAttribute`) do, and other method names were not individually tested
    - _Requirements: 14.6, 12.6, 12.8_
  - [ ] 22.2 Write `docs/KIRO_USAGE.md`
    - Only Kiro features actually used; hook status per task 4; test and build results as actually run; browser check results per task 20.2; self-audit results per task 21.2; a "PBT counterexamples" section (state "none found" only if true)
    - _Requirements: 13.7, 14.3, 14.4, 14.5_
  - [x] 22.3 Write up the axe-in-iframe spike findings
    - Update `scripts/axeIframeSpike/README.md` with the findings
    - Add a section to `docs/KIRO_USAGE.md` (after 22.2 has created it) logging the full finding: the cross-realm cause, which is axe-core's `_isContextProp` doing `instanceof window.Node` so a Document from another realm fails the check and axe falls back to the global (parent) document, and `axe.run(doc, {elementRef:true})` throws `TypeError: axe.run arguments are invalid`; option 2 evidence, which is `EvalError` under CSP `default-src 'none'`, script injection blocked by the no-scripts sandbox, and timers stalling without `allow-scripts` so `axe.run` hangs; option 3 success in headless Chrome 158 and Edge 159 (`image-alt`, `label`, `color-contrast`, control `button-name`, 0 nodes located in the parent page)
    - State what was not verified: the user's own browser window, Playwright, other browsers, and documents other than the one spike sample
    - _Requirements: 14.10, 14.11_

- [ ] 23. Deployment configuration (only if the chosen static host needs it)
  - Set Vite `base` and any host file (for example a redirect or headers file) only if required; otherwise record "no config needed" in README
  - _Requirements: 14.7_

- [ ] 24. Optional: floating badges (last, only if time remains)
  - [ ]* 24.1 Add floating numbered badges over Findings
    - Read `data-phantom-index` from the iframe, position from element and frame rectangles, update on scroll and resize, `pointer-events: none`
    - _Requirements: 6.10_

- [ ] 25. Final checkpoint - Run tests and build, report honestly
  - Run `npm test` and `npm run build`; report each as passing only if it exited with code 0
  - List every unverified item in README and the completion summary, ask the user if questions arise.
  - _Requirements: 14.8, 14.9_

## Notes

- Tasks marked with `*` are optional and can be skipped for faster MVP
- Property tests P1 to P5 (design Properties 1 to 5) are required; Properties 6 to 19 are optional
- The axe-in-iframe spike (tasks 2.1 and 2.2) is required. Its evidence comes from headless Chrome 158 and Edge 159 over the DevTools protocol (`scripts/axeIframeSpike/cdpRun.mjs`), not Playwright, and was not verified in the user's own browser window
- Task 4 (the Kiro hook) is a manual step in Kiro's UI and is logged as verified only if the hook was observed to fire. The browser portions of tasks 16.3, 20, and 21 need a real browser and are not claimed unless actually run
- Each task references requirement numbers in `requirements.md`

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.3"] },
    { "id": 2, "tasks": ["2.1"] },
    { "id": 3, "tasks": ["2.2"] },
    { "id": 4, "tasks": ["2.3"] },
    { "id": 5, "tasks": ["3.1", "3.4", "3.6"] },
    { "id": 6, "tasks": ["3.2", "3.3", "3.5", "3.7", "3.8", "3.9", "3.10"] },
    { "id": 7, "tasks": ["4"] },
    { "id": 8, "tasks": ["5"] },
    { "id": 9, "tasks": ["6.1"] },
    { "id": 10, "tasks": ["6.2", "7.1", "8.1", "9.1", "11.1"] },
    { "id": 11, "tasks": ["7.2", "8.2", "8.4", "9.2", "9.5", "11.2", "11.5"] },
    { "id": 12, "tasks": ["7.3", "8.3", "8.5", "9.3", "9.6", "11.3"] },
    { "id": 13, "tasks": ["7.4", "7.7", "9.4", "10.1", "11.4"] },
    { "id": 14, "tasks": ["7.5", "7.8", "10.2", "10.6"] },
    { "id": 15, "tasks": ["7.6", "10.3"] },
    { "id": 16, "tasks": ["10.4"] },
    { "id": 17, "tasks": ["10.5"] },
    { "id": 18, "tasks": ["12"] },
    { "id": 19, "tasks": ["13.1", "14.1", "15.1", "16.1"] },
    { "id": 20, "tasks": ["13.2", "14.2", "16.2", "17.1", "17.2"] },
    { "id": 21, "tasks": ["14.3", "16.3", "17.3"] },
    { "id": 22, "tasks": ["15.2", "16.4"] },
    { "id": 23, "tasks": ["14.4", "15.3", "17.4"] },
    { "id": 24, "tasks": ["17.5", "18.1"] },
    { "id": 25, "tasks": ["18.2"] },
    { "id": 26, "tasks": ["19"] },
    { "id": 27, "tasks": ["20.1"] },
    { "id": 28, "tasks": ["20.2"] },
    { "id": 29, "tasks": ["21.1"] },
    { "id": 30, "tasks": ["21.2"] },
    { "id": 31, "tasks": ["22.1", "22.2", "23"] },
    { "id": 32, "tasks": ["22.3", "24.1"] },
    { "id": 33, "tasks": ["25"] }
  ]
}
```
