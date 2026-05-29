/**
 * Convert a Figma lineHeight value (raw px) to a CSS rem value.
 *
 * All line-height tokens are initially emitted as rem. Post-processing in
 * cssEmitter.ts (`injectLineHeightDeclarations`) then replaces semantic fluid
 * line-height values with unitless ratios computed as:
 *
 *   unitless = lineHeightRem / maxFontSizeRem
 *
 * using one of three strategies (Case 1/2/3).
 */

import { convertDimensionToRem, type DimensionOptions } from './dimension';

export function convertLineHeight(
  px: number,
  options: DimensionOptions & { variableName?: string } = {}
): string {
  return convertDimensionToRem(px, options);
}
