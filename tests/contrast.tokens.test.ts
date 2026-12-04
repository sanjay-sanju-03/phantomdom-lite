import { describe, expect, it } from "vitest";
import tokensCss from "../src/styles/tokens.css?raw";
import { contrastRatio, DESIGN_TOKEN_TEXT_PAIRS } from "../src/engine/contrast";

/** Maps each pair-list color name to its CSS variable in tokens.css. */
const CSS_VARIABLE_BY_NAME: Record<string, string> = {
  background: "--color-bg",
  "surface 1": "--color-surface-1",
  "surface 2": "--color-surface-2",
  "main text": "--color-text",
  "muted text": "--color-text-muted",
  "Poltergeist violet": "--color-poltergeist",
  "Banshee cyan": "--color-banshee",
  "Mimic crimson": "--color-mimic",
  "warning amber": "--color-warning",
  "success green": "--color-success",
};

function cssValue(variable: string): string {
  const match = new RegExp(`${variable}\\s*:\\s*(#[0-9a-fA-F]{3,6})\\s*;`).exec(tokensCss);
  if (!match) throw new Error(`CSS variable ${variable} not found in tokens.css`);
  return match[1].toUpperCase();
}

describe("design token text pairs (Requirements 10.4, 10.5)", () => {
  it("declares at least one pair", () => {
    expect(DESIGN_TOKEN_TEXT_PAIRS.length).toBeGreaterThan(0);
  });

  it.each(DESIGN_TOKEN_TEXT_PAIRS.map((p) => [p.name, p] as const))(
    "%s meets WCAG AA (4.5:1)",
    (_name, pair) => {
      const ratio = contrastRatio(pair.fg, pair.bg);
      expect(
        ratio,
        `${pair.name} (${pair.fg} on ${pair.bg}) has ratio ${ratio.toFixed(2)}, below 4.5`,
      ).toBeGreaterThanOrEqual(4.5);
    },
  );

  it("pair hex values match the CSS variables in tokens.css", () => {
    for (const pair of DESIGN_TOKEN_TEXT_PAIRS) {
      const [fgName, bgName] = pair.name.split(" on ");
      const fgVar = CSS_VARIABLE_BY_NAME[fgName];
      const bgVar = CSS_VARIABLE_BY_NAME[bgName];
      expect(fgVar, `no CSS variable mapped for "${fgName}"`).toBeDefined();
      expect(bgVar, `no CSS variable mapped for "${bgName}"`).toBeDefined();
      expect(pair.fg.toUpperCase(), `${pair.name}: foreground drifted from ${fgVar}`).toBe(cssValue(fgVar));
      expect(pair.bg.toUpperCase(), `${pair.name}: background drifted from ${bgVar}`).toBe(cssValue(bgVar));
    }
  });
});
