/**
 * Resolve a per-mode value to its leaf raw value, walking alias references
 * across collections with cycle detection.
 */

import type { ModeMap, TokenDocument, ValueByMode } from './tokenSchema';

export class AliasResolutionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AliasResolutionError';
  }
}

export type RawValue = Exclude<ValueByMode, { kind: 'alias' }>;

/**
 * Resolve a value to its leaf raw value.
 *
 * @param value           The starting value (raw or alias).
 * @param sourceCollection Name of the collection the alias is defined in (used
 *                         when an alias has no explicit `refCollection`).
 * @param theme           Theme being emitted (used to map collection→modeId
 *                         when traversing into a referenced collection).
 * @param doc             The full token document.
 */
export function resolveAlias(
  value: ValueByMode,
  sourceCollection: string,
  theme: string,
  doc: TokenDocument
): RawValue {
  const visited = new Set<string>();
  return walk(value, sourceCollection, theme, doc, visited);
}

function walk(
  value: ValueByMode,
  currentCollection: string,
  theme: string,
  doc: TokenDocument,
  visited: Set<string>
): RawValue {
  if (value.kind !== 'alias') return value;

  const targetCollection = value.refCollection ?? currentCollection;
  const cycleKey = `${targetCollection}::${value.ref}`;
  if (visited.has(cycleKey)) {
    throw new AliasResolutionError(
      `Alias cycle detected at ${cycleKey} (theme '${theme}').`
    );
  }
  visited.add(cycleKey);

  const collection = doc.collections[targetCollection];
  if (!collection) {
    throw new AliasResolutionError(
      `Alias references unknown collection '${targetCollection}' (ref '${value.ref}').`
    );
  }

  const variable = collection.variables[value.ref];
  if (!variable) {
    throw new AliasResolutionError(
      `Alias references unknown variable '${value.ref}' in collection '${targetCollection}'.`
    );
  }

  const modeId = lookupModeId(doc.modes, theme, targetCollection);
  if (!modeId) {
    throw new AliasResolutionError(
      `Theme '${theme}' has no mode for collection '${targetCollection}' (needed by alias '${value.ref}').`
    );
  }

  const next = variable.valuesByMode[modeId];
  if (!next) {
    throw new AliasResolutionError(
      `Variable '${value.ref}' in '${targetCollection}' has no value for mode '${modeId}' (theme '${theme}').`
    );
  }

  return walk(next, targetCollection, theme, doc, visited);
}

function lookupModeId(
  modes: ModeMap,
  theme: string,
  collection: string
): string | undefined {
  const themeEntry = modes[theme];
  if (!themeEntry) return undefined;
  return themeEntry[collection];
}
