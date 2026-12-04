import { describe, expect, it } from "vitest";
import { MAX_INPUT_BYTES, describeInputError, prepareDocument, sanitize, validateInputSize } from "../src/engine/sanitize";

function clean(body: string, head = ""): Document {
  const html = `<!DOCTYPE html><html><head><title>t</title>${head}</head><body>${body}</body></html>`;
  return new DOMParser().parseFromString(sanitize(html), "text/html");
}

function allAttributes(doc: Document): Array<{ el: Element; name: string; value: string }> {
  const out: Array<{ el: Element; name: string; value: string }> = [];
  for (const el of Array.from(doc.querySelectorAll("*"))) {
    for (const a of Array.from(el.attributes)) out.push({ el, name: a.name.toLowerCase(), value: a.value });
  }
  return out;
}

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

describe("sanitize: dangerous elements (Req 2.2)", () => {
  it("removes script elements", () => {
    const doc = clean(`<p>hi</p><script>alert(1)</script><SCRIPT src="x.js"></SCRIPT>`, `<script>alert(2)</script>`);
    expect(doc.querySelectorAll("script").length).toBe(0);
    expect(doc.querySelector("p")?.textContent).toBe("hi");
  });

  it("removes iframe, object, embed and applet", () => {
    const doc = clean(
      `<iframe src="#a"></iframe><object data="#b"></object><embed src="#c"><applet code="x"></applet><p id="keep">k</p>`,
    );
    for (const tag of ["iframe", "object", "embed", "applet"]) {
      expect(doc.querySelectorAll(tag).length, tag).toBe(0);
    }
    expect(doc.getElementById("keep")).not.toBeNull();
  });

  it("removes base elements", () => {
    const doc = clean(`<p>x</p>`, `<base href="https://evil.example/" target="_blank">`);
    expect(doc.querySelectorAll("base").length).toBe(0);
  });

  it("removes meta refresh", () => {
    const doc = clean(`<p>x</p>`, `<meta http-equiv="refresh" content="0;url=https://evil.example/">`);
    expect(doc.querySelectorAll("meta[http-equiv]").length).toBe(0);
  });

  it("removes every meta http-equiv, including a pasted Content-Security-Policy", () => {
    const doc = clean(
      `<p>x</p>`,
      `<meta http-equiv="Content-Security-Policy" content="default-src *">` +
        `<meta http-equiv="X-UA-Compatible" content="IE=edge"><meta http-equiv="set-cookie" content="a=b">`,
    );
    expect(doc.querySelectorAll("meta[http-equiv]").length).toBe(0);
  });
});

describe("sanitize: event handlers and nonce (Req 2.2, 2.3)", () => {
  it("removes onclick, onerror, onload and mixed-case handlers", () => {
    const doc = clean(
      `<button onclick="a()">b</button><img src="${PNG}" onerror="a()" alt=""><body onload="a()"><div OnMouseOver="a()" oNfOcUs="a()">d</div>`,
    );
    const handlers = allAttributes(doc).filter((a) => a.name.startsWith("on"));
    expect(handlers).toEqual([]);
    expect(doc.querySelector("button")).not.toBeNull();
  });

  it("removes nonce attributes", () => {
    const doc = clean(`<style nonce="abc">p{color:red}</style><p nonce="xyz">x</p>`);
    expect(allAttributes(doc).filter((a) => a.name === "nonce")).toEqual([]);
  });
});

