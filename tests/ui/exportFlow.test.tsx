/**
 * UI tests for the export action (task 18.2). The App gets a stubbed `analyzeFn`, like tests/ui/auditFlow.test.tsx.
 * Validates: Requirements 9.1, 9.2.
 *
 * jsdom has no URL.createObjectURL / revokeObjectURL, so both are installed as mocks. HTMLAnchorElement.prototype.click
 * is mocked so no navigation happens, and records the anchor state at click time. The Blob handed to createObjectURL is
 * read back with FileReader, so the downloaded text is checked, not the exporter alone.
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

import { orderFindings } from "../../src/engine/analyze";
import { EMPTY_FINDINGS_TEXT, EXPORT_FILENAME, LIMITATIONS_NOTE, MIMIC_DISCLAIMER, exportMarkdown } from "../../src/engine/ears";
import type { AuditError, AuditResult, Category, LocatedFinding, Severity } from "../../src/engine/types";
import { App, type AnalyzeFn } from "../../src/ui/App";
import { EXPORT_REASON_ERROR, EXPORT_REASON_OFF, EXPORT_REASON_SCANNING } from "../../src/ui/ExportButton";

const TOKENS: Record<string, string> = {
  "--color-poltergeist": "rgb(1, 2, 3)",
  "--color-banshee": "rgb(4, 5, 6)",
  "--color-mimic": "rgb(7, 8, 9)",
  "--color-text": "rgb(10, 11, 12)",
  "--color-surface-2": "rgb(13, 14, 15)",
  "--color-focus": "rgb(16, 17, 18)",
};
const BUTTON_NAME = "Export Kiro requirements";
const FORBIDDEN = [/page is accessible/i, /fake countdown/i, /illegal/i, /deceptive intent/i];

function blockNativeLoad(event: Event): void {
  if (event.isTrusted) event.stopImmediatePropagation();
}

interface AnchorRecord {
  anchor: HTMLAnchorElement;
  download: string;
  href: string;
  connectedAtClick: boolean;
}

const blobs = new Map<string, Blob>();
let urlCounter = 0;
let createSpy: ReturnType<typeof vi.fn>;
let revokeSpy: ReturnType<typeof vi.fn>;
let clicks: AnchorRecord[];
const originalCreate = (URL as { createObjectURL?: unknown }).createObjectURL;
const originalRevoke = (URL as { revokeObjectURL?: unknown }).revokeObjectURL;

beforeEach(() => {
  document.addEventListener("load", blockNativeLoad, true);
  for (const [k, v] of Object.entries(TOKENS)) document.documentElement.style.setProperty(k, v);
  blobs.clear();
  urlCounter = 0;
  clicks = [];
  createSpy = vi.fn((blob: Blob) => {
    urlCounter += 1;
    const url = `blob:phantomdom-test/${urlCounter}`;
    blobs.set(url, blob);
    return url;
  });
  revokeSpy = vi.fn();
  Object.defineProperty(URL, "createObjectURL", { configurable: true, writable: true, value: createSpy });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, writable: true, value: revokeSpy });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    clicks.push({ anchor: this, download: this.download, href: this.getAttribute("href") ?? "", connectedAtClick: this.isConnected });
  });
});

afterEach(() => {
  document.removeEventListener("load", blockNativeLoad, true);
  for (const k of Object.keys(TOKENS)) document.documentElement.style.removeProperty(k);
  cleanup();
  vi.restoreAllMocks();
  Object.defineProperty(URL, "createObjectURL", { configurable: true, writable: true, value: originalCreate });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, writable: true, value: originalRevoke });
});

interface Spec {
  index: number;
  category: Category;
  severity: Severity;
  ruleId: string;
  title: string;
}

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
        evidence: `Stub evidence ${s.ruleId}`,
        selector: `el${s.index}`,
        htmlSnippet: "<p>stub</p>",
        suggestedFix: `Fix text for ${s.ruleId}`,
      },
    };
  });
}

const THREE: readonly Spec[] = [
  { index: 0, category: "poltergeist", severity: "serious", ruleId: "image-alt", title: "Image lacks alt text" },
  { index: 1, category: "banshee", severity: "minor", ruleId: "focus-order", title: "Focus order is odd" },
  { index: 2, category: "mimic", severity: "suspected", ruleId: "pre-checked-extra", title: "Extra option is pre-selected" },
];
const OTHER: readonly Spec[] = [
  { index: 0, category: "poltergeist", severity: "moderate", ruleId: "label", title: "Field lacks a label" },
];

const successOf =
  (specs: readonly Spec[]): AnalyzeFn =>
  async (doc) => ({ status: "success", findings: build(doc, specs) });

const expectedFor = (located: readonly LocatedFinding[], documentName: string): string =>
  exportMarkdown(orderFindings([...located]).map((l) => l.finding), { documentName });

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

async function loadFrame(): Promise<Document> {
  const frame = document.querySelectorAll("iframe")[0];
  const doc = frame.contentDocument as Document;
  doc.open();
  doc.write(frame.getAttribute("srcdoc") as string);
  doc.close();
  await act(async () => {
    fireEvent.load(frame);
  });
  return doc;
}

async function mount(analyzeFn: AnalyzeFn): Promise<Document> {
  render(<App analyzeFn={analyzeFn} />);
  return loadFrame();
}

async function toggleSpirit() {
  await act(async () => {
    fireEvent.click(screen.getByRole("switch"));
  });
}

const exportButton = (): HTMLElement => screen.getByRole("button", { name: BUTTON_NAME });
const docName = (): string => document.querySelector(".doc-name strong")?.textContent ?? "";

async function clickExport() {
  await act(async () => {
    fireEvent.click(exportButton());
  });
}

function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

/** Text of the Blob from the n-th createObjectURL call. */
async function downloadedText(n = 0): Promise<string> {
  return readBlob(createSpy.mock.calls[n][0] as Blob);
}

