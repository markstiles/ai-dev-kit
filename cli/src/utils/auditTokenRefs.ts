/**
 * `vxa audit:token-refs` — scan source for className token refs and
 * `var(--vxa-*)` usages, cross-check against `@theme inline` declarations
 * and `--vxa-*` definitions in `themes/brand-*.css`.
 *
 * Targets retro item #6 (silent `destructive` token gap) and item #9
 * (typography rule violations like a typography class + `leading-*`).
 */

import fs from 'fs';
import path from 'path';

export interface AuditOptions {
  root: string; // e.g. headapps/nextjs-content-sdk
  ignore?: string[]; // glob-ish substrings (simple includes match) to skip
}

export interface UnresolvedRef {
  kind: 'className' | 'var' | 'typography-rule';
  token: string;
  file: string;
  line: number;
  hint?: string;
}

export interface AuditResult {
  /** True only when there are no missing token definitions (className + var kinds). */
  ok: boolean;
  /** Missing token definitions — className and var kinds only. These block the pipeline. */
  unresolved: UnresolvedRef[];
  /**
   * Component markup lint violations (typography-rule kind).
   * These are reported but do NOT affect `ok` or the exit code — they belong
   * to the component layer, not the design-system definition layer.
   */
  warnings: UnresolvedRef[];
  scannedFiles: number;
  definedColorTokens: string[];
  definedVxaVars: string[];
  definedTextUtilities: string[];
}

const SOURCE_EXTS = new Set(['.ts', '.tsx', '.css']);

// className prefix → which token "namespaces" in `@theme inline` to check.
// Tailwind v4 accepts `--color-X` for both `bg-X` and `text-X` by default;
// `border-X` and `ring-X` likewise. We also accept namespace-specific
// declarations (`--background-X`, `--border-X`, `--ring-X`).
const CLASS_PREFIX_NAMESPACES: Record<string, string[]> = {
  bg: ['color', 'background'],
  text: ['color', 'text'],
  border: ['color', 'border'],
  ring: ['color', 'ring'],
  from: ['color'],
  to: ['color'],
  via: ['color'],
};

// Built-in Tailwind tokens that don't require a theme declaration.
const TAILWIND_BUILTINS = new Set([
  // Color keywords
  'transparent', 'current', 'inherit', 'initial', 'unset', 'auto', 'none', 'white', 'black',
  // Text sizes (built-in Tailwind scale)
  'xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl', '6xl', '7xl', '8xl', '9xl',
  // Text alignment
  'left', 'right', 'center', 'justify', 'start', 'end',
  // Text transform / decoration / overflow
  'uppercase', 'lowercase', 'capitalize', 'normal-case',
  'underline', 'overline', 'line-through', 'no-underline',
  'ellipsis', 'clip', 'wrap', 'nowrap', 'balance', 'pretty',
  // Border sides (border-b, border-t, border-l, border-r, border-x, border-y)
  'b', 't', 'l', 'r', 'x', 'y',
  // Border styles
  'solid', 'dashed', 'dotted', 'double', 'hidden',
  // Gradient / position direction words (to-t, to-b, to-top, from-top, etc.)
  'top', 'bottom',
  // Misc layout values that match the prefix pattern but are not colors
  'full', 'screen', 'fit', 'max', 'min', 'svh', 'dvh', 'inset',
]);

// Tailwind palette names — anything like `red-500` is built-in.
const PALETTE_NAMES = new Set([
  'slate',
  'gray',
  'zinc',
  'neutral',
  'stone',
  'red',
  'orange',
  'amber',
  'yellow',
  'lime',
  'green',
  'emerald',
  'teal',
  'cyan',
  'sky',
  'blue',
  'indigo',
  'violet',
  'purple',
  'fuchsia',
  'pink',
  'rose',
]);

