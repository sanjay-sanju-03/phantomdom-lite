import axeSource from "axe-core/axe.min.js?raw";
import { suggestedFixFor } from "./fixes";
import type {
  AuditError,
  AuditErrorCause,
  AuditFrameMessage,
  Category,
  LocatedFinding,
  RawAxeNodeResult,
  Severity,
} from "./types";

/** Hand-maintained set of axe rule IDs that map to the Banshee (keyboard and focus) category. */
export const KEYBOARD_FOCUS_RULE_IDS: ReadonlySet<string> = new Set([
  "tabindex",
  "focus-order-semantics",
  "scrollable-region-focusable",
  "nested-interactive",
  "frame-focusable-content",
  "accesskeys",
]);

export function categoryForRuleId(ruleId: string): "banshee" | "poltergeist" {
  return KEYBOARD_FOCUS_RULE_IDS.has(ruleId) ? "banshee" : "poltergeist";
}

const NAMED_IMPACTS: ReadonlySet<unknown> = new Set(["minor", "moderate", "serious", "critical"]);

/** A missing or unrecognized impact defaults to "minor" (Req 3.5). Axe findings are never "suspected". */
function severityForImpact(impact: RawAxeNodeResult["impact"]): Severity {
  return NAMED_IMPACTS.has(impact) ? (impact as Severity) : "minor";
}

/**
 * Deterministic ID from rule ID and Stamped_ID. analyze.ts (task 10) specifies
 * `deriveFindingId` with the same `ruleId::stampedId` format.
 */
function findingId(ruleId: string, stampedId: string): string {
  return `${ruleId}::${stampedId}`;
}

/**
 * Pure mapping of axe violation nodes to findings, one per node. The Stamped_ID
 * locates the element; `selector` is the axe target path, for display only.
 */
export function mapAxeResultToFindings(raw: RawAxeNodeResult[]): LocatedFinding[] {
  return raw.map((node) => ({
    stampedId: node.stampedId,
    finding: {
      id: findingId(node.ruleId, node.stampedId),
      ruleId: node.ruleId,
      category: categoryForRuleId(node.ruleId) satisfies Category,
      severity: severityForImpact(node.impact),
      suspected: false,
      title: node.help,
      explanation: node.help,
      evidence: node.failureSummary,
      selector: node.target.join(" "),
      htmlSnippet: node.htmlSnippet,
      suggestedFix: suggestedFixFor(node.ruleId),
    },
  }));
}

// ---------------------------------------------------------------------------
// Audit_Frame support (Req 2.15 to 2.20, 12.9)
// ---------------------------------------------------------------------------

/** The real axe-core source, imported once as a string. Passed to `buildAuditSrcdoc` by `runAxeInAuditFrame`. */
export const REAL_AXE_SOURCE: string = axeSource;

/** The only sandbox token of the Audit_Frame. Never combined with `allow-same-origin` (Req 2.15). */
export const AUDIT_SANDBOX = "allow-scripts";

/** Fixed audit frame height in px. Only the width follows the preview. */
export const AUDIT_FRAME_HEIGHT_PX = 800;

/** Audit_Frame CSP without the script-src part (Req 2.17). `default-src 'none'` blocks all network access (Req 12.9). */
const AUDIT_CSP_BASE = "default-src 'none'; style-src 'unsafe-inline'; img-src data:;";

/** Maximum characters of an element's HTML sent back as `htmlSnippet`. */
const SNIPPET_MAX_CHARS = 300;

/** New base64 nonce from 16 random bytes. Call once per scan (Req 2.16). */
export function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

/**
 * Off-screen, not `display:none`, so axe still evaluates layout and color contrast (Req 2.18).
 * Width equals the preview width.
 */
export function auditFrameStyle(previewWidthPx: number): string {
  const width = Number.isFinite(previewWidthPx) && previewWidthPx > 0 ? Math.round(previewWidthPx) : 800;
  return `position:absolute;left:-10000px;top:0;width:${width}px;height:${AUDIT_FRAME_HEIGHT_PX}px;border:0`;
}

/** A JS string literal that is safe inside a script element: `<` is written as \u003c. */
function jsStringLiteral(value: string): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

/** Inline script text must never contain a closing script tag or an HTML comment opener. */
function escapeScriptText(source: string): string {
  return source.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");
}

