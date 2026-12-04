/**
 * UI tests for the ledger and audit flow (task 17.5). The App gets a stubbed `analyzeFn`.
 * Validates: Requirements 6.3, 6.11, 7.1, 7.2, 7.5, 7.6, 7.8, 7.9, 7.10, 7.11, 7.12, 7.13, 7.14.
 *
 * Stubs: jsdom has no Element.prototype.scrollIntoView, and overlay.ts captures the prototype method at module
 * load, so a vi.fn() is installed with vi.hoisted before the App is imported. jsdom does not run the real axe scan
 * in these tests; the stub builds findings from the stamped elements of the preview document.
 * jsdom does not enforce iframe sandbox or CSP. The frame is loaded by hand: the srcdoc is written into the frame
 * document and a load event is fired, like tests/ui/useOverlay.test.tsx does.
 */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const scrollSpy = vi.hoisted(() => {
  const fn = vi.fn();
  Element.prototype.scrollIntoView = fn;
  return fn;
});

import type { AuditError, AuditResult, Category, LocatedFinding, Severity } from "../../src/engine/types";
import { App, type AnalyzeFn } from "../../src/ui/App";
import { COPY_FAILURE_MESSAGE, COPY_SUCCESS_MESSAGE } from "../../src/ui/FindingCard";
import { EMPTY_PRIMARY, LIMITATIONS_NOTE, NO_MATCH_MESSAGE } from "../../src/ui/FindingsLedger";

const TOKENS: Record<string, string> = {
  "--color-poltergeist": "rgb(1, 2, 3)",
  "--color-banshee": "rgb(4, 5, 6)",
  "--color-mimic": "rgb(7, 8, 9)",
  "--color-text": "rgb(10, 11, 12)",
  "--color-surface-2": "rgb(13, 14, 15)",
  "--color-focus": "rgb(16, 17, 18)",
};
const TOOLTIP_TEXT = "A weighted count of findings. Not an accessibility score, and not a compliance or risk rating.";
const SNIPPET = `<img src="x" onerror="alert(1)"><b>bold</b>`;

/** jsdom fires a native (trusted) load for srcdoc frames at an unpredictable time. Tests fire load by hand. */
function blockNativeLoad(event: Event): void {
  if (event.isTrusted) event.stopImmediatePropagation();
}

let alertSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  document.addEventListener("load", blockNativeLoad, true);
  for (const [k, v] of Object.entries(TOKENS)) document.documentElement.style.setProperty(k, v);
  scrollSpy.mockClear();
  alertSpy = vi.spyOn(window, "alert").mockImplementation(() => undefined);
});

afterEach(() => {
  expect(alertSpy).not.toHaveBeenCalled();
  alertSpy.mockRestore();
  document.removeEventListener("load", blockNativeLoad, true);
  for (const k of Object.keys(TOKENS)) document.documentElement.style.removeProperty(k);
  cleanup();
  vi.restoreAllMocks();
});

interface Spec {
  index: number;
  category: Category;
  severity: Severity;
  ruleId: string;
  title: string;
  htmlSnippet?: string;
}

/** Builds located findings on the first stamped elements inside the preview body. */
function build(previewDoc: Document, specs: readonly Spec[]): LocatedFinding[] {
  const els = Array.from(previewDoc.body.querySelectorAll("[data-pd-id]"));
  return specs.map((s) => {
    const stampedId = els[s.index].getAttribute("data-pd-id") as string;
    return {
      stampedId,
      finding: {
        id: `${s.ruleId}::${stampedId}`,
        ruleId: s.ruleId,
        category: s.category,
        severity: s.severity,
        suspected: s.category === "mimic",
        title: s.title,
        explanation: "Stub explanation.",
        evidence: "Stub evidence",
        selector: `el${s.index}`,
        htmlSnippet: s.htmlSnippet ?? "<p>stub</p>",
        suggestedFix: `Fix text for ${s.ruleId}`,
      },
    };
  });
}

const THREE: readonly Spec[] = [
  { index: 0, category: "poltergeist", severity: "serious", ruleId: "image-alt", title: "Image lacks alt text", htmlSnippet: SNIPPET },
  { index: 1, category: "banshee", severity: "minor", ruleId: "focus-order", title: "Focus order is odd" },
  { index: 2, category: "mimic", severity: "suspected", ruleId: "pre-checked-extra", title: "Extra option is pre-selected" },
];

