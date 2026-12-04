# Requirements Document

## Introduction

PhantomDOM-lite is a local-first, static web application that makes accessibility issues and possible dark-pattern signals in a small HTML page visible. A user opens one of three fictional built-in samples or pastes HTML, turns on Spirit Vision, and sees outlined elements in a sanitized static preview. A numbered findings list explains each finding in plain language, offers a copy-only suggested fix, and supports export of a deterministic Kiro-ready requirements file.

The application runs without a backend, login, LLM, or network request after load. Automated checks cannot establish full accessibility, so the application states its limits in the interface and in the export.

## Glossary

- **PhantomDOM**: The complete static web application described in this document.
- **Input_Panel**: The part of PhantomDOM that provides the sample selector and the Paste HTML dialog.
- **Sample**: One of three fictional, script-free HTML documents: Grimmart Checkout (default), Moonlit Signup, Lantern Books.
- **Sanitizer**: The module (`src/engine/sanitize.ts`) that applies DOMPurify and then a defensive removal pass.
- **Sanitized_Static_Preview**: The sandboxed iframe, rendered through `srcdoc`, that shows sanitized HTML with scripts and live behavior not executed.
- **Analyzer**: The module (`src/engine/analyze.ts`) that runs all checks, deduplicates findings, and returns an audit result.
- **Axe_Adapter**: The module (`src/engine/axeAdapter.ts`) that runs axe-core in the Audit_Frame and returns normalized results keyed by Stamped_ID.
- **Audit_Frame**: A hidden, off-screen iframe, created per scan, used only to run axe-core, with `sandbox="allow-scripts"` and never `allow-same-origin`.
- **Stamped_ID**: A deterministic `data-pd-id` attribute assigned to every element of the sanitized HTML after sanitization, in document order.
- **Keyboard_Checker**: The module (`src/engine/keyboardChecks.ts`) that runs deterministic keyboard checks beyond axe-core.
- **Dark_Pattern_Checker**: The module (`src/engine/darkPatternChecks.ts`) that runs the three dark-pattern heuristics.
- **Finding**: A record with the fields `id`, `ruleId`, `category`, `severity`, `suspected`, `title`, `explanation`, `evidence`, `selector`, `htmlSnippet`, and `suggestedFix`.
- **Poltergeist**: The Finding category for axe-core findings that are not keyboard or focus related.
- **Banshee**: The Finding category for keyboard and focus related findings.
- **Mimic**: The Finding category for heuristic dark-pattern results.
- **Spirit Vision**: The mode, controlled by a switch, in which PhantomDOM runs the audit and outlines Findings in the Sanitized_Static_Preview.
- **Overlay**: The `data-phantom-*` attributes and scoped `<style>` element injected into the Sanitized_Static_Preview document.
- **Findings_Ledger**: The numbered list of Findings in the parent application, with filters and Finding cards.
- **Meter**: An illustrative integer from 0 to 100 derived from the count and severity of Findings.
- **Exporter**: The module (`src/engine/ears.ts`) that produces `phantomdom-requirements.md`.
- **Contrast_Module**: The module (`src/engine/contrast.ts`) that computes WCAG relative luminance and contrast ratio.
- **Fix_Library**: The module (`src/engine/fixes.ts`) containing static suggested-fix text.
- **Design_Tokens**: The CSS variables in `src/styles/` for colors, focus, and typography.
- **KIRO_USAGE_Log**: The file `docs/KIRO_USAGE.md`.

## Requirements

### Requirement 1: Input and Samples

**User Story:** As a developer, designer, or student, I want to open a sample or paste HTML, so that I can inspect a page immediately.

#### Acceptance Criteria

