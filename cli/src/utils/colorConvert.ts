import { parse, converter } from 'culori';

const toOklch = converter('oklch');

export interface OklchResult {
  /** OKLCH CSS string in VXA format: `oklch(L% C H)` */
  oklch: string;
  /** Raw lightness 0–1 */
  l: number;
  /** Raw chroma */
  c: number;
  /** Raw hue in degrees (0 for achromatic) */
  h: number;
  /** Alpha channel 0–1 (undefined = fully opaque) */
  alpha?: number;
}

/**
 * Number of decimal places for each OKLCH component in VXA theme files.
 *
 * - L (lightness): 4 decimals on the percentage (e.g., 55.7917%)
 * - C (chroma):    4 decimals (e.g., 0.2100)
 * - H (hue):       4 decimals (e.g., 23.2708)
 */
const PRECISION = { l: 4, c: 4, h: 4 } as const;

/**
 * Convert a CSS color string to VXA-formatted OKLCH.
 *
 * Accepts any format culori can parse: hex (#rgb, #rrggbb, #rrggbbaa),
 * rgb(), hsl(), oklch(), named colors, etc.
 *
 * Returns `undefined` if the input cannot be parsed.
 *
 * @example
 * ```ts
 * hexToOklch('#d31f32')
 * // → { oklch: 'oklch(55.7917% 0.21 23.2708)', l: 0.5579, c: 0.21, h: 23.2708 }
 *
 * hexToOklch('#ffffff')
 * // → { oklch: 'oklch(100% 0 0)', l: 1, c: 0, h: 0 }
 *
 * hexToOklch('rgba(255, 0, 0, 0.5)')
 * // → { oklch: 'oklch(62.7955% 0.2577 29.2339 / 0.5)', ... alpha: 0.5 }
 * ```
 */
export function hexToOklch(input: string): OklchResult | undefined {
  const color = parse(input);
  if (!color) return undefined;

  const oklch = toOklch(color);

  const l = round(oklch.l * 100, PRECISION.l);
  const c = round(oklch.c, PRECISION.c);
  // Achromatic colors have undefined hue — normalise to 0
  const h = oklch.h != null ? round(oklch.h, PRECISION.h) : 0;
  const alpha = oklch.alpha != null && oklch.alpha < 1
    ? round(oklch.alpha, PRECISION.c)
    : undefined;

  let css: string;
  if (alpha != null) {
    css = `oklch(${l}% ${c} ${h} / ${alpha})`;
  } else {
    css = `oklch(${l}% ${c} ${h})`;
  }

  return {
    oklch: css,
    l: oklch.l,
    c: oklch.c,
    h: oklch.h ?? 0,
    alpha,
  };
}

/**
 * Batch-convert an array of hex strings.
 * Returns a Map from input → OKLCH CSS string.
 * Skips inputs that cannot be parsed.
 */
export function batchHexToOklch(inputs: string[]): Map<string, string> {
  const results = new Map<string, string>();
  for (const input of inputs) {
    const result = hexToOklch(input);
    if (result) {
      results.set(input, result.oklch);
    }
  }
  return results;
}

/** Round to `d` decimal places without trailing zeros. */
function round(value: number, d: number): number {
  return parseFloat(value.toFixed(d));
}
