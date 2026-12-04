// jsdom does not run the audit frame's scripts and does not implement named-property clobbering, so these are
// regression and protocol tests only, not proof that axe runs on clobbering input; proof comes from the headless
// Chrome/Edge check (task 7 browser check / task 20).
//
// Behavior pinned down here (Req 2.21, 2.22, 2.23, 3.6, 3.7):
// - The listener ignores, before validation, every message whose source is not the frame's contentWindow or whose
//   `nonce` is not this scan's nonce. That includes non-object data (null, string, number), which has no nonce.
// - A message from the right source with the right nonce is the one accepted message. If it fails the schema the
//   scan rejects with `malformed-message`. Later messages are ignored because the listener is removed.
// - `bad-nonce` is therefore only returned by `validateAuditMessage`; `runAxeInAuditFrame` never rejects with it.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AuditFrameError,
  KEYBOARD_FOCUS_RULE_IDS,
  buildAuditSrcdoc,
  runAxeInAuditFrame,
  validateAuditMessage,
} from "../src/engine/axeAdapter";
import { prepareDocument } from "../src/engine/sanitize";
import type { AuditErrorCause, RawAxeNodeResult } from "../src/engine/types";

const NONCE = "test-nonce-123";
const FAKE_AXE = "window.axe={run:function(){return new Promise(function(){});}};";
const PAGE = `<html><head></head><body><main id="m"><img src="data:image/gif;base64,R0lGOD" alt=""><button id="b">Go</button></main></body></html>`;
const ALLOWED_CAUSES: readonly AuditErrorCause[] = [
  "timeout",
  "bad-source",
  "bad-nonce",
  "malformed-message",
  "axe-error",
  "frame-error",
  "frame-load",
  "sanitize",
];

function node(stampedId: string, ruleId = "image-alt"): RawAxeNodeResult {
  return {
    stampedId,
    ruleId,
    impact: "serious",
    help: "Images must have alternate text",
    target: ["img"],
    failureSummary: "Fix any of the following: no alt",
    htmlSnippet: "<img>",
  };
}

const resultMessage = (nodes: unknown, nonce = NONCE) => ({ kind: "axe-result", nonce, nodes });

interface Scan {
  promise: Promise<RawAxeNodeResult[]>;
  frame: HTMLIFrameElement;
  /** Dispatches a message event on window as if sent from `source` (default: the audit frame). */
  send: (data: unknown, source?: Window | null) => void;
}

function startScan(html = PAGE, timeoutMs = 2000): Scan {
  let frame: HTMLIFrameElement | undefined;
  const promise = runAxeInAuditFrame(html, 600, {
    timeoutMs,
    nonce: NONCE,
    axeSource: FAKE_AXE,
    onFrame: (f) => {
      frame = f;
    },
  });
  if (frame === undefined) throw new Error("onFrame was not called");
  const created = frame;
  return {
    promise,
    frame: created,
    send: (data, source) =>
      window.dispatchEvent(
        new MessageEvent("message", { data, source: source === undefined ? created.contentWindow : source }),
      ),
  };
}

async function rejection(promise: Promise<unknown>): Promise<AuditFrameError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(AuditFrameError);
    return error as AuditFrameError;
  }
  throw new Error("Expected the scan to reject, but it resolved.");
}

interface CallSpy {
  mock: { calls: unknown[][] };
}

