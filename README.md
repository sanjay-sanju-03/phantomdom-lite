# PhantomDOM-lite

PhantomDOM-lite is a local-first forensic preview tool. Flip on Spirit Vision to see accessibility issues and possible dark patterns in a web page, and export clear requirements to fix them. It is built with Vite, React and TypeScript, and it runs entirely in the browser.

It shows a sanitized, static copy of a page, outlines the elements that have findings, lists each finding in plain language, and can write the findings to a Markdown requirements file (`phantomdom-requirements.md`) that can be fed into a Kiro spec.

Automated checks cannot prove that a page is accessible. A result of "no findings" means only that these checks found nothing. See "Known limitations".

## Quick start
Requires Node 22 (see `engines` in `package.json`) and npm.

```
npm install
npm run dev        # development server (Vite)
npm test           # vitest, non-interactive
npm run build      # type check + production build into dist/
```

## Demo path
1. Open the app. The default sample is Grimmart Checkout. Lantern Books and Moonlit Signup are in the sample selector.
2. Turn on the Spirit Vision switch (keyboard: Tab to it, Enter or Space). The page is scanned in a hidden frame, the preview gets outlines and numbered labels, and the findings ledger fills in.
3. Select a finding in the ledger. The matching element is highlighted in the preview and scrolled into view.
4. Read the evidence, the plain-language impact and the suggested fix. "Copy suggested fix" copies static text; nothing is applied to the page.
5. Choose "Paste HTML" to preview your own HTML (up to 200 KB). It is sanitized first.
6. Choose "Export Kiro requirements" (next to the Haunt Meter). It downloads `phantomdom-requirements.md`. The button is disabled, with a visible reason, until a scan has succeeded.

