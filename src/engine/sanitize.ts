/**
 * Sanitizer: DOMPurify first, then a defensive pass, then stamping.
 *
 * DOMPurify's SANITIZE_DOM option is OFF. It drops every `id` or `name` whose value matches a built-in
 * document or form property (`close`, `title`, `location`, `cookie`, `forms`, ...), which breaks `label for`,
 * `aria-labelledby` and `#id` CSS on ordinary pages. It is not needed here: pasted scripts are removed and the
 * preview never runs script. SANITIZE_NAMED_PROPS is not used either, because it renames ids and would break
 * `label for`. What replaces SANITIZE_DOM:
 *  1. The defensive pass removes `name` from every <img> and <form>. Those are the elements that add properties
 *     to a parsed `document` (`document.body`, `document.querySelectorAll`, ...). Form controls keep their `name`.
 *  2. A <form> exposes its controls as properties of itself (`form.attributes`, `form.removeAttribute`, ...), so a
 *     control named like a DOM member can shadow that member. Every DOM member that the defensive pass and
 *     `stampIds` use is therefore read from its prototype (`Element.prototype.removeAttribute.call(el, ...)`,
 *     prototype getters), never from the node itself.
 *  3. DOMPurify's own form-clobbering check stays active and removes the most obvious clobbered forms.
 * Code that later inspects a preview or pasted document must follow rule 2 and use lookups such as
 * `querySelector` and `getElementById`, never named properties of `document`.
 */
import DOMPurify from "dompurify";
import type { InputValidationError } from "./types";

type Getter<T> = (target: object) => T;

function protoGetter<T>(proto: object, property: string): Getter<T> {
  const getter = Object.getOwnPropertyDescriptor(proto, property)?.get;
  if (getter === undefined) {
    throw new Error(`DOM accessor "${property}" is unavailable.`);
  }
  return (target) => getter.call(target) as T;
}

function protoSetter(proto: object, property: string): (target: object, value: string) => void {
  const setter = Object.getOwnPropertyDescriptor(proto, property)?.set;
  if (setter === undefined) {
    throw new Error(`DOM accessor "${property}" is unavailable.`);
  }
  return (target, value) => {
    setter.call(target, value);
  };
}

/** DOM members read from their prototypes so form-element clobbering cannot replace them. */
const dom = {
  localName: protoGetter<string>(Element.prototype, "localName"),
  namespaceURI: protoGetter<string | null>(Element.prototype, "namespaceURI"),
  attributes: protoGetter<NamedNodeMap>(Element.prototype, "attributes"),
  outerHTML: protoGetter<string>(Element.prototype, "outerHTML"),
  documentElement: protoGetter<HTMLElement>(Document.prototype, "documentElement"),
  textContent: protoGetter<string | null>(Node.prototype, "textContent"),
  setTextContent: protoSetter(Node.prototype, "textContent"),
  templateContent: protoGetter<DocumentFragment>(HTMLTemplateElement.prototype, "content"),
  getAttribute: Element.prototype.getAttribute,
  setAttribute: Element.prototype.setAttribute,
  hasAttribute: Element.prototype.hasAttribute,
  removeAttribute: Element.prototype.removeAttribute,
  remove: Element.prototype.remove,
  queryAllInDocument: (doc: Document): Element[] => Array.from(Document.prototype.querySelectorAll.call(doc, "*")),
  queryAllInFragment: (fragment: DocumentFragment): Element[] =>
    Array.from(DocumentFragment.prototype.querySelectorAll.call(fragment, "*")),
};

const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";
/** 200 KB limit in UTF-8 bytes (Req 1.7). */
export const MAX_INPUT_BYTES = 204_800;

const DOCTYPE = "<!DOCTYPE html>\n";

/** Elements that are always removed by the defensive pass (Req 2.2). */
const REMOVED_ELEMENTS = new Set([
  "script",
  "base",
  "iframe",
  "frame",
  "frameset",
  "object",
  "embed",
  "applet",
  "portal",
  "param",
  "bgsound",
  "fencedframe",
]);

/** Attributes whose value is a URL (or URL list) and must pass the allow-list below. */
const URL_ATTRIBUTES = new Set([
  "href",
  "src",
  "srcset",
  "imagesrcset",
  "poster",
  "action",
  "formaction",
  "xlink:href",
  "background",
  "cite",
  "data",
  "longdesc",
  "manifest",
  "ping",
  "codebase",
  "icon",
  "usemap",
  "profile",
  "lowsrc",
  "dynsrc",
  "srcdoc",
]);