1. THE Input_Panel SHALL offer exactly three Samples: Grimmart Checkout, Moonlit Signup, and Lantern Books.
2. WHEN PhantomDOM loads, THE Input_Panel SHALL select Grimmart Checkout and display it in the Sanitized_Static_Preview together with an instruction of no more than two sentences that explains how to turn on Spirit Vision.
3. WHEN the user selects a Sample, THE PhantomDOM SHALL display that Sample in the Sanitized_Static_Preview and clear Findings from the previous document.
4. THE Input_Panel SHALL provide a Paste HTML control that opens a dialog containing a labeled text area, a submit button, and a cancel button.
5. WHEN the user submits pasted HTML, THE PhantomDOM SHALL pass the text to the Sanitizer and display the sanitized result in the Sanitized_Static_Preview.
6. IF the submitted HTML is empty or contains only whitespace, THEN THE Input_Panel SHALL display a message stating that no HTML was provided and keep the previous document displayed.
7. IF the submitted HTML exceeds 200 KB (204,800 bytes in UTF-8), THEN THE Input_Panel SHALL display a message stating the 200 KB limit and the size submitted, and keep the previous document displayed.
8. THE Samples SHALL use fictional brand names and contain no `script` elements.
9. THE Grimmart_Checkout Sample SHALL contain a pre-checked marketing opt-in checkbox, a timer-like offer message, a confirm-shaming decline link, one unlabeled input, and one low-contrast fee line.
10. THE Moonlit_Signup Sample SHALL contain a missing input label, an icon-only button without an accessible name, low-contrast text, an image without an `alt` attribute, and an element with a positive `tabindex`.
11. THE Lantern_Books Sample SHALL contain semantic headings, labeled inputs, named controls, adequate text contrast, no positive `tabindex`, and none of the cues that trigger the Dark_Pattern_Checker.

### Requirement 2: Sanitization and Sandboxed Preview

**User Story:** As a user pasting untrusted HTML, I want the preview to be isolated, so that pasted content cannot run code or contact the network.

#### Acceptance Criteria

1. WHEN HTML is submitted, THE Sanitizer SHALL process it with DOMPurify first and then with a defensive pass.
2. THE Sanitizer SHALL remove `script` elements, event-handler attributes (names beginning with `on`), `base` elements, `iframe`, `object`, `embed`, and plugin elements, `meta` elements with an `http-equiv` attribute, and `nonce` attributes.
3. THE Sanitizer SHALL remove or neutralize URL attribute values that use the `javascript:`, `data:` (except raster image `data:image/png|jpeg|gif|webp`), or `vbscript:` schemes.
4. THE Sanitizer SHALL remove `target`, `formaction`, and `formtarget` attributes and neutralize the `action` attribute of `form` elements.
5. THE Sanitizer SHALL remove external URLs (`http:`, `https:`, and protocol-relative `//`) from `src`, `href`, `srcset`, `poster`, and `action` attributes that load resources.
6. THE Sanitizer SHALL remove CSS `@import` rules and `url(...)` references to external locations from `style` elements and `style` attributes.
7. THE Sanitizer SHALL return the sanitized HTML string without modifying its input.
8. THE Sanitized_Static_Preview SHALL render sanitized HTML through `iframe.srcdoc`.
9. THE Sanitized_Static_Preview SHALL set a `sandbox` attribute whose only token is `allow-same-origin`, omitting `allow-scripts`, `allow-forms`, `allow-popups`, and `allow-top-navigation`.
10. THE PhantomDOM SHALL omit `allow-scripts` from the `sandbox` attribute of every iframe it creates whenever `allow-same-origin` is present in that attribute.
11. THE Sanitized_Static_Preview SHALL include a Content-Security-Policy `meta` element in the document head that sets `default-src 'none'` and allows only inline styles and `data:` images.
12. THE PhantomDOM SHALL display the label "Sanitized static preview: scripts and live behavior do not run" adjacent to the Sanitized_Static_Preview.
13. IF the Sanitizer throws an error, THEN THE PhantomDOM SHALL display an error message with a retry action and keep the previous document displayed.
14. IF the Sanitized_Static_Preview fails to load, THEN THE PhantomDOM SHALL display an error message with a retry action and SHALL NOT display Findings for that load.
15. WHEN a scan starts, THE PhantomDOM SHALL create an Audit_Frame that uses `srcdoc` and a `sandbox` attribute whose only token is `allow-scripts`, and the `sandbox` attribute SHALL NOT include `allow-same-origin`, `allow-forms`, `allow-popups`, or `allow-top-navigation`.
16. THE Audit_Frame SHALL be positioned off-screen without `display: none` and SHALL have a width equal to the width of the Sanitized_Static_Preview.
17. THE Audit_Frame document SHALL include a Content-Security-Policy `meta` element that sets `default-src 'none'`, `style-src 'unsafe-inline'`, `img-src data:`, and a `script-src` limited to a per-scan nonce generated with `crypto.getRandomValues`.
18. THE PhantomDOM SHALL bundle the axe-core source as a raw string and load it into the Audit_Frame without any network request.
19. WHEN the Sanitizer completes, THE PhantomDOM SHALL assign a Stamped_ID to every element in document order, and the Sanitized_Static_Preview and the Audit_Frame SHALL receive the same stamped HTML.
20. WHEN axe-core completes in the Audit_Frame, THE Audit_Frame SHALL return through `postMessage`, for each violation node, the Stamped_ID, rule ID, impact, selector, and an HTML snippet.
21. THE PhantomDOM SHALL accept an Audit_Frame message only when `event.source` equals the Audit_Frame `contentWindow` and the message nonce equals the nonce of the current scan, and SHALL accept at most one result message per scan.
22. THE PhantomDOM SHALL end each scan after a timeout of 15 seconds and SHALL remove the Audit_Frame after every scan, including a scan that ends in error or timeout.
23. IF the Audit_Frame times out, returns a missing or invalid message, or reports an axe-core error, THEN THE Analyzer SHALL return a recoverable AuditError and SHALL NOT return a successful audit result.
24. WHEN HTML is submitted, THE Sanitizer SHALL remove every user-supplied `data-pd-id` attribute and every attribute whose name begins with `data-phantom-` (including `data-phantom-category`, `data-phantom-index`, and `data-phantom-selected`) during the defensive pass, before Stamped_IDs are assigned, and the stamping step SHALL then assign a Stamped_ID to every element, removing any remaining `data-pd-id` attribute before assignment.

