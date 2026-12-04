import { describeInputError, prepareDocument, validateInputSize } from "../engine/sanitize";

export type SubmitResult =
  | { ok: true; stampedHtml: string }
  | { ok: false; kind: "empty" | "too-large" | "sanitize"; message: string };

/** Plain message for any sanitizer failure. Never includes stack traces, raw exception text or thrown values. */
export const SANITIZE_FAILURE_MESSAGE =
  "PhantomDOM could not sanitize this HTML. The previous document is still shown. Try again.";

/** Validates, sanitizes and stamps pasted text. Pure and React-free so it can be unit tested. */
export function submitPastedHtml(text: string): SubmitResult {
  const invalid = validateInputSize(text);
  if (invalid) {
    return { ok: false, kind: invalid.kind, message: describeInputError(invalid) };
  }
  try {
    return { ok: true, stampedHtml: prepareDocument(text) };
  } catch {
    return { ok: false, kind: "sanitize", message: SANITIZE_FAILURE_MESSAGE };
  }
}