/** Error hook: reports a script error in the frame as one `frame-error` message. */
function errorHookSource(nonce: string): string {
  return (
    `(function(){var N=${jsStringLiteral(nonce)};` +
    `window.addEventListener("error",function(e){` +
    `parent.postMessage({kind:"frame-error",nonce:N,message:String(e&&e.message)},"*");` +
    `});})();`
  );
}

/**
 * Runner: runs inside the frame, in the frame's own realm. Posts exactly one `axe-result` or `axe-error`
 * message. The stamped id is read through Element.prototype because a pasted form can shadow `getAttribute`.
 */
function runnerSource(nonce: string): string {
  return (
    `(function(){` +
    `if(window.__pdAuditStarted){return;}window.__pdAuditStarted=true;` +
    `var N=${jsStringLiteral(nonce)};var MAX=${SNIPPET_MAX_CHARS};` +
    `var getAttr=Element.prototype.getAttribute;var done=false;` +
    `function post(m){if(done){return;}done=true;parent.postMessage(m,"*");}` +
    `function fail(e){post({kind:"axe-error",nonce:N,name:String(e&&e.name||"Error"),message:String(e&&e.message||e)});}` +
    `try{` +
    `axe.run(document,{elementRef:true}).then(function(out){` +
    `try{var nodes=[];` +
    `out.violations.forEach(function(v){v.nodes.forEach(function(n){` +
    `var id=n.element?getAttr.call(n.element,"data-pd-id"):null;` +
    `nodes.push({stampedId:id===null||id===undefined?"":String(id),ruleId:String(v.id),` +
    `impact:n.impact||v.impact||null,help:String(v.help),` +
    `target:(n.target||[]).map(function(t){return String(t);}),` +
    `failureSummary:String(n.failureSummary||""),htmlSnippet:String(n.html||"").slice(0,MAX)});});});` +
    `post({kind:"axe-result",nonce:N,nodes:nodes});}catch(e){fail(e);}` +
    `},fail);` +
    `}catch(e){fail(e);}` +
    `})();`
  );
}

/** DOM members read from their prototypes so form-element and document clobbering cannot replace them (Req 4.9). */
const auditDom = {
  documentElement: protoDescriptor(Document.prototype, "documentElement").get,
  outerHTML: protoDescriptor(Element.prototype, "outerHTML").get,
  setTextContent: protoDescriptor(Node.prototype, "textContent").set,
};

function protoDescriptor(proto: object, property: string): { get?: () => unknown; set?: (value: string) => void } {
  const descriptor = Object.getOwnPropertyDescriptor(proto, property);
  if (descriptor === undefined) {
    throw new Error(`DOM accessor "${property}" is unavailable.`);
  }
  return descriptor as { get?: () => unknown; set?: (value: string) => void };
}

function readHtml(doc: Document): string {
  const root = auditDom.documentElement?.call(doc) as Element;
  return (auditDom.outerHTML?.call(root) as string) ?? "";
}

function createScript(doc: Document, nonce: string, text: string): Element {
  const script = Document.prototype.createElement.call(doc, "script");
  Element.prototype.setAttribute.call(script, "nonce", nonce);
  auditDom.setTextContent?.call(script, escapeScriptText(text));
  return script;
}

/**
 * Builds the Audit_Frame document from the stamped HTML. The stamped elements are kept as they are. The CSP meta
 * becomes the first child of `head`, and the three nonce'd scripts (error hook, axe source, runner) are appended at
 * the end of `body`. Pasted elements are touched only through prototype calls (Req 4.9).
 */
export function buildAuditSrcdoc(stampedHtml: string, nonce: string, axeSource: string): string {
  const doc = new DOMParser().parseFromString(stampedHtml, "text/html");
  const head = Document.prototype.getElementsByTagName.call(doc, "head")[0];
  const body = Document.prototype.getElementsByTagName.call(doc, "body")[0];
  const root = auditDom.documentElement?.call(doc) as Element;

  const meta = Document.prototype.createElement.call(doc, "meta");
  Element.prototype.setAttribute.call(meta, "http-equiv", "Content-Security-Policy");
  Element.prototype.setAttribute.call(meta, "content", `${AUDIT_CSP_BASE} script-src 'nonce-${nonce}';`);
  Node.prototype.insertBefore.call(head, meta, firstChildOf(head));

  const container = body ?? root;
  for (const text of [errorHookSource(nonce), axeSource, runnerSource(nonce)]) {
    Node.prototype.appendChild.call(container, createScript(doc, nonce, text));
  }
  return "<!DOCTYPE html>\n" + readHtml(doc);
}

