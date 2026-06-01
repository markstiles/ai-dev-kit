/**
 * Theme doc generator — parses brand-a.css and inline.css to produce
 * deterministic token tables for `*.instructions.md` generation.
 *
 * Single source of truth: the generated CSS files.
 * No Figma connection required; no figma-tokens.json dependency.
 */

import { converter, parse as culoriParse } from 'culori';

const toRgb = converter('rgb');
import fs from 'fs';
import path from 'path';

// ─── Row types ────────────────────────────────────────────────────────────────

export interface ColorRow {
  token: string;           // "primary"
  cssVar: string;          // "--vxa-color-primary"
  tailwindClasses: string; // "bg-primary / text-primary / border-primary"
  oklch: string;           // "oklch(57.71% 0.2152 27.33)"
  hex: string;             // "#dc2626"
}

export interface SpacingRow {
  token: string;  // "4"
  cssVar: string; // "--vxa-spacing-4"
  tailwind: string; // "p-4 / gap-4 / m-4"
  rem: string;    // "1rem"
  px: string;     // "16px"
}

export interface RadiusRow {
  token: string;  // "lg"
  cssVar: string; // "--vxa-radius-lg"
  tailwind: string; // "rounded-lg"
  rem: string;    // "0.5rem"
  px: string;     // "8px"
}

export interface FontSizeRow {
  tailwindClass: string; // e.g. "text-heading-a" (project-specific)
  cssVar: string;        // e.g. "--vxa-font-size-heading-a"
  clampValue: string;    // "clamp(0.875rem, ..., 1rem)"
  min: string;           // "0.875rem"
  max: string;           // "1rem"
  lineHeight: string;    // "1.375rem" or unitless "1.25" or "—" if not defined
}

export interface FontFamilyRow {
  role: string;    // "heading"
  cssVar: string;  // e.g. "--vxa-font-family-heading"
  tailwind: string; // "font-heading"
  value: string;   // "'Inter', sans-serif"
}

export interface FontWeightRow {
  token: string;   // "bold"
  cssVar: string;  // e.g. "--vxa-font-weight-bold"
  tailwind: string; // "font-bold"
  value: string;   // "700"
}

export interface LetterSpacingRow {
  token: string;   // "tight"
  cssVar: string;  // "--vxa-letter-spacing-tight"
  tailwind: string; // "tracking-tight"
  value: string;   // "-0.025rem"
}

export interface ContainerRow {
  token: string;    // "lg"
  cssVar: string;   // "--vxa-container-lg"
  tailwind: string; // "max-w-lg"
  rem: string;      // "64rem"
  px: string;       // "1024px"
}

export interface RawTokenRow {
  token: string;
  cssVar: string;
  tailwind: string;
  value: string;
}

export interface ThemeDocs {
  colors: ColorRow[];
  spacing: SpacingRow[];
  radius: RadiusRow[];
  containers: ContainerRow[];
  fontSizes: FontSizeRow[];
  allFontSizeTokens: RawTokenRow[];
  lineHeightTokens: RawTokenRow[];
  fontFamilies: FontFamilyRow[];
  fontWeights: FontWeightRow[];
  letterSpacing: LetterSpacingRow[];
  widths: RawTokenRow[];
  heights: RawTokenRow[];
  maxWidths: RawTokenRow[];
  minWidths: RawTokenRow[];
  themeName: string;
  fileKey: string;
  generatedDate: string;
}

// ─── CSS parsers ──────────────────────────────────────────────────────────────

/** Extract all `--vxa-NAME: VALUE` declarations from brand CSS. */
export function parseVxaTokens(css: string): Map<string, string> {
  const map = new Map<string, string>();
  const re = /--vxa-([\w-]+)\s*:\s*([^;]+?)\s*;/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(css)) !== null) {
    map.set(m[1], m[2].trim());
  }
  return map;
}

/**
 * Extract `--PROP: var(--vxa-VARNAME)` mappings from inline.css.
 * Returns Map<tailwindPropName, "vxa-varname"> e.g. "color-primary" → "vxa-color-primary".
 */
export function parseInlineMappings(css: string): Map<string, string> {
  const map = new Map<string, string>();
  const re = /--([\w-]+)\s*:\s*var\(--(vxa-[\w-]+)\)\s*;/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(css)) !== null) {
    map.set(m[1], m[2]);
  }
  return map;
}

