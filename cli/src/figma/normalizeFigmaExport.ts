/**
 * Normalize a raw Figma extraction (one or more `FigmaExportPayload`-shaped
 * chunks, as produced by Path 1 / Path 5 of the Token Extraction Cascade)
 * into the canonical `TokenDocument` shape consumed by `figma:write-theme-files`.
 *
 * Source shape (from `figmaExportCollection.ts` and the cascade):
 *
 *   {
 *     fileKey?: string;
 *     collections: [
 *       {
 *         name: string,
 *         modes: [{ modeId: string, name: string }],
 *         variables: [
 *           { id?: string, name: string, resolvedType: 'COLOR'|'FLOAT'|'STRING',
 *             valuesByMode: { [modeId]: RGBA | number | string |
 *                                       { type: 'VARIABLE_ALIAS', id } } }
 *         ]
 *       }
 *     ]
 *   }
 *
 * Target: `TokenDocument` (see `tokenSchema.ts`) — values become
 * `{kind: 'raw', ...}` or `{kind: 'alias', ref, refCollection}`, and the
 * top-level `modes` map binds derived theme names ("Brand A Dark" →
 * "brand-a-dark") to per-collection modeIds.
 *
 * Aliases keyed by Figma `VariableID:` are translated to name+collection
 * references via an id index built across all input collections.
 */

import type {
  TokenDocument,
  Variable,
  ValueByMode,
  VariableType,
} from './tokenSchema';

// ---------------------------------------------------------------------------
// Source-shape types (intentionally permissive — accept what Figma emits)
// ---------------------------------------------------------------------------

export interface SourceVariable {
  id?: string;
  name: string;
  resolvedType?: 'COLOR' | 'FLOAT' | 'STRING' | string;
  valuesByMode: Record<string, unknown>;
}

export interface SourceMode {
  modeId: string;
  name: string;
}

export interface SourceCollection {
  id?: string;
  name: string;
  modes: SourceMode[];
  variables: SourceVariable[];
}

