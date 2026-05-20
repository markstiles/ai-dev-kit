/**
 * Convert a Figma lineHeight value (raw px) to a rem string.
 *
 * Phase 1 implementation matches the existing CSS convention: emit
 * line-heights as rem at the configurable base. A future phase may add
 * unitless-multiplier support if Figma starts emitting ratios.
 */

import { convertDimensionToRem, type DimensionOptions } from './dimension';

export function convertLineHeight(
  px: number,
  options: DimensionOptions = {}
): string {
  return convertDimensionToRem(px, options);
}
