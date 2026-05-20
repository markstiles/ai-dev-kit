/**
 * Convert any GUID format to the braced-hyphenated form Sitecore mutations expect:
 *   "58028ff0c3b44e6b81ba9749dde663a9"  → "{58028FF0-C3B4-4E6B-81BA-9749DDE663A9}"
 *   "{58028FF0-C3B4-4E6B-81BA-9749DDE663A9}" → unchanged
 */
export function formatGuid(id: string): string {
  const raw = id.replace(/[{}\-]/g, '').toLowerCase();
  if (raw.length !== 32) {
    throw new Error(`Invalid GUID: "${id}" (expected 32 hex characters after stripping)`);
  }

  const formatted = [
    raw.substring(0, 8),
    raw.substring(8, 12),
    raw.substring(12, 16),
    raw.substring(16, 20),
    raw.substring(20, 32),
  ].join('-').toUpperCase();

  return `{${formatted}}`;
}