const successOf =
  (specs: readonly Spec[]): AnalyzeFn =>
  async (doc) => ({ status: "success", findings: build(doc, specs) });

interface Deferred {
  promise: Promise<AuditResult>;
  resolve: (r: AuditResult) => void;
}
function deferred(): Deferred {
  let resolve!: (r: AuditResult) => void;
  const promise = new Promise<AuditResult>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function frames(): HTMLIFrameElement[] {
  return Array.from(document.querySelectorAll("iframe"));
}

/** Writes the frame's srcdoc into its own document and fires load so the App receives a handle. */
async function loadFrame(): Promise<Document> {
  const frame = frames()[0];
  const doc = frame.contentDocument as Document;
  doc.open();
  doc.write(frame.getAttribute("srcdoc") as string);
  doc.close();
  await act(async () => {
    fireEvent.load(frame);
  });
  return doc;
}

async function mount(analyzeFn: AnalyzeFn) {
  render(<App analyzeFn={analyzeFn} />);
  const doc = await loadFrame();
  return doc;
}

const spiritSwitch = () => screen.getByRole("switch");
async function toggleSpirit() {
  await act(async () => {
    fireEvent.click(spiritSwitch());
  });
}
const phantomAttrCount = (doc: Document): number => {
  let n = 0;
  for (const el of Array.from(doc.querySelectorAll("*"))) {
    for (const a of Array.from(el.attributes)) if (a.name.startsWith("data-phantom-")) n += 1;
  }
  return n;
};
const cardTitles = (): string[] =>
  Array.from(document.querySelectorAll(".finding-card__title")).map((e) => e.textContent ?? "");
const countsText = () => document.querySelector(".findings-ledger__counts")?.textContent ?? "";
const ledgerError = (): Element => document.querySelector(".findings-ledger__error") as Element;
const hasText = (text: string) => (document.body.textContent ?? "").includes(text);

describe("switch on and off", () => {
  it("on exposes numbered findings and outlines; off hides them and restores the document", async () => {
    const doc = await mount(successOf(THREE));
    const before = doc.documentElement.outerHTML;
    expect(screen.queryByRole("list")).toBeNull();

    await toggleSpirit();
    expect(cardTitles()).toEqual(["Image lacks alt text", "Focus order is odd", "Extra option is pre-selected"]);
    const numbers = Array.from(document.querySelectorAll(".finding-card__number")).map((e) => e.textContent);
    expect(numbers).toEqual(["1.", "2.", "3."]);
    const indexed = Array.from(doc.querySelectorAll("[data-phantom-index]")).map((e) => e.getAttribute("data-phantom-index"));
    expect(indexed).toEqual(["1", "2", "3"]);
    expect(doc.querySelectorAll("style[data-phantom-style]")).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "Haunt Meter" })).toBeTruthy();

    await toggleSpirit();
    expect(screen.queryByRole("list")).toBeNull();
    expect(cardTitles()).toEqual([]);
    expect(screen.queryByRole("heading", { name: "Haunt Meter" })).toBeNull();
    expect(phantomAttrCount(doc)).toBe(0);
    expect(doc.querySelectorAll("style[data-phantom-style]")).toHaveLength(0);
    expect(doc.documentElement.outerHTML).toBe(before);
  });
});

describe("selection", () => {
  it("scrolls the target into view and sets data-phantom-selected in the preview document", async () => {
    const doc = await mount(successOf(THREE));
    await toggleSpirit();
    scrollSpy.mockClear();

    fireEvent.click(screen.getByRole("button", { name: /Focus order is odd/ }));
    const selected = Array.from(doc.querySelectorAll("[data-phantom-selected]"));
    expect(selected).toHaveLength(1);
    expect(selected[0].getAttribute("data-phantom-index")).toBe("2");
    expect(scrollSpy).toHaveBeenCalledTimes(1);
    expect(scrollSpy.mock.contexts[0]).toBe(selected[0]);

    fireEvent.click(screen.getByRole("button", { name: /Extra option is pre-selected/ }));
    const next = Array.from(doc.querySelectorAll("[data-phantom-selected]"));
    expect(next).toHaveLength(1);
    expect(next[0].getAttribute("data-phantom-index")).toBe("3");
    expect(scrollSpy).toHaveBeenCalledTimes(2);
  });
});

