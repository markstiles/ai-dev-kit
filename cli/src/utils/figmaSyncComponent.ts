/**
 * `vxa figma:sync-component <componentName>` — Phase 1.8b CLI helper.
 *
 * The deterministic half of `figma-sync-base-component`:
 *   - Look the component up in the design-system state file
 *     (`phases.baseComponents.discovered`).
 *   - Pull its design context (Path A via `useFigmaFn` / chunked `--input`,
 *     or hand-rolled JSON for tests).
 *   - Parse Figma `Property=Value, ...` variant names into a typed matrix.
 *   - For every color/spacing/typography/radius reference, find the closest
 *     defined token in the freshly written theme CSS and emit an intended
 *     Tailwind class.
 *   - Skip VECTOR/LINE nodes (retro item #7).
 *
 * The CLI does NOT edit the source file (CVA is a judgment call) and does
 * NOT update the state file. The skill / orchestrator does both after a
 * screenshot diff.
 */

import fs from 'fs';
import path from 'path';

import {
  type DesignSystemState,
  type BaseComponentDiscovered,
  readState,
  resolveStatePath,
} from './designSystemState';
import {
  type ProjectConfig,
  type ExtractionPath,
  getActiveProject,
  parseFileKeyFromUrl,
  readProjectConfig,
} from './projectConfig';
import { hexToOklch } from './colorConvert';
import { parseInlineTheme, parseVxaVars } from './auditTokenRefs';

// ---------------------------------------------------------------------------
// Types — input
// ---------------------------------------------------------------------------

export type StyleKind = 'color' | 'spacing' | 'typography' | 'radius';

export interface StyleColorRef {
  /** Property name (e.g. 'background', 'text', 'border', 'ring', 'fill'). */
  property: string;
  /** Color value — hex (`#FF0011`), `rgb(...)`, `oklch(...)`, or any culori-parseable CSS color. */
  value: string;
}

export interface StyleSpacingRef {
  /** Property name (e.g. 'padding-x', 'padding', 'gap', 'margin-top'). */
  property: string;
  /** Pixel value. */
  value: number;
}

export interface StyleTypographyRef {
  property: string; // typically 'font-size'
  value: number; // px
  lineHeight?: number; // px (informational)
}

export interface StyleRadiusRef {
  property?: string; // e.g. 'border-radius', 'border-radius-top-left'
  value: number; // px
}

export interface VariantStyles {
  colors?: StyleColorRef[];
  spacing?: StyleSpacingRef[];
  typography?: StyleTypographyRef[];
  radius?: StyleRadiusRef[];
}

export interface VariantPayload {
  /** Figma's variant name (e.g. `size=sm, variant=primary`) or 'default' for single-frame. */
  name: string;
  figmaNodeId?: string;
  /** Optional Figma node type — VECTOR/LINE are skipped. */
  type?: string;
  styles?: VariantStyles;
}

export interface ComponentDesignPayload {
  componentName?: string;
  figmaNodeId?: string;
  filePath?: string;
  /** false / undefined → single-frame fallback (one synthetic 'default' variant). */
  isComponentSet?: boolean;
  variants?: VariantPayload[];
}

// ---------------------------------------------------------------------------
// Types — output (the sync plan)
// ---------------------------------------------------------------------------

export interface SyncPlanVariant {
  name: string;
  properties: Record<string, string>;
  figmaNodeId: string | null;
  intendedClasses: string[];
}

export interface ClosestTokenSubstitution {
  /** Original value as supplied by the design context. */
  from: string;
  /** Tailwind class that was emitted (`bg-primary`, `p-4`, `text-vxa-sm`, …). */
  to: string;
  /** Distance metric (lower = closer). 0 = exact match. */
  distance: number;
  kind: StyleKind;
  variant: string;
}

export interface UnresolvedRef {
  kind: StyleKind;
  /** Stringified value (`#123456`, `13px`, `font-size: 13px`). */
  value: string;
  property: string;
  variant: string;
  reason?: string;
}

export interface SyncPlan {
  componentName: string;
  filePath: string;
  figmaNodeId: string;
  variants: SyncPlanVariant[];
  closestTokenSubstitutions: ClosestTokenSubstitution[];
  unresolvedRefs: UnresolvedRef[];
}

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

