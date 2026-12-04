/**
 * Keyboard checks (Banshee). They run in the parent against the preview document, which belongs to another realm.
 *
 * Req 4.8: nodes are identified by `nodeType === 1` and `tagName`, and computed style comes from
 * `ownerDocument.defaultView.getComputedStyle`. No parent-realm constructor is used to test an iframe node.
 * Req 4.9: pasted elements are read only through prototype members (`Element.prototype.getAttribute.call(el, ...)`,
 * prototype getters) and elements are found with `Document.prototype.querySelectorAll.call(doc, ...)`. A pasted
 * form control named like a DOM member can shadow that member on its form, so no member is read from an element.
 */
import { deriveFindingId } from "./findingId";
import { suggestedFixFor } from "./fixes";
import type { LocatedFinding } from "./types";

const POSITIVE_TABINDEX = "phantom-positive-tabindex";
const ROLE_NOT_FOCUSABLE = "phantom-role-not-focusable";

/** Maximum characters of the opening tag kept as `htmlSnippet`. */
const SNIPPET_MAX_CHARS = 300;
const ELEMENT_NODE = 1;

function protoGetter<T>(proto: object, property: string): (target: object) => T {
  const getter = Object.getOwnPropertyDescriptor(proto, property)?.get;
  if (getter === undefined) {
    throw new Error(`DOM accessor "${property}" is unavailable.`);
  }
  return (target) => getter.call(target) as T;
}

/** DOM members read from their prototypes so form-element clobbering cannot replace them (Req 4.9). */
const dom = {
  nodeType: protoGetter<number>(Node.prototype, "nodeType"),
  tagName: protoGetter<string>(Element.prototype, "tagName"),
  attributes: protoGetter<NamedNodeMap>(Element.prototype, "attributes"),
  ownerDocument: protoGetter<Document | null>(Node.prototype, "ownerDocument"),
  defaultView: protoGetter<Window | null>(Document.prototype, "defaultView"),
  getAttribute: Element.prototype.getAttribute,
  hasAttribute: Element.prototype.hasAttribute,
  allElements: (doc: Document): Element[] => Array.from(Document.prototype.querySelectorAll.call(doc, "*")),
};

function attr(el: Element, name: string): string | null {
  return dom.getAttribute.call(el, name);
}

function has(el: Element, name: string): boolean {
  return dom.hasAttribute.call(el, name);
}

function tagOf(el: Element): string {
  return dom.tagName(el).toLowerCase();
}

/** Strict integer parse of a trimmed tabindex value. Empty and non-numeric values give null. */
function parseTabindex(value: string | null): number | null {
  if (value === null) return null;
  const trimmed = value.trim();
  return /^[+-]?\d+$/.test(trimmed) ? Number.parseInt(trimmed, 10) : null;
}

function selectorOf(el: Element): string {
  const tag = tagOf(el);
  const id = attr(el, "id");
  return id !== null && id !== "" ? `${tag}#${id}` : tag;
}

/** The element's opening tag as plain text, built from its attributes and capped at 300 characters. */
function openingTag(el: Element): string {
  let text = `<${tagOf(el)}`;
  for (const a of Array.from(dom.attributes(el))) {
    text += ` ${a.name}="${a.value.replace(/"/g, "&quot;")}"`;
    if (text.length > SNIPPET_MAX_CHARS) break;
  }
  return `${text}>`.slice(0, SNIPPET_MAX_CHARS);
}

/** Hidden by attribute or, when a view exists, by computed style. A null view falls back to attributes only. */
function isHiddenOrDisabled(el: Element): boolean {
  if (has(el, "disabled") || has(el, "hidden") || attr(el, "aria-hidden")?.trim().toLowerCase() === "true") {
    return true;
  }
  // An input of type hidden is never rendered or focusable.
  if (tagOf(el) === "input" && attr(el, "type")?.trim().toLowerCase() === "hidden") return true;
  const doc = dom.ownerDocument(el);
  const view = doc === null ? null : dom.defaultView(doc);
  if (view === null) return false;
  const style = view.getComputedStyle(el);
  return style.getPropertyValue("display") === "none" || style.getPropertyValue("visibility") === "hidden";
}

function isNativeInteractive(el: Element): boolean {
  switch (tagOf(el)) {
    case "button":
    case "select":
    case "textarea":
    case "summary":
      return true;
    case "a":
    case "area":
      return has(el, "href");
    case "input":
      return attr(el, "type")?.trim().toLowerCase() !== "hidden";
    default:
      return false;
  }
}

