/**
 * Variable-name → CSS-property mapping table.
 *
 * Each Figma variable name has a category prefix (e.g. `color/`, `fontSize/`,
 * `spacing/`). This module maps prefixes to:
 *
 *  - The `--vxa-*` CSS custom property name written in theme files.
 *  - The `--*` token name written in `inline.css` (Tailwind v4 `@theme inline`).
 *  - A category group label used for section comments and stable group ordering.
 *  - Whether the category is included in `inline.css`, and how (var() ref vs literal).
 *
 * Phase 1 covers the categories used in the minimal fixture. Add categories as
 * the writer is exercised against real extractions in subsequent phases.
 */

import type { VariableType } from './tokenSchema';

/** Lowercase and replace whitespace with hyphens so names like "Cool Neutral-100" become valid CSS ident segments. */
const cssName = (n: string) => n.replace(/\s+/g, '-').toLowerCase();

export type InlineMode = 'skip' | 'varRef' | 'literalRem';

export interface CategoryMapping {
  /** Group label used in section comments. */
  group: string;
  /** Sort key for group ordering within a CSS file (lower = earlier). */
  groupOrder: number;
  /** Required Figma variable type (used to validate the mapping). */
  expectedType: VariableType;
  /**
   * Build the `--vxa-*` property name written into theme CSS.
   * Returns `null` to skip the variable in theme CSS.
   */
  themeProperty: (variableName: string) => string | null;
  /**
   * Build the inline.css token name. The emitter uses this together with
   * `inlineMode` to decide what value to write.
   * Returns `null` to skip the variable in inline.css.
   */
  inlineProperty: (variableName: string) => string | null;
  inlineMode: InlineMode;
}

export class UnknownCategoryError extends Error {
  constructor(public readonly variableName: string) {
    super(`No category mapping for variable '${variableName}'.`);
    this.name = 'UnknownCategoryError';
  }
}

/**
 * Ordered list of category mappings. The first prefix that matches wins.
 * Group ordering matches the convention in existing brand-*.css files:
 *   blur → border-width → breakpoints → containers → colors → typography →
 *   spacing → radius.
 */
