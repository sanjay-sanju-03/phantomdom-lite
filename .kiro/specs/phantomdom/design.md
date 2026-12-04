# Design Document

## Overview

PhantomDOM-lite is a static, client-only React + TypeScript application. It lets a user view one of three built-in fictional HTML samples or paste their own HTML (Req 1), sanitizes it, stamps every element with a deterministic `data-pd-id`, and renders it in a sandboxed visible preview iframe (Req 2), runs an audit combining axe-core (executed in a separate hidden Audit_Frame), deterministic keyboard checks, and heuristic dark-pattern checks (Req 3-5), overlays the results inside the iframe document (Req 6), and presents them in a parent-app findings ledger with filters, a meter, and a deterministic Markdown export (Req 7-9). The design keeps the engine (`src/engine/`) free of DOM/React dependencies except where it must touch the iframe document, so engine functions stay unit- and property-testable (Req 13) independent of UI (Req 11) and privacy/reliability rules (Req 12).

### Design goals tied to requirements

- **Pure, testable engine core**: `sanitize`, `score`, `ears`, `contrast`, the dedupe/ordering logic in `analyze`, and the predicate logic in `keyboardChecks`/`darkPatternChecks` are pure functions over plain data (Req 4, 5, 8, 9, 10, 13).
- **Isolation of untrusted content**: all pasted/sample HTML only ever reaches the DOM through sandboxed `srcdoc` iframes. The visible preview never executes script. The only frame that runs script is the hidden Audit_Frame, which runs only the bundled axe-core under a nonce CSP, has an opaque origin, and receives sanitized stamped HTML (Req 2, 12).
- **Cross-realm safety**: element identity crosses frames through `data-pd-id` strings, never through DOM objects or `instanceof` checks against parent-realm constructors (Req 2.19, 2.20, 4.8).
- **Deterministic, replayable results**: identical input documents produce identical Finding IDs, ordering, and export bytes (Req 4.5-4.7, 9.9-9.10).
- **Honest failure and limits**: every failure path produces a visible, recoverable state, never a silent or fabricated success (Req 2.13-2.14, 3.7, 12.4-12.8).
- **Category and severity conveyed redundantly**: text label plus shape/icon, never color alone, in both overlay and ledger (Req 6.6, 11.8).

## Architecture

```mermaid
flowchart TB
    subgraph Parent["Parent App (src/ui)"]
        InputPanel["Input_Panel\n(sample selector, Paste HTML dialog)"]
        SpiritSwitch["Spirit Vision switch"]
        Preview["Preview pane\n(iframe host)"]
        Ledger["Findings_Ledger\n(filters, cards, meter)"]
        ExportBtn["Export Kiro requirements button"]
    end

    subgraph Engine["Engine (src/engine, pure/DOM-read-only)"]
        Sanitize["sanitize.ts\n(sanitize + stampIds)"]
        AxeAdapter["axeAdapter.ts\n(buildAuditSrcdoc, runAxeInAuditFrame, mapping)"]
        KbChecks["keyboardChecks.ts"]
        DPChecks["darkPatternChecks.ts"]
        Analyze["analyze.ts\n(orchestrate + dedupe + order)"]
        Score["score.ts"]
        Ears["ears.ts"]
        Fixes["fixes.ts"]
        Contrast["contrast.ts"]
    end

    IframeDoc["Sanitized_Static_Preview\n(sandbox=allow-same-origin, no scripts,\niframe.srcdoc document)"]
    AuditFrame["Audit_Frame (hidden, off-screen)\nsandbox=allow-scripts only\nnonce CSP, bundled axe-core"]

    InputPanel -->|raw HTML string| Sanitize
    Sanitize -->|sanitized + stamped HTML string| Preview
    Preview -->|srcdoc| IframeDoc
    SpiritSwitch -->|on: trigger audit| Analyze
    AxeAdapter -->|buildAuditSrcdoc: same stamped HTML + nonce + axe source| AuditFrame
    AuditFrame -.->|postMessage: nonce, data-pd-id, ruleId, impact, selector, snippet| AxeAdapter
    IframeDoc -->|frame.contentDocument\n(nodeType/tagName only)| KbChecks
    IframeDoc -->|frame.contentDocument\n(nodeType/tagName only)| DPChecks
    AxeAdapter -->|LocatedFinding[]| Analyze
    KbChecks -->|Finding[]| Analyze
    DPChecks -->|Finding[]| Analyze
    Analyze -->|AuditResult| Ledger
    Analyze -->|dedup/ordered LocatedFinding[]| Overlay["Overlay writer\n(finds elements by data-pd-id;\nwrites data-phantom-* + <style>)"]
    Overlay -->|mutates| IframeDoc
    Ledger -->|Finding[]| Score
    Score -->|0-100| Ledger
    Ledger -->|Finding on select| Preview
    Preview -->|scrollIntoView + data-phantom-selected| IframeDoc
    Ledger --> Fixes
    ExportBtn -->|Finding[] + doc name| Ears
    Ears -->|.md text| ExportBtn
```

### Sequence: load sample / paste HTML, run audit, select a finding

1. User picks a Sample or submits the Paste HTML dialog. `Input_Panel` validates size/emptiness (Req 1.6-1.7) and calls `sanitize(html)`, then `stampIds(sanitizedHtml)`. Stamping runs after sanitization so no user-supplied markup survives unsanitized, and any user-supplied `data-pd-id` is overwritten (Req 2.19).
2. The parent sets the stamped HTML as `iframe.srcdoc` of the visible preview (with the CSP meta and `sandbox="allow-same-origin"`) and shows the "sanitized static preview" label (Req 2.8-2.12). Any previous Overlay/Findings are cleared (Req 1.3).
3. User turns Spirit Vision on. UI enters a loading state (Req 6.3, 7.11), then calls `analyze(previewDocument, stampedHtml, previewWidthPx)`.
4. `analyze` runs `runAxeInAuditFrame(stampedHtml, previewWidthPx)`:
   1. generate a nonce with `crypto.getRandomValues`;
   2. `buildAuditSrcdoc` builds the audit document from the same stamped HTML, the nonce CSP, and the raw axe-core source;
   3. create the off-screen Audit_Frame (`sandbox="allow-scripts"`), width equal to the preview;
   4. the frame's runner calls `axe.run(document)` in its own realm and `postMessage`s one result (or error) message to the parent;
   5. the parent ignores every message whose `event.source` is not the frame's `contentWindow` or whose nonce differs from the scan's nonce, validates the first remaining message, and uses only that one. If no valid message arrives, the scan ends with `timeout` after 15 s;
   6. the frame is removed in a `finally` block on success, error, and timeout.
   `analyze` then runs `keyboardChecks.run(previewDocument)` and `darkPatternChecks.run(previewDocument)` in the parent, merges, dedupes by `(ruleId, stampedId)`, orders, and assigns stable IDs, returning an `AuditResult`.
