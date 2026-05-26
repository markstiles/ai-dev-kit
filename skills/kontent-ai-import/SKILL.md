---
name: kontent-ai-import
description: >
  Builds the per-page import payload from crawled HTML using kontent-ai-analyzer-rules.json,
  compares it to live Kontent.ai items and variants when available, writes per-page import plans,
  and can later apply guarded deterministic create, variant upsert, and page-link writes.
---

# Kontent.ai Import

## Purpose
This skill owns the final migration phase for page-level content import into Kontent.ai.

Its default mode is still report-first: for each mapped page it assembles the payload that would be imported, compares that payload against live Kontent content when possible, and writes markdown plus JSON import plans that show the expected effect of the import.

It now also supports a guarded live-write mode for deterministic imports. That execution path is opt-in and must be explicitly enabled with command flags. When credentials are available, the planner can match existing items, plan missing item creation, plan missing variant creation, and plan linked-item reference updates back onto page nodes.

Every run also writes a durable batch change log. For plan-only runs this captures planned operations. For executed runs it records the operations that were actually applied so a rollback workflow can consume the log later.

Use it to:

1. Build the field payload for a page from exported HTML
2. Compare proposed imported values to the current live Kontent.ai variant
3. Review which fields or linked references would be populated, updated, created, skipped, or need manual review
4. Produce per-page import artifacts before or during a live import rollout
5. Batch over an explicit file list or all files in a locale HTML directory
6. Later apply guarded create/upsert/link writes when explicitly instructed

## Pre-requisites

1. Crawled HTML files at `locales/<locale>/html/` from `migration:export:run`
2. `kontent-ai-page-nodes.json` populated from `kontent-ai-sync-page-nodes`
3. A complete `kontent-ai-analyzer-rules.json` with `componentMappings` and field selectors
4. `node-html-parser` installed in the workspace root
5. Optional live comparison credentials in the site `.env`:
   - `KONTENT_API_KEY`
   - `KONTENT_ENVIRONMENT_ID`

If credentials are omitted, the skill still builds the proposed payload and writes extraction-only import previews.

If credentials are present, the skill can inspect live items and variants during planning. Live writes still require the explicit `--execute --allow-updates` flags.

## Usage

### Single page import preview
```bash
node "$HOME/.copilot/skills/kontent-ai-import/scripts/run-import.mjs" \
  --file .solution/migrations/forex-com/locales/en-us/html/about-us.html \
  --html-base-dir .solution/migrations/forex-com/locales/en-us/html \
  --analyzer-rules .solution/migrations/forex-com/kontent-ai-analyzer-rules.json \
  --page-nodes .solution/migrations/forex-com/kontent-ai-page-nodes.json \
  --locale en-us \
  --cms-path-prefix master \
  --cms-lang-id 00000000-0000-0000-0000-000000000000 \
  --output-dir .solution/migrations/forex-com/locales/en-us/import-tests
```

### Batch import preview for every file in a locale
```bash
node "$HOME/.copilot/skills/kontent-ai-import/scripts/run-import.mjs" \
  --all-files \
  --html-base-dir .solution/migrations/forex-com/locales/en-us/html \
  --analyzer-rules .solution/migrations/forex-com/kontent-ai-analyzer-rules.json \
  --page-nodes .solution/migrations/forex-com/kontent-ai-page-nodes.json \
  --locale en-us \
  --cms-path-prefix master \
  --cms-lang-id 00000000-0000-0000-0000-000000000000 \
  --output-dir .solution/migrations/forex-com/locales/en-us/import-tests
```

### Batch import preview for an explicit file list
```bash
node "$HOME/.copilot/skills/kontent-ai-import/scripts/run-import.mjs" \
  --files ".solution/migrations/forex-com/locales/en-us/html/about-us.html,.solution/migrations/forex-com/locales/en-us/html/markets/forex.html" \
  --html-base-dir .solution/migrations/forex-com/locales/en-us/html \
  --analyzer-rules .solution/migrations/forex-com/kontent-ai-analyzer-rules.json \
  --page-nodes .solution/migrations/forex-com/kontent-ai-page-nodes.json \
  --locale en-us \
  --cms-path-prefix master \
  --cms-lang-id 00000000-0000-0000-0000-000000000000 \
  --output-dir .solution/migrations/forex-com/locales/en-us/import-tests
```

### Guarded live import run
```bash
node "$HOME/.copilot/skills/kontent-ai-import/scripts/run-import.mjs" \
  --file .solution/migrations/forex-com/locales/en-us/html/about-us.html \
  --html-base-dir .solution/migrations/forex-com/locales/en-us/html \
  --analyzer-rules .solution/migrations/forex-com/kontent-ai-analyzer-rules.json \
  --page-nodes .solution/migrations/forex-com/kontent-ai-page-nodes.json \
  --locale en-us \
  --cms-path-prefix master \
  --cms-lang-id 00000000-0000-0000-0000-000000000000 \
  --output-dir .solution/migrations/forex-com/locales/en-us/import-tests \
  --execute \
  --allow-updates
```

