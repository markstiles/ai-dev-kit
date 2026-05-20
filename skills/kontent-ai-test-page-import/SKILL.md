---
name: kontent-ai-test-page-import
description: >
  Takes a crawled HTML file, applies the field selectors from kontent-ai-analyzer-rules.json
  to build a mock content object representing what would be imported, then compares
  that mock against the live Kontent.ai variant for the matched page node. Outputs
  a markdown report per page under locales/<locale>/import-tests/ showing populated, missing,
  and drift fields.
---

# Kontent.ai Test Page Import

## Purpose
Validates the accuracy of `kontent-ai-analyzer-rules.json` selectors against real HTML before running a live import. For each mapped component on a page:

1. **Extraction** — applies the CSS selectors from `kontent-ai-analyzer-rules.json` to the HTML file, producing a "mock content object" (what would be written to Kontent.ai if imported now)
2. **Comparison** — fetches the live Kontent.ai variant for the matched page node and diffs field-by-field
3. **Report** — writes a markdown document to `locales/<locale>/import-tests/<page-path>.md` with field status:
   - ✅ `populated` — CMS field already has content (no action needed)
   - ⚠️ `missing` — HTML has extractable content but CMS field is empty (candidate for import)
   - 🔄 `drift` — both HTML and CMS have values but they differ (manual review required)
   - `—` `no-html` — nothing extractable from HTML (may need selector fix or manual entry)
   - 📤 `extractable` — (no-CMS mode) HTML has content that could be imported

## Pre-requisites

1. Crawled HTML files at `locales/<locale>/html/` (from `migration:export:run`)
2. `kontent-ai-page-nodes.json` populated (from `kontent-ai-sync-page-nodes`)
3. A complete `kontent-ai-analyzer-rules.json` with `componentMappings` and field selectors
4. `node-html-parser` installed — run `npm install node-html-parser` in the workspace root if not present
5. `KONTENT_API_KEY` and `KONTENT_ENVIRONMENT_ID` available — the script **auto-loads** `.env` from the site folder (sibling of `kontent-ai-analyzer-rules.json`, e.g. `.solution/migrations/forex-com/.env`). Explicit shell env vars always take precedence. Omit entirely for extraction-only mode.

## Usage

### Single page (with live CMS comparison)
```bash
node "$HOME/.copilot/skills/kontent-ai-test-page-import/scripts/test-page-import.mjs" `
  .solution/migrations/forex-com/locales/en-us/html/about-us.html `
  .solution/migrations/forex-com/locales/en-us/html `
  .solution/migrations/forex-com/kontent-ai-analyzer-rules.json `
  .solution/migrations/forex-com/kontent-ai-page-nodes.json `
  en-us `
  master `
  00000000-0000-0000-0000-000000000000 `
  .solution/migrations/forex-com/locales/en-us/import-tests
```
Credentials are auto-loaded from `.solution/migrations/forex-com/.env` — no manual `$env:` setup needed.

### Extraction-only (no .env / no CMS credentials)
Omit or empty `.env`. The report shows `extractable / no-html` per field without a live CMS comparison — useful for validating selectors before you have API access.

### Batch (all pages in a locale)
```powershell
Get-ChildItem .solution/migrations/forex-com/locales/en-us/html -Recurse -Filter *.html | ForEach-Object {
  node "$HOME/.copilot/skills/kontent-ai-test-page-import/scripts/test-page-import.mjs" `
    $_.FullName `
    .solution/migrations/forex-com/locales/en-us/html `
    .solution/migrations/forex-com/kontent-ai-analyzer-rules.json `
    .solution/migrations/forex-com/kontent-ai-page-nodes.json `
    en-us master 00000000-0000-0000-0000-000000000000 `
    .solution/migrations/forex-com/locales/en-us/import-tests
}
```

## Parameters

| Parameter | Description | Example |
|-----------|-------------|---------|
| `htmlFile` | Absolute or relative path to the HTML file | `locales/en-us/html/about-us.html` |
| `htmlBaseDir` | Root HTML directory — used to derive the relative URL path | `locales/en-us/html` |
| `analyzerRulesPath` | Path to `kontent-ai-analyzer-rules.json` | `kontent-ai-analyzer-rules.json` |
| `pageNodesPath` | Path to `kontent-ai-page-nodes.json` | `kontent-ai-page-nodes.json` |
| `localLangCode` | Local locale code matching the crawled folder | `en-us` |
| `cmsPathPrefix` | Path prefix used in kontent-ai-page-nodes.json keys (from export-definition.json) | `master` |
| `cmsLangId` | Kontent.ai language UUID for the target variant | `00000000-0000-0000-0000-000000000000` |
| `outputDir` | Directory where markdown reports are written | `locales/en-us/import-tests` |

## Output Format

Reports are written preserving the relative HTML directory structure:
- `locales/en-us/html/about-us.html` → `locales/en-us/import-tests/about-us.md`
- `locales/en-us/html/markets/forex.html` → `locales/en-us/import-tests/markets/forex.md`

Each report contains:
- A metadata header table (page URL, node ID, CMS fetch status, generated timestamp)
- One `##` section per mapped component with a field comparison table
- A summary table with counts per status at the end

## Field Status Reference

| Status | Meaning | Recommended Action |
|--------|---------|-------------------|
| ✅ `populated` | CMS field already has a non-empty value | No action needed |
| ⚠️ `missing` | HTML selector found content; CMS field is null/empty | Include in import run |
| 🔄 `drift` | Both HTML and CMS have values but they differ | Manual review — decide which is authoritative |
| `—` `no-html` | HTML selector returned nothing | Fix selector in `kontent-ai-analyzer-rules.json` or accept as manual-only field |
| 📤 `extractable` | (extraction-only mode) HTML has content | Import when ready; re-run with CMS creds to compare |

## Relationship to Other Skills

- Run **`kontent-ai-sync-page-nodes`** first to populate `kontent-ai-page-nodes.json`
- Run **`kontent-ai-file-to-node-lookup`** for a page-level existence overview (which pages need to be created vs updated)
- This skill provides the **field-level** detail for specific pages you want to validate or prioritize
- Use the `missing` and `drift` counts to fix selectors in `kontent-ai-analyzer-rules.json` before running the full import
