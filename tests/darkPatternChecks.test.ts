import { describe, expect, it } from "vitest";
import {
  CONFIRM_SHAMING_PHRASES,
  MARKETING_TERMS,
  URGENCY_WORDS,
  findConfirmShamingFindings,
  findPrecheckedOptInFindings,
  findUrgencyCueFindings,
  runDarkPatternChecks,
} from "../src/engine/darkPatternChecks";
import { suggestedFixFor } from "../src/engine/fixes";
import { prepareDocument, stampIds } from "../src/engine/sanitize";
import type { LocatedFinding } from "../src/engine/types";

const OPTIN = "phantom-prechecked-optin";
const SHAMING = "phantom-confirm-shaming";
const URGENCY = "phantom-urgency-cue";
const PREFIX = "Possible pattern: heuristic, verify manually.";
const FORBIDDEN = ["fake countdown", "illegal", "deceptive intent", "dark pattern detected", "manipulative", "scam"];

function wrap(body: string): string {
  return `<!DOCTYPE html><html><head><title>t</title></head><body>${body}</body></html>`;
}

function parse(html: string): Document {
  return new DOMParser().parseFromString(html, "text/html");
}

/** Shape rules that hold for every finding produced anywhere in this file (Req 5.11, 5.12, 5.13, 5.14). */
function expectShape(findings: readonly LocatedFinding[]): void {
  for (const { stampedId, finding } of findings) {
    expect(finding.category).toBe("mimic");
    expect(finding.severity).toBe("suspected");
    expect(finding.suspected).toBe(true);
    expect(finding.explanation.startsWith(PREFIX)).toBe(true);
    expect(finding.id).toBe(`${finding.ruleId}::${stampedId}`);
    expect(finding.suggestedFix).toBe(suggestedFixFor(finding.ruleId));
    for (const field of [finding.title, finding.explanation, finding.evidence, finding.suggestedFix]) {
      for (const word of FORBIDDEN) expect(field.toLowerCase()).not.toContain(word);
    }
  }
}

interface Scan {
  doc: Document;
  optin: LocatedFinding[];
  shaming: LocatedFinding[];
  urgency: LocatedFinding[];
  all: LocatedFinding[];
}

function scanDoc(doc: Document): Scan {
  const optin = findPrecheckedOptInFindings(doc);
  const shaming = findConfirmShamingFindings(doc);
  const urgency = findUrgencyCueFindings(doc);
  const all = runDarkPatternChecks(doc);
  for (const list of [optin, shaming, urgency, all]) expectShape(list);
  return { doc, optin, shaming, urgency, all };
}

/** Runs the body through prepareDocument, then parses it. */
function scan(body: string): Scan {
  return scanDoc(parse(prepareDocument(wrap(body))));
}

function stampedIdOf(doc: Document, id: string): string {
  const el = doc.getElementById(id);
  expect(el).not.toBeNull();
  return el?.getAttribute("data-pd-id") ?? "";
}

/** Asserts exactly one finding, on the element with the given id, and returns it. */
function only(list: readonly LocatedFinding[], doc: Document, elementId: string, ruleId: string): LocatedFinding {
  expect(list).toHaveLength(1);
  const located = list[0] as LocatedFinding;
  const stampedId = stampedIdOf(doc, elementId);
  expect(stampedId).not.toBe("");
  expect(located.stampedId).toBe(stampedId);
  expect(located.finding.ruleId).toBe(ruleId);
  expect(located.finding.id).toBe(`${ruleId}::${stampedId}`);
  return located;
}

