/**
 * Small color helpers for a response's primary color: the result tints its
 * box and sub-response buttons with it, and needs a shade of it that text can
 * be set in. Pure, so the server, the admin preview and tests share it.
 */

type Rgb = [number, number, number];

const HEX = /^#([0-9a-f]{6})$/i;

export function parseHex(hex: string): Rgb | null {
  const m = HEX.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function toHex([r, g, b]: Rgb): string {
  return `#${[r, g, b].map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, "0")).join("")}`;
}

/** WCAG relative luminance. */
function luminance([r, g, b]: Rgb): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG contrast ratio between two colors (1–21). */
export function contrastRatio(a: string, b: string): number {
  const [x, y] = [parseHex(a), parseHex(b)];
  if (!x || !y) return 1;
  const [l1, l2] = [luminance(x), luminance(y)].sort((p, q) => q - p);
  return (l1 + 0.05) / (l2 + 0.05);
}

/** `hex` at `alpha` (0–1) laid over `base` (default white), as a solid color. */
export function mixOver(hex: string, alpha: number, base = "#ffffff"): string {
  const [c, w] = [parseHex(hex), parseHex(base)];
  if (!c || !w) return base;
  return toHex(c.map((v, i) => v * alpha + w[i] * (1 - alpha)) as Rgb);
}

/** The default tint behind a colored response (box, then buttons on top). */
export const ACCENT_TINT = 0.1;

/**
 * Where text in a response's color sits on the darkest background: an open
 * (or hovered) sub-response button — its 80% highlight on the button's 10% tint,
 * inside the response box's 10%. Matches --pltq-accent-tint in globals.css.
 */
export function accentBackground(hex: string): string {
  const box = mixOver(hex, ACCENT_TINT);
  const button = mixOver(hex, ACCENT_TINT, box);
  return mixOver(hex, ACCENT_TINT * 0.8, button);
}

/**
 * The color, darkened just enough (same hue) for text to reach `ratio`
 * against `background` — 4.5:1 is WCAG AA for normal text. Dark colors come
 * back unchanged.
 */
export function readableShade(hex: string, background = accentBackground(hex), ratio = 4.5): string {
  const rgb = parseHex(hex);
  if (!rgb) return hex;
  const original = toHex(rgb);
  if (contrastRatio(original, background) >= ratio) return original;
  for (let k = 0.95; k > 0; k -= 0.05) {
    const shade = toHex(rgb.map((c) => c * k) as Rgb);
    if (contrastRatio(shade, background) >= ratio) return shade;
  }
  return "#000000";
}
