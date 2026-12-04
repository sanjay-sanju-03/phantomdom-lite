You are my senior product designer and frontend engineer. Build PhantomDOM-lite from the current workspace as a polished, working web app for Kiroween 2026. The selected category is COSTUME CONTEST.

First inspect the workspace and report what already exists. Preserve useful files and do not overwrite existing work blindly. If the workspace is empty, scaffold it. Work spec-first using Kiro’s actual available features. Create concise steering and spec files, implement the project in small ordered tasks, run tests and a production build, and fix failures. Continue through implementation unless blocked by a genuine decision that needs me. Do not claim any Kiro feature, test, standard, or behavior was used or verified unless it actually was.

## 1. Product: what to build

PhantomDOM-lite is a local-first forensic preview tool that makes certain invisible web-page problems visible. A user opens a built-in sample or pastes a small HTML page, switches on “Spirit Vision,” and sees visual highlights on elements with automatically detected accessibility issues or possible deceptive-design signals. Selecting a finding explains it in plain language and offers a cautious suggested fix. The user can export a short, deterministic, Kiro-ready requirements.md file.

One-sentence pitch: “Flip on Spirit Vision to see accessibility issues and possible dark patterns hiding in a web page—and export clear requirements to fix them.”

Target users: frontend developers, designers, QA testers, students, and non-experts who need to understand a page-level finding without reading a raw scanner report.

The core demo must work without login, a backend, a paid API, an LLM, or a network request after the app loads. Do not add AI merely for appearance. Do not audit arbitrary live URLs. This prototype analyzes only three built-in sample documents and user-pasted HTML.

## 2. Kiroween category, requirements, and rubric

Category: Costume Contest. The haunted visual design must make the tool’s real function easier to understand; do not add spooky decoration that harms readability or accessibility.

The official event requires a working software application built with Kiro and a public GitHub repository URL. Only new projects built during the event’s submission period are eligible. Verify current Devpost instructions before submission. The event page lists the deadline as Friday, December 4, 2026, 2:00 PM Pacific Time (December 5, 2026, 3:30 AM India Standard Time). Aim to submit at least 45 minutes before that deadline. Official information: https://kiroween.devpost.com/ and https://kiroween.devpost.com/rules .

The five equally weighted judging areas are:
1. Potential Impact: show a real user problem and a useful, intuitive, accessible solution.
2. Technological Implementation: show purposeful Kiro use and a thoughtful development/testing workflow.
3. Design: deliver a complete, coherent, polished product—not only a technical proof of concept.
4. Innovation/Idea: explain the specific difference from existing concepts without unsupported “first-ever” claims.
5. Presentation: demonstrate the product working end to end and clearly explain who it helps and why.

The published roster includes Sameer Ali, Sergio Rodriguez Inclan, Asad Mohiuddin, Jason Anderson, Zezhen Xu, Massimo Re Ferre, Floor Mesters, Geethanjali Jayakumar Uma, Dustin Ellis, and Vivek Velso. Build to the published rubric and real user value; do not guess at or flatter individual judges’ private preferences. A judge’s professional title is not a separate scoring criterion.

Do not promise that this app guarantees an award, legal compliance, or full WCAG conformance. Do not claim it detects every dark pattern. State clearly that automated accessibility tools can miss issues requiring human judgment.

## 3. Scope and must-have demo path

Optimize for a complete, reliable vertical slice. Implement these essentials before optional details:

1. On first load, show a ready-to-use fictional checkout sample and a short instruction. Also make all three sample pages immediately selectable.
2. Let the user select one of three built-in fictional HTML samples or open a paste-HTML dialog.
3. Sanitize pasted HTML, then render it in a constrained preview iframe with scripts disabled.
4. Provide a prominent, keyboard-operable “Spirit Vision” switch. Turning it on runs the audit and visibly marks findings in the preview.
5. Selecting a finding highlights the corresponding preview element and displays its category, severity, evidence, plain-language impact, and suggested fix.
6. Provide finding filters, clear status/empty/error/loading states, and an “Export Kiro requirements” button.
7. Export a deterministic Markdown file with one EARS-style requirement per distinct rule ID, findings counts, and a note about audit limitations.
8. Include a footer crediting axe-core and DOMPurify with their licenses.

Do not spend time on accounts, backend infrastructure, live URL crawling, analytics, external fonts, sound, multi-agent orchestration, Kiro Crew, or broad auto-repair. These are not required. Do not state or imply Kiro Crew was used. Favor working, tested features over extra features.

## 4. Technical stack and app structure

Use:
- Vite + React + TypeScript with strict type checking.
- Plain CSS with CSS variables; no CSS framework. Use small inline SVG icons or an icon package already present in the workspace. Do not load external fonts or assets.
- axe-core for automated accessibility checks on the rendered sample/pasted document.
- DOMPurify for sanitizing user-pasted markup.
- Vitest and fast-check for unit and property-based tests.

