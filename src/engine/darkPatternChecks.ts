/**
 * Dark-pattern heuristics (Mimic). They run in the parent against the preview document, which belongs to another realm.
 *
 * Req 4.8: nodes are identified by `nodeType === 1` and `tagName`, and computed style comes from
 * `ownerDocument.defaultView.getComputedStyle`. No parent-realm constructor is used to test an iframe node.
 * Req 4.9: pasted elements are read only through prototype members (`Element.prototype.getAttribute.call(el, ...)`,
 * `Node.prototype` getters) and elements are found with `Document.prototype.querySelectorAll.call(doc, ...)`. A pasted
 * form control named like a DOM member can shadow that member on its form, so no member is read from an element.
 *
 * Every result is a possible pattern for a person to review. Nothing here states intent, legality, or timer behavior.
 */
import { deriveFindingId } from "./findingId";
import { suggestedFixFor } from "./fixes";
import type { LocatedFinding } from "./types";

const PRECHECKED_OPTIN = "phantom-prechecked-optin";
const CONFIRM_SHAMING = "phantom-confirm-shaming";
const URGENCY_CUE = "phantom-urgency-cue";

const EXPLANATION_PREFIX = "Possible pattern: heuristic, verify manually.";

/** Whole-word or whole-phrase, case-insensitive matches. A term never matches inside a longer word. */
export const MARKETING_TERMS: readonly string[] = [
  "marketing",
  "newsletter",
  "newsletters",
  "offers",
  "promotions",
  "promotional",
  "deals",
  "partner",
  "partners",
  "third parties",
  "affiliates",
  "special offers",
  "sponsor",
  "share my information with",
  "share my data with",
  "share my details with",
];

/** Phrases that put the decline choice in guilt-inducing words. Short neutral text such as "No thanks" is not listed. */
export const CONFIRM_SHAMING_PHRASES: readonly string[] = [
  "no thanks, i don't want to save",
  "no thanks, i prefer to pay full price",
  "i don't like saving money",
  "no, i don't want",
  "i'd rather pay more",
  "no, i hate",
  "no, i like paying more",
  "no thanks, i don't care about",
  "i don't want to be",
  "i'll miss out",
];

/** Urgency words, used together with a timer-like token. */
export const URGENCY_WORDS: readonly string[] = [
  "hurry",
  "expires",
  "ends",
  "ending",
  "left",
  "remaining",
  "limited",
  "last chance",
  "only",
  "act now",
  "offer ends",
  "deal ends",
  "sale ends",
  "time left",
];

/** Maximum characters of the opening tag kept as `htmlSnippet`. */
const SNIPPET_MAX_CHARS = 300;
const ELEMENT_NODE = 1;
const TEXT_NODE = 3;

/** Elements whose content is never page text for these checks. */
const NON_TEXT_TAGS: ReadonlySet<string> = new Set(["script", "style", "head", "title", "template", "noscript"]);
/** Inline elements whose text may label a checkbox that has no label element. */
const INLINE_TAGS: ReadonlySet<string> = new Set([
  "span", "b", "i", "em", "strong", "small", "a", "abbr", "u", "font", "mark", "cite", "q", "sub", "sup",
]);

