import { Component, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { prepareDocument } from "../engine/sanitize";
import { DEFAULT_SAMPLE_ID, getSample, type Sample } from "../samples";
import { InputPanel } from "./InputPanel";
import { Notice } from "./Notice";
import { PasteDialog } from "./PasteDialog";
import { PreviewFrame, type PreviewHandle } from "./PreviewFrame";
import { SpiritVisionSwitch } from "./SpiritVisionSwitch";
import { useOverlay } from "./useOverlay";
import { analyze } from "../engine/analyze";
import type { AuditError, AuditResult, LocatedFinding } from "../engine/types";
import { FindingsLedger, type LedgerState } from "./FindingsLedger";
import { ExportButton } from "./ExportButton";
import { submitPastedHtml, type SubmitResult } from "./documentInput";

export interface PreparedDocument {
  name: string;
  stampedHtml: string;
  source: "sample" | "pasted";
  sampleId?: Sample["id"];
  /** A new revision means previous findings are stale; task 17.4 clears them. */
  revision: number;
}

export interface NoticeState {
  message: string;
  /** Sample to prepare again when the user chooses "Try again". */
  retrySampleId: Sample["id"];
}

type SampleResult = { ok: true; stampedHtml: string } | { ok: false };

function prepareSample(id: Sample["id"]): SampleResult {
  try {
    return { ok: true, stampedHtml: prepareDocument(getSample(id).html) };
  } catch {
    return { ok: false };
  }
}

function sampleFailureMessage(id: Sample["id"], hasPrevious: boolean): string {
  const name = getSample(id).name;
  return hasPrevious
    ? `PhantomDOM could not prepare the sample "${name}". The previous document is still shown. Try again.`
    : `PhantomDOM could not prepare the sample "${name}". Try again.`;
}

const SPIRIT_OFF_INSTRUCTION =
  "Switch on Spirit Vision to scan the preview for accessibility issues and possible dark patterns. Results appear here, and automated checks cannot judge everything.";

function BrandMark() {
  return (
    <svg className="brand-mark" width="28" height="28" viewBox="0 0 28 28" aria-hidden="true" focusable="false">
      <path
        d="M14 3C8.5 3 5 7 5 12v12l3-2.5 3 2.5 3-2.5 3 2.5 3-2.5 3 2.5V12c0-5-3.5-9-9-9z"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <circle cx="11" cy="12" r="1.8" fill="currentColor" />
      <circle cx="17" cy="12" r="1.8" fill="currentColor" />
    </svg>
  );
}

/** Body of the preview panel. With no document there is no frame. */
function PreviewPanelBody({
  document,
  onReady,
  onLost,
}: {
  document: PreparedDocument | null;
  onReady: (handle: PreviewHandle) => void;
  onLost: () => void;
}) {
  return (
    <>
      <p className="doc-name">
        Document: <strong>{document ? document.name : "none"}</strong>
      </p>
      {document ? (
        <PreviewFrame
          stampedHtml={document.stampedHtml}
          revision={document.revision}
          onReady={onReady}
          onFail={onLost}
          onLost={onLost}
        />
      ) : (
        <p className="muted">No document is loaded. Choose a sample or paste HTML.</p>
      )}
    </>
  );
}

function initialState(): { document: PreparedDocument | null; notice: NoticeState | null } {
  const sample = getSample(DEFAULT_SAMPLE_ID);
  const result = prepareSample(sample.id);
  if (result.ok) {
    return {
      document: { name: sample.name, stampedHtml: result.stampedHtml, source: "sample", sampleId: sample.id, revision: 1 },
      notice: null,
    };
  }
  return { document: null, notice: { message: sampleFailureMessage(sample.id, false), retrySampleId: sample.id } };
}

/** Scan function used by the App. Tests pass a stub; production uses the real `analyze`. */
export type AnalyzeFn = (previewDoc: Document, stampedHtml: string, previewWidthPx: number) => Promise<AuditResult>;

export interface AppProps {
  analyzeFn?: AnalyzeFn;
}

const IDLE: LedgerState = { status: "idle" };
const SCANNING: LedgerState = { status: "scanning" };

const SCAN_FAILED: AuditError = {
  stage: "axe",
  cause: "axe-error",
  message: "The scan stopped unexpectedly. Results may be incomplete. Try again.",
};
const OVERLAY_FAILED: AuditError = {
  stage: "frame-load",
  cause: "frame-error",
  message: "The outlines could not be drawn on the preview. Try again.",
};

function toLedgerState(result: AuditResult): LedgerState {
  return result.status === "success"
    ? { status: "success", findings: result.findings }
    : { status: "error", error: result.error, partialFindings: result.partialFindings };
}

/** Catches errors thrown while the overlay effect runs (for example a missing design token) and reports them once. */
class OverlayBoundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Renders nothing. Applies the overlay to the preview document through `useOverlay`. */
function OverlayController(props: {
  handle: PreviewHandle | null;
  findings: readonly LocatedFinding[];
  selectedIndex: number | null;
  enabled: boolean;
}) {
  useOverlay(props.handle, props.findings, props.selectedIndex, props.enabled);
  return null;
}

const NO_FINDINGS: readonly LocatedFinding[] = [];

export function App({ analyzeFn = analyze }: AppProps = {}) {
  const [initial] = useState(initialState);
  const [document, setDocument] = useState<PreparedDocument | null>(initial.document);
  const [notice, setNotice] = useState<NoticeState | null>(initial.notice);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [spiritOn, setSpiritOn] = useState<boolean>(false);
  const shellRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const selectRef = useRef<HTMLSelectElement>(null);
  const wasOpen = useRef(false);
  /** Live preview frame handle. Null until the frame loads, and again after a new revision or a failure. Tasks 16 and 17 read it. */
  const [preview, setPreview] = useState<{ handle: PreviewHandle; revision: number } | null>(null);
  const revisionRef = useRef(document?.revision ?? 0);
  revisionRef.current = document?.revision ?? 0;
  const handlePreviewReady = useCallback(
    (handle: PreviewHandle) => setPreview({ handle, revision: revisionRef.current }),
    [],
  );
  const handlePreviewLost = useCallback(() => setPreview(null), []);
  // A handle from an older revision is never used: the frame for the new revision has not loaded yet.
  const previewHandle = preview !== null && preview.revision === document?.revision ? preview.handle : null;

  const analyzeRef = useRef(analyzeFn);
  analyzeRef.current = analyzeFn;
  const [scan, setScan] = useState<{ revision: number; state: LedgerState }>({ revision: 0, state: IDLE });
  const [retryTick, setRetryTick] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [overlayFailed, setOverlayFailed] = useState(false);

  // One scan per (Spirit Vision on, document revision, loaded frame, retry). The cleanup marks a scan stale, so a
  // result that arrives after a change or after Spirit Vision is turned off is discarded, and a later scan wins.
  useEffect(() => {
    setSelectedId(null);
    setOverlayFailed(false);
    if (!spiritOn || document === null || previewHandle === null) return undefined;
    const revision = document.revision;
    let current = true;
    setScan({ revision, state: SCANNING });
    let pending: Promise<AuditResult>;
    try {
      pending = Promise.resolve(analyzeRef.current(previewHandle.document, document.stampedHtml, previewHandle.getWidthPx()));
    } catch (error) {
      pending = Promise.reject(error);
    }
    pending.then(
      (result) => {
        if (current) setScan({ revision, state: toLedgerState(result) });
      },
      () => {
        if (current) setScan({ revision, state: { status: "error", error: SCAN_FAILED, partialFindings: [], analyzeRejected: true } });
      },
    );
    return () => {
      current = false;
    };
  }, [spiritOn, document, previewHandle, retryTick]);

  const scanState: LedgerState = spiritOn && document !== null && scan.revision === document.revision ? scan.state : IDLE;
  const ledgerState: LedgerState = overlayFailed
    ? { status: "error", error: OVERLAY_FAILED, partialFindings: [] }
    : scanState;
  const overlayFindings: readonly LocatedFinding[] = overlayFailed
    ? NO_FINDINGS
    : scanState.status === "success"
      ? scanState.findings
      : scanState.status === "error"
        ? scanState.partialFindings
        : NO_FINDINGS;
  // Findings that share an element share its overlay index, which is the first finding on that element.
  const selectedFinding = overlayFindings.find((l) => l.finding.id === selectedId);
  const selectedIndex = selectedFinding
    ? overlayFindings.findIndex((l) => l.stampedId === selectedFinding.stampedId) + 1
    : null;

  // The page behind the dialog is inert while it is open; focus returns to the trigger on close.
  useEffect(() => {
    const shell = shellRef.current;
    if (shell) {
      if (pasteOpen) {
        shell.setAttribute("inert", "");
      } else {
        shell.removeAttribute("inert");
      }
    }
    if (!pasteOpen && wasOpen.current) {
      triggerRef.current?.focus();
    }
    wasOpen.current = pasteOpen;
  }, [pasteOpen]);

  function replaceDocument(next: Omit<PreparedDocument, "revision">) {
    setDocument((previous) => ({ ...next, revision: (previous?.revision ?? 0) + 1 }));
    setNotice(null);
  }

  function selectSample(id: Sample["id"]) {
    const sample = getSample(id);
    const result = prepareSample(id);
    if (result.ok) {
      replaceDocument({ name: sample.name, stampedHtml: result.stampedHtml, source: "sample", sampleId: id });
    } else {
      setNotice({ message: sampleFailureMessage(id, document !== null), retrySampleId: id });
    }
  }

  function submitPaste(text: string): SubmitResult {
    const result = submitPastedHtml(text);
    if (result.ok) {
      replaceDocument({ name: "Pasted HTML", stampedHtml: result.stampedHtml, source: "pasted" });
      setPasteOpen(false);
    }
    return result;
  }

  const selectedSampleId = document ? (document.source === "sample" ? (document.sampleId ?? null) : null) : DEFAULT_SAMPLE_ID;

  return (
    <>
    <div className="app-shell" ref={shellRef}>
      <a className="skip-link" href="#main">
        Skip to main content
      </a>
      <header className="app-header">
        <h1 className="brand">
          <BrandMark />
          <span>PhantomDOM</span>
        </h1>
        <div className="header-controls" data-slot="header-controls">
          <SpiritVisionSwitch on={spiritOn} onChange={setSpiritOn} />
          <InputPanel
            selectedSampleId={selectedSampleId}
            onSelectSample={selectSample}
            onOpenPaste={() => setPasteOpen(true)}
            selectRef={selectRef}
            triggerRef={triggerRef}
          />
        </div>
      </header>
      <main id="main" className="app-main">
        <div className="notice-region" data-slot="notice">
          {notice ? (
            <Notice
              message={notice.message}
              onRetry={() => selectSample(notice.retrySampleId)}
              onDismiss={() => {
                setNotice(null);
                triggerRef.current?.focus();
              }}
            />
          ) : null}
        </div>
        <div className="workspace">
          <section
            className="panel preview-panel"
            aria-labelledby="preview-heading"
            data-revision={document?.revision ?? 0}
          >
            <h2 id="preview-heading">Sanitized preview</h2>
            <PreviewPanelBody document={document} onReady={handlePreviewReady} onLost={handlePreviewLost} />
          </section>
          <div className="divider" aria-hidden="true" />
          <div className="panel findings-panel">
            {spiritOn ? null : <p className="instruction">{SPIRIT_OFF_INSTRUCTION}</p>}
            <FindingsLedger
              state={ledgerState}
              selectedId={selectedId}
              onSelect={setSelectedId}
              onRetry={() => {
                setOverlayFailed(false);
                setRetryTick((n) => n + 1);
              }}
            />
            <ExportButton
              state={ledgerState}
              spiritOn={spiritOn}
              documentName={document?.name ?? "No document"}
            />
            <OverlayBoundary key={`${retryTick}-${document?.revision ?? 0}-${spiritOn}`} onError={() => setOverlayFailed(true)}>
              <OverlayController
                handle={previewHandle}
                findings={overlayFindings}
                selectedIndex={selectedIndex}
                enabled={spiritOn}
              />
            </OverlayBoundary>
          </div>
        </div>
      </main>
      <footer className="app-footer">
        <p>PhantomDOM runs in your browser. Your HTML is not uploaded, stored or sent anywhere after the page loads.</p>
        <p>Preview is a sanitized static copy: scripts and live behavior do not run.</p>
        <p>Built with axe-core (MPL-2.0) and DOMPurify (Apache-2.0 or MPL-2.0 dual license).</p>
        <p>
          <strong>Automated checks are not a full audit.</strong>
        </p>
      </footer>
    </div>
    {pasteOpen ? <PasteDialog onSubmit={submitPaste} onClose={() => setPasteOpen(false)} /> : null}
    </>
  );
}

export default App;