function isBuiltinToken(token: string): boolean {
  if (TAILWIND_BUILTINS.has(token)) return true;
  if (token.startsWith('[') && token.endsWith(']')) return true; // arbitrary value
  if (/^#[0-9a-f]{3,8}$/i.test(token)) return true;
  // palette like `red-500` or `red-500/50`
  const m = token.match(/^([a-z]+)-\d+(?:\/\d+)?$/i);
  if (m && PALETTE_NAMES.has(m[1].toLowerCase())) return true;
  // Single character tokens (e.g. `text-a`, `border-b`, `border-x`, `border-y`)
  // are almost never VXA color tokens — they are Tailwind side/axis utilities.
  if (/^[a-z]$/.test(token)) return true;
  // border-b-{n}, border-t-{n}, border-l-{n}, border-r-{n} — border width utilities
  if (/^[btlrxy]-\d+$/.test(token)) return true;
  // border-{side}-transparent: border-l-transparent, border-t-transparent etc.
  if (/^[btlrxy]-transparent$/.test(token)) return true;
  // Animation slide-in-from / translate-to direction values: top-2, right-2, left-52, top- etc.
  // These appear inside `slide-in-from-top-2` or `data-[side=*]:slide-in-from-right-2`.
  // The \b in CLASS_TOKEN_RE fires after the hyphen, matching `from` / `to` as prefix
  // and `top-2`, `right-52`, `left-1` etc. as the name.
  if (/^(top|bottom|left|right)-?\d*$/.test(token)) return true;
  // bg-gradient-to-{direction} — background image utility, not a color
  if (/^gradient-to-[a-z]+$/.test(token)) return true;
  // bg-opacity-{n} — opacity modifier utility
  if (/^opacity-\d+$/.test(token)) return true;
  // Custom Storybook / story-only class names that contain a suffix unlikely
  // to ever be a real token (e.g. to-top-story-root). Heuristic: names with
  // `story` in them are non-token story harness classes.
  if (token.includes('story')) return true;
  return false;
}

function walk(dir: string, ignore: string[], out: string[]): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (ignore.some((pat) => full.includes(pat))) continue;
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.next' || entry.name === 'dist') continue;
      walk(full, ignore, out);
    } else if (entry.isFile() && SOURCE_EXTS.has(path.extname(entry.name))) {
      out.push(full);
    }
  }
}

/**
 * Parse `@theme inline { --color-foo: ...; --font-foo: ...; }` blocks.
 * Returns map of namespace → set of token names.
 *
 * Example: `--color-primary: ...` → namespace 'color', name 'primary'.
 */
export function parseInlineTheme(css: string): Record<string, Set<string>> {
  const out: Record<string, Set<string>> = {};
  // Collect all --foo-bar declarations. We don't strictly need to be inside
  // `@theme inline { ... }` — any top-level CSS custom property in inline.css
  // is what Tailwind picks up.
  const re = /--([a-z][a-z0-9]*)-([a-z0-9][a-z0-9-]*)\s*:/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(css)) !== null) {
    const ns = m[1].toLowerCase();
    const name = m[2].toLowerCase();
    if (!out[ns]) out[ns] = new Set();
    out[ns].add(name);
  }
  return out;
}

/** Parse `--vxa-foo-bar: VALUE;` declarations into a set of full names (`foo-bar`). */
export function parseVxaVars(css: string): Set<string> {
  const out = new Set<string>();
  const re = /--vxa-([a-z0-9][a-z0-9-]*)\s*:/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(css)) !== null) out.add(m[1].toLowerCase());
  return out;
}

/**
 * Parse text utility names from a CSS file. Recognizes both:
 *   - Legacy `.text-{name} { ... }` selectors
 *   - Tailwind v4 `@utility text-{name} { ... }` blocks (current generator output)
 * Returns the utility names without the `text-` prefix (e.g. `heading-a`, `body-sm`).
 */
export function parseTextUtilities(css: string): Set<string> {
  const out = new Set<string>();
  const selectorRe = /\.text-([a-z][a-z0-9-]+)\s*\{/gi;
  const utilityRe = /@utility\s+text-([a-z][a-z0-9-]+)\s*\{/gi;
  let m: RegExpExecArray | null;
  while ((m = selectorRe.exec(css)) !== null) out.add(m[1].toLowerCase());
  while ((m = utilityRe.exec(css)) !== null) out.add(m[1].toLowerCase());
  return out;
}

function lineNumber(src: string, idx: number): number {
  let n = 1;
  for (let i = 0; i < idx && i < src.length; i++) {
    if (src.charCodeAt(i) === 10) n++;
  }
  return n;
}

const CLASS_TOKEN_RE =
  /\b(bg|text|border|ring|from|to|via)-((?:vxa-)?[a-z][a-z0-9-]*(?:\/[0-9]+)?)/gi;
const VAR_REF_RE = /var\(\s*--vxa-([a-z0-9][a-z0-9-]*)\s*\)/gi;
// className="..." / className='...' / className={`...`} attribute literals
const CLASSNAME_BLOCK_RE = /(?:className|class)\s*=\s*(?:"([^"]+)"|'([^']+)'|\{`([^`]+)`\})/g;
// Plain string literals inside cn(...) / clsx(...) / classnames(...) helper calls.
// We capture each string arg individually so a typography-rule check sees
// the same typography class + `leading-*` collisions as a direct className literal.
const CN_HELPER_RE = /\b(?:cn|clsx|classnames|tw)\s*\(([^)]*)\)/g;
const CN_STRING_ARG_RE = /"([^"]+)"|'([^']+)'|`([^`]+)`/g;
// Match any text utility that maps to a font-size (detected by presence in text utility CSS)
const TEXT_UTILITY_LEADING_RE = /text-[a-z][a-z0-9-]+/;
const LEADING_RE = /\bleading-[a-z0-9.-]+/;