function expectDisabledWith(reason: string) {
  const button = exportButton();
  expect(button.getAttribute("aria-disabled")).toBe("true");
  const describedBy = button.getAttribute("aria-describedby");
  expect(describedBy).toBeTruthy();
  const reasonEl = document.getElementById(describedBy as string);
  expect(reasonEl?.textContent).toBe(reason);
  expect(reasonEl?.hidden).toBeFalsy();
}

function expectCleanWording() {
  const text = document.body.textContent ?? "";
  for (const pattern of FORBIDDEN) expect(text).not.toMatch(pattern);
}

describe("successful export", () => {
  it("creates an anchor named phantomdom-requirements.md and removes it afterwards", async () => {
    await mount(successOf(THREE));
    await toggleSpirit();
    await clickExport();

    expect(EXPORT_FILENAME).toBe("phantomdom-requirements.md");
    expect(clicks).toHaveLength(1);
    expect(clicks[0].download).toBe(EXPORT_FILENAME);
    expect(clicks[0].connectedAtClick).toBe(true);
    expect(clicks[0].anchor.isConnected).toBe(false);
    expect(document.querySelectorAll("a[download]")).toHaveLength(0);
  });

  it("uses the exact Blob type and the exporter text for the same scan, in ledger order", async () => {
    const analyzeFn = vi.fn<AnalyzeFn>(async (doc) => ({ status: "success", findings: build(doc, THREE) }));
    const doc = await mount(analyzeFn);
    await toggleSpirit();
    await clickExport();

    expect(createSpy).toHaveBeenCalledTimes(1);
    const blob = createSpy.mock.calls[0][0] as Blob;
    expect(blob.type).toBe("text/markdown;charset=utf-8");
    expect(await readBlob(blob)).toBe(expectedFor(build(doc, THREE), "Grimmart Checkout"));
    expect(docName()).toBe("Grimmart Checkout");
  });

  it("produces byte-identical output for two exports of the same scan", async () => {
    await mount(successOf(THREE));
    await toggleSpirit();
    await clickExport();
    await clickExport();

    expect(createSpy).toHaveBeenCalledTimes(2);
    const first = await downloadedText(0);
    const second = await downloadedText(1);
    expect(second).toBe(first);
    expect(new TextEncoder().encode(second)).toEqual(new TextEncoder().encode(first));
  });

  it("revokes the created object URL and sets the anchor href to it", async () => {
    await mount(successOf(THREE));
    await toggleSpirit();
    await clickExport();

    const url = createSpy.mock.results[0].value as string;
    expect(clicks[0].href).toBe(url);
    expect(revokeSpy).toHaveBeenCalledTimes(1);
    expect(revokeSpy).toHaveBeenCalledWith(url);
  });

  it("exports the Mimic disclaimer, the limitations note, and no banned phrase", async () => {
    await mount(successOf(THREE));
    await toggleSpirit();
    expectCleanWording();
    await clickExport();
    const text = await downloadedText();

    expect(text).toContain(MIMIC_DISCLAIMER);
    expect(MIMIC_DISCLAIMER).toBe("Possible pattern: heuristic, verify manually.");
    expect(text).toContain(LIMITATIONS_NOTE);
    for (const pattern of FORBIDDEN) expect(text).not.toMatch(pattern);
    expect(exportButton().getAttribute("aria-disabled")).toBeNull();
  });

  it("exports all findings even when ledger filters hide some", async () => {
    const doc = await mount(successOf(THREE));
    await toggleSpirit();
    fireEvent.click(screen.getByRole("checkbox", { name: "Mimic" }));
    expect(document.querySelectorAll(".finding-card__title")).toHaveLength(1);
    await clickExport();

    expect(await downloadedText()).toBe(expectedFor(build(doc, THREE), "Grimmart Checkout"));
    const text = await downloadedText();
    expect(text).toContain("image-alt");
    expect(text).toContain("focus-order");
    expect(text).toContain("pre-checked-extra");
  });

  it("exports a zero-findings success with the empty text and the limitations note", async () => {
    await mount(successOf([]));
    await toggleSpirit();
    expect(exportButton().getAttribute("aria-disabled")).toBeNull();
    expect(exportButton().getAttribute("aria-describedby")).toBeNull();
    await clickExport();

    const text = await downloadedText();
    expect(text).toBe(exportMarkdown([], { documentName: "Grimmart Checkout" }));
    expect(text).toContain(EMPTY_FINDINGS_TEXT);
    expect(text).toContain(LIMITATIONS_NOTE);
    expect(text).not.toMatch(/page is accessible/i);
    expect(clicks).toHaveLength(1);
  });
});