function expectCleanedUp(addSpy: CallSpy, removeSpy: CallSpy): void {
  expect(document.querySelectorAll("iframe").length).toBe(0);
  const added = addSpy.mock.calls.filter((c) => c[0] === "message");
  const removed = removeSpy.mock.calls.filter((c) => c[0] === "message");
  expect(added.length).toBe(1);
  expect(removed.some((c) => c[1] === added[0][1])).toBe(true);
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

function spies() {
  return {
    add: vi.spyOn(window, "addEventListener"),
    remove: vi.spyOn(window, "removeEventListener"),
  };
}

describe("runAxeInAuditFrame: accepted messages", () => {
  it("resolves with the nodes of a valid axe-result and cleans up the frame and listener", async () => {
    const { add, remove } = spies();
    const scan = startScan();
    expect(document.querySelectorAll("iframe").length).toBe(1);
    const nodes = [node("pd-1"), node("pd-2", "tabindex")];
    scan.send(resultMessage(nodes));
    await expect(scan.promise).resolves.toEqual(nodes);
    expectCleanedUp(add, remove);
  });

  it("ignores a second valid result after the first", async () => {
    const scan = startScan();
    const first = [node("pd-1")];
    scan.send(resultMessage(first));
    scan.send(resultMessage([node("pd-9")]));
    await expect(scan.promise).resolves.toEqual(first);
  });

  it("ignores a later axe-error after a result (the scan stays a success)", async () => {
    const scan = startScan();
    scan.send(resultMessage([node("pd-1")]));
    scan.send({ kind: "axe-error", nonce: NONCE, name: "Error", message: "late" });
    await expect(scan.promise).resolves.toHaveLength(1);
  });
});

describe("runAxeInAuditFrame: ignored messages", () => {
  it("ignores a message from the wrong source (window itself, another frame) and still resolves on the real one", async () => {
    const other = document.createElement("iframe");
    document.body.appendChild(other);
    const scan = startScan();
    scan.send(resultMessage([node("evil")]), window);
    scan.send(resultMessage([node("evil2")]), other.contentWindow);
    scan.send(resultMessage([node("evil3")]), null);
    const good = [node("pd-1")];
    scan.send(resultMessage(good));
    await expect(scan.promise).resolves.toEqual(good);
  });

  it("ends with timeout when only wrong-source messages arrive", async () => {
    const scan = startScan(PAGE, 60);
    scan.send(resultMessage([node("evil")]), window);
    const error = await rejection(scan.promise);
    expect(error.cause).toBe("timeout");
  });

  it("ignores a wrong nonce from the right source and ends with timeout", async () => {
    const scan = startScan(PAGE, 60);
    scan.send(resultMessage([node("evil")], "other-nonce"));
    scan.send({ kind: "axe-error", nonce: "other-nonce", name: "E", message: "m" });
    const error = await rejection(scan.promise);
    expect(error.cause).toBe("timeout");
  });

  it("ignores non-object data (null, string, number, array) from the right source, since it has no nonce", async () => {
    const scan = startScan(PAGE, 60);
    for (const data of [null, "axe-result", 42, undefined, [resultMessage([])]]) scan.send(data);
    const error = await rejection(scan.promise);
    expect(error.cause).toBe("timeout");
  });
});

describe("runAxeInAuditFrame: rejections", () => {
  it("rejects with malformed-message when violations/nodes is not an array", async () => {
    const scan = startScan();
    scan.send({ kind: "axe-result", nonce: NONCE, violations: [] });
    expect((await rejection(scan.promise)).cause).toBe("malformed-message");
  });

  it("rejects with malformed-message when a node is missing stampedId", async () => {
    const scan = startScan();
    const { stampedId: _omit, ...bad } = node("x");
    scan.send(resultMessage([bad]));
    expect((await rejection(scan.promise)).cause).toBe("malformed-message");
  });

  it("rejects with malformed-message for an unknown kind with the right nonce", async () => {
    const scan = startScan();
    scan.send({ kind: "mystery", nonce: NONCE });
    expect((await rejection(scan.promise)).cause).toBe("malformed-message");
  });

  it("rejects with timeout when no message arrives", async () => {
    const started = Date.now();
    const error = await rejection(startScan(PAGE, 50).promise);
    expect(error.cause).toBe("timeout");
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it("rejects an axe-error message with cause axe-error and never resolves", async () => {
    const scan = startScan();
    scan.send({ kind: "axe-error", nonce: NONCE, name: "TypeError", message: "boom" });
    const error = await rejection(scan.promise);
    expect(error.cause).toBe("axe-error");
    expect(error.message).toContain("boom");
  });

  it("rejects a frame-error message with cause frame-error", async () => {
    const scan = startScan();
    scan.send({ kind: "frame-error", nonce: NONCE, message: "Script error." });
    expect((await rejection(scan.promise)).cause).toBe("frame-error");
  });

  it("every rejection is an AuditFrameError with a plain message, an allowed cause and a plain AuditError shape", async () => {
    const cases: Array<(s: Scan) => void> = [
      (s) => s.send({ kind: "axe-result", nonce: NONCE, nodes: "no" }),
      (s) => s.send({ kind: "axe-error", nonce: NONCE, name: "E", message: "m" }),
      (s) => s.send({ kind: "frame-error", nonce: NONCE, message: "m" }),
      () => undefined, // timeout
    ];
    for (const act of cases) {
      const scan = startScan(PAGE, 40);
      act(scan);
      const error = await rejection(scan.promise);
      expect(error).toBeInstanceOf(Error);
      expect(error.message.trim().length).toBeGreaterThan(0);
      expect(ALLOWED_CAUSES).toContain(error.cause);
      const plain = error.toAuditError();
      expect(plain).toEqual({ stage: error.stage, cause: error.cause, message: error.message });
      expect(plain).not.toBeInstanceOf(Error);
    }
  });
});

describe("runAxeInAuditFrame: cleanup after every outcome", () => {
  const outcomes: Array<[string, (s: Scan) => void, number]> = [
    ["success", (s) => s.send(resultMessage([node("pd-1")])), 2000],
    ["axe-error", (s) => s.send({ kind: "axe-error", nonce: NONCE, name: "E", message: "m" }), 2000],
    ["frame-error", (s) => s.send({ kind: "frame-error", nonce: NONCE, message: "m" }), 2000],
    ["timeout", () => undefined, 40],
  ];
  for (const [name, act, timeoutMs] of outcomes) {
    it(`removes the frame and the message listener after ${name}`, async () => {
      const { add, remove } = spies();
      const scan = startScan(PAGE, timeoutMs);
      act(scan);
      await scan.promise.catch(() => undefined);
      expectCleanedUp(add, remove);
      // A late event changes nothing and the frame is not re-added.
      scan.send(resultMessage([node("late")]));
      expect(document.querySelectorAll("iframe").length).toBe(0);
    });
  }

  it("removes the frame from a custom container too", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const promise = runAxeInAuditFrame(PAGE, 600, { timeoutMs: 30, nonce: NONCE, axeSource: FAKE_AXE, container });
    expect(container.querySelectorAll("iframe").length).toBe(1);
    await rejection(promise);
    expect(container.querySelectorAll("iframe").length).toBe(0);
  });
});

describe("validateAuditMessage", () => {
  it("returns a valid message", () => {
    const msg = resultMessage([node("pd-1")]);
    expect(validateAuditMessage(msg, NONCE)).toEqual(msg);
    const err = { kind: "axe-error", nonce: NONCE, name: "E", message: "m" };
    expect(validateAuditMessage(err, NONCE)).toEqual(err);
    const fe = { kind: "frame-error", nonce: NONCE, message: "m" };
    expect(validateAuditMessage(fe, NONCE)).toEqual(fe);
  });

  it("returns bad-nonce for a well-formed object with another nonce", () => {
    expect(validateAuditMessage(resultMessage([], "nope"), NONCE)).toBe("bad-nonce");
  });

  it("returns malformed-message for non-objects, arrays, null and missing fields", () => {
    for (const data of [null, undefined, "x", 7, true, [], [1], {}, { nonce: NONCE }, { kind: "axe-result" }]) {
      expect(validateAuditMessage(data, NONCE)).toBe("malformed-message");
    }
    expect(validateAuditMessage({ kind: "axe-error", nonce: NONCE, name: "E" }, NONCE)).toBe("malformed-message");
    expect(validateAuditMessage({ kind: "frame-error", nonce: NONCE }, NONCE)).toBe("malformed-message");
    expect(validateAuditMessage({ kind: "axe-result", nonce: NONCE, nodes: [{ ...node("a"), impact: "huge" }] }, NONCE)).toBe(
      "malformed-message",
    );
    expect(validateAuditMessage({ kind: "axe-result", nonce: NONCE, nodes: [{ ...node("a"), target: [1] }] }, NONCE)).toBe(
      "malformed-message",
    );
  });

  it("never throws for hostile inputs", () => {
    const cyclic: Record<string, unknown> = { kind: "axe-result", nonce: NONCE };
    cyclic.nodes = [cyclic];
    const throwingGetter = {
      get kind(): string {
        throw new Error("getter");
      },
      nonce: NONCE,
    };
    const throwingProxy = new Proxy(
      {},
      {
        get() {
          throw new Error("proxy get");
        },
        has() {
          throw new Error("proxy has");
        },
        getPrototypeOf() {
          throw new Error("proxy proto");
        },
      },
    );
    let deep: Record<string, unknown> = {};
    for (let i = 0; i < 50_000; i++) deep = { next: deep };
    const huge = { kind: "axe-result", nonce: NONCE, nodes: [], deep };
    for (const data of [cyclic, throwingGetter, throwingProxy, huge]) {
      expect(() => validateAuditMessage(data, NONCE)).not.toThrow();
    }
    expect(validateAuditMessage(cyclic, NONCE)).toBe("malformed-message");
    expect(validateAuditMessage(throwingGetter, NONCE)).toBe("malformed-message");
    expect(validateAuditMessage(throwingProxy, NONCE)).toBe("malformed-message");
  });
});

describe("AuditFrameError", () => {
  it("appends detail to the plain message and keeps the stage", () => {
    const e = new AuditFrameError("frame-load", "x", "frame-load");
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe("AuditFrameError");
    expect(e.message).toContain("(x)");
    expect(e.toAuditError().stage).toBe("frame-load");
  });
});

describe("KEYBOARD_FOCUS_RULE_IDS", () => {
  it("contains the six keyboard and focus rules", () => {
    for (const id of [
      "tabindex",
      "focus-order-semantics",
      "scrollable-region-focusable",
      "nested-interactive",
      "frame-focusable-content",
      "accesskeys",
    ]) {
      expect(KEYBOARD_FOCUS_RULE_IDS.has(id)).toBe(true);
    }
    expect(KEYBOARD_FOCUS_RULE_IDS.size).toBe(6);
  });
});

describe("clobbering input (regression and protocol only)", () => {
  const CLOBBER =
    '<img name="querySelectorAll"><div id="getComputedStyle">x</div><form id="f"><input name="getAttribute">' +
    '<input name="hasAttribute"><input name="querySelectorAll"><input name="matches"><input name="children">' +
    '<input name="attributes"><input type="checkbox" checked name="optin"></form><button></button>';
  const stamped = prepareDocument(`<html><head><title>t</title></head><body>${CLOBBER}</body></html>`);

  const parse = (html: string) => new DOMParser().parseFromString(html, "text/html");
  const ids = (doc: Document) => Array.from(doc.querySelectorAll("[data-pd-id]"), (e) => e.getAttribute("data-pd-id"));

  it("prepareDocument keeps the form, its controls, the ids and stamps every element", () => {
    const doc = parse(stamped);
    expect(doc.querySelector("form#f")).not.toBeNull();
    expect(doc.querySelectorAll("form#f input").length).toBe(7);
    expect(doc.querySelector("div#getComputedStyle")).not.toBeNull();
    expect(doc.querySelector("input[type=checkbox][checked][name=optin]")).not.toBeNull();
    expect(doc.querySelectorAll("button").length).toBe(1);
    expect(ids(doc).length).toBeGreaterThan(10);
  });

  it("buildAuditSrcdoc does not throw, keeps forms, controls, ids and data-pd-id, and puts the CSP meta first in head", () => {
    let srcdoc = "";
    expect(() => {
      srcdoc = buildAuditSrcdoc(stamped, NONCE, FAKE_AXE);
    }).not.toThrow();
    const before = parse(stamped);
    const after = parse(srcdoc);
    expect(ids(after)).toEqual(ids(before));
    expect(Array.from(after.querySelectorAll("[id]"), (e) => e.id)).toEqual(
      Array.from(before.querySelectorAll("[id]"), (e) => e.id),
    );
    expect(after.querySelectorAll("form input").length).toBe(before.querySelectorAll("form input").length);
    expect(after.querySelectorAll("button").length).toBe(1);
    const first = after.head.firstElementChild;
    expect(first?.tagName).toBe("META");
    expect(first?.getAttribute("http-equiv")).toBe("Content-Security-Policy");
    expect(after.querySelectorAll("script").length).toBe(3);
  });

  it("times out (never hangs, never resolves) with no frame messages and removes the frame", async () => {
    const error = await rejection(startScan(stamped, 50).promise);
    expect(error.cause).toBe("timeout");
    expect(document.querySelectorAll("iframe").length).toBe(0);
  });

  it("resolves a simulated valid result with real stampedIds from this input", async () => {
    const scan = startScan(stamped);
    const target = parse(stamped).querySelector("button");
    const stampedId = target?.getAttribute("data-pd-id") ?? "";
    expect(stampedId).not.toBe("");
    scan.send(resultMessage([node(stampedId, "button-name")]));
    const nodes = await scan.promise;
    expect(nodes.map((n) => n.stampedId)).toEqual([stampedId]);
    expect(document.querySelectorAll("iframe").length).toBe(0);
  });
});

describe("AuditFrameError messages", () => {
  it("axe-error says the axe scan failed, that the other checks still ran, and does not say Try again", () => {
    const message = new AuditFrameError("axe-error").message;
    expect(message).toContain("The accessibility scan (axe) failed on this HTML.");
    expect(message).toContain("The other checks still ran.");
    expect(message).toContain("Retrying will probably give the same result.");
    expect(message).toContain("Simplifying the markup may help");
    expect(message).toContain("getAttribute");
    expect(message.toLowerCase()).not.toContain("try again");
  });

  it("axe-error keeps the detail in parentheses and toAuditError carries the same message", () => {
    const error = new AuditFrameError("axe-error", "TypeError: e.getAttribute is not a function");
    expect(error.message.endsWith("(TypeError: e.getAttribute is not a function)")).toBe(true);
    expect(error.toAuditError().message).toBe(error.message);
    expect(error.toAuditError().cause).toBe("axe-error");
  });

  it("the other causes keep their exact messages, which still say Try again", () => {
    const expected: Record<Exclude<AuditErrorCause, "axe-error">, string> = {
      timeout: "The audit did not finish in time, so no results are shown. Try again.",
      "bad-source": "The audit could not complete because a message came from an unexpected source. Try again.",
      "bad-nonce": "The audit could not complete because a message failed its security check. Try again.",
      "malformed-message": "The audit could not complete because it returned an unreadable result. Try again.",
      "frame-error": "The audit could not complete because its hidden page reported a script error. Try again.",
      "frame-load": "The audit could not complete because its hidden page failed to load. Try again.",
      sanitize: "The audit could not complete because the HTML could not be prepared. Try again.",
    };
    for (const [cause, message] of Object.entries(expected)) {
      expect(new AuditFrameError(cause as AuditErrorCause).message).toBe(message);
    }
  });
});