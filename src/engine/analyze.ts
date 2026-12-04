/**
 * Analyzer: runs the axe scan (Audit_Frame), the keyboard checks and the dark-pattern checks, then merges, dedupes,
 * collapses equivalent findings, orders, and assigns stable ids (Req 3.7, 4.3 to 4.7, 12.4).
 *
 * This module only handles `LocatedFinding` data and passes `previewDoc` to the two check functions. It never reads
 * or calls anything on pasted elements itself (Req 4.8, 4.9).
 */
import { AuditFrameError, mapAxeResultToFindings, runAxeInAuditFrame } from "./axeAdapter";
import type { RunAxeOptions } from "./axeAdapter";
import { deriveFindingId } from "./findingId";
import { runDarkPatternChecks } from "./darkPatternChecks";
import { runKeyboardChecks } from "./keyboardChecks";
import type { AuditError, AuditResult, LocatedFinding, RawAxeNodeResult } from "./types";

export { deriveFindingId } from "./findingId";

/**
 * Keyboard-check rule IDs and the axe rule IDs that report the same problem on the same element (Req 4.3).
 * When both are present on one Stamped_ID, the axe finding is kept and the phantom one is dropped.
 *
 * - `phantom-positive-tabindex` is the same condition as axe `tabindex` (tabindex greater than 0).
 * - `phantom-role-not-focusable` has no axe equivalent. The nearby axe rules report other conditions
 *   (`focus-order-semantics` flags focusable elements that lack a widget role, the opposite case;
 *   `nested-interactive` and `scrollable-region-focusable` are about nesting and scrollers).
 */
export const EQUIVALENT_AXE_RULES: Readonly<Record<string, readonly string[]>> = {
  "phantom-positive-tabindex": ["tabindex"],
  "phantom-role-not-focusable": [],
};

export interface AnalyzeOptions {
  /** Audit-frame runner. Defaults to `runAxeInAuditFrame`. Tests pass a fake. */
  runAxe?: typeof runAxeInAuditFrame;
  /** Passed through to the runner as its options. */
  axeOptions?: RunAxeOptions;
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Numeric value of a Stamped_ID. A missing or non-numeric id sorts after every numeric one. */
function stampedNumber(stampedId: string): number {
  const n = stampedId.trim() === "" ? Number.NaN : Number(stampedId);
  return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY;
}

/**
 * One finding per `(ruleId, stampedId)`. The first occurrence wins and the order of first occurrences is kept.
 * Idempotent. Does not mutate its input.
 */
export function dedupeFindings(findings: LocatedFinding[]): LocatedFinding[] {
  const seen = new Set<string>();
  const result: LocatedFinding[] = [];
  for (const located of findings) {
    const key = JSON.stringify([located.finding.ruleId, located.stampedId]);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(located);
  }
  return result;
}

/**
 * Numeric Stamped_ID (document order), then `ruleId`, then `id`. Ties on a non-numeric id fall back to string order,
 * so the order is total and deterministic. Does not mutate its input.
 */
export function orderFindings(findings: LocatedFinding[]): LocatedFinding[] {
  return [...findings].sort((a, b) => {
    const an = stampedNumber(a.stampedId);
    const bn = stampedNumber(b.stampedId);
    if (an !== bn) return an < bn ? -1 : 1;
    return (
      compareStrings(a.stampedId, b.stampedId) ||
      compareStrings(a.finding.ruleId, b.finding.ruleId) ||
      compareStrings(a.finding.id, b.finding.id)
    );
  });
}

/** Drops a finding whose rule has an equivalent rule present on the same Stamped_ID (see `EQUIVALENT_AXE_RULES`). */
function collapseEquivalent(findings: LocatedFinding[]): LocatedFinding[] {
  const present = new Set(findings.map((l) => JSON.stringify([l.finding.ruleId, l.stampedId])));
  return findings.filter((l) => {
    const equivalents = EQUIVALENT_AXE_RULES[l.finding.ruleId] ?? [];
    return !equivalents.some((ruleId) => present.has(JSON.stringify([ruleId, l.stampedId])));
  });
}

/** dedupe, collapse, order, then ids from `deriveFindingId`. Returns new objects. */
function finalize(findings: LocatedFinding[]): LocatedFinding[] {
  return orderFindings(collapseEquivalent(dedupeFindings(findings))).map((l) => ({
    stampedId: l.stampedId,
    finding: { ...l.finding, id: deriveFindingId(l.finding.ruleId, l.stampedId) },
  }));
}

type Settled<T> = { ok: true; value: T } | { ok: false; error: unknown };

/** Runs `fn` and captures a synchronous throw or a rejection. The returned promise never rejects. */
async function settle<T>(fn: () => T | Promise<T>): Promise<Settled<T>> {
  try {
    return { ok: true, value: await fn() };
  } catch (error) {
    return { ok: false, error };
  }
}

function settleSync<T>(fn: () => T): Settled<T> {
  try {
    return { ok: true, value: fn() };
  } catch (error) {
    return { ok: false, error };
  }
}

/** Checks the error by shape, so the module needs no class-identity test (Req 4.8). */
function isAuditFrameError(error: unknown): error is AuditFrameError {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: unknown }).name === "AuditFrameError" &&
    typeof (error as { toAuditError?: unknown }).toAuditError === "function"
  );
}

