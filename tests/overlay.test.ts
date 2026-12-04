/**
 * Unit tests for the overlay engine (task 16.2).
 * Validates: Requirements 4.9, 6.4, 6.5, 6.6, 6.7, 6.9, 7.3.
 *
 * Stubs: jsdom has no Element.prototype.scrollIntoView and no window.matchMedia.
 *  - scrollIntoView is replaced by a vi.fn() BEFORE overlay.ts loads (vi.hoisted), because overlay.ts captures
 *    the prototype method at module load. The same fn is used by every test and cleared in beforeEach.
 *  - matchMedia is defined with Object.defineProperty on each iframe's window where a test needs it.
 *
 * jsdom does not implement named-property clobbering, so the clobbering test is a regression test only and
 * not proof of protection.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const scrollSpy = vi.hoisted(() => {
  const fn = vi.fn();
  Element.prototype.scrollIntoView = fn;
  return fn;
});

import { applyOverlay, buildOverlayCss, clearOverlay, selectFinding } from "../src/engine/overlay";
import { prepareDocument, stampIds } from "../src/engine/sanitize";
import overlaySource from "../src/engine/overlay.ts?raw";
import { SENTINEL_TOKENS, frameDocument, idsOf, located, parse } from "./overlayHelpers";

const BODY = `
<h1 id="h">Title</h1>
<p id="p">Text</p>
<a id="a" href="/x">Link</a>
<button id="b">Go</button>
<img id="i" src="/a.png" alt="">
<div id="d">Box</div>
<span id="s">Span</span>`;

function build(extraHead = ""): Document {
  return parse(
    prepareDocument(`<!DOCTYPE html><html><head><title>t</title>${extraHead}</head><body>${BODY}</body></html>`),
  );
}

function stamp(doc: Document, htmlId: string): string {
  const value = doc.getElementById(htmlId)?.getAttribute("data-pd-id");
  if (value === null || value === undefined) throw new Error(`missing #${htmlId}`);
  return value;
}

function withAttr(doc: Document, name: string): Element[] {
  return Array.from(doc.querySelectorAll(`[${name}]`));
}

function phantomAttrCount(doc: Document): number {
  let n = 0;
  for (const el of Array.from(doc.querySelectorAll("*"))) {
    for (const a of Array.from(el.attributes)) if (a.name.startsWith("data-phantom-")) n += 1;
  }
  return n;
}

const serialize = (doc: Document): string => new XMLSerializer().serializeToString(doc);

beforeEach(() => scrollSpy.mockClear());
afterEach(() => {
  for (const f of Array.from(document.querySelectorAll("iframe"))) f.remove();
});

describe("applyOverlay", () => {
  it("marks exactly the right elements and leaves data-pd-id alone", () => {
    const doc = build();
    const idsBefore = idsOf(doc);
    const findings = [
      located(stamp(doc, "h"), "poltergeist", "critical"),
      located(stamp(doc, "p"), "banshee", "serious"),
      located(stamp(doc, "a"), "mimic", "suspected"),
      located(stamp(doc, "b"), "banshee", "moderate"),
      located(stamp(doc, "d"), "poltergeist", "minor"),
    ];
    const result = applyOverlay(doc, findings, SENTINEL_TOKENS);
    expect(result.applied).toBe(5);
    expect(result.unresolved).toEqual([]);
    findings.forEach((f, i) => {
      const el = doc.querySelector(`[data-pd-id="${f.stampedId}"]`);
      expect(el?.getAttribute("data-phantom-category")).toBe(f.finding.category);
      expect(el?.getAttribute("data-phantom-severity")).toBe(f.finding.severity);
      expect(el?.getAttribute("data-phantom-index")).toBe(String(i + 1));
    });
    expect(withAttr(doc, "data-phantom-category")).toHaveLength(5);
    expect(withAttr(doc, "data-phantom-severity")).toHaveLength(5);
    expect(withAttr(doc, "data-phantom-index")).toHaveLength(5);
    expect(idsOf(doc)).toEqual(idsBefore);
    expect(doc.head.querySelectorAll("style[data-phantom-style]")).toHaveLength(1);
  });

  it("keeps the lowest index when findings share an element and still counts them as applied", () => {
    const doc = build();
    const id = stamp(doc, "h");
    const result = applyOverlay(
      doc,
      [located(id, "poltergeist", "serious"), located(id, "mimic", "suspected")],
      SENTINEL_TOKENS,
    );
    expect(result.applied).toBe(2);
    expect(doc.getElementById("h")?.getAttribute("data-phantom-index")).toBe("1");
  });

  it("with no resolvable finding adds no style element", () => {
    const doc = build();
    applyOverlay(doc, [located("99999", "banshee", "minor")], SENTINEL_TOKENS);
    expect(doc.querySelectorAll("style[data-phantom-style]")).toHaveLength(0);
  });

  it("repeated apply leaves one style element and no stale attributes", () => {
    const doc = build();
    const lists = [
      [located(stamp(doc, "h"), "poltergeist", "critical"), located(stamp(doc, "p"), "banshee", "serious")],
      [located(stamp(doc, "a"), "mimic", "suspected")],
      [
        located(stamp(doc, "b"), "banshee", "minor"),
        located(stamp(doc, "i"), "poltergeist", "moderate"),
        located(stamp(doc, "s"), "mimic", "suspected"),
      ],
    ];
    for (const list of lists) {
      const result = applyOverlay(doc, list, SENTINEL_TOKENS);
      expect(result.applied).toBe(list.length);
      expect(doc.querySelectorAll("style[data-phantom-style]")).toHaveLength(1);
      expect(withAttr(doc, "data-phantom-category")).toHaveLength(list.length);
      expect(withAttr(doc, "data-phantom-index")).toHaveLength(list.length);
      expect(withAttr(doc, "data-phantom-severity")).toHaveLength(list.length);
      const marked = withAttr(doc, "data-phantom-index").map((e) => e.getAttribute("data-pd-id"));
      expect(marked.sort()).toEqual(list.map((f) => f.stampedId).sort());
    }
  });
});

describe("clearOverlay", () => {
  it("removes every data-phantom-* attribute and the style, keeps data-pd-id, and is idempotent", () => {
    const doc = build();
    const idsBefore = idsOf(doc);
    applyOverlay(doc, [located(stamp(doc, "h"), "banshee", "critical"), located(stamp(doc, "p"), "mimic", "minor")], SENTINEL_TOKENS);
    selectFinding(doc, 1);
    expect(phantomAttrCount(doc)).toBeGreaterThan(0);
    clearOverlay(doc);
    expect(phantomAttrCount(doc)).toBe(0);
    expect(doc.querySelectorAll("style[data-phantom-style]")).toHaveLength(0);
    expect(idsOf(doc)).toEqual(idsBefore);
    clearOverlay(doc);
    expect(phantomAttrCount(doc)).toBe(0);
    expect(idsOf(doc)).toEqual(idsBefore);
  });

  it.each([
    ["a plain document", ""],
    ["a document with its own style element", "<style>p{margin:0}</style>"],
  ])("restores the exact pre-overlay serialization for %s", (_name, extraHead) => {
    const doc = build(extraHead);
    const before = serialize(doc);
    const beforeHtml = doc.documentElement.outerHTML;
    applyOverlay(
      doc,
      [located(stamp(doc, "h"), "poltergeist", "critical"), located(stamp(doc, "a"), "mimic", "suspected")],
      SENTINEL_TOKENS,
    );
    expect(serialize(doc)).not.toBe(before);
    selectFinding(doc, 2);
    clearOverlay(doc);
    expect(serialize(doc)).toBe(before);
    expect(doc.documentElement.outerHTML).toBe(beforeHtml);
  });

  it("leaves a document that never had an overlay unchanged", () => {
    const doc = build("<style>p{margin:0}</style>");
    const before = serialize(doc);
    clearOverlay(doc);
    expect(serialize(doc)).toBe(before);
  });
});

describe("overlay style", () => {
  const css = buildOverlayCss(SENTINEL_TOKENS);

  it("does not block pointer interaction", () => {
    expect(css).toMatch(/pointer-events:\s*none/);
  });

  it("labels every category with text from its attributes", () => {
    for (const category of ["poltergeist", "banshee", "mimic"]) {
      const rule = new RegExp(`\\[data-phantom-category="${category}"\\]::before\\{([^}]*)\\}`).exec(css);
      expect(rule, category).not.toBeNull();
      expect(rule?.[1]).toContain("attr(data-phantom-category)");
      expect(rule?.[1]).toContain("attr(data-phantom-index)");
    }
  });

  it("gives each severity a distinct outline style and width pair", () => {
    const pairs = new Set<string>();
    for (const severity of ["critical", "serious", "moderate", "minor", "suspected"]) {
      const m = new RegExp(
        `\\[data-phantom-severity="${severity}"\\]\\{outline-style:([a-z]+);outline-width:(\\d+px);\\}`,
      ).exec(css);
      expect(m, severity).not.toBeNull();
      pairs.add(`${m?.[1]} ${m?.[2]}`);
    }
    expect(pairs.size).toBe(5);
  });

  it("injects exactly the token colors and no other color", () => {
    for (const value of Object.values(SENTINEL_TOKENS)) {
      expect(css).toContain(value);
    }
    const rest = Object.values(SENTINEL_TOKENS).reduce((text, v) => text.split(v).join(""), css);
    expect(rest).not.toMatch(/#[0-9a-fA-F]{3,8}/);
    expect(rest).not.toMatch(/\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(/);
    const named =
      /\b(red|green|blue|black|white|gray|grey|yellow|orange|purple|pink|cyan|magenta|violet|crimson|gold|silver|navy|teal|lime|maroon|olive|aqua|fuchsia|brown|transparent|currentcolor)\b/i;
    expect(rest).not.toMatch(named);
  });

  it("uses no animation or transition", () => {
    expect(css).not.toMatch(/animation|transition|@keyframes/);
  });

  it("is the single style written into the document", () => {
    const doc = build();
    applyOverlay(doc, [located(stamp(doc, "h"), "mimic", "minor")], SENTINEL_TOKENS);
    expect(doc.querySelector("style[data-phantom-style]")?.textContent).toBe(css);
  });
});

describe("unresolved ids", () => {
  it("reports unmatched, malformed and ambiguous ids and still applies the rest", () => {
    const doc = build();
    const dupId = stamp(doc, "d");
    // Craft an ambiguous id: a second element carries the same data-pd-id.
    doc.getElementById("s")?.setAttribute("data-pd-id", dupId);
    const good = located(stamp(doc, "h"), "poltergeist", "serious");
    const bad = [
      located("424242", "banshee", "minor"),
      located("abc", "banshee", "minor"),
      located("", "banshee", "minor"),
      located("1 2", "banshee", "minor"),
      located('1"]', "banshee", "minor"),
      located(dupId, "mimic", "suspected"),
    ];
    const result = applyOverlay(doc, [...bad, good], SENTINEL_TOKENS);
    expect(result.applied).toBe(1);
    expect(result.unresolved).toEqual(bad);
    expect(withAttr(doc, "data-phantom-index")).toHaveLength(1);
    expect(doc.getElementById("h")?.getAttribute("data-phantom-index")).toBe("7");
    expect(doc.getElementById("d")?.hasAttribute("data-phantom-category")).toBe(false);
    expect(doc.getElementById("s")?.hasAttribute("data-phantom-category")).toBe(false);
  });
});

describe("selectFinding", () => {
  function applied() {
    const doc = build();
    const findings = [
      located(stamp(doc, "h"), "poltergeist", "critical"),
      located(stamp(doc, "p"), "banshee", "serious"),
      located(stamp(doc, "a"), "mimic", "suspected"),
    ];
    applyOverlay(doc, findings, SENTINEL_TOKENS);
    return doc;
  }
  const selected = (doc: Document) => withAttr(doc, "data-phantom-selected").map((e) => e.id);

  it("selects exactly one element, moves the selection, and clears on null", () => {
    const doc = applied();
    expect(selectFinding(doc, 2)).toBe(true);
    expect(selected(doc)).toEqual(["p"]);
    expect(selectFinding(doc, 3)).toBe(true);
    expect(selected(doc)).toEqual(["a"]);
    expect(selectFinding(doc, null)).toBe(false);
    expect(selected(doc)).toEqual([]);
  });

  it("returns false and clears when the index is missing", () => {
    const doc = applied();
    selectFinding(doc, 1);
    expect(selectFinding(doc, 9)).toBe(false);
    expect(selected(doc)).toEqual([]);
    expect(selectFinding(doc, 0)).toBe(false);
  });

  it("scrolls the target once with smooth behavior when motion is allowed", () => {
    const { doc } = frameDocument(parseToHtml(applied()));
    const view = doc.defaultView as Window;
    const query = vi.fn(() => ({ matches: false }));
    Object.defineProperty(view, "matchMedia", { value: query, configurable: true });
    scrollSpy.mockClear();
    expect(selectFinding(doc, 2)).toBe(true);
    expect(scrollSpy).toHaveBeenCalledTimes(1);
    expect(scrollSpy).toHaveBeenCalledWith({ block: "center", inline: "nearest", behavior: "smooth" });
    expect((scrollSpy.mock.contexts[0] as Element).id).toBe("p");
    expect(query).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)");
  });

  it("uses behavior auto under prefers-reduced-motion", () => {
    const { doc } = frameDocument(parseToHtml(applied()));
    const view = doc.defaultView as Window;
    Object.defineProperty(view, "matchMedia", {
      value: (q: string) => ({ matches: q === "(prefers-reduced-motion: reduce)" }),
      configurable: true,
    });
    scrollSpy.mockClear();
    selectFinding(doc, 1);
    expect(scrollSpy).toHaveBeenCalledTimes(1);
    expect(scrollSpy).toHaveBeenCalledWith({ block: "center", inline: "nearest", behavior: "auto" });
  });

  it("uses behavior auto when matchMedia is missing", () => {
    const { doc } = frameDocument(parseToHtml(applied()));
    expect(typeof (doc.defaultView as Window).matchMedia).not.toBe("function");
    scrollSpy.mockClear();
    selectFinding(doc, 1);
    expect(scrollSpy).toHaveBeenCalledWith({ block: "center", inline: "nearest", behavior: "auto" });
  });

  it("does not scroll when nothing is selected", () => {
    const doc = applied();
    scrollSpy.mockClear();
    selectFinding(doc, null);
    selectFinding(doc, 50);
    expect(scrollSpy).not.toHaveBeenCalled();
  });
});

/** Serializes a parsed document (with its overlay attributes) so it can be written into an iframe. */
function parseToHtml(doc: Document): string {
  return "<!DOCTYPE html>" + doc.documentElement.outerHTML;
}