describe("disabled states", () => {
  it("is disabled with a reason while Spirit Vision is off, and activation does nothing", async () => {
    await mount(successOf(THREE));
    expectDisabledWith(EXPORT_REASON_OFF);
    expect(screen.getByRole("button", { name: BUTTON_NAME })).toBeTruthy();
    await clickExport();
    expect(createSpy).not.toHaveBeenCalled();
    expect(clicks).toHaveLength(0);
    expectCleanWording();
  });

  it("is disabled with a reason while scanning, and activation does nothing", async () => {
    const d = deferred();
    await mount(() => d.promise);
    await toggleSpirit();
    expect(screen.getAllByRole("status").some((e) => e.textContent === "Scanning...")).toBe(true);
    expectDisabledWith(EXPORT_REASON_SCANNING);
    await clickExport();
    expect(createSpy).not.toHaveBeenCalled();
    expectCleanWording();
    await act(async () => {
      d.resolve({ status: "success", findings: [] });
    });
  });

  it("is disabled in the axe-error state and never exports partial findings", async () => {
    const error: AuditError = { stage: "axe", cause: "axe-error", message: "Axe could not scan this page." };
    await mount(async (doc) => ({ status: "error", error, partialFindings: build(doc, [THREE[2]]) }));
    await toggleSpirit();
    expect(document.querySelectorAll(".finding-card__title")).toHaveLength(1);
    expectDisabledWith(EXPORT_REASON_ERROR);
    await clickExport();
    fireEvent.keyDown(exportButton(), { key: "Enter" });
    expect(createSpy).not.toHaveBeenCalled();
    expect(clicks).toHaveLength(0);
    expectCleanWording();
  });

  it("stays reachable by keyboard and keeps its accessible name while disabled", async () => {
    const user = userEvent.setup();
    await mount(successOf(THREE));
    const button = exportButton();
    expect(button.getAttribute("disabled")).toBeNull();
    let reached = false;
    for (let i = 0; i < 40 && !reached; i += 1) {
      await user.tab();
      reached = document.activeElement === button;
    }
    expect(reached).toBe(true);

    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    expect(createSpy).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: BUTTON_NAME })).toBe(button);
  });
});