// ─── Value converters ─────────────────────────────────────────────────────────

export function oklchToHex(value: string): string {
  const color = culoriParse(value);
  if (!color) return '—';
  const rgb = toRgb(color);
  if (!rgb) return '—';
  const r = Math.round((rgb.r ?? 0) * 255).toString(16).padStart(2, '0');
  const g = Math.round((rgb.g ?? 0) * 255).toString(16).padStart(2, '0');
  const b = Math.round((rgb.b ?? 0) * 255).toString(16).padStart(2, '0');
  return `#${r}${g}${b}`;
}

export function remToPx(rem: string): string {
  const match = rem.match(/^(-?[\d.]+)rem$/);
  if (!match) return '—';
  const px = parseFloat(match[1]) * 16;
  return `${px % 1 === 0 ? px : parseFloat(px.toFixed(2))}px`;
}

function extractClampMin(clamp: string): string {
  const m = clamp.match(/^clamp\(([\d.]+rem)/);
  return m ? m[1] : '—';
}

function extractClampMax(clamp: string): string {
  const m = clamp.match(/,\s*([\d.]+rem)\)$/);
  return m ? m[1] : '—';
}

// ─── Row builders ─────────────────────────────────────────────────────────────

function inferColorTailwindClasses(tokenName: string): string {
  if (tokenName.endsWith('-foreground')) return `text-${tokenName}`;
  if (tokenName.endsWith('-hover') || tokenName.endsWith('-overlay')) return `bg-${tokenName}`;
  if (tokenName === 'ring') return `ring-${tokenName}`;
  if (tokenName === 'border') return `border-${tokenName}`;
  return `bg-${tokenName} / text-${tokenName} / border-${tokenName}`;
}

export function buildColorRows(
  vxaTokens: Map<string, string>,
  inlineMapping: Map<string, string>
): ColorRow[] {
  const rows: ColorRow[] = [];
  for (const [inlineProp, vxaRef] of inlineMapping.entries()) {
    if (!inlineProp.startsWith('color-')) continue;
    const tokenName = inlineProp.slice('color-'.length);
    const vxaKey = vxaRef.slice('vxa-'.length); // "color-primary"
    const value = vxaTokens.get(vxaKey);
    if (!value) continue;
    const isOklch = value.startsWith('oklch(');
    rows.push({
      token: tokenName,
      cssVar: `--vxa-${vxaKey}`,
      tailwindClasses: inferColorTailwindClasses(tokenName),
      oklch: isOklch ? value : '—',
      hex: isOklch ? oklchToHex(value) : value,
    });
  }
  return rows;
}

export function buildSpacingRows(
  vxaTokens: Map<string, string>,
  inlineMapping: Map<string, string>
): SpacingRow[] {
  const rows: SpacingRow[] = [];
  for (const [inlineProp, vxaRef] of inlineMapping.entries()) {
    if (!inlineProp.startsWith('spacing-')) continue;
    // Exclude sizing tokens sourced from max-width/height/min-width collections
    if (
      vxaRef.startsWith('vxa-max-width-') ||
      vxaRef.startsWith('vxa-min-width-') ||
      vxaRef.startsWith('vxa-height-')
    ) continue;
    const tokenName = inlineProp.slice('spacing-'.length);
    const vxaKey = vxaRef.slice('vxa-'.length);
    const value = vxaTokens.get(vxaKey);
    if (!value) continue;
    rows.push({
      token: tokenName,
      cssVar: `--vxa-${vxaKey}`,
      tailwind: `p-${tokenName} / gap-${tokenName} / m-${tokenName}`,
      rem: value,
      px: remToPx(value),
    });
  }
  return rows;
}

export function buildRadiusRows(
  vxaTokens: Map<string, string>,
  inlineMapping: Map<string, string>
): RadiusRow[] {
  const rows: RadiusRow[] = [];
  for (const [inlineProp, vxaRef] of inlineMapping.entries()) {
    if (!inlineProp.startsWith('radius-')) continue;
    const tokenName = inlineProp.slice('radius-'.length);
    const vxaKey = vxaRef.slice('vxa-'.length);
    const value = vxaTokens.get(vxaKey);
    if (!value) continue;
    rows.push({
      token: tokenName,
      cssVar: `--vxa-${vxaKey}`,
      tailwind: `rounded-${tokenName}`,
      rem: value,
      px: remToPx(value),
    });
  }
  return rows;
}