Do not use the live flags until the generated plans have been reviewed. The script is still safe-by-default: normal runs only generate plans and change logs.

## Parameters

| Parameter | Description | Example |
|-----------|-------------|---------|
| `--file` | Absolute or relative path to one HTML file. Repeatable. | `locales/en-us/html/about-us.html` |
| `--files` | Comma-separated file list | `a.html,b.html` |
| `--files-from` | Text or JSON file containing file paths | `files-to-import.txt` |
| `--all-files` | Process every HTML file under `--html-base-dir` | `--all-files` |
| `--html-base-dir` | Root HTML directory used to derive the relative URL path | `locales/en-us/html` |
| `--analyzer-rules` | Path to `kontent-ai-analyzer-rules.json` | `kontent-ai-analyzer-rules.json` |
| `--page-nodes` | Path to `kontent-ai-page-nodes.json` | `kontent-ai-page-nodes.json` |
| `--locale` | Local locale code matching the crawled folder | `en-us` |
| `--cms-path-prefix` | Path prefix used in `kontent-ai-page-nodes.json` keys | `master` |
| `--cms-lang-id` | Kontent.ai language UUID for the target variant | `00000000-0000-0000-0000-000000000000` |
| `--output-dir` | Directory where import plans are written | `locales/en-us/import-tests` |
| `--limit` | Optional max file count for a batch run | `10` |
| `--execute` | Applies planned create/upsert/link writes | `--execute` |
| `--allow-updates` | Required acknowledgement flag with `--execute` | `--allow-updates` |

## Output Format

Reports are written preserving the relative HTML directory structure:

- `locales/en-us/html/about-us.html` → `locales/en-us/import-tests/about-us.md`
- `locales/en-us/html/markets/forex.html` → `locales/en-us/import-tests/markets/forex.md`

Each page also writes a machine-readable JSON operation plan next to the markdown report:

- `locales/en-us/import-tests/about-us.plan.json`
- `locales/en-us/import-tests/markets/forex.plan.json`

Each batch writes:

- `locales/en-us/import-tests/import-summary.json`
- `locales/en-us/import-tests/import-change-log-<timestamp>.json`

Each report contains:

- page metadata and matched page node information
- proposed extracted values from HTML
- live CMS values when credentials are available
- field-level status showing the expected import outcome
- a deterministic operation plan covering create-item, create-variant, update-variant-elements, and page-node reference writes
- blocked operations that still require follow-up work or manual review
- a summary section suitable for import review or batching

The batch change log contains:

- file-level planned operations
- file-level applied operations for executed runs
- target item/language identifiers
- previous values for updated elements so rollback can restore them

## Field Status Reference

| Status | Meaning | Recommended Action |
|--------|---------|-------------------|
| ✅ `populated` | Live CMS already has the same or otherwise non-empty content | Usually skip or leave unchanged |
| ⚠️ `missing` | HTML has extractable content and CMS is empty | Candidate to populate during import |
| 🔄 `drift` | HTML and CMS both have values but differ | Manual review before update |
| `—` `no-html` | HTML selector produced no content | Fix selector or handle manually |
| 📤 `extractable` | Extraction-only mode found content without live CMS comparison | Candidate import content |

## Live Write Scope

Current live-write support is intentionally narrow:

1. Execution only occurs when `--execute --allow-updates` is provided
2. Deterministic item codename generation is based on the analyzer rule signature inputs
3. Existing items are matched first by codename, then by deterministic metadata when possible
4. Missing items and variants can be planned and executed when rules allow `onMissing: create`
5. Drift only updates automatically when the rule's `onMatch` policy is `update`
6. Ambiguous matches stay blocked and require review; the importer does not auto-pick a fuzzy candidate

## Rollback

Use `kontent-ai-import-rollback` with an executed change log to reverse applied operations.

Current rollback coverage:

1. Restores updated variant elements using the logged previous values
2. Deletes created items or variants when those operations appear in the executed change log
3. Ignores plan-only logs for live rollback unless the user explicitly asks for a rollback preview

## Relationship to Other Skills

- Run **`kontent-ai-sync-page-nodes`** first to populate `kontent-ai-page-nodes.json`
- Run **`kontent-ai-file-to-node-lookup`** first to determine whether the page already maps to a `page_node`
- Use **`kontent-ai-align-content-to-models`** and **`kontent-ai-alignment-summary`** to improve selector/model coverage before importing at scale
- Use **`kontent-ai-content-type-field-inspector`** when validating target element IDs or codenames used by the import rules

## Scope Note

This skill is the import-phase entrypoint for page content. It now supports both planning and guarded execution, but remains safe-by-default: a normal run only generates plans and logs, and ambiguous or review-required matches still stop short of live writes.