const TIMER_TOKEN = /(?<![\d:])\d{1,2}:\d{2}(?::\d{2})?(?![\d:])/;
const COUNT_ONLY_LEFT = /(?<![a-z0-9])only\s+\d+\s+(?:left|remaining)(?![a-z0-9])/i;
const COUNT_IN_STOCK = /(?<![a-z0-9])\d+\s+left\s+in\s+stock(?![a-z0-9])/i;
/** Opening hours and similar context. A time here is a schedule, so the timer-plus-urgency-word form is not applied. */
const SCHEDULE_CONTEXT = /(?<![a-z0-9])(?:opens?|closes?|closed|hours)(?![a-z0-9])/i;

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
  nodeValue: protoGetter<string | null>(Node.prototype, "nodeValue"),
  parentNode: protoGetter<Node | null>(Node.prototype, "parentNode"),
  nextSibling: protoGetter<Node | null>(Node.prototype, "nextSibling"),
  childNodes: protoGetter<NodeListOf<ChildNode>>(Node.prototype, "childNodes"),
  tagName: protoGetter<string>(Element.prototype, "tagName"),
  attributes: protoGetter<NamedNodeMap>(Element.prototype, "attributes"),
  ownerDocument: protoGetter<Document | null>(Node.prototype, "ownerDocument"),
  defaultView: protoGetter<Window | null>(Document.prototype, "defaultView"),
  getAttribute: Element.prototype.getAttribute,
  hasAttribute: Element.prototype.hasAttribute,
  query: (doc: Document, selector: string): Element[] =>
    Array.from(Document.prototype.querySelectorAll.call(doc, selector)),
};

function attr(el: Element, name: string): string | null {
  return dom.getAttribute.call(el, name);
}

function has(el: Element, name: string): boolean {
  return dom.hasAttribute.call(el, name);
}

function isElement(node: Node): node is Element {
  return dom.nodeType(node) === ELEMENT_NODE;
}

function tagOf(el: Element): string {
  return dom.tagName(el).toLowerCase();
}

function attrLower(el: Element, name: string): string {
  return (attr(el, name) ?? "").trim().toLowerCase();
}