5. On success, the parent writes the Overlay into the preview document via `overlay.applyOverlay(previewDocument, findings)` (elements located by `[data-pd-id="..."]`) and renders the `Findings_Ledger` and `Meter` from the same list.
6. On any failure (sanitizer throw, frame load failure, audit-frame timeout, malformed message, axe error; wrong-source and wrong-nonce messages are ignored and surface only as a timeout), the parent shows a recoverable error state and never renders a successful result for that step (Req 2.13-2.14, 2.22-2.23, 3.7, 12.4).
7. User selects a Finding card. The parent calls `overlay.selectFinding(previewDocument, index)`, which removes `data-phantom-selected` from the prior element, adds it to the new target, and calls `scrollIntoView` (Req 7.2-7.3).
8. User clicks "Export Kiro requirements". The parent calls `ears.exportMarkdown(located.map((l) => l.finding), { documentName })` and triggers a download of `phantomdom-requirements.md` (Req 9.1-9.2).

## Data Models

### `src/engine/types.ts`

```typescript
export type Category = "poltergeist" | "banshee" | "mimic";

export type Severity = "critical" | "serious" | "moderate" | "minor" | "suspected";

export interface Finding {
  id: string;            // derived from ruleId + target selector, stable across repeat scans
  ruleId: string;
  category: Category;
  severity: Severity;
  suspected: boolean;    // true only for Mimic findings
  title: string;
  explanation: string;
  evidence: string;      // raw quoted text/attribute; rendered as text, never HTML
  selector: string;       // stable target selector within the audited document
  htmlSnippet: string;    // rendered as text, never HTML
  suggestedFix: string;   // static text from fixes.ts
}

// A Finding plus the Stamped_ID of its target element. Engine-internal pairing so the Finding
// shape from the steering file stays unchanged. `selector` on Finding is for display only.
export interface LocatedFinding {
  finding: Finding;
  stampedId: string;      // value of the data-pd-id attribute on the target element
}

export type AuditErrorCause =
  | "timeout"             // no accepted result within 15 s (also how a frame that never loads, or whose messages were all ignored, ends)
  | "bad-source"          // never produced by runAxeInAuditFrame: messages from another source are ignored, not rejected
  | "bad-nonce"           // returned only by validateAuditMessage; runAxeInAuditFrame ignores wrong-nonce messages before validation
  | "malformed-message"   // schema validation failed
  | "axe-error"           // runner reported an axe-core error
  | "frame-error"         // frame reported a script error or never booted
  | "frame-load"          // only when the audit frame's contentWindow is null right after it is inserted
  | "sanitize";

export interface AuditError {
  stage: "sanitize" | "frame-load" | "axe" | "keyboard" | "dark-pattern";
  cause: AuditErrorCause;
  message: string;        // user-facing, recoverable
}

export type AuditResult =
  | { status: "success"; findings: LocatedFinding[] }
  | { status: "error"; error: AuditError; partialFindings: LocatedFinding[] };
// partialFindings holds only keyboard-check and dark-pattern findings (never axe findings); [] when none ran or none were found.

// One axe violation node as returned by the Audit_Frame runner.
export interface RawAxeNodeResult {
  stampedId: string;      // data-pd-id of the node; the identity used to locate it in the preview
  ruleId: string;
  impact: "minor" | "moderate" | "serious" | "critical" | null | undefined;
  help: string;
  target: string[];       // axe target selector path, kept for display only
  failureSummary: string;
  htmlSnippet: string;    // truncated outerHTML, rendered as text
}

// postMessage schema, Audit_Frame -> parent. Every message carries the per-scan nonce.
export type AuditFrameMessage =
  | { kind: "axe-result"; nonce: string; nodes: RawAxeNodeResult[] }
  | { kind: "axe-error"; nonce: string; name: string; message: string }
  | { kind: "frame-error"; nonce: string; message: string };

export interface SanitizeResult {
  html: string;
}

export type InputValidationError =
  | { kind: "empty" }
  | { kind: "too-large"; sizeBytes: number; limitBytes: number };
```

## Components and Interfaces

### Module Responsibilities and Public Signatures

All function signatures below are sketches only; no implementations.

**`src/engine/types.ts`** — shared types above. No logic.

**`src/engine/sanitize.ts`**
```typescript
export function validateInputSize(html: string): InputValidationError | null;
export function sanitize(html: string): string; // DOMPurify pass, then defensive pass; removes script (including nonce-bearing), every meta[http-equiv] element, nonce attributes, on*, and user-supplied data-pd-id and data-phantom-* attributes (so pasted HTML cannot forge markers; Req 2.24); throws on internal failure; never mutates its input string
export function stampIds(sanitizedHtml: string): string; // runs AFTER sanitize; assigns data-pd-id="1".."n" to every element in document order; strips/overwrites any existing data-pd-id; deterministic; idempotent on already-stamped input
export function prepareDocument(html: string): string; // sanitize then stampIds; the single string both frames receive
```

**`src/engine/contrast.ts`**
```typescript
export function relativeLuminance(hex: string): number;
export function contrastRatio(hexA: string, hexB: string): number; // symmetric, in [1,21], 1 when hexA === hexB
export interface TokenPair { name: string; fg: string; bg: string; }
export const DESIGN_TOKEN_TEXT_PAIRS: TokenPair[]; // read by contrast unit test
```

