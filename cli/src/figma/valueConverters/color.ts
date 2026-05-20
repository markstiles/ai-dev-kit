/**
 * Convert a Figma RGBA color (channels in 0–1) to the VXA OKLCH CSS string.
 *
 * Reuses the canonical `hexToOklch` utility — do NOT reimplement OKLCH math.
 */

import { hexToOklch } from '../../utils/colorConvert';
import type { RawColorValue } from '../tokenSchema';

export function convertColor(value: RawColorValue): string {
  // Convert 0–1 channels to a hex string culori can parse.
  const r = clampChannel(value.r);
  const g = clampChannel(value.g);
  const b = clampChannel(value.b);
  const alpha = value.a;

  const input =
    alpha != null && alpha < 1
      ? `rgba(${r}, ${g}, ${b}, ${alpha})`
      : `rgb(${r}, ${g}, ${b})`;

  const result = hexToOklch(input);
  if (!result) {
    throw new Error(
      `Failed to convert color value to OKLCH: ${JSON.stringify(value)}`
    );
  }
  return result.oklch;
}

function clampChannel(c: number): number {
  return Math.max(0, Math.min(255, Math.round(c * 255)));
}