export interface SyncComponentOptions {
  componentName: string;
  fileKey?: string;
  /** Override extraction path (defaults to project-config). */
  extractionPath?: ExtractionPath;
  /** Path A chunked / Path B export — same shape as figma:export-collection. */
  inputs?: string[];
  exportFilePath?: string | null;
  /** Pre-loaded ProjectConfig for tests. */
  projectConfig?: ProjectConfig;
  /** Pre-loaded state for tests / explicit path overrides. */
  state?: DesignSystemState;
  statePath?: string;
  /** Override of `headapps/nextjs-content-sdk` for theme parsing. */
  themeRoot?: string;
  /**
   * Programmatic Path A integration: invoke MCP `use_figma` /
   * `get_design_context` and return one or more `ComponentDesignPayload`s.
   */
  useFigmaFn?: (args: {
    fileKey: string;
    componentName: string;
    figmaNodeId: string;
  }) => Promise<ComponentDesignPayload[]>;
}

// ---------------------------------------------------------------------------
// Variant name parsing
// ---------------------------------------------------------------------------

/**
 * Parse Figma's `Property=Value, Property2=Value2` variant names into a
 * typed `{ propertyName: value }` matrix. Whitespace tolerant. Names that
 * don't match the pattern collapse to `{ name: <raw> }`.
 */
export function parseVariantName(name: string): Record<string, string> {
  const props: Record<string, string> = {};
  if (!name) return props;
  const trimmed = name.trim();
  if (!trimmed) return props;

  const parts = trimmed.split(',');
  let matched = 0;
  for (const part of parts) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (!key || !value) continue;
    props[key] = value;
    matched++;
  }

  if (matched === 0) {
    // Not a variant name — keep the whole string under a synthetic key so the
    // skill can still see it.
    props.name = trimmed;
  }
  return props;
}

// ---------------------------------------------------------------------------
// VECTOR/LINE node guard (retro item #7) — same skip semantics as figmaExportCollection
// ---------------------------------------------------------------------------

const SKIP_NODE_TYPES = new Set(['VECTOR', 'LINE']);

function isSkippableVariant(v: VariantPayload): boolean {
  return typeof v.type === 'string' && SKIP_NODE_TYPES.has(v.type);
}

// ---------------------------------------------------------------------------
// Theme parsing — collect defined tokens with values
// ---------------------------------------------------------------------------

interface ColorToken {
  /** Tailwind suffix (e.g. 'primary' for `bg-primary`). */
  name: string;
  /** Original CSS value (oklch / hex / rgb). */
  raw: string;
  /** Resolved OKLCH (lightness/chroma/hue) for nearest-color matching. */
  l: number;
  c: number;
  h: number;
}

interface ScalarToken {
  /** Tailwind suffix (e.g. '4', 'md'). */
  name: string;
  /** Pixel value for distance calc. */
  px: number;
  /** Original CSS value for diagnostics. */
  raw: string;
}

interface TextUtility {
  /** Class name (e.g. 'vxa-sm'). */
  name: string;
  /** Resolved font-size in px (from --vxa-font-size-{X}). */
  fontSizePx: number;
  /** Optional line-height in px (informational). */
  lineHeightPx: number | null;
}

export interface DefinedTokens {
  colors: ColorToken[];
  spacing: ScalarToken[];
  radius: ScalarToken[];
  textUtilities: TextUtility[];
}

const REM_RE = /^(-?[\d.]+)\s*rem$/i;
const PX_RE = /^(-?[\d.]+)\s*px$/i;
const NUMBER_RE = /^(-?[\d.]+)$/;

/** Convert a CSS scalar like `1rem`, `16px`, or `0` to px. */
function cssToPx(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  let m = trimmed.match(REM_RE);
  if (m) return parseFloat(m[1]) * 16;
  m = trimmed.match(PX_RE);
  if (m) return parseFloat(m[1]);
  m = trimmed.match(NUMBER_RE);
  if (m) {
    const n = parseFloat(m[1]);
    if (n === 0) return 0;
  }
  return null;
}

/** Pull `--vxa-{prefix}-{name}: VALUE;` declarations out of a CSS string. */
function collectVxaScalars(css: string, prefix: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = new RegExp(`--vxa-${prefix}-([a-z0-9][a-z0-9-]*)\\s*:\\s*([^;]+);`, 'gi');
  let m: RegExpExecArray | null;
  while ((m = re.exec(css)) !== null) {
    const name = m[1].toLowerCase();
    const value = m[2].trim();
    if (!(name in out)) out[name] = value;
  }
  return out;
}