**`src/engine/axeAdapter.ts`**
```typescript
export const KEYBOARD_FOCUS_RULE_IDS: ReadonlySet<string>; // tabindex, focus-order-semantics, scrollable-region-focusable, nested-interactive, frame-focusable-content, accesskeys, ...
export function categoryForRuleId(ruleId: string): "banshee" | "poltergeist";
export function mapAxeResultToFindings(raw: RawAxeNodeResult[]): LocatedFinding[]; // pure mapping, no axe invocation; stampedId carried through, target -> selector/evidence

// Audit_Frame support (may live in axeAdapter.ts or a sibling auditFrame.ts)
export function generateNonce(): string; // base64 of 16 bytes from crypto.getRandomValues
export function buildAuditSrcdoc(stampedHtml: string, nonce: string, axeSource: string): string;
  // injects the CSP meta (see Security section) and three nonce'd script blocks: error hook, axe source
  // (any closing script sequence escaped), runner; the runner posts AuditFrameMessage values only
export function validateAuditMessage(data: unknown, expectedNonce: string): AuditFrameMessage | AuditErrorCause;
  // pure schema + nonce check; returns a cause string on failure
export async function runAxeInAuditFrame(
  stampedHtml: string,
  previewWidthPx: number,
  options?: { timeoutMs?: number },   // default 15000
): Promise<RawAxeNodeResult[]>;
  // creates the off-screen frame, accepts exactly one message with event.source === frame.contentWindow
  // and matching nonce, removes the frame in finally. Resolves with RawAxeNodeResult[] (analyze applies
  // mapAxeResultToFindings). Rejects with AuditFrameError on any failure: an Error subclass with `cause`, `stage`,
  // a recoverable plain-language `message`, and toAuditError() returning the plain AuditError data shape
```
Source import: `import axeSource from "axe-core/axe.min.js?raw"` (Vite raw string). No network request is made to obtain it.

**`src/engine/keyboardChecks.ts`**
```typescript
export function findPositiveTabindexFindings(doc: Document): LocatedFinding[]; // phantom-positive-tabindex
export function findRoleNotFocusableFindings(doc: Document): LocatedFinding[]; // phantom-role-not-focusable
export function runKeyboardChecks(doc: Document): LocatedFinding[];
```
`doc` is the preview iframe's document, a different realm from the parent. Checks identify nodes with `nodeType`, `tagName`, and `ownerDocument.defaultView.getComputedStyle`, never `instanceof HTMLElement` or other parent-realm constructors. Each result's `stampedId` is the target's `data-pd-id` (Req 4.8). Checks read pasted elements only through prototype calls (`Element.prototype.getAttribute.call(el, ...)`, `hasAttribute`, and so on) or document-level queries on the preview document, and never call methods or read named properties such as `form.elements`, `form.action`, or `form.attributes` directly on a pasted element (Req 4.9).

**`src/engine/darkPatternChecks.ts`**
```typescript
export const MARKETING_TERMS: readonly string[];
export const CONFIRM_SHAMING_PHRASES: readonly string[];
export const URGENCY_WORDS: readonly string[];
export function findPrecheckedOptInFindings(doc: Document): LocatedFinding[]; // phantom-prechecked-optin
export function findConfirmShamingFindings(doc: Document): LocatedFinding[]; // phantom-confirm-shaming
export function findUrgencyCueFindings(doc: Document): LocatedFinding[];      // phantom-urgency-cue
export function runDarkPatternChecks(doc: Document): LocatedFinding[];
```
Same cross-realm rule as `keyboardChecks.ts`: no `instanceof` against parent-realm constructors on iframe nodes; findings keyed by `data-pd-id`. Same Req 4.9 rule: prototype calls (`Element.prototype.getAttribute/hasAttribute/... .call(el, ...)`) or document-level queries on the preview document; never `form.elements`, `form.action`, `form.attributes`, or method calls directly on pasted elements.

**`src/engine/findingId.ts`**
```typescript
export function deriveFindingId(ruleId: string, stampedId: string): string; // `${ruleId}::${stampedId}`; the only place this format is built
```
`axeAdapter.ts`, `keyboardChecks.ts`, and `darkPatternChecks.ts` import it from `findingId.ts`; `analyze.ts` imports and re-exports it.

**`src/engine/analyze.ts`**
```typescript
export { deriveFindingId } from "./findingId"; // re-export only; defined in findingId.ts
export interface AnalyzeOptions { runAxe?: typeof runAxeInAuditFrame; axeOptions?: RunAxeOptions; } // injectable audit-frame runner (jsdom tests pass a fake)
export function dedupeFindings(findings: LocatedFinding[]): LocatedFinding[]; // by (ruleId, stampedId); idempotent
export function orderFindings(findings: LocatedFinding[]): LocatedFinding[]; // by numeric stampedId (= document order), then ruleId
export async function analyze(previewDoc: Document, stampedHtml: string, previewWidthPx: number, options?: AnalyzeOptions): Promise<AuditResult>;
  // options.runAxe defaults to runAxeInAuditFrame; options.axeOptions is passed to it
  // runAxeInAuditFrame + keyboardChecks + darkPatternChecks, then dedupe + order + id assignment;
  // never rejects: it catches AuditFrameError, calls .toAuditError(), and returns { status: "error", error, partialFindings }
  // where partialFindings are the deduped, ordered keyboard and dark-pattern findings only
```
Because stamp IDs are assigned in document order, ordering by stamped ID replaces the earlier `compareDocumentPosition` approach and needs no DOM access.

**`src/engine/score.ts`**
```typescript
export function meterScore(findings: Finding[]): number; // integer in [0,100], 0 for [], non-decreasing as findings are added
```

**`src/engine/ears.ts`**
```typescript
export interface ExportOptions { documentName: string; }
export function exportMarkdown(findings: readonly Finding[], options: ExportOptions): string; // plain Finding[] (callers pass located.map((l) => l.finding)); options.documentName carries the document name; deterministic, one requirement block per distinct ruleId
export function fenceFor(evidence: string): string; // backtick fence longer than any run in evidence
export function escapeMarkdown(text: string): string;
```

**`src/engine/fixes.ts`**
```typescript
export function suggestedFixFor(ruleId: string): string; // static text lookup only, no generation
```