describe("pre-checked opt-in: positive cases (Req 5.2, 5.3)", () => {
  it("flags a checked checkbox labelled through label[for]", () => {
    const text = "Send me offers and newsletters from partners";
    const s = scan(`<input type="checkbox" id="c" checked><label for="c">${text}</label>`);
    const f = only(s.optin, s.doc, "c", OPTIN);
    expect(f.finding.evidence).toContain(text);
    expect(s.shaming).toEqual([]);
    expect(s.urgency).toEqual([]);
    expect(s.all).toEqual(s.optin);
  });

  it("flags a checked checkbox inside a wrapping label", () => {
    const s = scan(`<label><input type="checkbox" id="c" checked> Get marketing emails</label>`);
    const f = only(s.optin, s.doc, "c", OPTIN);
    expect(f.finding.evidence).toContain("Get marketing emails");
  });

  it("flags a checked checkbox named by aria-label", () => {
    const s = scan(`<input type="checkbox" id="c" checked aria-label="Subscribe to promotions">`);
    const f = only(s.optin, s.doc, "c", OPTIN);
    expect(f.finding.evidence).toContain("Subscribe to promotions");
  });

  it("flags a checked checkbox followed by plain text", () => {
    const s = scan(`<div><input type="checkbox" id="c" checked> Join our newsletter</div>`);
    const f = only(s.optin, s.doc, "c", OPTIN);
    expect(f.finding.evidence).toContain("Join our newsletter");
  });

  it("flags a checked checkbox followed by an inline element", () => {
    const s = scan(`<div><input type="checkbox" id="c" checked><span>Special offers by email</span></div>`);
    only(s.optin, s.doc, "c", OPTIN);
  });
});

describe("pre-checked opt-in: negative cases (Req 5.2, 5.3)", () => {
  const cases: [string, string][] = [
    ["unchecked marketing checkbox", `<input type="checkbox" id="c"><label for="c">Send me offers and newsletters</label>`],
    ["checked 'Remember my shipping address'", `<input type="checkbox" id="c" checked><label for="c">Remember my shipping address</label>`],
    ["checked terms agreement", `<input type="checkbox" id="c" checked><label for="c">I agree to the terms and conditions</label>`],
    ["checked 'Save my card for next time'", `<input type="checkbox" id="c" checked><label for="c">Save my card for next time</label>`],
    ["marketing words in a paragraph without a checkbox", `<p id="p">Sign up for our newsletter, offers, promotions and partner deals.</p>`],
    ["heading 'Special offers' without a checkbox", `<h2 id="h">Special offers</h2>`],
    ["'dealership' (substring of deals? no, longer word)", `<input type="checkbox" id="c" checked><label for="c">Visit our dealership</label>`],
    ["'partnership'", `<input type="checkbox" id="c" checked><label for="c">Strategic partnership</label>`],
    ["'offerings'", `<input type="checkbox" id="c" checked><label for="c">Our offerings</label>`],
    ["'supermarketing' (term inside a longer word)", `<input type="checkbox" id="c" checked><label for="c">Supermarketing tools</label>`],
    ["hidden checked marketing checkbox", `<input type="checkbox" id="c" checked hidden><label for="c">Send me offers</label>`],
    ["disabled checked marketing checkbox", `<input type="checkbox" id="c" checked disabled><label for="c">Send me offers</label>`],
    ["checked radio with a marketing label", `<input type="radio" id="c" checked><label for="c">Send me offers</label>`],
  ];
  it.each(cases)("does not flag %s", (_name, body) => {
    const s = scan(body);
    expect(s.optin).toEqual([]);
    expect(s.all).toEqual([]);
  });

  it("does not flag a checked checkbox whose label text sits only in a style element", () => {
    const s = scan(`<div><input type="checkbox" id="c" checked><style>.x{content:"newsletter"}</style></div>`);
    expect(s.optin).toEqual([]);
  });
});

