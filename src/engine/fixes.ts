/**
 * Static suggested-fix text, looked up by rule ID.
 * Nothing here is generated from page content. Bracketed placeholders such as
 * [describe the image] must be replaced by the developer.
 */

const FIXES: ReadonlyMap<string, string> = new Map<string, string>([
  // axe-core rules
  [
    "image-alt",
    'Give every meaningful image a text alternative. Use an empty alt for purely decorative images.\n<img src="[image path]" alt="[describe the image]">\n<img src="[image path]" alt="">',
  ],
  [
    "label",
    'Associate each form field with a visible label.\n<label for="[field id]">[visible label text]</label>\n<input id="[field id]" type="[input type]">',
  ],
  [
    "color-contrast",
    "Change the text color or the background color so the contrast ratio reaches at least 4.5:1 for normal text and 3:1 for large text.\ncolor: [darker or lighter text color];\nbackground-color: [background color];",
  ],
  [
    "button-name",
    'Give every button an accessible name through visible text, aria-label, or aria-labelledby.\n<button type="button">[visible button text]</button>',
  ],
  [
    "link-name",
    'Give every link text that a screen reader can announce.\n<a href="[destination]">[visible link text]</a>',
  ],
  [
    "html-has-lang",
    'Set the page language on the root element.\n<html lang="[language code]">',
  ],
  [
    "document-title",
    "Add a non-empty title inside the document head.\n<title>[page title]</title>",
  ],
  [
    "input-image-alt",
    'Give each image button a text alternative that describes its action.\n<input type="image" src="[image path]" alt="[describe the button action]">',
  ],
  [
    "select-name",
    'Associate each select element with a visible label.\n<label for="[select id]">[visible label text]</label>\n<select id="[select id]">...</select>',
  ],
  [
    "aria-allowed-attr",
    "Remove ARIA attributes that the element's role does not support, or change the role to one that supports them. Check the ARIA specification for the allowed attributes of the role.",
  ],
  [
    "aria-required-attr",
    'Add every ARIA attribute that the element\'s role requires.\n<div role="[role]" [required aria attribute]="[value]">',
  ],
  [
    "aria-valid-attr",
    "Correct or remove ARIA attributes whose names are misspelled or do not exist. Valid names start with aria- and are listed in the ARIA specification.",
  ],
  [
    "aria-valid-attr-value",
    'Change each ARIA attribute value to one the attribute allows, for example true or false, or the id of an element that exists in the page.\n[aria attribute]="[valid value]"',
  ],
  [
    "aria-roles",
    'Replace invalid role values with a valid ARIA role, or remove the role if a native HTML element already provides the meaning.\n<div role="[valid role]">',
  ],
  [
    "duplicate-id",
    'Make every id value unique within the page.\n<div id="[unique id]">',
  ],
  [
    "landmark-one-main",
    "Wrap the primary content of the page in exactly one main landmark.\n<main>\n  [primary page content]\n</main>",
  ],
  [
    "region",
    "Place page content inside landmark elements such as header, nav, main, and footer so assistive technology users can move between regions.\n<header>[site header]</header>\n<main>[primary page content]</main>\n<footer>[site footer]</footer>",
  ],
  [
    "page-has-heading-one",
    "Add one level-one heading that names the page.\n<h1>[page heading text]</h1>",
  ],
  [
    "heading-order",
    "Order headings so levels increase by one at a time, for example h2 followed by h3, not h2 followed by h4. Choose the level by document structure, not by visual size.",
  ],
  [
    "empty-heading",
    "Give each heading text content, or remove the heading element if it is not needed.\n<h2>[heading text]</h2>",
  ],
  [
    "list",
    "Place only li elements (or script and template elements) directly inside ul and ol.\n<ul>\n  <li>[item text]</li>\n</ul>",
  ],
  [
    "listitem",
    "Place each li element directly inside a ul or ol parent.\n<ul>\n  <li>[item text]</li>\n</ul>",
  ],
  [
    "meta-viewport",
    'Allow users to zoom. Remove user-scalable=no and any restrictive maximum-scale value from the viewport meta element.\n<meta name="viewport" content="width=device-width, initial-scale=1">',
  ],

  // axe keyboard and focus rules
  [
    "tabindex",
    'Remove tabindex values greater than 0 and rely on source order for tab order. Use tabindex="0" or tabindex="-1" only where needed.\n<div tabindex="0">',
  ],
  [
    "focus-order-semantics",
    "Give elements in the focus order an appropriate interactive role, or use a native interactive element such as a button or a link instead.\n<button type=\"button\">[visible button text]</button>",
  ],
  [
    "scrollable-region-focusable",
    'Make each scrollable region reachable by keyboard, for example by adding tabindex="0" and an accessible name, or by including a focusable element inside it.\n<div tabindex="0" role="region" aria-label="[region name]">',
  ],
  [
    "nested-interactive",
    "Do not place interactive elements inside controls that already handle interaction, such as a button inside a button or a link inside an element with role=\"button\". Restructure so each control stands alone.",
  ],
  [
    "frame-focusable-content",
    'Remove tabindex="-1" from frames whose content contains focusable elements, or make sure the content is reachable by keyboard another way.',
  ],
  [
    "accesskeys",
    "Make each accesskey value unique within the page, or remove accesskey and use a documented keyboard shortcut that does not conflict with browser or assistive technology shortcuts.",
  ],

  // PhantomDOM keyboard checks
  [
    "phantom-positive-tabindex",
    'Remove the positive tabindex value and let source order set the tab order. Reorder the HTML if the order is wrong.\n<div tabindex="0">',
  ],
  [
    "phantom-role-not-focusable",
    'Make the element reachable by keyboard. Prefer a native element that is focusable by default, or add tabindex="0" together with key handlers.\n<button type="button">[visible button text]</button>',
  ],

  // PhantomDOM dark-pattern heuristics (possible patterns, verify manually)
  [
    "phantom-prechecked-optin",
    'Possible pattern: heuristic, verify manually. If you confirm that a consent or marketing option is selected by default, consider leaving it unchecked so people opt in themselves.\n<input type="checkbox" id="[option id]">\n<label for="[option id]">[visible label text]</label>',
  ],
  [
    "phantom-confirm-shaming",
    "Possible pattern: heuristic, verify manually. If you confirm that the decline option is worded to make people feel guilty or embarrassed, consider replacing it with neutral wording that states the choice plainly.\n[neutral decline text]",
  ],
  [
    "phantom-urgency-cue",
    "Possible pattern: heuristic, verify manually. If you confirm that the urgency or scarcity wording is not backed by real, current information, consider removing it or replacing it with accurate, verifiable wording.\n[accurate availability or timing text]",
  ],
]);

export const KNOWN_FIX_RULE_IDS: readonly string[] = Array.from(FIXES.keys());

export const FALLBACK_FIX =
  "No suggested fix is available for this rule. Read the rule's help text and the evidence for this finding, then fix the element manually.";

export function suggestedFixFor(ruleId: string): string {
  return FIXES.get(ruleId) ?? FALLBACK_FIX;
}
