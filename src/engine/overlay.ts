/**
 * Overlay: outlines findings inside the preview document (Req 6.4-6.9, 7.2-7.3, 13.10).
 *
 * The preview document belongs to another realm and holds pasted elements, so (Req 4.8, 4.9):
 * - no `instanceof`; nodes are identified by `nodeType` read from the prototype getter;
 * - elements are found with document-level `Document.prototype.querySelector(All).call(doc, ...)`;
 * - every method on a pasted element is called as `Element.prototype.X.call(el, ...)` and every named
 *   property is read through a prototype getter, because a pasted form control can shadow members on its form.
 *
 * Elements are located only by their Stamped_ID (`data-pd-id`), never by the axe `selector`.
 * All colors in the injected style come from the `tokens` argument.
 */
import type { Category, LocatedFinding, Severity } from "./types";

/** CSS color values supplied by the caller (read from the app's CSS variables). */
export interface OverlayTokens {
  poltergeist: string;
  banshee: string;
  mimic: string;
  text: string;
  surface: string;
  focus: string;
}

export interface OverlayResult {
  /** Findings whose element was found and marked, including findings that share an element. */
  applied: number;
  /** Findings whose stamped ID matched no element, more than one element, or was not a valid ID. */
  unresolved: LocatedFinding[];
}

const ELEMENT_NODE = 1;
const PREFIX = "data-phantom-";
const STYLE_MARKER = "data-phantom-style";
const ATTR_CATEGORY = "data-phantom-category";
const ATTR_SEVERITY = "data-phantom-severity";
const ATTR_INDEX = "data-phantom-index";
const ATTR_SELECTED = "data-phantom-selected";

function protoGetter<T>(proto: object, property: string): (target: object) => T {
  const getter = Object.getOwnPropertyDescriptor(proto, property)?.get;
  if (getter === undefined) {
    throw new Error(`DOM accessor "${property}" is unavailable.`);
  }
  return (target) => getter.call(target) as T;
}

/** DOM members taken from their prototypes so form-element clobbering cannot replace them (Req 4.9). */
const dom = {
  nodeType: protoGetter<number>(Node.prototype, "nodeType"),
  firstChild: protoGetter<Node | null>(Node.prototype, "firstChild"),
  attributes: protoGetter<NamedNodeMap>(Element.prototype, "attributes"),
  defaultView: protoGetter<Window | null>(Document.prototype, "defaultView"),
  head: protoGetter<HTMLHeadElement | null>(Document.prototype, "head"),
  documentElement: protoGetter<HTMLElement | null>(Document.prototype, "documentElement"),
  setAttribute: Element.prototype.setAttribute,
  hasAttribute: Element.prototype.hasAttribute,
  removeAttribute: Element.prototype.removeAttribute,
  remove: Element.prototype.remove,
  scrollIntoView: Element.prototype.scrollIntoView,
  appendChild: Node.prototype.appendChild,
  insertBefore: Node.prototype.insertBefore,
  createElement: Document.prototype.createElement,
  queryAll: (doc: Document, selector: string): Element[] =>
    Array.from(Document.prototype.querySelectorAll.call(doc, selector)).filter(
      (node) => dom.nodeType(node) === ELEMENT_NODE,
    ),
};

/**
 * Severity is encoded by outline style and width, so it never depends on color:
 * critical solid 4px, serious solid 2px, moderate dashed 3px, minor dotted 3px, suspected double 5px.
 * (The findings list also shows the severity as text.)
 */
const SEVERITY_OUTLINE: Record<Severity, { style: string; width: string }> = {
  critical: { style: "solid", width: "4px" },
  serious: { style: "solid", width: "2px" },
  moderate: { style: "dashed", width: "3px" },
  minor: { style: "dotted", width: "3px" },
  suspected: { style: "double", width: "5px" },
};

const CATEGORIES: readonly Category[] = ["poltergeist", "banshee", "mimic"];

/** Distinct leading glyph per category in the label, so category is not conveyed by color alone. */
const CATEGORY_GLYPH: Record<Category, string> = {
  poltergeist: "\\25C6", // diamond
  banshee: "\\25B2", // triangle
  mimic: "\\25CF", // circle
};

/**
 * Builds the scoped style. It has no animation or transition, so it needs no reduced-motion branch.
 * Outlines and the inline ::before label do not change the size of the element's box. Void and replaced
 * elements such as img and input cannot show a ::before label and keep only the outline.
 */