/** First token of the role attribute, lowercased. */
function roleOf(el: Element): string {
  return (attr(el, "role") ?? "").trim().split(/\s+/)[0].toLowerCase();
}

function locatedFinding(
  el: Element,
  stampedId: string,
  ruleId: string,
  severity: "moderate" | "serious",
  title: string,
  explanation: string,
  evidence: string,
): LocatedFinding {
  return {
    stampedId,
    finding: {
      id: deriveFindingId(ruleId, stampedId),
      ruleId,
      category: "banshee",
      severity,
      suspected: false,
      title,
      explanation,
      evidence,
      selector: selectorOf(el),
      htmlSnippet: openingTag(el),
      suggestedFix: suggestedFixFor(ruleId),
    },
  };
}

function elementsWithStampedId(doc: Document): { el: Element; stampedId: string }[] {
  const result: { el: Element; stampedId: string }[] = [];
  for (const node of dom.allElements(doc)) {
    if (dom.nodeType(node) !== ELEMENT_NODE) continue;
    const stampedId = attr(node, "data-pd-id");
    if (stampedId !== null && stampedId !== "") result.push({ el: node, stampedId });
  }
  return result;
}

/**
 * Severity `moderate`: a positive tabindex makes the tab order differ from the reading order, which confuses
 * people but does not by itself block any task.
 */
export function findPositiveTabindexFindings(doc: Document): LocatedFinding[] {
  const findings: LocatedFinding[] = [];
  for (const { el, stampedId } of elementsWithStampedId(doc)) {
    const raw = attr(el, "tabindex");
    const value = parseTabindex(raw);
    if (value === null || value <= 0) continue;
    findings.push(
      locatedFinding(
        el,
        stampedId,
        POSITIVE_TABINDEX,
        "moderate",
        "Positive tabindex changes the tab order",
        "An element has a tabindex greater than 0. This moves it ahead of other elements when pressing Tab, so the keyboard order can differ from the reading order.",
        `tabindex="${raw ?? ""}"`,
      ),
    );
  }
  return findings;
}

/**
 * Severity `serious`: an element that looks like a button or link to assistive technology but cannot be reached
 * with Tab leaves keyboard-only users unable to use it.
 *
 * Decision: `tabindex="-1"` (programmatically focusable, not in the tab order) is flagged, like a missing, empty or
 * non-numeric tabindex. Only a tabindex of 0 or greater counts as keyboard focusable here.
 */
export function findRoleNotFocusableFindings(doc: Document): LocatedFinding[] {
  const findings: LocatedFinding[] = [];
  for (const { el, stampedId } of elementsWithStampedId(doc)) {
    const role = roleOf(el);
    if (role !== "button" && role !== "link") continue;
    if (isNativeInteractive(el) || isHiddenOrDisabled(el)) continue;
    const raw = attr(el, "tabindex");
    const value = parseTabindex(raw);
    if (value !== null && value >= 0) continue;
    findings.push(
      locatedFinding(
        el,
        stampedId,
        ROLE_NOT_FOCUSABLE,
        "serious",
        `Element with role="${role}" cannot be reached with the keyboard`,
        `An element is marked as a ${role} but is not a native interactive element and is not in the tab order, so keyboard users may not be able to reach it.`,
        raw === null
          ? `role="${role}" without tabindex on <${tagOf(el)}>`
          : `role="${role}" with tabindex="${raw}" on <${tagOf(el)}>`,
      ),
    );
  }
  return findings;
}

/** Both checks, in document order (numeric Stamped_ID), then rule ID. One finding per rule and element. */
export function runKeyboardChecks(doc: Document): LocatedFinding[] {
  const seen = new Set<string>();
  const merged: LocatedFinding[] = [];
  for (const located of [...findPositiveTabindexFindings(doc), ...findRoleNotFocusableFindings(doc)]) {
    if (seen.has(located.finding.id)) continue;
    seen.add(located.finding.id);
    merged.push(located);
  }
  return merged.sort(
    (a, b) =>
      Number(a.stampedId) - Number(b.stampedId) ||
      (a.finding.ruleId < b.finding.ruleId ? -1 : a.finding.ruleId > b.finding.ruleId ? 1 : 0),
  );
}
