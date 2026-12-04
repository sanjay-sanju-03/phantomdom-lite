/**
 * Tests for useOverlay, readOverlayTokens and iframe stability (task 16.2).
 * Validates: Requirements 6.4, 6.5, 6.6, 6.7, 6.9, 7.3.
 *
 * Stubs: Element.prototype.scrollIntoView is replaced by a vi.fn() before overlay.ts loads (jsdom lacks it;
 * overlay.ts captures it at module load). The overlay CSS variables are set inline on <html> because
 * tokens.css is not loaded by these tests. window.matchMedia is not stubbed (the overlay then uses "auto").
 * jsdom does not load srcdoc content in these tests, so the iframe-stability test writes the stamped page into the
 * frame document itself and fires load by hand.
 */
import { act, cleanup, fireEvent, render, renderHook, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

import { prepareDocument } from "../../src/engine/sanitize";
import type { LocatedFinding } from "../../src/engine/types";
import { PreviewFrame, type PreviewHandle } from "../../src/ui/PreviewFrame";
import { readOverlayTokens } from "../../src/ui/overlayTokens";
import { useOverlay } from "../../src/ui/useOverlay";
import { frameDocument, located } from "../overlayHelpers";

const VARS: Record<string, string> = {
  "--color-poltergeist": "rgb(1, 2, 3)",
  "--color-banshee": "rgb(4, 5, 6)",
  "--color-mimic": "rgb(7, 8, 9)",
  "--color-text": "rgb(10, 11, 12)",
  "--color-surface-2": "rgb(13, 14, 15)",
  "--color-focus": "rgb(16, 17, 18)",
};

function setVars(): void {
  for (const [k, v] of Object.entries(VARS)) document.documentElement.style.setProperty(k, v);
}
function clearVars(): void {
  for (const k of Object.keys(VARS)) document.documentElement.style.removeProperty(k);
}

beforeEach(setVars);
afterEach(() => {
  cleanup();
  clearVars();
  for (const f of Array.from(document.querySelectorAll("iframe"))) f.remove();
});

const PAGE = `<!DOCTYPE html><html data-pd-id="1"><head data-pd-id="2"></head><body data-pd-id="3">` +
  `<h1 data-pd-id="4">a</h1><p data-pd-id="5">b</p></body></html>`;

function handleFor(doc: Document): PreviewHandle {
  return { document: doc, getWidthPx: () => 800 };
}
const marked = (doc: Document): number => doc.querySelectorAll("[data-phantom-index]").length;
const styles = (doc: Document): number => doc.querySelectorAll("style[data-phantom-style]").length;
const phantomAny = (doc: Document): number => {
  let n = 0;
  for (const el of Array.from(doc.querySelectorAll("*"))) {
    for (const a of Array.from(el.attributes)) if (a.name.startsWith("data-phantom-")) n += 1;
  }
  return n;
};

describe("readOverlayTokens", () => {
  it("reads the six CSS variables", () => {
    expect(readOverlayTokens(document.documentElement, window)).toEqual({
      poltergeist: "rgb(1, 2, 3)",
      banshee: "rgb(4, 5, 6)",
      mimic: "rgb(7, 8, 9)",
      text: "rgb(10, 11, 12)",
      surface: "rgb(13, 14, 15)",
      focus: "rgb(16, 17, 18)",
    });
  });

  it.each(Object.keys(VARS))("throws an Error naming %s when it is empty", (name) => {
    document.documentElement.style.removeProperty(name);
    expect(() => readOverlayTokens(document.documentElement, window)).toThrow(new RegExp(name));
    expect(() => readOverlayTokens(document.documentElement, window)).toThrow(Error);
  });
});

describe("useOverlay", () => {
  const one: LocatedFinding[] = [located("4", "poltergeist", "serious")];
  const two: LocatedFinding[] = [located("4", "banshee", "minor"), located("5", "mimic", "suspected")];

  type Props = { handle: PreviewHandle | null; findings: LocatedFinding[]; selected: number | null; enabled: boolean };

  it("applies, re-applies, and clears on disable, empty findings and unmount", () => {
    const { doc } = frameDocument(PAGE);
    const handle = handleFor(doc);
    const { rerender, unmount } = renderHook((p: Props) => useOverlay(p.handle, p.findings, p.selected, p.enabled), {
      initialProps: { handle, findings: one, selected: null, enabled: true } as Props,
    });
    expect(marked(doc)).toBe(1);
    expect(styles(doc)).toBe(1);

    rerender({ handle, findings: two, selected: 2, enabled: true });
    expect(marked(doc)).toBe(2);
    expect(styles(doc)).toBe(1);
    expect(doc.querySelector('[data-pd-id="5"]')?.hasAttribute("data-phantom-selected")).toBe(true);

    rerender({ handle, findings: two, selected: 1, enabled: true });
    expect(doc.querySelectorAll("[data-phantom-selected]")).toHaveLength(1);
    expect(doc.querySelector('[data-pd-id="4"]')?.hasAttribute("data-phantom-selected")).toBe(true);

    rerender({ handle, findings: two, selected: 1, enabled: false });
    expect(phantomAny(doc)).toBe(0);

    rerender({ handle, findings: two, selected: null, enabled: true });
    expect(marked(doc)).toBe(2);

    rerender({ handle, findings: [], selected: null, enabled: true });
    expect(phantomAny(doc)).toBe(0);

    rerender({ handle, findings: one, selected: null, enabled: true });
    expect(marked(doc)).toBe(1);
    unmount();
    expect(phantomAny(doc)).toBe(0);
  });

  it("reports unresolved findings and does nothing without a handle", () => {
    const { doc } = frameDocument(PAGE);
    const missing = located("77", "banshee", "minor");
    const { result, rerender } = renderHook((p: Props) => useOverlay(p.handle, p.findings, p.selected, p.enabled), {
      initialProps: { handle: null, findings: [one[0], missing], selected: null, enabled: true } as Props,
    });
    expect(result.current.unresolved).toEqual([]);
    rerender({ handle: handleFor(doc), findings: [one[0], missing], selected: null, enabled: true });
    expect(result.current.unresolved).toEqual([missing]);
    expect(marked(doc)).toBe(1);
  });

  it("lets a missing token error escape into React rendering", () => {
    const { doc } = frameDocument(PAGE);
    document.documentElement.style.removeProperty("--color-mimic");
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      expect(() =>
        renderHook(() => useOverlay(handleFor(doc), one, null, true)),
      ).toThrow(/--color-mimic/);
    } finally {
      quiet.mockRestore();
    }
    expect(phantomAny(doc)).toBe(0);
  });
});

