import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Category, Finding, LocatedFinding, Severity } from "../../src/engine/types";
import {
  EMPTY_PRIMARY,
  EMPTY_SECONDARY,
  FindingsLedger,
  LIMITATIONS_NOTE,
  NO_MATCH_MESSAGE,
  type LedgerState,
} from "../../src/ui/FindingsLedger";
import { MIMIC_DISCLAIMER } from "../../src/ui/FindingCard";

afterEach(cleanup);

function located(stampedId: string, ruleId: string, category: Category, severity: Severity): LocatedFinding {
  const finding: Finding = {
    id: `${ruleId}-${stampedId}`,
    ruleId,
    category,
    severity,
    suspected: category === "mimic",
    title: `Title ${ruleId} ${stampedId}`,
    explanation: category === "mimic" ? `${MIMIC_DISCLAIMER} Some pattern.` : "Explanation.",
    evidence: "evidence",
    selector: "#x",
    htmlSnippet: "<p>x</p>",
    suggestedFix: "Fix it.",
  };
  return { finding, stampedId };
}

// Deliberately out of order: numeric stamped ids 10, 2, 2 (two rules on one element).
const FINDINGS = [
  located("10", "color-contrast", "poltergeist", "serious"),
  located("2", "phantom-b", "banshee", "moderate"),
  located("2", "phantom-a", "mimic", "suspected"),
];

function renderLedger(state: LedgerState, props: { selectedId?: string | null; onRetry?: () => void } = {}) {
  return render(
    <FindingsLedger
      state={state}
      selectedId={props.selectedId ?? null}
      onSelect={() => undefined}
      onRetry={props.onRetry ?? (() => undefined)}
    />,
  );
}

