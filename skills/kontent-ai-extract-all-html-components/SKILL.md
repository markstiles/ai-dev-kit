---
name: kontent-ai-extract-all-html-components
description: >-
  Recursively scans all .html files under a site/locale HTML directory, extracts
  every UI component name using the class="component <name>" pattern, filters
  out ignoreComponents from kontent-ai-analyzer-rules.json, and writes a site-wide
  inventory to `locales/<locale>/html-components.json` with a unique component
  list, per-page breakdown, and summary counts. Use when you need the big
  picture of what components exist across a site before or during alignment
  work. Trigger phrases: extract all html components, get unique list of
  components, scan html directory for components, how many components does
  the site have, what components are on the site.
---

# Kontent.ai Extract All HTML Components

## Purpose
Produces a site-wide component inventory showing:
- Every unique component name found across all pages (`components`)
- Total distinct component count (`totalComponents`)
- Total pages scanned (`totalPages`)
- Which components appear on each page (`perPage`)

This is the starting point for understanding migration scope. Run it first to
see how many components need to be covered in `kontent-ai-analyzer-rules.json`, then use
`kontent-ai-align-content-to-models` to write rules for any unmapped ones.

## When to Run
- After `migration:export:run` has populated `locales/<locale>/html/`
- Before or during alignment, to measure the gap between mapped and unmapped components
- After adding new crawled pages, to spot any new component classes

## How It Works
Uses a lightweight regex scan (`class="component <name>"`) with no DOM parser --
fast enough to handle hundreds of pages in seconds. For each `.html` file it:
1. Extracts all second-token class names from `class="component <name> ..."`
2. Filters against `ignoreComponents` in `kontent-ai-analyzer-rules.json`
3. Drops hard-coded layout wrappers (`container`, `col-*`, `row`)
4. De-duplicates per page, then builds the global set

## Usage
```bash
node "$HOME/.copilot/skills/kontent-ai-extract-all-html-components/scripts/extract-all-components.mjs" \
  <htmlDir> <analyzerRulesPath> [outputPath]
```

| Argument | Required | Description |
|----------|----------|-------------|
| `htmlDir` | yes | Root HTML directory to scan, e.g. `.solution/migrations/forex-com/locales/en-us/html` |
| `analyzerRulesPath` | yes | Path to `kontent-ai-analyzer-rules.json` -- provides the `ignoreComponents` filter |
| `outputPath` | no | Override the default output path (defaults to `locales/<locale>/html-components.json`) |

### Example
```bash
node "$HOME/.copilot/skills/kontent-ai-extract-all-html-components/scripts/extract-all-components.mjs" \
  .solution/migrations/forex-com/locales/en-us/html \
  .solution/migrations/forex-com/kontent-ai-analyzer-rules.json
```

## Output
Writes to `locales/<locale>/html-components.json`:
```json
{
  "site": "en-us",
  "generatedAt": "2026-05-11T00:00:00.000Z",
  "totalComponents": 86,
  "totalPages": 297,
  "components": ["account-card", "accordion", "...sorted alphabetically"],
  "perPage": {
    "about-us.html": ["page-heading", "timeline", "awards-slider"],
    "markets/forex.html": ["page-heading", "rich-text"]
  }
}
```

## Relationship to Other Skills
- Run this **before** `kontent-ai-align-content-to-models` to know which components need rules written
- The `components` array directly maps to the keys that should appear in `componentMappings` in `kontent-ai-analyzer-rules.json`
- Any component in `components` that is absent from both `componentMappings` and `ignoreComponents` is an alignment gap
- `kontent-ai-import` uses the per-page component list to validate selectors and build import-ready field payloads against live CMS data
