/**
 * `vxa audit:theme-parity` — detect cross-brand drift in `themes/brand-*.css`:
 *
 *   • A `--vxa-*` variable is declared in some brand files but missing from others.
 *   • A variable is declared in every brand file, but one brand has a "zero-ish"
 *     value while a sibling has a real value (e.g., `--vxa-height-109: 0` in
 *     `brand-b.css` while `brand-a.css` has `54.625rem`).
 *
 * For each finding, suggest a fallback value by walking these heuristics in
 * order:
 *
 *   1. Sibling-mode copy — if the same brand has a `-dark`/`-light` companion
 *      with a real value, copy it.
 *   2. Sibling-brand copy — copy from any brand file that does have a value.
 *   3. Name-based pattern (semantic colors like `destructive`, `success`,
 *      `warning`, `info`; `*-foreground` → copies `foreground`; `*-hover` →
 *      copies the base token).
 *   4. Generic default (`#000000` for color, `0` for everything else).
 *
 * Optionally write fallbacks back into the missing brand file with a
 * `/* TODO: missing in Figma … *​/` comment marker, and emit a JSON manifest
 * the orchestrator can pipe into `vxa design-system:state issue add`.
 */

import fs from 'fs';
import path from 'path';

export type ParityReason = 'absent' | 'zero-while-sibling-nonzero' | 'empty-while-sibling-nonempty';
export type FallbackSource = 'sibling-mode' | 'sibling-brand' | 'name-pattern' | 'default';

export interface ParityFinding {
  varName: string; // e.g. "color-destructive" (no leading --vxa-)
  brand: string; // file slug, e.g. "brand-b"
  reason: ParityReason;
  currentValue: string | null; // null if absent
  fallbackValue: string;
  fallbackSource: FallbackSource;
  fallbackHint: string;
}

export interface ParityAuditResult {
  ok: boolean;
  brands: string[];
  scannedFiles: number;
  totalVars: number;
  findings: ParityFinding[];
}

export interface ParityAuditOptions {
  root: string; // headapps/nextjs-content-sdk
  brands?: string[]; // overrides auto-discovery; values like ['brand-a', 'brand-b']
  includePattern?: RegExp; // override which brand files to load (default: in-scope brands)
}

// Default: only the Figma-generated brands. Skip legacy/manual themes
// (e.g. brand-velir, brand-nae) that contain `[object Object]` artifacts.
const DEFAULT_BRAND_RE = /^brand-[ab](?:-(?:dark|light))?$/;

const VAR_DECL_RE = /(--vxa-[a-z0-9][a-z0-9-]*)\s*:\s*([^;]+);/gi;

interface BrandFile {
  brand: string;
  filePath: string;
  source: string;
  vars: Map<string, string>; // raw value, trimmed
}

function loadBrandFile(filePath: string): BrandFile {
  const source = fs.readFileSync(filePath, 'utf8');
  const vars = new Map<string, string>();
  let m: RegExpExecArray | null;
  VAR_DECL_RE.lastIndex = 0;
  while ((m = VAR_DECL_RE.exec(source)) !== null) {
    const name = m[1].toLowerCase().replace(/^--vxa-/, '');
    vars.set(name, m[2].trim());
  }
  const brand = path.basename(filePath, '.css');
  return { brand, filePath, source, vars };
}

const ZERO_VALUE_RE = /^(0|0px|0rem|0%|0em|0vh|0vw|none|transparent)$/i;

function isZeroish(value: string): boolean {
  return ZERO_VALUE_RE.test(value.trim());
}