### Requirement 3: Axe-core Findings and Category Mapping

**User Story:** As a QA tester, I want standard accessibility rule results mapped to clear categories, so that I can tell keyboard problems from other accessibility problems.

#### Acceptance Criteria

1. WHEN an audit starts, THE Axe_Adapter SHALL run axe-core in the Audit_Frame against the stamped sanitized document and SHALL NOT run axe-core against the `contentDocument` of the Sanitized_Static_Preview.
2. THE Axe_Adapter SHALL map each axe-core violation node to one Finding that preserves the axe rule ID as `ruleId`, the axe impact as `severity`, the axe help text in `explanation`, and the node target and failure summary in `selector` and `evidence`, and that resolves to its element in the Sanitized_Static_Preview through the Stamped_ID of the node, with `selector` kept for display.
3. WHEN the axe rule ID belongs to a defined keyboard and focus rule set, THE Axe_Adapter SHALL assign the category Banshee.
4. WHEN the axe rule ID does not belong to the keyboard and focus rule set, THE Axe_Adapter SHALL assign the category Poltergeist.
5. WHEN axe-core reports no impact value for a violation, THE Axe_Adapter SHALL assign the severity `minor`.
6. THE Axe_Adapter SHALL record the keyboard and focus rule set as a named constant that contains at least `tabindex`, `focus-order-semantics`, `scrollable-region-focusable`, `nested-interactive`, `frame-focusable-content`, and `accesskeys`.
7. IF axe-core throws an error, does not complete, or the Audit_Frame errors or times out, THEN THE Analyzer SHALL return an audit error result with a recoverable message and SHALL NOT return a successful audit result.

### Requirement 4: Keyboard Checks, Deduplication, and Stable IDs

**User Story:** As a keyboard user advocate, I want a few extra deterministic keyboard checks without duplicate reports, so that the findings list stays accurate.

#### Acceptance Criteria