Use a static frontend only. There is no backend and no data should be sent off-device. Avoid localStorage for user HTML. Keep code modular and typed; avoid `any`, dead code, and needless abstractions.

Suggested layout (adjust to existing workspace conventions):
- `src/engine/types.ts`: finding, category, severity, audit result types.
- `src/engine/sanitize.ts`: HTML sanitization and resource restrictions.
- `src/engine/axeAdapter.ts`: axe-core execution and normalized finding mapping.
- `src/engine/keyboardChecks.ts`: small deterministic keyboard-specific checks.
- `src/engine/darkPatternChecks.ts`: clearly labeled heuristic checks.
- `src/engine/analyze.ts`: orchestrates checks and deduplicates findings.
- `src/engine/score.ts`: optional transparent demo meter based only on observed findings.
- `src/engine/ears.ts`: deterministic requirements exporter.
- `src/engine/fixes.ts`: static, cautious suggested-fix library; do not invent contextual text such as image alt descriptions.
- `src/samples/`: three fictional, self-contained HTML samples.
- `src/ui/`: React view components and state.
- `src/styles/`: design tokens and CSS.
- `tests/`: unit and property-based tests.
- `.kiro/steering/`: product, technology/safety, design, and testing guidance.
- `.kiro/specs/phantomdom/`: requirements.md, design.md, tasks.md.
- `docs/KIRO_USAGE.md`: honest log of Kiro specs, steering, hooks, and tests actually used.
- `README.md`: pitch, setup, architecture, screenshots placeholder, limitations, credits, and deployment instructions.

If this workspace already uses a different package manager, follow its lockfile. Otherwise use npm.

## 5. Analysis behavior and truthfulness

Use the axe-core results as automated accessibility findings. Map keyboard/focus-related rules to the “Banshee” category; map other accessibility findings to “Poltergeist.” Preserve the axe rule ID, impact/severity, help text, and relevant node/selector evidence. Never convert an automated pass into a claim of accessibility or compliance.

Add only a few small, deterministic keyboard checks that axe does not already report reliably, such as positive `tabindex` values and non-native interactive elements with a button/link role but no keyboard focusability. Avoid duplicate reporting; deduplicate by rule ID and target element.

Implement no more than three lightweight dark-pattern heuristics for the prototype. Suggested starting set:
- A pre-checked opt-in checkbox whose nearby label mentions marketing, newsletter, offers, partner sharing, or similar.
- A decline/secondary action with a clear confirm-shaming phrase.
- A timer-like urgency cue or “only N left” message.

Every such result must say “Possible pattern — heuristic, verify manually.” Explain the exact text/attribute that triggered it. Do not say “fake countdown detected” unless the app has actually proved that a timer resets; DOM text alone cannot prove that. Do not infer intent, legality, or misconduct.

Use a shared `Finding` type similar to:
`{ id, ruleId, category, severity, suspected, title, explanation, evidence, selector, htmlSnippet, suggestedFix }`.
Categories: `poltergeist | banshee | mimic`. Severities: `critical | serious | moderate | minor | suspected`. Keep selectors safe and stable; do not render untrusted HTML snippets as HTML in the app UI.

## 6. Preview security and pasted HTML handling

Treat pasted HTML as untrusted input.
- Reject empty input and input above 200 KB with a useful message.
- Sanitize with DOMPurify, then apply a defensive pass. Remove scripts, event-handler attributes, `base`, embedded browsing contexts, plugins, refresh/navigation metadata, and unsafe URL schemes. Remove or neutralize form submission targets and external resource URLs. Strip CSS `@import` and external `url(...)` references. Keep only what is needed for a useful static visual preview.
- Render with `iframe.srcdoc` and a restrictive `sandbox` that does not allow scripts, forms, popups, or top navigation. Use `allow-same-origin` only if needed so the parent can inspect the frame document; never pair it with `allow-scripts`.
- Add a restrictive in-document Content Security Policy where supported to block network connections and external resources. Do not let the preview contact third-party URLs.
- Make clear that this is a sanitized static preview; scripts and live behavior are not executed.
- Catch sanitizer, frame-load, and axe errors and show a recoverable message. Do not crash or silently report a successful scan if the audit failed.

Validate axe-core against the real iframe document in a browser. If running axe on the iframe is not supported by the current setup, report the precise failure and implement the best safe alternative; do not fake results. Keep the architecture clean so preview, analyzer, and UI do not become one untestable component.

## 7. Spirit Vision overlay

