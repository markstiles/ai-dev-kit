/**
 * Compute a CSS clamp() value for fluid typography.
 *
 * Formula (viewport-based linear interpolation):
 *   slope              = (maxSize - minSize) / (maxWidth - minWidth)
 *   yAxisIntersection  = minSize - (slope × minWidth)
 *   preferred          = yAxisIntersection rem + (slope × 100) vw
 *
 * All sizes and widths must be in rem.
 *
 * Result: clamp(<minSize>rem, calc(<y>rem + <slope*100>vw), <maxSize>rem)
 */

export interface FluidClampInput {
  minSizeRem: number;
  maxSizeRem: number;
  minWidthRem: number;
  maxWidthRem: number;
}

export function computeFluidClamp({
  minSizeRem,
  maxSizeRem,
  minWidthRem,
  maxWidthRem,
}: FluidClampInput): string {
  if (minWidthRem === maxWidthRem) {
    throw new Error(
      `Fluid clamp cannot be computed: minWidthRem and maxWidthRem are equal (${minWidthRem}).`
    );
  }

  const slope = (maxSizeRem - minSizeRem) / (maxWidthRem - minWidthRem);
  const y = minSizeRem - slope * minWidthRem;

  const minStr = formatRem(minSizeRem);
  const maxStr = formatRem(maxSizeRem);
  const yStr = formatRem(y);
  const slopeVwStr = formatVw(slope * 100);

  // Omit calc() wrapper if the preferred value has no rem offset (y ≈ 0).
  const preferred =
    Math.abs(y) < 0.00005
      ? slopeVwStr
      : `calc(${yStr} + ${slopeVwStr})`;

  return `clamp(${minStr}, ${preferred}, ${maxStr})`;
}

function formatRem(value: number): string {
  // Trim trailing zeros to 4 decimal places.
  const str = value.toFixed(4).replace(/\.?0+$/, '');
  return `${str}rem`;
}

function formatVw(value: number): string {
  const str = value.toFixed(4).replace(/\.?0+$/, '');
  return `${str}vw`;
}
