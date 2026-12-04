import { useId } from "react";
import { orderFindings } from "../engine/analyze";
import { EXPORT_FILENAME, exportMarkdown } from "../engine/ears";
import type { LedgerState } from "./FindingsLedger";
import "../styles/exportButton.css";

export const EXPORT_REASON_OFF = "Turn on Spirit Vision to scan before exporting.";
export const EXPORT_REASON_SCANNING = "Wait for the scan to finish before exporting.";
export const EXPORT_REASON_ERROR = "Export is unavailable because the axe scan failed. Partial results are not exported.";

/** Why export is unavailable, or null when the state is a successful scan. */
export function exportDisabledReason(state: LedgerState, spiritOn: boolean): string | null {
  if (!spiritOn || state.status === "idle") return EXPORT_REASON_OFF;
  if (state.status === "scanning") return EXPORT_REASON_SCANNING;
  if (state.status === "error") return EXPORT_REASON_ERROR;
  return null;
}

function download(content: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: "text/markdown;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = EXPORT_FILENAME;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

/**
 * Exports every finding of the current successful scan (not the filtered subset), in ledger order.
 * `state` must be the same revision-guarded state the ledger renders.
 */
export function ExportButton({ state, spiritOn, documentName }: { state: LedgerState; spiritOn: boolean; documentName: string }) {
  const reasonId = useId();
  const reason = exportDisabledReason(state, spiritOn);

  function handleClick() {
    if (reason !== null || state.status !== "success") return;
    const findings = orderFindings([...state.findings]).map((l) => l.finding);
    download(exportMarkdown(findings, { documentName }));
  }

  return (
    <div className="export-control">
      <button
        type="button"
        className="export-control__button"
        aria-disabled={reason !== null ? "true" : undefined}
        aria-describedby={reason !== null ? reasonId : undefined}
        onClick={handleClick}
      >
        Export Kiro requirements
      </button>
      {reason !== null ? (
        <p id={reasonId} className="export-control__reason">
          {reason}
        </p>
      ) : null}
    </div>
  );
}