export function buildOverlayCss(tokens: OverlayTokens): string {
  const rules: string[] = [];
  for (const category of CATEGORIES) {
    const color = tokens[category];
    rules.push(
      `[${ATTR_CATEGORY}="${category}"]{outline-color:${color};outline-offset:2px;}`,
      `[${ATTR_CATEGORY}="${category}"]::before{content:"${CATEGORY_GLYPH[category]} " attr(${ATTR_CATEGORY}) " " attr(${ATTR_INDEX});` +
        `text-transform:capitalize;font:700 11px/1.4 system-ui,sans-serif;padding:0 4px;margin-right:4px;` +
        `background:${tokens.surface};color:${tokens.text};border:1px solid ${color};pointer-events:none;}`,
    );
  }
  for (const severity of Object.keys(SEVERITY_OUTLINE) as Severity[]) {
    const { style, width } = SEVERITY_OUTLINE[severity];
    rules.push(`[${ATTR_SEVERITY}="${severity}"]{outline-style:${style};outline-width:${width};}`);
  }
  // Two attribute selectors outrank the single-attribute severity and category rules above.
  rules.push(
    `[${ATTR_INDEX}][${ATTR_SELECTED}]{outline-style:solid;outline-width:6px;outline-color:${tokens.focus};outline-offset:4px;}`,
    `[${ATTR_INDEX}][${ATTR_SELECTED}]::before{border-color:${tokens.focus};}`,
  );
  return rules.join("\n");
}

/** Removes every data-phantom-* attribute and every overlay style. Idempotent; data-pd-id is untouched. */
export function clearOverlay(doc: Document): void {
  // Styles go first: their marker attribute also starts with the prefix and would be stripped before the lookup.
  for (const style of dom.queryAll(doc, `style[${STYLE_MARKER}]`)) {
    dom.remove.call(style);
  }
  for (const el of dom.queryAll(doc, "*")) {
    const names: string[] = [];
    for (const a of Array.from(dom.attributes(el))) {
      if (a.name.startsWith(PREFIX)) names.push(a.name);
    }
    for (const name of names) dom.removeAttribute.call(el, name);
  }
}

function ensureHead(doc: Document): Element | null {
  const existing = dom.head(doc);
  if (existing !== null) return existing;
  const root = dom.documentElement(doc);
  if (root === null) return null;
  const head = dom.createElement.call(doc, "head");
  dom.insertBefore.call(root, head, dom.firstChild(root));
  return head;
}

/** Stamped IDs are decimal digits only; anything else is not a valid ID and cannot reach a selector. */
function isStampedId(value: string): boolean {
  return /^\d+$/.test(value);
}

/**
 * Clears, then marks the element of each finding. Index is the 1-based position in `findings`, matching the ledger.
 * When several findings hit one element, the element keeps the lowest index (the first finding in the list). The
 * others still count in `applied`, and their list items select that same element.
 */
export function applyOverlay(doc: Document, findings: readonly LocatedFinding[], tokens: OverlayTokens): OverlayResult {
  clearOverlay(doc);
  const unresolved: LocatedFinding[] = [];
  let applied = 0;
  findings.forEach((located, position) => {
    const id = located.stampedId;
    const matches = isStampedId(id) ? dom.queryAll(doc, `[data-pd-id="${id}"]`) : [];
    if (matches.length !== 1) {
      unresolved.push(located);
      return;
    }
    const el = matches[0];
    applied += 1;
    if (dom.hasAttribute.call(el, ATTR_INDEX)) return;
    dom.setAttribute.call(el, ATTR_CATEGORY, located.finding.category);
    dom.setAttribute.call(el, ATTR_SEVERITY, located.finding.severity);
    dom.setAttribute.call(el, ATTR_INDEX, String(position + 1));
  });

  if (applied > 0) {
    const head = ensureHead(doc);
    if (head === null) {
      // No document element: nothing could be outlined, so nothing is reported as applied.
      clearOverlay(doc);
      return { applied: 0, unresolved: [...findings] };
    }
    const style = dom.createElement.call(doc, "style");
    dom.setAttribute.call(style, STYLE_MARKER, "");
    style.textContent = buildOverlayCss(tokens);
    dom.appendChild.call(head, style);
  }
  return { applied, unresolved };
}

function prefersReducedMotion(doc: Document): boolean {
  const view = dom.defaultView(doc);
  if (view === null || typeof view.matchMedia !== "function") return true;
  return view.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Keeps `data-phantom-selected` on at most one element. For a number, selects the element carrying that index
 * and scrolls it into view. Returns whether an element was selected.
 */
export function selectFinding(doc: Document, index: number | null): boolean {
  for (const el of dom.queryAll(doc, `[${ATTR_SELECTED}]`)) {
    dom.removeAttribute.call(el, ATTR_SELECTED);
  }
  if (index === null || !Number.isInteger(index) || index < 1) return false;
  const target = dom.queryAll(doc, `[${ATTR_INDEX}="${index}"]`)[0];
  if (target === undefined) return false;
  dom.setAttribute.call(target, ATTR_SELECTED, "");
  dom.scrollIntoView.call(target, {
    block: "center",
    inline: "nearest",
    behavior: prefersReducedMotion(doc) ? "auto" : "smooth",
  });
  return true;
}
