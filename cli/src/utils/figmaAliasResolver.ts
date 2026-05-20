/**
 * Shared Figma `VARIABLE_ALIAS` resolver.
 *
 * Used by both:
 *   - `figmaExportCollection.ts` — resolving aliases during canonical export
 *   - `figmaTokenConverter.ts` — resolving aliases when converting Figma
 *     variables to tokens (otherwise color values would stringify to
 *     `[object Object]`)
 *
 * The types are intentionally minimal so callers with different upstream
 * shapes (canonical FigmaExportPayload vs. FigmaVariablesResponse.meta)
 * can both use the resolver by adapting their data into the small
 * `AliasResolverPayload` shape.
 */

export interface AliasRef {
  collection?: string;
  name?: string;
  /** Figma's `VARIABLE_ALIAS.id` — points at a variable id, possibly across collections. */
  id?: string;
}

export interface AliasResolverVariable {
  id?: string;
  name: string;
  valuesByMode: Record<string, unknown>;
}

export interface AliasResolverCollection {
  name: string;
  modes: Array<{ modeId: string; name: string }>;
  variables: AliasResolverVariable[];
}

export interface AliasResolverPayload {
  collections: AliasResolverCollection[];
}

export interface VariableIndexEntry {
  collection: AliasResolverCollection;
  variable: AliasResolverVariable;
}

export type VariableIndex = Map<string, VariableIndexEntry>;

export function asAlias(value: unknown): AliasRef | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  // Common shapes:
  //   { type: 'VARIABLE_ALIAS', id: '...' }                ← canonical Figma export
  //   { alias: { collection, name, id? } }                 ← our normalized shape
  //   { type: 'VARIABLE_ALIAS', collection, name }         ← inline by name
  if (v.alias && typeof v.alias === 'object') {
    return v.alias as AliasRef;
  }
  if (v.type === 'VARIABLE_ALIAS') {
    return {
      collection: v.collection as string | undefined,
      name: v.name as string | undefined,
      id: v.id as string | undefined,
    };
  }
  return null;
}

/**
 * Build an `id -> { collection, variable }` index across the merged payload
 * so id-based aliases (`{ type: 'VARIABLE_ALIAS', id }`) can resolve even
 * when the alias does not carry a collection/name.
 */
export function buildVariableIndex(payload: AliasResolverPayload): VariableIndex {
  const idx: VariableIndex = new Map();
  for (const coll of payload.collections) {
    for (const v of coll.variables) {
      if (typeof v.id === 'string' && v.id.length > 0) {
        idx.set(v.id, { collection: coll, variable: v });
      }
    }
  }
  return idx;
}

export function resolveAlias(
  alias: AliasRef,
  modeName: string,
  payload: AliasResolverPayload,
  visited: Set<string>,
  variableIndex: VariableIndex
): { value: unknown; unresolved?: string } {
  const key = alias.id ?? `${alias.collection ?? '*'}::${alias.name ?? '?'}`;
  if (visited.has(key)) {
    return { value: null, unresolved: `cycle: ${key}` };
  }
  visited.add(key);

  // Prefer id-based lookup when available — works across collections without
  // requiring a name match.
  if (alias.id) {
    const hit = variableIndex.get(alias.id);
    if (hit) {
      const modes = hit.collection.modes ?? [];
      const modeId = modes.find((m) => m.name === modeName)?.modeId;
      let raw: unknown;
      if (modeId && modeId in hit.variable.valuesByMode) raw = hit.variable.valuesByMode[modeId];
      else raw = Object.values(hit.variable.valuesByMode)[0];
      const nested = asAlias(raw);
      if (nested) return resolveAlias(nested, modeName, payload, visited, variableIndex);
      return { value: raw };
    }
    // Fall through to name-based search if id is unknown — alias might still
    // be resolvable if collection+name was supplied.
  }

  if (!alias.name) {
    return { value: null, unresolved: key };
  }

  for (const coll of payload.collections) {
    if (alias.collection && coll.name !== alias.collection) continue;
    const target = coll.variables.find((v) => v.name === alias.name);
    if (!target) continue;
    const modes = coll.modes ?? [];
    const modeId = modes.find((m) => m.name === modeName)?.modeId;
    let raw: unknown;
    if (modeId && modeId in target.valuesByMode) raw = target.valuesByMode[modeId];
    else raw = Object.values(target.valuesByMode)[0];

    const nested = asAlias(raw);
    if (nested) return resolveAlias(nested, modeName, payload, visited, variableIndex);
    return { value: raw };
  }
  return { value: null, unresolved: key };
}
