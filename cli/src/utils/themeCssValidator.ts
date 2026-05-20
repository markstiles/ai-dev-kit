/**
 * `vxa audit:generated-css` — structural validation of generated theme CSS
 * (`themes/brand-*.css`) and the text utility file (`text-vxa.css`).
 *
 * Defensive guard against `[object Object]` / `undefined` / `null` corruption
 * patterns that have historically slipped through the tokens / fonts /
 * textUtility phases. Designed to be invoked at the end of those phases — if
 * any error-severity finding is reported, the phase must NOT mark itself
 * `complete`.
 */

import fs from 'fs';
import path from 'path';
import { parse as parseColor } from 'culori';

export type Severity = 'error' | 'warn';

export interface ValidationFinding {
  file: string;
  line: number;
  severity: Severity;
  check: number;
  message: string;
}

export interface ValidationResult {
  findings: ValidationFinding[];
  errorCount: number;
  warnCount: number;
  filesChecked: number;
}

// Match the Figma-generated brand files only. Skip legacy/manual themes
// (e.g. brand-velir, brand-nae) which contain hand-authored artifacts.
const DEFAULT_BRAND_RE = /^brand-[ab](?:-(?:dark|light))?\.css$/;

const FIGMA_FILE_KEY_HEADER_RE = /@figmaFileKey\s+([A-Za-z0-9_-]+)/;
const VAR_DECL_RE = /^(\s*)(--vxa-[a-z0-9][a-z0-9-]*)\s*:\s*([^;]+);/i;
// Matches a CSS rule selector containing :root, [data-theme=...], .brand-*,
// or html:has(.brand-*). Theme files generated for VXA use the .brand-*
// pattern (e.g. `.brand-a, html:has(.brand-a) {`).
const THEME_SELECTOR_RE = /(?::root|\[data-theme[^\]]*\]|\.brand-[a-z0-9][a-z0-9-]*|html:has\(\.brand-)/i;

const NAMED_COLORS = new Set([
  'transparent', 'currentcolor', 'inherit', 'initial', 'unset', 'none',
  'black', 'white', 'red', 'green', 'blue', 'yellow', 'cyan', 'magenta',
  'gray', 'grey', 'silver', 'maroon', 'olive', 'lime', 'aqua', 'teal',
  'navy', 'fuchsia', 'purple', 'orange', 'brown', 'pink', 'gold',
]);

