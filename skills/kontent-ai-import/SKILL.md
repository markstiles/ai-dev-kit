---
name: kontent-ai-import
description: >
  Builds the per-page import payload from crawled HTML using kontent-ai-analyzer-rules.json,
  compares it to the live Kontent.ai variant when available, and writes a report-first import
  plan under locales/<locale>/import-tests/ showing what would be created or updated.
---

# Kontent.ai Import

## Purpose
This skill owns the final migration phase for page-level content import into Kontent.ai.

Its current implementation is report-first: for each mapped page it assembles the payload that would be imported, compares that payload against the live variant, and writes a markdown import plan that shows the expected effect of the import.

Use it to:

1. Build the field payload for a page from exported HTML
2. Compare proposed imported values to the current live Kontent.ai variant
3. Review which fields would be populated, updated, skipped, or need manual review
4. Produce per-page import artifacts before or during a live import rollout

## Pre-requisites

1. Crawled HTML files at `locales/<locale>/html/` from `migration:export:run`
2. `kontent-ai-page-nodes.json` populated from `kontent-ai-sync-page-nodes`
3. A complete `kontent-ai-analyzer-rules.json` with `componentMappings` and field selectors
4. `node-html-parser` installed in the workspace root
5. Optional live comparison credentials in the site `.env`:
   - `KONTENT_API_KEY`
   - `KONTENT_ENVIRONMENT_ID`

If credentials are omitted, the skill still builds the proposed payload and writes extraction-only import previews.

## Usage

### Single page import preview
```bash
node "$HOME/.copilot/skills/kontent-ai-import/scripts/run-import.mjs" `
  .solution/migrations/forex-com/locales/en-us/html/about-us.html `
  .solution/migrations/forex-com/locales/en-us/html `
  .solution/migrations/forex-com/kontent-ai-analyzer-rules.json `
  .solution/migrations/forex-com/kontent-ai-page-nodes.json `
  en-us `
  master `
  00000000-0000-0000-0000-000000000000 `
  .solution/migrations/forex-com/locales/en-us/import-tests
```

### Batch import preview for a locale
```powershell
Get-ChildItem .solution/migrations/forex-com/locales/en-us/html -Recurse -Filter *.html | ForEach-Object {
  node "$HOME/.copilot/skills/kontent-ai-import/scripts/run-import.mjs" `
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
| `cmsPathPrefix` | Path prefix used in `kontent-ai-page-nodes.json` keys | `master` |
| `cmsLangId` | Kontent.ai language UUID for the target variant | `00000000-0000-0000-0000-000000000000` |
| `outputDir` | Directory where markdown import plans are written | `locales/en-us/import-tests` |

## Output Format

Reports are written preserving the relative HTML directory structure:

- `locales/en-us/html/about-us.html` → `locales/en-us/import-tests/about-us.md`
- `locales/en-us/html/markets/forex.html` → `locales/en-us/import-tests/markets/forex.md`

Each report contains:

- page metadata and matched page node information
- proposed extracted values from HTML
- live CMS values when credentials are available
- field-level status showing the expected import outcome
- a summary section suitable for import review or batching

## Field Status Reference

| Status | Meaning | Recommended Action |
|--------|---------|-------------------|
| ✅ `populated` | Live CMS already has the same or otherwise non-empty content | Usually skip or leave unchanged |
| ⚠️ `missing` | HTML has extractable content and CMS is empty | Candidate to populate during import |
| 🔄 `drift` | HTML and CMS both have values but differ | Manual review before update |
| `—` `no-html` | HTML selector produced no content | Fix selector or handle manually |
| 📤 `extractable` | Extraction-only mode found content without live CMS comparison | Candidate import content |

## Relationship to Other Skills

- Run **`kontent-ai-sync-page-nodes`** first to populate `kontent-ai-page-nodes.json`
- Run **`kontent-ai-file-to-node-lookup`** first to determine whether the page already maps to a `page_node`
- Use **`kontent-ai-align-content-to-models`** and **`kontent-ai-alignment-summary`** to improve selector/model coverage before importing at scale
- Use **`kontent-ai-content-type-field-inspector`** when validating target element IDs or codenames used by the import rules

## Scope Note

This skill is the import-phase entrypoint for page content. Today it operates in report-first mode so the migration can validate import decisions safely before or alongside any live write workflow.