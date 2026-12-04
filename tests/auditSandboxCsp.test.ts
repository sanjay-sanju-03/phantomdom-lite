/**
 * Unit tests for the Audit_Frame sandbox and CSP strings (task 7.8).
 * Validates: Requirements 2.10, 2.15, 2.16, 2.17, 12.9. Also covers the visible preview constants SANDBOX_VALUE and
 * PREVIEW_CSP from src/ui/previewDocument.ts (task 15.3).
 *
 * IMPORTANT: jsdom does not execute the srcdoc scripts of an iframe. These tests therefore check strings and
 * document structure only (parsed with DOMParser). They do not prove that axe runs, or that the CSP is enforced,
 * in a real browser.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AUDIT_FRAME_HEIGHT_PX,
  AUDIT_SANDBOX,
  REAL_AXE_SOURCE,
  auditFrameStyle,
  buildAuditSrcdoc,
  generateNonce,
  runAxeInAuditFrame,
} from "../src/engine/axeAdapter";
import { PREVIEW_CSP, SANDBOX_VALUE } from "../src/ui/previewDocument";

const NONCE = "dGhpcy1pcy1hLWd1ZXNzZWQtbm9uY2U9PQ==";
const FAKE_AXE = "var axe={run:function(){}};";

const STAMPED =
  `<!DOCTYPE html><html data-pd-id="1"><head data-pd-id="2"><title data-pd-id="3">t</title></head>` +
  `<body data-pd-id="4" class="x"><h1 data-pd-id="5" id="top">Hi</h1>` +
  `<form data-pd-id="6" id="f"><input data-pd-id="7" name="getAttribute" type="text"></form>` +
  `<img data-pd-id="8" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt=""></body></html>`;

const FORBIDDEN_SANDBOX_TOKENS = [
  "allow-same-origin",
  "allow-forms",
  "allow-popups",
  "allow-top-navigation",
  "allow-modals",
  "allow-downloads",
  "allow-top-navigation-by-user-activation",
];

function parse(html: string): Document {
  return new DOMParser().parseFromString(html, "text/html");
}

function build(input = STAMPED, nonce = NONCE, axe = FAKE_AXE): Document {
  return parse(buildAuditSrcdoc(input, nonce, axe));
}

function scriptsOf(doc: Document): HTMLScriptElement[] {
  return Array.from(doc.querySelectorAll("script"));
}

function cspOf(doc: Document): string {
  return doc.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute("content") ?? "";
}

function directive(csp: string, name: string): string[] {
  const part = csp
    .split(";")
    .map((p) => p.trim())
    .find((p) => p === name || p.startsWith(`${name} `));
  return part === undefined ? [] : part.split(/\s+/).slice(1);
}

function captureFrame(width = 640): Promise<{ frame: HTMLIFrameElement; attrs: Record<string, string | null> }> {
  let frame: HTMLIFrameElement | undefined;
  let attrs: Record<string, string | null> = {};
  return runAxeInAuditFrame(STAMPED, width, {
    timeoutMs: 20,
    nonce: NONCE,
    axeSource: FAKE_AXE,
    onFrame: (f) => {
      frame = f;
      attrs = {
        sandbox: f.getAttribute("sandbox"),
        style: f.getAttribute("style"),
        title: f.getAttribute("title"),
        ariaHidden: f.getAttribute("aria-hidden"),
        tabindex: f.getAttribute("tabindex"),
      };
    },
  }).then(
    () => {
      throw new Error("expected the scan to time out in jsdom");
    },
    (error: unknown) => {
      expect((error as { cause?: string }).cause).toBe("timeout");
      if (frame === undefined) throw new Error("onFrame was not called");
      return { frame, attrs };
    },
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("sandbox (Req 2.15)", () => {
  it("AUDIT_SANDBOX is exactly allow-scripts with one token and no other permission", () => {
    expect(AUDIT_SANDBOX).toBe("allow-scripts");
    expect(AUDIT_SANDBOX.split(/\s+/).filter(Boolean)).toEqual(["allow-scripts"]);
    for (const token of FORBIDDEN_SANDBOX_TOKENS) {
      expect(AUDIT_SANDBOX.split(/\s+/)).not.toContain(token);
      expect(AUDIT_SANDBOX).not.toContain(token);
    }
  });

  it("the frame created by runAxeInAuditFrame carries exactly AUDIT_SANDBOX", async () => {
    const { attrs, frame } = await captureFrame();
    expect(attrs.sandbox).toBe(AUDIT_SANDBOX);
    expect(attrs.sandbox).not.toContain("allow-same-origin");
    expect(frame.getAttribute("sandbox")?.split(/\s+/)).toEqual(["allow-scripts"]);
  });

  it("no exported sandbox string combines allow-scripts with allow-same-origin", () => {
    const exported = [AUDIT_SANDBOX];
    for (const value of exported) {
      const tokens = value.split(/\s+/);
      expect(tokens.includes("allow-scripts") && tokens.includes("allow-same-origin")).toBe(false);
    }
  });

  it("SANDBOX_VALUE (preview) is exactly allow-same-origin with one token and no other permission", () => {
    expect(SANDBOX_VALUE).toBe("allow-same-origin");
    expect(SANDBOX_VALUE.split(/\s+/).filter(Boolean)).toEqual(["allow-same-origin"]);
    for (const token of ["allow-scripts", "allow-forms", "allow-popups", "allow-top-navigation", "allow-modals", "allow-downloads"]) {
      expect(SANDBOX_VALUE.split(/\s+/)).not.toContain(token);
      expect(SANDBOX_VALUE).not.toContain(token);
    }
  });

  it("neither exported sandbox constant pairs allow-scripts with allow-same-origin", () => {
    for (const value of [SANDBOX_VALUE, AUDIT_SANDBOX]) {
      const tokens = value.split(/\s+/);
      expect(tokens.includes("allow-scripts") && tokens.includes("allow-same-origin")).toBe(false);
    }
  });

  it("PREVIEW_CSP is exactly the expected policy and is the base of the audit frame CSP", () => {
    expect(PREVIEW_CSP).toBe("default-src 'none'; style-src 'unsafe-inline'; img-src data:;");
    expect(cspOf(build())).toBe(`${PREVIEW_CSP} script-src 'nonce-${NONCE}';`);
    expect(cspOf(build()).startsWith(PREVIEW_CSP)).toBe(true);
  });
});

describe("CSP meta (Req 2.17, 12.9)", () => {
  it("has exactly one CSP meta and it is the first child of head", () => {
    const doc = build();
    expect(doc.querySelectorAll('meta[http-equiv="Content-Security-Policy"]')).toHaveLength(1);
    const first = doc.head.firstElementChild;
    expect(first?.tagName).toBe("META");
    expect(first?.getAttribute("http-equiv")).toBe("Content-Security-Policy");
    expect(doc.head.firstChild).toBe(first);
  });

  it("contains the required directives with the exact nonce", () => {
    const csp = cspOf(build());
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("style-src 'unsafe-inline'");
    expect(csp).toContain("img-src data:");
    expect(directive(csp, "default-src")).toEqual(["'none'"]);
    expect(directive(csp, "style-src")).toEqual(["'unsafe-inline'"]);
    expect(directive(csp, "img-src")).toEqual(["data:"]);
    expect(directive(csp, "script-src")).toEqual([`'nonce-${NONCE}'`]);
  });

  it("allows no eval, inline scripts, network, self, hosts or wildcards", () => {
    const csp = cspOf(build());
    expect(csp).not.toContain("unsafe-eval");
    expect(directive(csp, "script-src")).not.toContain("'unsafe-inline'");
    expect(csp).not.toContain("connect-src");
    expect(csp).not.toContain("'self'");
    expect(csp).not.toMatch(/https?:/i);
    expect(csp).not.toContain("*");
  });

  it("uses the nonce passed in, not a fixed one", () => {
    const other = "AAAAAAAAAAAAAAAAAAAAAA==";
    const csp = cspOf(build(STAMPED, other));
    expect(directive(csp, "script-src")).toEqual([`'nonce-${other}'`]);
    expect(csp).not.toContain(NONCE);
  });
});

describe("script elements (Req 2.16, 2.17)", () => {
  it("has exactly three scripts with the exact nonce and no src", () => {
    const doc = build();
    const scripts = scriptsOf(doc);
    expect(scripts).toHaveLength(3);
    for (const script of scripts) {
      expect(script.getAttribute("nonce")).toBe(NONCE);
      expect(script.hasAttribute("src")).toBe(false);
    }
    expect(scripts[1]?.textContent).toBe(FAKE_AXE);
  });

  it("no other element carries a nonce attribute", () => {
    const doc = build();
    const others = Array.from(doc.querySelectorAll("[nonce]")).filter((el) => el.tagName !== "SCRIPT");
    expect(others).toHaveLength(0);
  });

  it("escapes closing script sequences and comment openers in the axe source", () => {
    const hostile = "var a=1;</script>MARKER_ONE;</SCRIPT>MARKER_TWO;<!--MARKER_THREE;</ScRiPt >MARKER_FOUR";
    const doc = build(STAMPED, NONCE, hostile);
    const scripts = scriptsOf(doc);
    expect(scripts).toHaveLength(3);
    const axeText = scripts[1]?.textContent ?? "";
    expect(axeText).toContain("<\\/script>MARKER_ONE");
    expect(axeText).toContain("MARKER_TWO");
    expect(axeText).toContain("<\\!--MARKER_THREE");
    expect(axeText).toContain("MARKER_FOUR");
    expect(axeText).not.toMatch(/<\/script/i);
    expect(axeText).not.toContain("<!--");
    // Nothing leaked out of the script into the document as markup.
    const visible = doc.body.cloneNode(true) as HTMLElement;
    visible.querySelectorAll("script").forEach((s) => s.remove());
    expect(visible.textContent).not.toContain("MARKER_");
    expect(doc.querySelectorAll("script")).toHaveLength(3);
  });

  it("escapes a closing script sequence in the nonce-carrying scripts as well", () => {
    const srcdoc = buildAuditSrcdoc(STAMPED, NONCE, "x</script>y");
    const closings = srcdoc.match(/<\/script>/gi) ?? [];
    expect(closings).toHaveLength(3);
  });
});

describe("hook and runner text (Req 12.9)", () => {
  const doc = build();
  const [hook, , runner] = scriptsOf(doc).map((s) => s.textContent ?? "");

  it("posts to parent with the * target origin", () => {
    expect(hook).toContain('parent.postMessage(');
    expect(hook).toContain('"*")');
    expect(runner).toContain('parent.postMessage(m,"*")');
  });

  it("uses no network, eval, dynamic code or storage", () => {
    for (const text of [hook, runner]) {
      expect(text).not.toContain("fetch");
      expect(text).not.toContain("XMLHttpRequest");
      expect(text).not.toContain("WebSocket");
      expect(text).not.toContain("eval(");
      expect(text).not.toContain("new Function");
      expect(text).not.toContain("localStorage");
    }
  });

  it("reads data-pd-id through Element.prototype.getAttribute.call, not node.getAttribute(", () => {
    expect(runner).toContain("Element.prototype.getAttribute");
    expect(runner).toMatch(/getAttr\.call\(n\.element,"data-pd-id"\)/);
    expect(runner).not.toContain(".getAttribute(");
  });
});

describe("auditFrameStyle (Req 2.10)", () => {
  it("is off-screen with the pixel width and never hidden", () => {
    const style = auditFrameStyle(640);
    expect(style).toContain("position:absolute");
    expect(style).toContain("left:-10000px");
    expect(style).toContain("width:640px");
    expect(style).toContain(`height:${AUDIT_FRAME_HEIGHT_PX}px`);
    expect(style).not.toMatch(/display\s*:\s*none/);
    expect(style).not.toMatch(/visibility\s*:\s*hidden/);
  });

  it.each([Number.NaN, 0, -5, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    "falls back to the default width 800 for %s",
    (bad) => {
      expect(auditFrameStyle(bad)).toContain("width:800px");
      expect(auditFrameStyle(bad)).toBe(auditFrameStyle(800));
    },
  );

  it("the frame created by runAxeInAuditFrame is styled, titled and hidden from assistive tech", async () => {
    const { attrs } = await captureFrame(640);
    expect(attrs.style).toBe(auditFrameStyle(640));
    expect(attrs.style).not.toMatch(/display\s*:\s*none|visibility\s*:\s*hidden/);
    expect(attrs.title).toBeTruthy();
    expect(attrs.ariaHidden).toBe("true");
    expect(attrs.tabindex).toBe("-1");
  });
});

describe("generateNonce (Req 2.16)", () => {
  it("is base64 of 16 bytes", () => {
    const nonce = generateNonce();
    expect(nonce).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(atob(nonce)).toHaveLength(16);
  });

  it("is unique across 1000 calls", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 1000; i++) seen.add(generateNonce());
    expect(seen.size).toBe(1000);
  });

  it("uses crypto.getRandomValues with a 16-length Uint8Array", () => {
    const spy = vi.spyOn(crypto, "getRandomValues");
    generateNonce();
    expect(spy).toHaveBeenCalledTimes(1);
    const arg = spy.mock.calls[0]?.[0];
    expect(arg).toBeInstanceOf(Uint8Array);
    expect((arg as Uint8Array).length).toBe(16);
  });
});

describe("real axe source (Req 2.15, 12.9)", () => {
  it("is a large string with no closing script or comment opener", () => {
    expect(typeof REAL_AXE_SOURCE).toBe("string");
    expect(REAL_AXE_SOURCE.length).toBeGreaterThan(100000);
    expect(REAL_AXE_SOURCE).not.toMatch(/<\/script/i);
    expect(REAL_AXE_SOURCE).not.toContain("<!--");
  });

  it("builds a document with three scripts and no external resource attributes", () => {
    const doc = build(STAMPED, NONCE, REAL_AXE_SOURCE);
    expect(scriptsOf(doc)).toHaveLength(3);
    expect(scriptsOf(doc)[1]?.textContent?.length).toBeGreaterThan(100000);
    for (const el of Array.from(doc.querySelectorAll("[src], [href]"))) {
      const value = el.getAttribute("src") ?? el.getAttribute("href") ?? "";
      expect(value).not.toMatch(/^(https?:)?\/\//i);
      expect(el.tagName).not.toBe("SCRIPT");
      expect(el.tagName).not.toBe("LINK");
    }
    expect(doc.querySelectorAll("link, base, iframe, object, embed")).toHaveLength(0);
  });
});

describe("input markup is preserved (Req 2.15)", () => {
  function describeElements(doc: Document): string[] {
    return Array.from(doc.querySelectorAll("*"))
      .filter((el) => !el.matches('meta[http-equiv="Content-Security-Policy"], script[nonce]'))
      .map((el) => {
        const attrs = Array.from(el.attributes)
          .map((a) => `${a.name}=${a.value}`)
          .sort()
          .join("|");
        return `${el.tagName}[${attrs}]`;
      });
  }

  it("keeps every element, attribute and data-pd-id of the input", () => {
    const input = parse(STAMPED);
    const output = build();
    expect(describeElements(output)).toEqual(describeElements(input));
    const idsOf = (d: Document) => Array.from(d.querySelectorAll("[data-pd-id]")).map((e) => e.getAttribute("data-pd-id"));
    expect(idsOf(output)).toEqual(idsOf(input));
    expect(idsOf(output)).toEqual(["1", "2", "3", "4", "5", "6", "7", "8"]);
  });

  it("is not fooled by a form control named getAttribute", () => {
    const output = build();
    expect(output.querySelector('input[name="getAttribute"]')?.getAttribute("data-pd-id")).toBe("7");
  });
});