interface CollectedRef {
  prefix: string;
  name: string;
  file: string;
  line: number;
}

interface CollectedVarRef {
  name: string;
  file: string;
  line: number;
}

interface CollectedTypoViolation {
  snippet: string;
  file: string;
  line: number;
}

function collectRefs(file: string, src: string) {
  const classRefs: CollectedRef[] = [];
  const varRefs: CollectedVarRef[] = [];
  const typoViolations: CollectedTypoViolation[] = [];

  let m: RegExpExecArray | null;

  // --- Extract className block content first, then scan for token refs within
  // those blocks only (not raw file text). This prevents false positives from
  // ring-offset-*, text-xl, border-b, to-top etc. appearing in non-class contexts.
  const classNameBlocks: Array<{ content: string; offset: number }> = [];

  CLASSNAME_BLOCK_RE.lastIndex = 0;
  while ((m = CLASSNAME_BLOCK_RE.exec(src)) !== null) {
    const content = m[1] || m[2] || m[3] || '';
    classNameBlocks.push({ content, offset: m.index });
  }

  CN_HELPER_RE.lastIndex = 0;
  let helperMatch: RegExpExecArray | null;
  while ((helperMatch = CN_HELPER_RE.exec(src)) !== null) {
    const args = helperMatch[1] ?? '';
    const argsStart = helperMatch.index + helperMatch[0].indexOf('(') + 1;
    CN_STRING_ARG_RE.lastIndex = 0;
    let argMatch: RegExpExecArray | null;
    while ((argMatch = CN_STRING_ARG_RE.exec(args)) !== null) {
      const content = argMatch[1] ?? argMatch[2] ?? argMatch[3] ?? '';
      classNameBlocks.push({ content, offset: argsStart + argMatch.index });
    }
  }

  for (const { content, offset } of classNameBlocks) {
    CLASS_TOKEN_RE.lastIndex = 0;
    while ((m = CLASS_TOKEN_RE.exec(content)) !== null) {
      const prefix = m[1].toLowerCase();
      let name = m[2].toLowerCase();
      // Strip opacity modifier like `/50`
      name = name.split('/')[0];

      // ring-offset-{color}: strip the `offset-` part and check the color token.
      // ring-offset-{number} (e.g. ring-offset-2) is a built-in — skip entirely.
      if (prefix === 'ring' && name.startsWith('offset-')) {
        const colorPart = name.slice('offset-'.length);
        if (!colorPart || /^\d+$/.test(colorPart)) continue;
        classRefs.push({ prefix: 'ring', name: colorPart, file, line: lineNumber(src, offset + m.index) });
        continue;
      }

      classRefs.push({ prefix, name, file, line: lineNumber(src, offset + m.index) });
    }
  }

  VAR_REF_RE.lastIndex = 0;
  while ((m = VAR_REF_RE.exec(src)) !== null) {
    varRefs.push({ name: m[1].toLowerCase(), file, line: lineNumber(src, m.index) });
  }

  const checkTypoBlock = (block: string, idx: number) => {
    if (TEXT_UTILITY_LEADING_RE.test(block) && LEADING_RE.test(block)) {
      typoViolations.push({ snippet: block.trim().slice(0, 120), file, line: lineNumber(src, idx) });
    }
  };

  // Typography rule (item #9): className strings combining a text utility with leading-*.
  CLASSNAME_BLOCK_RE.lastIndex = 0;
  while ((m = CLASSNAME_BLOCK_RE.exec(src)) !== null) {
    checkTypoBlock(m[1] || m[2] || m[3] || '', m.index);
  }

  // Same rule, but inside cn(...)/clsx(...)/classnames(...)/tw(...) helpers,
  // which are the dominant pattern in the headapps codebase.
  CN_HELPER_RE.lastIndex = 0;
  while ((helperMatch = CN_HELPER_RE.exec(src)) !== null) {
    const args = helperMatch[1] ?? '';
    const argsStart = helperMatch.index + helperMatch[0].indexOf('(') + 1;
    CN_STRING_ARG_RE.lastIndex = 0;
    let argMatch: RegExpExecArray | null;
    while ((argMatch = CN_STRING_ARG_RE.exec(args)) !== null) {
      const literal = argMatch[1] ?? argMatch[2] ?? argMatch[3] ?? '';
      checkTypoBlock(literal, argsStart + argMatch.index);
    }
  }

  return { classRefs, varRefs, typoViolations };
}