**`src/engine/overlay.ts`** *(DOM-touching, iframe-document-only; kept separate from analyze so analyze stays a pure/testable orchestrator)*
```typescript
export function clearOverlay(doc: Document): void; // removes data-phantom-* and the scoped <style>
export function applyOverlay(doc: Document, findings: LocatedFinding[]): void; // clears first, then injects style + per-finding data-phantom-category/index on the element matching [data-pd-id="<stampedId>"]
export function selectFinding(doc: Document, index: number | null): void; // manages data-phantom-selected
// Req 4.9: all three set and remove data-phantom-* with Element.prototype.setAttribute.call / removeAttribute.call, and locate elements with document-level querySelector by data-pd-id on the preview document, never by calling methods on pasted elements.
```

**`src/samples/`** — `grimmart-checkout.html`, `moonlit-signup.html`, `lantern-books.html`: static strings/files, no scripts, matching Req 1.9-1.11.

**`src/ui/`** — React components: `InputPanel`, `PasteDialog`, `SpiritVisionSwitch`, `PreviewFrame`, `FindingsLedger`, `FindingCard`, `MeterDisplay`, `ExportButton`, `Footer`. Each holds presentation and event wiring only; all decisions delegate to `src/engine/*`. `MeterDisplay` is shown to users as the "Haunt Meter", with the tooltip text "A weighted count of findings. Not an accessibility score, and not a compliance or risk rating." on hover and keyboard focus; the word "score" appears in no other visible UI text, and the internal `meterScore` name is unchanged.

**`src/styles/`** — `tokens.css` (CSS variables from design.md tokens), component CSS.

**`tests/`** — unit tests per engine module, property tests (`*.property.test.ts`), and component tests for UI states.

## Iframe and axe-core Approach

### Evidence from the real-browser spike

A throwaway spike (`scripts/axeIframeSpike/`, run with `cdpRun.mjs` in headless Chrome 158 and Edge 159 over the DevTools protocol, not Playwright) tested three ways to audit the preview. Results:

1. **axe in the parent against `iframe.contentDocument` fails.** axe-core's `_isContextProp` checks `contextList instanceof window.Node`. A Document from another realm fails that check, so axe treats the argument as options and falls back to the global document. The result audits the parent page. `axe.run(doc, {elementRef:true})` throws `TypeError: axe.run arguments are invalid`. This is the same cross-realm `instanceof` problem that affects any parent-side code that tests iframe nodes against parent constructors.
2. **axe inside the visible preview's own realm fails.** CSP `default-src 'none'` blocks `eval` and `Function` (`EvalError`, `securitypolicyviolation`). Injecting a `<script>` element is blocked by the no-scripts sandbox. A sandbox without `allow-scripts` also stalls timers in the frame, so `axe.run` hangs.
3. **A separate hidden Audit_Frame works.** With `sandbox="allow-scripts"` only, a nonce CSP, and results returned by `postMessage`, the run reported `image-alt`, `label`, `color-contrast`, and the control rule `button-name`, with 0 nodes located in the parent page, and every selector resolved in the preview.

The spike was run against one sample document, so the selector-resolution result is not yet general (see Open Risks). This spike is the basis for the adopted approach below.

### Adopted approach

- **Visible preview (unchanged in purpose).** `iframe.srcdoc` = stamped sanitized HTML plus the preview CSP meta. `sandbox="allow-same-origin"` is the only token, so no script runs. The parent reads its `contentDocument` only for the keyboard checks, dark-pattern checks, and the overlay. The parent writes `data-phantom-*` attributes and one scoped `<style>` into it (Req 2.8-2.11).
- **Hidden Audit_Frame (new, one per scan).** Created by `runAxeInAuditFrame`: `srcdoc` = `buildAuditSrcdoc(stampedHtml, nonce, axeSource)`, `sandbox="allow-scripts"` as its only token (never `allow-same-origin`, `allow-forms`, `allow-popups`, `allow-top-navigation`), positioned `position:absolute; left:-10000px; top:0; border:0` with `width` equal to the preview's current width and a fixed height. It is off-screen but not `display:none`, because `display:none` would make axe skip layout and color-contrast evaluation (Req 2.15-2.16).
- **Same input in both frames.** Both receive the output of `prepareDocument`, so `data-pd-id` values match one to one (Req 2.19).
- **Runner.** Inside the Audit_Frame, the nonce'd runner calls `axe.run(document)` in the frame's own realm, where `instanceof` works. For each violation node it posts `{ stampedId, ruleId, impact, help, target, failureSummary, htmlSnippet }`. `stampedId` is read from the node's `data-pd-id` attribute. The axe `target` selector is passed along for display only (Req 2.20).
- **Parent protocol.** The parent listens for `message` events on `window` and, for each event:
  1. ignores it (no rejection, no error) unless `event.source === auditFrame.contentWindow`;
  2. ignores it unless `data.nonce` equals the current scan's nonce;
  3. validates the first remaining message with `validateAuditMessage` (`malformed-message` on a schema failure; `bad-nonce` is returned only by that function);
  4. uses only that first message and removes the listener, so later messages are ignored;
  5. ends the scan with `timeout` after 15 s without an accepted result. A frame that never loads also ends as `timeout`; `frame-load` is raised only when `contentWindow` is null right after insertion.
  `event.origin` is the string `"null"` for an opaque-origin sandboxed frame, so origin cannot be checked. Source identity and the nonce are the checks (Req 2.21-2.22). A `finally` block removes the frame and the listener on success, error, and timeout.
- **Failure handling.** `runAxeInAuditFrame` rejects with an `AuditFrameError`; `analyze` catches it and calls `.toAuditError()`. On any audit-frame failure `analyze` still runs the keyboard and dark-pattern checks and resolves to `{ status: "error", error, partialFindings }`, where `partialFindings` contains only those findings. The result is never a successful one and never contains fabricated axe findings, so Req 3.7 (an error result, not a success) holds. Req 12.4's "recoverable error" is the ledger notice, plus retry only for `timeout` or `frame-error` (or a rejected `analyze`); for `axe-error` the notice has the message and no retry (Req 2.23, 3.7, 7.12, 12.4).
- **Isolation of modules.** `keyboardChecks` and `darkPatternChecks` take the preview `Document` and return `LocatedFinding[]`. They do not import React. `axeAdapter` owns the frame lifecycle and mapping. Pure pieces (`stampIds`, `buildAuditSrcdoc`, `validateAuditMessage`, `mapAxeResultToFindings`) are unit-testable with a JSDOM-built `Document` or plain strings.

## Overlay Approach

