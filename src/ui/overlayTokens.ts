import type { OverlayTokens } from "../engine/overlay";

const TOKEN_VARIABLES: Record<keyof OverlayTokens, string> = {
  poltergeist: "--color-poltergeist",
  banshee: "--color-banshee",
  mimic: "--color-mimic",
  text: "--color-text",
  surface: "--color-surface-2",
  focus: "--color-focus",
};

/** Reads the overlay colors from the app's CSS variables. A missing variable is an error, never a fallback color. */
export function readOverlayTokens(root: Element, view: Window): OverlayTokens {
  const style = view.getComputedStyle(root);
  const read = (key: keyof OverlayTokens): string => {
    const name = TOKEN_VARIABLES[key];
    const value = style.getPropertyValue(name).trim();
    if (value === "") {
      throw new Error(`Overlay token ${name} is not defined.`);
    }
    return value;
  };
  return {
    poltergeist: read("poltergeist"),
    banshee: read("banshee"),
    mimic: read("mimic"),
    text: read("text"),
    surface: read("surface"),
    focus: read("focus"),
  };
}
