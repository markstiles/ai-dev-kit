---
name: kontent-ai-file-to-node-lookup-search
description: >
  Takes a migration site locale, scans all exported HTML files, extracts page-level
  content signatures, searches Kontent.ai page_node variants by that content, and
  reports likely renamed paths by comparing each file's derived relative path to the
  matched node URL field.
---

# Kontent.ai File-to-Node Lookup Search

## Purpose
This skill is a search-first fallback for pages that do not resolve cleanly from URL matching alone.

It works in three phases:

1. **Extract local page signatures** from each HTML file for a locale.
2. **Search Kontent.ai page nodes by content** using those signatures.
3. **Detect likely renamed paths** by comparing the HTML file's derived relative URL to the matched page node's `URL` field.

Use this when:
- `kontent-ai-file-to-node-lookup` leaves a meaningful unmatched set.
- A page appears to have moved or been renamed in Kontent.ai.
- You need a content-based candidate list before adding path remappings.

## Inputs
The script accepts the site folder and locale code, then derives the rest from the migration config:

```bash
node "$HOME/.copilot/skills/kontent-ai-file-to-node-lookup-search/scripts/search.mjs" <siteDir> <localeCode> [outputReportPath]
```

Example:

```bash
node "$HOME/.copilot/skills/kontent-ai-file-to-node-lookup-search/scripts/search.mjs" \
  .solution/migrations/forex-com \
  en-us \
  .solution/migrations/forex-com/locales/en-us/page-node-search-report.json
```

If `outputReportPath` is omitted, the script writes to:

```text
.solution/migrations/<site>/locales/<locale>/page-node-search-report.json
```

## Pre-requisites
1. Exported HTML exists at `locales/<locale>/html/`.
2. The site has an `export-definition.json` with a matching `availableLocales` entry and `cmsLangCode`.
3. Kontent.ai credentials exist in `.solution/migrations/<site>/.env`.
4. `kontent-ai-analyzer-rules.json` is present if you want `ignorePaths` and `pathRemappings` applied.

## What Gets Extracted From HTML
The script uses page-level signals that are usually stable enough to identify the destination page:

- `<h1>`
- `<title>`
- `meta[property="og:title"]`
- `meta[name="twitter:title"]`
- `link[rel="canonical"]`
- `meta[name="description"]`

## What Gets Searched In Kontent.ai
The script fetches `page_node` variants and compares the HTML signature to:

- `URL`
- `Heading (H1)`
- `Meta title`
- `Canonical URL`
- item name

## Output
The generated report contains:

- extracted page signatures
- matched node candidate
- content match sources
- confidence score
- whether the derived file path differs from the matched node URL

Example shape:

```json
{
  "generatedAt": "<ISO timestamp>",
  "locale": "en-us",
  "cmsLangCode": "master",
  "totalScanned": 1547,
  "summary": {
    "matched": 210,
    "renamedPaths": 37,
    "unmatched": 1337
  },
  "matched": {
    "market-outlooks-2024/q1-aud-usd-outlook.html": {
      "fileUrlPath": "/market-outlooks-2024/q1-aud-usd-outlook",
      "matchedNode": {
        "id": "be9fc3f6-2439-549f-8a19-c0287756ebf5",
        "name": "Q2 AUD/USD Outlook",
        "urlPath": "/master/market-outlooks-2024/q2-aud-usd-outlook/"
      },
      "matchType": "content-fuzzy",
      "matchedBy": ["h1", "metaTitle"],
      "confidence": 0.81,
      "pathStatus": "renamed"
    }
  },
  "unmatched": [
    {
      "file": "some-page.html",
      "fileUrlPath": "/some-page"
    }
  ]
}
```

## Decision Rules
- Prefer exact content matches over fuzzy matches.
- Prefer candidates that match on multiple fields.
- Treat path comparison separately from content search so renamed pages can still resolve.
- Mark `pathStatus` as `renamed` when the derived local file path does not match the matched node `URL` path after locale/cms prefix normalization.

## Recommended Workflow
1. Run `kontent-ai-sync-page-nodes` first if the local node lookup may be stale.
2. Run `kontent-ai-file-to-node-lookup` to get exact URL matches.
3. Run this search-based skill on the remaining locale to identify renamed pages.
4. Review high-confidence renamed matches and convert stable ones into `pathRemappings` where appropriate.