export function buildFontSizeRows(
  vxaTokens: Map<string, string>,
  inlineMapping: Map<string, string>
): FontSizeRow[] {
  const rows: FontSizeRow[] = [];
  const seen = new Set<string>();
  for (const [inlineProp, vxaRef] of inlineMapping.entries()) {
    // Skip companion --line-height properties
    if (inlineProp.includes('--line-height')) continue;
    // Detect font-size utilities by the CSS variable they map to (not by class prefix)
    const vxaKey = vxaRef.slice('vxa-'.length); // e.g., "font-size-heading-a"
    if (!vxaKey.startsWith('font-size-')) continue;
    // Skip min/max companion entries — these are raw bounds, not utility classes
    if (inlineProp.endsWith('-min') || inlineProp.endsWith('-max')) continue;
    if (seen.has(inlineProp)) continue;
    seen.add(inlineProp);
    const value = vxaTokens.get(vxaKey) ?? '—';
    const minValue = vxaTokens.get(`${vxaKey}-min`) ?? extractClampMin(value);
    const maxValue = vxaTokens.get(`${vxaKey}-max`) ?? extractClampMax(value);
    // Look up line-height via the companion inline mapping entry
    const lhRef = inlineMapping.get(`${inlineProp}--line-height`);
    const lhValue = lhRef
      ? (vxaTokens.get(lhRef.slice('vxa-'.length)) ?? '—')
      : '—';
    rows.push({
      tailwindClass: inlineProp, // e.g., "text-heading-a" (prefix-agnostic)
      cssVar: `--vxa-${vxaKey}`,
      clampValue: value,
      min: minValue,
      max: maxValue,
      lineHeight: lhValue,
    });
  }
  return rows;
}

export function buildFontFamilyRows(
  vxaTokens: Map<string, string>,
  inlineMapping: Map<string, string>
): FontFamilyRow[] {
  const rows: FontFamilyRow[] = [];
  for (const [inlineProp, vxaRef] of inlineMapping.entries()) {
    if (!inlineProp.startsWith('font-')) continue;
    if (inlineProp.startsWith('font-weight-')) continue;
    const role = inlineProp.slice('font-'.length);
    const vxaKey = vxaRef.slice('vxa-'.length);
    if (!vxaKey.startsWith('font-family-')) continue;
    const value = vxaTokens.get(vxaKey) ?? '—';
    rows.push({ role, cssVar: `--vxa-${vxaKey}`, tailwind: `font-${role}`, value });
  }
  return rows;
}

const WEIGHT_TAILWIND_MAP: Record<string, string> = {
  thin: 'font-thin',
  extralight: 'font-extralight',
  light: 'font-light',
  normal: 'font-normal',
  medium: 'font-medium',
  semibold: 'font-semibold',
  bold: 'font-bold',
  extrabold: 'font-extrabold',
  black: 'font-black',
};

export function buildFontWeightRows(
  vxaTokens: Map<string, string>,
  inlineMapping: Map<string, string>
): FontWeightRow[] {
  const rows: FontWeightRow[] = [];
  for (const [inlineProp, vxaRef] of inlineMapping.entries()) {
    if (!inlineProp.startsWith('font-weight-')) continue;
    const tokenName = inlineProp.slice('font-weight-'.length);
    const vxaKey = vxaRef.slice('vxa-'.length);
    const value = vxaTokens.get(vxaKey) ?? '—';
    rows.push({
      token: tokenName,
      cssVar: `--vxa-${vxaKey}`,
      tailwind: WEIGHT_TAILWIND_MAP[tokenName] ?? `font-weight-${tokenName}`,
      value,
    });
  }
  return rows;
}

export function buildContainerRows(
  vxaTokens: Map<string, string>
): ContainerRow[] {
  const rows: ContainerRow[] = [];
  for (const [key, value] of vxaTokens.entries()) {
    if (!key.startsWith('container-')) continue;
    const tokenName = key.slice('container-'.length);
    rows.push({
      token: tokenName,
      cssVar: `--vxa-${key}`,
      tailwind: `max-w-${tokenName}`,
      rem: value,
      px: remToPx(value),
    });
  }
  return rows;
}

