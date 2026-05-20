---
name: kontent-ai-file-to-node-lookup
description: >
  Iterates through exported HTML files, matches them to page_node items in the
  Kontent.ai target, fetches the live variant for each matched page, and compares
  field values extracted from the HTML (using kontent-ai-analyzer-rules.json selectors) against
  what is already populated in the CMS. The output shows which fields are still
  missing and which pages have not yet been imported at all.
---

# Kontent.ai File-to-Node Lookup

## Purpose
This skill operates in two phases:

**Phase 1 — Existence check:** Cross-reference crawled local HTML files against `kontent-ai-page-nodes.json` to identify which pages already have a `page_node` item in Kontent.ai and which do not. Unmatched pages are candidates for import.

**Phase 2 — Field coverage audit:** For each matched page, fetch the live Kontent.ai variant via the Management API and extract content from the HTML file using the field selectors defined in `kontent-ai-analyzer-rules.json`. Compare the two to determine:
- Which fields are already populated in the CMS (no action needed)
- Which fields are empty in the CMS but have content in the HTML (`status: missing` — candidates for import)
- Which fields have content in both but with differing values (`status: drift` — flag for manual review)
- Which fields have no extractable HTML content regardless of CMS state (`status: no-html`)

The output file tells you exactly what is still missing so you can prioritize import work.

## Pre-requisites
1. A populated `kontent-ai-page-nodes.json` (generated via `kontent-ai-sync-page-nodes`).
2. Crawled HTML data from the VXA CLI export phase (e.g. `locales/en-us/html/`).
3. A valid `kontent-ai-analyzer-rules.json` at `.solution/migrations/<site>/kontent-ai-analyzer-rules.json` with `componentMappings` field selectors.
4. Check `.solution/migrations/<site>/export-definition.json` for the `cmsLangCode` for the target locale.

## Phase 1 — Run the Lookup Script
Run the Node.js script to produce the existence-check report:
```bash
node "$HOME/.copilot/skills/kontent-ai-file-to-node-lookup/scripts/lookup.mjs" <pathToHtmlDir> <pageNodesJsonPath> <localLangCode> <cmsLangCode> <outputReportPath> [extensionToStrip] [indexFileName]
```
*Example:*
```bash
node "$HOME/.copilot/skills/kontent-ai-file-to-node-lookup/scripts/lookup.mjs" \
  .solution/migrations/forex-com/locales/en-us/html \
  .solution/migrations/forex-com/kontent-ai-page-nodes.json \
  en-us master \
  .solution/migrations/forex-com/locales/en-us/page-node-report.json \
  .html index
```

The output report has this shape:
```json
{
  "totalScanned": 297,
  "matched": {
    "about-us.html": { "urlPath": "/master/about-us", "nodeId": "<item-uuid>" }
  },
  "unmatched": [
    { "file": "some-new-page.html" }
  ]
}
```

## Phase 2 — Field Coverage Audit (Agent-Driven)
For each entry in `matched`, the agent performs the following steps using the Kontent.ai MCP tools and local HTML parsing:

1. **Fetch the CMS variant** — call `get-content-item-variant` using the `nodeId` and the `languageId` for the target locale. Inspect each element's `value` to determine whether it is populated.

2. **Parse the HTML file** — read the local HTML file at `locales/<locale>/html/<file>`. For each component class found in the file that has an entry in `componentMappings` in `kontent-ai-analyzer-rules.json`, apply the field `selector` expressions using a DOM parser (e.g. `node-html-parser` or `cheerio`) to extract candidate values.

3. **Compare and classify** — for each mapped field, assign a status:
   - `populated` — field has a non-empty value in the CMS
   - `missing` — CMS field is null/empty but the HTML selector found content
   - `drift` — both CMS and HTML have values but they differ (e.g. URL changed)
   - `no-html` — HTML selector found nothing; CMS may or may not have a value

4. **Write the field coverage report** — save to `locales/<locale>/field-coverage-report-<locale>.json`:
```json
{
  "generatedAt": "<ISO timestamp>",
  "locale": "en-us",
  "totalMatched": 240,
  "summary": {
    "pagesWithMissingFields": 42,
    "totalMissingFieldInstances": 178
  },
  "pages": {
    "about-us.html": {
      "nodeId": "<item-uuid>",
      "languageId": "<lang-uuid>",
      "components": {
        "page-heading": {
          "kontentType": "All purpose",
          "fields": {
            "Title": { "htmlValue": "About Us", "cmsValue": "About Us", "status": "populated" },
            "Sitecore Image URL": { "htmlValue": "/media/hero.jpg", "cmsValue": null, "status": "missing" }
          }
        }
      }
    }
  }
}
```

## Key Rules
- Only include fields defined in `componentMappings` for the components present on that page.
- Fields with `"source": "pageCanonicalUrl"` are always derivable — mark as `missing` only if the CMS field is empty.
- `Card` child fields use the `Card.Sitecore Image URL` field ID (`562c30c5-ae1d-4b13-b76c-8306842e1d88`). Parent `All purpose` image fields use `77eb6623-ca41-4ddc-9184-67ae22c1bc0a`. Do not confuse them.
- Components in `ignoreComponents` are skipped entirely.
- If `kontent-ai-page-nodes.json` is stale, re-run `kontent-ai-sync-page-nodes` first.