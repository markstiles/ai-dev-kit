/**
 * `vxa fonts:detect` — read typography tokens from `themes/brand-*.css`,
 * classify each font family as Google or local. Replaces the inline Node
 * probe that lived in `figma-sync-fonts/SKILL.md`.
 */

import fs from 'fs';
import path from 'path';

import { getActiveProject, readProjectConfig } from './projectConfig';

export interface FontsDetectOptions {
  root: string; // e.g. headapps/nextjs-content-sdk
  /** Override list of names to treat as Google. Case-insensitive. */
  extraGoogle?: string[];
  /** Override list of names to treat as local (wins over Google). */
  extraLocal?: string[];
  /**
   * Restrict scanning to these brand slugs (e.g. `['a', 'b']` → `brand-a.css`, `brand-b.css`).
   * When omitted, falls back to project-config.json's active project `brands` field, then to all
   * `brand-*.css` files.
   */
  brands?: string[];
  /**
   * Path to `.solution/figma-tokens.json`. Used as the primary source when theme CSS only
   * contains `var(--g-font-*)` passthroughs (the common case after `figma:write-theme-files`).
   * Defaults to `<cwd>/.solution/figma-tokens.json`. Pass `false` to disable the figma fallback.
   */
  figmaTokensPath?: string | false;
}

export interface FontsDetectResult {
  google: string[];
  local: string[];
  bySource: Record<string, string[]>; // brand file → font families
  /** brand slug (without `brand-` prefix) → role (heading|body|accent|informational) → family. Only populated when figma-tokens.json is consulted. */
  byBrandRole?: Record<string, Record<string, string>>;
}

/**
 * Static list of common Google Fonts. We avoid network calls; users can
 * override with `--google` / `--local` flags if a name is wrong.
 */
const GOOGLE_FONTS = new Set(
  [
    'ABeeZee',
    'Abel',
    'Abril Fatface',
    'Albert Sans',
    'Alegreya',
    'Alegreya Sans',
    'Alfa Slab One',
    'Anton',
    'Archivo',
    'Archivo Narrow',
    'Arvo',
    'Assistant',
    'Asap',
    'Barlow',
    'Barlow Condensed',
    'Bebas Neue',
    'Bitter',
    'Bricolage Grotesque',
    'Cabin',
    'Cairo',
    'Caveat',
    'Comfortaa',
    'Cormorant Garamond',
    'Crimson Text',
    'DM Mono',
    'DM Sans',
    'DM Serif Display',
    'DM Serif Text',
    'Dancing Script',
    'Domine',
    'EB Garamond',
    'Exo',
    'Exo 2',
    'Fira Code',
    'Fira Mono',
    'Fira Sans',
    'Fira Sans Condensed',
    'Fjalla One',
    'Geist',
    'Geist Mono',
    'Hind',
    'IBM Plex Mono',
    'IBM Plex Sans',
    'IBM Plex Sans Condensed',
    'IBM Plex Serif',
    'Inconsolata',
    'Inter',
    'Inter Tight',
    'JetBrains Mono',
    'Josefin Sans',
    'Jost',
    'Karla',
    'Lato',
    'Libre Baskerville',
    'Libre Franklin',
    'Lora',
    'Manrope',
    'Maven Pro',
    'Merriweather',
    'Merriweather Sans',
    'Mona Sans',
    'Montserrat',
    'Mukta',
    'Mulish',
    'Noto Sans',
    'Noto Sans Display',
    'Noto Sans Mono',
    'Noto Serif',
    'Nunito',
    'Nunito Sans',
    'Open Sans',
    'Oswald',
    'Outfit',
    'Overpass',
    'Oxygen',
    'PT Sans',
    'PT Sans Caption',
    'PT Sans Narrow',
    'PT Serif',
    'Pacifico',
    'Permanent Marker',
    'Playfair',
    'Playfair Display',
    'Plus Jakarta Sans',
    'Poppins',
    'Prata',
    'Public Sans',
    'Quattrocento',
    'Quattrocento Sans',
    'Quicksand',
    'Questrial',
    'Raleway',
    'Roboto',
    'Roboto Condensed',
    'Roboto Flex',
    'Roboto Mono',
    'Roboto Serif',
    'Roboto Slab',
    'Rubik',
    'Sora',
    'Source Code Pro',
    'Source Sans 3',
    'Source Sans Pro',
    'Source Serif 4',
    'Source Serif Pro',
    'Space Grotesk',
    'Space Mono',
    'Spectral',
    'Syne',
    'Tinos',
    'Titillium Web',
    'Ubuntu',
    'Ubuntu Mono',
    'Urbanist',
    'Varela Round',
    'Vollkorn',
    'Work Sans',
    'Yanone Kaffeesatz',
    'Zilla Slab',
  ].map((n) => n.toLowerCase())
);

