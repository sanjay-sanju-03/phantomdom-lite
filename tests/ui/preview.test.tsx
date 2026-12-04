/**
 * Unit tests for the visible preview (task 15.3).
 * Validates: Requirements 2.9, 2.10, 2.11, 2.12, 2.14, 2.15.
 *
 * IMPORTANT: jsdom does not enforce iframe sandbox or CSP. These tests check attributes, strings and parsed
 * document structure only. They do not prove that a browser blocks scripts or network requests.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prepareDocument, stampIds } from "../../src/engine/sanitize";
import { SAMPLES } from "../../src/samples";
import { App } from "../../src/ui/App";
import { PREVIEW_LABEL, PreviewFrame, type PreviewHandle } from "../../src/ui/PreviewFrame";
import { PREVIEW_CSP, SANDBOX_VALUE, buildSrcdoc } from "../../src/ui/previewDocument";
import previewDocumentSource from "../../src/ui/previewDocument.ts?raw";

const HEAVY = { timeout: 30000 } as const;
const CSP_SELECTOR = 'meta[http-equiv="Content-Security-Policy"]';

const fetchSpy = vi.fn();
let originalFetch: typeof globalThis.fetch | undefined;
let xhrSpy: ReturnType<typeof vi.spyOn>;
let setItemSpy: ReturnType<typeof vi.spyOn>;

/**
 * jsdom loads srcdoc frames by itself and fires a native (trusted) load event at an unpredictable time. These
 * tests drive load by hand with fireEvent.load (untrusted), so the native one is stopped in the capture phase.
 */
function blockNativeLoad(event: Event): void {
  if (event.isTrusted) {
    event.stopImmediatePropagation();
  }
}

beforeEach(() => {
  document.addEventListener("load", blockNativeLoad, true);
  originalFetch = globalThis.fetch;
  fetchSpy.mockReset();
  globalThis.fetch = fetchSpy as unknown as typeof fetch;
  xhrSpy = vi.spyOn(XMLHttpRequest.prototype, "open");
  setItemSpy = vi.spyOn(Storage.prototype, "setItem");
});

afterEach(() => {
  vi.useRealTimers();
  document.removeEventListener("load", blockNativeLoad, true);
  // No test in this file may touch the network or web storage.
  expect(fetchSpy).not.toHaveBeenCalled();
  expect(xhrSpy).not.toHaveBeenCalled();
  expect(setItemSpy).not.toHaveBeenCalled();
  globalThis.fetch = originalFetch as typeof fetch;
  xhrSpy.mockRestore();
  setItemSpy.mockRestore();
  cleanup();
});

const FORBIDDEN = [/fake countdown/i, /illegal/i, /deceptive intent/i, /page is accessible/i, /is accessible/i, /compliant/i, /WCAG/i];

function expectCleanWording() {
  const text = document.body.textContent ?? "";
  for (const pattern of FORBIDDEN) {
    expect(text).not.toMatch(pattern);
  }
}

function parse(html: string): Document {
  return new DOMParser().parseFromString(html, "text/html");
}

function idsOf(doc: Document): (string | null)[] {
  return Array.from(doc.querySelectorAll("[data-pd-id]")).map((el) => el.getAttribute("data-pd-id"));
}

function sandboxTokens(frame: Element): string[] {
  return (frame.getAttribute("sandbox") ?? "").split(/\s+/).filter(Boolean);
}

function getFrame(): HTMLIFrameElement {
  const frame = document.querySelector("iframe");
  if (frame === null) throw new Error("no iframe");
  return frame;
}

function expectNoScriptSandbox() {
  for (const frame of Array.from(document.querySelectorAll("iframe"))) {
    expect(sandboxTokens(frame)).not.toContain("allow-scripts");
  }
}