const firstChildGetter = protoDescriptor(Node.prototype, "firstChild").get;

function firstChildOf(node: Node): Node | null {
  return (firstChildGetter?.call(node) as Node | null) ?? null;
}

// ---------------------------------------------------------------------------
// Message validation and frame lifecycle (Req 2.21 to 2.23, 3.1, 3.7)
// ---------------------------------------------------------------------------

/** Default time a scan may take before it ends with cause `timeout` (Req 2.22). */
export const AUDIT_TIMEOUT_MS = 15000;

const IMPACTS: ReadonlySet<unknown> = new Set(["minor", "moderate", "serious", "critical"]);

/** Recoverable, plain-language messages. None of them claims success. */
const CAUSE_MESSAGES: Record<AuditErrorCause, string> = {
  timeout: "The audit did not finish in time, so no results are shown. Try again.",
  "bad-source": "The audit could not complete because a message came from an unexpected source. Try again.",
  "bad-nonce": "The audit could not complete because a message failed its security check. Try again.",
  "malformed-message": "The audit could not complete because it returned an unreadable result. Try again.",
  "axe-error":
    "The accessibility scan (axe) failed on this HTML. The other checks still ran. Retrying will probably give the same result. Simplifying the markup may help, for example, form controls named like browser methods such as getAttribute can break axe.",
  "frame-error": "The audit could not complete because its hidden page reported a script error. Try again.",
  "frame-load": "The audit could not complete because its hidden page failed to load. Try again.",
  sanitize: "The audit could not complete because the HTML could not be prepared. Try again.",
};

/** Rejection value of `runAxeInAuditFrame`. `toAuditError()` gives the plain data shape of types.ts. */
export class AuditFrameError extends Error {
  readonly cause: AuditErrorCause;
  readonly stage: AuditError["stage"];

  constructor(cause: AuditErrorCause, detail?: string, stage: AuditError["stage"] = "axe") {
    super(detail === undefined || detail === "" ? CAUSE_MESSAGES[cause] : `${CAUSE_MESSAGES[cause]} (${detail})`);
    this.name = "AuditFrameError";
    this.cause = cause;
    this.stage = stage;
  }

