import { useEffect, useMemo, useRef, useState } from "react";
import { SANDBOX_VALUE, buildSrcdoc } from "./previewDocument";

/** How long the preview frame may take to load before the failure state shows (Req 12.4). */
export const PREVIEW_LOAD_TIMEOUT_MS = 10000;

export const PREVIEW_LABEL = "Sanitized static preview: scripts and live behavior do not run";

/** What the App gets once the frame has loaded. */
export interface PreviewHandle {
  /** The live iframe document. It is same-origin because the sandbox has allow-same-origin and no scripts. */
  document: Document;
  /** Current client width of the iframe in CSS pixels, read at call time so it follows resizes. */
  getWidthPx: () => number;
}

export interface PreviewFrameProps {
  stampedHtml: string;
  revision: number;
  onReady: (handle: PreviewHandle) => void;
  onFail?: () => void;
  /** Called when the frame is unmounted or replaced, so the App can drop a stale handle. */
  onLost?: () => void;
  loadTimeoutMs?: number;
}

type Status = "loading" | "ready" | "failed";

interface AttemptProps extends PreviewFrameProps {
  onRetry: () => void;
}

function PreviewAttempt({
  stampedHtml,
  onReady,
  onFail,
  onLost,
  onRetry,
  loadTimeoutMs = PREVIEW_LOAD_TIMEOUT_MS,
}: AttemptProps) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [status, setStatus] = useState<Status>("loading");
  const callbacks = useRef({ onReady, onFail, onLost });
  callbacks.current = { onReady, onFail, onLost };

  const built = useMemo<{ ok: true; srcdoc: string } | { ok: false }>(() => {
    try {
      return { ok: true, srcdoc: buildSrcdoc(stampedHtml) };
    } catch {
      return { ok: false };
    }
  }, [stampedHtml]);

  const failed = !built.ok || status === "failed";

  function fail() {
    setStatus("failed");
    callbacks.current.onFail?.();
  }

  // A document that cannot be built is a failure from the start.
  useEffect(() => {
    if (!built.ok) {
      callbacks.current.onFail?.();
    }
  }, [built.ok]);

  // Load timeout: runs only while the frame is loading.
  useEffect(() => {
    if (!built.ok || status !== "loading") {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      setStatus("failed");
      callbacks.current.onFail?.();
    }, loadTimeoutMs);
    return () => window.clearTimeout(timer);
  }, [built.ok, status, loadTimeoutMs]);

  // The handle is dropped when this attempt unmounts (new revision or retry).
  useEffect(() => {
    return () => callbacks.current.onLost?.();
  }, []);

  function handleLoad() {
    const frame = frameRef.current;
    const doc = frame?.contentDocument ?? null;
    if (frame === null || doc === null || !doc.documentElement) {
      fail();
      return;
    }
    setStatus("ready");
    callbacks.current.onReady({ document: doc, getWidthPx: () => frame.clientWidth });
  }

  if (failed) {
    return (
      <div className="preview-state preview-error" role="alert">
        <p>The preview could not be shown. The previous findings are not shown for this document. Try again.</p>
        <button type="button" className="btn" onClick={onRetry}>
          Try again
        </button>
      </div>
    );
  }

  return (
    <>
      {status === "loading" ? (
        <p className="preview-state muted" role="status">
          Loading preview...
        </p>
      ) : null}
      <p className="preview-label" id="preview-label">
        {PREVIEW_LABEL}
      </p>
      <iframe
        ref={frameRef}
        className="preview-frame"
        title="Sanitized static preview"
        aria-describedby="preview-label"
        sandbox={SANDBOX_VALUE}
        srcDoc={built.ok ? built.srcdoc : undefined}
        referrerPolicy="no-referrer"
        loading="eager"
        onLoad={handleLoad}
      />
    </>
  );
}

export function PreviewFrame(props: PreviewFrameProps) {
  const [attempt, setAttempt] = useState(0);
  return (
    <PreviewAttempt key={`${props.revision}-${attempt}`} {...props} onRetry={() => setAttempt((n) => n + 1)} />
  );
}
