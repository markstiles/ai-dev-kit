/**
 * Convert a pixel value to a rem string at a configurable base.
 *
 * Used for fontSize, lineHeight, spacing, radius, breakpoint, container,
 * width, height, min-width, max-width, letter-spacing, blur, border-width.
 */

export interface DimensionOptions {
  /** Base font size in px. Defaults to 16. */
  remBase?: number;
}

export function convertDimensionToRem(
  px: number,
  options: DimensionOptions = {}
): string {
  const base = options.remBase ?? 16;
  if (px === 0) return '0';
  const rem = px / base;
  // Strip trailing zeros to match human-written CSS.
  return `${stripTrailingZeros(rem)}rem`;
}

/**
 * Render a raw pixel value as a literal rem string. This is the same as
 * `convertDimensionToRem`, but exposed under a clearer name for the
 * "literal in inline.css" rule (containers, breakpoints).
 */
export function convertDimensionToLiteralRem(
  px: number,
  options: DimensionOptions = {}
): string {
  return convertDimensionToRem(px, options);
}

function stripTrailingZeros(n: number): string {
  // Use 6 decimals max to avoid floating-point noise (16 / 16 = 1).
  return parseFloat(n.toFixed(6)).toString();
}