Create a distinctive but readable “haunted inspection” experience. When active, place clear outlines/highlights around offending elements in the preview and show a distinct icon/shape plus text label for each category. Never use color alone to communicate a finding. Clicking a finding in the panel must scroll to and highlight its matching element. The highlight layer must not block interaction or scrolling.

Prefer a robust implementation over a fragile visual trick. If using a parent overlay layer, compute coordinates from the iframe rectangle and the element’s rectangle, and update on parent/iframe scroll and resize. If that is unreliable, use an injected, scoped stylesheet and `data-phantom-*` attributes inside the non-scripted iframe document to outline elements; the finding controls remain in the parent app. Test the chosen approach with scrolling, resizing, and repeated scans.

## 8. User interface and visual design

Theme: “haunted forensic lab”—spooky, polished, and legible. The visual reveal should be memorable in the first 10 seconds of a demo, but the interface must remain a serious useful inspection tool.

Suggested tokens:
- Background `#09090B`; surfaces `#111114` and `#18181C`; border `#2A2A31`.
- Main text `#F4F4F5`; muted text `#A1A1AA`.
- Poltergeist violet `#A78BFA`; Banshee cyan `#22D3EE`; Mimic crimson `#FB7185`.
- Warning amber `#F59E0B`; success green `#34D399`; focus yellow `#FDE047`.

Check contrast for actual foreground/background pairs and adjust tokens if needed. Aim for WCAG AA contrast for interface text. Use a clear sans-serif system font and monospace for code snippets. Add responsive behavior: desktop split view with preview on the left and findings panel on the right; stack them cleanly on mobile. Provide visible 3px focus indicators, semantic headings, labeled controls, keyboard-operable dialogs, Escape-to-close, and `prefers-reduced-motion` support. Keep animations short and disable them for reduced motion.

Suggested screen structure:
- Header: PhantomDOM mark, sample selector, “Paste HTML” action, Spirit Vision toggle.
- Main workspace: preview pane and findings ledger, with a clear divider and responsive layout.
- Findings ledger: summary count, category filters, severity, finding cards, detail/evidence, suggested fix, copy/export actions.
- Footer: offline/privacy note, axe-core and DOMPurify attribution, and “automated checks are not a full audit” disclaimer.

All controls must work. No dead buttons, placeholder interactions, or fake functionality. Include loading, empty, error, and no-findings states. “No automated findings” must never be phrased as “the page is accessible.”

## 9. Samples

Write three short self-contained HTML/CSS documents using fictional brands only. No scripts and no real brand names.

1. **Grimmart Checkout** (default demo): intentionally includes a pre-checked optional marketing box, a timer-like offer message, confirm-shaming decline copy, one unlabeled field, and a low-contrast fee line. It should visibly trigger both accessibility findings and clearly marked possible dark-pattern heuristics.
2. **Moonlit Signup**: intentionally includes a missing input label, an icon-only unnamed button, poor text contrast, a missing image alternative where appropriate, and a positive tabindex. Keep the examples obvious and reproducible.
3. **Lantern Books**: a clean comparison sample with semantic headings, labels, accessible names, sensible focus order, adequate text contrast, and no suspected dark-pattern cues. The UI should say “No automated findings detected in this scan; this is not proof of accessibility.”

Make the sample pages visually realistic, compact, and safe to display in the iframe.

## 10. Suggested fixes and export

Show a short explanation and a concrete code suggestion for each finding when possible. Do not auto-create image alt text, label text, or other contextual content that requires human judgment. If implementing an automatic fix, limit it to a deterministic, reversible change with an Undo option; apply it only to the current local preview, then rerun the audit. Otherwise provide a “Copy suggested fix” action. A dismissed finding must not reduce the meter while the underlying issue remains.

The “Export Kiro requirements” action downloads `phantomdom-requirements.md`. Include:
- Page/sample name and scan timestamp only if it can be generated consistently; otherwise omit timestamp for deterministic output.
- One EARS-style requirement per distinct rule ID, with the number of affected elements.
- Evidence/rule references and cautious wording for suspected patterns.
- A limitations note that the report is not a full accessibility or legal compliance assessment.
- If there are no findings, say no automated findings were detected and retain the limitations note.

Make the generated Markdown deterministic for the same set of findings. Escape Markdown/code fences safely.

## 11. Tests and quality gates

Add tests alongside the implementation. `npm test` must run non-interactively with Vitest.

At minimum, test:
- Sanitization removes scripts, event handlers, unsafe URLs, embeds, and external resource references.
- The dark-pattern heuristic fires on the intended fictional sample and does not fire on the clean sample; test false-positive boundaries.
- Keyboard checks detect their intended cases without duplicating axe findings.
- Finding IDs/deduplication are stable and deduplication is idempotent.
- EARS export is deterministic and emits exactly one requirement per distinct rule ID.
- Any optional meter is an integer in `[0, 100]`, zero for no findings, and monotonic when findings are added. Label it clearly as an illustrative count/severity visualization, not a compliance/risk score.
- Core UI controls and sample selection work; the Spirit Vision state exposes findings and can be operated by keyboard.
- If browser tests are available, validate axe on the iframe, selection/highlighting, frame scroll, and resize.