1. WHEN an element has a `tabindex` attribute with an integer value greater than 0, THE Keyboard_Checker SHALL produce a Banshee Finding with `ruleId` `phantom-positive-tabindex`.
2. WHEN an element has `role="button"` or `role="link"`, is not a native `button`, `a[href]`, or `input` element, and is not keyboard focusable (no `tabindex` attribute with a value of 0 or greater), THE Keyboard_Checker SHALL produce a Banshee Finding with `ruleId` `phantom-role-not-focusable`.
3. WHEN the Keyboard_Checker would report the same target element that axe-core already reports under an equivalent rule, THE Analyzer SHALL keep only one Finding for that element.
4. THE Analyzer SHALL deduplicate Findings by the pair of `ruleId` and target element.
5. THE Analyzer SHALL derive each Finding `id` from `ruleId` and the target selector so that scanning the same document twice yields identical IDs in identical order.
6. WHEN the Analyzer deduplicates an already deduplicated list, THE Analyzer SHALL return a list equal to its input (idempotence).
7. THE Analyzer SHALL order Findings deterministically by document order of the target element, then by `ruleId`.
8. THE Keyboard_Checker and THE Dark_Pattern_Checker SHALL run in the parent against the Sanitized_Static_Preview document, SHALL identify nodes by `nodeType`, `tagName`, and `ownerDocument.defaultView.getComputedStyle`, SHALL NOT use `instanceof` against parent-realm constructors on iframe nodes, and SHALL key each Finding by the Stamped_ID of its target element.
9. THE Keyboard_Checker, THE Dark_Pattern_Checker, and THE Overlay injector SHALL, for every pasted element they touch in the Sanitized_Static_Preview document, call DOM methods through prototypes (for example `Element.prototype.getAttribute.call(el, ...)`, `Element.prototype.setAttribute.call(el, ...)`) or through document-level queries (for example `document.querySelector` and `document.querySelectorAll` called on the preview document, not on a pasted element), and SHALL NOT call methods or read named properties directly on those elements (for example `el.getAttribute(...)`, `form.querySelectorAll(...)`, `form.elements`, `form.action`, `form.attributes`), because the sanitizer keeps the `name` of form controls and a pasted control named like a DOM member can shadow that member on its form.

### Requirement 5: Dark-Pattern Heuristics

**User Story:** As a designer, I want possible deceptive-design signals flagged with cautious wording, so that I can review them without being told a page is malicious.

#### Acceptance Criteria

1. THE Dark_Pattern_Checker SHALL implement exactly three heuristics: pre-checked marketing opt-in, confirm-shaming decline, and urgency cue.
2. WHEN a checkbox has the `checked` attribute and its associated label text contains a marketing term (marketing, newsletter, offers, promotions, partner, or share with partners), THE Dark_Pattern_Checker SHALL produce a Mimic Finding with `ruleId` `phantom-prechecked-optin`.
3. WHEN the text of a link or button in a decline position contains a confirm-shaming phrase from a defined list (for example "No thanks, I don't like saving money"), THE Dark_Pattern_Checker SHALL produce a Mimic Finding with `ruleId` `phantom-confirm-shaming`.
4. WHEN element text matches a timer pattern (`\d{1,2}:\d{2}(:\d{2})?` adjacent to an urgency word such as "ends", "left", "expires", or "remaining") or the pattern "only N left" where N is an integer, THE Dark_Pattern_Checker SHALL produce a Mimic Finding with `ruleId` `phantom-urgency-cue`.
5. THE Dark_Pattern_Checker SHALL set `suspected` to true and `severity` to `suspected` on every Mimic Finding.
6. THE Dark_Pattern_Checker SHALL begin the `explanation` of every Mimic Finding with the text "Possible pattern: heuristic, verify manually."
7. THE Dark_Pattern_Checker SHALL quote the exact triggering text or attribute in the `evidence` of every Mimic Finding.
8. THE Dark_Pattern_Checker SHALL describe results without the phrase "fake countdown detected", without stating that a timer resets, and without statements about intent, legality, or misconduct.
9. WHEN the Grimmart Checkout Sample is analyzed, THE Dark_Pattern_Checker SHALL produce at least one Finding for each of the three heuristics.
10. WHEN the Lantern Books Sample is analyzed, THE Dark_Pattern_Checker SHALL produce zero Findings.
11. WHEN a checkbox is not pre-checked and its label mentions a marketing term, THE Dark_Pattern_Checker SHALL produce no `phantom-prechecked-optin` Finding.
12. WHEN a pre-checked checkbox has a label with no marketing term (for example "Remember my shipping address"), THE Dark_Pattern_Checker SHALL produce no `phantom-prechecked-optin` Finding.
13. WHEN text contains a time or number without an urgency word (for example "Store opens 9:00 to 17:00" or "3 items in cart"), THE Dark_Pattern_Checker SHALL produce no `phantom-urgency-cue` Finding.
14. WHEN a decline link contains neutral text (for example "No thanks" or "Skip"), THE Dark_Pattern_Checker SHALL produce no `phantom-confirm-shaming` Finding.