describe("FindingsLedger", () => {
  it("shows the Spirit Vision prompt when idle and no findings or meter", () => {
    renderLedger({ status: "idle" });
    expect(screen.getByText(/Turn on Spirit Vision/)).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.queryByText("Haunt Meter")).toBeNull();
  });

  it("renders a status element with Scanning... while scanning", () => {
    renderLedger({ status: "scanning" });
    expect(screen.getByRole("status").textContent).toContain("Scanning...");
  });

  it("lists findings in orderFindings order, numbered 1..n", () => {
    renderLedger({ status: "success", findings: FINDINGS });
    const items = screen.getAllByRole("listitem");
    expect(items.map((li) => li.getAttribute("value"))).toEqual(["1", "2", "3"]);
    // Stamped 2 first (phantom-a, phantom-b by rule id), then 10.
    expect(items[0].textContent).toContain("Title phantom-a 2");
    expect(items[1].textContent).toContain("Title phantom-b 2");
    expect(items[2].textContent).toContain("Title color-contrast 10");
    expect(screen.getByText("Showing 3 of 3 findings")).toBeTruthy();
    expect(screen.getByText("Haunt Meter")).toBeTruthy();
  });

  it("filters by category and severity, keeps original numbers, and updates counts", async () => {
    const user = userEvent.setup();
    renderLedger({ status: "success", findings: FINDINGS });
    await user.click(screen.getByRole("checkbox", { name: "Banshee" }));
    expect(screen.getByText("Showing 1 of 3 findings")).toBeTruthy();
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(1);
    expect(items[0].getAttribute("value")).toBe("2");
    await user.click(screen.getByRole("checkbox", { name: "Banshee" }));
    await user.click(screen.getByRole("checkbox", { name: "Serious" }));
    expect(screen.getByText("Showing 1 of 3 findings")).toBeTruthy();
    expect(screen.getAllByRole("listitem")[0].getAttribute("value")).toBe("3");
  });

  it("shows a no-match message with a clear-filters button that restores the list", async () => {
    const user = userEvent.setup();
    renderLedger({ status: "success", findings: FINDINGS });
    await user.click(screen.getByRole("checkbox", { name: "Banshee" }));
    await user.click(screen.getByRole("checkbox", { name: "Critical" }));
    expect(screen.getByText(NO_MATCH_MESSAGE)).toBeTruthy();
    expect(screen.getByText("Showing 0 of 3 findings")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.queryByText(NO_MATCH_MESSAGE)).toBeNull();
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
  });

  it("filters are keyboard operable", async () => {
    const user = userEvent.setup();
    renderLedger({ status: "success", findings: FINDINGS });
    const box = screen.getByRole("checkbox", { name: "Mimic" });
    box.focus();
    await user.keyboard(" ");
    expect(screen.getByText("Showing 1 of 3 findings")).toBeTruthy();
  });

  it("shows primary and secondary empty text, the limitations note, and the meter for zero findings", () => {
    renderLedger({ status: "success", findings: [] });
    expect(screen.getByText(EMPTY_PRIMARY)).toBeTruthy();
    expect(screen.getByText(EMPTY_SECONDARY)).toBeTruthy();
    expect(screen.getByText(LIMITATIONS_NOTE)).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.getByText("0 of 100")).toBeTruthy();
  });

  it("on error (timeout) shows the message, partial findings, limitations note and Retry, and hides the meter", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    renderLedger(
      {
        status: "error",
        error: { stage: "axe", cause: "timeout", message: "The scan timed out." },
        partialFindings: [FINDINGS[2]],
      },
      { onRetry },
    );
    const alert = screen.getByText(/The scan timed out\./).closest<HTMLElement>('[role="alert"]');
    expect(alert).not.toBeNull();
    if (!alert) return;
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByText("Title phantom-a 2")).toBeTruthy();
    expect(screen.getByText(LIMITATIONS_NOTE)).toBeTruthy();
    expect(screen.queryByText("Haunt Meter")).toBeNull();
    await user.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it.each(["timeout", "frame-error"] as const)("shows Retry for cause %s", (cause) => {
    renderLedger({ status: "error", error: { stage: "axe", cause, message: "Failed." }, partialFindings: [] });
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });

  it("shows Retry when analyze itself rejected", () => {
    renderLedger({
      status: "error",
      error: { stage: "axe", cause: "axe-error", message: "Stopped." },
      partialFindings: [],
      analyzeRejected: true,
    });
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });

  it("shows no Retry for axe-error but keeps message, partial findings, limitations note and hidden meter", () => {
    renderLedger({
      status: "error",
      error: { stage: "axe", cause: "axe-error", message: "Axe failed on this page." },
      partialFindings: [FINDINGS[2]],
    });
    expect(screen.getByText(/Axe failed on this page\./).closest('[role="alert"]')).not.toBeNull();
    expect(screen.queryByRole("button", { name: /retry/i })).toBeNull();
    expect(screen.getAllByRole("listitem").length).toBeGreaterThan(0);
    expect(screen.getByText(LIMITATIONS_NOTE)).toBeTruthy();
    expect(screen.queryByText("Haunt Meter")).toBeNull();
  });

  it("on error without partial findings still shows the notice, retry and limitations note", () => {
    renderLedger({
      status: "error",
      error: { stage: "axe", cause: "frame-error", message: "Frame failed." },
      partialFindings: [],
    });
    expect(screen.getByRole("alert").textContent).toContain("Frame failed.");
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.getByText(LIMITATIONS_NOTE)).toBeTruthy();
  });

  it("shows the Mimic disclaimer on Mimic cards and no export, dismiss, fix or undo control", () => {
    renderLedger({ status: "success", findings: FINDINGS });
    expect(screen.getAllByText(MIMIC_DISCLAIMER)).toHaveLength(1);
    const names = screen.getAllByRole("button").map((b) => b.textContent ?? "");
    expect(names.some((n) => /export|dismiss|undo|auto/i.test(n))).toBe(false);
  });

  it("marks the selected finding", () => {
    renderLedger({ status: "success", findings: FINDINGS }, { selectedId: "phantom-b-2" });
    const pressed = screen.getAllByRole("button").filter((b) => b.getAttribute("aria-pressed") === "true");
    expect(pressed).toHaveLength(1);
    expect(pressed[0].textContent).toContain("Title phantom-b 2");
  });
});
