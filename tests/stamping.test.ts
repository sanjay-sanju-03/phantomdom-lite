import { describe, expect, it } from "vitest";
import { prepareDocument, stampIds } from "../src/engine/sanitize";

function parse(html: string): Document {
  return new DOMParser().parseFromString(html, "text/html");
}

function ids(doc: Document): string[] {
  return Array.from(doc.querySelectorAll("*")).map((el) => el.getAttribute("data-pd-id") ?? "");
}

function expectSequential(doc: Document): void {
  const n = doc.querySelectorAll("*").length;
  expect(ids(doc)).toEqual(Array.from({ length: n }, (_, i) => String(i + 1)));
}

function wrap(head: string, body: string): string {
  return `<!DOCTYPE html><html><head><title>t</title>${head}</head><body>${body}</body></html>`;
}

const NONCE = "dGhpcy1pcy1hLWd1ZXNzZWQtbm9uY2U9PQ==";

describe("prepareDocument: pre-stamp security removals (Req 2.2, 13.9)", () => {
  const raw = wrap(
    `<meta http-equiv="Content-Security-Policy" content="default-src *">` +
      `<meta http-equiv="refresh" content="0;url=https://evil.example">` +
      `<meta http-equiv="X-UA-Compatible" content="IE=edge">` +
      `<meta charset="utf-8">` +
      `<style nonce="${NONCE}">p { color: red; }</style>` +
      `<script nonce="${NONCE}">alert(1)</script>`,
    `<script>alert(2)</script><script nonce="abc123==">alert(3)</script>` +
      `<p nonce="${NONCE}">hello</p><div nonce="x">d</div>`,
  );
  const doc = parse(prepareDocument(raw));

  it("removes every script element", () => {
    expect(doc.querySelectorAll("script").length).toBe(0);
  });

  it("removes nonce attributes from all elements, including non-script ones", () => {
    expect(doc.querySelectorAll("[nonce]").length).toBe(0);
    expect(doc.querySelector("style")).not.toBeNull();
    expect(doc.querySelector("p")?.textContent).toBe("hello");
  });

  it("removes meta http-equiv (CSP, refresh, X-UA-Compatible)", () => {
    expect(doc.querySelectorAll("meta[http-equiv]").length).toBe(0);
  });

  it("does not stamp removed elements: ids are sequential over what remains", () => {
    expectSequential(doc);
    expect(doc.documentElement.outerHTML).not.toContain("alert(");
  });
});

describe("prepareDocument: forged data-pd-id and data-phantom-* (Req 2.19, 13.9)", () => {
  const forged = wrap(
    `<meta charset="utf-8" data-pd-id="1" data-phantom-foo="x">`,
    `<div data-pd-id="1" data-phantom-category="poltergeist" data-phantom-index="3">a</div>` +
      `<p data-pd-id="1" data-phantom-selected="true">b</p>` +
      `<span data-pd-id="abc">c</span><span data-pd-id="">d</span>` +
      `<span data-pd-id="99999999999999999999">e</span>` +
      `<section><div><ul><li data-pd-id="1" data-phantom-foo="bar">deep</li></ul></div></section>`,
  );
  const out = prepareDocument(forged);
  const doc = parse(out);

  it("gives every element a unique id 1..n in document order regardless of pasted values", () => {
    expectSequential(doc);
    const all = ids(doc);
    expect(new Set(all).size).toBe(all.length);
  });

  it("leaves no data-phantom-* attribute in prepareDocument output", () => {
    for (const el of Array.from(doc.querySelectorAll("*"))) {
      for (const a of Array.from(el.attributes)) {
        expect(a.name.startsWith("data-phantom-")).toBe(false);
      }
    }
  });

  it("a forged id on a later element does not displace an earlier element's id", () => {
    const d = parse(prepareDocument(wrap("", `<p id="first">1</p><p id="second" data-pd-id="1">2</p>`)));
    const first = d.getElementById("first");
    const second = d.getElementById("second");
    const order = Array.from(d.querySelectorAll("*"));
    expect(first?.getAttribute("data-pd-id")).toBe(String(order.indexOf(first as Element) + 1));
    expect(second?.getAttribute("data-pd-id")).toBe(String(order.indexOf(second as Element) + 1));
    expect(first?.getAttribute("data-pd-id")).not.toBe(second?.getAttribute("data-pd-id"));
  });

  it("a forged data-pd-id=\"1\" deep in the document does not make two elements share an id", () => {
    expect(doc.querySelectorAll('[data-pd-id="1"]').length).toBe(1);
    expect(doc.documentElement.getAttribute("data-pd-id")).toBe("1");
    expect(doc.querySelector("li")?.getAttribute("data-pd-id")).not.toBe("1");
  });
});

describe("stampIds", () => {
  it("overwrites forged ids when called directly, bypassing sanitize", () => {
    const html = wrap("", `<div data-pd-id="1"><p data-pd-id="1">x</p><b data-pd-id="zzz">y</b></div>`);
    const doc = parse(stampIds(html));
    expectSequential(doc);
    const all = ids(doc);
    expect(new Set(all).size).toBe(all.length);
  });

  it("is deterministic for the same input", () => {
    const html = wrap("<style>p{}</style>", `<main><p>a</p><ul><li>b</li><li>c</li></ul></main>`);
    expect(stampIds(html)).toBe(stampIds(html));
  });

  it("numbers html, head, body and nested elements 1..n in document order", () => {
    const html = wrap("<meta charset=\"utf-8\">", `<main><p>a<em>b</em></p><ul><li>c</li></ul></main>`);
    const doc = parse(stampIds(html));
    const order = Array.from(doc.querySelectorAll("*"));
    expect(order[0]).toBe(doc.documentElement);
    expect(doc.documentElement.getAttribute("data-pd-id")).toBe("1");
    expect(doc.head.getAttribute("data-pd-id")).toBe("2");
    expect(doc.body.getAttribute("data-pd-id")).not.toBeNull();
    order.forEach((el, i) => expect(el.getAttribute("data-pd-id")).toBe(String(i + 1)));
  });

  it("is idempotent on already-stamped input (byte-identical)", () => {
    const once = stampIds(wrap("", `<div><p>a</p><p>b</p></div>`));
    expect(stampIds(once)).toBe(once);
    const prepared = prepareDocument(wrap("", `<div><p>a</p></div>`));
    expect(stampIds(prepared)).toBe(prepared);
  });
});

describe("prepareDocument: single string for both frames", () => {
  it("returns the identical string on repeated calls and does not modify the input", () => {
    const raw = wrap("", `<h1>Title</h1><p data-pd-id="7">x</p><script>1</script>`);
    const copy = String(raw);
    const a = prepareDocument(raw);
    const b = prepareDocument(raw);
    expect(a).toBe(b);
    expect(raw).toBe(copy);
  });
});

describe("resolution sanity", () => {
  it("each data-pd-id value resolves to exactly one element", () => {
    const doc = parse(prepareDocument(wrap("", `<header><h1>H</h1></header><main><p>a</p><p>b</p></main>`)));
    const n = doc.querySelectorAll("*").length;
    const all = ids(doc);
    expect(new Set(all).size).toBe(n);
    for (let i = 1; i <= n; i++) {
      expect(doc.querySelectorAll(`[data-pd-id="${i}"]`).length).toBe(1);
    }
  });
});