describe("iframe stability", () => {
  const stamped = prepareDocument(
    `<!DOCTYPE html><html><head><title>t</title></head><body><h1>a</h1><p>b</p></body></html>`,
  );

  function Harness({ enabled, findings }: { enabled: boolean; findings: LocatedFinding[] }) {
    const [handle, setHandle] = useState<PreviewHandle | null>(null);
    useOverlay(handle, findings, 1, enabled);
    return (
      <div>
        <PreviewFrame stampedHtml={stamped} revision={1} onReady={setHandle} onLost={() => setHandle(null)} />
        <p data-testid="ready">{handle ? "ready" : "waiting"}</p>
      </div>
    );
  }

  it("applies and removes the overlay without replacing or reloading the iframe", async () => {
    const { container, rerender, getByTestId } = render(<Harness enabled={false} findings={[]} />);
    await waitFor(() => expect(getByTestId("ready").textContent).toBe("ready"), { timeout: 10000 });
    const frame = container.querySelector("iframe");
    if (frame === null) throw new Error("no iframe");
    // jsdom does not render srcdoc content here, so the stamped page is written into the frame's own document
    // (the Document object stays the same) and a load is fired by hand so the harness gets a fresh handle.
    const doc = frame.contentDocument as Document;
    doc.open();
    doc.write(stamped);
    doc.close();
    await act(async () => {
      fireEvent.load(frame);
      await new Promise((r) => setTimeout(r, 50));
    });
    const body = doc.body.getAttribute("data-pd-id");
    const target = doc.querySelector("h1")?.getAttribute("data-pd-id");
    expect(body).not.toBeNull();
    expect(target).toBeTruthy();

    const srcdocBefore = frame.getAttribute("srcdoc");
    let loads = 0;
    frame.addEventListener("load", () => (loads += 1));
    const attributeChanges: string[] = [];
    const observer = new MutationObserver((records) => {
      for (const r of records) attributeChanges.push(r.attributeName ?? "");
    });
    observer.observe(frame, { attributes: true });
    const childList = new MutationObserver(() => undefined);
    childList.observe(container, { childList: true, subtree: true });

    const findings = [located(target as string, "poltergeist", "serious")];
    rerender(<Harness enabled findings={findings} />);
    await waitFor(() => expect(marked(doc)).toBe(1));
    expect(styles(doc)).toBe(1);
    expect(container.querySelector("iframe")).toBe(frame);

    rerender(<Harness enabled={false} findings={findings} />);
    await waitFor(() => expect(phantomAny(doc)).toBe(0));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });

    expect(container.querySelector("iframe")).toBe(frame);
    expect(container.querySelectorAll("iframe")).toHaveLength(1);
    expect(frame.contentDocument).toBe(doc);
    expect(frame.getAttribute("srcdoc")).toBe(srcdocBefore);
    expect(attributeChanges).toEqual([]);
    expect(childList.takeRecords().filter((r) => Array.from(r.removedNodes).includes(frame))).toHaveLength(0);
    expect(loads).toBe(0);
    observer.disconnect();
    childList.disconnect();
  }, 30000);
});