function readBrandCss(themesDir: string): string {
  if (!fs.existsSync(themesDir)) return '';
  // Pick the first brand-*.css alphabetically (typically brand-a.css), and
  // concat anything else so the second-brand-only tokens still register.
  const files = fs
    .readdirSync(themesDir)
    .filter((f) => /^brand-.*\.css$/.test(f))
    .sort();
  return files.map((f) => fs.readFileSync(path.join(themesDir, f), 'utf8')).join('\n');
}

/**
 * Walk inline.css + brand-*.css to figure out which Tailwind suffixes are
 * exposed (`@theme inline { --color-X: ... }`), then look up each suffix's
 * concrete value via `--vxa-color-X` / `--vxa-spacing-X` / etc.
 */
export function loadDefinedTokens(themeRoot: string): DefinedTokens {
  const themesDir = path.join(themeRoot, 'src', 'styles', 'themes');
  const inlinePath = path.join(themesDir, 'inline.css');
  const inlineCss = fs.existsSync(inlinePath) ? fs.readFileSync(inlinePath, 'utf8') : '';
  const brandCss = readBrandCss(themesDir);

  const themeNamespaces = parseInlineTheme(inlineCss); // { color: Set, spacing: Set, ... }
  const vxaVars = parseVxaVars(brandCss);

  const colorScalars = collectVxaScalars(brandCss, 'color');
  const spacingScalars = collectVxaScalars(brandCss, 'spacing');
  const radiusScalars = collectVxaScalars(brandCss, 'radius');
  const fontSizeScalars = collectVxaScalars(brandCss, 'font-size');
  const lineHeightScalars = collectVxaScalars(brandCss, 'line-height');

  // ----- Colors -----
  const colors: ColorToken[] = [];
  const colorNames = themeNamespaces.color ?? new Set<string>();
  for (const name of colorNames) {
    const raw = colorScalars[name];
    if (!raw) continue;
    const parsed = hexToOklch(raw);
    if (!parsed) continue;
    colors.push({ name, raw, l: parsed.l, c: parsed.c, h: parsed.h });
  }

  // ----- Spacing -----
  const spacing: ScalarToken[] = [];
  const spacingNames = themeNamespaces.spacing ?? new Set<string>();
  for (const name of spacingNames) {
    const raw = spacingScalars[name];
    if (!raw) continue;
    const px = cssToPx(raw);
    if (px === null) continue;
    spacing.push({ name, raw, px });
  }

  // ----- Radius -----
  const radius: ScalarToken[] = [];
  const radiusNames = themeNamespaces.radius ?? new Set<string>();
  for (const name of radiusNames) {
    const raw = radiusScalars[name];
    if (!raw) continue;
    const px = cssToPx(raw);
    if (px === null) continue;
    radius.push({ name, raw, px });
  }

  // ----- Text utilities -----
  // Parse `text-vxa.css` for `@utility text-vxa-X { font-size: var(--vxa-font-size-X); ... }`
  const textVxaPath = path.join(themeRoot, 'src', 'styles', 'text-vxa.css');
  const textUtilities: TextUtility[] = [];
  if (fs.existsSync(textVxaPath)) {
    const text = fs.readFileSync(textVxaPath, 'utf8');
    // Match the first @utility block per name; ignore nested @media variants.
    const re = /@utility\s+text-(vxa-[a-z0-9-]+)\s*\{([^}]*)\}/gi;
    let m: RegExpExecArray | null;
    const seen = new Set<string>();
    while ((m = re.exec(text)) !== null) {
      const name = m[1].toLowerCase();
      if (seen.has(name)) continue;
      seen.add(name);
      const body = m[2];
      // font-size: var(--vxa-font-size-X) → resolve via fontSizeScalars
      const fsMatch = body.match(/font-size\s*:\s*var\(\s*--vxa-font-size-([a-z0-9-]+)\s*\)/i);
      const fsLiteral = body.match(/font-size\s*:\s*([^;]+);/i);
      let fontSizePx: number | null = null;
      if (fsMatch) {
        const raw = fontSizeScalars[fsMatch[1].toLowerCase()];
        if (raw) fontSizePx = cssToPx(raw);
      } else if (fsLiteral) {
        fontSizePx = cssToPx(fsLiteral[1].trim());
      }
      if (fontSizePx === null) continue;

      let lineHeightPx: number | null = null;
      const lhMatch = body.match(/line-height\s*:\s*var\(\s*--vxa-line-height-([a-z0-9-]+)\s*\)/i);
      const lhLiteral = body.match(/line-height\s*:\s*([^;]+);/i);
      if (lhMatch) {
        const raw = lineHeightScalars[lhMatch[1].toLowerCase()];
        if (raw) lineHeightPx = cssToPx(raw);
      } else if (lhLiteral) {
        lineHeightPx = cssToPx(lhLiteral[1].trim());
      }

      textUtilities.push({ name, fontSizePx, lineHeightPx });
    }
  }

  // Suppress unused-var warning in environments where vxaVars isn't needed
  // downstream (we keep the parse to validate file integrity).
  void vxaVars;

  return { colors, spacing, radius, textUtilities };
}

