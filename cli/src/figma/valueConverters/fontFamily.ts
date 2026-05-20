/**
 * Map a Figma fontFamily token to a runtime `var(--g-font-{slug})` reference.
 *
 * The slug comes from the variable name's path segment after `fontFamily/`,
 * not from the family value itself. This matches the SKILL spec, which sets
 * up `--g-font-heading`, `--g-font-body`, etc. in `FontContext.tsx` and
 * remaps them at runtime per active brand.
 *
 * Example: variable name `fontFamily/heading` → `var(--g-font-heading)`.
 */

export interface FontFamilyOptions {
  /** Runtime CSS variable prefix. Defaults to `g-font`. */
  runtimePrefix?: string;
}

export function convertFontFamily(
  variableName: string,
  options: FontFamilyOptions = {}
): string {
  const prefix = options.runtimePrefix ?? 'g-font';
  const slug = variableName.replace(/^fontFamily\//, '');
  if (!slug) {
    throw new Error(
      `Invalid fontFamily variable name '${variableName}' — expected 'fontFamily/{slug}'.`
    );
  }
  return `var(--${prefix}-${kebabize(slug)})`;
}

function kebabize(input: string): string {
  return input
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[\s_]+/g, '-')
    .toLowerCase();
}
