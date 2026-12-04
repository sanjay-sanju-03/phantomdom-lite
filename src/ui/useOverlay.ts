import { useEffect, useState } from "react";
import { applyOverlay, clearOverlay, selectFinding } from "../engine/overlay";
import type { LocatedFinding } from "../engine/types";
import { readOverlayTokens } from "./overlayTokens";
import type { PreviewHandle } from "./PreviewFrame";

/**
 * Writes the overlay into the preview document. The iframe element is never touched, so it is not re-rendered
 * or remounted. The overlay is cleared when disabled, when findings are empty, when the handle changes, and on unmount.
 */
export function useOverlay(
  previewHandle: PreviewHandle | null,
  findings: readonly LocatedFinding[],
  selectedIndex: number | null,
  enabled: boolean,
): { unresolved: LocatedFinding[] } {
  const [unresolved, setUnresolved] = useState<LocatedFinding[]>([]);

  useEffect(() => {
    if (previewHandle === null || !enabled || findings.length === 0) {
      setUnresolved((prev) => (prev.length === 0 ? prev : []));
      return undefined;
    }
    const doc = previewHandle.document;
    const result = applyOverlay(doc, findings, readOverlayTokens(window.document.documentElement, window));
    setUnresolved(result.unresolved);
    return () => clearOverlay(doc);
  }, [previewHandle, findings, enabled]);

  // Declared after the apply effect, so it runs after the overlay is rewritten.
  useEffect(() => {
    if (previewHandle === null || !enabled || findings.length === 0) return;
    selectFinding(previewHandle.document, selectedIndex);
  }, [previewHandle, findings, enabled, selectedIndex]);

  return { unresolved };
}
