/**
 * Exporter: turns findings into a deterministic EARS-style requirements document (Req 9.3 to 9.11).
 *
 * Pure module. No DOM access, no network, no clock, no randomness, no locale-dependent formatting.
 * Same set of findings plus same document name gives byte-identical output, regardless of input order.
 */
import type { Category, Finding } from "./types";

export interface ExportOptions {
  documentName: string;
}

export const EXPORT_FILENAME = "phantomdom-requirements.md";

/** Exact disclaimer required for Mimic requirements (Req 9.7). */
export const MIMIC_DISCLAIMER = "Possible pattern: heuristic, verify manually.";

/** Required by Req 9.8. Included in every export, including the empty one. */
export const LIMITATIONS_NOTE =
  "Automated checks miss issues that need human judgment. This report is not a full accessibility or legal compliance assessment.";

/** Req 9.11. */
export const EMPTY_FINDINGS_TEXT = "No automated findings were detected in this scan.";

/** At most this many affected elements get an evidence entry per requirement; the rest are counted as "and N more". */
export const MAX_EVIDENCE_ENTRIES = 5;

const CATEGORIES: readonly Category[] = ["poltergeist", "banshee", "mimic"];

/**
 * Characters that `escapeMarkdown` prefixes with a backslash:
 * \ ` * _ { } [ ] ( ) < > # + - . ! | ~ &
 * Line breaks and other control characters are replaced by a single space, so escaped text is always one line.
 */
const MARKDOWN_SPECIALS = /[\\`*_{}[\]()<>#+\-.!|~&]/g;
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g;

/** Escapes Markdown control characters in text derived from the analyzed document, as one line of inline text. */
export function escapeMarkdown(text: string): string {
  return text.replace(CONTROL_CHARS, " ").replace(MARKDOWN_SPECIALS, "\\$&");
}

function longestBacktickRun(text: string): number {
  let longest = 0;
  for (const run of text.match(/`+/g) ?? []) {
    if (run.length > longest) longest = run.length;
  }
  return longest;
}

/** A backtick fence strictly longer than the longest backtick run in `evidence`, minimum 3. */
export function fenceFor(evidence: string): string {
  return "`".repeat(Math.max(3, longestBacktickRun(evidence) + 1));
}

function normalizeNewlines(text: string): string {
  return text.replace(/\r\n?|[\u2028\u2029]/g, "\n");
}

function fenced(text: string): string {
  const body = normalizeNewlines(text).replace(/\n+$/, "");
  const fence = fenceFor(body);
  return `${fence}text\n${body}\n${fence}`;
}

