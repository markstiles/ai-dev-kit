---
name: kontent-ai-remove-drafts
description: >
  Removes draft versions from a specific Kontent.ai locale variant. Items with only a draft
  version in the targeted locale have that locale variant removed. Items with a published
  fallback version have only the draft removed for the targeted locale, preserving published
  content. Use for cleanup after failed migrations or to reset draft state across a collection/language.
---

# Kontent.ai Remove Drafts

## Purpose
This skill removes draft content from Kontent.ai, but only at the targeted locale variant level.
It handles two scenarios:

1. **Draft-only locale variant** → Delete only the targeted locale variant
2. **Locale variant with published + draft** → Delete only the draft for the targeted locale, preserving published content

## Safety Model

1. Default mode is **plan-only** — generates a report without making changes
2. Live execution requires `--execute` flag
3. Locale-variant deletion requires `--allow-delete` flag
4. All operations are logged to a change log for potential rollback
5. Dry-run mode shows exactly what would happen before execution

## Pre-requisites

1. Credentials in the site `.env` file:
   - `KONTENT_API_KEY` (Management API key)
   - `KONTENT_ENVIRONMENT_ID` (Project/environment GUID)
2. Site metadata in `kontent-ai-system.json` is strongly recommended so the skill can resolve locale and collection IDs without extra lookup guesswork.
2. `dotenv` package installed in the workspace root
3. A required locale and required last-modified date range for every run

## Usage

### List all draft variants in a collection (plan only)
```bash
node "$HOME/.copilot/skills/kontent-ai-remove-drafts/scripts/remove-drafts.mjs" \
  --site-root .solution/migrations/forex-com \
  --collection forexMaster \
  --locale en-us \
  --start-date 2026-05-29 \
  --end-date 2026-05-30 \
  --workflow-step-id eee6db3b-545a-4785-8e86-e3772c8756f9
```

### List drafts for a specific content type
```bash
node "$HOME/.copilot/skills/kontent-ai-remove-drafts/scripts/remove-drafts.mjs" \
  --site-root .solution/migrations/forex-com \
  --collection forexMaster \
  --locale en-us \
  --start-date 2026-05-29 \
  --end-date 2026-05-30 \
  --workflow-step-id eee6db3b-545a-4785-8e86-e3772c8756f9 \
  --content-type page_node
```

### Execute draft removal (dry run first!)
```bash
node "$HOME/.copilot/skills/kontent-ai-remove-drafts/scripts/remove-drafts.mjs" \
  --site-root .solution/migrations/forex-com \
  --collection forexMaster \
  --locale en-us \
  --start-date 2026-05-29 \
  --end-date 2026-05-30 \
  --workflow-step-id eee6db3b-545a-4785-8e86-e3772c8756f9 \
  --execute \
  --allow-delete
```

### Limit scope to specific items
```bash
node "$HOME/.copilot/skills/kontent-ai-remove-drafts/scripts/remove-drafts.mjs" \
  --site-root .solution/migrations/forex-com \
  --item-ids "uuid1,uuid2,uuid3" \
  --locale en-us \
  --start-date 2026-05-29 \
  --end-date 2026-05-30 \
  --execute \
  --allow-delete
```

## Parameters

| Parameter | Description | Example |
|-----------|-------------|---------|
| `--site-root` | Path to the migration site directory containing `.env` | `.solution/migrations/forex-com` |
| `--collection` | Collection codename to filter by | `forex_master` |
| `--locale` | Required locale codename to target | `en`, `en-us`, `ie` |
| `--start-date` | Required inclusive start of the variant `lastModified` range. Accepts `YYYY-MM-DD` or ISO datetime. | `2026-05-29` |
| `--end-date` | Required inclusive end of the variant `lastModified` range. Accepts `YYYY-MM-DD` or ISO datetime. | `2026-05-30` |
| `--workflow-id` | Workflow ID used with workflow-step filtering. Defaults to the all-zero workflow when omitted. | `00000000-0000-0000-0000-000000000000` |
| `--workflow-step-id` | Required when you want the fast server-side draft-step filter. Strongly recommended for fresh draft scans. | `eee6db3b-545a-4785-8e86-e3772c8756f9` |
| `--content-type` | Content type codename to filter by | `page_node` |
| `--item-ids` | Comma-separated list of specific item IDs | `uuid1,uuid2` |
| `--output-dir` | Directory for output artifacts | `./draft-cleanup` |
| `--execute` | Actually perform the deletions | flag |
| `--allow-delete` | Required with `--execute` for safety | flag |
| `--batch-size` | Items to process per batch (default: 50) | `25` |

## Outputs

The skill writes to the output directory:

1. `draft-removal-plan-<timestamp>.json` — Full plan with all items categorized
2. `draft-removal-summary-<timestamp>.json` — Summary statistics
3. `draft-removal-change-log-<timestamp>.json` — Log of executed locale-variant operations (when `--execute`)

### Plan Structure
```json
{
  "generatedAt": "2026-05-29T12:00:00.000Z",
  "filters": {
    "collection": "forex_master",
    "locale": "en-us",
    "startDate": "2026-05-29T00:00:00.000Z",
    "endDate": "2026-05-30T23:59:59.999Z",
    "contentType": null
  },
  "statistics": {
    "matchedDraftCandidates": 150,
    "totalDraftVariants": 150,
    "draftOnlyItems": 45,
    "itemsWithPublishedFallback": 105,
    "suppressedCandidates": 0
  },
  "operations": [
    {
      "type": "delete-language-variant",
      "itemId": "uuid",
      "languageId": "uuid",
      "itemName": "Example Item",
      "lastModified": "2026-05-29T21:17:55.743Z",
      "reason": "draft-only-locale-variant"
    },
    {
      "type": "delete-language-variant",
      "itemId": "uuid",
      "languageId": "uuid",
      "itemName": "Another Item",
      "lastModified": "2026-05-29T21:17:55.743Z",
      "reason": "has-published-fallback"
    }
  ]
}
```

## Workflow Integration

This skill pairs with:
- `kontent-ai-import` — Clean up drafts created during failed import attempts
- `kontent-ai-import-rollback` — Alternative approach for reverting import operations

## API Operations

The skill uses these Kontent.ai Management API operations:

1. `list-content-item-variants` — Find drafts (filter by `not_published_yet` state or draft workflow steps)
2. `get-published-content-item-variant-version` — Check if published version exists
3. `delete-content-item-variant` — Remove the targeted locale variant or discard targeted locale draft changes

## Notes

1. `--locale`, `--start-date`, and `--end-date` are required so cleanup runs are always explicit about which locale variant set and modification window they target.
2. This skill never deletes the shared content item container. It operates only on the requested locale variant.
3. Date-only values are interpreted in UTC. `--start-date` uses the start of the day and `--end-date` uses the end of the day.
4. The script still accepts `--language` as a backwards-compatible alias for `--locale`.
5. When `kontent-ai-system.json` is present, locale IDs and known collection aliases are resolved from that file before falling back to live API lookups.
6. When `--workflow-step-id` is provided, the script uses the faster server-side `filterItemsWithVariants` path and then bulk-loads only the matched variants for fresh, uncached scans.
7. In fast-path mode, `matchedDraftCandidates` is the raw count returned by the server-side draft-step query. `totalDraftVariants` is the planned removal count and should match it unless future logic intentionally introduces a suppression rule.