export function buildLetterSpacingRows(
  vxaTokens: Map<string, string>,
  inlineMapping: Map<string, string>
): LetterSpacingRow[] {
  const rows: LetterSpacingRow[] = [];
  for (const [inlineProp, vxaRef] of inlineMapping.entries()) {
    if (!inlineProp.startsWith('tracking-')) continue;
    const tokenName = inlineProp.slice('tracking-'.length);
    const vxaKey = vxaRef.slice('vxa-'.length);
    const value = vxaTokens.get(vxaKey) ?? '—';
    rows.push({ token: tokenName, cssVar: `--vxa-${vxaKey}`, tailwind: `tracking-${tokenName}`, value });
  }
  return rows;
}

function buildRawSizingRows(
  vxaTokens: Map<string, string>,
  prefix: string,
  tailwindPrefix: string,
): RawTokenRow[] {
  const rows: RawTokenRow[] = [];
  for (const [key, value] of vxaTokens.entries()) {
    if (!key.startsWith(`${prefix}-`)) continue;
    const token = key.slice(prefix.length + 1);
    rows.push({
      token,
      cssVar: `--vxa-${key}`,
      tailwind: `${tailwindPrefix}-${token}`,
      value,
    });
  }
  return rows.sort((a, b) => a.token.localeCompare(b.token, undefined, { numeric: true }));
}

// ─── Main parse entrypoint ────────────────────────────────────────────────────

export interface ParseThemeOptions {
  brandCssPath: string;
  inlineCssPath: string;
  themeName?: string;
  fileKey?: string;
}

export function parseTheme(opts: ParseThemeOptions): ThemeDocs {
  const brandCss = fs.readFileSync(opts.brandCssPath, 'utf8');
  const inlineCss = fs.readFileSync(opts.inlineCssPath, 'utf8');
  const vxaTokens = parseVxaTokens(brandCss);
  const inlineMapping = parseInlineMappings(inlineCss);
  const fileKey =
    opts.fileKey ??
    (brandCss.match(/@figmaFileKey\s+(\S+)/) ?? [])[1] ??
    'unknown';
  const themeName =
    opts.themeName ?? path.basename(opts.brandCssPath, '.css');
  return {
    colors: buildColorRows(vxaTokens, inlineMapping),
    spacing: buildSpacingRows(vxaTokens, inlineMapping),
    radius: buildRadiusRows(vxaTokens, inlineMapping),
    containers: buildContainerRows(vxaTokens),
    fontSizes: buildFontSizeRows(vxaTokens, inlineMapping),
    allFontSizeTokens: buildRawSizingRows(vxaTokens, 'font-size', 'text'),
    lineHeightTokens: buildRawSizingRows(vxaTokens, 'line-height', 'leading'),
    fontFamilies: buildFontFamilyRows(vxaTokens, inlineMapping),
    fontWeights: buildFontWeightRows(vxaTokens, inlineMapping),
    letterSpacing: buildLetterSpacingRows(vxaTokens, inlineMapping),
    widths: buildRawSizingRows(vxaTokens, 'width', 'w'),
    heights: buildRawSizingRows(vxaTokens, 'height', 'h'),
    maxWidths: buildRawSizingRows(vxaTokens, 'max-width', 'max-w'),
    minWidths: buildRawSizingRows(vxaTokens, 'min-width', 'min-w'),
    themeName,
    fileKey,
    generatedDate: new Date().toISOString().slice(0, 10),
  };
}

// ─── Markdown generators ──────────────────────────────────────────────────────

function mdTable(headers: string[], rows: string[][]): string {
  const sep = headers.map(() => '---');
  return [
    `| ${headers.join(' | ')} |`,
    `| ${sep.join(' | ')} |`,
    ...rows.map(r => `| ${r.join(' | ')} |`),
  ].join('\n');
}

