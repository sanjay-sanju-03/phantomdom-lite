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

export interface AuditError {
  stage: "sanitize" | "frame-load" | "axe" | "keyboard" | "dark-pattern";
  /** User-facing, recoverable. */
  message: string;
}

export type AuditResult =
  | { status: "success"; findings: Finding[] }
  | { status: "error"; error: AuditError };

export interface RawAxeNodeResult {
  ruleId: string;
  impact: "minor" | "moderate" | "serious" | "critical" | null | undefined;
  help: string;
  /** axe target selector path. */
  target: string[];
  failureSummary: string;
}

export interface SanitizeResult {
  html: string;
}

export type InputValidationError =
  | { kind: "empty" }
  | { kind: "too-large"; sizeBytes: number; limitBytes: number };
