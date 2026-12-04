/**
 * Preview document builder (Req 2.8 to 2.11). The visible preview is a sandboxed iframe with no scripts, built
 * from the stamped HTML. Pasted nodes are touched only through prototype calls (Req 4.9). The stamped HTML is
 * kept as it is: `data-pd-id` values are never changed here.
 */

/** The only sandbox token of the visible preview: no scripts, forms, popups, or top navigation (Req 2.8). */
export const SANDBOX_VALUE = "allow-same-origin" as const;

/**
 * Preview CSP. Same text as the Audit_Frame base policy in axeAdapter.ts (`AUDIT_CSP_BASE`), which is duplicated
 * here on purpose: importing axeAdapter would pull the axe source into this module's import graph.
 */
export const PREVIEW_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:;";

function protoDescriptor(proto: object, property: string): { get?: () => unknown } {
  const descriptor = Object.getOwnPropertyDescriptor(proto, property);
  if (descriptor === undefined) {
    throw new Error(`DOM accessor "${property}" is unavailable.`);
  }
  return descriptor;
}

const dom = {
  documentElement: protoDescriptor(Document.prototype, "documentElement").get,
  outerHTML: protoDescriptor(Element.prototype, "outerHTML").get,
  firstChild: protoDescriptor(Node.prototype, "firstChild").get,
  parentNode: protoDescriptor(Node.prototype, "parentNode").get,
};

function firstChildOf(node: Node): Node | null {
  return (dom.firstChild?.call(node) as Node | null) ?? null;
}

/** Removes every `meta[http-equiv]` from the document, so only the preview CSP applies. */
function removeHttpEquivMetas(doc: Document): void {
  const metas = Document.prototype.getElementsByTagName.call(doc, "meta");
  const found: Element[] = [];
  for (let i = 0; i < metas.length; i += 1) {
    const meta = metas[i];
    if (meta !== undefined && Element.prototype.hasAttribute.call(meta, "http-equiv")) {
      found.push(meta);
    }
  }
  for (const meta of found) {
    const parent = dom.parentNode?.call(meta) as Node | null | undefined;
    if (parent) {
      Node.prototype.removeChild.call(parent, meta);
    }
  }
}

/**
 * Builds the preview `srcdoc` from the stamped HTML. The CSP meta becomes the first child of `head`.
 * Only the doctype prefix, the meta and serialization are added; nothing else is changed.
 */
export function buildSrcdoc(stampedHtml: string): string {
  const doc = new DOMParser().parseFromString(stampedHtml, "text/html");
  const root = dom.documentElement?.call(doc) as Element;

  let head: Element | undefined = Document.prototype.getElementsByTagName.call(doc, "head")[0];
  if (head === undefined) {
    head = Document.prototype.createElement.call(doc, "head");
    Node.prototype.insertBefore.call(root, head, firstChildOf(root));
  }

  removeHttpEquivMetas(doc);

  const meta = Document.prototype.createElement.call(doc, "meta");
  Element.prototype.setAttribute.call(meta, "http-equiv", "Content-Security-Policy");
  Element.prototype.setAttribute.call(meta, "content", PREVIEW_CSP);
  Node.prototype.insertBefore.call(head, meta, firstChildOf(head));

  return "<!DOCTYPE html>\n" + ((dom.outerHTML?.call(root) as string) ?? "");
}