- The overlay targets elements by Stamped_ID: for each `LocatedFinding` it resolves the element with `doc.querySelector('[data-pd-id="<stampedId>"]')` in the preview document. It never uses the axe `selector` string to locate elements. A finding whose stamped ID resolves to no element is a mapping error and is reported rather than silently dropped (Req 13.10).
- Per Req 4.9, the overlay sets and removes `data-phantom-*` attributes with `Element.prototype.setAttribute.call` and `Element.prototype.removeAttribute.call`, and finds elements with document-level `querySelector` on the preview document (by `data-pd-id`), not by calling methods on pasted elements.
- `overlay.applyOverlay` first calls `clearOverlay` (removes any existing `data-phantom-*` attributes and the single scoped `<style>` element; `data-pd-id` is not removed), then for each Finding in order sets `data-phantom-category="<category>"` and `data-phantom-index="<n>"` on its target element, and injects one `<style>` element with attribute selectors per category that draw a distinct outline/shape plus a generated `::before`/`::after` text label (e.g. "👻 Poltergeist", "📣 Banshee", "🎭 Mimic" — icon plus literal text, never color alone) (Req 6.5-6.6).
- Injecting `data-phantom-*` attributes is safe because the Sanitizer strips any pre-existing `data-phantom-*` and `data-pd-id` attributes before stamping, so only the overlay writes them (Req 2.24).
- All overlay-added decoration uses `pointer-events: none` so the underlying content stays scrollable and clickable (Req 6.7).
- Because the Overlay lives inside the iframe document itself (not a parent-positioned layer), it automatically stays attached to the correct elements across scroll and resize with no recalculation needed (Req 6.8).
- `selectFinding` toggles `data-phantom-selected` on at most one element at a time and the parent calls the native `scrollIntoView` on that element (Req 7.2-7.3).
- Every call to `applyOverlay` clears first, guaranteeing exactly one scoped `<style>` and no stale attributes after repeated scans (Req 6.9).
- Floating numbered badges (Req 6.10) are an optional parent-positioned enhancement added only if time remains after the above is verified; they read the same `data-phantom-index` attributes and are not required for the core overlay to function.

## Stable ID and Dedupe Strategy

- Element identity is the Stamped_ID (`data-pd-id`), which is stable because `stampIds` is deterministic for a given sanitized input. The display `selector` can differ between axe and the keyboard checks for the same element, so it is not used for identity.
- `deriveFindingId(ruleId, stampedId)` lives in `src/engine/findingId.ts`, the only place the format is built, and `analyze.ts` re-exports it. It combines the two with the fixed separator `` `${ruleId}::${stampedId}` `` so identical pairs always produce the identical ID, and scanning the same document twice yields identical IDs in identical order (Req 4.5).
- `dedupeFindings` groups by the pair `(ruleId, stampedId)` and keeps one Finding per group, so an axe-core finding and an equivalent keyboard-check finding on the same element collapse to one (Req 4.3-4.4). Property tests for dedupe generate `LocatedFinding` lists; P4 and P12 below apply to those.
- `dedupeFindings` is idempotent: `dedupeFindings(dedupeFindings(x))` equals `dedupeFindings(x)` (Req 4.6, P4).
- `orderFindings` sorts by the numeric Stamped_ID, which equals document order, then by `ruleId` as a tiebreaker (Req 4.7).

## Error Handling

| Stage | Trigger | Result |
|---|---|---|
| Input validation | empty/whitespace-only paste | `InputValidationError { kind: "empty" }`; previous document kept displayed (Req 1.6) |
| Input validation | paste exceeds 204,800 bytes UTF-8 | `InputValidationError { kind: "too-large", sizeBytes, limitBytes }`; previous document kept displayed (Req 1.7) |
| Sanitize | DOMPurify or defensive pass throws | `AuditError { stage: "sanitize" }`; error UI with retry; previous document kept displayed (Req 2.13) |
| Frame load | preview `contentDocument` null, or the audit frame's `contentWindow` is null right after insertion | `AuditError { stage: "frame-load", cause: "frame-load" }`; error UI with retry; no Findings shown for the preview case (Req 2.14). A frame that never loads and sends nothing ends as `timeout` instead |
| Audit frame | no accepted message within 15 s | `AuditError { stage: "axe", cause: "timeout" }`; frame removed; retry offered; `partialFindings` returned (Req 2.22-2.23) |
| Audit frame | message `event.source` is not the Audit_Frame `contentWindow` | Message ignored, no error raised; if no valid message follows, the scan ends as `timeout`. `bad-source` is not a rejection cause of `runAxeInAuditFrame`; never a success (Req 2.21) |
| Audit frame | message nonce differs from the scan nonce | Message ignored before validation; if no valid message follows, the scan ends as `timeout`. `bad-nonce` is only returned by `validateAuditMessage` (Req 2.21) |
| Audit frame | message fails schema validation (missing fields, wrong types) | `AuditError { cause: "malformed-message" }` (Req 2.23) |
| Audit frame | runner posts `axe-error`, or a `frame-error` message arrives | `AuditError { cause: "axe-error" }` or `"frame-error"`; frame removed (Req 2.23, 3.7) |
| Audit frame | second result message after the first accepted one | Ignored; only the first accepted message is used (Req 2.21) |
| Keyboard / dark-pattern checks | a check group throws (alone, or while axe also fails) | `AuditError { stage: "keyboard" or "dark-pattern" (the failed group; keyboard if both), cause: "frame-error" }`, `partialFindings` from the group that completed (never axe findings). Message: "The {keyboard\|dark-pattern\|keyboard and dark-pattern} checks could not finish on this HTML.{ The accessibility scan (axe) also failed.} Results may be incomplete. Try again." The specific axe cause is not kept in this rare case, because `AuditError` holds one cause |
| Mapping | a returned `data-pd-id` resolves to no element in the preview | `AuditError { stage: "axe", cause: "malformed-message" }` with a message naming the unresolved ID; no success result |

Every audit-frame outcome removes the frame and message listener in a `finally` block, so repeated scans never leave frames or listeners behind. A failed or timed-out scan never produces a `"success"` result (Req 3.7, 12.4).

