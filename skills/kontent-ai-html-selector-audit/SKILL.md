---
name: kontent-ai-html-selector-audit
description: >
  Audits HTML selector assumptions against exported pages. Supports disclaimer structure
  discovery, disclaimer selector hit-rate checks, missing-page reports, and page-heading
  image selector checks.
---

# Kontent.ai HTML Selector Audit

## Purpose

Use this skill when you are refining `kontent-ai-analyzer-rules.json` selectors or investigating why a specific HTML fragment is not being extracted reliably.

This skill owns the exploratory selector scripts that were previously parked under `.solution/migrations/forex-com/scripts/`.

## Script Ownership

- `C:/Users/mark.stiles/.copilot/skills/kontent-ai-html-selector-audit/scripts/find-disclaimer.mjs`
- `C:/Users/mark.stiles/.copilot/skills/kontent-ai-html-selector-audit/scripts/check-disclaimer-selector.mjs`
- `C:/Users/mark.stiles/.copilot/skills/kontent-ai-html-selector-audit/scripts/check-disclaimer-misses.mjs`
- `C:/Users/mark.stiles/.copilot/skills/kontent-ai-html-selector-audit/scripts/check-image-selectors.mjs`
- `C:/Users/mark.stiles/.copilot/skills/kontent-ai-html-selector-audit/scripts/html-audit-utils.mjs`

These scripts were migrated from `.solution/migrations/forex-com/scripts/` and generalized so they can be run against any exported locale HTML directory.

## Workflow

1. Use `find-disclaimer.mjs` on one representative page to inspect disclaimer-related DOM structures.
2. Use `check-disclaimer-selector.mjs` to compare candidate disclaimer selectors across a full locale export.
3. Use `check-disclaimer-misses.mjs` to identify exactly which pages miss the preferred selector while still matching a broader fallback.
4. Use `check-image-selectors.mjs` to verify page-heading image extraction assumptions.

## Usage

### Disclaimer structure discovery
```powershell
node "C:/Users/mark.stiles/.copilot/skills/kontent-ai-html-selector-audit/scripts/find-disclaimer.mjs" `
  "C:/src/velir-xmcloud-accelerator/.solution/migrations/forex-com/locales/ie/html/about-us.html"
```

### Disclaimer selector comparison across a locale
```powershell
node "C:/Users/mark.stiles/.copilot/skills/kontent-ai-html-selector-audit/scripts/check-disclaimer-selector.mjs" `
  "C:/src/velir-xmcloud-accelerator/.solution/migrations/forex-com/locales/ie/html"
```

### Missing-page report for a preferred disclaimer selector
```powershell
node "C:/Users/mark.stiles/.copilot/skills/kontent-ai-html-selector-audit/scripts/check-disclaimer-misses.mjs" `
  "C:/src/velir-xmcloud-accelerator/.solution/migrations/forex-com/locales/ie/html"
```

### Page-heading image selector audit
```powershell
node "C:/Users/mark.stiles/.copilot/skills/kontent-ai-html-selector-audit/scripts/check-image-selectors.mjs" `
  "C:/src/velir-xmcloud-accelerator/.solution/migrations/forex-com/locales/ie/html" `
  30
```

## Parameters

### `find-disclaimer.mjs`

| Parameter | Description |
|---|---|
| `htmlFile` | Representative HTML page to inspect |

### `check-disclaimer-selector.mjs`

| Parameter | Description |
|---|---|
| `htmlDir` | Locale HTML directory |
| `selectors...` | Optional candidate selectors. If omitted, built-in disclaimer candidates are used |

### `check-disclaimer-misses.mjs`

| Parameter | Description |
|---|---|
| `htmlDir` | Locale HTML directory |
| `primarySelector` | Optional preferred selector |
| `fallbackSelector` | Optional broader fallback selector |

### `check-image-selectors.mjs`

| Parameter | Description |
|---|---|
| `htmlDir` | Locale HTML directory |
| `limit` | Optional number of files to sample |

## Output

All scripts print console diagnostics. They do not write files.

- selector hit/miss counts
- pages that miss a preferred selector
- sample extracted text for candidate matches
- pages with or without detected page-heading images
- title suffix values observed in the sampled pages