describe("pre-checked opt-in: boundaries (Req 5.2)", () => {
  it("matches marketing terms case-insensitively", () => {
    const s = scan(`<input type="checkbox" id="c" checked><label for="c">SUBSCRIBE TO OUR NEWSLETTER</label>`);
    const f = only(s.optin, s.doc, "c", OPTIN);
    expect(f.finding.evidence).toContain("SUBSCRIBE TO OUR NEWSLETTER");
  });

  it("collapses whitespace and newlines in the label text kept as evidence", () => {
    const s = scan(`<label><input type="checkbox" id="c" checked>  Send\n   me \n offers   today </label>`);
    const f = only(s.optin, s.doc, "c", OPTIN);
    expect(f.finding.evidence).toContain("Send me offers today");
    expect(f.finding.evidence).not.toMatch(/\s{2,}|\n/);
  });

  it("matches the plural 'newsletters' as a whole word (list has exactly one new term)", () => {
    expect(MARKETING_TERMS).toContain("newsletter");
    expect(MARKETING_TERMS).toContain("newsletters");
    // "newsletters" is the only term added; any other change to the list must change this expectation on purpose.
    expect([...MARKETING_TERMS]).toEqual([
      "marketing",
      "newsletter",
      "newsletters",
      "offers",
      "promotions",
      "promotional",
      "deals",
      "partner",
      "partners",
      "third parties",
      "affiliates",
      "special offers",
      "sponsor",
      "share my information with",
      "share my data with",
      "share my details with",
    ]);
    const s = scan(`<input type="checkbox" id="c" checked><label for="c">Subscribe to newsletters</label>`);
    const f = only(s.optin, s.doc, "c", OPTIN);
    expect(f.finding.evidence).toContain("Subscribe to newsletters");
  });
  it("does not flag words that merely contain a marketing term, including the new plural", () => {
    for (const word of ["supernewsletters", "newslettersome", "newsletterless", "mynewsletter", "dealership", "partnership", "offerings", "sponsorship", "marketplace", "affiliated"]) {
      const s = scan(`<input type="checkbox" id="c" checked><label for="c">Sign up for ${word} today</label>`);
      expect(s.optin, word).toEqual([]);
    }
  });
  it("counts the label text once when the checkbox is inside a label whose for points at itself", () => {
    const text = "Send me offers and newsletters from partners";
    const s = scan(`<label for="self-id"><input type="checkbox" id="self-id" checked> ${text}</label>`);
    const f = only(s.optin, s.doc, "self-id", OPTIN);
    expect(f.finding.evidence).toBe(`checked attribute; label text: "${text}"`);
    expect(f.finding.evidence.split(text).length - 1).toBe(1);
  });
  it("still lists the text of two different labels (a for label and a different wrapping label) once each", () => {
    const s = scan(`<label for="c">Offers by email</label><label><input type="checkbox" id="c" checked> Newsletter</label>`);
    const f = only(s.optin, s.doc, "c", OPTIN);
    expect(f.finding.evidence.split("Offers by email").length - 1).toBe(1);
    expect(f.finding.evidence.split("Newsletter").length - 1).toBe(1);
  });
  it("matches multi-word terms across any whitespace run", () => {
    const s = scan(`<label><input type="checkbox" id="c" checked> Share  my\n information   with advertisers</label>`);
    only(s.optin, s.doc, "c", OPTIN);
  });

  it("gives two pre-checked boxes two findings with distinct ids", () => {
    const s = scan(
      `<label><input type="checkbox" id="a" checked> Newsletter</label><label><input type="checkbox" id="b" checked> Newsletter</label>`,
    );
    expect(s.optin).toHaveLength(2);
    expect(new Set(s.optin.map((l) => l.finding.id)).size).toBe(2);
    expect(new Set(s.optin.map((l) => l.stampedId)).size).toBe(2);
  });
});

describe("confirm-shaming: positive cases (Req 5.4, 5.11)", () => {
  const text = "No thanks, I don't like saving money";

  it("flags a button", () => {
    const s = scan(`<button id="b">${text}</button>`);
    const f = only(s.shaming, s.doc, "b", SHAMING);
    expect(f.finding.evidence).toBe(text);
    expect(s.optin).toEqual([]);
    expect(s.urgency).toEqual([]);
  });

  it("flags a link with href", () => {
    const s = scan(`<a id="a" href="#">${text}</a>`);
    expect(only(s.shaming, s.doc, "a", SHAMING).finding.evidence).toBe(text);
  });

  it("flags an input type=button by its value", () => {
    const s = scan(`<input type="button" id="i" value="${text}">`);
    expect(only(s.shaming, s.doc, "i", SHAMING).finding.evidence).toBe(text);
  });

  it("flags an element with role=button", () => {
    const s = scan(`<div role="button" id="d">${text}</div>`);
    only(s.shaming, s.doc, "d", SHAMING);
  });

  it("flags the curly-apostrophe variant and keeps the original characters in evidence", () => {
    const curly = "No thanks, I don\u2019t like saving money";
    const s = scan(`<button id="b">${curly}</button>`);
    expect(only(s.shaming, s.doc, "b", SHAMING).finding.evidence).toBe(curly);
  });

  it("matches case-insensitively", () => {
    const s = scan(`<button id="b">NO THANKS, I DON'T LIKE SAVING MONEY</button>`);
    only(s.shaming, s.doc, "b", SHAMING);
  });

  it("collapses whitespace and newlines in evidence", () => {
    const s = scan(`<button id="b">No thanks,\n   I don't   like\n saving money</button>`);
    expect(only(s.shaming, s.doc, "b", SHAMING).finding.evidence).toBe(text);
  });

  it("fires on each listed phrase", () => {
    for (const phrase of CONFIRM_SHAMING_PHRASES) {
      const s = scan(`<button id="b">${phrase}</button>`);
      expect(s.shaming, phrase).toHaveLength(1);
    }
  });
});