describe("buildSrcdoc", () => {
  it.each(SAMPLES.map((s) => [s.name, s.html] as const))("keeps %s intact and puts the CSP first", HEAVY, (_name, html) => {
    const stamped = prepareDocument(html);
    const out = buildSrcdoc(stamped);
    expect(out.startsWith("<!DOCTYPE html>")).toBe(true);

    const input = parse(stamped);
    const doc = parse(out);
    expect(doc.querySelectorAll(CSP_SELECTOR)).toHaveLength(1);
    const first = doc.head.firstChild;
    expect(first).toBe(doc.head.firstElementChild);
    expect((first as Element).matches(CSP_SELECTOR)).toBe(true);
    expect((first as Element).getAttribute("content")).toBe(PREVIEW_CSP);
    expect(doc.querySelectorAll("script")).toHaveLength(0);

    expect(idsOf(doc)).toEqual(idsOf(input));
    expect(idsOf(doc).length).toBeGreaterThan(0);
    const inputMetas = input.querySelectorAll("meta[http-equiv]").length;
    expect(doc.querySelectorAll("*").length).toBe(input.querySelectorAll("*").length - inputMetas + 1);
  });

  it("removes a pasted meta http-equiv and adds exactly one CSP meta", () => {
    const stamped = stampIds(
      `<html><head><title>t</title><meta http-equiv="refresh" content="0;url=https://example.test/">` +
        `<meta http-equiv="Content-Security-Policy" content="default-src *"></head><body><p>x</p></body></html>`,
    );
    const doc = parse(buildSrcdoc(stamped));
    expect(doc.querySelectorAll("meta[http-equiv]")).toHaveLength(1);
    expect(doc.querySelectorAll(CSP_SELECTOR)).toHaveLength(1);
    expect(doc.head.firstElementChild?.getAttribute("content")).toBe(PREVIEW_CSP);
    expect(doc.querySelector("title")?.textContent).toBe("t");
  });

  it("adds a head when the document has none", () => {
    const doc = parse(buildSrcdoc(stampIds("<p>no head</p>")));
    expect(doc.head).not.toBeNull();
    expect(doc.head.firstElementChild?.matches(CSP_SELECTOR)).toBe(true);
    expect(doc.body.textContent).toContain("no head");
  });

  it("preserves hostile markup it is given (it does not sanitize) but the CSP meta stays first", () => {
    const stamped = stampIds(`<html><head></head><body><script>1</script><img src="x" onerror="1" alt=""></body></html>`);
    const doc = parse(buildSrcdoc(stamped));
    expect(doc.querySelectorAll("script")).toHaveLength(1);
    expect(doc.querySelector("img")?.hasAttribute("onerror")).toBe(true);
    expect(doc.head.firstElementChild?.matches(CSP_SELECTOR)).toBe(true);
    expect(doc.querySelectorAll(CSP_SELECTOR)).toHaveLength(1);
  });

  it("does not throw on clobbering markup and keeps every data-pd-id", () => {
    const stamped = stampIds(
      `<html><head></head><body><img name="querySelectorAll" alt="">` +
        `<form><input name="getAttribute"><input name="hasAttribute"><input name="querySelectorAll">` +
        `<input name="matches"><input name="children"><input name="attributes"></form>` +
        `<div id="getComputedStyle">x</div></body></html>`,
    );
    let out = "";
    expect(() => {
      out = buildSrcdoc(stamped);
    }).not.toThrow();
    expect(idsOf(parse(out))).toEqual(idsOf(parse(stamped)));
    expect(parse(out).head.firstElementChild?.matches(CSP_SELECTOR)).toBe(true);
  });

  it("source uses no instanceof, direct node method calls, or innerHTML", () => {
    const code = previewDocumentSource.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(code).not.toMatch(/\binstanceof\b/);
    expect(code).not.toMatch(/\.(getAttribute|setAttribute|hasAttribute)\(/);
    expect(code).not.toMatch(/\.querySelector/);
    expect(code).not.toContain("innerHTML");
    expect(code).toContain(".call(");
  });
});

const SIMPLE = prepareDocument("<h1>Hello</h1><p>text</p>");

function renderFrame(props: Partial<React.ComponentProps<typeof PreviewFrame>> = {}) {
  const onReady = vi.fn<(handle: PreviewHandle) => void>();
  const onFail = vi.fn();
  const view = render(<PreviewFrame stampedHtml={SIMPLE} revision={1} onReady={onReady} onFail={onFail} {...props} />);
  return { onReady, onFail, view };
}

describe("PreviewFrame attributes", () => {
  it("has the exact sandbox, title, referrer policy and no src or allow", HEAVY, () => {
    renderFrame();
    const frame = getFrame();
    expect(frame.getAttribute("sandbox")).toBe("allow-same-origin");
    expect(sandboxTokens(frame)).toEqual([SANDBOX_VALUE]);
    expect(sandboxTokens(frame)).not.toContain("allow-scripts");
    expect(frame.getAttribute("title")).toBe("Sanitized static preview");
    expect(frame.hasAttribute("src")).toBe(false);
    expect(frame.hasAttribute("allow")).toBe(false);
    expect(frame.getAttribute("referrerpolicy")).toBe("no-referrer");
  });

  it("srcdoc carries the CSP and the label is visible and referenced", HEAVY, () => {
    renderFrame();
    const frame = getFrame();
    const srcdoc = frame.getAttribute("srcdoc") ?? "";
    expect(srcdoc).toContain(PREVIEW_CSP);
    expect(parse(srcdoc).head.firstElementChild?.getAttribute("content")).toBe(PREVIEW_CSP);

    expect(PREVIEW_LABEL).toBe("Sanitized static preview: scripts and live behavior do not run");
    const label = screen.getByText("Sanitized static preview: scripts and live behavior do not run");
    expect(label.id).not.toBe("");
    expect(frame.getAttribute("aria-describedby")).toBe(label.id);
  });
});

describe("PreviewFrame load", () => {
  it("shows Loading preview until load, then calls onReady once with a live handle", HEAVY, () => {
    const { onReady, onFail } = renderFrame();
    expect(screen.getByRole("status").textContent).toBe("Loading preview...");
    expect(onReady).not.toHaveBeenCalled();

    const frame = getFrame();
    let width = 321;
    Object.defineProperty(frame, "clientWidth", { configurable: true, get: () => width });
    fireEvent.load(frame);

    expect(screen.queryByRole("status")).toBeNull();
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(onFail).not.toHaveBeenCalled();
    const handle = onReady.mock.calls[0]?.[0] as PreviewHandle;
    expect(handle.document).toBe(frame.contentDocument);
    expect(handle.getWidthPx()).toBe(321);
    width = 640;
    expect(handle.getWidthPx()).toBe(640);
    expect(typeof handle.getWidthPx()).toBe("number");
  });
});

describe("PreviewFrame failure", () => {
  it("shows an alert with Try again after the timeout, exposes no handle, and recovers on retry", HEAVY, async () => {
    const user = userEvent.setup();
    const { onReady, onFail } = renderFrame({ loadTimeoutMs: 30 });
    const firstFrame = getFrame();

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("The preview could not be shown");
    expect(onFail).toHaveBeenCalledTimes(1);
    expect(onReady).not.toHaveBeenCalled();
    expect(document.querySelector("iframe")).toBeNull();
    expect(document.querySelector(".findings, [data-finding-id]")).toBeNull();

    const retry = within(alert).getByRole("button", { name: "Try again" });
    expect(retry.tabIndex).toBeGreaterThanOrEqual(0);
    await user.tab();
    expect(document.activeElement).toBe(retry);
    await user.keyboard("{Enter}");

    const secondFrame = getFrame();
    expect(secondFrame).not.toBe(firstFrame);
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.load(secondFrame);
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("treats a null contentDocument on load as a failure", HEAVY, () => {
    const { onReady, onFail } = renderFrame();
    const frame = getFrame();
    Object.defineProperty(frame, "contentDocument", { configurable: true, get: () => null });
    fireEvent.load(frame);
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(onFail).toHaveBeenCalledTimes(1);
    expect(onReady).not.toHaveBeenCalled();
  });

  it("clears the load timer on unmount", HEAVY, () => {
    vi.useFakeTimers();
    const { onFail, view } = renderFrame({ loadTimeoutMs: 30 });
    view.unmount();
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onFail).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("clears the load timer once the frame has loaded", HEAVY, () => {
    vi.useFakeTimers();
    const { onReady, onFail } = renderFrame({ loadTimeoutMs: 30 });
    fireEvent.load(getFrame());
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(onFail).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

function srcdocOf(): string {
  return getFrame().getAttribute("srcdoc") ?? "";
}

async function pasteHtml(user: ReturnType<typeof userEvent.setup>, value: string) {
  await user.click(screen.getByRole("button", { name: "Paste HTML" }));
  const dialog = screen.getByRole("dialog", { name: "Paste HTML" });
  fireEvent.change(within(dialog).getByLabelText("HTML to preview"), { target: { value } });
  await user.click(within(dialog).getByRole("button", { name: "Preview this HTML" }));
}

describe("App integration", () => {
  it("shows the preview for the default sample and updates it for another sample", HEAVY, async () => {
    const user = userEvent.setup();
    const { container } = render(<App />);
    const panel = container.querySelector(".preview-panel") as HTMLElement;
    expect(panel.getAttribute("data-revision")).toBe("1");
    expect(container.querySelector(".doc-name strong")?.textContent).toBe("Grimmart Checkout");
    const frame = getFrame();
    expect(sandboxTokens(frame)).toEqual(["allow-same-origin"]);
    const before = srcdocOf();
    expect(before).toContain(PREVIEW_CSP);
    expect(screen.getByText(PREVIEW_LABEL)).toBeTruthy();
    expectNoScriptSandbox();

    await user.selectOptions(screen.getByLabelText("Sample page"), "Moonlit Signup");
    expect(panel.getAttribute("data-revision")).toBe("2");
    expect(container.querySelector(".doc-name strong")?.textContent).toBe("Moonlit Signup");
    expect(srcdocOf()).not.toBe(before);
    expect(srcdocOf()).toContain(PREVIEW_CSP);
    expectNoScriptSandbox();
    expectCleanWording();
  });

  it("never renders pasted hostile HTML as live markup in the host page", HEAVY, async () => {
    const user = userEvent.setup();
    const { container } = render(<App />);
    await pasteHtml(user, `<script>window.__x=1</script><img src=x onerror="window.__x=2"><p>ok</p>`);

    expect(container.querySelector(".doc-name strong")?.textContent).toBe("Pasted HTML");
    expect(document.body.querySelector("script")).toBeNull();
    expect(document.body.querySelector("[onerror]")).toBeNull();
    expect(document.body.querySelector("img")).toBeNull();
    expect(srcdocOf()).not.toMatch(/<script|onerror/i);
    expect(srcdocOf()).toContain("ok");
    expect(sandboxTokens(getFrame())).toEqual(["allow-same-origin"]);
    expectNoScriptSandbox();
    expectCleanWording();
  });

  it("never allows scripts in the loading, loaded or failed state", HEAVY, async () => {
    render(<App />);
    expectNoScriptSandbox();
    expect(screen.getByRole("status").textContent).toBe("Loading preview...");
    fireEvent.load(getFrame());
    expect(screen.queryByRole("status")).toBeNull();
    expectNoScriptSandbox();
    expectCleanWording();
  });

  it("shows the failure state in the app when the frame never loads", HEAVY, async () => {
    vi.useFakeTimers();
    render(<App />);
    act(() => {
      vi.advanceTimersByTime(10001);
    });
    const alert = screen.getByRole("alert");
    expect(within(alert).getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(document.querySelector("iframe")).toBeNull();
    expectCleanWording();
    vi.useRealTimers();
    await waitFor(() => expect(alert.isConnected).toBe(true));
  });
});