describe("sanitize: URL schemes (Req 2.4)", () => {
  it("neutralizes javascript:, vbscript: and non-image data: URLs", () => {
    const doc = clean(
      `<a id="a" href="javascript:alert(1)">a</a>` +
        `<a id="b" href="  JaVa\tScRiPt:alert(1)">b</a>` +
        `<a id="c" href="vbscript:msgbox(1)">c</a>` +
        `<a id="d" href="data:text/html,<script>alert(1)</script>">d</a>` +
        `<img id="e" src="data:text/html;base64,PHNjcmlwdD4=" alt="">` +
        `<img id="f" src="data:image/svg+xml,<svg onload=alert(1)>" alt="">`,
    );
    for (const id of ["a", "b", "c", "d"]) {
      const href = doc.getElementById(id)?.getAttribute("href") ?? "";
      expect(href === "" || href.startsWith("#"), `${id}: ${href}`).toBe(true);
    }
    expect(doc.getElementById("e")?.hasAttribute("src")).toBe(false);
    expect(doc.getElementById("f")?.hasAttribute("src")).toBe(false);
  });

  it("keeps an allowed raster data:image/png URL in img src", () => {
    const doc = clean(`<img id="i" src="${PNG}" alt="pixel">`);
    expect(doc.getElementById("i")?.getAttribute("src")).toBe(PNG);
  });

  it("keeps a fragment link", () => {
    const doc = clean(`<a id="x" href="#x">x</a>`);
    expect(doc.getElementById("x")?.getAttribute("href")).toBe("#x");
  });

  it("no output attribute holds an unsafe scheme", () => {
    const doc = clean(
      `<a href="javascript:1">a</a><img src="vbscript:1" alt=""><form action="javascript:1"><button formaction="data:text/html,x">b</button></form>`,
    );
    for (const a of allAttributes(doc)) {
      expect(a.value, `${a.name}`).not.toMatch(/^\s*(?:javascript|vbscript):/i);
      if (a.name === "href" || a.name === "src") expect(a.value).not.toMatch(/^\s*data:text/i);
    }
  });
});

describe("sanitize: forms (Req 2.5)", () => {
  it("removes form target, action and formaction", () => {
    const doc = clean(
      `<form action="https://evil.example/post" target="_blank" method="post">` +
        `<input name="a"><button formaction="https://evil.example/x" formtarget="_blank">go</button></form>`,
    );
    expect(doc.querySelector("form")).not.toBeNull();
    const names = allAttributes(doc).map((a) => a.name);
    for (const banned of ["target", "action", "formaction", "formtarget"]) {
      expect(names, banned).not.toContain(banned);
    }
  });
});

describe("sanitize: external resources (Req 2.5)", () => {
  it("removes external http, https and protocol-relative URLs from resource attributes", () => {
    const doc = clean(
      `<img id="a" src="http://evil.example/a.png" alt="">` +
        `<img id="b" src="https://evil.example/b.png" alt="">` +
        `<img id="c" src="//evil.example/c.png" alt="">` +
        `<img id="d" src="${PNG}" srcset="https://evil.example/d.png 2x" alt="">` +
        `<video id="e" poster="https://evil.example/p.png"></video>` +
        `<a id="f" href="https://evil.example/">f</a>`,
      `<link rel="stylesheet" href="https://evil.example/s.css"><link rel="stylesheet" href="//evil.example/t.css">` +
        `<link rel="icon" href="http://evil.example/i.ico">`,
    );
    expect(doc.querySelectorAll("link").length).toBe(0);
    for (const id of ["a", "b", "c"]) expect(doc.getElementById(id)?.hasAttribute("src"), id).toBe(false);
    expect(doc.getElementById("d")?.hasAttribute("srcset")).toBe(false);
    expect(doc.getElementById("e")?.hasAttribute("poster")).toBe(false);
    expect(doc.getElementById("f")?.getAttribute("href")).toBe("#");
    for (const a of allAttributes(doc)) {
      expect(a.value, a.name).not.toMatch(/(?:https?:)?\/\/evil\.example/i);
    }
  });
});

