/** WCAG 2.x contrast helpers and the declared design-token text pairs. */

const HEX_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function parseHex(hex: string): [number, number, number] {
  if (!HEX_PATTERN.test(hex)) {
    throw new Error(`Invalid hex color "${hex}". Expected #RGB or #RRGGBB.`);
  }
  const digits =
    hex.length === 4
      ? hex
          .slice(1)
          .split("")
          .map((c) => c + c)
          .join("")
      : hex.slice(1);
  return [
    parseInt(digits.slice(0, 2), 16),
    parseInt(digits.slice(2, 4), 16),
    parseInt(digits.slice(4, 6), 16),
  ];
}

function linearize(channel: number): number {
  const s = channel / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

/** WCAG relative luminance in [0, 1] for a #RGB or #RRGGBB color. */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex);
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

/** WCAG contrast ratio in [1, 21]. Symmetric; 1 for identical colors. */
export function contrastRatio(hexA: string, hexB: string): number {
  const a = relativeLuminance(hexA);
  const b = relativeLuminance(hexB);
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}

export interface TokenPair {
  name: string;
  fg: string;
  bg: string;
}

/*
 * Values mirror src/styles/tokens.css.
 * Focus yellow (#FDE047) is excluded: it is used only as the 3px focus outline,
 * which is a non-text indicator, not interface text.
 * No dark-text-on-accent pair is declared because the UI does not use one.
 */
const BACKGROUNDS = [
  { name: "background", hex: "#09090B" },
  { name: "surface 1", hex: "#111114" },
  { name: "surface 2", hex: "#18181C" },
] as const;

const TEXT_COLORS = [
  { name: "main text", hex: "#F4F4F5" },
  { name: "muted text", hex: "#A1A1AA" },
  { name: "Poltergeist violet", hex: "#A78BFA" },
  { name: "Banshee cyan", hex: "#22D3EE" },
  { name: "Mimic crimson", hex: "#FB7185" },
  { name: "warning amber", hex: "#F59E0B" },
  { name: "success green", hex: "#34D399" },
] as const;

/** Every foreground/background pair used for interface text. */
export const DESIGN_TOKEN_TEXT_PAIRS: readonly TokenPair[] = TEXT_COLORS.flatMap(
  (fg) =>
    BACKGROUNDS.map((bg) => ({
      name: `${fg.name} on ${bg.name}`,
      fg: fg.hex,
      bg: bg.hex,
    })),
);
