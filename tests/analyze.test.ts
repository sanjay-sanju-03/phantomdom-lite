/**
 * Unit tests for src/engine/analyze.ts (task 10.6; Req 3.7, 4.3, 4.5, 4.7).
 *
 * The audit frame is never used: every test passes a fake `runAxe` through the options, because jsdom cannot run it.
 * Documents are built with `prepareDocument` + DOMParser. Where a `defaultView` is needed, an iframe document is used.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  analyze,
  deriveFindingId as deriveFromAnalyze,
  dedupeFindings,
  EQUIVALENT_AXE_RULES,
  orderFindings,
} from "../src/engine/analyze";
import { AuditFrameError, mapAxeResultToFindings } from "../src/engine/axeAdapter";
import axeAdapterSource from "../src/engine/axeAdapter.ts?raw";
import darkPatternSource from "../src/engine/darkPatternChecks.ts?raw";
import { runDarkPatternChecks } from "../src/engine/darkPatternChecks";
import { deriveFindingId as deriveFromFile } from "../src/engine/findingId";
import keyboardSource from "../src/engine/keyboardChecks.ts?raw";
import { runKeyboardChecks } from "../src/engine/keyboardChecks";
import { prepareDocument } from "../src/engine/sanitize";
import type { AuditErrorCause, AuditResult, LocatedFinding, RawAxeNodeResult } from "../src/engine/types";

type RunAxe = NonNullable<NonNullable<Parameters<typeof analyze>[3]>["runAxe"]>;
type ErrorResult = Extract<AuditResult, { status: "error" }>;
type SuccessResult = Extract<AuditResult, { status: "success" }>;

const POSITIVE = "phantom-positive-tabindex";
const ROLE = "phantom-role-not-focusable";
const OPTIN = "phantom-prechecked-optin";
const SHAMING = "phantom-confirm-shaming";
const URGENCY = "phantom-urgency-cue";

/** Document order: div (positive tabindex), span (role without tabindex), checkbox, decline button, timer text. */
const BODY =
  `<main><h1>Checkout</h1>` +
  `<div id="pos" tabindex="3">Skip ahead</div>` +
  `<span id="role" role="button">Pay</span>` +
  `<label><input id="optin" type="checkbox" checked> Send me marketing offers</label>` +
  `<button id="decline" type="button">No thanks, I don't like saving money</button>` +
  `<p id="timer">Offer ends in 04:59 - hurry</p></main>`;

const CLEAN_BODY = `<main><h1>Plain page</h1><p>Some text.</p></main>`;

function html(body: string): string {
  return `<!DOCTYPE html><html><head><title>t</title></head><body>${body}</body></html>`;
}

const iframes: HTMLIFrameElement[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  for (const frame of iframes.splice(0)) frame.remove();
});

interface Page {
  stampedHtml: string;
  doc: Document;
}

function parsedPage(body: string): Page {
  const stampedHtml = prepareDocument(html(body));
  return { stampedHtml, doc: new DOMParser().parseFromString(stampedHtml, "text/html") };
}

/** Same stamped HTML, loaded in an iframe so that the document has a `defaultView`. */
function framedPage(body: string): Page {
  const stampedHtml = prepareDocument(html(body));
  const frame = document.createElement("iframe");
  document.body.appendChild(frame);
  iframes.push(frame);
  const doc = frame.contentDocument;
  if (doc === null) throw new Error("iframe has no contentDocument");
  doc.open();
  doc.write(stampedHtml);
  doc.close();
  return { stampedHtml, doc };
}

function stampOf(doc: Document, id: string): string {
  const stamp = doc.getElementById(id)?.getAttribute("data-pd-id");
  if (stamp === null || stamp === undefined) throw new Error(`Test element #${id} has no data-pd-id.`);
  return stamp;
}

function raw(ruleId: string, stampedId: string, impact: RawAxeNodeResult["impact"] = "serious"): RawAxeNodeResult {
  return {
    stampedId,
    ruleId,
    impact,
    help: `help for ${ruleId}`,
    target: [`#el-${stampedId}`],
    failureSummary: `summary for ${ruleId}`,
    htmlSnippet: `<div data-pd-id="${stampedId}">`,
  };
}

const resolving =
  (nodes: RawAxeNodeResult[]): RunAxe =>
  () =>
    Promise.resolve(nodes);

