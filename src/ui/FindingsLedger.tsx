import { useMemo, useState, type ReactNode } from "react";
import { orderFindings } from "../engine/analyze";
import type { AuditError, Category, LocatedFinding, Severity } from "../engine/types";
import "../styles/findingsLedger.css";
import { FindingCard } from "./FindingCard";
import { MeterDisplay } from "./MeterDisplay";

export const IDLE_PROMPT = "Turn on Spirit Vision to scan this page for findings.";
export const SCANNING_TEXT = "Scanning...";
export const EMPTY_PRIMARY = "Automated checks found nothing here. Manual review is still needed.";
export const EMPTY_SECONDARY = "No automated findings detected in this scan. This is not proof of accessibility.";
export const LIMITATIONS_NOTE =
  "Automated checks miss issues that need human judgment, so review the page by hand as well.";
export const NO_MATCH_MESSAGE = "No findings match the active filters.";

export type LedgerState =
  | { status: "idle" }
  | { status: "scanning" }
  | { status: "success"; findings: readonly LocatedFinding[] }
  | {
      status: "error";
      error: AuditError;
      partialFindings: readonly LocatedFinding[];
      /** Set by the app when `analyze` itself rejected. Retry is offered because the failure was not an axe result. */
      analyzeRejected?: boolean;
    };

/** Retry is useful for timeouts, frame errors and a rejected analyze. An axe-error would likely repeat. */
function canRetry(state: Extract<LedgerState, { status: "error" }>): boolean {
  return state.analyzeRejected === true || state.error.cause === "timeout" || state.error.cause === "frame-error";
}

export interface FindingsLedgerProps {
  state: LedgerState;
  selectedId: string | null;
  onSelect: (findingId: string) => void;
  onRetry: () => void;
  /** Rendered in the header area: beside the meter on success, directly under the title otherwise. */
  headerActions?: ReactNode;
}

const CATEGORIES: readonly { value: Category; label: string }[] = [
  { value: "poltergeist", label: "Poltergeist" },
  { value: "banshee", label: "Banshee" },
  { value: "mimic", label: "Mimic" },
];
const SEVERITIES: readonly { value: Severity; label: string }[] = [
  { value: "critical", label: "Critical" },
  { value: "serious", label: "Serious" },
  { value: "moderate", label: "Moderate" },
  { value: "minor", label: "Minor" },
  { value: "suspected", label: "Suspected" },
];

function toggled<T>(set: ReadonlySet<T>, value: T): Set<T> {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}

interface ListProps {
  located: readonly LocatedFinding[];
  selectedId: string | null;
  onSelect: (findingId: string) => void;
}

/** Filters, counts and the numbered list. Numbers come from the unfiltered order so they match `data-phantom-index`. */
function FindingsList({ located, selectedId, onSelect }: ListProps) {
  const [categories, setCategories] = useState<ReadonlySet<Category>>(new Set());
  const [severities, setSeverities] = useState<ReadonlySet<Severity>>(new Set());

  const numbered = useMemo(
    () => orderFindings([...located]).map((item, i) => ({ finding: item.finding, index: i + 1 })),
    [located],
  );
  const shown = numbered.filter(
    ({ finding }) =>
      (categories.size === 0 || categories.has(finding.category)) &&
      (severities.size === 0 || severities.has(finding.severity)),
  );
  const filtering = categories.size > 0 || severities.size > 0;

  function clearFilters(): void {
    setCategories(new Set());
    setSeverities(new Set());
  }

  return (
    <div className="findings-ledger__list-area">
      <div className="findings-ledger__filters">
        <fieldset className="findings-ledger__fieldset">
          <legend>Filter by category</legend>
          {CATEGORIES.map(({ value, label }) => (
            <label key={value} className="findings-ledger__check">
              <input
                type="checkbox"
                checked={categories.has(value)}
                onChange={() => setCategories(toggled(categories, value))}
              />
              {label}
            </label>
          ))}
        </fieldset>
        <fieldset className="findings-ledger__fieldset">
          <legend>Filter by severity</legend>
          {SEVERITIES.map(({ value, label }) => (
            <label key={value} className="findings-ledger__check">
              <input
                type="checkbox"
                checked={severities.has(value)}
                onChange={() => setSeverities(toggled(severities, value))}
              />
              {label}
            </label>
          ))}
        </fieldset>
      </div>
      <p className="findings-ledger__counts" aria-live="polite">
        Showing {shown.length} of {numbered.length} findings
      </p>
      {shown.length === 0 && filtering ? (
        <div className="findings-ledger__no-match">
          <p>{NO_MATCH_MESSAGE}</p>
          <button type="button" className="findings-ledger__button" onClick={clearFilters}>
            Clear filters
          </button>
        </div>
      ) : (
        <ol className="findings-ledger__list">
          {shown.map(({ finding, index }) => (
            <li key={finding.id} value={index} className="findings-ledger__item">
              <FindingCard finding={finding} index={index} selected={finding.id === selectedId} onSelect={onSelect} />
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export function FindingsLedger({ state, selectedId, onSelect, onRetry, headerActions }: FindingsLedgerProps) {
  const actions = headerActions ? <div className="findings-ledger__actions">{headerActions}</div> : null;
  return (
    <section className="findings-ledger" aria-labelledby="findings-ledger-title">
      <h2 id="findings-ledger-title" className="findings-ledger__title">
        Findings
      </h2>
      {state.status === "idle" ? actions : null}
      {state.status === "scanning" ? actions : null}
      {state.status === "idle" ? <p className="findings-ledger__message">{IDLE_PROMPT}</p> : null}
      {state.status === "scanning" ? (
        <p role="status" className="findings-ledger__message">
          {SCANNING_TEXT}
        </p>
      ) : null}
      {state.status === "success" ? (
        <>
          <div className="findings-ledger__header">
            <MeterDisplay findings={state.findings.map((l) => l.finding)} />
            {actions}
          </div>
          {state.findings.length === 0 ? (
            <div className="findings-ledger__empty">
              <p className="findings-ledger__message">{EMPTY_PRIMARY}</p>
              <p className="findings-ledger__muted">{EMPTY_SECONDARY}</p>
            </div>
          ) : (
            <FindingsList located={state.findings} selectedId={selectedId} onSelect={onSelect} />
          )}
          <p className="findings-ledger__muted">{LIMITATIONS_NOTE}</p>
        </>
      ) : null}
      {state.status === "error" ? (
        <>
          <MeterDisplay findings={[]} hidden />
          {actions}
          <div role="alert" className="findings-ledger__error">
            <p className="findings-ledger__error-text">The accessibility scan could not run. {state.error.message}</p>
            {canRetry(state) ? (
              <button type="button" className="findings-ledger__button" onClick={onRetry}>
                Retry
              </button>
            ) : null}
          </div>
          {state.partialFindings.length > 0 ? (
            <>
              <p className="findings-ledger__muted">
                These findings come from the checks that did run. The axe scan results are missing.
              </p>
              <FindingsList located={state.partialFindings} selectedId={selectedId} onSelect={onSelect} />
            </>
          ) : null}
          <p className="findings-ledger__muted">{LIMITATIONS_NOTE}</p>
        </>
      ) : null}
    </section>
  );
}