  toAuditError(): AuditError {
    return { stage: this.stage, cause: this.cause, message: this.message };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function readNode(value: unknown): RawAxeNodeResult | null {
  if (!isRecord(value) || Array.isArray(value)) return null;
  const { stampedId, ruleId, impact, help, target, failureSummary, htmlSnippet } = value;
  if (!isString(stampedId) || !isString(ruleId) || !isString(help)) return null;
  if (!isString(failureSummary) || !isString(htmlSnippet)) return null;
  if (impact !== null && impact !== undefined && !IMPACTS.has(impact)) return null;
  if (!Array.isArray(target) || !target.every(isString)) return null;
  return {
    stampedId,
    ruleId,
    impact: impact as RawAxeNodeResult["impact"],
    help,
    target: [...target] as string[],
    failureSummary,
    htmlSnippet,
  };
}

/**
 * Pure schema and nonce check. Returns the typed message, or the cause of the failure.
 * Never throws: any exception while reading `data` (for example a throwing getter) is `malformed-message`.
 */
export function validateAuditMessage(data: unknown, expectedNonce: string): AuditFrameMessage | AuditErrorCause {
  try {
    if (!isRecord(data) || Array.isArray(data)) return "malformed-message";
    const { kind, nonce } = data;
    if (!isString(nonce)) return "malformed-message";
    if (nonce !== expectedNonce) return "bad-nonce";
    if (kind === "axe-result") {
      const rawNodes = data.nodes;
      if (!Array.isArray(rawNodes)) return "malformed-message";
      const nodes: RawAxeNodeResult[] = [];
      for (const rawNode of rawNodes) {
        const node = readNode(rawNode);
        if (node === null) return "malformed-message";
        nodes.push(node);
      }
      return { kind, nonce, nodes };
    }
    if (kind === "axe-error") {
      const { name, message } = data;
      if (!isString(name) || !isString(message)) return "malformed-message";
      return { kind, nonce, name, message };
    }
    if (kind === "frame-error") {
      const { message } = data;
      if (!isString(message)) return "malformed-message";
      return { kind, nonce, message };
    }
    return "malformed-message";
  } catch {
    return "malformed-message";
  }
}

/** Options for `runAxeInAuditFrame`. Everything except `timeoutMs` exists for tests. */
export interface RunAxeOptions {
  /** Default 15000. */
  timeoutMs?: number;
  /** Test only. A fresh nonce is generated per scan when omitted. */
  nonce?: string;
  /** Test only. Defaults to the bundled axe-core source. */
  axeSource?: string;
  /** Where the frame is appended. Defaults to `doc.body`. */
  container?: Element;
  /** Document that creates the frame. Defaults to `document`. */
  doc?: Document;
  /** Test only. Called with the frame right after it is appended. */
  onFrame?: (frame: HTMLIFrameElement) => void;
}

/** Reads `data.nonce` without throwing, so unknown senders can be ignored before validation. */
function nonceOf(data: unknown): unknown {
  try {
    return isRecord(data) ? data.nonce : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Runs axe-core on the stamped HTML in a hidden, sandboxed Audit_Frame and resolves with the raw violation nodes.
 * Only the first message from the frame that carries this scan's nonce is used. Messages from other sources or
 * with another nonce are ignored. Every failure rejects with an `AuditFrameError`; a partial result is never returned.
 * The frame, the listener and the timer are removed on success, error and timeout.
 */
export async function runAxeInAuditFrame(
  stampedHtml: string,
  previewWidthPx: number,
  options: RunAxeOptions = {},
): Promise<RawAxeNodeResult[]> {
  const doc = options.doc ?? document;
  const nonce = options.nonce ?? generateNonce();
  const timeoutMs = options.timeoutMs ?? AUDIT_TIMEOUT_MS;
  let frame: HTMLIFrameElement | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let listener: ((event: MessageEvent) => void) | undefined;

  try {
    return await new Promise<RawAxeNodeResult[]>((resolve, reject) => {
      const created = doc.createElement("iframe");
      frame = created;
      listener = (event: MessageEvent) => {
        if (event.source === null || event.source !== created.contentWindow) return;
        if (nonceOf(event.data) !== nonce) return;
        // First accepted message ends the scan. Later ones are ignored because the listener is removed.
        if (listener !== undefined) window.removeEventListener("message", listener);
        const message = validateAuditMessage(event.data, nonce);
        if (typeof message === "string") {
          reject(new AuditFrameError(message));
        } else if (message.kind === "axe-result") {
          resolve(message.nodes);
        } else if (message.kind === "axe-error") {
          reject(new AuditFrameError("axe-error", `${message.name}: ${message.message}`));
        } else {
          reject(new AuditFrameError("frame-error", message.message));
        }
      };
      window.addEventListener("message", listener);
      timer = setTimeout(() => reject(new AuditFrameError("timeout")), timeoutMs);

      // The sandbox is set before srcdoc so the document never loads unsandboxed.
      created.setAttribute("sandbox", AUDIT_SANDBOX);
      created.setAttribute("title", "PhantomDOM audit frame (hidden)");
      created.setAttribute("aria-hidden", "true");
      created.setAttribute("tabindex", "-1");
      created.setAttribute("style", auditFrameStyle(previewWidthPx));
      created.setAttribute("srcdoc", buildAuditSrcdoc(stampedHtml, nonce, options.axeSource ?? REAL_AXE_SOURCE));
      (options.container ?? doc.body).appendChild(created);
      options.onFrame?.(created);
      if (created.contentWindow === null) {
        reject(new AuditFrameError("frame-load", undefined, "frame-load"));
      }
    });
  } catch (error) {
    if (error instanceof AuditFrameError) throw error;
    throw new AuditFrameError("frame-error", error instanceof Error ? error.message : undefined);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (listener !== undefined) window.removeEventListener("message", listener);
    try {
      (frame as HTMLIFrameElement | null)?.remove();
    } catch {
      // Removal failed; nothing more can be done.
    }
  }
}
