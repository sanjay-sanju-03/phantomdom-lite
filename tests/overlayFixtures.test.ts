/**
 * Mapping test against recorded axe fixtures (task 16.4).
 * Validates: Requirement 13.10.
 *
 * The fixtures in tests/fixtures/axe-<sampleId>.<chrome|edge>.json were captured through the DevTools-protocol
 * runner (scripts/axeIframeSpike/cdpRun.mjs) in headless Chrome and Edge, NOT through Playwright. They are read
 * only and are never modified by this test.
 *
 * Checks, per sample and per browser:
 *  - every node stampedId resolves to exactly one [data-pd-id] element in a jsdom document built from
 *    prepareDocument(sample.html), and applyOverlay puts data-phantom-index on that element;
 *  - the SHA-256 and length of the jsdom-side prepareDocument output equal the recorded values (separate test);
 *  - Chrome and Edge fixtures list the same stampedIds.
 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { applyOverlay } from "../src/engine/overlay";
import { prepareDocument } from "../src/engine/sanitize";
import { SAMPLES } from "../src/samples";
import { SENTINEL_TOKENS, located, parse } from "./overlayHelpers";

interface FixtureNode {
  stampedId: string;
  ruleId: string;
}

interface Fixture {
  sampleId: string;
  browser: string;
  browserVersion: string;
  capturedAt: string;
  stampedHtmlSha256: string;
  stampedHtmlLength: number;
  nodes: FixtureNode[];
}

const BROWSERS = ["chrome", "edge"] as const;

const FIXTURE_FILES = import.meta.glob<Fixture>("./fixtures/axe-*.json", { eager: true, import: "default" });

function loadFixture(sampleId: string, browser: (typeof BROWSERS)[number]): Fixture {
  const fixture = FIXTURE_FILES[`./fixtures/axe-${sampleId}.${browser}.json`];
  if (fixture === undefined) throw new Error(`missing fixture for ${sampleId} / ${browser}`);
  return fixture;
}

describe.each(SAMPLES.map((s) => [s.id, s] as const))("recorded axe fixtures: %s", (_id, sample) => {
  const stamped = prepareDocument(sample.html);

  describe.each(BROWSERS)("%s fixture", (browser) => {
    const fixture = loadFixture(sample.id, browser);

    it("identifies the sample and browser it was captured for", () => {
      expect(fixture.sampleId).toBe(sample.id);
      expect(fixture.browser).toBe(browser);
      expect(fixture.browserVersion.length).toBeGreaterThan(0);
      expect(Array.isArray(fixture.nodes)).toBe(true);
    });

    it("resolves every stampedId to exactly one element and applyOverlay marks it", () => {
      const doc = parse(stamped);
      for (const node of fixture.nodes) {
        expect(doc.querySelectorAll(`[data-pd-id="${node.stampedId}"]`).length, `stampedId ${node.stampedId}`).toBe(1);
      }
      const findings = fixture.nodes.map((n) => located(n.stampedId, "poltergeist", "serious", n.ruleId));
      const result = applyOverlay(doc, findings, SENTINEL_TOKENS);
      expect(result.unresolved).toEqual([]);
      expect(result.applied).toBe(fixture.nodes.length);
      for (const node of fixture.nodes) {
        const el = doc.querySelector(`[data-pd-id="${node.stampedId}"]`);
        expect(el?.hasAttribute("data-phantom-index"), `stampedId ${node.stampedId}`).toBe(true);
      }
    });

    it("STAMPED HTML HASH: jsdom prepareDocument output matches the browser-recorded SHA-256 and length", () => {
      const sha = createHash("sha256").update(stamped, "utf8").digest("hex");
      expect({ sha256: sha, length: stamped.length }).toEqual({
        sha256: fixture.stampedHtmlSha256,
        length: fixture.stampedHtmlLength,
      });
    });
  });

  it("Chrome and Edge fixtures have the same stampedIds", () => {
    const ids = (b: (typeof BROWSERS)[number]): string[] =>
      loadFixture(sample.id, b)
        .nodes.map((n) => n.stampedId)
        .sort();
    expect(ids("edge")).toEqual(ids("chrome"));
  });
});