describe("filters and counts", () => {
  it("narrows by category and severity, keeps numbers, and clears from the no-match state", async () => {
    await mount(successOf(THREE));
    await toggleSpirit();
    expect(countsText()).toBe("Showing 3 of 3 findings");

    fireEvent.click(screen.getByRole("checkbox", { name: "Mimic" }));
    expect(countsText()).toBe("Showing 1 of 3 findings");
    expect(cardTitles()).toEqual(["Extra option is pre-selected"]);
    expect(document.querySelector(".finding-card__number")?.textContent).toBe("3.");

    fireEvent.click(screen.getByRole("checkbox", { name: "Serious" }));
    expect(countsText()).toBe("Showing 0 of 3 findings");
    expect(hasText(NO_MATCH_MESSAGE)).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(countsText()).toBe("Showing 3 of 3 findings");
    expect(cardTitles()).toHaveLength(3);
  });
});

describe("finding card content", () => {
  it("renders htmlSnippet markup as text", async () => {
    await mount(successOf(THREE));
    await toggleSpirit();
    const card = screen.getAllByRole("article")[0];
    const pre = within(card).getByText(SNIPPET);
    expect(pre.tagName).toBe("PRE");
    expect(card.querySelector("img")).toBeNull();
    expect(card.querySelector("b")).toBeNull();
    expect(document.querySelector("img[onerror]")).toBeNull();
  });

  it("copies the suggested fix and confirms in text", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    await mount(successOf(THREE));
    await toggleSpirit();
    const card = screen.getAllByRole("article")[1];
    await act(async () => {
      fireEvent.click(within(card).getByRole("button", { name: "Copy suggested fix" }));
    });
    expect(writeText).toHaveBeenCalledWith("Fix text for focus-order");
    expect(within(card).getByRole("status").textContent).toBe(COPY_SUCCESS_MESSAGE);
  });

  it("shows an inline message when copying fails and never calls window.alert", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    await mount(successOf(THREE));
    await toggleSpirit();
    const card = screen.getAllByRole("article")[0];
    await act(async () => {
      fireEvent.click(within(card).getByRole("button", { name: "Copy suggested fix" }));
    });
    expect(within(card).getByRole("alert").textContent).toBe(COPY_FAILURE_MESSAGE);
    expect(alertSpy).not.toHaveBeenCalled();
  });
});

