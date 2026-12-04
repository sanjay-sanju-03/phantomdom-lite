import { describe, it } from "vitest";
import fc from "fast-check";
import { contrastRatio } from "../src/engine/contrast";
import { fcConfig } from "./fcConfig";

const hexDigit = fc.constantFrom(..."0123456789abcdefABCDEF".split(""));
const hex6 = fc
  .array(hexDigit, { minLength: 6, maxLength: 6 })
  .map((d) => `#${d.join("")}`);
const hex3 = fc
  .array(hexDigit, { minLength: 3, maxLength: 3 })
  .map((d) => `#${d.join("")}`);
const hexColor = fc.oneof(hex6, hex3);

describe("contrastRatio properties", () => {
  // Feature: phantomdom, Property 1: Contrast ratio is symmetric, bounded, and reflexive
  // **Validates: Requirements 10.1, 10.4, 13.2**
  it("Property 1: Contrast ratio is symmetric, bounded, and reflexive", () => {
    fc.assert(
      fc.property(hexColor, hexColor, (a, b) => {
        const ab = contrastRatio(a, b);
        const ba = contrastRatio(b, a);
        // Symmetry is exact: the formula uses max/min of the same two luminances.
        if (ab !== ba) return false;
        // Bounds are exact: no epsilon.
        if (!(ab >= 1 && ab <= 21)) return false;
        // Reflexive: identical inputs give exactly 1.
        return contrastRatio(a, a) === 1 && contrastRatio(b, b) === 1;
      }),
      fcConfig,
    );
  });
});