export function generateColorsDoc(docs: ThemeDocs | ThemeDocs[]): string {
  const allDocs = Array.isArray(docs) ? docs : [docs];
  const fileKey = allDocs[0]?.fileKey ?? 'unknown';
  const generatedDate = allDocs[0]?.generatedDate ?? new Date().toISOString().slice(0, 10);
  const themesYaml = allDocs.map(d => `  - ${d.themeName}`).join('\n');

  // Build a single flat Token Reference table aggregating all themes.
  const allColorRows = allDocs.flatMap(d =>
    d.colors.map(r => [
      r.token,
      d.themeName,
      `\`${r.cssVar}\``,
      r.oklch,
      r.hex,
      r.tailwindClasses,
    ])
  );
  const tokenRefTable = mdTable(
    ['Token', 'Theme', 'CSS Variable', 'OKLCH', 'Hex', 'Tailwind Classes'],
    allColorRows
  );

  return `---
applyTo: "**"
figmaFileKey: "${fileKey}"
generatedDate: "${generatedDate}"
themes:\n${themesYaml}
---

# Color Tokens

> Semantic token values change per theme/mode — always reference tokens by name, never hardcode color values.

## Token Reference

${tokenRefTable}

## Usage

### CSS Variables
All tokens follow the \`--vxa-color-{name}\` pattern. Theme CSS defines the mode-specific values; \`inline.css\` maps them to Tailwind via \`--color-{name}\`.

### Tailwind Classes
\`\`\`html
<!-- Background + text pairs -->
<div class="bg-primary text-primary-foreground">...</div>
<div class="bg-secondary text-secondary-foreground">...</div>
<div class="bg-accent text-accent-foreground">...</div>

<!-- Hover states -->
<button class="bg-primary hover:bg-primary-hover text-primary-foreground">...</button>

<!-- Color scheme sections -->
import { getColorClassNamesCva } from '@/lib/utils/colorSchemeCva';
const { bgClass, textClass } = getColorClassNamesCva(colorScheme);
\`\`\`

### Anti-patterns
- ❌ \`bg-[oklch(50%_0.2_180)]\` — never hardcode OKLCH inline
- ❌ \`bg-[#FF0000]\` — never use hex values in class strings
- ❌ \`bg-sky-600\`, \`bg-blue-500\`, \`text-slate-700\` — never use default Tailwind palette (bypasses brand tokens)
- ❌ \`bg-\${color}\` — Tailwind's scanner cannot detect dynamically-constructed class names
- ✅ \`bg-primary\`, \`text-foreground\`, \`border-border\` — always use semantic token utilities
- ✅ \`bg-[var(--color-primary)]\` — safe runtime color switching (full static string)
`;
}

export function generateSpacingDoc(docs: ThemeDocs): string {
  const spacingRows = docs.spacing.map(r => [
    r.token,
    `\`${r.cssVar}\``,
    r.tailwind,
    r.rem,
    r.px,
  ]);
  const radiusRows = docs.radius.map(r => [
    r.token,
    `\`${r.cssVar}\``,
    `\`${r.tailwind}\``,
    r.rem,
    r.px,
  ]);
  const containerRows = docs.containers.map(r => [
    r.token,
    `\`${r.cssVar}\``,
    `\`${r.tailwind}\``,
    r.rem,
    r.px,
  ]);
  const widthRows = docs.widths.map(r => [r.token, `\`${r.cssVar}\``, `\`${r.tailwind}\``, r.value, remToPx(r.value)]);
  const heightRows = docs.heights.map(r => [r.token, `\`${r.cssVar}\``, `\`${r.tailwind}\``, r.value, remToPx(r.value)]);
  const maxWidthRows = docs.maxWidths.map(r => [r.token, `\`${r.cssVar}\``, `\`${r.tailwind}\``, r.value, remToPx(r.value)]);
  const minWidthRows = docs.minWidths.map(r => [r.token, `\`${r.cssVar}\``, `\`${r.tailwind}\``, r.value, remToPx(r.value)]);

  return `---
applyTo: "**"
figmaFileKey: "${docs.fileKey}"
generatedDate: "${docs.generatedDate}"
---

# Spacing Tokens

## Spacing Scale

${mdTable(['Token', 'CSS Variable', 'Tailwind', 'rem', 'px'], spacingRows)}

## Radius Scale

${mdTable(['Token', 'CSS Variable', 'Tailwind', 'rem', 'px'], radiusRows)}

## Container Scale

${mdTable(['Token', 'CSS Variable', 'Tailwind', 'rem', 'px'], containerRows)}

## Width

${mdTable(['Token', 'CSS Variable', 'Tailwind', 'rem', 'px'], widthRows)}

## Height

${mdTable(['Token', 'CSS Variable', 'Tailwind', 'rem', 'px'], heightRows)}

## Max Width

${mdTable(['Token', 'CSS Variable', 'Tailwind', 'rem', 'px'], maxWidthRows)}

## Min Width

${mdTable(['Token', 'CSS Variable', 'Tailwind', 'rem', 'px'], minWidthRows)}

## Usage
Use Tailwind's numeric spacing scale (\`p-4\`, \`gap-6\`, \`m-8\`).
For border radius, always use the named token utility (\`rounded-default\`, \`rounded-lg\`) — never arbitrary values like \`rounded-[6px]\`.
For container max-widths, use \`max-w-{token}\` utilities (e.g. \`max-w-lg\`, \`max-w-xl\`) — these map to \`--vxa-container-*\` tokens.
`;
}

