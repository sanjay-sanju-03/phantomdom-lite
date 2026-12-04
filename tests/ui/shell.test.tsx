import { cleanup, fireEvent, render, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { describeInputError, MAX_INPUT_BYTES, prepareDocument } from "../../src/engine/sanitize";
import { App } from "../../src/ui/App";
import { SANITIZE_FAILURE_MESSAGE, submitPastedHtml } from "../../src/ui/documentInput";

// Wrap the real sanitizer so tests can make it throw. The default delegates to the real implementation
// (with a cache so repeated renders of the same sample stay fast).
vi.mock("../../src/engine/sanitize", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/engine/sanitize")>();
  return { ...actual, prepareDocument: vi.fn(actual.prepareDocument) };
});

const prepareMock = vi.mocked(prepareDocument);
const SECRET = "secret internal detail with stack";
const HEAVY = { timeout: 30000 } as const;
const cache = new Map<string, string>();
let realPrepare: (html: string) => string;

function cachedReal(html: string): string {
  const hit = cache.get(html);
  if (hit !== undefined) {
    return hit;
  }
  const out = realPrepare(html);
  cache.set(html, out);
  return out;
}

const fetchSpy = vi.fn();
let xhrSpy: ReturnType<typeof vi.spyOn>;
let setItemSpy: ReturnType<typeof vi.spyOn>;
let originalFetch: typeof globalThis.fetch | undefined;

beforeEach(async () => {
  const actual = await vi.importActual<typeof import("../../src/engine/sanitize")>("../../src/engine/sanitize");
  realPrepare = actual.prepareDocument;
  prepareMock.mockReset();
  prepareMock.mockImplementation(cachedReal);
  originalFetch = globalThis.fetch;
  fetchSpy.mockReset();
  globalThis.fetch = fetchSpy as unknown as typeof fetch;
  xhrSpy = vi.spyOn(XMLHttpRequest.prototype, "open");
  setItemSpy = vi.spyOn(Storage.prototype, "setItem");
});