export function auditTokenRefs(opts: AuditOptions): AuditResult {
  const root = path.resolve(opts.root);
  const ignore = opts.ignore ?? [];
  const themesDir = path.join(root, 'src', 'styles', 'themes');
  const inlinePath = path.join(themesDir, 'inline.css');

  // Defined tokens
  const inlineCss = fs.existsSync(inlinePath) ? fs.readFileSync(inlinePath, 'utf8') : '';
  const themeNamespaces = parseInlineTheme(inlineCss);

  const vxaVars = new Set<string>();
  if (fs.existsSync(themesDir)) {
    for (const f of fs.readdirSync(themesDir)) {
      if (/^brand-.*\.css$/.test(f)) {
        const css = fs.readFileSync(path.join(themesDir, f), 'utf8');
        for (const v of parseVxaVars(css)) vxaVars.add(v);
      }
    }
  }

  // Optional text-vxa.css utility set
  const textUtilities = new Set<string>();
  const textVxaPath = path.join(root, 'src', 'styles', 'text-vxa.css');
  if (fs.existsSync(textVxaPath)) {
    for (const t of parseTextUtilities(fs.readFileSync(textVxaPath, 'utf8'))) textUtilities.add(t);
  }
  // Also seed from @theme inline --text-vxa-* declarations in inline.css.
  // Tailwind v4 generates utility classes from @theme variables at build time,
  // so a --text-vxa-foo entry in inline.css is sufficient to resolve text-vxa-foo.
  if (themeNamespaces['text']) {
    for (const name of themeNamespaces['text']) textUtilities.add(name);
  }

  // Walk source
  const files: string[] = [];
  walk(path.join(root, 'src'), ignore, files);

  const unresolved: UnresolvedRef[] = [];
  const typoWarnings: UnresolvedRef[] = [];
  const seen = new Set<string>();

  function flag(ref: UnresolvedRef) {
    const key = `${ref.kind}|${ref.token}|${ref.file}:${ref.line}`;
    if (seen.has(key)) return;
    seen.add(key);
    unresolved.push(ref);
  }

  for (const file of files) {
    let src = '';
    try {
      src = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    const { classRefs, varRefs, typoViolations } = collectRefs(file, src);

    for (const ref of classRefs) {
      if (isBuiltinToken(ref.name)) continue;

      // Special case: text utilities — must exist in text utility CSS set.
      if (ref.prefix === 'text' && textUtilities.has(ref.name)) {
        continue;
      }
      if (ref.prefix === 'text' && ref.name.startsWith('vxa-')) {
        if (!textUtilities.has(ref.name)) {
          flag({
            kind: 'className',
            token: `${ref.prefix}-${ref.name}`,
            file: path.relative(root, ref.file),
            line: ref.line,
            hint: `No matching .text-${ref.name} rule in text utility CSS`,
          });
        }
        continue;
      }

      const namespaces = CLASS_PREFIX_NAMESPACES[ref.prefix] ?? ['color'];
      const found = namespaces.some((ns) => themeNamespaces[ns]?.has(ref.name));
      if (!found) {
        flag({
          kind: 'className',
          token: `${ref.prefix}-${ref.name}`,
          file: path.relative(root, ref.file),
          line: ref.line,
          hint: `No --${namespaces[0]}-${ref.name} declaration in src/styles/themes/inline.css`,
        });
      }
    }

    for (const ref of varRefs) {
      if (!vxaVars.has(ref.name)) {
        flag({
          kind: 'var',
          token: `var(--vxa-${ref.name})`,
          file: path.relative(root, ref.file),
          line: ref.line,
          hint: `No --vxa-${ref.name} definition in src/styles/themes/brand-*.css`,
        });
      }
    }

    for (const v of typoViolations) {
      // typography-rule violations are component markup lint issues, not missing
      // token definitions — they go to warnings, not unresolved.
      typoWarnings.push({
        kind: 'typography-rule',
        token: v.snippet,
        file: path.relative(root, v.file),
        line: v.line,
        hint: `typography utilities may already include line-height; remove the leading-* class or verify in typography.instructions.md`,
      });
    }
  }

  // Collect summary lists
  const definedColorTokens = Array.from(themeNamespaces.color ?? new Set<string>()).sort();
  const definedVxaVars = Array.from(vxaVars).sort();
  const definedTextUtilities = Array.from(textUtilities).sort();

  return {
    ok: unresolved.length === 0,
    unresolved,
    warnings: typoWarnings,
    scannedFiles: files.length,
    definedColorTokens,
    definedVxaVars,
    definedTextUtilities,
  };
}