describe("sanitize: CSS (Req 2.6)", () => {
  it("removes @import from style elements", () => {
    const doc = clean(`<p>x</p>`, `<style>@import url("https://evil.example/a.css"); @import 'b.css'; p{color:red}</style>`);
    const css = doc.querySelector("style")?.textContent ?? "";
    expect(css).not.toMatch(/@import/i);
    expect(css).not.toContain("evil.example");
    expect(css).toContain("color:red");
  });

  it("removes external url(...) in style elements", () => {
    const doc = clean(
      `<p>x</p>`,
      `<style>p{background:url(https://evil.example/a.png)} q{background:url("//evil.example/b.png")} r{background:url('http://evil.example/c.png') no-repeat}</style>`,
    );
    const css = doc.querySelector("style")?.textContent ?? "";
    expect(css).not.toContain("evil.example");
  });

  it("removes external url(...) in an inline style attribute", () => {
    const doc = clean(`<div id="d" style="color:red; background-image:url(https://evil.example/a.png)">d</div>`);
    const style = doc.getElementById("d")?.getAttribute("style") ?? "";
    expect(style).not.toContain("evil.example");
    expect(style).toContain("color:red");
  });

  it("removes @import hidden with CSS escapes", () => {
    const doc = clean(
      `<p>x</p>`,
      `<style>@\\69mport "https://evil.example/a.css"; p{color:red}</style>`,
    );
    const css = doc.querySelector("style")?.textContent ?? "";
    expect(css).not.toContain("evil.example");
    expect(css.toLowerCase()).not.toContain("import");
  });

  it("removes url() hidden with CSS escapes in an inline style", () => {
    const doc = clean(`<div id="d" style="background:\\75rl(https://evil.example/a.png)">d</div>`);
    expect(doc.getElementById("d")?.getAttribute("style") ?? "").not.toContain("evil.example");
  });

  it("keeps an allowed raster data:image url() in a style element", () => {
    const doc = clean(`<p>x</p>`, `<style>p{background:url(${PNG})}</style>`);
    expect(doc.querySelector("style")?.textContent).toContain(PNG);
  });

  it("keeps an allowed raster data:image url() in an inline style", () => {
    const doc = clean(`<div id="d" style="background:url('${PNG}')">d</div>`);
    expect(doc.getElementById("d")?.getAttribute("style")).toContain(PNG);
  });
});

describe("sanitize: user-supplied PhantomDOM attributes (Req 2.7)", () => {
  it("removes data-pd-id and every data-phantom-* attribute before stamping", () => {
    const doc = clean(
      `<div data-pd-id="999" data-phantom-category="mimic" data-phantom-index="3" data-phantom-selected="true" data-Phantom-Extra="1">` +
        `<p data-pd-id="1" data-phantom-category="banshee">p</p>` +
        `<button data-phantom-index="7" data-phantom-selected="false" data-keep="yes">b</button></div>`,
    );
    const names = allAttributes(doc).map((a) => a.name);
    expect(names.filter((n) => n === "data-pd-id" || n.startsWith("data-phantom-"))).toEqual([]);
    expect(doc.querySelector("button")?.getAttribute("data-keep")).toBe("yes");
  });
});

describe("input validation (Req 1.6, 1.7)", () => {
  it("rejects empty and whitespace-only input with a clear message", () => {
    for (const input of ["", "   ", "\n\t \r\n"]) {
      const error = validateInputSize(input);
      expect(error).toEqual({ kind: "empty" });
      expect(describeInputError(error!)).toMatch(/no html was provided/i);
    }
  });

  it("accepts input of exactly 204,800 bytes", () => {
    expect(MAX_INPUT_BYTES).toBe(204_800);
    expect(validateInputSize("a".repeat(MAX_INPUT_BYTES))).toBeNull();
  });

  it("rejects input one byte over the limit", () => {
    const error = validateInputSize("a".repeat(MAX_INPUT_BYTES + 1));
    expect(error).toEqual({ kind: "too-large", sizeBytes: MAX_INPUT_BYTES + 1, limitBytes: MAX_INPUT_BYTES });
    expect(describeInputError(error!)).toMatch(/200 KB limit/);
  });

  it("measures UTF-8 bytes, not characters", () => {
    const text = "\u00e9".repeat(MAX_INPUT_BYTES / 2 + 1); // 2 bytes each
    expect(text.length).toBeLessThan(MAX_INPUT_BYTES);
    const error = validateInputSize(text);
    expect(error).toEqual({ kind: "too-large", sizeBytes: MAX_INPUT_BYTES + 2, limitBytes: MAX_INPUT_BYTES });
    expect(validateInputSize("\u00e9".repeat(MAX_INPUT_BYTES / 2))).toBeNull();
  });
});