describe("scan states", () => {
  it("shows Scanning... in a status region while the scan is pending", async () => {
    const d = deferred();
    await mount(() => d.promise);
    await toggleSpirit();
    const status = screen.getAllByRole("status").find((e) => e.textContent === "Scanning...");
    expect(status).toBeTruthy();
    await act(async () => {
      d.resolve({ status: "success", findings: [] });
    });
    expect(screen.queryAllByRole("status").some((e) => e.textContent === "Scanning...")).toBe(false);
  });

  it("shows the empty-result text and no proof-of-accessibility claim", async () => {
    await mount(successOf([]));
    await toggleSpirit();
    expect(hasText(EMPTY_PRIMARY)).toBe(true);
    expect(hasText("This is not proof of accessibility.")).toBe(true);
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("shows the error message, partial findings, limitations note and Retry, hides the meter, and Retry reruns", async () => {
    const error: AuditError = { stage: "axe", cause: "timeout", message: "The audit timed out. Try again." };
    const analyzeFn = vi.fn<AnalyzeFn>(async (doc) => ({
      status: "error",
      error,
      partialFindings: build(doc, [THREE[2]]),
    }));
    const doc = await mount(analyzeFn);
    await toggleSpirit();

    expect(ledgerError().textContent).toContain("The audit timed out. Try again.");
    expect(cardTitles()).toEqual(["Extra option is pre-selected"]);
    expect(hasText(LIMITATIONS_NOTE)).toBe(true);
    expect(screen.queryByRole("heading", { name: "Haunt Meter" })).toBeNull();
    expect(doc.querySelectorAll("[data-phantom-index]")).toHaveLength(1);
    expect(analyzeFn).toHaveBeenCalledTimes(1);

    analyzeFn.mockImplementation(async (d) => ({ status: "success", findings: build(d, THREE) }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    });
    expect(analyzeFn).toHaveBeenCalledTimes(2);
    expect(cardTitles()).toHaveLength(3);
    expect(screen.getByRole("heading", { name: "Haunt Meter" })).toBeTruthy();
  });

  it("turns a rejected scan into a recoverable error with Retry", async () => {
    const analyzeFn = vi.fn<AnalyzeFn>().mockRejectedValue(new Error("boom"));
    await mount(analyzeFn);
    await toggleSpirit();
    expect(ledgerError().textContent).toContain("Results may be incomplete");
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Haunt Meter" })).toBeNull();
    expect(analyzeFn).toHaveBeenCalledTimes(1);

    analyzeFn.mockImplementation(async (d) => ({ status: "success", findings: build(d, THREE) }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    });
    expect(analyzeFn).toHaveBeenCalledTimes(2);
    expect(cardTitles()).toHaveLength(3);
  });

  it("shows Retry for a frame-error result and reruns analyze", async () => {
    const error: AuditError = { stage: "axe", cause: "frame-error", message: "The frame failed." };
    const analyzeFn = vi.fn<AnalyzeFn>(async () => ({ status: "error", error, partialFindings: [] }));
    await mount(analyzeFn);
    await toggleSpirit();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    });
    expect(analyzeFn).toHaveBeenCalledTimes(2);
  });

  it("shows no Retry for an axe-error result, keeping the message, partial findings, note and hidden meter", async () => {
    const error: AuditError = { stage: "axe", cause: "axe-error", message: "Axe could not scan this page." };
    const analyzeFn = vi.fn<AnalyzeFn>(async (doc) => ({
      status: "error",
      error,
      partialFindings: build(doc, [THREE[2]]),
    }));
    await mount(analyzeFn);
    await toggleSpirit();
    expect(ledgerError().textContent).toContain("Axe could not scan this page.");
    expect(screen.queryByRole("button", { name: /retry/i })).toBeNull();
    expect(cardTitles()).toEqual(["Extra option is pre-selected"]);
    expect(hasText(LIMITATIONS_NOTE)).toBe(true);
    expect(screen.queryByRole("heading", { name: "Haunt Meter" })).toBeNull();
    expect(analyzeFn).toHaveBeenCalledTimes(1);
  });
});

describe("stale scans", () => {
  it("discards a result that arrives after Spirit Vision was turned off", async () => {
    const d = deferred();
    const doc = await mount(() => d.promise);
    await toggleSpirit();
    await toggleSpirit();
    await act(async () => {
      d.resolve({ status: "success", findings: build(doc, THREE) });
    });
    expect(cardTitles()).toEqual([]);
    expect(screen.queryByRole("list")).toBeNull();
    expect(phantomAttrCount(doc)).toBe(0);
    expect(screen.queryByRole("heading", { name: "Haunt Meter" })).toBeNull();
  });

  it("discards an old result after the sample changes, and shows only the new scan", async () => {
    const first = deferred();
    const second = deferred();
    const analyzeFn = vi.fn<AnalyzeFn>().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const oldDoc = await mount(analyzeFn);
    await toggleSpirit();
    expect(analyzeFn).toHaveBeenCalledTimes(1);
    const oldFindings = build(oldDoc, [THREE[0]]);

    await act(async () => {
      fireEvent.change(screen.getByLabelText("Sample page"), { target: { value: "lantern-books" } });
    });
    const newDoc = await loadFrame();
    expect(newDoc).not.toBe(oldDoc);
    expect(analyzeFn).toHaveBeenCalledTimes(2);

    await act(async () => {
      first.resolve({ status: "success", findings: oldFindings });
    });
    expect(cardTitles()).toEqual([]);
    expect(screen.getAllByRole("status").some((e) => e.textContent === "Scanning...")).toBe(true);
    expect(phantomAttrCount(newDoc)).toBe(0);

    await act(async () => {
      second.resolve({ status: "success", findings: build(newDoc, [THREE[1]]) });
    });
    expect(cardTitles()).toEqual(["Focus order is odd"]);
  });

  it("lets the later of two overlapping scans win, whichever resolves first", async () => {
    const first = deferred();
    const second = deferred();
    const analyzeFn = vi.fn<AnalyzeFn>().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const doc = await mount(analyzeFn);
    await toggleSpirit();
    await toggleSpirit();
    await toggleSpirit();
    expect(analyzeFn).toHaveBeenCalledTimes(2);

    await act(async () => {
      second.resolve({ status: "success", findings: build(doc, [THREE[1]]) });
    });
    expect(cardTitles()).toEqual(["Focus order is odd"]);
    await act(async () => {
      first.resolve({ status: "success", findings: build(doc, [THREE[0]]) });
    });
    expect(cardTitles()).toEqual(["Focus order is odd"]);
    expect(doc.querySelectorAll("[data-phantom-index]")).toHaveLength(1);
  });

  it("does not show an earlier scan that resolves before the later one", async () => {
    const first = deferred();
    const second = deferred();
    const analyzeFn = vi.fn<AnalyzeFn>().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const doc = await mount(analyzeFn);
    await toggleSpirit();
    await toggleSpirit();
    await toggleSpirit();

    await act(async () => {
      first.resolve({ status: "success", findings: build(doc, [THREE[0]]) });
    });
    expect(cardTitles()).toEqual([]);
    expect(screen.getAllByRole("status").some((e) => e.textContent === "Scanning...")).toBe(true);
    await act(async () => {
      second.resolve({ status: "success", findings: build(doc, [THREE[2]]) });
    });
    expect(cardTitles()).toEqual(["Extra option is pre-selected"]);
  });
});