### Requirement 6: Spirit Vision Overlay

**User Story:** As a user, I want a switch that reveals findings directly on the page, so that I can see where problems are located.

#### Acceptance Criteria

1. THE PhantomDOM SHALL provide a Spirit Vision switch with `role="switch"`, an accessible name, and a visible text label that reads "Spirit Vision: On" or "Spirit Vision: Off" to match its state.
2. THE Spirit_Vision_Switch SHALL be operable with the Space and Enter keys.
3. WHEN the user turns Spirit Vision on, THE PhantomDOM SHALL display a loading state, run the audit, and then apply the Overlay.
4. WHEN the user turns Spirit Vision off, THE PhantomDOM SHALL remove all `data-phantom-*` attributes and the scoped `<style>` element from the Sanitized_Static_Preview document.
5. WHEN the Overlay is applied, THE PhantomDOM SHALL add a `data-phantom-category` attribute and a `data-phantom-index` attribute to each Finding target element in the Sanitized_Static_Preview document and inject one scoped `<style>` element that outlines those elements.
6. THE Overlay SHALL give each category a distinct outline style or marker shape and a visible text label (Poltergeist, Banshee, or Mimic) in addition to color.
7. THE Overlay SHALL set `pointer-events: none` on any added decoration and leave the underlying content scrollable and clickable.
8. WHEN the Sanitized_Static_Preview is scrolled or resized, THE Overlay SHALL remain attached to the correct elements, because the Overlay is part of the iframe document.
9. WHEN the user runs the audit repeatedly, THE PhantomDOM SHALL remove the previous Overlay before applying a new one so that the document contains exactly one scoped `<style>` element and no stale `data-phantom-*` attributes.
10. WHERE time remains after all other requirements are verified, THE PhantomDOM SHALL render floating numbered badges over Findings.
11. WHILE Spirit Vision is off, THE Findings_Ledger SHALL display a prompt to turn Spirit Vision on and SHALL NOT display Findings.

### Requirement 7: Findings Ledger and Finding Cards

**User Story:** As a developer, I want a numbered list with details and filters, so that I can understand and locate each finding.

#### Acceptance Criteria

1. WHEN an audit completes, THE Findings_Ledger SHALL display each Finding as a numbered item whose number equals its `data-phantom-index` in the Sanitized_Static_Preview.
2. WHEN the user selects a Finding, THE PhantomDOM SHALL call `scrollIntoView` on the target element in the Sanitized_Static_Preview and add a `data-phantom-selected` attribute to that element.
3. WHEN the user selects a different Finding, THE PhantomDOM SHALL remove `data-phantom-selected` from the previously selected element.
4. THE Finding card SHALL display the category name, severity, evidence, plain-language impact, and suggested fix of the Finding.
5. THE Finding card SHALL render `htmlSnippet` and `evidence` as text and SHALL NOT interpret them as HTML.
6. THE Finding card SHALL include a "Copy suggested fix" button that copies the static `suggestedFix` text to the clipboard and confirms the copy in text.
7. THE Fix_Library SHALL provide static text only and SHALL NOT generate alt text, label text, or other contextual content.
8. THE Findings_Ledger SHALL provide category filters (Poltergeist, Banshee, Mimic) and severity filters (critical, serious, moderate, minor, suspected) as labeled controls operable by keyboard.
9. WHEN the user changes a filter, THE Findings_Ledger SHALL show only matching Findings and display the count of shown and total Findings.
10. IF no Finding matches the active filters, THEN THE Findings_Ledger SHALL display a message that no Findings match the filters and a control that clears them.
11. WHILE an audit is running, THE Findings_Ledger SHALL display a loading state.
12. IF an audit fails, THEN THE Findings_Ledger SHALL display the error message, and SHALL display a retry action only WHEN the failure cause is `timeout` or `frame-error` or the analysis itself was rejected, and no retry action WHEN the failure cause is `axe-error`.
13. WHEN an audit completes with zero Findings, THE Findings_Ledger SHALL display "Automated checks found nothing here. Manual review is still needed." followed by the muted line "No automated findings detected in this scan. This is not proof of accessibility." and a note that automated checks miss issues requiring human judgment.
14. THE Findings_Ledger SHALL provide no dismiss control, no automatic fix control, and no undo control.