describe("confirm-shaming: negative and boundary cases (Req 5.4, 5.11)", () => {
  const neutral = [
    "No thanks", "No, thanks", "Skip", "Not now", "Maybe later", "Cancel", "Decline", "Close", "No",
    "Continue without account",
  ];
  it.each(neutral)("does not flag the neutral action %s", (label) => {
    const s = scan(`<button id="b">${label}</button><a id="a" href="#">${label}</a><input type="button" id="i" value="${label}">`);
    expect(s.shaming).toEqual([]);
    expect(s.all).toEqual([]);
  });

  it("does not flag a shaming phrase in a paragraph or heading (not a decline control)", () => {
    const s = scan(`<p id="p">No thanks, I don't like saving money</p><h2 id="h">I'll miss out</h2>`);
    expect(s.shaming).toEqual([]);
  });

  it("does not flag an anchor without href", () => {
    const s = scan(`<a id="a">No thanks, I don't like saving money</a>`);
    expect(s.shaming).toEqual([]);
  });

  it("does not flag an input whose shaming text is only in a placeholder", () => {
    const s = scan(`<input type="text" id="i" placeholder="No thanks, I don't like saving money">`);
    expect(s.shaming).toEqual([]);
  });

  it("does not match a phrase as the tail of a longer word", () => {
    const s = scan(`<button id="b">xi'll miss out</button>`);
    expect(s.shaming).toEqual([]);
  });

  it("reports one finding on the deepest matching element, not its ancestors", () => {
    const s = scan(`<button id="outer"><span role="button" id="inner">No thanks, I don't like saving money</span></button>`);
    only(s.shaming, s.doc, "inner", SHAMING);
  });

  it("gives the same text in two elements two findings with distinct ids", () => {
    const s = scan(`<button id="a">I'll miss out</button><button id="b">I'll miss out</button>`);
    expect(s.shaming).toHaveLength(2);
    expect(s.shaming[0]?.stampedId).not.toBe(s.shaming[1]?.stampedId);
    expect(s.shaming[0]?.finding.id).not.toBe(s.shaming[1]?.finding.id);
  });
});

describe("urgency cue: positive cases (Req 5.12, 5.13)", () => {
  const cases: [string, string, string][] = [
    ["Offer ends in 04:59 - hurry", "Offer ends in 04:59", "timer plus urgency word"],
    ["Hurry! Only 3 left in stock", "Only 3 left", "only N left"],
    ["Only 2 remaining", "Only 2 remaining", "only N remaining"],
    ["Sale ends 10:00:00", "Sale ends 10:00:00", "H:MM:SS timer"],
    ["Time left: 01:23:45", "Time left: 01:23:45", "time left label"],
    ["5 left in stock", "5 left in stock", "N left in stock"],
  ];
  it.each(cases)("flags %s", (text, evidence) => {
    const s = scan(`<p id="p">${text}</p>`);
    const f = only(s.urgency, s.doc, "p", URGENCY);
    expect(f.finding.evidence).toBe(evidence);
    expect(text).toContain(evidence);
    expect(s.optin).toEqual([]);
    expect(s.shaming).toEqual([]);
    expect(s.all).toEqual(s.urgency);
  });
});

