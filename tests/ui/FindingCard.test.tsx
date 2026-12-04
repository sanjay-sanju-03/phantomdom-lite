import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Finding } from "../../src/engine/types";
import {
  COPY_FAILURE_MESSAGE,
  COPY_SUCCESS_MESSAGE,
  FindingCard,
  MIMIC_DISCLAIMER,
} from "../../src/ui/FindingCard";

function makeFinding(overrides: Partial<Finding> = {}): Finding {
  return {
    id: "f1",
    ruleId: "image-alt",
    category: "poltergeist",
    severity: "serious",
    suspected: false,
    title: "Image missing alt",
    explanation: "Images need alt text.",
    evidence: 'src="a.png"',
    selector: "img",
    htmlSnippet: '<img src="a.png"><b id="injected">bold</b>',
    suggestedFix: "Add alt text.",
    ...overrides,
  };
}

function stubClipboard(writeText: (t: string) => Promise<void>): void {
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("FindingCard", () => {
  it("shows ghost name, severity text, impact, and renders the snippet as text", () => {
    const { container } = render(
      <FindingCard finding={makeFinding()} index={1} selected={false} onSelect={() => {}} />,
    );
    expect(screen.getByText("Poltergeist")).toBeTruthy();
    expect(screen.getByText("Severity: Serious")).toBeTruthy();
    expect(screen.getByText(/screen reader get no description/)).toBeTruthy();
    expect(screen.getByText('<img src="a.png"><b id="injected">bold</b>')).toBeTruthy();
    expect(container.querySelector("img, #injected")).toBeNull();
  });

  it("shows the exact Mimic disclaimer only on Mimic cards", () => {
    const mimic = makeFinding({ category: "mimic", severity: "suspected", suspected: true, explanation: `${MIMIC_DISCLAIMER} Wording may pressure.` });
    const { rerender } = render(<FindingCard finding={mimic} index={1} selected={false} onSelect={() => {}} />);
    expect(screen.getAllByText(MIMIC_DISCLAIMER)).toHaveLength(1);
    rerender(<FindingCard finding={makeFinding()} index={1} selected={false} onSelect={() => {}} />);
    expect(screen.queryByText(MIMIC_DISCLAIMER)).toBeNull();
  });

  it("calls onSelect with the finding id and exposes aria-pressed", async () => {
    const onSelect = vi.fn();
    const { rerender } = render(<FindingCard finding={makeFinding()} index={1} selected={false} onSelect={onSelect} />);
    const button = screen.getByRole("button", { pressed: false });
    await userEvent.click(button);
    expect(onSelect).toHaveBeenCalledWith("f1");
    rerender(<FindingCard finding={makeFinding()} index={1} selected onSelect={onSelect} />);
    expect(screen.getByRole("button", { pressed: true })).toBeTruthy();
  });

  it("copies the suggested fix and confirms in text", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard(writeText);
    render(<FindingCard finding={makeFinding()} index={1} selected={false} onSelect={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Copy suggested fix" }));
    expect(writeText).toHaveBeenCalledWith("Add alt text.");
    expect(await screen.findByText(COPY_SUCCESS_MESSAGE)).toBeTruthy();
  });

  it("shows an inline alert on clipboard failure and never calls window.alert", async () => {
    const alertSpy = vi.fn();
    vi.stubGlobal("alert", alertSpy);
    stubClipboard(() => Promise.reject(new Error("denied")));
    render(<FindingCard finding={makeFinding()} index={1} selected={false} onSelect={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Copy suggested fix" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(COPY_FAILURE_MESSAGE);
    expect(alertSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