const CATEGORIES: Array<{
  matches: (name: string) => boolean;
  mapping: CategoryMapping;
}> = [
  {
    matches: (n) => n.startsWith('color/'),
    mapping: {
      group: 'Colors',
      groupOrder: 50,
      expectedType: 'COLOR',
      themeProperty: (n) => `--vxa-color-${cssName(suffix(n, 'color/'))}`,
      inlineProperty: (n) => `--color-${cssName(suffix(n, 'color/'))}`,
      inlineMode: 'varRef',
    },
  },
  {
    // Custom palette colors defined in Color Theming (e.g. custom/charcoal, custom/cream).
    // Treated the same as named palette colors: emitted as --vxa-palette-custom-* in theme
    // CSS but not exposed as Tailwind utilities in inline.css.
    matches: (n) => n.startsWith('custom/'),
    mapping: {
      group: 'Palette Colors',
      groupOrder: 49,
      expectedType: 'COLOR',
      themeProperty: (n) => {
        const parts = n.split('/');
        return `--vxa-palette-${parts.join('-')}`;
      },
      inlineProperty: () => null,
      inlineMode: 'skip',
    },
  },
  {
    matches: (n) =>
      n.startsWith('base/') ||
      n.startsWith('slate/') ||
      n.startsWith('gray/') ||
      n.startsWith('zinc/') ||
      n.startsWith('neutral/') ||
      n.startsWith('stone/') ||
      n.startsWith('red/') ||
      n.startsWith('orange/') ||
      n.startsWith('amber/') ||
      n.startsWith('yellow/') ||
      n.startsWith('lime/') ||
      n.startsWith('green/') ||
      n.startsWith('emerald/') ||
      n.startsWith('teal/') ||
      n.startsWith('cyan/') ||
      n.startsWith('sky/') ||
      n.startsWith('blue/') ||
      n.startsWith('indigo/') ||
      n.startsWith('violet/') ||
      n.startsWith('purple/') ||
      n.startsWith('fuchsia/') ||
      n.startsWith('pink/') ||
      n.startsWith('rose/'),
    mapping: {
      group: 'Palette Colors',
      groupOrder: 49,
      expectedType: 'COLOR',
      themeProperty: (n) => {
        // Convert palette refs to --vxa-palette-{name}-{shade}
        const parts = n.split('/');
        return `--vxa-palette-${parts.join('-')}`;
      },
      // Palette colors are not exposed in inline.css (only semantic colors are)
      inlineProperty: () => null,
      inlineMode: 'skip',
    },
  },
  {
    // Catch-all for semantic color names without prefix (e.g. "background", "foreground", "primary")
    // This must come AFTER palette colors and BEFORE typography to avoid matching string-type vars.
    // Excludes empty names and known non-color singletons (e.g. `disabled` opacity) so they fall
    // through to their dedicated mappings below.
    matches: (n) =>
      n !== '' &&
      n !== 'disabled' &&
      !n.includes('/') &&
      !n.startsWith('font') &&
      !n.startsWith('line') &&
      !n.startsWith('letter'),
    mapping: {
      group: 'Colors',
      groupOrder: 50,
      expectedType: 'COLOR',
      themeProperty: (n) => `--vxa-color-${cssName(n)}`,
      inlineProperty: (n) => `--color-${cssName(n)}`,
      inlineMode: 'varRef',
    },
  },
  {
    matches: (n) => n.startsWith('fontFamily/'),
    mapping: {
      group: 'Typography — Font Families',
      groupOrder: 60,
      expectedType: 'STRING',
      themeProperty: (n) => `--vxa-font-family-${suffix(n, 'fontFamily/')}`,
      // Tailwind v4 uses --font-* (not --font-family-*) to generate font-* utilities.
      inlineProperty: (n) => `--font-${suffix(n, 'fontFamily/')}`,
      inlineMode: 'varRef',
    },
  },
  {
    matches: (n) => n.startsWith('fontSize/'),
    mapping: {
      group: 'Typography — Font Sizes',
      groupOrder: 61,
      expectedType: 'FLOAT',
      themeProperty: (n) => `--vxa-font-size-${suffix(n, 'fontSize/')}`,
      inlineProperty: (n) => `--text-${suffix(n, 'fontSize/')}`,
      inlineMode: 'varRef',
    },
  },
  {
    matches: (n) => n.startsWith('lineHeight/'),
    mapping: {
      group: 'Typography — Line Heights',
      groupOrder: 62,
      expectedType: 'FLOAT',
      themeProperty: (n) => `--vxa-line-height-${suffix(n, 'lineHeight/')}`,
      inlineProperty: (n) => `--leading-${suffix(n, 'lineHeight/')}`,
      inlineMode: 'varRef',
    },
  },
  {
    matches: (n) => n.startsWith('fontWeight/'),
    mapping: {
      group: 'Typography — Font Weights',
      groupOrder: 63,
      expectedType: 'FLOAT',
      themeProperty: (n) => `--vxa-font-weight-${suffix(n, 'fontWeight/')}`,
      inlineProperty: (n) => `--font-weight-${suffix(n, 'fontWeight/')}`,
      inlineMode: 'varRef',
    },
  },
  {
    matches: (n) => n.startsWith('spacing/'),
    mapping: {
      group: 'Spacing',
      groupOrder: 70,
      expectedType: 'FLOAT',
      themeProperty: (n) => `--vxa-spacing-${suffix(n, 'spacing/')}`,
      // Tailwind v4 spacing namespace powers p-*, m-*, gap-*, w-*, h-*,
      // min-w-*, etc. Tailwind has a default numeric multiplier but won't
      // pick up custom keys (e.g. spacing/md, spacing/lg) unless we map
      // them here.
      inlineProperty: (n) => `--spacing-${suffix(n, 'spacing/')}`,
      inlineMode: 'varRef',
    },
  },
  {
    matches: (n) => n.startsWith('radius/'),
    mapping: {
      group: 'Radius',
      groupOrder: 80,
      expectedType: 'FLOAT',
      themeProperty: (n) => `--vxa-radius-${suffix(n, 'radius/')}`,
      inlineProperty: (n) => `--radius-${suffix(n, 'radius/')}`,
      inlineMode: 'varRef',
    },
  },
  {
    matches: (n) => n.startsWith('container/'),
    mapping: {
      group: 'Containers',
      groupOrder: 40,
      expectedType: 'FLOAT',
      themeProperty: (n) => `--vxa-container-${suffix(n, 'container/')}`,
      // Tailwind needs literal rem in @container — no var() ref allowed.
      inlineProperty: (n) => `--container-${suffix(n, 'container/')}`,
      inlineMode: 'literalRem',
    },
  },
  {
    matches: (n) => n.startsWith('breakpoint/'),
    mapping: {
      group: 'Breakpoints',
      groupOrder: 30,
      expectedType: 'FLOAT',
      themeProperty: (n) => `--vxa-breakpoint-${suffix(n, 'breakpoint/')}`,
      inlineProperty: (n) => `--breakpoint-${suffix(n, 'breakpoint/')}`,
      inlineMode: 'literalRem',
    },
  },
  {
    matches: (n) => n.startsWith('borderWidth/') || n.startsWith('border-width/'),
    mapping: {
      group: 'Border Widths',
      groupOrder: 20,
      expectedType: 'FLOAT',
      themeProperty: (n) => `--vxa-border-width-${stripPrefix(n, ['borderWidth/', 'border-width/'])}`,
      // No --border-width-* namespace in Tailwind v4. Border widths from Figma
      // are always in px, covered by built-in border-<n>px utilities.
      inlineProperty: () => null,
      inlineMode: 'skip',
    },
  },
  {
    matches: (n) => n.startsWith('blur/'),
    mapping: {
      group: 'Blur',
      groupOrder: 10,
      expectedType: 'FLOAT',
      themeProperty: (n) => `--vxa-blur-${suffix(n, 'blur/')}`,
      inlineProperty: (n) => `--blur-${suffix(n, 'blur/')}`,
      inlineMode: 'varRef',
    },
  },
  {
    matches: (n) => n.startsWith('letterSpacing/') || n.startsWith('letter-spacing/'),
    mapping: {
      group: 'Typography — Letter Spacing',
      groupOrder: 64,
      expectedType: 'FLOAT',
      themeProperty: (n) =>
        `--vxa-letter-spacing-${stripPrefix(n, ['letterSpacing/', 'letter-spacing/'])}`,
      // Tailwind v4 expects `--tracking-*`.
      inlineProperty: (n) =>
        `--tracking-${stripPrefix(n, ['letterSpacing/', 'letter-spacing/'])}`,
      inlineMode: 'varRef',
    },
  },
  {
    matches: (n) => n.startsWith('fontStyle/'),
    mapping: {
      group: 'Typography — Font Styles',
      groupOrder: 65,
      expectedType: 'STRING',
      themeProperty: (n) => `--vxa-font-style-${suffix(n, 'fontStyle/')}`,
      // Not surfaced as a Tailwind utility — theme-only.
      inlineProperty: () => null,
      inlineMode: 'skip',
    },
  },
  {
    matches: (n) => n.startsWith('opacity/'),
    mapping: {
      group: 'Opacity',
      groupOrder: 89,
      expectedType: 'FLOAT',
      themeProperty: (n) => `--vxa-opacity-${suffix(n, 'opacity/')}`,
      // No --opacity-* namespace in Tailwind v4. Opacity from Figma is always
      // a percentage, covered by built-in opacity-<n>% utilities.
      inlineProperty: () => null,
      inlineMode: 'skip',
    },
  },
  {
    matches: (n) => n === 'disabled',
    mapping: {
      group: 'Other',
      groupOrder: 90,
      expectedType: 'FLOAT',
      // Stored as a unitless opacity FLOAT, not a dimension.
      // Not a valid Tailwind token — theme-only.
      themeProperty: () => '--vxa-disabled',
      inlineProperty: () => null,
      inlineMode: 'skip',
    },
  },
  {
    matches: (n) => n.startsWith('width/'),
    mapping: {
      group: 'Sizing',
      groupOrder: 75,
      expectedType: 'FLOAT',
      themeProperty: (n) => `--vxa-width-${suffix(n, 'width/')}`,
      // Tailwind v4 has no --width-* namespace. --spacing-* is the sole
      // namespace that drives w-*, h-*, min-w-*, max-w-*, p-*, m-*, gap-*.
      // Sizing tokens merge into --spacing-* for utility generation;
      // theme CSS preserves --vxa-width-* for direct var() usage.
      inlineProperty: (n) => `--spacing-${suffix(n, 'width/')}`,
      inlineMode: 'varRef',
    },
  },
  {
    matches: (n) => n.startsWith('height/'),
    mapping: {
      group: 'Sizing',
      groupOrder: 75,
      expectedType: 'FLOAT',
      themeProperty: (n) => `--vxa-height-${suffix(n, 'height/')}`,
      // See width/ comment — sizing merges into --spacing-*.
      inlineProperty: (n) => `--spacing-${suffix(n, 'height/')}`,
      inlineMode: 'varRef',
    },
  },
  {
    matches: (n) => n.startsWith('minWidth/') || n.startsWith('min-width/'),
    mapping: {
      group: 'Sizing',
      groupOrder: 75,
      expectedType: 'FLOAT',
      themeProperty: (n) => `--vxa-min-width-${stripPrefix(n, ['minWidth/', 'min-width/'])}`,
      // See width/ comment — sizing merges into --spacing-*.
      inlineProperty: (n) => `--spacing-${stripPrefix(n, ['minWidth/', 'min-width/'])}`,
      inlineMode: 'varRef',
    },
  },
  {
    matches: (n) => n.startsWith('maxWidth/') || n.startsWith('max-width/'),
    mapping: {
      group: 'Sizing',
      groupOrder: 75,
      expectedType: 'FLOAT',
      themeProperty: (n) => `--vxa-max-width-${stripPrefix(n, ['maxWidth/', 'max-width/'])}`,
      // See width/ comment — sizing merges into --spacing-*.
      inlineProperty: (n) => `--spacing-${stripPrefix(n, ['maxWidth/', 'max-width/'])}`,
      inlineMode: 'varRef',
    },
  },
];

export function getCategory(variableName: string): CategoryMapping {
  for (const c of CATEGORIES) {
    if (c.matches(variableName)) return c.mapping;
  }
  throw new UnknownCategoryError(variableName);
}

function suffix(name: string, prefix: string): string {
  return name.slice(prefix.length).replace(/ /g, '-').toLowerCase();
}

function stripPrefix(name: string, prefixes: string[]): string {
  for (const p of prefixes) {
    if (name.startsWith(p)) return name.slice(p.length);
  }
  return name;
}
