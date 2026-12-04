export interface SpiritVisionSwitchProps {
  on: boolean;
  onChange: (next: boolean) => void;
}

/**
 * Native button with role="switch": Enter and Space activate it without custom key handlers.
 * The visible text is the accessible name, so label and name always match.
 * State is conveyed by the On/Off words and the thumb position, not by color alone.
 */
export function SpiritVisionSwitch({ on, onChange }: SpiritVisionSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className="spirit-switch"
      data-on={on ? "true" : "false"}
      onClick={() => onChange(!on)}
    >
      <span className="spirit-track" aria-hidden="true">
        <span className="spirit-thumb">
          <svg width="14" height="14" viewBox="0 0 14 14" focusable="false">
            {on ? (
              <path d="M3 7.5l2.5 2.5L11 4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            ) : (
              <path d="M4 4l6 6M10 4l-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            )}
          </svg>
        </span>
      </span>
      <span className="spirit-label">{on ? "Spirit Vision: On" : "Spirit Vision: Off"}</span>
    </button>
  );
}