describe("form control clobbering (regression only)", () => {
  // jsdom does not implement named-property clobbering, so this is a regression test only and not proof of protection.
  const NAMES = [
    "getAttribute",
    "setAttribute",
    "removeAttribute",
    "hasAttribute",
    "querySelectorAll",
    "matches",
    "children",
    "attributes",
  ];

  it("applies, selects and clears without throwing", () => {
    const controls = NAMES.map((n) => `<input name="${n}" id="c-${n}">`).join("");
    const html = stampIds(
      `<!DOCTYPE html><html><head><title>t</title></head><body>` +
        `<p id="before">before</p><form id="f">${controls}<p id="inside">inside</p></form><p id="after">after</p></body></html>`,
    );
    const doc = parse(html);
    expect(doc.querySelectorAll("form input")).toHaveLength(NAMES.length);
    const findings = [
      located(stamp(doc, "inside"), "banshee", "serious"),
      located(stamp(doc, "after"), "poltergeist", "minor"),
      located(stamp(doc, "f"), "mimic", "suspected"),
      located(stamp(doc, "c-matches"), "poltergeist", "moderate"),
    ];
    let result: ReturnType<typeof applyOverlay> | undefined;
    expect(() => {
      result = applyOverlay(doc, findings, SENTINEL_TOKENS);
    }).not.toThrow();
    expect(result?.applied).toBe(4);
    expect(doc.getElementById("inside")?.getAttribute("data-phantom-index")).toBe("1");
    expect(doc.getElementById("f")?.getAttribute("data-phantom-category")).toBe("mimic");
    expect(doc.getElementById("before")?.hasAttribute("data-phantom-index")).toBe(false);
    expect(() => selectFinding(doc, 3)).not.toThrow();
    expect(doc.getElementById("f")?.hasAttribute("data-phantom-selected")).toBe(true);
    expect(() => clearOverlay(doc)).not.toThrow();
    expect(phantomAttrCount(doc)).toBe(0);
    expect(doc.querySelectorAll("style[data-phantom-style]")).toHaveLength(0);
    expect(withAttr(doc, "data-pd-id").length).toBeGreaterThan(0);
  });
});

describe("overlay.ts source", () => {
  const code = overlaySource
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'\\])\/\/.*$/gm, "$1");

  it("has no instanceof", () => {
    expect(code).not.toMatch(/\binstanceof\b/);
  });

  it("calls no member method directly on nodes", () => {
    expect(code).not.toMatch(/\.(getAttribute|setAttribute|removeAttribute|hasAttribute|querySelector|querySelectorAll)\(/);
  });

  it("reads no clobberable properties", () => {
    expect(code).not.toMatch(/\.(children|elements|action)\b/);
    expect(code).not.toMatch(/\.closest\(/);
  });

  it("has no hex colors and no any", () => {
    expect(code).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(code).not.toMatch(/\bany\b/);
  });
});