function collapse(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** One case-insensitive, whole-word pattern for a term list. Spaces match any whitespace run, apostrophes match curly ones. */
function termPattern(terms: readonly string[]): RegExp {
  const alternatives = [...terms]
    .sort((a, b) => b.length - a.length)
    .map((term) => escapeRegExp(term).replace(/ /g, "\\s+").replace(/'/g, "['\u2018\u2019\u02bc]"));
  return new RegExp(`(?<![a-z0-9])(?:${alternatives.join("|")})(?![a-z0-9])`, "i");
}

const MARKETING_PATTERN = termPattern(MARKETING_TERMS);
const SHAMING_PATTERN = termPattern(CONFIRM_SHAMING_PHRASES);
const URGENCY_PATTERN = termPattern(URGENCY_WORDS);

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

/** Rendered text of a node with whitespace collapsed. Script, style, head, title, template and noscript content is left out. */
function visibleText(node: Node): string {
  return collapse(rawText(node));
}

function rawText(node: Node): string {
  const type = dom.nodeType(node);
  if (type === TEXT_NODE) return dom.nodeValue(node) ?? "";
  if (!isElement(node)) return "";
  const tag = tagOf(node);
  if (NON_TEXT_TAGS.has(tag)) return "";
  if (tag === "br") return " ";
  let text = "";
  for (const child of Array.from(dom.childNodes(node))) text += rawText(child);
  return text;
}

function hasNonTextAncestorOrSelf(el: Element): boolean {
  let node: Node | null = el;
  while (node !== null) {
    if (isElement(node) && NON_TEXT_TAGS.has(tagOf(node))) return true;
    node = dom.parentNode(node);
  }
  return false;
}

/**
 * Hidden or disabled by attribute or, when a view exists, by computed style. Only the element itself is checked.
 * A null view falls back to attributes only.
 */
function isHiddenOrDisabled(el: Element): boolean {
  if (has(el, "disabled") || has(el, "hidden") || attrLower(el, "aria-hidden") === "true") return true;
  const doc = dom.ownerDocument(el);
  const view = doc === null ? null : dom.defaultView(doc);
  if (view === null) return false;
  const style = view.getComputedStyle(el);
  return style.getPropertyValue("display") === "none" || style.getPropertyValue("visibility") === "hidden";
}

function stampedElements(doc: Document): { el: Element; stampedId: string }[] {
  const result: { el: Element; stampedId: string }[] = [];
  for (const node of dom.query(doc, "*")) {
    if (!isElement(node)) continue;
    const stampedId = attr(node, "data-pd-id");
    if (stampedId !== null && stampedId !== "") result.push({ el: node, stampedId });
  }
  return result;
}

function mimicFinding(
  el: Element,
  stampedId: string,
  ruleId: string,
  title: string,
  detail: string,
  evidence: string,
): LocatedFinding {
  return {
    stampedId,
    finding: {
      id: deriveFindingId(ruleId, stampedId),
      ruleId,
      category: "mimic",
      severity: "suspected",
      suspected: true,
      title,
      explanation: `${EXPLANATION_PREFIX} ${detail}`,
      evidence,
      selector: selectorOf(el),
      htmlSnippet: openingTag(el),
      suggestedFix: suggestedFixFor(ruleId),
    },
  };
}

/** Label text for a checkbox: label[for], wrapping label, aria-label; otherwise the next text or inline element. */
function labelTextFor(checkbox: Element, labels: readonly Element[]): string {
  const parts: string[] = [];
  // A label found through label[for] and as the wrapping label is the same node: its text counts once (identity, ===).
  const seenLabels: Element[] = [];
  const id = attr(checkbox, "id");
  if (id !== null && id !== "") {
    for (const label of labels) {
      if (attr(label, "for") === id && !seenLabels.includes(label)) {
        seenLabels.push(label);
        parts.push(visibleText(label));
      }
    }
  }
  let ancestor = dom.parentNode(checkbox);
  while (ancestor !== null) {
    if (isElement(ancestor) && tagOf(ancestor) === "label") {
      if (!seenLabels.includes(ancestor)) {
        seenLabels.push(ancestor);
        parts.push(visibleText(ancestor));
      }
      break;
    }
    ancestor = dom.parentNode(ancestor);
  }
  const ariaLabel = attr(checkbox, "aria-label");
  if (ariaLabel !== null) parts.push(collapse(ariaLabel));

  if (parts.every((part) => part === "")) {
    let sibling = dom.nextSibling(checkbox);
    while (sibling !== null) {
      if (dom.nodeType(sibling) === TEXT_NODE) {
        const text = collapse(dom.nodeValue(sibling) ?? "");
        if (text !== "") return text;
      } else if (isElement(sibling)) {
        if (INLINE_TAGS.has(tagOf(sibling)) && visibleText(sibling) !== "") return visibleText(sibling);
        break;
      }
      sibling = dom.nextSibling(sibling);
    }
  }
  return parts.filter((part) => part !== "").join(" ");
}

/**
 * `phantom-prechecked-optin`: a checkbox with the `checked` attribute whose label text contains a marketing term.
 *
 * Decision: a disabled or hidden checkbox (attribute, or computed display/visibility on the element itself) is not
 * flagged, because a person cannot see it or change it.
 */
export function findPrecheckedOptInFindings(doc: Document): LocatedFinding[] {
  const findings: LocatedFinding[] = [];
  const labels = dom.query(doc, "label");
  for (const { el, stampedId } of stampedElements(doc)) {
    if (tagOf(el) !== "input" || attrLower(el, "type") !== "checkbox" || !has(el, "checked")) continue;
    if (isHiddenOrDisabled(el)) continue;
    const labelText = labelTextFor(el, labels);
    const term = MARKETING_PATTERN.exec(labelText);
    if (term === null) continue;
    findings.push(
      mimicFinding(
        el,
        stampedId,
        PRECHECKED_OPTIN,
        "Possible pre-checked opt-in",
        `The checkbox has the checked attribute and its label text contains "${term[0]}". It may be selected by default.`,
        `checked attribute; label text: "${labelText}"`,
      ),
    );
  }
  return findings;
}

function isDeclineCandidate(el: Element): boolean {
  switch (tagOf(el)) {
    case "button":
      return true;
    case "a":
      return has(el, "href");
    case "input": {
      const type = attrLower(el, "type");
      return type === "button" || type === "submit" || type === "reset";
    }
    default: {
      const role = attrLower(el, "role").split(/\s+/)[0];
      return role === "button" || role === "link";
    }
  }
}

function decliningText(el: Element): string {
  return tagOf(el) === "input" ? collapse(attr(el, "value") ?? "") : visibleText(el);
}

/** Drops every element that has a matching element somewhere below it, so one cue yields one finding. */
function withoutMatchingAncestors<T extends { el: Element }>(matches: readonly T[]): T[] {
  const ancestors = new Set<Node>();
  for (const { el } of matches) {
    let node = dom.parentNode(el);
    while (node !== null) {
      ancestors.add(node);
      node = dom.parentNode(node);
    }
  }
  return matches.filter(({ el }) => !ancestors.has(el));
}

/**
 * `phantom-confirm-shaming`: a button, link, or button-like input whose visible text contains a listed phrase.
 * Short neutral text such as "No thanks" or "Skip" does not contain a listed phrase.
 */
export function findConfirmShamingFindings(doc: Document): LocatedFinding[] {
  const matches: { el: Element; stampedId: string; text: string }[] = [];
  for (const { el, stampedId } of stampedElements(doc)) {
    if (!isDeclineCandidate(el)) continue;
    const text = decliningText(el);
    if (SHAMING_PATTERN.test(text)) matches.push({ el, stampedId, text });
  }
  return withoutMatchingAncestors(matches).map(({ el, stampedId, text }) =>
    mimicFinding(
      el,
      stampedId,
      CONFIRM_SHAMING,
      "Possible confirm-shaming wording",
      `The text of this decline option contains a listed phrase: "${text}". The wording may pressure people to accept the other option.`,
      text,
    ),
  );
}

/** The exact matched text for an urgency cue in already collapsed text, or null. */
function urgencyEvidence(text: string): string | null {
  const count = COUNT_ONLY_LEFT.exec(text) ?? COUNT_IN_STOCK.exec(text);
  if (count !== null) return count[0];
  if (SCHEDULE_CONTEXT.test(text)) return null;
  const timer = TIMER_TOKEN.exec(text);
  const word = URGENCY_PATTERN.exec(text);
  if (timer === null || word === null) return null;
  const start = Math.min(timer.index, word.index);
  const end = Math.max(timer.index + timer[0].length, word.index + word[0].length);
  return text.slice(start, end);
}

/**
 * `phantom-urgency-cue`: text in one element that has a timer-like token next to an urgency word, or an
 * "only N left", "only N remaining", or "N left in stock" count. The target is the deepest element whose text
 * matches while none of its element children matches alone.
 *
 * Decision: text that also mentions opens, closes, closed, or hours is read as a schedule and skipped for the timer form.
 */
export function findUrgencyCueFindings(doc: Document): LocatedFinding[] {
  const evidenceByElement = new Map<Element, string | null>();
  const evidenceOf = (el: Element): string | null => {
    if (!evidenceByElement.has(el)) {
      evidenceByElement.set(el, hasNonTextAncestorOrSelf(el) ? null : urgencyEvidence(visibleText(el)));
    }
    return evidenceByElement.get(el) ?? null;
  };

  const findings: LocatedFinding[] = [];
  for (const { el, stampedId } of stampedElements(doc)) {
    const evidence = evidenceOf(el);
    if (evidence === null) continue;
    const childMatches = Array.from(dom.childNodes(el)).some((child) => isElement(child) && evidenceOf(child) !== null);
    if (childMatches) continue;
    findings.push(
      mimicFinding(
        el,
        stampedId,
        URGENCY_CUE,
        "Possible urgency or scarcity cue",
        `The text "${evidence}" pairs a time or count with an urgency word. It may be meant to create time pressure.`,
        evidence,
      ),
    );
  }
  return findings;
}

/** All three heuristics, in document order (numeric Stamped_ID), then rule ID. One finding per rule and element. */
export function runDarkPatternChecks(doc: Document): LocatedFinding[] {
  const seen = new Set<string>();
  const merged: LocatedFinding[] = [];
  for (const located of [
    ...findPrecheckedOptInFindings(doc),
    ...findConfirmShamingFindings(doc),
    ...findUrgencyCueFindings(doc),
  ]) {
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