export interface SourcePayload {
  fileKey?: string;
  collections: SourceCollection[];
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface NormalizeOptions {
  /** Override fileKey if not present in the source payload(s). */
  fileKey?: string;
  /** ISO timestamp recorded in the canonical document. Defaults to `new Date().toISOString()`. */
  fetchedAt?: string;
  /**
   * Allowlist of collection names that are permitted to register theme-mode
   * bindings in the output `modes` map. Collections NOT in this list still
   * have their variables included (so cross-collection aliases resolve) but
   * their modes never become CSS theme files.
   *
   * When omitted the default heuristic applies: any collection whose name
   * contains the word "Color" (case-insensitive) is treated as a
   * theme-driving collection. This prevents responsive-scale collections
   * (e.g. "Tailwind CSS Classes" with modes xs-sm / md-lg / xl-2xl-3xl)
   * from generating spurious theme CSS files.
   *
   * Pass an explicit list to override the heuristic:
   *   ["Color Theming", "Color Semantics"]
   */
  themeCollections?: string[];
  /**
   * Collection names that are palette/reference collections — raw color
   * swatches used as alias targets (e.g. "Color Theming") but not themes
   * themselves.
   *
   * Palette collections:
   *   - Are kept in `doc.collections` so aliases against them still resolve.
   *   - Are bound to existing themes (mode-name match only) so modeIds exist
   *     for alias traversal — but they cannot create new theme keys.
   *   - Are listed in `doc.paletteCollections` so the CSS emitter skips them
   *     for direct emission (no --vxa-* vars from the palette itself).
   *
   * Example: ["Color Theming"]
   */
  paletteCollections?: string[];
}

export interface NormalizeResult {
  document: TokenDocument;
  /** Diagnostics for variables/modes that were skipped or could not be normalized. */
  warnings: NormalizeWarning[];
}

export interface NormalizeWarning {
  kind:
    | 'unknown-variable-type'
    | 'unresolvable-alias-id'
    | 'malformed-color'
    | 'unexpected-value-shape'
    | 'duplicate-variable-name'
    | 'mode-name-collision';
  variable?: string;
  collection?: string;
  detail: string;
}

/**
 * If all mode names in a collection look like responsive breakpoint labels
 * (xs, sm, md, lg, xl, 2xl, 3xl), sort them smallest-to-largest so that
 * downstream code can reliably use modeIds[0]=xs and modeIds[last]=xl
 * regardless of Figma's arbitrary insertion order.
 *
 * Collections with non-responsive mode names (e.g. "brand-a", "brand-b")
 * are returned unchanged.
 */
function sortModesForResponsiveCollection(modes: SourceMode[]): SourceMode[] {
  const RESPONSIVE_PATTERN = /\b(xs|sm|md|lg|xl|2xl|3xl)\b/i;
  if (!modes.every(m => RESPONSIVE_PATTERN.test(m.name))) return modes;
  const order = (name: string): number => {
    const n = name.toLowerCase();
    if (/xl/.test(n)) return 2;
    if (/\b(md|lg)\b/.test(n)) return 1;
    return 0; // xs, sm, or anything unrecognized → smallest
  };
  return [...modes].sort((a, b) => order(a.name) - order(b.name));
}

export function normalizeFigmaExport(
  payloads: SourcePayload[],
  options: NormalizeOptions = {}
): NormalizeResult {
  const warnings: NormalizeWarning[] = [];
  const merged = mergeChunks(payloads);

  const fileKey = options.fileKey ?? merged.fileKey;
  if (!fileKey) {
    throw new Error('normalizeFigmaExport: fileKey is required (provide --file-key or include in payload).');
  }

  // Determine which collections are allowed to register theme-mode bindings.
  // Explicit allowlist takes priority; otherwise fall back to the "contains
  // 'Color'" heuristic which blocks responsive-scale collections like
  // "Tailwind CSS Classes" (modes: xs-sm, md-lg, xl-2xl-3xl) from producing
  // spurious theme CSS files.
  //
  // Palette collections are ALWAYS excluded from creating new theme keys
  // (sub-pass A), even if they would otherwise pass the filter.
  const paletteSet = new Set<string>(options.paletteCollections ?? []);
  const themeCollectionFilter: ((name: string) => boolean) = options.themeCollections
    ? ((name) => options.themeCollections!.includes(name) && !paletteSet.has(name))
    : ((name) => /color/i.test(name) && !paletteSet.has(name));

  // Build id → { collectionName, variableName } index for alias translation.
  const idIndex = new Map<string, { collection: string; name: string }>();
  for (const coll of merged.collections) {
    for (const v of coll.variables) {
      if (v.id) idIndex.set(v.id, { collection: coll.name, name: v.name });
    }
  }

  // Build canonical collections + per-collection modeId list.
  const canonicalCollections: TokenDocument['collections'] = {};
  // themeName → collectionName → modeId
  const modes: TokenDocument['modes'] = {};

  for (const coll of merged.collections) {
    const variables: Record<string, Variable> = {};
    const seenNames = new Set<string>();

    for (const v of coll.variables) {
      if (seenNames.has(v.name)) {
        warnings.push({
          kind: 'duplicate-variable-name',
          collection: coll.name,
          variable: v.name,
          detail: `Variable name '${v.name}' appears more than once in collection '${coll.name}'; keeping first occurrence.`,
        });
        continue;
      }
      seenNames.add(v.name);

      const type = normalizeType(v.resolvedType);
      if (!type) {
        warnings.push({
          kind: 'unknown-variable-type',
          collection: coll.name,
          variable: v.name,
          detail: `Variable '${v.name}' has unsupported resolvedType '${String(v.resolvedType)}'; skipped.`,
        });
        continue;
      }

      const valuesByMode: Record<string, ValueByMode> = {};
      for (const [modeId, raw] of Object.entries(v.valuesByMode)) {
        const value = normalizeValue(raw, type, idIndex, warnings, coll.name, v.name);
        if (value) valuesByMode[modeId] = value;
      }
      if (Object.keys(valuesByMode).length === 0) continue;

      variables[v.name] = { type, valuesByMode };
    }

    canonicalCollections[coll.name] = {
      modes: sortModesForResponsiveCollection(coll.modes).map((m) => m.modeId),
      variables,
    };

    // Theme-name binding per collection (multi-mode collections only).
    //
    // Two-sub-pass strategy:
    // Sub-pass A (below): theme-creating collections register new theme keys.
    //   Only collections that pass the themeCollectionFilter may create keys —
    //   this prevents responsive-scale collections (e.g. "Tailwind CSS Font
    //   Classes", modes: XS-SM, MD-LG, XL-2XL-3XL) from generating spurious
    //   theme CSS files.
    // Sub-pass B (after the loop): non-theme multi-mode collections bind their
    //   variables to EXISTING theme keys where the mode name matches — e.g.
    //   "Tailwind CSS Classes" (modes: Brand A, Brand B) contributes spacing/
    //   sizing tokens to brand-a and brand-b without creating new theme files.
    //
    // Single-mode collections are deferred to the second pass below so we can
    // distinguish "brand-named single mode" (bind only to that brand) from
    // "generic single mode" (e.g. shared `Value` palette → propagate everywhere).
    if (coll.modes.length === 1) continue;
    if (!themeCollectionFilter(coll.name)) continue; // sub-pass A only — sub-pass B runs below
    for (const m of coll.modes) {
      const theme = themeNameFromMode(m.name);
      if (!modes[theme]) modes[theme] = {};
      const existing = modes[theme][coll.name];
      if (existing && existing !== m.modeId) {
        warnings.push({
          kind: 'mode-name-collision',
          collection: coll.name,
          detail: `Theme '${theme}' has conflicting modeIds in collection '${coll.name}': '${existing}' vs '${m.modeId}'. Keeping first.`,
        });
      } else {
        modes[theme][coll.name] = m.modeId;
      }
    }
  }

  // Sub-pass B: bind variables from non-theme multi-mode collections to existing
  // theme keys only (no new keys created). Mode names are normalized and matched
  // against existing themes — unmatched modes are silently skipped.
  //
  // Palette collections are also handled here: they need modeIds bound to each
  // real theme (so alias traversal works) but must not create new theme entries.
  for (const coll of merged.collections) {
    if (coll.modes.length === 1) continue;
    if (themeCollectionFilter(coll.name)) continue; // already handled in sub-pass A
    for (const m of coll.modes) {
      const theme = themeNameFromMode(m.name);
      if (!modes[theme]) continue; // no matching theme — this mode would create a rogue file, skip it
      if (!(coll.name in modes[theme])) {
        modes[theme][coll.name] = m.modeId;
      }
    }
  }

  // Second pass: bind single-mode collections.
  // Real themes are those registered by multi-mode color collections in sub-pass A.
  // - If the single mode's theme name matches a real theme, bind only there.
  // - Otherwise the mode is generic/shared (e.g. `Value`) — propagate to every
  //   real theme so cross-collection aliases resolve.
  const realThemes = Object.keys(modes);
  for (const coll of merged.collections) {
    if (coll.modes.length !== 1) continue;
    const m = coll.modes[0];
    const theme = themeNameFromMode(m.name);
    if (realThemes.includes(theme)) {
      if (!modes[theme]) modes[theme] = {};
      modes[theme][coll.name] = m.modeId;
    } else if (realThemes.length > 0) {
      for (const t of realThemes) {
        if (!(coll.name in modes[t])) {
          modes[t][coll.name] = m.modeId;
        }
      }
    } else {
      // No multi-mode collections at all — fall back to the legacy behavior
      // (register the collection under its own theme name).
      if (!modes[theme]) modes[theme] = {};
      modes[theme][coll.name] = m.modeId;
    }
  }

  const document: TokenDocument = {
    schemaVersion: 1,
    fileKey,
    fetchedAt: options.fetchedAt ?? new Date().toISOString(),
    modes,
    collections: canonicalCollections,
    ...(paletteSet.size > 0
      ? { paletteCollections: [...paletteSet].filter((n) => n in canonicalCollections) }
      : {}),
  };

  return { document, warnings };
}

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

function mergeChunks(payloads: SourcePayload[]): SourcePayload {
  const collectionsByName = new Map<string, SourceCollection>();
  let fileKey: string | undefined;

  for (const p of payloads) {
    if (p.fileKey) fileKey = p.fileKey;
    for (const coll of p.collections ?? []) {
      let merged = collectionsByName.get(coll.name);
      if (!merged) {
        merged = {
          id: coll.id,
          name: coll.name,
          modes: [...(coll.modes ?? [])],
          variables: [],
        };
        collectionsByName.set(coll.name, merged);
      } else {
        const seen = new Set(merged.modes.map((m) => m.modeId));
        for (const m of coll.modes ?? []) {
          if (!seen.has(m.modeId)) {
            merged.modes.push(m);
            seen.add(m.modeId);
          }
        }
      }
      const varIndex = new Map<string, SourceVariable>();
      for (const ev of merged.variables) varIndex.set(ev.id ?? ev.name, ev);
      for (const v of coll.variables ?? []) {
        const k = v.id ?? v.name;
        const existing = varIndex.get(k);
        if (!existing) {
          merged.variables.push({
            id: v.id,
            name: v.name,
            resolvedType: v.resolvedType,
            valuesByMode: { ...(v.valuesByMode ?? {}) },
          });
        } else {
          for (const [mid, val] of Object.entries(v.valuesByMode ?? {})) {
            if (!(mid in existing.valuesByMode)) existing.valuesByMode[mid] = val;
          }
          if (!existing.resolvedType && v.resolvedType) existing.resolvedType = v.resolvedType;
        }
      }
    }
  }

  return { fileKey, collections: Array.from(collectionsByName.values()) };
}

function normalizeType(t: unknown): VariableType | undefined {
  if (t === 'COLOR' || t === 'FLOAT' || t === 'STRING') return t;
  return undefined;
}

function normalizeValue(
  raw: unknown,
  type: VariableType,
  idIndex: Map<string, { collection: string; name: string }>,
  warnings: NormalizeWarning[],
  collectionName: string,
  variableName: string
): ValueByMode | undefined {
  // Alias (Figma's `{type: 'VARIABLE_ALIAS', id}` shape).
  if (isAliasShape(raw)) {
    const id = (raw as { id?: string }).id;
    if (!id) {
      warnings.push({
        kind: 'unresolvable-alias-id',
        collection: collectionName,
        variable: variableName,
        detail: `Alias missing id (raw=${JSON.stringify(raw)}).`,
      });
      return undefined;
    }
    const target = idIndex.get(id);
    if (!target) {
      warnings.push({
        kind: 'unresolvable-alias-id',
        collection: collectionName,
        variable: variableName,
        detail: `Alias references unknown VariableID '${id}'.`,
      });
      return undefined;
    }
    return target.collection === collectionName
      ? { kind: 'alias', ref: target.name }
      : { kind: 'alias', ref: target.name, refCollection: target.collection };
  }

  switch (type) {
    case 'COLOR':
      return normalizeColor(raw, warnings, collectionName, variableName);
    case 'FLOAT':
      if (typeof raw === 'number') return { kind: 'raw', value: raw };
      warnings.push({
        kind: 'unexpected-value-shape',
        collection: collectionName,
        variable: variableName,
        detail: `Expected number for FLOAT, got ${typeOf(raw)}.`,
      });
      return undefined;
    case 'STRING':
      if (typeof raw === 'string') return { kind: 'raw', value: raw };
      warnings.push({
        kind: 'unexpected-value-shape',
        collection: collectionName,
        variable: variableName,
        detail: `Expected string for STRING, got ${typeOf(raw)}.`,
      });
      return undefined;
  }
}

function isAliasShape(v: unknown): boolean {
  return !!v && typeof v === 'object' && (v as { type?: unknown }).type === 'VARIABLE_ALIAS';
}

function normalizeColor(
  raw: unknown,
  warnings: NormalizeWarning[],
  collection: string,
  variable: string
): ValueByMode | undefined {
  if (!raw || typeof raw !== 'object') {
    warnings.push({
      kind: 'malformed-color',
      collection,
      variable,
      detail: `Color is not an object: ${JSON.stringify(raw)}.`,
    });
    return undefined;
  }
  const c = raw as { r?: unknown; g?: unknown; b?: unknown; a?: unknown };
  if (
    typeof c.r !== 'number' ||
    typeof c.g !== 'number' ||
    typeof c.b !== 'number'
  ) {
    warnings.push({
      kind: 'malformed-color',
      collection,
      variable,
      detail: `Color is missing r/g/b channels: ${JSON.stringify(raw)}.`,
    });
    return undefined;
  }
  const out: ValueByMode = { kind: 'raw', r: c.r, g: c.g, b: c.b };
  if (typeof c.a === 'number') (out as { a?: number }).a = c.a;
  return out;
}

function typeOf(v: unknown): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  return typeof v;
}

/**
 * Convert a Figma mode name to a canonical theme name.
 *   "Brand A"      → "brand-a"
 *   "Brand A Dark" → "brand-a-dark"
 *   "Light"        → "light"
 *   "Dark"         → "dark"
 */
export function themeNameFromMode(modeName: string): string {
  return modeName
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '');
}