function isEmptyish(value: string): boolean {
  return value.trim() === '' || /^["']\s*["']$/.test(value.trim());
}

function isColorToken(varName: string): boolean {
  return /(^|-)color(-|$)|(^|-)(background|foreground|border|ring|popover|card|sidebar|primary|secondary|accent|muted|overlay|destructive|success|warning|alert)(-|$)/i.test(
    varName
  );
}

interface NamePatternFallback {
  match: (name: string) => boolean;
  /** Returns fallback value or null if heuristic doesn't apply at runtime. */
  resolve: (name: string, brand: BrandFile) => string | null;
  hint: string;
}

const NAME_PATTERNS: NamePatternFallback[] = [
  // Semantic colors — fall back ONLY for tokens whose names actually carry
  // semantic meaning. We deliberately do NOT match `alert-1/2/3` here:
  // those are project-specific slots (a Figma file might assign 1=info,
  // another might assign 1=error) and a wrong guess silently writes the
  // wrong color into theme files. Such tokens drop through to the
  // sibling-brand copy or generic default fallback.
  {
    match: (n) => /(^|-)destructive(-|$)|(^|-)error(-|$)/.test(n),
    resolve: (n) => (n.endsWith('-foreground') ? '#ffffff' : '#dc2626'),
    hint: 'Semantic destructive/error fallback (#dc2626)',
  },
  {
    match: (n) => /(^|-)success(-|$)/.test(n),
    resolve: (n) => (n.endsWith('-foreground') ? '#ffffff' : '#16a34a'),
    hint: 'Semantic success fallback (#16a34a)',
  },
  {
    match: (n) => /(^|-)warning(-|$)/.test(n),
    resolve: (n) => (n.endsWith('-foreground') ? '#000000' : '#ca8a04'),
    hint: 'Semantic warning fallback (#ca8a04)',
  },
  {
    match: (n) => /(^|-)info(-|$)/.test(n),
    resolve: (n) => (n.endsWith('-foreground') ? '#ffffff' : '#2563eb'),
    hint: 'Semantic info fallback (#2563eb)',
  },
  // *-foreground → copy the brand's `foreground` token (text on bg).
  {
    match: (n) => n.endsWith('-foreground'),
    resolve: (_n, brand) => brand.vars.get('color-foreground') ?? brand.vars.get('foreground') ?? null,
    hint: 'Copied brand `foreground` token',
  },
  // *-background → copy the brand's `background`.
  {
    match: (n) => n.endsWith('-background'),
    resolve: (_n, brand) => brand.vars.get('color-background') ?? brand.vars.get('background') ?? null,
    hint: 'Copied brand `background` token',
  },
  // *-hover / *-overlay → copy the base token (without the suffix) from same brand.
  {
    match: (n) => /-hover$/.test(n),
    resolve: (n, brand) => brand.vars.get(n.replace(/-hover$/, '')) ?? null,
    hint: 'Copied base token (stripped `-hover`)',
  },
  {
    match: (n) => /-overlay$/.test(n),
    resolve: (n, brand) => brand.vars.get(n.replace(/-overlay$/, '')) ?? null,
    hint: 'Copied base token (stripped `-overlay`)',
  },
];

function nameBasedFallback(varName: string, brand: BrandFile): { value: string; hint: string } | null {
  for (const pattern of NAME_PATTERNS) {
    if (pattern.match(varName)) {
      const value = pattern.resolve(varName, brand);
      if (value !== null) return { value, hint: pattern.hint };
    }
  }
  return null;
}

function genericDefault(varName: string): { value: string; hint: string } {
  if (isColorToken(varName)) {
    return { value: '#000000', hint: 'Generic color default (#000000) — please replace' };
  }
  return { value: '0', hint: 'Generic numeric default (0) — please replace' };
}

/** Look for a sibling-mode brand file (brand-a-dark ↔ brand-a, etc.) with a real value. */
function siblingModeValue(varName: string, brand: BrandFile, all: BrandFile[]): string | null {
  // brand-a-dark ↔ brand-a, brand-a-light ↔ brand-a, and vice versa
  const base = brand.brand.replace(/-(dark|light)$/, '');
  const candidates = all.filter((b) => b.brand !== brand.brand && b.brand.startsWith(base));
  for (const c of candidates) {
    const v = c.vars.get(varName);
    if (v && !isZeroish(v) && !isEmptyish(v)) return v;
  }
  return null;
}

/** Any other brand file with a real value. */
function siblingBrandValue(varName: string, brand: BrandFile, all: BrandFile[]): string | null {
  for (const c of all) {
    if (c.brand === brand.brand) continue;
    const v = c.vars.get(varName);
    if (v && !isZeroish(v) && !isEmptyish(v)) return v;
  }
  return null;
}

export function suggestFallback(
  varName: string,
  brand: BrandFile,
  all: BrandFile[]
): { value: string; source: FallbackSource; hint: string } {
  const mode = siblingModeValue(varName, brand, all);
  if (mode !== null) return { value: mode, source: 'sibling-mode', hint: 'Copied from sibling mode (dark/light)' };

  const sibling = siblingBrandValue(varName, brand, all);
  if (sibling !== null) return { value: sibling, source: 'sibling-brand', hint: 'Copied from sibling brand file' };

  const named = nameBasedFallback(varName, brand);
  if (named) return { value: named.value, source: 'name-pattern', hint: named.hint };

  const def = genericDefault(varName);
  return { value: def.value, source: 'default', hint: def.hint };
}

export function auditThemeParity(opts: ParityAuditOptions): ParityAuditResult {
  const themesDir = path.join(path.resolve(opts.root), 'src', 'styles', 'themes');
  if (!fs.existsSync(themesDir)) {
    throw new Error(`themes directory not found: ${themesDir}`);
  }

  const pattern = opts.includePattern ?? DEFAULT_BRAND_RE;
  const allFiles = fs
    .readdirSync(themesDir)
    .filter((f) => f.endsWith('.css') && f !== 'inline.css')
    .map((f) => path.basename(f, '.css'));

  let selected = opts.brands ? allFiles.filter((b) => opts.brands!.includes(b)) : allFiles.filter((b) => pattern.test(b));

  if (selected.length === 0) {
    throw new Error(
      `No brand files matched in ${themesDir}. Available: ${allFiles.join(', ') || '(none)'}.`
    );
  }

  const brandFiles: BrandFile[] = selected.map((b) => loadBrandFile(path.join(themesDir, b + '.css')));

  // Group by mode suffix so we only compare apples-to-apples. A dark variant
  // intentionally redeclares only a subset of tokens (CSS cascade fills the
  // rest from the base brand), so cross-mode comparison would flag the entire
  // cascade as "missing".
  const groups = new Map<string, BrandFile[]>();
  for (const bf of brandFiles) {
    const mode = bf.brand.match(/-(dark|light)$/)?.[1] ?? 'base';
    if (!groups.has(mode)) groups.set(mode, []);
    groups.get(mode)!.push(bf);
  }

  const findings: ParityFinding[] = [];
  const totalVarNames = new Set<string>();

  for (const groupBrands of groups.values()) {
    if (groupBrands.length < 2) continue; // nothing to compare

    const groupVars = new Set<string>();
    for (const bf of groupBrands) for (const k of bf.vars.keys()) {
      groupVars.add(k);
      totalVarNames.add(k);
    }

    for (const varName of groupVars) {
      const owners = groupBrands.filter((b) => b.vars.has(varName));
      const someoneHasReal = owners.some((b) => {
        const v = b.vars.get(varName)!;
        return !isZeroish(v) && !isEmptyish(v);
      });
      if (!someoneHasReal) continue;

      for (const bf of groupBrands) {
        const v = bf.vars.get(varName);
        if (v === undefined) {
          const fb = suggestFallback(varName, bf, brandFiles);
          findings.push({
            varName,
            brand: bf.brand,
            reason: 'absent',
            currentValue: null,
            fallbackValue: fb.value,
            fallbackSource: fb.source,
            fallbackHint: fb.hint,
          });
        } else if (isZeroish(v)) {
          const fb = suggestFallback(varName, bf, brandFiles);
          if (fb.value !== v) {
            findings.push({
              varName,
              brand: bf.brand,
              reason: 'zero-while-sibling-nonzero',
              currentValue: v,
              fallbackValue: fb.value,
              fallbackSource: fb.source,
              fallbackHint: fb.hint,
            });
          }
        } else if (isEmptyish(v)) {
          const fb = suggestFallback(varName, bf, brandFiles);
          findings.push({
            varName,
            brand: bf.brand,
            reason: 'empty-while-sibling-nonempty',
            currentValue: v,
            fallbackValue: fb.value,
            fallbackSource: fb.source,
            fallbackHint: fb.hint,
          });
        }
      }
    }
  }

  // Stable sort: brand → varName
  findings.sort((a, b) => (a.brand === b.brand ? a.varName.localeCompare(b.varName) : a.brand.localeCompare(b.brand)));

  return {
    ok: findings.length === 0,
    brands: brandFiles.map((b) => b.brand),
    scannedFiles: brandFiles.length,
    totalVars: totalVarNames.size,
    findings,
  };
}

// ---------------------------------------------------------------------------
// Optional: write fallbacks back into the brand CSS files
// ---------------------------------------------------------------------------

const FLAG_COMMENT = '/* TODO: missing in Figma — fallback applied by vxa audit:theme-parity */';

export interface ApplyFallbacksResult {
  brand: string;
  filePath: string;
  added: number;
  rewritten: number;
}

/**
 * Apply fallbacks for a single brand file. Returns counts of inserted/rewritten
 * declarations. Idempotent — a previously-flagged declaration is rewritten
 * (not duplicated) when the value or hint changes.
 */
export function applyFallbacks(
  root: string,
  findings: ParityFinding[]
): ApplyFallbacksResult[] {
  const themesDir = path.join(path.resolve(root), 'src', 'styles', 'themes');
  const byBrand = new Map<string, ParityFinding[]>();
  for (const f of findings) {
    if (!byBrand.has(f.brand)) byBrand.set(f.brand, []);
    byBrand.get(f.brand)!.push(f);
  }

  const results: ApplyFallbacksResult[] = [];

  for (const [brand, items] of byBrand) {
    const filePath = path.join(themesDir, brand + '.css');
    if (!fs.existsSync(filePath)) continue;
    let src = fs.readFileSync(filePath, 'utf8');
    let added = 0;
    let rewritten = 0;

    for (const f of items) {
      const declRe = new RegExp(
        `([ \\t]*)--vxa-${f.varName.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}\\s*:\\s*[^;]+;`,
        'i'
      );
      const replacement = `$1--vxa-${f.varName}: ${f.fallbackValue}; ${FLAG_COMMENT.replace('applied', f.fallbackSource)}`;
      if (declRe.test(src)) {
        src = src.replace(declRe, replacement);
        rewritten++;
      } else {
        // Append before the closing brace of the first rule. If we can't find
        // it, append a new rule block at end of file.
        const firstClose = src.indexOf('}');
        if (firstClose !== -1) {
          const insertion = `  --vxa-${f.varName}: ${f.fallbackValue}; ${FLAG_COMMENT.replace('applied', f.fallbackSource)}\n`;
          src = src.slice(0, firstClose) + insertion + src.slice(firstClose);
          added++;
        }
      }
    }

    fs.writeFileSync(filePath, src, 'utf8');
    results.push({ brand, filePath, added, rewritten });
  }

  return results;
}
