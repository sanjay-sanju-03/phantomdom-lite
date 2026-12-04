import { useId, useState } from "react";
import { meterScore } from "../engine/score";
import type { Finding } from "../engine/types";

export const METER_TOOLTIP =
  "A weighted count of findings. Not an accessibility score, and not a compliance or risk rating.";

export interface MeterDisplayProps {
  findings: readonly Pick<Finding, "severity">[];
  /** True when the axe scan failed; the meter then renders nothing. */
  hidden?: boolean;
}

/**
 * "Haunt Meter": value as text plus a bar with tick marks (so it never relies on color alone).
 * The tooltip opens on hover and keyboard focus of the info button and closes on Escape.
 * The tooltip element stays in the DOM (hidden when closed) so aria-describedby always resolves.
 */
export function MeterDisplay({ findings, hidden = false }: MeterDisplayProps) {
  const tooltipId = useId();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);

  if (hidden) {
    return null;
  }

  const value = meterScore(findings);
  const open = hovered || focused;

  return (
    <section className="haunt-meter" aria-labelledby={`${tooltipId}-title`}>
      <h2 className="haunt-meter-title" id={`${tooltipId}-title`}>
        Haunt Meter
      </h2>
      <p className="haunt-meter-value">{value} of 100</p>
      <div className="haunt-meter-bar" aria-hidden="true">
        <div className="haunt-meter-fill" style={{ width: `${value}%` }} />
      </div>
      <div
        className="haunt-meter-help"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && open) {
            event.stopPropagation();
            setHovered(false);
            setFocused(false);
          }
        }}
      >
        <button
          type="button"
          className="haunt-meter-info"
          aria-describedby={tooltipId}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
        >
          What is this?
        </button>
        <span role="tooltip" id={tooltipId} className="haunt-meter-tooltip" hidden={!open}>
          {METER_TOOLTIP}
        </span>
      </div>
    </section>
  );
}