### Requirement 8: Illustrative Meter

**User Story:** As a user, I want a simple visual summary, so that I can see at a glance how many and how severe the findings are.

#### Acceptance Criteria

1. THE Meter SHALL produce an integer score from 0 to 100 inclusive for any list of Findings.
2. WHEN the list of Findings is empty, THE Meter SHALL produce a score of 0.
3. WHEN a Finding is added to a list, THE Meter SHALL produce a score greater than or equal to the score of the original list.
4. THE PhantomDOM SHALL label the Meter "Haunt Meter", SHALL show its value as text in the form "42 of 100", and SHALL show on hover and on keyboard focus the tooltip text "A weighted count of findings. Not an accessibility score, and not a compliance or risk rating.", and the word "score" SHALL appear in visible UI text only inside that tooltip sentence.
5. THE Meter SHALL expose its value and label to assistive technology as text.
6. THE Meter SHALL be calculated from observed Findings only.

### Requirement 9: Requirements Export

**User Story:** As a developer, I want to export findings as requirements, so that I can feed them into a Kiro spec.

#### Acceptance Criteria

1. THE PhantomDOM SHALL provide an "Export Kiro requirements" button.
2. WHEN the user activates the button, THE PhantomDOM SHALL download a file named `phantomdom-requirements.md` produced by the Exporter.
3. THE Exporter SHALL include the document name, the total Finding count, and the Finding count for each category.
4. THE Exporter SHALL emit exactly one EARS-style requirement for each distinct `ruleId`, stating the number of affected elements and the rule reference.
5. THE Exporter SHALL include evidence for each requirement in a fenced block whose fence is longer than any backtick run in the evidence.
6. THE Exporter SHALL escape Markdown control characters in text derived from the analyzed document.
7. WHERE a requirement derives from a Mimic Finding, THE Exporter SHALL word the requirement as a review request and include "Possible pattern: heuristic, verify manually."
8. THE Exporter SHALL include a limitations note stating that the report is not a full accessibility or legal compliance assessment and that automated checks miss issues requiring human judgment.
9. THE Exporter SHALL omit timestamps and other values that vary between runs.
10. WHEN the same set of Findings is exported twice, THE Exporter SHALL produce byte-identical output.
11. WHEN the list of Findings is empty, THE Exporter SHALL state that no automated findings were detected and include the limitations note.

### Requirement 10: Contrast Module and Design Tokens

**User Story:** As a user with low vision, I want interface text to meet contrast guidelines, so that the interface is readable.

#### Acceptance Criteria

1. THE Contrast_Module SHALL compute WCAG relative luminance for a hex color and the contrast ratio between two hex colors.
2. THE Design_Tokens SHALL define background `#09090B`, surfaces `#111114` and `#18181C`, border `#2A2A31`, main text `#F4F4F5`, muted text `#A1A1AA`, Poltergeist `#A78BFA`, Banshee `#22D3EE`, Mimic `#FB7185`, warning `#F59E0B`, success `#34D399`, and focus `#FDE047`.
3. THE Design_Tokens SHALL declare each foreground and background pair used for interface text in a list that a unit test reads.
4. WHEN the unit test runs, THE Contrast_Module SHALL show a contrast ratio of at least 4.5:1 for every declared text pair.
5. IF a declared pair has a ratio below 4.5:1, THEN THE unit test SHALL fail and name the pair and its ratio.