// ---------------------------------------------------------------------------
// Property → Tailwind prefix maps
// ---------------------------------------------------------------------------

const COLOR_PROP_TO_PREFIX: Record<string, string> = {
  background: 'bg',
  'background-color': 'bg',
  bg: 'bg',
  fill: 'text',
  text: 'text',
  color: 'text',
  border: 'border',
  'border-color': 'border',
  outline: 'ring',
  ring: 'ring',
};

const SPACING_PROP_TO_PREFIX: Record<string, string> = {
  padding: 'p',
  'padding-x': 'px',
  'padding-horizontal': 'px',
  'padding-y': 'py',
  'padding-vertical': 'py',
  'padding-top': 'pt',
  'padding-bottom': 'pb',
  'padding-left': 'pl',
  'padding-right': 'pr',
  margin: 'm',
  'margin-x': 'mx',
  'margin-y': 'my',
  'margin-top': 'mt',
  'margin-bottom': 'mb',
  'margin-left': 'ml',
  'margin-right': 'mr',
  gap: 'gap',
  'gap-x': 'gap-x',
  'gap-y': 'gap-y',
  'item-spacing': 'gap',
  'row-gap': 'gap-y',
  'column-gap': 'gap-x',
};

const RADIUS_PROP_TO_PREFIX: Record<string, string> = {
  'border-radius': 'rounded',
  radius: 'rounded',
  'border-radius-top-left': 'rounded-tl',
  'border-radius-top-right': 'rounded-tr',
  'border-radius-bottom-left': 'rounded-bl',
  'border-radius-bottom-right': 'rounded-br',
  'border-radius-top': 'rounded-t',
  'border-radius-bottom': 'rounded-b',
  'border-radius-left': 'rounded-l',
  'border-radius-right': 'rounded-r',
};

// ---------------------------------------------------------------------------
// Distance helpers
// ---------------------------------------------------------------------------

const COLOR_EXACT_THRESHOLD = 0.001;

function colorDistance(a: { l: number; c: number; h: number }, b: ColorToken): number {
  // OKLCH distance: weight L heaviest, then C, then H (h is degrees, normalize).
  const dL = a.l - b.l;
  const dC = a.c - b.c;
  let dH = ((a.h - b.h) % 360 + 540) % 360 - 180;
  // Hue contribution scales with chroma — achromatic colors don't care about hue.
  const chromaWeight = Math.min(a.c, b.c);
  dH = (dH / 180) * chromaWeight;
  return Math.sqrt(dL * dL + dC * dC + dH * dH);
}

function nearestColor(value: string, colors: ColorToken[]): { token: ColorToken; distance: number } | null {
  if (colors.length === 0) return null;
  const parsed = hexToOklch(value);
  if (!parsed) return null;
  let best: { token: ColorToken; distance: number } | null = null;
  for (const token of colors) {
    const d = colorDistance(parsed, token);
    if (!best || d < best.distance) best = { token, distance: d };
  }
  return best;
}

function nearestScalar(px: number, tokens: ScalarToken[]): { token: ScalarToken; distance: number } | null {
  if (tokens.length === 0) return null;
  let best: { token: ScalarToken; distance: number } | null = null;
  for (const token of tokens) {
    const d = Math.abs(token.px - px);
    if (!best || d < best.distance) best = { token, distance: d };
  }
  return best;
}

