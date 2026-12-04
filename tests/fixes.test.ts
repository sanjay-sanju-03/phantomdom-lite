import { describe, expect, it } from "vitest";
import { FALLBACK_FIX, impactFor, KNOWN_FIX_RULE_IDS, KNOWN_IMPACT_RULE_IDS, suggestedFixFor } from "../src/engine/fixes";

const REQUIRED_IDS = [
  "tabindex",
  "focus-order-semantics",
  "scrollable-region-focusable",
  "nested-interactive",
  "frame-focusable-content",
  "accesskeys",
  "phantom-positive-tabindex",
  "phantom-role-not-focusable",
  "phantom-prechecked-optin",
  "phantom-confirm-shaming",
  "phantom-urgency-cue",
  "image-alt",
  "label",
  "color-contrast",
  "button-name",
];

const DARK_PATTERN_IDS = [
  "phantom-prechecked-optin",
  "phantom-confirm-shaming",
  "phantom-urgency-cue",
];

const DARK_PATTERN_PREFIX = "Possible pattern: heuristic, verify manually.";

/** Strictly a bracketed placeholder such as [describe the image]. */
const PLACEHOLDER = /^\[[^[\]]+\]$/;

describe("fix library: known rule IDs", () => {
  it("lists unique rule IDs", () => {
    expect(new Set(KNOWN_FIX_RULE_IDS).size).toBe(KNOWN_FIX_RULE_IDS.length);
  });

  it("contains every required rule ID", () => {
    for (const id of REQUIRED_IDS) {
      expect(KNOWN_FIX_RULE_IDS, id).toContain(id);
    }
  });

  it.each(KNOWN_FIX_RULE_IDS)("%s returns non-empty text that is not the fallback", (id) => {
    const text = suggestedFixFor(id);
    expect(text.trim().length).toBeGreaterThan(0);
    expect(text).not.toBe(FALLBACK_FIX);
  });
});

describe("fix library: unknown rule IDs", () => {
  it.each(["", "constructor", "__proto__", "toString", "hasOwnProperty", "no-such-rule", "IMAGE-ALT"])(
    "returns the fallback for %j",
    (id) => {
      expect(suggestedFixFor(id)).toBe(FALLBACK_FIX);
    },
  );

  it("fallback text is non-empty", () => {
    expect(FALLBACK_FIX.trim().length).toBeGreaterThan(0);
  });
});

describe("fix library: no invented contextual content", () => {
  const texts = KNOWN_FIX_RULE_IDS.map((id) => [id, suggestedFixFor(id)] as const);

  // Allowed exception: alt="" is permitted only in image-alt, where an empty alt
  // is the actual advice for purely decorative images.
  const EMPTY_ALT_ALLOWED = new Set(["image-alt"]);

  it.each(texts)("%s: alt, aria-label and title values are bracketed placeholders", (id, text) => {
    const attrs = [...text.matchAll(/\b(alt|aria-label|title)\s*=\s*"([^"]*)"/gi)];
    for (const match of attrs) {
      const name = match[1].toLowerCase();
      const value = match[2];
      if (value === "" && name === "alt" && EMPTY_ALT_ALLOWED.has(id)) continue;
      expect(value, `${id}: ${match[0]}`).toMatch(PLACEHOLDER);
    }
  });

  it.each(texts)("%s: label and button element content is a bracketed placeholder", (id, text) => {
    const contents = [...text.matchAll(/<(label|button)\b[^>]*>([\s\S]*?)<\/\1>/gi)];
    for (const match of contents) {
      expect(match[2].trim(), `${id}: ${match[0]}`).toMatch(PLACEHOLDER);
    }
  });

  it("image-alt keeps the empty alt as the only non-placeholder value", () => {
    const text = suggestedFixFor("image-alt");
    const values = [...text.matchAll(/\balt\s*=\s*"([^"]*)"/g)].map((m) => m[1]);
    expect(values).toEqual(["[describe the image]", ""]);
  });
});

describe("fix library: messaging rules", () => {
  it.each(DARK_PATTERN_IDS)("%s starts with the heuristic caveat", (id) => {
    expect(suggestedFixFor(id).startsWith(DARK_PATTERN_PREFIX)).toBe(true);
  });

  const allTexts = [...KNOWN_FIX_RULE_IDS.map((id) => [id, suggestedFixFor(id)] as const), ["fallback", FALLBACK_FIX] as const];

  it.each(allTexts)("%s avoids accusatory wording and compliance claims", (_id, text) => {
    expect(text).not.toMatch(/fake countdown/i);
    expect(text).not.toMatch(/illegal/i);
    expect(text).not.toMatch(/deceptive intent/i);
    expect(text).not.toMatch(/\bWCAG\b/i);
    expect(text).not.toMatch(/\b(legal|legally|lawful|complian(?:t|ce)|conform(?:s|ant|ance|ing)?|fully accessible|is accessible)\b/i);
  });
});

describe("fix library: determinism", () => {
  it("returns identical text on repeated calls", () => {
    for (const id of [...KNOWN_FIX_RULE_IDS, "unknown-rule", ""]) {
      expect(suggestedFixFor(id)).toBe(suggestedFixFor(id));
    }
  });
});

describe("impactFor", () => {
  it("covers every rule ID that has a suggested fix", () => {
    for (const id of KNOWN_FIX_RULE_IDS) {
      expect(KNOWN_IMPACT_RULE_IDS).toContain(id);
      expect(impactFor(id).length).toBeGreaterThan(20);
    }
  });
  it("returns a generic fallback for unknown rules", () => {
    expect(impactFor("no-such-rule")).toMatch(/harder to use/);
  });
  it("avoids compliance, accessibility-claim, and countdown wording", () => {
    for (const id of [...KNOWN_FIX_RULE_IDS, "unknown"]) {
      const text = impactFor(id);
      expect(text).not.toMatch(/legal|complian|lawsuit|fake countdown|page is accessible/i);
    }
  });
  it("marks dark-pattern impacts as heuristic", () => {
    for (const id of DARK_PATTERN_IDS) {
      expect(impactFor(id)).toMatch(/heuristic/);
    }
  });
});