describe("sanitize: purity", () => {
  it("returns a new string, leaves the input unchanged and is repeatable", () => {
    const input = `<p onclick="a()">x</p><script>1</script>`;
    const copy = `${input}`;
    const first = sanitize(input);
    const second = sanitize(input);
    expect(input).toBe(copy);
    expect(first).not.toBe(input);
    expect(first).toBe(second);
    expect(first).not.toContain("onclick");
  });
});

describe("sanitize: benign content is preserved (prepareDocument)", () => {
  const BENIGN = `<!DOCTYPE html><html lang="en"><head><title>Benign page</title>
<style>.card { color: #222222; background-color: #ffffff; padding: 4px }</style></head>
<body><main id="main" class="wrap">
<label for="email">Email</label>
<input id="email" type="email" name="email">
<input id="optin" type="checkbox" name="optin" checked disabled>
<img id="logo" src="${PNG}" alt="Company logo">
<div id="dismiss" class="card" role="button" aria-label="Close dialog" tabindex="0" style="color: #111111; background-color: #eeeeee">x</div>
<a id="jump" href="#x">Jump</a>
</main></body></html>`;
  const out = new DOMParser().parseFromString(prepareDocument(BENIGN), "text/html");
  const norm = (v: string | null): string => (v ?? "").toLowerCase().replace(/\s+/g, "");

  const checks: Array<[string, () => boolean]> = [
    ["html lang", () => out.documentElement.getAttribute("lang") === "en"],
    ["title element", () => out.querySelector("title")?.textContent === "Benign page"],
    ["id", () => out.getElementById("main") !== null && out.getElementById("email") !== null],
    ["class", () => out.getElementById("main")?.getAttribute("class") === "wrap"],
    ["label for", () => out.querySelector("label")?.getAttribute("for") === "email"],
    ["img alt", () => out.getElementById("logo")?.getAttribute("alt") === "Company logo"],
    ["role", () => out.getElementById("dismiss")?.getAttribute("role") === "button"],
    ["aria-label", () => out.getElementById("dismiss")?.getAttribute("aria-label") === "Close dialog"],
    ["tabindex", () => out.getElementById("dismiss")?.getAttribute("tabindex") === "0"],
    ["input type", () => out.getElementById("email")?.getAttribute("type") === "email" && out.getElementById("optin")?.getAttribute("type") === "checkbox"],
    ["input name", () => out.getElementById("email")?.getAttribute("name") === "email" && out.getElementById("optin")?.getAttribute("name") === "optin"],
    ["input checked", () => out.getElementById("optin")?.hasAttribute("checked") === true],
    ["input disabled", () => out.getElementById("optin")?.hasAttribute("disabled") === true],
    ["inline style color", () => norm(out.getElementById("dismiss")?.getAttribute("style") ?? null).includes("color:#111111")],
    ["inline style background-color", () => norm(out.getElementById("dismiss")?.getAttribute("style") ?? null).includes("background-color:#eeeeee")],
    ["style element rules (no url)", () => {
      const css = norm(out.querySelector("style")?.textContent ?? null);
      return css.includes(".card{") && css.includes("color:#222222") && css.includes("background-color:#ffffff");
    }],
    ["a href=#x", () => out.getElementById("jump")?.getAttribute("href") === "#x"],
    ["img src data:image/png", () => out.getElementById("logo")?.getAttribute("src") === PNG],
  ];

  it.each(checks)("keeps %s", (_label, check) => {
    expect(check()).toBe(true);
  });
});
describe("sanitize: SANITIZE_DOM is off, so ids and control names that match document properties survive", () => {
  const IDS = ["close", "title", "location", "cookie", "forms", "images", "links", "body", "all", "domain", "URL"];
  const out = new DOMParser().parseFromString(
    prepareDocument(
      `<!DOCTYPE html><html><head><title>t</title></head><body>${IDS.map((id) => `<div id="${id}">x</div>`).join("")}` +
        `<form id="f1"><input id="a1" type="text" name="action"><input id="s1" type="text" name="submit"></form></body></html>`,
    ),
    "text/html",
  );

  it.each(IDS)("keeps id=%s", (id) => {
    expect(out.querySelectorAll(`[id="${id}"]`).length).toBe(1);
  });

  it('keeps name="action" and name="submit" on an input', () => {
    expect(out.getElementById("a1")?.getAttribute("name")).toBe("action");
    expect(out.getElementById("s1")?.getAttribute("name")).toBe("submit");
  });
});

