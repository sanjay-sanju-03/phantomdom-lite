import type { Category, LocatedFinding, Severity } from "../src/engine/types";
import type { OverlayTokens } from "../src/engine/overlay";

/** Sentinel colors: distinct, easy to find in the CSS text, and not valid token values from tokens.css. */
export const SENTINEL_TOKENS: OverlayTokens = {
  poltergeist: "rgb(1, 2, 3)",
  banshee: "rgb(4, 5, 6)",
  mimic: "rgb(7, 8, 9)",
  text: "rgb(10, 11, 12)",
  surface: "rgb(13, 14, 15)",
  focus: "rgb(16, 17, 18)",
};

export function located(stampedId: string, category: Category, severity: Severity, ruleId = "rule"): LocatedFinding {
  return {
    stampedId,
    finding: {
      id: `${ruleId}::${stampedId}`,
      ruleId,
      category,
      severity,
      suspected: category === "mimic",
      title: "t",
      explanation: "e",
      evidence: "",
      selector: "",
      htmlSnippet: "",
      suggestedFix: "",
    },
  };
}

export function parse(html: string): Document {
  return new DOMParser().parseFromString(html, "text/html");
}

/** Writes markup into a fresh iframe and returns its live document, which has a defaultView. */
export function frameDocument(html: string): { frame: HTMLIFrameElement; doc: Document } {
  const frame = document.createElement("iframe");
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  if (doc === null) throw new Error("iframe has no contentDocument");
  doc.open();
  doc.write(html);
  doc.close();
  return { frame, doc };
}

export function phantomAttributes(doc: Document): string[] {
  const out: string[] = [];
  for (const el of Array.from(doc.querySelectorAll("*"))) {
    for (const a of Array.from(el.attributes)) {
      if (a.name.startsWith("data-phantom-")) out.push(`${el.getAttribute("data-pd-id")}:${a.name}=${a.value}`);
    }
  }
  return out;
}

export function idsOf(doc: Document): (string | null)[] {
  return Array.from(doc.querySelectorAll("[data-pd-id]")).map((el) => el.getAttribute("data-pd-id"));
}