const COLOR_FUNC_RE = /^(?:oklch|oklab|rgb|rgba|hsl|hsla|hwb|lab|lch|color)\s*\(/i;
const HEX_RE = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const VAR_REF_RE = /^var\(\s*--[a-z0-9-]+/i;

// Values that look numeric: must end in a unit, OR be exactly "0" / "0<unit>".
// Allow `var(...)`, `calc(...)`, `min/max/clamp(...)` to pass through.
const VALID_UNIT_RE = /(rem|px|%|em|vh|vw|svh|svw|dvh|dvw|fr)\s*$/i;
const FUNC_PASS_RE = /^(?:var|calc|min|max|clamp|env|attr)\s*\(/i;

function isInvalidLiteral(value: string): { match: string } | null {
  // Detect literal corruption tokens. Use word-boundary-ish checks so we
  // don't false-positive on legit identifiers like `--vxa-undefined-x` (we
  // only inspect declaration *values*, not names, so that's already safe —
  // but still match conservatively).
  const v = value.trim();
  if (v.includes('[object Object]')) return { match: '[object Object]' };
  if (/(^|[\s,()/])undefined($|[\s,()/;])/i.test(value)) return { match: 'undefined' };
  if (/(^|[\s,()/])null($|[\s,()/;])/i.test(value)) return { match: 'null' };
  if (/(^|[\s,()/])NaN($|[\s,()/;])/.test(value)) return { match: 'NaN' };
  return null;
}

function isValidCssColorValue(value: string): boolean {
  const v = value.trim();
  if (!v) return false;
  if (VAR_REF_RE.test(v)) return true;
  if (HEX_RE.test(v)) return true;
  if (NAMED_COLORS.has(v.toLowerCase())) return true;
  if (COLOR_FUNC_RE.test(v)) return true;
  return false;
}

function isValidOklch(value: string): boolean {
  // value already known to start with `oklch(` for callers that route here.
  const parsed = parseColor(value.trim());
  if (!parsed || parsed.mode !== 'oklch') return false;
  const c = parsed as { l?: number; c?: number; h?: number };
  // L and C are required; H may legitimately be undefined for achromatic
  // colors (chroma 0) per the OKLCH spec, so don't fail on missing H when
  // chroma is 0.
  if (typeof c.l !== 'number') return false;
  if (typeof c.c !== 'number') return false;
  if (c.c !== 0 && typeof c.h !== 'number') return false;
  return true;
}

function isNumericTokenName(name: string): boolean {
  return /^--vxa-(spacing|radius|width|height|max-width|min-width|max-height|min-height|border-width|blur|breakpoint|container|font-size|line-height|letter-spacing|font-weight)(-|$)/i.test(
    name
  );
}

function isValidNumericValue(value: string): boolean {
  const v = value.trim();
  if (!v) return false;
  if (FUNC_PASS_RE.test(v)) return true;
  if (v === '0') return true;
  if (/^-?\d+(?:\.\d+)?$/.test(v)) {
    // Plain unitless number — only valid for explicit "0" handled above and
    // line-height (which is unitless by convention) and font-weight.
    return false;
  }
  if (VALID_UNIT_RE.test(v) && /^-?\d/.test(v)) return true;
  return false;
}

function isUnitlessAllowed(name: string): boolean {
  // line-height and font-weight are CSS-unitless by convention.
  return /^--vxa-(line-height|font-weight)(-|$)/i.test(name);
}

interface ParsedDecl {
  line: number;
  name: string;
  value: string;
}

interface ParsedFile {
  source: string;
  lines: string[];
  decls: ParsedDecl[];
  hasThemeSelector: boolean;
  figmaFileKey: string | null;
}

function parseCssFile(source: string): ParsedFile {
  const lines = source.split(/\r?\n/);
  const decls: ParsedDecl[] = [];
  let hasThemeSelector = false;
  let figmaFileKey: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!figmaFileKey) {
      const m = line.match(FIGMA_FILE_KEY_HEADER_RE);
      if (m) figmaFileKey = m[1];
    }
    if (!hasThemeSelector && THEME_SELECTOR_RE.test(line)) hasThemeSelector = true;
    const decl = line.match(VAR_DECL_RE);
    if (decl) {
      decls.push({ line: i + 1, name: decl[2], value: decl[3].trim() });
    }
  }
  return { source, lines, decls, hasThemeSelector, figmaFileKey };
}

function summarize(findings: ValidationFinding[], filesChecked: number): ValidationResult {
  let errorCount = 0;
  let warnCount = 0;
  for (const f of findings) {
    if (f.severity === 'error') errorCount++;
    else warnCount++;
  }
  return { findings, errorCount, warnCount, filesChecked };
}

function discoverThemeFiles(themesDir: string): string[] {
  if (!fs.existsSync(themesDir)) return [];
  return fs
    .readdirSync(themesDir)
    .filter((f) => DEFAULT_BRAND_RE.test(f))
    .map((f) => path.join(themesDir, f));
}

function siblingLightModeFile(filePath: string, allFiles: string[]): string | null {
  const base = path.basename(filePath, '.css');
  if (!/-dark$/.test(base)) return null;
  const lightName = base.replace(/-dark$/, '') + '.css';
  return allFiles.find((f) => path.basename(f) === lightName) ?? null;
}

function colorKeysOf(parsed: ParsedFile): Set<string> {
  const s = new Set<string>();
  for (const d of parsed.decls) {
    if (/^--vxa-color-/i.test(d.name)) s.add(d.name.toLowerCase());
  }
  return s;
}

export function validateThemeCss(themesDir: string, projectFileKey?: string): ValidationResult {
  const files = discoverThemeFiles(themesDir);
  const findings: ValidationFinding[] = [];
  const parsedByPath = new Map<string, ParsedFile>();

  for (const filePath of files) {
    const source = fs.readFileSync(filePath, 'utf8');
    const parsed = parseCssFile(source);
    parsedByPath.set(filePath, parsed);
    const fileLabel = path.basename(filePath);

    // Check 1 — [object Object] anywhere in the source
    for (let i = 0; i < parsed.lines.length; i++) {
      if (parsed.lines[i].includes('[object Object]')) {
        findings.push({
          file: fileLabel,
          line: i + 1,
          severity: 'error',
          check: 1,
          message: `Contains "[object Object]" — likely token-conversion corruption.`,
        });
      }
    }

    // Check 2 — undefined / null / NaN in declaration values
    // Check 3 — color tokens have a valid color value
    // Check 4 — every oklch(...) parses
    // Check 5 — numeric tokens have a valid unit (or are "0")
    for (const d of parsed.decls) {
      const bad = isInvalidLiteral(d.value);
      if (bad) {
        findings.push({
          file: fileLabel,
          line: d.line,
          severity: 'error',
          check: 2,
          message: `${d.name}: value contains "${bad.match}" literal.`,
        });
        continue; // skip further checks on this declaration
      }

      if (/^--vxa-color-/i.test(d.name)) {
        if (!isValidCssColorValue(d.value)) {
          findings.push({
            file: fileLabel,
            line: d.line,
            severity: 'error',
            check: 3,
            message: `${d.name}: "${d.value}" is not a valid CSS color value.`,
          });
        } else if (/^oklch\s*\(/i.test(d.value)) {
          if (!isValidOklch(d.value)) {
            findings.push({
              file: fileLabel,
              line: d.line,
              severity: 'error',
              check: 4,
              message: `${d.name}: oklch() value "${d.value}" failed to parse (missing L/C/H).`,
            });
          }
        }
      } else if (isNumericTokenName(d.name)) {
        if (isUnitlessAllowed(d.name)) {
          // Allow unitless number for line-height / font-weight
          if (!/^-?\d+(?:\.\d+)?$/.test(d.value.trim()) && !FUNC_PASS_RE.test(d.value.trim())) {
            // Falls through to standard numeric validation
            if (!isValidNumericValue(d.value)) {
              findings.push({
                file: fileLabel,
                line: d.line,
                severity: 'error',
                check: 5,
                message: `${d.name}: "${d.value}" is not a valid numeric value (expected number, var(...), or value with unit).`,
              });
            }
          }
        } else if (!isValidNumericValue(d.value)) {
          findings.push({
            file: fileLabel,
            line: d.line,
            severity: 'error',
            check: 5,
            message: `${d.name}: "${d.value}" must end in a unit (rem, px, %, em, vh, vw, fr) or be 0.`,
          });
        }
      }
    }

    // Check 6 — file contains at least one theme selector with declarations
    if (!parsed.hasThemeSelector || parsed.decls.length === 0) {
      findings.push({
        file: fileLabel,
        line: 1,
        severity: 'error',
        check: 6,
        message: parsed.hasThemeSelector
          ? `No --vxa-* declarations found.`
          : `No theme selector (:root, [data-theme=...], .brand-*, or html:has(.brand-*)) found.`,
      });
    }

    // Check 7 — @figmaFileKey header matches active project
    if (projectFileKey && parsed.figmaFileKey && parsed.figmaFileKey !== projectFileKey) {
      findings.push({
        file: fileLabel,
        line: 1,
        severity: 'warn',
        check: 7,
        message: `@figmaFileKey ${parsed.figmaFileKey} does not match project fileKey ${projectFileKey}.`,
      });
    }
  }

  // Check 8 — dark/light parity of color keys
  for (const filePath of files) {
    const lightPath = siblingLightModeFile(filePath, files);
    if (!lightPath) continue;
    const dark = parsedByPath.get(filePath)!;
    const light = parsedByPath.get(lightPath)!;
    const darkKeys = colorKeysOf(dark);
    const lightKeys = colorKeysOf(light);
    const missingInDark: string[] = [];
    for (const k of lightKeys) if (!darkKeys.has(k)) missingInDark.push(k);
    if (missingInDark.length > 0) {
      findings.push({
        file: path.basename(filePath),
        line: 1,
        severity: 'warn',
        check: 8,
        message: `Missing ${missingInDark.length} color key(s) present in ${path.basename(lightPath)}: ${missingInDark.slice(0, 5).join(', ')}${missingInDark.length > 5 ? '…' : ''}`,
      });
    }
  }

  return summarize(findings, files.length);
}

const TEXT_UTILITY_BLOCK_RE = /@utility\s+(text-vxa-[a-z0-9-]+)\s*\{([^}]*(?:\{[^}]*\}[^}]*)*)\}/gi;
const FONT_SIZE_DECL_RE = /font-size\s*:\s*([^;{}]+);/i;
const LINE_HEIGHT_DECL_RE = /line-height\s*:\s*([^;{}]+);/i;