export function generateTypographyDoc(docs: ThemeDocs): string {
  // Use all raw --vxa-font-size-* tokens for the comprehensive Type Scale table.
  const sizeRows = docs.allFontSizeTokens.map(r => [
    `\`${r.cssVar}\``,
    r.value.length > 60 ? r.value.slice(0, 57) + '...' : r.value,
  ]);
  // Line height rows from all --vxa-line-height-* tokens.
  const lineHeightRows = docs.lineHeightTokens.map(r => [
    `\`${r.cssVar}\``,
    r.value.length > 60 ? r.value.slice(0, 57) + '...' : r.value,
  ]);
  const familyRows = docs.fontFamilies.map(r => [
    r.role,
    `\`${r.cssVar}\``,
    `\`${r.tailwind}\``,
    r.value,
  ]);
  const weightRows = docs.fontWeights.map(r => [
    r.token,
    `\`${r.cssVar}\``,
    `\`${r.tailwind}\``,
    r.value,
  ]);
  const trackingRows = docs.letterSpacing.map(r => [
    r.token,
    `\`${r.cssVar}\``,
    `\`${r.tailwind}\``,
    r.value,
  ]);
  return `---
applyTo: "**"
figmaFileKey: "${docs.fileKey}"
generatedDate: "${docs.generatedDate}"
---

# Typography Tokens

## Type Scale

Full reference of all font-size tokens. Use the Tailwind utility classes listed below (which map to the \`clamp()\` values) — the raw min/max tokens are implementation details.

${mdTable(['CSS Variable', 'Value'], sizeRows)}

## Line Height

${mdTable(['CSS Variable', 'Value'], lineHeightRows)}

## Font Families

${mdTable(['Role', 'CSS Variable', 'Tailwind', 'Value'], familyRows)}

## Font Weights

${mdTable(['Token', 'CSS Variable', 'Tailwind', 'Value'], weightRows)}

## Letter Spacing

${mdTable(['Token', 'CSS Variable', 'Tailwind', 'Value'], trackingRows)}

## Responsive Utility Classes

${docs.fontSizes.length > 0 ? mdTable(
    ['Tailwind Class', 'CSS Variable', 'clamp()', 'min', 'max', 'Line Height'],
    docs.fontSizes.map(r => ['`' + r.tailwindClass + '`', '`' + r.cssVar + '`', r.clampValue.length > 50 ? r.clampValue.slice(0, 47) + '...' : r.clampValue, r.min, r.max, r.lineHeight])
  ) : '_No responsive utility classes detected in inline.css._'}

## Usage

Use the typography classes listed above for all font sizing — the scale is fluid and project-specific. Pair with \`font-heading\` / \`font-body\` as appropriate.
Not all typography classes include a line-height — check the table above before assuming one is present.

### Anti-patterns
- ❌ \`text-sm\`, \`text-xl\`, \`text-2xl\` — bare Tailwind sizes bypass the project scale
- ❌ Adding \`leading-*\` alongside a typography class that already includes line-height — check the table above
- ❌ \`text-sm md:text-xl xl:text-2xl\` — manual breakpoint stacking is unnecessary; clamp handles it
`;
}