function nearestTextUtility(
  px: number,
  utilities: TextUtility[]
): { token: TextUtility; distance: number } | null {
  if (utilities.length === 0) return null;
  let best: { token: TextUtility; distance: number } | null = null;
  for (const t of utilities) {
    const d = Math.abs(t.fontSizePx - px);
    if (!best || d < best.distance) best = { token: t, distance: d };
  }
  return best;
}

// ---------------------------------------------------------------------------
// Resolution per variant
// ---------------------------------------------------------------------------

function resolveVariant(
  variant: VariantPayload,
  tokens: DefinedTokens
): {
  classes: string[];
  substitutions: ClosestTokenSubstitution[];
  unresolved: UnresolvedRef[];
} {
  const classes: string[] = [];
  const substitutions: ClosestTokenSubstitution[] = [];
  const unresolved: UnresolvedRef[] = [];
  const styles = variant.styles ?? {};

  // ----- Colors -----
  for (const ref of styles.colors ?? []) {
    const prefix = COLOR_PROP_TO_PREFIX[ref.property.toLowerCase()];
    if (!prefix) {
      unresolved.push({
        kind: 'color',
        value: ref.value,
        property: ref.property,
        variant: variant.name,
        reason: `unknown color property '${ref.property}'`,
      });
      continue;
    }
    const match = nearestColor(ref.value, tokens.colors);
    if (!match) {
      unresolved.push({
        kind: 'color',
        value: ref.value,
        property: ref.property,
        variant: variant.name,
        reason: tokens.colors.length === 0 ? 'no color tokens defined' : 'no parseable color',
      });
      continue;
    }
    const cls = `${prefix}-${match.token.name}`;
    classes.push(cls);
    substitutions.push({
      from: ref.value,
      to: cls,
      distance: round(match.distance, 4),
      kind: 'color',
      variant: variant.name,
    });
  }

  // ----- Spacing -----
  for (const ref of styles.spacing ?? []) {
    const prefix = SPACING_PROP_TO_PREFIX[ref.property.toLowerCase()];
    if (!prefix) {
      unresolved.push({
        kind: 'spacing',
        value: `${ref.value}px`,
        property: ref.property,
        variant: variant.name,
        reason: `unknown spacing property '${ref.property}'`,
      });
      continue;
    }
    const match = nearestScalar(ref.value, tokens.spacing);
    if (!match) {
      unresolved.push({
        kind: 'spacing',
        value: `${ref.value}px`,
        property: ref.property,
        variant: variant.name,
        reason: 'no spacing tokens defined',
      });
      continue;
    }
    const cls = `${prefix}-${match.token.name}`;
    classes.push(cls);
    substitutions.push({
      from: `${ref.value}px`,
      to: cls,
      distance: round(match.distance, 4),
      kind: 'spacing',
      variant: variant.name,
    });
  }

  // ----- Radius -----
  for (const ref of styles.radius ?? []) {
    const propKey = (ref.property ?? 'border-radius').toLowerCase();
    const prefix = RADIUS_PROP_TO_PREFIX[propKey] ?? 'rounded';
    const match = nearestScalar(ref.value, tokens.radius);
    if (!match) {
      unresolved.push({
        kind: 'radius',
        value: `${ref.value}px`,
        property: propKey,
        variant: variant.name,
        reason: 'no radius tokens defined',
      });
      continue;
    }
    const cls = `${prefix}-${match.token.name}`;
    classes.push(cls);
    substitutions.push({
      from: `${ref.value}px`,
      to: cls,
      distance: round(match.distance, 4),
      kind: 'radius',
      variant: variant.name,
    });
  }

  // ----- Typography -----
  for (const ref of styles.typography ?? []) {
    const match = nearestTextUtility(ref.value, tokens.textUtilities);
    if (!match) {
      unresolved.push({
        kind: 'typography',
        value: `font-size: ${ref.value}px`,
        property: ref.property,
        variant: variant.name,
        reason: 'no text-vxa-* utilities found',
      });
      continue;
    }
    const cls = `text-${match.token.name}`;
    classes.push(cls);
    substitutions.push({
      from: `${ref.value}px`,
      to: cls,
      distance: round(match.distance, 4),
      kind: 'typography',
      variant: variant.name,
    });
  }

  return { classes: dedupePreserveOrder(classes), substitutions, unresolved };
}

