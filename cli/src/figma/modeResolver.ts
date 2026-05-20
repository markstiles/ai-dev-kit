/**
 * Resolve (theme, collection) → modeId using the document's `modes` map.
 */

import type { TokenDocument } from './tokenSchema';

export class ModeResolutionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ModeResolutionError';
  }
}

/**
 * Look up the modeId for a given theme + collection.
 *
 * Returns `undefined` when the collection has no entry for the theme — this
 * is a legitimate case (e.g. typography collections often only have brand-a /
 * brand-b but no -dark variants), so callers decide whether to skip or error.
 */
export function resolveModeId(
  doc: TokenDocument,
  themeName: string,
  collectionName: string
): string | undefined {
  const themeEntry = doc.modes[themeName];
  if (!themeEntry) {
    throw new ModeResolutionError(
      `Theme '${themeName}' is not declared in the document's modes map.`
    );
  }
  return themeEntry[collectionName];
}
