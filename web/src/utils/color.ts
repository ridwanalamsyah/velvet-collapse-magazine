/** Convert a #rgb or #rrggbb hex string to a space-separated "r g b" triplet
 * for use with the `--accent-rgb` CSS variable. Returns null when invalid. */
export function hexToRgbTriplet(hex?: string): string | null {
  if (!hex) return null;
  const m = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h, 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
}

type RGB = [number, number, number];

function luminance([r, g, b]: RGB): number {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrastRatio(a: RGB, b: RGB): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Nudges an editor-chosen colour towards black (light theme) or white (dark
 * theme) just far enough to reach WCAG AA contrast (4.5:1) on that
 * background, so any accent picked in Studio stays readable as text.
 */
export function readableOn(color: RGB, background: RGB, min = 4.5): RGB {
  const target: RGB = luminance(background) > 0.5 ? [0, 0, 0] : [255, 255, 255];
  for (let t = 0; t <= 1; t += 0.05) {
    const mixed = color.map((c, i) => Math.round(c + (target[i] - c) * t)) as RGB;
    if (contrastRatio(mixed, background) >= min) return mixed;
  }
  return target;
}

const PAPER_LIGHT: RGB = [255, 255, 255];
const PAPER_DARK: RGB = [13, 13, 13];

/**
 * CSS variables for a per-edition accent colour: one readable variant for each
 * theme. index.css picks the right one under `[data-edition-accent]`.
 */
export function editionAccentVars(hex?: string): Record<string, string> | undefined {
  const triplet = hexToRgbTriplet(hex);
  if (!triplet) return undefined;
  const rgb = triplet.split(" ").map(Number) as RGB;
  return {
    "--edition-accent-light": readableOn(rgb, PAPER_LIGHT).join(" "),
    "--edition-accent-dark": readableOn(rgb, PAPER_DARK).join(" "),
  };
}