function dedupePreserveOrder<T>(items: T[]): T[] {
  const seen = new Set<T>();
  const out: T[] = [];
  for (const item of items) {
    if (seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out;
}

function round(n: number, decimals: number): number {
  const k = Math.pow(10, decimals);
  return Math.round(n * k) / k;
}

// ---------------------------------------------------------------------------
// Input loading (reuses figmaExportCollection's chunking semantics, but with
// ComponentDesignPayload shape — small enough to inline here).
// ---------------------------------------------------------------------------

function loadJsonFile(file: string): unknown {
  const resolved = file === '-' ? '/dev/stdin' : path.resolve(file);
  const raw = fs.readFileSync(resolved, 'utf8');
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new Error(`Failed to parse JSON from ${file}: ${(err as Error).message}`);
  }
}

function loadInputs(inputs: string[]): ComponentDesignPayload[] {
  const out: ComponentDesignPayload[] = [];
  for (const inp of inputs) {
    const stat = inp === '-' ? null : fs.statSync(inp);
    if (stat && stat.isDirectory()) {
      for (const f of fs.readdirSync(inp).sort()) {
        if (f.endsWith('.json')) out.push(loadJsonFile(path.join(inp, f)) as ComponentDesignPayload);
      }
    } else {
      out.push(loadJsonFile(inp) as ComponentDesignPayload);
    }
  }
  return out;
}

function mergeStyleArray<T extends { property?: string; value: string | number }>(
  a: T[] | undefined,
  b: T[] | undefined
): T[] | undefined {
  if (!a && !b) return undefined;
  const out: T[] = [];
  const seen = new Set<string>();
  for (const item of [...(a ?? []), ...(b ?? [])]) {
    const key = `${item.property ?? ''}::${item.value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function mergeVariantStyles(a: VariantStyles | undefined, b: VariantStyles | undefined): VariantStyles | undefined {
  if (!a) return b;
  if (!b) return a;
  return {
    colors: mergeStyleArray(a.colors, b.colors),
    spacing: mergeStyleArray(a.spacing, b.spacing),
    typography: mergeStyleArray(a.typography, b.typography),
    radius: mergeStyleArray(a.radius, b.radius),
  };
}

function mergePayloads(payloads: ComponentDesignPayload[]): ComponentDesignPayload {
  const merged: ComponentDesignPayload = { variants: [] };
  const variantIndex = new Map<string, VariantPayload>();
  for (const p of payloads) {
    if (!merged.componentName && p.componentName) merged.componentName = p.componentName;
    if (!merged.figmaNodeId && p.figmaNodeId) merged.figmaNodeId = p.figmaNodeId;
    if (!merged.filePath && p.filePath) merged.filePath = p.filePath;
    if (merged.isComponentSet === undefined && p.isComponentSet !== undefined) {
      merged.isComponentSet = p.isComponentSet;
    }
    for (const v of p.variants ?? []) {
      const key = `${v.name}::${v.figmaNodeId ?? ''}`;
      const existing = variantIndex.get(key);
      if (existing) {
        existing.styles = mergeVariantStyles(existing.styles, v.styles);
        if (!existing.type && v.type) existing.type = v.type;
      } else {
        const copy: VariantPayload = { ...v, styles: v.styles ? { ...v.styles } : undefined };
        variantIndex.set(key, copy);
        merged.variants!.push(copy);
      }
    }
  }
  return merged;
}

function isComponentDesignPayload(obj: unknown): obj is ComponentDesignPayload {
  if (!obj || typeof obj !== 'object') return false;
  const o = obj as Record<string, unknown>;
  return Array.isArray(o.variants) || typeof o.componentName === 'string' || typeof o.figmaNodeId === 'string';
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

const DEFAULT_THEME_ROOT = 'headapps/nextjs-content-sdk';

export async function syncComponent(opts: SyncComponentOptions): Promise<SyncPlan> {
  // ----- State + discovered entry -----
  const statePath = opts.statePath ? path.resolve(opts.statePath) : resolveStatePath();
  const state: DesignSystemState = opts.state ?? readState(statePath);
  const discovered = state.phases.baseComponents.discovered ?? [];
  if (discovered.length === 0) {
    throw new Error(
      `figma:sync-component: phases.baseComponents.discovered is empty. ` +
        `Run the figma-sync-base-component-discover skill (Phase 1.8a) first.`
    );
  }
  const entry: BaseComponentDiscovered | undefined = discovered.find((d) => d.name === opts.componentName);
  if (!entry) {
    const names = discovered.map((d) => d.name).join(', ') || '(none)';
    throw new Error(
      `figma:sync-component: component '${opts.componentName}' not found in ` +
        `phases.baseComponents.discovered. Available: ${names}`
    );
  }

  // ----- fileKey + extractionPath -----
  let extractionPath: ExtractionPath = opts.extractionPath ?? state.extractionPath ?? 'A';
  let fileKey = opts.fileKey ?? state.fileKey;
  let exportFilePath = opts.exportFilePath ?? state.exportFilePath ?? null;

  if (!fileKey || (!opts.extractionPath && !state.extractionPath)) {
    try {
      const cfg = opts.projectConfig ?? readProjectConfig();
      const { entry: projectEntry } = getActiveProject(cfg, fileKey);
      const ds = projectEntry.designSystemExtraction;
      if (!opts.extractionPath && !state.extractionPath && ds?.path) {
        extractionPath = ds.path as ExtractionPath;
      }
      if (!fileKey && projectEntry.figmaFileUrl) {
        const k = parseFileKeyFromUrl(projectEntry.figmaFileUrl);
        if (k) fileKey = k;
      }
      if (extractionPath === 'B' && !exportFilePath) exportFilePath = ds?.exportFilePath ?? null;
    } catch {
      // tolerated — caller may have provided everything explicitly
    }
  }

  if (!fileKey) {
    throw new Error(`figma:sync-component: --file-key is required (or set figmaFileUrl in project-config.json)`);
  }

  // ----- Gather payloads -----
  let payloads: ComponentDesignPayload[] = [];
  if (opts.inputs && opts.inputs.length > 0) {
    payloads = loadInputs(opts.inputs);
  } else if (extractionPath === 'B') {
    if (!exportFilePath) {
      throw new Error(
        `figma:sync-component: extractionPath B requires --input <path> or designSystemExtraction.exportFilePath`
      );
    }
    payloads = loadInputs([exportFilePath]);
    if (!payloads.some(isComponentDesignPayload)) {
      throw new Error(
        `figma:sync-component: Path B requires a per-component design-context export, not the variables ` +
          `export at ${exportFilePath}. Pass --input <path> with a get_design_context dump for '${opts.componentName}'.`
      );
    }
  } else if (extractionPath === 'A' || extractionPath === 'A_DEFERRED') {
    if (opts.useFigmaFn) {
      payloads = await opts.useFigmaFn({
        fileKey,
        componentName: opts.componentName,
        figmaNodeId: entry.figmaNodeId,
      });
    } else {
      throw new Error(
        `figma:sync-component: extractionPath '${extractionPath}' requires --input <path> ` +
          `(run get_design_context in your MCP client and pass the JSON chunk(s) here)`
      );
    }
  } else {
    throw new Error(`figma:sync-component: unknown extractionPath '${extractionPath}'`);
  }

  if (payloads.length === 0) {
    throw new Error(`figma:sync-component: no input payloads to process`);
  }

  const merged = mergePayloads(payloads);

  // ----- Variants (single-frame fallback) -----
  let rawVariants = merged.variants ?? [];
  if (rawVariants.length === 0 || merged.isComponentSet === false) {
    if (rawVariants.length === 0) {
      rawVariants = [{ name: 'default', figmaNodeId: merged.figmaNodeId ?? entry.figmaNodeId }];
    }
  }

  const tokens = loadDefinedTokens(path.resolve(opts.themeRoot ?? DEFAULT_THEME_ROOT));

  const planVariants: SyncPlanVariant[] = [];
  const allSubs: ClosestTokenSubstitution[] = [];
  const allUnresolved: UnresolvedRef[] = [];

  for (const v of rawVariants) {
    if (isSkippableVariant(v)) continue;
    const properties = parseVariantName(v.name);
    const { classes, substitutions, unresolved } = resolveVariant(v, tokens);
    planVariants.push({
      name: v.name,
      properties,
      figmaNodeId: v.figmaNodeId ?? null,
      intendedClasses: classes,
    });
    allSubs.push(...substitutions);
    allUnresolved.push(...unresolved);
  }

  return {
    componentName: opts.componentName,
    filePath: merged.filePath ?? entry.filePath,
    figmaNodeId: merged.figmaNodeId ?? entry.figmaNodeId,
    variants: planVariants,
    closestTokenSubstitutions: allSubs,
    unresolvedRefs: allUnresolved,
  };
}
