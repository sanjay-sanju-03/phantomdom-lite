import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { meterScore } from "../../src/engine/score";
import { MeterDisplay } from "../../src/ui/MeterDisplay";

const TOOLTIP = "A weighted count of findings. Not an accessibility score, and not a compliance or risk rating.";
const findings = [{ severity: "critical" as const }, { severity: "serious" as const }, { severity: "minor" as const }];

afterEach(cleanup);

/** Text of the subtree, skipping elements with the `hidden` attribute. */
function visibleText(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent ?? "";
  }
  if (node instanceof HTMLElement && node.hidden) {
    return "";
  }
  return Array.from(node.childNodes).map(visibleText).join(" ");
}

function allAttributeText(root: HTMLElement): string {
  return Array.from(root.querySelectorAll("*"))
    .flatMap((el) => Array.from(el.attributes).filter((a) => a.name.startsWith("aria-") && a.name !== "aria-describedby" && a.name !== "aria-labelledby").map((a) => a.value))
    .join(" ");
}

describe("MeterDisplay", () => {
  it("shows the Haunt Meter name and the value as text", () => {
    render(<MeterDisplay findings={findings} />);
    expect(screen.getByRole("heading", { name: "Haunt Meter" })).toBeTruthy();
    expect(screen.getByText(`${meterScore(findings)} of 100`)).toBeTruthy();
  });

  it("shows 0 of 100 with no findings", () => {
    render(<MeterDisplay findings={[]} />);
    expect(screen.getByText("0 of 100")).toBeTruthy();
  });

  it("renders nothing when hidden", () => {
    const { container } = render(<MeterDisplay findings={findings} hidden />);
    expect(container.innerHTML).toBe("");
  });

  it("shows the exact tooltip on hover and hides it on leave", async () => {
    const user = userEvent.setup();
    render(<MeterDisplay findings={findings} />);
    const tip = screen.getByRole("tooltip", { hidden: true });
    expect(tip.hidden).toBe(true);
    const button = screen.getByRole("button", { name: "What is this?" });
    await user.hover(button);
    expect(tip.hidden).toBe(false);
    expect(tip.textContent).toBe(TOOLTIP);
    await user.unhover(button);
    expect(tip.hidden).toBe(true);
  });

  it("shows the exact tooltip on keyboard focus, linked by aria-describedby", async () => {
    const user = userEvent.setup();
    render(<MeterDisplay findings={findings} />);
    await user.tab();
    const button = screen.getByRole("button", { name: "What is this?" });
    expect(document.activeElement).toBe(button);
    const tip = screen.getByRole("tooltip");
    expect(button.getAttribute("aria-describedby")).toBe(tip.id);
    expect(tip.textContent).toBe(TOOLTIP);
  });

  it("dismisses the tooltip with Escape", async () => {
    const user = userEvent.setup();
    render(<MeterDisplay findings={findings} />);
    await user.tab();
    expect(screen.getByRole("tooltip", { hidden: true }).hidden).toBe(false);
    await user.keyboard("{Escape}");
    expect(screen.getByRole("tooltip", { hidden: true }).hidden).toBe(true);
  });

  it("uses 'score' only inside the tooltip, and no 'risk' or 'compliance' elsewhere", async () => {
    const user = userEvent.setup();
    const { container } = render(<MeterDisplay findings={findings} />);
    const closed = visibleText(container) + " " + allAttributeText(container);
    expect(closed).not.toMatch(/score|risk|compliance/i);

    await user.tab();
    const open = visibleText(container).replace(TOOLTIP, "") + " " + allAttributeText(container);
    expect(open).not.toMatch(/score|risk|compliance/i);
  });
});