/** Inline code span that cannot be closed early by backticks in the text. */
function inlineCode(text: string): string {
  const oneLine = text.replace(CONTROL_CHARS, " ");
  const delimiter = "`".repeat(longestBacktickRun(oneLine) + 1);
  return `${delimiter} ${oneLine} ${delimiter}`;
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function sortKey(f: Finding): readonly string[] {
  return [
    f.ruleId,
    f.id,
    f.evidence,
    f.selector,
    f.htmlSnippet,
    f.title,
    f.explanation,
    f.suggestedFix,
    f.category,
    f.severity,
    String(f.suspected),
  ];
}

/** Total order over all finding fields, so the result never depends on input order. */
function compareFindings(a: Finding, b: Finding): number {
  const ka = sortKey(a);
  const kb = sortKey(b);
  for (let i = 0; i < ka.length; i++) {
    const c = compareStrings(ka[i], kb[i]);
    if (c !== 0) return c;
  }
  return 0;
}

/** Sorted by ruleId, then id (one id per target element), then evidence. Duplicate ruleId+id pairs collapse to the first. */
function sortedDistinct(findings: readonly Finding[]): Finding[] {
  const sorted = [...findings].sort(compareFindings);
  const seen = new Set<string>();
  const result: Finding[] = [];
  for (const f of sorted) {
    const key = `${f.ruleId}\u0000${f.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(f);
  }
  return result;
}

function isReviewRequest(group: readonly Finding[]): boolean {
  return group.some((f) => f.category === "mimic" || f.suspected);
}

function requirementLines(index: number, group: readonly Finding[]): string[] {
  const first = group[0];
  const count = group.length;
  const elements = count === 1 ? "1 element" : `${count} elements`;
  const lines: string[] = [];
  lines.push(`### R${index + 1}. ${inlineCode(first.ruleId)}`);
  lines.push("");
  lines.push(`- Rule reference: ${inlineCode(first.ruleId)}`);
  lines.push(`- Category: ${first.category}`);
  lines.push(`- Affected elements: ${count}`);
  lines.push("");

  const title = escapeMarkdown(first.title);
  const explanation = escapeMarkdown(first.explanation);
  if (isReviewRequest(group)) {
    lines.push(
      `WHEN the page is loaded, THE team SHALL review the suspected pattern reported by rule ${inlineCode(first.ruleId)} on ${elements} and verify manually whether it needs a change. Reported as: ${title}`,
    );
    lines.push("");
    lines.push(MIMIC_DISCLAIMER);
  } else {
    lines.push(
      `WHEN the page is loaded, THE page SHALL satisfy rule ${inlineCode(first.ruleId)} on ${elements}. Reported as: ${title}`,
    );
  }
  lines.push("");
  if (explanation !== "") {
    lines.push(`Why it matters: ${explanation}`);
    lines.push("");
  }

  lines.push("Suggested fix (static text, copy only):");
  lines.push("");
  lines.push(fenced(first.suggestedFix));
  lines.push("");

  lines.push("Evidence:");
  lines.push("");
  const shown = group.slice(0, MAX_EVIDENCE_ENTRIES);
  shown.forEach((f, i) => {
    lines.push(`${i + 1}\\. Selector: ${inlineCode(f.selector)}`);
    lines.push("");
    lines.push(fenced(f.evidence === "" ? "(no evidence text)" : f.evidence));
    lines.push("");
    if (f.htmlSnippet !== "") {
      lines.push("Snippet:");
      lines.push("");
      lines.push(fenced(f.htmlSnippet));
      lines.push("");
    }
  });
  if (group.length > shown.length) {
    lines.push(`and ${group.length - shown.length} more.`);
    lines.push("");
  }
  return lines;
}

/**
 * Builds the Markdown export. Requirements are ordered by `ruleId` in plain UTF-16 code-unit order and numbered
 * R1, R2, and so on. Each requirement lists at most MAX_EVIDENCE_ENTRIES elements, ordered by finding id (one id per
 * target element), then by evidence text. Lines end with "\n" and the text ends with a single "\n".
 */
export function exportMarkdown(findings: readonly Finding[], options: ExportOptions): string {
  const distinct = sortedDistinct(findings);
  const name = escapeMarkdown(options.documentName.trim());

  const groups: Finding[][] = [];
  for (const f of distinct) {
    const last = groups[groups.length - 1];
    if (last !== undefined && last[0].ruleId === f.ruleId) last.push(f);
    else groups.push([f]);
  }

  const lines: string[] = [];
  lines.push("# PhantomDOM requirements");
  lines.push("");
  lines.push(`Document: ${name === "" ? "Untitled document" : name}`);
  lines.push("");
  lines.push(`- Total findings: ${distinct.length}`);
  for (const category of CATEGORIES) {
    lines.push(`- ${category}: ${distinct.filter((f) => f.category === category).length}`);
  }
  lines.push("");
  lines.push("## Limitations");
  lines.push("");
  lines.push(LIMITATIONS_NOTE);
  lines.push("");
  lines.push("## Requirements");
  lines.push("");
  if (groups.length === 0) {
    lines.push(EMPTY_FINDINGS_TEXT);
    lines.push("");
  } else {
    lines.push("Requirements are ordered by rule ID in plain code-unit order.");
    lines.push(`Each lists at most ${MAX_EVIDENCE_ENTRIES} affected elements; the rest are counted.`);
    lines.push("");
    groups.forEach((group, i) => lines.push(...requirementLines(i, group)));
  }

  return lines.join("\n").replace(/\n+$/, "") + "\n";
}
