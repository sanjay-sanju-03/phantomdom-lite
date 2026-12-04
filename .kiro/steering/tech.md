# Tech

## Stack
- Vite + React + TypeScript with strict mode. Avoid `any`, dead code, and needless abstractions.
- Plain CSS with CSS variables. No CSS framework, no external fonts or assets.
- axe-core for automated accessibility checks.
- DOMPurify for sanitizing pasted HTML.
- Vitest for unit tests and fast-check for property tests (fixed seed).
- Package manager: npm, unless the workspace later uses another lockfile.

## Layout
- `src/engine/`: types.ts, sanitize.ts, axeAdapter.ts, keyboardChecks.ts, darkPatternChecks.ts, analyze.ts, score.ts, ears.ts, fixes.ts, contrast.ts.
- `src/samples/`: three self-contained fictional HTML samples, no scripts.
- `src/ui/`: React components and state.
- `src/styles/`: tokens and CSS.
- `tests/`: unit and property tests.

## Finding shape
`{ id, ruleId, category, severity, suspected, title, explanation, evidence, selector, htmlSnippet, suggestedFix }`
- Categories: `poltergeist | banshee | mimic`.
- Severities: `critical | serious | moderate | minor | suspected`.
- Render `htmlSnippet` as text, never as HTML.
- IDs and dedupe must be stable. Dedupe by rule ID and target element, and be idempotent.

## Sanitization and preview safety
- Reject empty input and input over 200 KB with a clear message.
- Run DOMPurify, then a defensive pass that removes script, event-handler attributes, base, iframe/object/embed/plugin elements, meta refresh, unsafe URL schemes, form targets, external URLs, CSS @import, and external url(...).
- Render with `iframe.srcdoc` and a restrictive sandbox. Never combine `allow-scripts` with `allow-same-origin`. No forms, popups, or top navigation.
- Add a restrictive CSP inside the document to block network and external resources.
- Label the preview as a sanitized static preview where scripts and live behavior do not run.
- Catch sanitizer, frame-load, and axe errors. Show a recoverable error. Never report a silent success.

## Overlay
- Inject `data-phantom-*` attributes and a scoped `<style>` into the non-scripted iframe document to outline elements.
- Never rely on color alone. Each category needs a distinct shape or icon plus a text label.
- The overlay must not block pointer or scroll interaction.

## Constraints
- No network requests after load. No localStorage for user HTML. No analytics, remote fonts, or secrets.
- Suggested fixes are static text with a "Copy suggested fix" action only. Do not generate contextual alt text or labels.
- Keep `.kiro/` committed. Do not add it to `.gitignore`.
