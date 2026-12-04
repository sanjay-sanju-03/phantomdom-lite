import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { MAX_INPUT_BYTES } from "../engine/sanitize";
import type { SubmitResult } from "./documentInput";

interface PasteDialogProps {
  /** Runs validation and sanitizing. On success the parent replaces the document and closes the dialog. */
  onSubmit: (text: string) => SubmitResult;
  onClose: () => void;
}

interface DialogError {
  kind: "empty" | "too-large" | "sanitize";
  message: string;
}

const FOCUSABLE = "button:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], input:not([disabled])";

function formatKb(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export function PasteDialog({ onSubmit, onClose }: PasteDialogProps) {
  const [text, setText] = useState("");
  const [error, setError] = useState<DialogError | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    textareaRef.current?.focus();
  }, []);

  const sizeBytes = new TextEncoder().encode(text).length;

  function submit() {
    const result = onSubmit(text);
    if (!result.ok) {
      setError({ kind: result.kind, message: result.message });
      textareaRef.current?.focus();
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== "Tab") {
      return;
    }
    const items = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) {
      return;
    }
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !dialogRef.current?.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !dialogRef.current?.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  }

  const describedBy = error ? "paste-size paste-error" : "paste-size";

  return (
    <div
      className="dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="paste-title"
        aria-describedby="paste-help"
        onKeyDown={handleKeyDown}
      >
        <h2 id="paste-title">Paste HTML</h2>
        <p id="paste-help" className="muted">
          Paste a small HTML page (up to 200 KB). It is cleaned and shown as a static preview; scripts do not run. Your
          HTML stays in this browser.
        </p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <label htmlFor="paste-text" className="field-label">
            HTML to preview
          </label>
          <textarea
            id="paste-text"
            ref={textareaRef}
            className="control paste-text"
            rows={12}
            spellCheck={false}
            value={text}
            aria-describedby={describedBy}
            aria-invalid={error ? "true" : undefined}
            onChange={(event) => {
              setText(event.target.value);
              setError(null);
            }}
          />
          <p id="paste-size" className="muted size-hint">
            {formatKb(sizeBytes)} of {formatKb(MAX_INPUT_BYTES)}
          </p>
          {error ? (
            <div id="paste-error" role="alert" className="dialog-error">
              <p>{error.message}</p>
              {error.kind === "sanitize" ? (
                <button type="button" className="btn" onClick={submit}>
                  Try again
                </button>
              ) : null}
            </div>
          ) : null}
          <div className="dialog-actions">
            <button type="submit" className="btn btn-primary">
              Preview this HTML
            </button>
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
