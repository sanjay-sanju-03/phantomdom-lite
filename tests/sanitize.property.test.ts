import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { sanitize } from "../src/engine/sanitize";
import { fcConfig } from "./fcConfig";

// Feature: phantomdom, Property 5: Sanitize removes unsafe content without mutating its input
// **Validates: Requirements 2.2, 2.3, 2.7, 13.6**

const URL_ATTR_NAMES = ["href", "src", "action", "formaction", "poster", "xlink:href", "data", "background", "cite"];

/** Case/whitespace/entity variations of a dangerous scheme. */
const schemeArb = fc
  .tuple(
    fc.constantFrom("javascript", "vbscript", "JavaScript", "JAVASCRIPT", "VbScript", "jAvAsCrIpT"),
    fc.constantFrom("", "\t", "\n", "&Tab;", "&#9;", "&#x0A;", "&NewLine;"),
    fc.constantFrom(" ", "  ", "\t", "\n", "\r\n", "\u0001", "", "&#32;"),
    fc.constantFrom("alert(1)", "void(0)", "", "//x%0Aalert(1)"),
  )
  .map(([scheme, inner, lead, payload]) => {
    const mid = Math.max(1, Math.floor(scheme.length / 2));
    const split = scheme.slice(0, mid) + inner + scheme.slice(mid);
    const colon = inner === "" ? ":" : "&colon;";
    return `${lead}${split}${colon}${payload}`;
  });

const badUrlArb = fc.oneof(
  schemeArb,
  fc.constant("data:text/html,<script>alert(1)</script>"),
  fc.constant("https://evil.example/x.png"),
);

const hostileAttrArb = fc.oneof(
  fc
    .tuple(
      fc.constantFrom("onclick", "onerror", "onload", "onmouseover", "OnClick", "ONERROR", "onfocus", "onanimationend"),
      fc.string({ maxLength: 12 }).map((s) => s.replace(/["<>&]/g, "")),
    )
    .map(([n, v]) => ` ${n}="${v || "alert(1)"}"`),
  fc
    .tuple(fc.string({ minLength: 1, maxLength: 8 }).map((s) => s.replace(/[^a-z]/gi, "x")), fc.string({ maxLength: 8 }).map((s) => s.replace(/["<>&]/g, "")))
    .map(([n, v]) => ` on${n}="${v}"`),
  fc.tuple(fc.constantFrom(...URL_ATTR_NAMES), badUrlArb).map(([n, v]) => ` ${n}="${v}"`),
  fc.constantFrom(' data-pd-id="999"', ' data-phantom-category="mimic"', ' data-phantom-x', ' nonce="abc"', ' target="_blank"'),
);

const tagArb = fc.constantFrom("a", "img", "div", "form", "button", "video", "input", "span", "area", "svg", "p");

const hostileElementArb = fc.oneof(
  hostileAttrArb.map((a) => `<a${a}>x</a>`),
  fc.tuple(tagArb, fc.array(hostileAttrArb, { minLength: 1, maxLength: 4 })).map(([t, attrs]) => `<${t}${attrs.join("")}>t</${t}>`),
  fc.constantFrom(
    "<script>alert(1)</script>",
    '<script nonce="abc">alert(1)</script>',
    '<script src="https://evil.example/a.js"></script>',
    '<SCRIPT SRC=//evil.example/a.js></SCRIPT>',
    "<scr<script>ipt>alert(1)</scr</script>ipt>",
    '<svg><script>alert(1)</script></svg>',
    '<meta http-equiv="refresh" content="0;url=https://evil.example">',
    '<iframe src="https://evil.example"></iframe>',
    '<iframe srcdoc="<script>alert(1)</script>"></iframe>',
    '<object data="x.swf"></object>',
    '<embed src="x.swf">',
    '<base href="https://evil.example/">',
    "<style>@import url(https://evil.example/a.css); p{background:url(https://evil.example/i.png)}</style>",
    '<div style="background:url(https://evil.example/i.png)">s</div>',
    '<link rel="stylesheet" href="https://evil.example/a.css">',
    "<div <script>onclick=alert(1)>",
    "<a href=\"javascript:alert(1)\"",
    "<<script>script>alert(1)<</script>/script>",
    "<svg><a xlink:href=\"javascript:alert(1)\"><text>x</text></a></svg>",
    "<math><maction xlink:href=\"javascript:alert(1)\">x</maction></math>",
    "<template><script>alert(1)</script><img src=x onerror=alert(1)></template>",
  ),
);

const benignArb = fc.oneof(
  fc.string({ maxLength: 30 }),
  fc.constantFrom(
    "<p>Hello</p>",
    '<h1 id="t">Title</h1>',
    '<a href="#top">top</a>',
    '<img alt="x" src="data:image/png;base64,AAAA">',
    '<button type="button">Go</button>',
    '<label for="a">A</label><input id="a">',
    "<ul><li>one</li><li>two</li></ul>",
    "<table><tr><td>c</td></tr></table>",
    "<!-- comment -->",
    "&amp; &lt; &#x41;",
  ),
);

const htmlArb = fc
  .array(fc.oneof({ weight: 2, arbitrary: hostileElementArb }, { weight: 2, arbitrary: benignArb }), { minLength: 1, maxLength: 12 })
  .map((parts) => parts.join(""));

function parseOutput(html: string): Document {
  return new DOMParser().parseFromString(html, "text/html");
}

/** Strip whitespace/control characters, lowercase, and percent-decode when well-formed. */
function normalizeUrl(value: string): string {
  let v = value;
  try {
    v = decodeURIComponent(v);
  } catch {
    // keep raw value
  }
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u0020\u007f-\u009f]+/g, "").toLowerCase();
}

describe("sanitize property tests", () => {
  it("Property 5: removes unsafe content without mutating its input", { timeout: 30000 }, () => {
    fc.assert(
      fc.property(htmlArb, (input) => {
        const copy = `${input}`;
        const out = sanitize(input);
        expect(input).toBe(copy);
        expect(sanitize(input)).toBe(out);

        const doc = parseOutput(out);
        expect(doc.querySelectorAll("script").length).toBe(0);

        for (const el of Array.from(doc.querySelectorAll("*"))) {
          for (const attr of Array.from(el.attributes)) {
            const name = attr.name.toLowerCase();
            expect(name.startsWith("on")).toBe(false);
            expect(name === "data-pd-id" || name.startsWith("data-phantom-")).toBe(false);
            const url = normalizeUrl(attr.value);
            expect(url.startsWith("javascript:")).toBe(false);
            expect(url.startsWith("vbscript:")).toBe(false);
          }
        }
      }),
      fcConfig,
    );
  });
});