### Requirement 11: Self-Accessibility and Layout

**User Story:** As a keyboard or screen reader user, I want PhantomDOM itself to be accessible, so that I can use the tool.

#### Acceptance Criteria

1. THE PhantomDOM SHALL use semantic landmarks (`header`, `main`, `footer`) and a heading hierarchy without skipped levels.
2. THE PhantomDOM SHALL give every form control an accessible name.
3. WHEN a dialog opens, THE PhantomDOM SHALL move focus into the dialog and keep Tab focus inside it.
4. WHEN the user presses Escape in a dialog, THE PhantomDOM SHALL close the dialog and return focus to the control that opened it.
5. THE PhantomDOM SHALL show a visible focus indicator at least 3px wide in focus yellow on every focusable control.
6. WHILE the `prefers-reduced-motion: reduce` setting is active, THE PhantomDOM SHALL disable all animations and transitions.
7. THE PhantomDOM SHALL limit each animation to 400 ms or less.
8. THE PhantomDOM SHALL convey category and severity with text or shape in addition to color.
9. WHILE the viewport is 900 px wide or wider, THE PhantomDOM SHALL show the Sanitized_Static_Preview on the left and the Findings_Ledger on the right with a visible divider.
10. WHILE the viewport is narrower than 900 px, THE PhantomDOM SHALL stack the Sanitized_Static_Preview above the Findings_Ledger.
11. THE PhantomDOM SHALL display a footer with an offline and privacy note, credits for axe-core (MPL-2.0) and DOMPurify (Apache-2.0 or MPL-2.0 dual license), and the text "Automated checks are not a full audit."
12. WHEN the implementation is complete, THE team SHALL run axe-core against the PhantomDOM interface in a real browser, using Playwright only if it is installed, and record serious and critical results and the checks not performed in the KIRO_USAGE_Log and README.
13. IF a serious or critical result is found in the PhantomDOM interface, THEN THE team SHALL fix it or record it as an open issue in README.
14. IF Playwright is not installed, THEN THE team SHALL record that the browser self-audit was not run and SHALL NOT claim browser results.

### Requirement 12: Reliability, Privacy, and Truthful Messaging

**User Story:** As a privacy-conscious user, I want my HTML to stay on my device and the tool to be honest about its limits.

#### Acceptance Criteria

1. THE PhantomDOM SHALL send no network requests after the initial page load.
2. THE PhantomDOM SHALL NOT store user-submitted HTML in `localStorage`, `sessionStorage`, or cookies.
3. THE PhantomDOM SHALL NOT include analytics, remote fonts, remote assets, or secrets.
4. IF the sanitizer, frame load, or axe-core step fails, THEN THE PhantomDOM SHALL display a recoverable error and SHALL NOT display a successful result for that step.
5. THE PhantomDOM SHALL state in the interface that automated checks can miss issues requiring human judgment.
6. THE PhantomDOM SHALL NOT claim full WCAG conformance, legal compliance, or detection of every dark pattern.
7. THE PhantomDOM SHALL NOT phrase a zero-finding result as "the page is accessible."
8. THE PhantomDOM SHALL state that the preview is static and that scripts and live behavior are not tested.
9. THE Audit_Frame SHALL make no network requests, enforced by the Content-Security-Policy `default-src 'none'`.

### Requirement 13: Property-Based Testing

**User Story:** As a maintainer, I want core invariants checked by property tests, so that edge cases are found automatically.

#### Acceptance Criteria