UI states driven directly by `AuditResult`/loading flags: **loading** (Spirit Vision on, audit in flight, Req 7.11), **empty/no-findings** ("No automated findings detected in this scan. This is not proof of accessibility." plus the human-judgment note, Req 7.13, 12.7), **error** (message, plus retry only for `timeout`, `frame-error`, or a rejected `analyze`, and no retry for `axe-error`, Req 7.12; for an audit-frame failure the ledger shows a plain notice that the axe scan could not run, using the `AuditError` message, together with `partialFindings`, the usual limitations note, and retry only where the rule above allows; the Haunt Meter is hidden while the scan failed), **success** (ledger + overlay). Spirit Vision off always shows the "turn on Spirit Vision" prompt and no Findings (Req 6.11).

## Security and Privacy Design

- Sanitization order: DOMPurify first, then a defensive pass removing user-supplied `data-pd-id` and `data-phantom-*` attributes (so pasted HTML cannot forge PhantomDOM markers; `stampIds` then assigns every Stamped_ID and also removes any leftover `data-pd-id` first; Req 2.24), `script`, `on*` attributes, `base`, `iframe`/`object`/`embed`/plugins, every `meta[http-equiv]` element, `nonce` attributes, `javascript:`/`vbscript:`/non-image `data:` URLs, `target`/`formaction`/`formtarget` attributes, neutralized `form[action]`, external `http(s)`/`//` resource URLs, and CSS `@import`/external `url(...)` (Req 2.1-2.6). The function returns a new string; the input is never mutated (Req 2.7). DOMPurify's SANITIZE_DOM option is off so ids and names such as `close` or `location` survive; instead the sanitizer strips `name` from every `img` and `form` and calls DOM methods through the prototype (for example `Element.prototype.removeAttribute.call(el, ...)`), which protects the sanitizer and our own checks. Form controls keep their `name` and `id`, so a control named like a DOM member (such as `getAttribute`) still shadows it on its form; the sanitizer does not remove it, so every later reader or writer of pasted elements follows Req 4.9. Axe's internals can still throw on such a form, and the scan then ends as `AuditError(axe-error)`. This is a known limitation, documented in the README. Only names that axe itself calls on elements (for example `getAttribute`, as `name` or `id`) trigger it. Common colliding names (`submit`, `action`, `method`, `target`, `elements`, `length`, `reset`, `children`, `name`, `id`, `title`) used as `name` or `id` on a form control did not break axe in headless Chrome 158 and Edge 159, with and without the sanitizer: the audit returned findings and no AuditError. Other method names were not individually tested against axe. Separately, in those browsers DOMPurify removes a whole `<form>` with its controls when a control is named `attributes`, `removeAttribute`, or another member its clobbering check tests. jsdom keeps that form because it does not implement named-property clobbering, so jsdom tests cannot show this behavior. The user-facing message says the axe scan failed, the other checks still ran, retrying will probably give the same result, and simplifying the markup may help.
- Order of operations: `sanitize` (removes script, nonce attributes, meta http-equiv, handlers) → `stampIds` → build documents. The nonce'd scripts are added by `buildAuditSrcdoc` after sanitization, so no user-supplied script can carry the nonce, and a pasted `nonce` attribute is removed before stamping (Req 2.2, 13.9).
- Preview document CSP (injected as a `<meta>` tag): `default-src 'none'; style-src 'unsafe-inline'; img-src data:;` (Req 2.11). Preview `sandbox="allow-same-origin"` only (Req 2.9).
- Audit_Frame CSP: `default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src 'nonce-<N>';` (Req 2.17). `sandbox="allow-scripts"` only (Req 2.15). No `connect-src` is granted, so `default-src 'none'` blocks network (Req 12.9).
- Nonce: 16 bytes from `crypto.getRandomValues`, base64-encoded, generated per scan, never reused, never persisted. It is embedded in the CSP, the three script tags, and every message, and checked by the parent.
- The bundled axe-core source is embedded as inline text inside a `<script nonce>` element. Any `</script` sequence in the source is escaped (e.g. `<\/script`) so the HTML parser cannot end the block early.
- Why `allow-scripts` is acceptable on the Audit_Frame: it is never combined with `allow-same-origin`, so the frame has an opaque origin and cannot reach the parent's DOM, cookies, or storage. The CSP only allows scripts bearing the per-scan nonce, and only the bundled axe-core source and our runner carry it. The only user-derived content is HTML that was sanitized (no script, no handlers, no `javascript:` URLs) before stamping, and CSP blocks any script that does not carry the nonce even if sanitization missed one. The frame can only talk to the parent through `postMessage`, which the parent validates by `event.source` and nonce. The frame is destroyed after each scan.
- Never allowed anywhere: `allow-scripts` together with `allow-same-origin` in the same `sandbox` attribute (Req 2.10).
- No `fetch`/`XHR`/WebSocket calls anywhere in the app after initial load; no `localStorage`/`sessionStorage`/cookies used for user HTML; no analytics, remote fonts, or secrets (Req 12.1-12.3).

## Design Tokens and Contrast Check

- `src/styles/tokens.css` defines the CSS variables listed in `.kiro/steering/design.md` (background, surfaces, border, text, category colors, warning/success/focus).
- `contrast.ts` exports `DESIGN_TOKEN_TEXT_PAIRS: TokenPair[]`, the fixed list of every foreground/background pair actually used for interface text.
- A unit test iterates `DESIGN_TOKEN_TEXT_PAIRS` and asserts `contrastRatio(fg, bg) >= 4.5` for each, printing the failing pair name and ratio if not (Req 10.3-10.5).

## Testing Strategy

**Security tests (unit)**: pasted `<script>`, `<script nonce="...">` (including a guessed or copied nonce), and `<meta http-equiv>` are each removed by `sanitize`, and the output of `prepareDocument` contains none of them, before any stamping or frame construction (Req 13.9). Pasted forged `data-pd-id` and `data-phantom-category`/`-index`/`-selected` attributes are removed by `sanitize`, and after `prepareDocument` every `data-pd-id` equals the element's document-order position (Req 13.12). `buildAuditSrcdoc` output has exactly the CSP string and `script-src 'nonce-<N>'` for the given nonce; the sandbox composition helper never returns `allow-scripts` together with `allow-same-origin`; closing script sequences inside the axe source string are escaped.