export function validateTextUtilityCss(textVxaPath: string): ValidationResult {
  const findings: ValidationFinding[] = [];
  if (!fs.existsSync(textVxaPath)) return summarize(findings, 0);
  const source = fs.readFileSync(textVxaPath, 'utf8');
  const lines = source.split(/\r?\n/);
  const fileLabel = path.basename(textVxaPath);

  // Check 1 — [object Object] / undefined / null / NaN literals
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.includes('[object Object]')) {
      findings.push({
        file: fileLabel,
        line: i + 1,
        severity: 'error',
        check: 1,
        message: `Contains "[object Object]" — likely token-conversion corruption.`,
      });
    }
    const bad = isInvalidLiteral(line);
    if (bad && bad.match !== '[object Object]') {
      findings.push({
        file: fileLabel,
        line: i + 1,
        severity: 'error',
        check: 1,
        message: `Contains "${bad.match}" literal.`,
      });
    }
  }

  // Check 2 — every .text-vxa-* / @utility text-vxa-* block declares both
  // font-size and line-height (in the top-level block, not just media queries).
  TEXT_UTILITY_BLOCK_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TEXT_UTILITY_BLOCK_RE.exec(source)) !== null) {
    const utilityName = m[1];
    const body = m[2];
    // Find the line number where this block starts
    const startIdx = m.index;
    const lineNum = source.slice(0, startIdx).split(/\r?\n/).length;
    // Strip nested @media blocks to inspect only top-level declarations
    const topLevel = body.replace(/@media[^{]*\{[^}]*\}/g, '');
    const fs_ = topLevel.match(FONT_SIZE_DECL_RE);
    const lh_ = topLevel.match(LINE_HEIGHT_DECL_RE);
    if (!fs_ || !lh_) {
      findings.push({
        file: fileLabel,
        line: lineNum,
        severity: 'error',
        check: 2,
        message: `${utilityName}: missing ${[!fs_ && 'font-size', !lh_ && 'line-height'].filter(Boolean).join(' and ')} at top level.`,
      });
      continue;
    }
    // Check 3 — font-size value ends in rem/px (or is var()/calc())
    const fsVal = fs_[1].trim();
    if (!FUNC_PASS_RE.test(fsVal) && !/(rem|px|em|%)\s*$/i.test(fsVal)) {
      findings.push({
        file: fileLabel,
        line: lineNum,
        severity: 'warn',
        check: 3,
        message: `${utilityName}: font-size "${fsVal}" is unitless or has unexpected unit.`,
      });
    }
  }

  return summarize(findings, 1);
}

export interface ValidateGeneratedCssOptions {
  themesDir?: string;
  textVxaPath?: string;
  projectFileKey?: string;
}

export function validateGeneratedCss(opts: ValidateGeneratedCssOptions): ValidationResult {
  const findings: ValidationFinding[] = [];
  let filesChecked = 0;

  if (opts.themesDir) {
    const r = validateThemeCss(opts.themesDir, opts.projectFileKey);
    findings.push(...r.findings);
    filesChecked += r.filesChecked;
  }
  if (opts.textVxaPath) {
    const r = validateTextUtilityCss(opts.textVxaPath);
    findings.push(...r.findings);
    filesChecked += r.filesChecked;
  }

  return summarize(findings, filesChecked);
}