const rejecting =
  (reason: unknown): RunAxe =>
  () =>
    Promise.reject(reason);

function pairs(findings: LocatedFinding[]): string[][] {
  return findings.map((l) => [l.finding.ruleId, l.stampedId]);
}

function expectSuccess(result: AuditResult): SuccessResult {
  expect(result.status).toBe("success");
  if (result.status !== "success") throw new Error("expected success");
  return result;
}

function expectError(result: AuditResult): ErrorResult {
  expect(result.status).toBe("error");
  if (result.status !== "error") throw new Error("expected error");
  return result;
}

/** The expected check findings of BODY, in document order, as [ruleId, stampedId]. */
function expectedCheckPairs(doc: Document): string[][] {
  return [
    [POSITIVE, stampOf(doc, "pos")],
    [ROLE, stampOf(doc, "role")],
    [OPTIN, stampOf(doc, "optin")],
    [SHAMING, stampOf(doc, "decline")],
    [URGENCY, stampOf(doc, "timer")],
  ];
}

describe("analyze: success path", () => {
  it("merges axe, keyboard and dark-pattern findings with stable ids in numeric stamp order", async () => {
    const { stampedHtml, doc } = framedPage(BODY);
    const axeNodes = [
      raw("label", "10"),
      raw("image-alt", "11", "critical"),
      raw("color-contrast", "10"),
      raw("html-has-lang", "9", null),
      raw("link-name", "2", "moderate"),
    ];
    const runAxe = vi.fn<RunAxe>(() => Promise.resolve(axeNodes));
    const axeOptions = { timeoutMs: 1234 };

    const result = expectSuccess(await analyze(doc, stampedHtml, 640, { runAxe, axeOptions }));

    expect(runAxe).toHaveBeenCalledTimes(1);
    expect(runAxe).toHaveBeenCalledWith(stampedHtml, 640, axeOptions);

    const ruleIds = result.findings.map((l) => l.finding.ruleId);
    for (const rule of ["label", "image-alt", "color-contrast", "html-has-lang", "link-name"]) {
      expect(ruleIds).toContain(rule);
    }
    for (const rule of [POSITIVE, ROLE, OPTIN, SHAMING, URGENCY]) expect(ruleIds).toContain(rule);
    expect(result.findings).toHaveLength(10);

    for (const l of result.findings) {
      expect(l.finding.id).toBe(`${l.finding.ruleId}::${l.stampedId}`);
    }

    // Independent expectation: numeric stampedId, then ruleId.
    const expected = pairs(result.findings)
      .slice()
      .sort((a, b) => Number(a[1]) - Number(b[1]) || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    expect(pairs(result.findings)).toEqual(expected);

    // Numeric, not lexical: 2 < 9 < 10 < 11 (lexical order would put "10" and "11" before "2").
    const axeStamps = pairs(result.findings)
      .filter(([rule]) => !rule.startsWith("phantom-"))
      .map(([, stamp]) => stamp);
    expect(axeStamps).toEqual(["2", "9", "10", "10", "11"]);
    const tenRules = pairs(result.findings)
      .filter(([rule, stamp]) => stamp === "10" && !rule.startsWith("phantom-"))
      .map(([rule]) => rule);
    expect(tenRules).toEqual(["color-contrast", "label"]);
  });

  it("merges the three sources and has axe severities and categories from the axe mapping", async () => {
    const { stampedHtml, doc } = parsedPage(BODY);
    const result = expectSuccess(
      await analyze(doc, stampedHtml, 800, { runAxe: resolving([raw("image-alt", "7", "critical")]) }),
    );
    const byRule = new Map(result.findings.map((l) => [l.finding.ruleId, l.finding]));
    expect(byRule.get("image-alt")?.category).toBe("poltergeist");
    expect(byRule.get("image-alt")?.severity).toBe("critical");
    expect(byRule.get(POSITIVE)?.category).toBe("banshee");
    expect(byRule.get(URGENCY)?.category).toBe("mimic");
    expect(byRule.get(URGENCY)?.suspected).toBe(true);
  });
});

describe("analyze: axe and keyboard duplicates", () => {
  it("keeps only the axe finding when axe `tabindex` and `phantom-positive-tabindex` hit the same element", async () => {
    const { stampedHtml, doc } = parsedPage(BODY);
    const pos = stampOf(doc, "pos");
    const role = stampOf(doc, "role");
    const result = expectSuccess(
      await analyze(doc, stampedHtml, 800, { runAxe: resolving([raw("tabindex", pos, "serious")]) }),
    );

    const onPos = result.findings.filter((l) => l.stampedId === pos);
    expect(onPos).toHaveLength(1);
    expect(onPos[0].finding.ruleId).toBe("tabindex");
    expect(onPos[0].finding.category).toBe("banshee");
    expect(onPos[0].finding.severity).toBe("serious");
    expect(onPos[0].finding.title).toBe("help for tabindex");
    expect(result.findings.some((l) => l.finding.ruleId === POSITIVE)).toBe(false);

    // phantom-role-not-focusable has no axe equivalent, so it stays.
    expect(result.findings.filter((l) => l.stampedId === role).map((l) => l.finding.ruleId)).toEqual([ROLE]);
  });

  it("does not collapse a different axe rule on the same element", async () => {
    const { stampedHtml, doc } = parsedPage(BODY);
    const pos = stampOf(doc, "pos");
    const result = expectSuccess(
      await analyze(doc, stampedHtml, 800, {
        runAxe: resolving([raw("tabindex", pos), raw("color-contrast", pos)]),
      }),
    );
    expect(result.findings.filter((l) => l.stampedId === pos).map((l) => l.finding.ruleId)).toEqual([
      "color-contrast",
      "tabindex",
    ]);
  });

  it("keeps the phantom finding when axe does not report `tabindex` on that element", async () => {
    const { stampedHtml, doc } = parsedPage(BODY);
    const pos = stampOf(doc, "pos");
    const other = stampOf(doc, "role");
    const result = expectSuccess(
      await analyze(doc, stampedHtml, 800, { runAxe: resolving([raw("tabindex", other)]) }),
    );
    expect(result.findings.some((l) => l.finding.ruleId === POSITIVE && l.stampedId === pos)).toBe(true);
  });

  it("documents which rules are equivalent", () => {
    expect(EQUIVALENT_AXE_RULES[POSITIVE]).toEqual(["tabindex"]);
    expect(EQUIVALENT_AXE_RULES[ROLE]).toEqual([]);
  });
});

describe("analyze: dedupe key (ruleId, stampedId)", () => {
  it("returns one finding for two identical axe nodes", async () => {
    const { stampedHtml, doc } = parsedPage(CLEAN_BODY);
    const result = expectSuccess(
      await analyze(doc, stampedHtml, 800, { runAxe: resolving([raw("label", "5"), raw("label", "5")]) }),
    );
    expect(pairs(result.findings)).toEqual([["label", "5"]]);
  });

  it("returns two findings for the same rule on two elements", async () => {
    const { stampedHtml, doc } = parsedPage(CLEAN_BODY);
    const result = expectSuccess(
      await analyze(doc, stampedHtml, 800, { runAxe: resolving([raw("label", "5"), raw("label", "6")]) }),
    );
    expect(pairs(result.findings)).toEqual([
      ["label", "5"],
      ["label", "6"],
    ]);
  });

  it("returns two findings for two rules on one element", async () => {
    const { stampedHtml, doc } = parsedPage(CLEAN_BODY);
    const result = expectSuccess(
      await analyze(doc, stampedHtml, 800, { runAxe: resolving([raw("label", "5"), raw("image-alt", "5")]) }),
    );
    expect(pairs(result.findings)).toEqual([
      ["image-alt", "5"],
      ["label", "5"],
    ]);
  });

  it("dedupeFindings is idempotent and the first occurrence wins", () => {
    const [a, b] = mapAxeResultToFindings([raw("label", "5"), { ...raw("label", "5"), help: "second" }]);
    const once = dedupeFindings([a, b]);
    expect(once).toEqual([a]);
    expect(dedupeFindings(once)).toEqual(once);
  });
});

describe("finding id identity", () => {
  it("is the same function from analyze.ts and findingId.ts", () => {
    expect(deriveFromAnalyze).toBe(deriveFromFile);
    expect(deriveFromFile("tabindex", "12")).toBe("tabindex::12");
  });

  it("gives the same id from the axe mapping, both check groups and analyze output", async () => {
    const { stampedHtml, doc } = parsedPage(BODY);
    const keyboard = runKeyboardChecks(doc);
    const dark = runDarkPatternChecks(doc);
    expect(keyboard.length).toBeGreaterThan(0);
    expect(dark.length).toBeGreaterThan(0);

    const axeNode = raw("image-alt", "42");
    const [mapped] = mapAxeResultToFindings([axeNode]);
    expect(mapped.finding.id).toBe(deriveFromFile("image-alt", "42"));

    const result = expectSuccess(await analyze(doc, stampedHtml, 800, { runAxe: resolving([axeNode]) }));
    const outputById = new Map(result.findings.map((l) => [l.finding.id, l]));

    for (const l of [mapped, ...keyboard, ...dark]) {
      const expectedId = deriveFromAnalyze(l.finding.ruleId, l.stampedId);
      expect(l.finding.id).toBe(expectedId);
      expect(deriveFromFile(l.finding.ruleId, l.stampedId)).toBe(expectedId);
      expect(outputById.get(expectedId)?.finding.ruleId).toBe(l.finding.ruleId);
      expect(outputById.get(expectedId)?.stampedId).toBe(l.stampedId);
    }
  });

  /** Removes block and line comments so the scan sees code and strings only. */
  function stripComments(source: string): string {
    return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'\\])\/\/.*$/gm, "$1");
  }

  it.each([
    ["axeAdapter.ts", axeAdapterSource],
    ["keyboardChecks.ts", keyboardSource],
    ["darkPatternChecks.ts", darkPatternSource],
  ])("%s does not build ids with its own `::` template literal", (_name, source) => {
    const code = stripComments(source);
    expect(code).toContain("deriveFindingId");
    expect(code).not.toMatch(/`[^`]*::[^`]*`/);
    expect(code).not.toMatch(/["'][^"'\n]*::[^"'\n]*["']/);
  });
});

describe("analyze: failing audit frame", () => {
  const CAUSES: AuditErrorCause[] = ["timeout", "axe-error", "frame-error", "malformed-message", "frame-load"];

  it.each(CAUSES)("cause %s: resolves to an error with the check findings only", async (cause) => {
    const { stampedHtml, doc } = parsedPage(BODY);
    const failure = new AuditFrameError(cause);
    const promise = analyze(doc, stampedHtml, 800, { runAxe: rejecting(failure) });
    const result = expectError(await promise);

    expect(result.error.cause).toBe(cause);
    expect(result.error.message).toBe(failure.message);
    expect(result.error.stage).toBe(failure.stage);

    expect(pairs(result.partialFindings)).toEqual(expectedCheckPairs(doc));
    for (const l of result.partialFindings) {
      expect(l.finding.ruleId.startsWith("phantom-")).toBe(true);
      expect(l.finding.id).toBe(`${l.finding.ruleId}::${l.stampedId}`);
    }
    // Deduped and ordered: running both steps again changes nothing.
    expect(orderFindings(dedupeFindings(result.partialFindings))).toEqual(result.partialFindings);

    expect("findings" in result).toBe(false);
    expect(result.status).not.toBe("success");
  });

  it("axe-error: the message says the other checks still ran, and they did", async () => {
    const { stampedHtml, doc } = parsedPage(BODY);
    const result = expectError(
      await analyze(doc, stampedHtml, 800, { runAxe: rejecting(new AuditFrameError("axe-error", "TypeError: boom")) }),
    );
    expect(result.error.message).toContain("The other checks still ran.");
    expect(result.partialFindings.length).toBeGreaterThan(0);
  });

  it("keeps stage frame-load for a frame-load failure", async () => {
    const { stampedHtml, doc } = parsedPage(BODY);
    const result = expectError(
      await analyze(doc, stampedHtml, 800, { runAxe: rejecting(new AuditFrameError("frame-load", undefined, "frame-load")) }),
    );
    expect(result.error.stage).toBe("frame-load");
  });
});

describe("analyze: other failure shapes never reject", () => {
  const GENERIC_MESSAGE = new AuditFrameError("frame-error").message;

  const cases: [string, RunAxe][] = [
    [
      "throws synchronously",
      () => {
        throw new Error("sync boom");
      },
    ],
    ["rejects with a plain string", rejecting("just a string")],
    ["rejects with undefined", rejecting(undefined)],
    ["rejects with an Error that has no cause", rejecting(new Error("plain error with secret detail"))],
  ];

  it.each(cases)("%s", async (_name, runAxe) => {
    const { stampedHtml, doc } = parsedPage(BODY);
    const result = expectError(await analyze(doc, stampedHtml, 800, { runAxe }));
    expect(result.error.cause).toBe("frame-error");
    expect(result.error.message).toBe(GENERIC_MESSAGE);
    expect(result.error.message).not.toContain("secret detail");
    expect(pairs(result.partialFindings)).toEqual(expectedCheckPairs(doc));
    expect(result.partialFindings.every((l) => l.finding.ruleId.startsWith("phantom-"))).toBe(true);
  });

  // Documented behavior: a resolved value that is not an array makes the axe mapping throw. analyze catches that and
  // reports the generic recoverable `frame-error`, so garbage never becomes a success with zero axe findings.
  const garbage: [string, unknown][] = [
    ["a string", "garbage"],
    ["an object", { nodes: [] }],
    ["null", null],
    ["undefined", undefined],
    ["an array of null", [null]],
  ];

  it.each(garbage)("resolving with %s gives an error result with partial findings", async (_name, value) => {
    const { stampedHtml, doc } = parsedPage(BODY);
    const runAxe = (() => Promise.resolve(value)) as unknown as RunAxe;
    const result = expectError(await analyze(doc, stampedHtml, 800, { runAxe }));
    expect(result.error.cause).toBe("frame-error");
    expect(result.error.message).toBe(GENERIC_MESSAGE);
    expect(pairs(result.partialFindings)).toEqual(expectedCheckPairs(doc));
    expect("findings" in result).toBe(false);
  });
});

describe("analyze: a check group failing", () => {
  const original = Document.prototype.querySelectorAll;

  /** Makes `Document.prototype.querySelectorAll` throw when `shouldThrow` returns true. */
  function breakQueries(shouldThrow: (selector: string, callIndex: number) => boolean): void {
    let calls = 0;
    vi.spyOn(Document.prototype, "querySelectorAll").mockImplementation(function (this: Document, selector: string) {
      const index = calls++;
      if (shouldThrow(selector, index)) throw new Error("query failed");
      return original.call(this, selector);
    } as unknown as typeof Document.prototype.querySelectorAll);
  }

  it("keyboard checks throw: error result, stage keyboard, dark-pattern findings kept, no axe findings", async () => {
    const { stampedHtml, doc } = parsedPage(BODY);
    const expectedDark = expectedCheckPairs(doc).filter(([rule]) => [OPTIN, SHAMING, URGENCY].includes(rule));
    breakQueries((_s, index) => index === 0);

    const result = expectError(await analyze(doc, stampedHtml, 800, { runAxe: resolving([raw("image-alt", "3")]) }));

    expect(result.error.stage).toBe("keyboard");
    expect(result.error.cause).toBe("frame-error");
    expect(result.error.message).toBe(
      "The keyboard checks could not finish on this HTML. Results may be incomplete. Try again.",
    );
    expect(pairs(result.partialFindings)).toEqual(expectedDark);
    expect(result.partialFindings.some((l) => l.finding.ruleId === "image-alt")).toBe(false);
  });

  it("dark-pattern checks throw: error result, stage dark-pattern, keyboard findings kept", async () => {
    const { stampedHtml, doc } = parsedPage(BODY);
    const expectedKeyboard = expectedCheckPairs(doc).filter(([rule]) => [POSITIVE, ROLE].includes(rule));
    breakQueries((selector) => selector === "label");

    const result = expectError(await analyze(doc, stampedHtml, 800, { runAxe: resolving([raw("image-alt", "3")]) }));

    expect(result.error.stage).toBe("dark-pattern");
    expect(result.error.cause).toBe("frame-error");
    expect(result.error.message).toBe(
      "The dark-pattern checks could not finish on this HTML. Results may be incomplete. Try again.",
    );
    expect(pairs(result.partialFindings)).toEqual(expectedKeyboard);
    expect(result.partialFindings.some((l) => l.finding.ruleId === "image-alt")).toBe(false);
  });

  it("both groups throw (document-like object): error result with no partial findings", async () => {
    const { stampedHtml } = parsedPage(BODY);
    const broken = {} as unknown as Document;
    const result = expectError(await analyze(broken, stampedHtml, 800, { runAxe: resolving([raw("image-alt", "3")]) }));

    expect(result.error.stage).toBe("keyboard");
    expect(result.error.cause).toBe("frame-error");
    expect(result.error.message).toBe(
      "The keyboard and dark-pattern checks could not finish on this HTML. Results may be incomplete. Try again.",
    );
    expect(result.partialFindings).toEqual([]);
    expect("findings" in result).toBe(false);
  });

  it("both groups throw and axe fails too: the message also names the axe failure", async () => {
    const { stampedHtml } = parsedPage(BODY);
    const broken = {} as unknown as Document;
    const result = expectError(await analyze(broken, stampedHtml, 800, { runAxe: rejecting(new AuditFrameError("timeout")) }));

    expect(result.error.message).toBe(
      "The keyboard and dark-pattern checks could not finish on this HTML. The accessibility scan (axe) also failed. Results may be incomplete. Try again.",
    );
    expect(result.partialFindings).toEqual([]);
  });

  it("the check-failure messages do not claim success", async () => {
    const { stampedHtml } = parsedPage(BODY);
    const broken = {} as unknown as Document;
    const result = expectError(await analyze(broken, stampedHtml, 800, { runAxe: resolving([]) }));
    expect(result.error.message).toMatch(/could not finish/);
    expect(result.error.message).toMatch(/incomplete/i);
    expect(result.error.message).not.toMatch(/success|succeeded|no issues|no findings|accessible|passed/i);
  });
});

describe("analyze: no findings", () => {
  it("returns success with an empty list for a page without issues and an empty axe result", async () => {
    const { stampedHtml, doc } = parsedPage(CLEAN_BODY);
    expect(await analyze(doc, stampedHtml, 800, { runAxe: resolving([]) })).toEqual({ status: "success", findings: [] });
  });
});

describe("analyze: determinism and purity", () => {
  it("gives deep-equal results for the same inputs and mutates nothing", async () => {
    const { stampedHtml, doc } = parsedPage(BODY);
    const nodes = Object.freeze([
      Object.freeze(raw("label", "10")),
      Object.freeze(raw("tabindex", stampOf(doc, "pos"))),
      Object.freeze(raw("label", "10")),
      Object.freeze(raw("image-alt", "2", null)),
    ]) as unknown as RawAxeNodeResult[];
    const before = doc.documentElement.outerHTML;

    const first = await analyze(doc, stampedHtml, 800, { runAxe: resolving(nodes) });
    const second = await analyze(doc, stampedHtml, 800, { runAxe: resolving(nodes) });

    expectSuccess(first);
    expect(second).toEqual(first);
    expect(doc.documentElement.outerHTML).toBe(before);
    expect(nodes).toHaveLength(4);
    expect(nodes[0]).toEqual(raw("label", "10"));
  });

  it("gives deep-equal error results for the same failing inputs", async () => {
    const { stampedHtml, doc } = parsedPage(BODY);
    const run = (): Promise<AuditResult> => analyze(doc, stampedHtml, 800, { runAxe: rejecting(new AuditFrameError("timeout")) });
    expect(await run()).toEqual(await run());
  });
});

describe("analyze: order edge cases", () => {
  it("sorts an empty or non-numeric stampedId last and keeps the finding", async () => {
    const { stampedHtml, doc } = parsedPage(CLEAN_BODY);
    const result = expectSuccess(
      await analyze(doc, stampedHtml, 800, {
        runAxe: resolving([raw("label", "abc"), raw("label", ""), raw("label", "100"), raw("label", "3")]),
      }),
    );
    expect(result.findings.map((l) => l.stampedId)).toEqual(["3", "100", "", "abc"]);
    expect(result.findings.map((l) => l.finding.id)).toEqual(["label::3", "label::100", "label::", "label::abc"]);
  });
});

describe("analyze: injected runner", () => {
  it("never calls the real audit frame and appends no iframe when options.runAxe is given", async () => {
    const { stampedHtml, doc } = parsedPage(BODY);
    const iframesBefore = document.querySelectorAll("iframe").length;
    const appendSpy = vi.spyOn(document.body, "appendChild");
    const createSpy = vi.spyOn(document, "createElement");

    await analyze(doc, stampedHtml, 800, { runAxe: resolving([]) });
    await analyze(doc, stampedHtml, 800, { runAxe: rejecting(new AuditFrameError("timeout")) });

    expect(appendSpy).not.toHaveBeenCalled();
    expect(createSpy.mock.calls.some(([tag]) => String(tag).toLowerCase() === "iframe")).toBe(false);
    expect(document.querySelectorAll("iframe").length).toBe(iframesBefore);
  });
});