1. THE test suite SHALL run property tests with fast-check using a fixed seed.
2. THE test suite SHALL verify P1: for any two valid colors, `contrastRatio(a, b)` equals `contrastRatio(b, a)`, lies in [1, 21], and equals 1 when `a` equals `b`.
3. THE test suite SHALL verify P2: for any list of Findings, the Meter score is an integer in [0, 100], is 0 for the empty list, and does not decrease when a Finding is added.
4. THE test suite SHALL verify P3: for any list of Findings, the Exporter output is identical across two calls and contains exactly one requirement for each distinct `ruleId`.
5. THE test suite SHALL verify P4: for any list of Findings, deduplicating twice equals deduplicating once.
6. THE test suite SHALL verify P5: for any generated HTML string, Sanitizer output contains no `script` elements, no attributes beginning with `on`, and no `javascript:` URLs.
7. IF a property test finds a counterexample, THEN THE team SHALL record it under the heading "PBT counterexamples" in the KIRO_USAGE_Log.
8. WHEN `npm test` runs, THE test suite SHALL run non-interactively with `vitest --run`.
9. WHEN pasted HTML contains `script` elements, scripts carrying a `nonce` attribute, or `meta` elements with `http-equiv`, THE test suite SHALL verify that the Sanitizer removes them before stamping, so that none reaches the Audit_Frame or the Sanitized_Static_Preview.
10. THE test suite SHALL verify that every Stamped_ID returned from an audit resolves to exactly one element in the Sanitized_Static_Preview document.
11. WHEN the cross-realm browser check runs, THE team SHALL run it in headless Chrome and Edge over the DevTools protocol with the existing spike runner (`scripts/axeIframeSpike/cdpRun.mjs`), SHALL NOT use Playwright for it, and SHALL record the browser versions and results, or that the check was not run, in the KIRO_USAGE_Log and README.
12. WHEN pasted HTML contains forged `data-pd-id` or `data-phantom-*` attributes, THE test suite SHALL verify that the Sanitizer output contains none of them, and that after stamping every Stamped_ID equals its document-order position and no forged value displaces a Stamped_ID.

### Requirement 14: Kiro Artifacts, Documentation, and Quality Gates

**User Story:** As a hackathon judge or reader, I want an honest record of how Kiro was used and what was verified.

#### Acceptance Criteria

1. THE repository SHALL contain `.kiro/steering/` files, `.kiro/specs/phantomdom/` documents, and SHALL NOT list `.kiro` in `.gitignore`.
2. WHEN the engine implementation exists, THE team SHALL create one Kiro hook through Kiro's own UI that runs `npm test` when files under `src/engine/` are saved.
3. WHEN the hook has been observed to run after a save, THE KIRO_USAGE_Log SHALL record the hook as verified.
4. IF the hook is not observed to run, THEN THE KIRO_USAGE_Log SHALL record that the hook was not verified.
5. THE KIRO_USAGE_Log SHALL list only Kiro features that were actually used, and SHALL NOT claim Kiro Crew, MCP, or hooks unless used.
6. THE README SHALL contain a one-line pitch, screenshot placeholders, the problem addressed, the checks performed, install, run, test, and build commands, architecture and data flow including the isolated preview, limitations, credits and licenses for axe-core and DOMPurify, the project license, a "Built with Kiro" section linking to `.kiro/` and the KIRO_USAGE_Log, and a list of unverified items.
7. WHERE the chosen static host requires configuration, THE repository SHALL contain that deployment configuration.
8. WHEN `npm test` and `npm run build` are run, THE team SHALL report each command as passing only if it exited with code 0.
9. THE final completion summary SHALL list every item that was not verified.
10. THE KIRO_USAGE_Log SHALL record the axe-in-iframe spike finding: the cross-realm `instanceof` cause, the failure of running axe-core inside the visible preview iframe, and the success of the Audit_Frame approach in Chrome 158 and Edge 159.
11. WHEN the Audit_Frame design is adopted, THE team SHALL update `scripts/axeIframeSpike/README.md` to describe the spike findings.

## Non-Goals

- No backend, login, paid API, or LLM.
- No network calls after load, live URL auditing, or crawling.
- No dismiss feature, no automatic fixes, and no Undo; only "Copy suggested fix".
- No claim of full WCAG conformance, legal compliance, or detection of every dark pattern.
- No Kiro Crew or multi-agent features.