describe("sanitize: DOM clobbering (name on img and form, form controls named like DOM members)", () => {
  const wrap = (body: string): string => `<!DOCTYPE html><html><head><title>t</title></head><body>${body}</body></html>`;
  const proto = Element.prototype;

  it("removes name from every img and form, so the document cannot be clobbered", () => {
    const html = wrap(`<img name="querySelectorAll" alt="a"><form name="body"><input id="i1" name="q"></form><p>keep</p>`);
    expect(() => prepareDocument(html)).not.toThrow();
    const doc = new DOMParser().parseFromString(prepareDocument(html), "text/html");
    expect(doc.querySelectorAll("img").length).toBe(1);
    expect(doc.querySelectorAll("form").length).toBe(1);
    for (const el of Array.from(doc.querySelectorAll("img, form"))) {
      expect(proto.hasAttribute.call(el, "name")).toBe(false);
    }
    expect(doc.getElementById("i1")?.getAttribute("name")).toBe("q");
  });

  it("handles a form with javascript: action and controls named removeAttribute and attributes", () => {
    const html = wrap(
      `<form action="javascript:alert(1)"><input name="removeAttribute"><input name="attributes"></form><p>after</p>`,
    );
    expect(() => prepareDocument(html)).not.toThrow();
    const result = prepareDocument(html);
    expect(result.toLowerCase()).not.toContain("javascript:");
    const doc = new DOMParser().parseFromString(result, "text/html");
    for (const form of Array.from(doc.querySelectorAll("form"))) {
      expect(proto.hasAttribute.call(form, "action")).toBe(false);
    }
    expect(doc.querySelector("p")?.textContent).toBe("after");
  });

  it("processes a form whose controls shadow members that DOMPurify does not check", () => {
    const names = ["localName", "getAttribute", "hasAttribute", "remove", "outerHTML", "querySelectorAll", "matches", "children"];
    const html = wrap(
      `<form id="f" onsubmit="alert(1)" action="http://evil.example/" target="_blank" data-pd-id="999" data-phantom-index="3">` +
        names.map((n) => `<input name="${n}">`).join("") +
        `</form><p>after</p>`,
    );
    expect(() => prepareDocument(html)).not.toThrow();
    const doc = new DOMParser().parseFromString(prepareDocument(html), "text/html");
    const form = doc.getElementById("f");
    expect(form).not.toBeNull();
    if (form === null) return;
    for (const attr of ["onsubmit", "action", "target", "data-phantom-index", "name"]) {
      expect(proto.hasAttribute.call(form, attr)).toBe(false);
    }
    expect(doc.querySelectorAll("input").length).toBe(names.length);
    const ids = Array.from(doc.querySelectorAll("*")).map((el) => proto.getAttribute.call(el, "data-pd-id"));
    expect(ids).toEqual(ids.map((_v, i) => String(i + 1)));
  });

  it("leaves document.querySelectorAll and document.body as the real DOM members after clobbering input", () => {
    const html = wrap(
      `<img name="querySelectorAll"><form name="body"><input name="removeAttribute"><input name="attributes"></form>` +
        `<form action="javascript:alert(1)"><input name="localName"></form><p>x</p>`,
    );
    const doc = new DOMParser().parseFromString(prepareDocument(html), "text/html");
    expect(doc.querySelectorAll("*")).toBeInstanceOf(NodeList);
    expect(doc.body).toBeInstanceOf(HTMLBodyElement);
    expect(doc.body.tagName).toBe("BODY");
  });
});