describe("Haunt Meter tooltip", () => {
  it("shows the exact text on hover and on keyboard focus", async () => {
    const user = userEvent.setup();
    await mount(successOf(THREE));
    await toggleSpirit();
    const tooltip = () => screen.getByRole("tooltip", { hidden: true });
    const info = screen.getByRole("button", { name: "What is this?" });
    expect(tooltip().hidden).toBe(true);

    await user.hover(info);
    expect(tooltip().hidden).toBe(false);
    expect(tooltip().textContent).toBe(TOOLTIP_TEXT);
    await user.unhover(info);
    expect(tooltip().hidden).toBe(true);

    await act(async () => info.focus());
    expect(tooltip().hidden).toBe(false);
    expect(tooltip().textContent).toBe(TOOLTIP_TEXT);
    expect(info.getAttribute("aria-describedby")).toBe(tooltip().id);
    await act(async () => info.blur());
    expect(tooltip().hidden).toBe(true);
  });
});

describe("wording and controls", () => {
  const FORBIDDEN = [/page is accessible/i, /fake countdown/i, /illegal/i, /deceptive intent/i];
  const expectCleanWording = () => {
    const text = document.body.textContent ?? "";
    for (const pattern of FORBIDDEN) expect(text).not.toMatch(pattern);
  };

  it("never uses forbidden phrases in the idle, scanning, success, empty and error states", async () => {
    const d = deferred();
    const analyzeFn = vi.fn<AnalyzeFn>().mockReturnValueOnce(d.promise);
    const doc = await mount(analyzeFn);
    expectCleanWording();

    await toggleSpirit();
    expectCleanWording();

    await act(async () => {
      d.resolve({ status: "success", findings: build(doc, THREE) });
    });
    expect(cardTitles()).toHaveLength(3);
    expectCleanWording();

    analyzeFn.mockResolvedValueOnce({ status: "success", findings: [] });
    await toggleSpirit();
    await toggleSpirit();
    expect(hasText(EMPTY_PRIMARY)).toBe(true);
    expectCleanWording();

    analyzeFn.mockImplementationOnce(async (x) => ({
      status: "error",
      error: { stage: "axe", cause: "timeout", message: "The audit timed out. Try again." },
      partialFindings: build(x, [THREE[2]]),
    }));
    await toggleSpirit();
    await toggleSpirit();
    expect(ledgerError()).toBeTruthy();
    expectCleanWording();
  });

  it("has no dismiss, auto-fix or undo control and never calls window.alert", async () => {
    await mount(successOf(THREE));
    await toggleSpirit();
    const names = screen.getAllByRole("button").map((b) => b.textContent ?? "");
    expect(names.filter((n) => /dismiss|auto-?fix|undo|apply fix/i.test(n))).toEqual([]);
    expect(alertSpy).not.toHaveBeenCalled();
  });
});