**Stamping tests (unit)**: `stampIds` output is deterministic for the same input; ids are `1..n` in document order across every element; stamping already-stamped input yields the same output (idempotent); a user-supplied `data-pd-id` (including a duplicate or non-numeric value) is overwritten, so no two elements share an ID and none collides with user markup.

**Analyze tests (jsdom)**: pass a fake audit-frame runner through the fourth argument, `analyze(doc, html, width, { runAxe: fake })`, so success, axe-failure, and check-group-failure results are tested without a real frame.

**Audit protocol tests (unit, with a fake frame and message events)**: wrong `source` ignored; wrong nonce ignored; malformed message gives `malformed-message`; second result ignored; no message within the (shortened) timeout gives `timeout`; the frame and listener are removed in every outcome; an `axe-error` message gives an error result, never a success.

**Mapping test**: for each sample, every `data-pd-id` returned by `mapAxeResultToFindings` input (from a recorded or browser-captured axe result) resolves to exactly one element in the stamped preview document (Req 13.10).

**Unit tests**: sanitizer removal of each unsafe construct category; fixed sample-document heuristic firing (Grimmart fires all three, Lantern fires zero); confirm-shaming phrase list boundaries (neutral text does not fire); keyboard-rule-set constant membership; sandbox attribute string composition; empty-findings export text; design-token contrast pairs; core UI flows (sample selection, paste dialog validation, Spirit Vision toggling exposes/hides findings, keyboard operability of the switch and dialogs).

**Component tests**: `FindingCard` renders `htmlSnippet`/`evidence` as text (never as HTML); filter controls narrow the ledger and report shown/total counts; loading/error/no-findings/success states render correctly from a given `AuditResult`.

**Cross-realm browser check**: the existing spike runner `scripts/axeIframeSpike/cdpRun.mjs` is reused (updated to exercise the production Audit_Frame path). It drives headless Chrome and Edge over the DevTools protocol. It is not Playwright. It records browser versions and whether the audit reports the expected rules with 0 nodes in the parent page; if it is not run, that is recorded as not run (Req 13.11, 14.10). `scripts/axeIframeSpike/README.md` is updated with the spike findings (Req 14.11).

**Clobbering tests (Req 4.9)**: jsdom does not implement named-property clobbering, so tests with form controls named `getAttribute`, `hasAttribute`, `querySelectorAll`, `matches`, `children`, and `attributes` are regression tests only and not proof; proof comes from the live srcdoc iframe check in headless Chrome and Edge. The sanitizer behaves differently there: DOMPurify removes the whole form when a control is named `attributes` or `removeAttribute`, but jsdom keeps it, so jsdom tests must not assert either outcome as proof. Reusing `scripts/axeIframeSpike/clobberProbe.html` and `.js`.

**Browser/manual checks** (per `.kiro/steering/testing.md`): axe run against the real audit frame output for the preview document; overlay correctness after scroll/resize/repeated scans; click-to-scroll-and-highlight; keyboard-only path through the whole demo; `prefers-reduced-motion` disabling animation; self-audit of PhantomDOM's own UI with axe (Playwright only if installed; otherwise explicitly recorded as not run, per Req 11.12-11.14).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

All property tests use fast-check with a fixed seed, minimum 100 iterations, and are tagged `Feature: phantomdom, Property {n}: {text}`. Counterexamples are logged under "PBT counterexamples" in `docs/KIRO_USAGE.md`.

### Property 1: Contrast ratio is symmetric, bounded, and reflexive

For any two valid hex colors `a` and `b`, `contrastRatio(a, b)` equals `contrastRatio(b, a)`, lies in `[1, 21]`, and equals `1` when `a` equals `b`.

**Validates: Requirements 10.1, 10.4, 13.2**

### Property 2: Meter score is bounded, zero for no findings, and monotonic

For any list of Findings, `meterScore(findings)` is an integer in `[0, 100]`, equals `0` for an empty list, and `meterScore(findings + [f])` is greater than or equal to `meterScore(findings)` for any additional Finding `f`.

**Validates: Requirements 8.1, 8.2, 8.3, 13.3**

### Property 3: Export is deterministic with one requirement per distinct rule ID

For any list of Findings, `exportMarkdown(findings, opts)` called twice produces byte-identical output, and the output contains exactly one requirement block for each distinct `ruleId` present in `findings`.

**Validates: Requirements 9.4, 9.9, 9.10, 13.4**

### Property 4: Dedupe is idempotent

For any list of Findings, `dedupeFindings(dedupeFindings(findings))` equals `dedupeFindings(findings)`.

**Validates: Requirements 4.6, 13.5**

### Property 5: Sanitize removes unsafe content without mutating its input

For any generated HTML string, `sanitize(html)` contains no `script` elements, no attributes beginning with `on`, no `data-pd-id` attributes, no attributes beginning with `data-phantom-`, and no `javascript:` URLs, and the original `html` argument is unchanged after the call.

**Validates: Requirements 2.2, 2.3, 2.7, 13.6**

### Property 6: Axe violation mapping preserves fields losslessly

For any generated list of raw axe node results, `mapAxeResultToFindings(raw)` produces one LocatedFinding per raw entry whose `ruleId`, `selector`, and `evidence` are derived directly from that entry's `ruleId`, `target`, and `failureSummary`, and whose `stampedId` equals that entry's `stampedId`.

**Validates: Requirements 3.2**

### Property 7: Keyboard/focus rule IDs map to Banshee, all others to Poltergeist

For any rule ID, `categoryForRuleId(ruleId)` returns `"banshee"` if and only if the rule ID is a member of `KEYBOARD_FOCUS_RULE_IDS`, and `"poltergeist"` otherwise.

**Validates: Requirements 3.3, 3.4**

### Property 8: Missing axe impact defaults to minor severity

For any raw axe node result whose `impact` is `null` or `undefined`, the mapped Finding's `severity` is `"minor"`.

**Validates: Requirements 3.5**

### Property 9: Axe failure never yields a success result

For any simulated audit-frame failure (timeout, malformed message, or axe error), `analyze` resolves to `{ status: "error", ... }` and never to a `"success"` result for that call, and its `partialFindings` contain no axe findings.

**Validates: Requirements 3.7**

### Property 10: Positive tabindex is flagged, non-positive is not

For any element with a `tabindex` attribute, `findPositiveTabindexFindings` flags it with `phantom-positive-tabindex` if and only if the parsed integer value is greater than `0`.