Run `npm test` and `npm run build`. Fix failures. Do not report a test passing unless the command actually passes. If anything remains unverified, list it clearly in README and in the completion summary.

## 12. Kiro project artifacts and honest usage log

Before changing behavior, create and maintain:
- `.kiro/steering/product.md`: mission, target users, scope and non-goals.
- `.kiro/steering/tech.md`: architecture, TypeScript conventions, sanitization, iframe safety, no-network rule.
- `.kiro/steering/design.md`: theme, tokens, contrast, focus, reduced motion, interaction patterns.
- `.kiro/steering/testing.md`: test commands, core invariants, manual browser checks.
- `.kiro/specs/phantomdom/requirements.md`, `design.md`, and `tasks.md`: numbered, testable requirements; architecture/data flow; small ordered tasks.
- `docs/KIRO_USAGE.md`: factual log of Kiro features actually used and tests actually run.

Use Kiro’s native spec flow, steering, and task workflow if available. If Kiro supports hooks through its UI or documented format, create a hook to run tests when engine files change and verify it fires. Do not invent a hook file schema. If hooks are unavailable, state that in the usage log and continue. Never add `.kiro` to `.gitignore`; keep the actual project artifacts in the repository. Do not claim Kiro Crew, MCP, hooks, or property-based tests were used unless they actually were.

## 13. README, deployment, and completion report

README must include:
- One-line pitch and short screenshots/GIF placeholders.
- What problem the app addresses and exactly what it checks.
- How to install, run, test, and build.
- Architecture and data flow, including the isolated preview.
- Limitations: heuristics can be wrong; automated checks do not establish full accessibility; scripts/live behavior are not tested; no live URL audit.
- Credits/licensing for axe-core and DOMPurify, and the project license.
- Honest “Built with Kiro” section linking to the actual `.kiro/` files and `docs/KIRO_USAGE.md`.

Add static deployment configuration only if needed for the chosen host. Check that refresh/deep links work. No secrets, analytics, remote fonts, or paid services.

When finished, report:
1. What works and the precise demo path.
2. Files/specs/hooks created and which Kiro features were actually used.
3. Exact results from `npm test` and `npm run build`.
4. Deployment steps and any manual checks still required.
5. Known limitations or failures—never conceal them.

Final submission reminders for me (do not fabricate or submit anything on my behalf): use Costume Contest; provide the public GitHub repo and working demo/video as requested by Devpost; state student eligibility only if true for every team member; claim only bonus-prize requirements I actually met. The official rules, not this prompt, control submission eligibility and prize details. Do not guarantee that any project will win.

Start by inspecting the workspace. Create the steering/spec artifacts, then implement the smallest complete version in ordered batches and verify it. Do not stop after writing the plan.

## ADDENDUM (overrides anything above that conflicts)
1. Staging: work in stages and STOP after each one for my approval. Ignore "do not stop after writing planning documents." Use Kiro's spec flow with my approval at requirements, design and tasks.
2. Remove: the "dismiss finding" feature and automatic fix with Undo. Keep only "Copy suggested fix".
3. Overlay decision: use injected data-phantom-* attributes plus a scoped <style> inside the non-scripted iframe document to outline offending elements. The parent app renders the numbered finding list and handles selection and scrollIntoView. Add floating badges only if time remains at the end.
4. Add src/engine/contrast.ts (WCAG relative luminance and contrast ratio) and use it for a unit test that every foreground/background token pair in design.md meets AA.
5. Required property tests (fast-check, fixed seed):
   P1 contrastRatio is symmetric, between 1 and 21, and equals 1 for identical colors.
   P2 meter score is an integer in [0,100], 0 for no findings, monotonic when findings are added.
   P3 EARS export is deterministic and has exactly one requirement per distinct ruleId.
   P4 dedupe is idempotent.
   P5 sanitize output never contains script elements, on* attributes or javascript: URLs.
   When a property test finds a counterexample, log it in docs/KIRO_USAGE.md under "PBT counterexamples".
6. Self-audit: run axe against PhantomDOM's own UI in a real browser (or Playwright if installed) and fix serious/critical issues. Record the result honestly, including what was NOT checked.
7. Hook: create one hook through Kiro's own UI that runs "npm test" when src/engine/** files are saved. Verify it fires. Record it in docs/KIRO_USAGE.md only if it actually worked.
8. Deadline target: I will submit by 11:30 PM IST on Dec 4, 2026.