afterEach(() => {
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

function setup() {
  const user = userEvent.setup();
  const view = render(<App />);
  const screen = within(document.body);
  return { user, view, screen };
}

function docName(): string {
  return document.querySelector(".doc-name strong")?.textContent ?? "";
}

function revision(): number {
  return Number(document.querySelector(".preview-panel")?.getAttribute("data-revision"));
}

function shell(): HTMLElement {
  return document.querySelector<HTMLElement>(".app-shell") as HTMLElement;
}

async function openDialog(user: ReturnType<typeof userEvent.setup>) {
  const screen = within(document.body);
  await user.click(screen.getByRole("button", { name: "Paste HTML" }));
  const dialog = screen.getByRole("dialog", { name: "Paste HTML" });
  return { dialog, textarea: within(dialog).getByLabelText("HTML to preview") as HTMLTextAreaElement };
}

function setText(textarea: HTMLTextAreaElement, value: string) {
  fireEvent.change(textarea, { target: { value } });
}

async function submit(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement) {
  await user.click(within(dialog).getByRole("button", { name: "Preview this HTML" }));
}

describe("shell structure", () => {
  it("has one banner, main and contentinfo, a skip link, and a clean heading outline", HEAVY, async () => {
    const { user, view, screen } = setup();
    expect(screen.getAllByRole("banner")).toHaveLength(1);
    expect(screen.getAllByRole("main")).toHaveLength(1);
    expect(screen.getAllByRole("contentinfo")).toHaveLength(1);

    await user.tab();
    const skip = document.activeElement as HTMLAnchorElement;
    expect(skip.getAttribute("href")).toBe("#main");
    expect(document.getElementById("main")).toBe(screen.getByRole("main"));

    const levels = Array.from(view.container.querySelectorAll("h1,h2,h3,h4,h5,h6")).map((h) => [h.tagName, h.textContent]);
    expect(levels).toEqual([
      ["H1", "PhantomDOM"],
      ["H2", "Sanitized preview"],
      ["H2", "Findings"],
    ]);

    const instruction = view.container.querySelector(".instruction")?.textContent ?? "";
    expect(instruction.split(/(?<=[.!?])\s+/).filter(Boolean).length).toBeLessThanOrEqual(2);

    const footer = screen.getByRole("contentinfo").textContent ?? "";
    expect(footer).toContain("Your HTML is not uploaded, stored or sent anywhere");
    expect(footer).toContain("axe-core (MPL-2.0)");
    expect(footer).toContain("DOMPurify (Apache-2.0 or MPL-2.0 dual license)");
    expect(footer).toContain("Automated checks are not a full audit.");

    expect(view.container.querySelector('a[href^="http"]')).toBeNull();
    expect(view.container.querySelector('img[src^="http"]')).toBeNull();
    expect(view.container.querySelector("link")).toBeNull();
    expect(view.container.innerHTML).not.toMatch(/https?:\/\/|\/\/[a-z0-9.-]+\.[a-z]{2,}/i);
    expectCleanWording();
  });

  it("starts on Grimmart Checkout with three options and a Paste HTML button", HEAVY, () => {
    const { screen } = setup();
    const select = screen.getByLabelText("Sample page") as HTMLSelectElement;
    expect(select.selectedOptions[0]?.textContent).toBe("Grimmart Checkout");
    expect(within(select).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Grimmart Checkout",
      "Moonlit Signup",
      "Lantern Books",
    ]);
    expect(docName()).toBe("Grimmart Checkout");
    expect(revision()).toBe(1);
    expect(screen.getByRole("button", { name: "Paste HTML" })).toBeTruthy();
  });
});

describe("sample selection", () => {
  it("replaces the document and bumps the revision", HEAVY, async () => {
    const { user, screen } = setup();
    const select = screen.getByLabelText("Sample page") as HTMLSelectElement;

    await user.selectOptions(select, "Moonlit Signup");
    expect(docName()).toBe("Moonlit Signup");
    expect(revision()).toBe(2);
    expect(select.selectedOptions[0]?.textContent).toBe("Moonlit Signup");

    await user.selectOptions(select, "Lantern Books");
    expect(docName()).toBe("Lantern Books");
    expect(revision()).toBe(3);
    expect(screen.queryByText("Moonlit Signup", { selector: "strong" })).toBeNull();
    expect(screen.queryByText("Grimmart Checkout", { selector: "strong" })).toBeNull();
  });
});

describe("paste dialog", () => {
  it("opens as a labeled modal, focuses the textarea, traps Tab, and makes the page inert", HEAVY, async () => {
    const { user, screen } = setup();
    const { dialog, textarea } = await openDialog(user);

    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(within(dialog).getByRole("button", { name: "Preview this HTML" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeTruthy();
    expect(document.activeElement).toBe(textarea);
    expect(shell().hasAttribute("inert")).toBe(true);
    expect(shell().contains(dialog)).toBe(false);

    const preview = within(dialog).getByRole("button", { name: "Preview this HTML" });
    const cancel = within(dialog).getByRole("button", { name: "Cancel" });
    await user.tab();
    expect(document.activeElement).toBe(preview);
    await user.tab();
    expect(document.activeElement).toBe(cancel);
    await user.tab();
    expect(document.activeElement).toBe(textarea);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(cancel);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(preview);

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(shell().hasAttribute("inert")).toBe(false);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Paste HTML" }));
  });

  it("Cancel closes the dialog and returns focus to the trigger", HEAVY, async () => {
    const { user, screen } = setup();
    const { dialog } = await openDialog(user);
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(shell().hasAttribute("inert")).toBe(false);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Paste HTML" }));
    expect(docName()).toBe("Grimmart Checkout");
  });
});

describe("paste validation", () => {
  it.each([["empty", ""], ["whitespace-only", "  \n\t  "]])("rejects %s input", HEAVY, async (_label, value) => {
    const { user, screen } = setup();
    const { dialog, textarea } = await openDialog(user);
    setText(textarea, value);
    await submit(user, dialog);

    const alert = within(dialog).getByRole("alert");
    expect(alert.textContent).toBe(describeInputError({ kind: "empty" }));
    expect(textarea.getAttribute("aria-invalid")).toBe("true");
    expect(textarea.getAttribute("aria-describedby")?.split(" ")).toContain(alert.id);
    expect(screen.getByRole("dialog", { name: "Paste HTML" })).toBeTruthy();
    expect(textarea.value).toBe(value);
    expect(docName()).toBe("Grimmart Checkout");
    expect(revision()).toBe(1);

    await user.type(textarea, "x");
    expect(within(dialog).queryByRole("alert")).toBeNull();
    expect(textarea.getAttribute("aria-invalid")).toBeNull();
  });

  it.each([
    ["ASCII over limit", "a".repeat(MAX_INPUT_BYTES + 1), MAX_INPUT_BYTES + 1],
    // 102,401 characters (under 204,800) but 204,802 UTF-8 bytes.
    ["multi-byte over limit by bytes", "é".repeat(MAX_INPUT_BYTES / 2 + 1), MAX_INPUT_BYTES + 2],
  ])("rejects %s and keeps the text and the previous document", HEAVY, async (_label, value, bytes) => {
    const { user } = setup();
    const { dialog, textarea } = await openDialog(user);
    setText(textarea, value);
    await submit(user, dialog);

    const alert = within(dialog).getByRole("alert");
    expect(alert.textContent).toBe(describeInputError({ kind: "too-large", sizeBytes: bytes, limitBytes: MAX_INPUT_BYTES }));
    expect(alert.textContent).toContain("200 KB");
    expect(textarea.value).toBe(value);
    expect(textarea.getAttribute("aria-invalid")).toBe("true");
    expect(docName()).toBe("Grimmart Checkout");
    expect(revision()).toBe(1);
    expect(within(document.body).getByRole("dialog", { name: "Paste HTML" })).toBeTruthy();
  });

  it("accepts exactly 204,800 bytes", HEAVY, async () => {
    const { user, screen } = setup();
    const { dialog, textarea } = await openDialog(user);
    const body = "a".repeat(MAX_INPUT_BYTES - "<p></p>".length);
    const value = `<p>${body}</p>`;
    expect(new TextEncoder().encode(value).length).toBe(MAX_INPUT_BYTES);
    setText(textarea, value);
    await submit(user, dialog);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(docName()).toBe("Pasted HTML");
  });
});

describe("paste success", () => {
  it("shows Pasted HTML, restores focus, and bumps the revision", HEAVY, async () => {
    const { user, screen } = setup();
    const { dialog, textarea } = await openDialog(user);
    setText(textarea, "<h1>Hi</h1><p>text</p>");
    await submit(user, dialog);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(docName()).toBe("Pasted HTML");
    expect(revision()).toBe(2);
    const select = screen.getByLabelText("Sample page") as HTMLSelectElement;
    expect(select.selectedOptions[0]?.textContent).toBe("Pasted HTML");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Paste HTML" }));
    expect(shell().hasAttribute("inert")).toBe(false);
  });

  it("accepts hostile input without rendering it as HTML", HEAVY, async () => {
    const { user, view, screen } = setup();
    const { dialog, textarea } = await openDialog(user);
    setText(textarea, "<script>alert(1)</script><img src=x onerror=alert(1)><p>ok</p>");
    await submit(user, dialog);

    expect(docName()).toBe("Pasted HTML");
    expect(view.container.querySelector("script")).toBeNull();
    expect(document.body.querySelector("script")).toBeNull();
    expect(document.body.querySelector("[onerror]")).toBeNull();
    expect(document.body.querySelector("img")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("sanitizer failure in the dialog", () => {
  it("shows only the fixed message, keeps the document, and Try again re-submits", HEAVY, async () => {
    const { user, screen } = setup();
    const { dialog, textarea } = await openDialog(user);
    setText(textarea, "<p>hello</p>");
    prepareMock.mockImplementation(() => {
      throw new Error(SECRET);
    });
    await submit(user, dialog);

    const alert = within(dialog).getByRole("alert");
    expect(alert.textContent).toContain(SANITIZE_FAILURE_MESSAGE);
    expect(document.body.textContent).not.toContain(SECRET);
    expect(document.body.textContent).not.toMatch(/at .*\(.*:\d+:\d+\)/);
    expect(docName()).toBe("Grimmart Checkout");
    expect(revision()).toBe(1);

    prepareMock.mockImplementation(cachedReal);
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(docName()).toBe("Pasted HTML");
    expect(revision()).toBe(2);
  });
});

describe("sample failure notice", () => {
  it("shows an Input problem alert, is keyboard reachable, retries, and Dismiss focuses Paste HTML", HEAVY, async () => {
    const { user, screen } = setup();
    const select = screen.getByLabelText("Sample page") as HTMLSelectElement;
    prepareMock.mockImplementation(() => {
      throw new Error(SECRET);
    });
    await user.selectOptions(select, "Moonlit Signup");

    const alert = screen.getByRole("alert", { name: "Input problem" });
    expect(alert.textContent).toContain(
      'PhantomDOM could not prepare the sample "Moonlit Signup". The previous document is still shown. Try again.',
    );
    expect(document.body.textContent).not.toContain(SECRET);
    expect(docName()).toBe("Grimmart Checkout");
    expect(revision()).toBe(1);

    const retry = within(alert).getByRole("button", { name: "Try again" });
    const dismiss = within(alert).getByRole("button", { name: "Dismiss" });
    await user.tab();
    const seen = new Set<Element | null>();
    for (let i = 0; i < 12 && !(seen.has(retry) && seen.has(dismiss)); i += 1) {
      seen.add(document.activeElement);
      await user.tab();
    }
    expect(seen.has(retry)).toBe(true);
    expect(seen.has(dismiss)).toBe(true);

    await user.click(dismiss);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Paste HTML" }));
    expect(docName()).toBe("Grimmart Checkout");

    // Retry path: fail again, then succeed.
    await user.selectOptions(select, "Moonlit Signup");
    prepareMock.mockImplementation(cachedReal);
    await user.click(within(screen.getByRole("alert", { name: "Input problem" })).getByRole("button", { name: "Try again" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(docName()).toBe("Moonlit Signup");
  });

  it("shows a notice with no document when the initial sample fails, then recovers", HEAVY, async () => {
    prepareMock.mockImplementation(() => {
      throw new Error(SECRET);
    });
    const { user, screen } = setup();
    const alert = screen.getByRole("alert", { name: "Input problem" });
    expect(alert.textContent).toContain('PhantomDOM could not prepare the sample "Grimmart Checkout". Try again.');
    expect(docName()).toBe("none");
    expect(document.body.textContent).not.toContain(SECRET);

    prepareMock.mockImplementation(cachedReal);
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(docName()).toBe("Grimmart Checkout");
  });
});

describe("Spirit Vision switch", () => {
  it("toggles by click, Enter and Space exactly once each, and keeps its name equal to its text", HEAVY, async () => {
    const { user, view, screen } = setup();
    const findings = () => (view.container.querySelector(".findings-panel")?.textContent ?? "");
    const sw = () => screen.getByRole("switch", { name: /Spirit Vision/ });

    expect(sw().getAttribute("aria-checked")).toBe("false");
    expect(sw().textContent).toBe("Spirit Vision: Off");
    expect(screen.getByRole("switch", { name: "Spirit Vision: Off" })).toBe(sw());
    const offText = findings();
    expect(offText).toContain("Switch on Spirit Vision");

    sw().focus();
    await user.keyboard("{Enter}");
    expect(sw().getAttribute("aria-checked")).toBe("true");
    expect(sw().textContent).toBe("Spirit Vision: On");
    expect(screen.getByRole("switch", { name: "Spirit Vision: On" })).toBe(sw());
    expect(findings()).toContain("Spirit Vision is on");
    expect(findings()).not.toBe(offText);
    expect(findings()).not.toMatch(/scanned|found|detected|no automated findings/i);

    await user.keyboard("{Enter}");
    expect(sw().getAttribute("aria-checked")).toBe("false");
    expect(findings()).toBe(offText);

    await user.keyboard(" ");
    expect(sw().getAttribute("aria-checked")).toBe("true");
    await user.keyboard(" ");
    expect(sw().getAttribute("aria-checked")).toBe("false");

    await user.click(sw());
    expect(sw().getAttribute("aria-checked")).toBe("true");
    await user.click(sw());
    expect(sw().getAttribute("aria-checked")).toBe("false");
  });
});

describe("wording guard", () => {
  it("never uses forbidden claims in any state", HEAVY, async () => {
    const { user, screen } = setup();
    expectCleanWording();

    await user.click(screen.getByRole("switch", { name: /Spirit Vision/ }));
    expectCleanWording();

    const { dialog, textarea } = await openDialog(user);
    expectCleanWording();
    await submit(user, dialog);
    expectCleanWording();
    setText(textarea, "a".repeat(MAX_INPUT_BYTES + 1));
    await submit(user, dialog);
    expectCleanWording();
    prepareMock.mockImplementation(() => {
      throw new Error(SECRET);
    });
    setText(textarea, "<p>x</p>");
    await submit(user, dialog);
    expectCleanWording();
    prepareMock.mockImplementation(cachedReal);
    await user.click(within(dialog).getByRole("button", { name: "Try again" }));
    expectCleanWording();

    prepareMock.mockImplementation(() => {
      throw new Error(SECRET);
    });
    await user.selectOptions(screen.getByLabelText("Sample page"), "Lantern Books");
    expectCleanWording();
  });
});

describe("submitPastedHtml", () => {
  it("rejects empty and whitespace-only input", () => {
    for (const value of ["", "   \n\t"]) {
      expect(submitPastedHtml(value)).toEqual({ ok: false, kind: "empty", message: describeInputError({ kind: "empty" }) });
    }
  });

  it("rejects input over the byte limit, including multi-byte text under the character limit", () => {
    const ascii = submitPastedHtml("a".repeat(MAX_INPUT_BYTES + 1));
    expect(ascii.ok).toBe(false);
    expect(!ascii.ok && ascii.kind).toBe("too-large");
    expect(!ascii.ok && ascii.message).toContain("200 KB");

    const multi = "é".repeat(MAX_INPUT_BYTES / 2 + 1);
    expect(multi.length).toBeLessThan(MAX_INPUT_BYTES);
    const result = submitPastedHtml(multi);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.kind).toBe("too-large");
  });

  it("accepts valid input", () => {
    const result = submitPastedHtml("<h1>Hi</h1><p>text</p>");
    expect(result.ok).toBe(true);
    expect(result.ok && result.stampedHtml).toContain("<h1");
  });

  it("returns the fixed message when the sanitizer throws, without leaking the thrown text", () => {
    prepareMock.mockImplementation(() => {
      throw new Error(SECRET);
    });
    const result = submitPastedHtml("<p>x</p>");
    expect(result).toEqual({ ok: false, kind: "sanitize", message: SANITIZE_FAILURE_MESSAGE });
    expect(JSON.stringify(result)).not.toContain("secret");
  });
});