const FONT_VAR_RE = /--vxa-font-family-[a-z0-9-]+\s*:\s*([^;]+);/gi;

/**
 * Extract font-family values from CSS text. Returns the first family in
 * each declaration (the primary face), unquoted.
 */
export function extractFontFamilies(css: string): string[] {
  const families: string[] = [];
  const seen = new Set<string>();
  let m: RegExpExecArray | null;
  FONT_VAR_RE.lastIndex = 0;
  while ((m = FONT_VAR_RE.exec(css)) !== null) {
    const value = m[1].trim();
    // Take only the first family in the stack (before any comma).
    const first = value.split(',')[0].trim().replace(/^['"]|['"]$/g, '').trim();
    if (!first) continue;
    // Skip generic CSS keywords.
    if (/^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[a-z-]+|inherit|initial|unset)$/i.test(first)) {
      continue;
    }
    // Skip CSS var() references — these point at upstream tokens, not concrete families.
    if (/^var\s*\(/i.test(first)) continue;
    const key = first.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    families.push(first);
  }
  return families;
}

export function isGoogleFont(name: string, extraGoogle: string[] = [], extraLocal: string[] = []): boolean {
  const lc = name.toLowerCase();
  if (extraLocal.map((s) => s.toLowerCase()).includes(lc)) return false;
  if (extraGoogle.map((s) => s.toLowerCase()).includes(lc)) return true;
  return GOOGLE_FONTS.has(lc);
}

/**
 * Read `fontFamily/*` STRING variables from `.solution/figma-tokens.json` and resolve them
 * per brand using the file's top-level `modes` map.
 *
 * The theme CSS produced by `figma:write-theme-files` maps `--vxa-font-family-*` to
 * `var(--g-font-*)` runtime passthroughs, so the CSS-only path yields zero families. This is
 * the authoritative source — Figma's `Tailwind CSS Classes` collection holds the real names
 * (e.g. `Poppins`, `Inter`) keyed per mode.
 *
 * Returns `bySource` keyed in the same shape as `detectFonts` (`brand-{slug}.css`) so the two
 * code paths are interchangeable.
 */
export function detectFontsFromFigmaTokens(
  figmaTokensPath: string,
  brandSlugs?: string[] | null
): {
  google: string[];
  local: string[];
  bySource: Record<string, string[]>;
  byBrandRole: Record<string, Record<string, string>>;
} | null {
  if (!fs.existsSync(figmaTokensPath)) return null;

  let parsed: {
    modes?: Record<string, Record<string, string>>;
    collections?: Record<
      string,
      {
        variables?: Record<
          string,
          {
            type?: string;
            valuesByMode?: Record<string, { kind?: string; value?: unknown }>;
          }
        >;
      }
    >;
  };
  try {
    parsed = JSON.parse(fs.readFileSync(figmaTokensPath, 'utf8'));
  } catch {
    return null;
  }

  const modeMap = parsed.modes ?? {};
  const collection = parsed.collections?.['Tailwind CSS Classes'];
  if (!collection?.variables) return null;

  // Build (brand → { role → family }) by walking each fontFamily/* variable's valuesByMode and
  // looking up which brand owns each mode id under modes[brand]["Tailwind CSS Classes"].
  // Caller may pass slugs in either shape (`a` or `brand-a`); normalize to bare slug for matching.
  const allowedBareSlugs =
    brandSlugs && brandSlugs.length > 0
      ? new Set(brandSlugs.map((s) => (s.startsWith('brand-') ? s.slice('brand-'.length) : s)))
      : null;
  const byBrand: Record<string, string[]> = {};
  const seenPerBrand: Record<string, Set<string>> = {};
  const byBrandRole: Record<string, Record<string, string>> = {};
  const allFamilies = new Set<string>();

  for (const [varName, def] of Object.entries(collection.variables)) {
    const roleMatch = varName.match(/^font-?family\/([a-z0-9-]+)/i);
    if (!roleMatch) continue;
    const role = roleMatch[1].toLowerCase();
    if (def.type !== 'STRING') continue;
    const valuesByMode = def.valuesByMode ?? {};
    for (const [modeId, entry] of Object.entries(valuesByMode)) {
      const family = typeof entry?.value === 'string' ? entry.value.trim() : '';
      if (!family) continue;

      // Find every brand whose Tailwind CSS Classes mode matches this id.
      for (const [brandSlug, brandModes] of Object.entries(modeMap)) {
        if (brandModes['Tailwind CSS Classes'] !== modeId) continue;
        const bareSlug = brandSlug.startsWith('brand-') ? brandSlug.slice('brand-'.length) : brandSlug;
        if (allowedBareSlugs && !allowedBareSlugs.has(bareSlug)) continue;
        const seen = (seenPerBrand[brandSlug] ??= new Set());
        const key = family.toLowerCase();
        (byBrandRole[bareSlug] ??= {})[role] = family;
        if (seen.has(key)) continue;
        seen.add(key);
        (byBrand[brandSlug] ??= []).push(family);
        allFamilies.add(family);
      }
    }
  }

  if (Object.keys(byBrand).length === 0) return null;

  // Normalize keys to `brand-{slug}.css` to match the CSS path's bySource shape.
  const bySource: Record<string, string[]> = {};
  for (const [slug, families] of Object.entries(byBrand)) {
    // Figma mode keys may already include the `brand-` prefix (e.g. `brand-a`); strip it before
    // re-applying so the result is always `brand-{slug}.css` and never `brand-brand-a.css`.
    const baseSlug = slug.startsWith('brand-') ? slug.slice('brand-'.length) : slug;
    bySource[`brand-${baseSlug}.css`] = families;
  }

  const google: string[] = [];
  const local: string[] = [];
  for (const fam of Array.from(allFamilies).sort((a, b) => a.localeCompare(b))) {
    if (isGoogleFont(fam)) google.push(fam);
    else local.push(fam);
  }
  return { google, local, bySource, byBrandRole };
}

export function detectFonts(opts: FontsDetectOptions): FontsDetectResult {
  const themesDir = path.join(path.resolve(opts.root), 'src', 'styles', 'themes');
  const bySource: Record<string, string[]> = {};
  const allFamilies = new Set<string>();

  let brandSlugs: string[] | null = opts.brands && opts.brands.length > 0 ? opts.brands : null;
  if (!brandSlugs) {
    try {
      const cfg = readProjectConfig();
      const { entry } = getActiveProject(cfg);
      if (entry.brands && entry.brands.length > 0) brandSlugs = entry.brands;
    } catch {
      // No project config or ambiguous active project — fall back to scanning all brand-*.css.
    }
  }
  const allowed = brandSlugs ? new Set(brandSlugs.map((s) => `brand-${s}.css`)) : null;

  if (fs.existsSync(themesDir)) {
    for (const f of fs.readdirSync(themesDir).sort()) {
      if (!/^brand-.*\.css$/.test(f)) continue;
      if (allowed && !allowed.has(f)) continue;
      const css = fs.readFileSync(path.join(themesDir, f), 'utf8');
      const families = extractFontFamilies(css);
      bySource[f] = families;
      for (const fam of families) allFamilies.add(fam);
    }
  }

  // Per-brand supplement from `.solution/figma-tokens.json`. Theme CSS commonly maps
  // `--vxa-font-family-*` to `var(--g-font-*)` runtime passthroughs (the writer's default), so
  // those brands yield empty arrays from the CSS path. Fill them in from the authoritative Figma
  // source. Brands that already resolved a literal font name (e.g. legacy `brand-velir.css`) are
  // left untouched.
  let byBrandRole: Record<string, Record<string, string>> | undefined;
  if (opts.figmaTokensPath !== false) {
    const figmaTokensPath =
      opts.figmaTokensPath ?? path.join(process.cwd(), '.solution', 'figma-tokens.json');
    const figmaResult = detectFontsFromFigmaTokens(figmaTokensPath, brandSlugs);
    if (figmaResult) {
      byBrandRole = figmaResult.byBrandRole;
      for (const [sourceKey, families] of Object.entries(figmaResult.bySource)) {
        // Only supplement empty / missing brand entries — never overwrite a CSS-derived literal.
        const existing = bySource[sourceKey];
        if (!existing || existing.length === 0) {
          bySource[sourceKey] = families;
          for (const fam of families) allFamilies.add(fam);
        }
      }
    }
  }

  const google: string[] = [];
  const local: string[] = [];
  for (const fam of Array.from(allFamilies).sort((a, b) => a.localeCompare(b))) {
    if (isGoogleFont(fam, opts.extraGoogle, opts.extraLocal)) google.push(fam);
    else local.push(fam);
  }

  return { google, local, bySource, byBrandRole };
}