/** Recoverable AuditError for any throwable. Never includes a stack trace or a non-Error value's text. */
function axeAuditError(error: unknown): AuditError {
  if (isAuditFrameError(error)) {
    try {
      return error.toAuditError();
    } catch {
      // Fall through to the generic error.
    }
  }
  return new AuditFrameError("frame-error").toAuditError();
}

/**
 * Error for a keyboard or dark-pattern check that threw. The existing cause `frame-error` is used because no
 * cause fits better; the stage names the failed group. If the axe scan failed too, the message says so.
 */
function checkAuditError(keyboardFailed: boolean, darkFailed: boolean, axeFailed: boolean): AuditError {
  const failed = keyboardFailed && darkFailed ? "keyboard and dark-pattern" : keyboardFailed ? "keyboard" : "dark-pattern";
  const axeNote = axeFailed ? " The accessibility scan (axe) also failed." : "";
  return {
    stage: keyboardFailed ? "keyboard" : "dark-pattern",
    cause: "frame-error",
    message: `The ${failed} checks could not finish on this HTML.${axeNote} Results may be incomplete. Try again.`,
  };
}

/**
 * Runs all checks and returns an `AuditResult`. Never rejects. The axe scan is started first, then both check
 * groups run, so a failure in one part (including a synchronous throw) never stops the others. Any failure gives
 * `{ status: "error" }` with `partialFindings` from the check groups that completed, never axe findings.
 */
export async function analyze(
  previewDoc: Document,
  stampedHtml: string,
  previewWidthPx: number,
  options: AnalyzeOptions = {},
): Promise<AuditResult> {
  let partialFindings: LocatedFinding[] = [];
  try {
    const runAxe = options.runAxe ?? runAxeInAuditFrame;
    const axePending = settle<RawAxeNodeResult[]>(() => runAxe(stampedHtml, previewWidthPx, options.axeOptions));
    const keyboard = settleSync(() => runKeyboardChecks(previewDoc));
    const dark = settleSync(() => runDarkPatternChecks(previewDoc));
    const axe = await axePending;

    const checkFindings = [...(keyboard.ok ? keyboard.value : []), ...(dark.ok ? dark.value : [])];
    partialFindings = finalize(checkFindings);

    if (!keyboard.ok || !dark.ok) {
      return {
        status: "error",
        error: checkAuditError(!keyboard.ok, !dark.ok, !axe.ok),
        partialFindings,
      };
    }
    if (!axe.ok) {
      return { status: "error", error: axeAuditError(axe.error), partialFindings };
    }
    return { status: "success", findings: finalize([...mapAxeResultToFindings(axe.value), ...checkFindings]) };
  } catch (error) {
    return { status: "error", error: axeAuditError(error), partialFindings };
  }
}