const RASTER_DATA_URL = /^data:image\/(?:png|jpeg|gif|webp)[;,]/i;
const LEADING_JUNK = /^[\u0000-\u0020]+/;

/** Error thrown by `prepareDocument`. `stage` tells the UI which recoverable message to show. */
export class PrepareDocumentError extends Error {
  readonly stage: "validation" | "sanitize";
  readonly validation: InputValidationError | null;
  readonly originalError: unknown;

  constructor(
    stage: "validation" | "sanitize",
    message: string,
    validation: InputValidationError | null = null,
    originalError: unknown = undefined,
  ) {
    super(message);
    this.name = "PrepareDocumentError";
    this.stage = stage;
    this.validation = validation;
    this.originalError = originalError;
  }
}

function formatKb(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

/** User-facing message for an input validation failure (Req 1.6, 1.7). */
export function describeInputError(error: InputValidationError): string {
  if (error.kind === "empty") {
    return "No HTML was provided. Paste some HTML and submit again.";
  }
  return (
    `The submitted HTML is ${formatKb(error.sizeBytes)} (${error.sizeBytes.toLocaleString("en-US")} bytes), ` +
    `which is over the 200 KB limit (${error.limitBytes.toLocaleString("en-US")} bytes). Shorten it and try again.`
  );
}

/** Returns null when the input is acceptable (Req 1.6, 1.7). */
export function validateInputSize(html: string): InputValidationError | null {
  if (html.trim().length === 0) {
    return { kind: "empty" };
  }
  const sizeBytes = new TextEncoder().encode(html).length;
  if (sizeBytes > MAX_INPUT_BYTES) {
    return { kind: "too-large", sizeBytes, limitBytes: MAX_INPUT_BYTES };
  }
  return null;
}

function isAllowedUrl(value: string): boolean {
  const trimmed = value.replace(LEADING_JUNK, "").trimEnd();
  return trimmed === "" || trimmed.startsWith("#") || RASTER_DATA_URL.test(trimmed);
}

function isAllowedSrcset(value: string): boolean {
  const candidates = value.split(/,\s+/);
  return candidates.every((candidate) => {
    const urlToken = candidate.trim().split(/\s+/)[0] ?? "";
    return isAllowedUrl(urlToken);
  });
}

/** Decodes CSS escapes, only to detect hidden dangerous tokens. */
function decodeCssEscapes(css: string): string {
  return css
    .replace(/\\([0-9a-fA-F]{1,6})\s?/g, (_m, hex: string) => {
      const code = parseInt(hex, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/\\([^\n])/g, "$1");
}

const CSS_DANGER = /@import|url\s*\(|image-set\s*\(|\bsrc\s*\(/i;

/** Removes `@import` and external `url(...)` from CSS text (Req 2.6). */
function cleanCss(css: string): string {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, "");
  if (withoutComments.includes("\\")) {
    const decoded = decodeCssEscapes(withoutComments);
    if (CSS_DANGER.test(decoded) && !CSS_DANGER.test(withoutComments)) {
      // A dangerous token is only visible after escape decoding; drop the whole text.
      return "";
    }
  }
  return withoutComments
    .replace(/@import(?:[^;"'(]|"[^"]*"|'[^']*'|\([^)]*\))*;?/gi, "")
    .replace(/(?:-[a-z]+-)?image-set\s*\((?:[^()"']|"[^"]*"|'[^']*'|\([^)]*\))*\)/gi, "none")
    .replace(/\bsrc\s*\((?:[^()"']|"[^"]*"|'[^']*')*\)/gi, "none")
    .replace(/url\s*\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*?))\s*\)/gi, (match, dq?: string, sq?: string, bare?: string) => {
      const target = dq ?? sq ?? bare ?? "";
      return target.trim() !== "" && isAllowedUrl(target) ? match : "none";
    });
}

function sanitizeAttributes(element: Element): void {
  const tag = dom.localName(element).toLowerCase();
  for (const attr of Array.from(dom.attributes(element))) {
    const name = attr.name.toLowerCase();

    if (
      name.startsWith("on") ||
      name === "nonce" ||
      name === "target" ||
      name === "formtarget" ||
      name === "formaction" ||
      name === "data-pd-id" ||
      name.startsWith("data-phantom-") ||
      (name === "action" && tag === "form") ||
      (name === "name" && (tag === "img" || tag === "form"))
    ) {
      dom.removeAttribute.call(element, attr.name);
      continue;
    }

    if (name === "style") {
      const cleaned = cleanCss(attr.value);
      if (cleaned.trim() === "") {
        dom.removeAttribute.call(element, attr.name);
      } else if (cleaned !== attr.value) {
        dom.setAttribute.call(element, attr.name, cleaned);
      }
      continue;
    }

    if (URL_ATTRIBUTES.has(name)) {
      const ok = name === "srcset" || name === "imagesrcset" ? isAllowedSrcset(attr.value) : name !== "srcdoc" && isAllowedUrl(attr.value);
      if (!ok) {
        // Anchors keep a neutral "#" so they stay focusable links; everything else loses the attribute.
        if ((tag === "a" || tag === "area") && (name === "href" || name === "xlink:href")) {
          dom.setAttribute.call(element, attr.name, "#");
        } else {
          dom.removeAttribute.call(element, attr.name);
        }
      }
    }
  }
}

function defensivePass(elements: readonly Element[]): void {
  for (const element of elements) {
    const tag = dom.localName(element).toLowerCase();

    if (REMOVED_ELEMENTS.has(tag)) {
      dom.remove.call(element);
      continue;
    }
    if (tag === "meta" && dom.hasAttribute.call(element, "http-equiv")) {
      dom.remove.call(element);
      continue;
    }
    if (tag === "link") {
      // Only a link whose href is a fragment or raster data: URL survives; external or missing hrefs are removed.
      const href = dom.getAttribute.call(element, "href");
      if (!href || !isAllowedUrl(href)) {
        dom.remove.call(element);
        continue;
      }
    }

    if (tag === "style") {
      dom.setTextContent(element, cleanCss(dom.textContent(element) ?? ""));
    }

    sanitizeAttributes(element);

    if (tag === "template" && dom.namespaceURI(element) === HTML_NAMESPACE) {
      defensivePass(dom.queryAllInFragment(dom.templateContent(element)));
    }
  }
}

function parse(html: string): Document {
  return new DOMParser().parseFromString(html, "text/html");
}

function serialize(doc: Document): string {
  return DOCTYPE + dom.outerHTML(dom.documentElement(doc));
}
/**
 * DOMPurify first, then a defensive pass (Req 2.1 to 2.6). Returns a new string and never mutates
 * its input. Throws an Error on internal failure.
 */
export function sanitize(html: string): string {
  try {
    if (!DOMPurify.isSupported) {
      throw new Error("DOMPurify is not supported in this environment.");
    }
    const purified = DOMPurify.sanitize(html, {
      WHOLE_DOCUMENT: true,
      RETURN_DOM: false,
      RETURN_DOM_FRAGMENT: false,
      SANITIZE_DOM: false, // see the file comment: replaced by name stripping and prototype-based DOM access
    });
    const doc = parse(purified);
    defensivePass(dom.queryAllInDocument(doc));
    return serialize(doc);
  } catch (error) {
    throw new Error(
      `PhantomDOM could not sanitize this HTML. Check the markup and try again. (${error instanceof Error ? error.message : "unknown error"})`,
    );
  }
}

/**
 * Runs AFTER `sanitize`. Assigns data-pd-id="1".."n" to every element in the document tree in
 * document order (html, head, body and all descendants, including head elements and SVG), overwriting any
 * existing value. Elements inside `template` content are inert and are not stamped.
 * Deterministic and idempotent on its own output (Req 2.19).
 */
export function stampIds(sanitizedHtml: string): string {
  try {
    const doc = parse(sanitizedHtml);
    const elements = dom.queryAllInDocument(doc);
    for (const element of elements) {
      dom.removeAttribute.call(element, "data-pd-id");
    }
    elements.forEach((element, index) => {
      dom.setAttribute.call(element, "data-pd-id", String(index + 1));
    });
    return serialize(doc);
  } catch (error) {
    throw new Error(
      `PhantomDOM could not prepare this HTML for analysis. Try again. (${error instanceof Error ? error.message : "unknown error"})`,
    );
  }
}

/**
 * validate -> sanitize -> stampIds. The single string both the preview and the audit frame receive.
 * Throws PrepareDocumentError (recoverable) and never returns a result on failure.
 */
export function prepareDocument(html: string): string {
  const validation = validateInputSize(html);
  if (validation) {
    throw new PrepareDocumentError("validation", describeInputError(validation), validation);
  }
  try {
    return stampIds(sanitize(html));
  } catch (error) {
    throw new PrepareDocumentError(
      "sanitize",
      "PhantomDOM could not sanitize this HTML. The previous document is still shown. Try again.",
      null,
      error,
    );
  }
}