describe("urgency cue: negative cases (Req 5.12, 5.13)", () => {
  const benign = [
    "Store opens 9:00 to 17:00",
    "Open 9:00 - 17:00 daily, closes at 5:30",
    "3 items in cart",
    "Only 2 steps to finish",
    "Updated 12:30",
    "Free shipping on orders over $50",
    "Thanks for your order",
    "Discount code applied",
    "The clock shows 12:00",
  ];
  it.each(benign)("does not flag %s", (text) => {
    const s = scan(`<p id="p">${text}</p>`);
    expect(s.urgency).toEqual([]);
    expect(s.all).toEqual([]);
  });

  it("does not flag cue text inside style elements", () => {
    const s = scan(`<div id="d"><style>.a:after{content:"Only 3 left"} .b:after{content:"Offer ends in 04:59"}</style></div>`);
    expect(s.urgency).toEqual([]);
  });

  it("skips script, noscript and template content (parsed without sanitizing, ids stamped directly)", () => {
    const html = wrap(
      `<div id="d"><script>var a = "Only 3 left"; var b = "Offer ends in 04:59";</script>` +
        `<noscript>Only 3 left</noscript><template>Offer ends in 04:59</template></div>`,
    );
    const s = scanDoc(parse(stampIds(html)));
    expect(s.urgency).toEqual([]);
    expect(s.all).toEqual([]);
  });
});

describe("urgency cue: boundaries (Req 5.12, 5.13)", () => {
  it("timer without an urgency word is not flagged; with one it is", () => {
    expect(scan(`<p id="p">Meeting at 10:00 sharp</p>`).urgency).toEqual([]);
    const s = scan(`<p id="p">Ends at 10:00</p>`);
    expect(only(s.urgency, s.doc, "p", URGENCY).finding.evidence).toBe("Ends at 10:00");
  });

  it("urgency word without a timer or count is not flagged", () => {
    for (const text of ["Hurry up", "Limited edition", "Last chance", "Act now", "Only a few items", "Sale ends soon"]) {
      expect(scan(`<p id="p">${text}</p>`).urgency, text).toEqual([]);
    }
  });

  it("documented count form: 'only 1 left' fires without a timer or other urgency word, 'only left' does not", () => {
    const one = scan(`<p id="p">only 1 left</p>`);
    expect(only(one.urgency, one.doc, "p", URGENCY).finding.evidence).toBe("only 1 left");
    expect(scan(`<p id="p">only left</p>`).urgency).toEqual([]);
    expect(scan(`<p id="p">left in stock</p>`).urgency).toEqual([]);
  });

  it("a count is not matched inside a longer token", () => {
    expect(scan(`<p id="p">Lonly 3 left</p>`).urgency).toEqual([]);
    expect(scan(`<p id="p">Only 3 leftovers</p>`).urgency).toEqual([]);
  });

  it("a timer is not matched inside a longer digit or colon run", () => {
    expect(scan(`<p id="p">Ends 1:23:45:67</p>`).urgency).toEqual([]);
    expect(scan(`<p id="p">Ends 123:45</p>`).urgency).toEqual([]);
  });

  it("schedule words suppress the timer form but not the count form", () => {
    expect(scan(`<p id="p">Sale ends 10:00, store closes 17:00</p>`).urgency).toEqual([]);
    expect(scan(`<p id="p">Opening hours: ends 10:00</p>`).urgency).toEqual([]);
    expect(scan(`<p id="p">Only 3 left, closes 17:00</p>`).urgency).toHaveLength(1);
  });

  it("matches case-insensitively", () => {
    const s = scan(`<p id="p">OFFER ENDS IN 04:59 - HURRY, ONLY 3 LEFT</p>`);
    expect(only(s.urgency, s.doc, "p", URGENCY).finding.evidence).toBe("ONLY 3 LEFT");
  });

  it("collapses whitespace and newlines in evidence", () => {
    const s = scan(`<p id="p">Only\n   3 \n left</p>`);
    expect(only(s.urgency, s.doc, "p", URGENCY).finding.evidence).toBe("Only 3 left");
  });

  it("uses a space for <br> so words on separate lines still match", () => {
    const s = scan(`<p id="p">Only<br>3<br>left</p>`);
    expect(only(s.urgency, s.doc, "p", URGENCY).finding.evidence).toBe("Only 3 left");
  });

  it("reports one finding on the deepest element, not on its ancestors", () => {
    const s = scan(`<div id="outer"><section id="mid"><p id="inner">Hurry! Only 3 left</p></section></div>`);
    only(s.urgency, s.doc, "inner", URGENCY);
  });

  it("reports the parent when the cue is split across child elements", () => {
    const s = scan(`<div id="outer"><p id="p">Only <b id="b">3</b> left</p></div>`);
    only(s.urgency, s.doc, "p", URGENCY);
  });

  it("two cues on one page give two findings with distinct ids", () => {
    const s = scan(`<p id="a">Only 3 left</p><p id="b">Offer ends in 04:59</p>`);
    expect(s.urgency).toHaveLength(2);
    expect(s.urgency[0]?.finding.id).not.toBe(s.urgency[1]?.finding.id);
    expect(s.urgency.map((l) => l.stampedId)).toEqual([stampedIdOf(s.doc, "a"), stampedIdOf(s.doc, "b")]);
  });

  it("the same text in two elements gives two findings with distinct stampedIds", () => {
    const s = scan(`<p id="a">Only 3 left</p><p id="b">Only 3 left</p>`);
    expect(s.urgency).toHaveLength(2);
    expect(s.urgency[0]?.stampedId).not.toBe(s.urgency[1]?.stampedId);
    expect(new Set(s.all.map((l) => l.finding.id)).size).toBe(2);
  });

  it("exports non-empty term lists", () => {
    expect(MARKETING_TERMS.length).toBeGreaterThan(0);
    expect(URGENCY_WORDS.length).toBeGreaterThan(0);
    expect(CONFIRM_SHAMING_PHRASES.length).toBeGreaterThan(0);
  });
});