**Validates: Requirements 4.1**

### Property 11: Non-native, non-focusable role=button/link elements are flagged

For any generated element with `role="button"` or `role="link"`, varying whether it is a native focusable element and its `tabindex` value, `findRoleNotFocusableFindings` flags it with `phantom-role-not-focusable` if and only if it is not a native `button`/`a[href]`/`input` and has no `tabindex` of `0` or greater.

**Validates: Requirements 4.2**

### Property 12: Duplicate rule-ID-and-target findings collapse to one

For any list of LocatedFindings containing one or more groups that share the same `(ruleId, stampedId)` pair, `dedupeFindings` returns exactly one entry per distinct `(ruleId, stampedId)` pair.

**Validates: Requirements 4.3, 4.4**

### Property 13: Finding IDs and ordering are stable across repeated scans

For any document, running the merge/dedupe/order/ID-assignment stage twice on the same raw check results (the audit-frame result is supplied by a stub in the property test) produces two Finding lists with identical `id` values in identical order.

**Validates: Requirements 4.5, 4.7**

### Property 14: Pre-checked opt-in heuristic fires exactly on checked-and-marketing-labeled checkboxes

For any generated checkbox with an independently random `checked` state and an independently random label (containing or not containing a marketing term), `findPrecheckedOptInFindings` reports `phantom-prechecked-optin` for it if and only if the checkbox is checked and its label contains a marketing term.

**Validates: Requirements 5.2, 5.11, 5.12**

### Property 15: Urgency-cue heuristic fires exactly on timer-or-count patterns paired with an urgency word

For any generated text combining a random time-like or "only N left" token with a random presence/absence of an urgency word, `findUrgencyCueFindings` reports `phantom-urgency-cue` for it if and only if an urgency word is present alongside the pattern.

**Validates: Requirements 5.4, 5.13**

### Property 16: Mimic findings always carry the suspected shape

For any Finding produced by any of the three dark-pattern heuristics on any generated input, the Finding has `suspected === true`, `severity === "suspected"`, `explanation` starting with `"Possible pattern: heuristic, verify manually."`, and `evidence` containing the exact triggering text or attribute value.

**Validates: Requirements 5.5, 5.6, 5.7, 5.8**

### Property 17: Export fence length and escaping are safe for any evidence

For any generated evidence string containing arbitrary runs of backticks and Markdown control characters, `fenceFor(evidence)` is strictly longer than the longest backtick run in `evidence`, and `escapeMarkdown` applied to document-derived text leaves no unescaped Markdown control character in the output.

**Validates: Requirements 9.5, 9.6**

### Property 18: Mimic-derived export requirements always carry the review disclaimer

For any Finding with `category === "mimic"`, the exported requirement text for its `ruleId` contains the exact phrase `"Possible pattern: heuristic, verify manually."`

**Validates: Requirements 9.7**

### Property 19: (Optional) Stamping is deterministic, unique, and idempotent

For any sanitized HTML string, including strings that already contain arbitrary `data-pd-id` attributes, `stampIds(html)` called twice returns identical output, every element in the output has a `data-pd-id`, the values are pairwise distinct and equal `1..n` in document order, and `stampIds(stampIds(html))` equals `stampIds(html)`.

**Validates: Requirements 2.19, 13.10**

*Optional: the example-based stamping unit tests above already cover the main cases. Add this property if time permits; it does not change P1 to P18.*

**Reflection note:** property 16 subsumes the per-heuristic output-shape checks that would otherwise be duplicated across Properties 14/15 (suspected/severity/explanation/evidence), so those remain scoped to firing-condition correctness only. Property 13 combines what would otherwise be two near-identical determinism properties (ID stability and ordering stability) since both describe the same "repeat the scan, get the same arrangement" behavior. Property 3 combines the one-per-ruleId and byte-identical-repeat requirements (9.4/9.9/9.10) because both are facets of exporter determinism. Confirm-shaming (Req 5.3/5.14) and the Grimmart/Lantern fixed-sample checks (Req 5.9/5.10) and the empty-sandbox/empty-export cases are intentionally left to unit/example tests rather than duplicated here, per the prework classification above.

## Open Risks and Assumptions

- **Audit frame layout can differ from the preview**: the frame is given the preview's width at scan time, but fonts, scrollbars, and later resizes can change layout, so color-contrast and other layout-dependent results may differ slightly from what the user sees.
- **Selector and mapping evidence is thin**: the spike resolved selectors on one sample document in Chrome 158 and Edge 159 only. Stamped-ID mapping is tested per sample, but pasted documents with unusual structure are not covered, and other browsers are untested.
- **Payload size**: each scan builds an Audit_Frame `srcdoc` of roughly 650 KB (axe-core minified plus the document, up to the 200 KB input limit), a per-scan memory and parse cost.
- **axe configuration drift**: an axe-core version upgrade can change rule IDs, impacts, and message shape. `KEYBOARD_FOCUS_RULE_IDS` and the runner's field extraction must be rechecked after any upgrade. Default axe rules and options are used and not tuned.
- **Opaque origin**: messages from the sandboxed Audit_Frame have `event.origin === "null"`, so origin cannot authenticate them. Security depends on `event.source`, the per-scan nonce, and schema validation. Other code in the page that can obtain the frame's window could in principle post messages; the nonce is only known to the frame and the parent.
- **Playwright availability**: the self-audit (Req 11.12-11.14) and any automated browser checks run only if Playwright is installed; otherwise the KIRO_USAGE_Log and README record that browser results were not run, per the testing steering. The cross-realm check does not use Playwright (Req 13.11).
- **axe-core rule set stability**: `KEYBOARD_FOCUS_RULE_IDS` is a hand-maintained constant; an axe-core version upgrade could introduce new keyboard-related rule IDs not yet in the set, miscategorizing them as Poltergeist until updated.
- **Heuristic false positives/negatives**: the three dark-pattern heuristics are intentionally simple pattern matches; wording outside the defined phrase/term lists will not be detected, and this limitation is stated in the UI and export per Req 5, 12.6.
- **Meter formula**: the exact weighting of severity-to-score is an implementation detail not fixed by requirements beyond the bounds/monotonicity in Property 2; it will be chosen during implementation and documented in code comments.
