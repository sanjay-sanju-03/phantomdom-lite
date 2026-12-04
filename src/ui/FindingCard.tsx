import { useState } from "react";
import { impactFor } from "../engine/fixes";
import type { Category, Finding, Severity } from "../engine/types";
import "../styles/findingCard.css";

export const MIMIC_DISCLAIMER = "Possible pattern: heuristic, verify manually.";
export const COPY_SUCCESS_MESSAGE = "Suggested fix copied to the clipboard.";
export const COPY_FAILURE_MESSAGE =
  "Could not copy to the clipboard. Select the suggested fix text and copy it manually.";

const GHOSTS: Readonly<Record<Category, { name: string; glyph: string }>> = {
  poltergeist: { name: "Poltergeist", glyph: "◆" },
  banshee: { name: "Banshee", glyph: "▲" },
  mimic: { name: "Mimic", glyph: "●" },
};
const SEVERITY_TEXT: Readonly<Record<Severity, string>> = {
  critical: "Critical",
  serious: "Serious",
  moderate: "Moderate",
  minor: "Minor",
  suspected: "Suspected",
};

export interface FindingCardProps {
  finding: Finding;
  /** 1-based position in the numbered finding list. */
  index: number;
  selected: boolean;
  onSelect: (findingId: string) => void;
}

type CopyState = "idle" | "success" | "failure";

export function FindingCard({ finding, index, selected, onSelect }: FindingCardProps) {
  const [copyState, setCopyState] = useState<CopyState>("idle");
  const ghost = GHOSTS[finding.category];
  const headingId = `finding-${finding.id}-title`;
  const explanation = finding.explanation.startsWith(MIMIC_DISCLAIMER)
    ? finding.explanation.slice(MIMIC_DISCLAIMER.length).trim()
    : finding.explanation;

  async function copyFix(): Promise<void> {
    try {
      await navigator.clipboard.writeText(finding.suggestedFix);
      setCopyState("success");
    } catch {
      setCopyState("failure");
    }
  }

  return (
    <article
      className={`finding-card finding-card--${finding.category}`}
      aria-labelledby={headingId}
      data-selected={selected ? "true" : "false"}
    >
      <button
        type="button"
        className="finding-card__select"
        aria-pressed={selected}
        onClick={() => onSelect(finding.id)}
      >
        <span className="finding-card__number">{index}.</span>
        <span className="finding-card__ghost">
          <span aria-hidden="true" className="finding-card__glyph">
            {ghost.glyph}
          </span>
          {ghost.name}
        </span>
        <span className="finding-card__severity">Severity: {SEVERITY_TEXT[finding.severity]}</span>
        <span id={headingId} className="finding-card__title">
          {finding.title}
        </span>
      </button>
      {finding.category === "mimic" ? <p className="finding-card__disclaimer">{MIMIC_DISCLAIMER}</p> : null}
      {explanation ? <p className="finding-card__text">{explanation}</p> : null}
      <h4 className="finding-card__label">Why it matters</h4>
      <p className="finding-card__text">{impactFor(finding.ruleId)}</p>
      <h4 className="finding-card__label">Evidence</h4>
      <pre className="finding-card__code">{finding.evidence}</pre>
      <h4 className="finding-card__label">HTML snippet</h4>
      <pre className="finding-card__code">{finding.htmlSnippet}</pre>
      <h4 className="finding-card__label">Suggested fix</h4>
      <pre className="finding-card__code">{finding.suggestedFix}</pre>
      <button type="button" className="finding-card__copy" onClick={() => void copyFix()}>
        Copy suggested fix
      </button>
      <div role="status" className="finding-card__copy-status">
        {copyState === "success" ? COPY_SUCCESS_MESSAGE : null}
      </div>
      <div role="alert" className="finding-card__copy-error">
        {copyState === "failure" ? COPY_FAILURE_MESSAGE : null}
      </div>
    </article>
  );
}