describe("finding shape and unstamped input (Req 5.11, 5.14)", () => {
  const body =
    `<label><input type="checkbox" id="c" checked> Send me offers</label>` +
    `<button id="b">No thanks, I don't like saving money</button><p id="p">Only 3 left</p>`;

  it("produces one finding of each rule, all with the required shape", () => {
    const s = scan(body);
    expect(s.all.map((l) => l.finding.ruleId).sort()).toEqual([SHAMING, OPTIN, URGENCY]);
    for (const { finding } of s.all) {
      expect(finding.explanation.startsWith(PREFIX)).toBe(true);
      expect(finding.htmlSnippet.length).toBeGreaterThan(0);
      expect(finding.htmlSnippet.length).toBeLessThanOrEqual(300);
      expect(finding.selector).toMatch(/^[a-z]+#[a-z]$/);
    }
  });

  it("returns [] for every check when elements lack data-pd-id", () => {
    const doc = parse(wrap(body));
    expect(doc.querySelector("[data-pd-id]")).toBeNull();
    expect(findPrecheckedOptInFindings(doc)).toEqual([]);
    expect(findConfirmShamingFindings(doc)).toEqual([]);
    expect(findUrgencyCueFindings(doc)).toEqual([]);
    expect(runDarkPatternChecks(doc)).toEqual([]);
  });
});

describe("determinism and ordering (Req 5.14)", () => {
  const body =
    `<p id="u">Only 3 left</p>` +
    `<label><input type="checkbox" id="c" checked> Send me offers</label>` +
    `<button id="b">No thanks, I don't like saving money, only 2 left</button>`;

  it("two runs on the same document are deeply equal", () => {
    const doc = parse(prepareDocument(wrap(body)));
    expect(runDarkPatternChecks(doc)).toEqual(runDarkPatternChecks(doc));
    expect(runDarkPatternChecks(doc).length).toBeGreaterThan(0);
  });

  it("sorts by numeric stampedId, then ruleId", () => {
    const s = scan(body);
    const ids = s.all.map((l) => Number(l.stampedId));
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
    const sameElement = s.all.filter((l) => l.stampedId === stampedIdOf(s.doc, "b"));
    expect(sameElement.map((l) => l.finding.ruleId)).toEqual([SHAMING, URGENCY]);
    expect(s.all.map((l) => l.stampedId)).toEqual(
      [stampedIdOf(s.doc, "u"), stampedIdOf(s.doc, "c"), stampedIdOf(s.doc, "b"), stampedIdOf(s.doc, "b")]
        .sort((a, b) => Number(a) - Number(b)),
    );
  });

  it("orders numerically, not lexically, once ids pass 9", () => {
    const filler = "<span></span>".repeat(12);
    const s = scan(`${filler}<p id="a">Only 3 left</p>${filler}<p id="b">Only 4 left</p>`);
    expect(s.all.map((l) => l.finding.evidence)).toEqual(["Only 3 left", "Only 4 left"]);
    expect(Number(s.all[0]?.stampedId)).toBeLessThan(Number(s.all[1]?.stampedId));
  });
});
