import { describe, expect, it } from "vitest";
import { fcConfig } from "./fcConfig";

describe("scaffold smoke test", () => {
  it("runs in a jsdom environment", () => {
    expect(document.createElement("div").tagName).toBe("DIV");
  });

  it("uses a fixed seed and at least 100 runs for property tests", () => {
    expect(fcConfig.seed).toBeTypeOf("number");
    expect(fcConfig.numRuns).toBeGreaterThanOrEqual(100);
  });
});