## Ghost categories
- Poltergeist (diamond, violet): accessibility findings from axe-core, other than keyboard and focus rules.
- Banshee (triangle, cyan): keyboard and focus findings (axe keyboard rules plus PhantomDOM's own checks for positive `tabindex` and for elements with an interactive role that cannot be focused).
- Mimic (circle, crimson): possible dark-pattern signals from heuristics. These always read "Possible pattern: heuristic, verify manually."

Category and severity are always shown as text and shape as well as colour.

## Severities
`critical`, `serious`, `moderate` and `minor` come from axe-core's impact value (a missing or unknown value becomes `minor`). `suspected` is used for heuristic dark-pattern results.

## Haunt Meter
The Haunt Meter is a weighted count of findings, shown as text such as "42 of 100". It is not an accessibility score, and it is not a compliance or risk rating.

## Privacy
No backend, no login, no analytics and no network requests after load. This was measured only in headless Chrome 158 and headless Edge 159 smoke runs of the production build, where the page made 4 requests (the document, one JavaScript file, one CSS file, and a `data:` icon), all local, with 0 non-local requests. HTML you paste is not uploaded and is not stored by the app. It was not measured in a headed browser or on a deployed host.

## Architecture and data flow
1. Input: a built-in sample or pasted HTML (rejected when empty or over 200 KB).
2. `prepareDocument` (`src/engine/sanitize.ts`): DOMPurify, then a defensive pass that removes scripts, event-handler attributes, `base`, frames and embeds, `meta refresh`, unsafe URL schemes, form targets, external URLs, CSS `@import` and external `url(...)`. Every element gets a `data-pd-id` stamp.
3. Preview: the stamped document is shown in an iframe through `srcdoc` with `sandbox="allow-same-origin"` (never `allow-scripts`) and a restrictive CSP meta tag. It is a sanitized static preview; scripts and live behaviour do not run.
4. Scan (Spirit Vision on): axe-core runs in a separate hidden Audit_Frame (`sandbox="allow-scripts"` only, per-scan CSP nonce, results returned by `postMessage`). It cannot run inside the preview frame, and running it from the parent audits the parent page (see `docs/KIRO_USAGE.md`). PhantomDOM's own keyboard and dark-pattern checks run against the preview document.
5. Findings are deduplicated by rule and element, ordered, and mapped to the elements by `data-pd-id`.
6. Overlay: `data-phantom-*` attributes and one scoped `<style>` element are injected into the preview document. Turning Spirit Vision off removes both.
7. Ledger, Haunt Meter and export read the same scan result.

Screenshots: TODO (placeholders; add images of the 1280 px and 600 px layouts with the overlay on).

## Sanitizer behaviors worth knowing
- The sanitized document always starts with a doctype, and `<meta charset>` is dropped.
- A disallowed `<a href>` becomes `#`.
- Elements inside `<template>` are not stamped, so they cannot be located.
- Form controls named `submit`, `action`, `method`, `target`, `elements`, `length`, `reset`, `children`, `name`, `id` or `title` (as `name` or `id`) did not break axe in headless Chrome 158 and Edge 159, with and without the sanitizer. Only names that axe itself calls (for example `getAttribute`) do. Other method names were not tested one by one.
## Tests
- `npm test` runs vitest with jsdom. At the time of writing: 30 files, 770 tests.
- Property tests use fast-check with the fixed seed 20261204 and 100 runs: P1 contrast ratio (symmetric, between 1 and 21, 1 for identical colours); P2 meter (integer in 0 to 100, 0 with no findings, never decreases when findings are added); P3 export (deterministic, one requirement per distinct rule id); P4 dedupe is idempotent; P5 sanitize output has no script elements, `on*` attributes or `javascript:` URLs; P6 to P8 axe result mapping (lossless fields, keyboard rules to Banshee, missing impact to `minor`). Properties P9 to P19 of the design were not written.
- Browser checks are scripts in `scripts/axeIframeSpike/` (see its README). They ran in headless Chrome 158.0.8127.108 and Edge 159.0.4402.36 over the DevTools protocol. Playwright is not used.
- Recorded axe results for the three samples are in `tests/fixtures/`, captured in those two browsers.
- Not run: an axe self-audit of PhantomDOM's own UI (task 21), a manual keyboard-only pass of the whole demo, any headed-browser run, and a clean-install check on npm 10 and npm 11 (see "Deploy").

## Known limitations
- Dark-pattern results are suspected heuristics only. They can miss real patterns and can flag harmless text. Verify manually.
- Automated checks are not a full audit and cannot prove accessibility. They miss issues that need human judgment. The export says so too.
- axe-core can fail on markup that has form controls named after DOM methods (for example `getAttribute`, `hasAttribute`, `querySelectorAll`, `matches`, `children`). The scan then ends as an error with the message from the failure, and the ledger shows the partial findings from PhantomDOM's own checks. No retry button is shown for this case, because retrying will probably give the same result. Simplifying the markup may help.
- In real browsers the sanitizer removes whole forms that contain controls named `attributes` or `removeAttribute`, and no finding is reported for them. jsdom does not do this, so the unit tests do not show it.
- Input limit: 200 KB. Empty input is rejected.
- Static HTML only. Scripts do not run, and live behaviour (timers, network content, forms) is not previewed.
- CSP enforcement was measured in headless Chrome 158 only, for the payloads tested: inline script and an inline handler (blocked by the sandbox), and a remote image and CSS `url(...)` backgrounds (blocked by the CSP). It was not measured in Edge or other browsers, and not for other payload types such as `<link>`, `@font-face`, iframes or form posts. The audit frame's own CSP was not probed in a browser.
- No claim of full WCAG conformance, legal compliance, or detection of every dark pattern.
- The built UI was checked in headless browsers only. Layout details such as whether the Export button is visible without scrolling on Grimmart at 1280x900 were not measured after it was moved.

## Deploy
The repository has a `vercel.json` (static Vite build, plus basic response headers) and `engines.node` set to `22.x`. No deployment has been made, and there is no deployed URL.

Steps on Vercel:
1. Push the repository to GitHub yourself.
2. In Vercel choose "Add New... Project" and import the GitHub repository.
3. Framework Preset: Vite.
4. Build Command: `npm run build`. Output Directory: `dist`. Install Command: leave the default.
5. Node.js Version: 22.x (Project Settings, General; `engines.node` also selects it).
6. Deploy.

Notes:
- The headers in `vercel.json` are `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options` and `Permissions-Policy`. They were not tested in a browser. No `Content-Security-Policy` header is set, because one was not tested against the built app.
- `npm ci` on a clean checkout was not tested with npm 10 or npm 11 (see `docs/KIRO_USAGE.md`). The lockfile was written by npm 10.9.2; an earlier clean `npm install` with that npm failed with "Cannot read properties of null (reading 'edgesOut')". If the host install fails the same way, set Install Command to `npx -y npm@11 ci`. That workaround has not been tested.

## Kiro
Specs and steering are in `.kiro/` (committed). `docs/KIRO_USAGE.md` records how Kiro was used, defects found, and what is not verified. Agent hook: not verified.

## Licenses
- PhantomDOM-lite: MIT (`LICENSE`, Copyright (c) 2026 SANJAY K P).
- axe-core 4.14.1: MPL-2.0 (from its `license` field in `package.json`).
- DOMPurify 3.5.1: `(MPL-2.0 OR Apache-2.0)` (from its `license` field in `package.json`). This project uses it under whichever of the two applies; it does not choose between them on your behalf.
- React and the other dependencies keep their own licenses; check the installed packages.