describe("stale scans and Spirit Vision", () => {
  it("does not export an old scan after the sample changes, and exports only the new scan once it resolves", async () => {
    const first = deferred();
    const second = deferred();
    const analyzeFn = vi.fn<AnalyzeFn>().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const oldDoc = await mount(analyzeFn);
    await toggleSpirit();
    const oldFindings = build(oldDoc, THREE);

    await act(async () => {
      fireEvent.change(screen.getByLabelText("Sample page"), { target: { value: "lantern-books" } });
    });
    const newDoc = await loadFrame();
    expect(analyzeFn).toHaveBeenCalledTimes(2);

    await act(async () => {
      first.resolve({ status: "success", findings: oldFindings });
    });
    expectDisabledWith(EXPORT_REASON_SCANNING);
    await clickExport();
    expect(createSpy).not.toHaveBeenCalled();

    const newFindings = build(newDoc, OTHER);
    await act(async () => {
      second.resolve({ status: "success", findings: newFindings });
    });
    expect(exportButton().getAttribute("aria-disabled")).toBeNull();
    await clickExport();

    expect(createSpy).toHaveBeenCalledTimes(1);
    const text = await downloadedText();
    expect(docName()).toBe("Lantern Books");
    expect(text).toBe(expectedFor(newFindings, "Lantern Books"));
    expect(text).toContain("label");
    expect(text).not.toContain("image-alt");
    expect(text).not.toContain("focus-order");
    expect(text).not.toContain("pre-checked-extra");

    await toggleSpirit();
    expectDisabledWith(EXPORT_REASON_OFF);
    await clickExport();
    expect(createSpy).toHaveBeenCalledTimes(1);
  });
});

describe("local-only behavior and controls", () => {
  it("makes no network or storage access during export", async () => {
    const fetchSpy = vi.fn();
    const beaconSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    Object.defineProperty(navigator, "sendBeacon", { configurable: true, writable: true, value: beaconSpy });
    const xhrOpen = vi.spyOn(XMLHttpRequest.prototype, "open");
    const xhrSend = vi.spyOn(XMLHttpRequest.prototype, "send");
    await mount(successOf(THREE));
    await toggleSpirit();

    const storageSpies = (["getItem", "setItem", "removeItem", "clear", "key"] as const).map((m) =>
      vi.spyOn(Storage.prototype, m),
    );
    await clickExport();

    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(beaconSpy).not.toHaveBeenCalled();
    expect(xhrOpen).not.toHaveBeenCalled();
    expect(xhrSend).not.toHaveBeenCalled();
    for (const spy of storageSpies) expect(spy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, "sendBeacon");
  });

  it("has no dismiss, auto-fix or undo control next to the export action", async () => {
    await mount(successOf(THREE));
    await toggleSpirit();
    const names = screen.getAllByRole("button").map((b) => b.textContent ?? "");
    expect(names).toContain(BUTTON_NAME);
    expect(names.filter((n) => /dismiss|auto-?fix|undo|apply fix/i.test(n))).toEqual([]);
    expectCleanWording();
  });
});

describe("export button placement", () => {
  const follows = (a: Node, b: Node): boolean => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

  it("sits after the title and meter, before the filters and first card on success, and is present in idle, scanning and error", async () => {
    const d = deferred();
    const error: AuditError = { stage: "axe", cause: "axe-error", message: "Axe could not scan this page." };
    const analyzeFn = vi
      .fn<AnalyzeFn>()
      .mockReturnValueOnce(d.promise)
      .mockImplementationOnce(async (doc) => ({ status: "error", error, partialFindings: build(doc, THREE) }));
    await mount(analyzeFn);

    // idle
    expect(exportButton()).toBeTruthy();
    const title = document.getElementById("findings-ledger-title") as HTMLElement;
    expect(follows(title, exportButton())).toBe(true);

    // scanning
    await toggleSpirit();
    expect(exportButton()).toBeTruthy();
    await act(async () => {
      d.resolve({ status: "success", findings: build(document.querySelectorAll("iframe")[0].contentDocument as Document, THREE) });
    });

    // success
    const button = exportButton();
    const meter = screen.getByRole("heading", { name: "Haunt Meter" });
    const filters = screen.getByText("Filter by category");
    const firstCard = document.querySelector(".finding-card__title") as HTMLElement;
    expect(follows(title, meter)).toBe(true);
    expect(follows(meter, button)).toBe(true);
    expect(follows(button, filters)).toBe(true);
    expect(follows(button, firstCard)).toBe(true);

    // error
    await toggleSpirit();
    await toggleSpirit();
    expect(exportButton()).toBeTruthy();
    expect(follows(title, exportButton())).toBe(true);
    expectDisabledWith(EXPORT_REASON_ERROR);
  });
});
