import type { RefObject } from "react";
import { SAMPLES, type Sample } from "../samples";

interface InputPanelProps {
  /** Selected sample id, or null when a pasted document is current. */
  selectedSampleId: Sample["id"] | null;
  onSelectSample: (id: Sample["id"]) => void;
  onOpenPaste: () => void;
  selectRef: RefObject<HTMLSelectElement | null>;
  triggerRef: RefObject<HTMLButtonElement | null>;
}

const PASTED_VALUE = "pasted";

export function InputPanel({ selectedSampleId, onSelectSample, onOpenPaste, selectRef, triggerRef }: InputPanelProps) {
  return (
    <div className="input-panel">
      <div className="field-inline">
        <label htmlFor="sample-select">Sample page</label>
        <select
          id="sample-select"
          ref={selectRef}
          className="control"
          value={selectedSampleId ?? PASTED_VALUE}
          onChange={(event) => {
            const sample = SAMPLES.find((candidate) => candidate.id === event.target.value);
            if (sample) {
              onSelectSample(sample.id);
            }
          }}
        >
          {SAMPLES.map((sample) => (
            <option key={sample.id} value={sample.id}>
              {sample.name}
            </option>
          ))}
          {selectedSampleId === null ? (
            <option value={PASTED_VALUE} disabled>
              Pasted HTML
            </option>
          ) : null}
        </select>
      </div>
      <button type="button" ref={triggerRef} className="btn" aria-haspopup="dialog" onClick={onOpenPaste}>
        Paste HTML
      </button>
    </div>
  );
}
