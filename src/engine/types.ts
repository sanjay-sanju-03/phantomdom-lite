export type Category = "poltergeist" | "banshee" | "mimic";

export type Severity = "critical" | "serious" | "moderate" | "minor" | "suspected";

export interface Finding {
  /** Derived from ruleId + target selector, stable across repeat scans. */
  id: string;
  ruleId: string;
  category: Category;
  severity: Severity;
  /** True only for Mimic findings. */
  suspected: boolean;
  title: string;
  explanation: string;
  /** Raw quoted text/attribute; rendered as text, never HTML. */
  evidence: string;
  /** Stable target selector within the audited document. */
  selector: string;
  /** Rendered as text, never HTML. */
  htmlSnippet: string;
  /** Static text from fixes.ts. */
  suggestedFix: string;
}

/**
 * A Finding plus the Stamped_ID of its target element. Engine-internal pairing so the
 * Finding shape stays unchanged. `selector` on Finding is for display only.
 */
export interface LocatedFinding {
  finding: Finding;
  /** Value of the data-pd-id attribute on the target element. */
  stampedId: string;
}
export type AuditErrorCause =
  /** No result message within 15 s. */
  | "timeout"
  /** Message event.source differs from auditFrame.contentWindow. */
  | "bad-source"
  /** Message nonce differs from the current scan's nonce. */
  | "bad-nonce"
  /** Schema validation failed. */
  | "malformed-message"
  /** Runner reported an axe-core error. */
  | "axe-error"
  /** Frame reported a script error or never booted. */
  | "frame-error"
  /** Preview or audit frame failed to load. */
  | "frame-load"
  | "sanitize";
export interface AuditError {
  stage: "sanitize" | "frame-load" | "axe" | "keyboard" | "dark-pattern";
  cause: AuditErrorCause;
  /** User-facing, recoverable. */
  message: string;
}

export type AuditResult =
  | { status: "success"; findings: LocatedFinding[] }
  /** `partialFindings` holds only keyboard and dark-pattern findings, never axe findings. `[]` when none ran or none were found. */
  | { status: "error"; error: AuditError; partialFindings: LocatedFinding[] };

/** One axe violation node as returned by the Audit_Frame runner. */
export interface RawAxeNodeResult {
  /** data-pd-id of the node; the identity used to locate it in the preview. */
  stampedId: string;
  ruleId: string;
  impact: "minor" | "moderate" | "serious" | "critical" | null | undefined;
  help: string;
  /** axe target selector path, kept for display only. */
  target: string[];
  failureSummary: string;
  /** Truncated outerHTML, rendered as text. */
  htmlSnippet: string;
}
/** postMessage schema, Audit_Frame to parent. Every message carries the per-scan nonce. */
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
