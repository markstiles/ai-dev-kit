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

## Recommended Execution Flow

Use this sequence for the next live attempt instead of jumping straight to a large batch:

1. Run one representative page into a fresh output directory and confirm the run completes with an `import-summary.json` and `import-change-log-<timestamp>.json`
2. Review `blockedOperations` in the page report before scaling out
3. Run the intended page batch with an explicit `--files` list so the scope is deterministic and repeatable
4. Always write to a new output directory per attempt, for example `en-sg-live-test-24/import-tests`
5. Treat a completed run with `executionStatus: partial` as a valid migration test result when the remaining issues are captured in `blockedOperations`

For the current Forex workflow, the import is intentionally cross-locale:

- source HTML locale: `en-us`
- target Kontent locale: `en-SG`
- target language id: `b114b027-f8ad-49b2-91e1-a0279dd265c7`

When `.solution/migrations/<site>/kontent-ai-system.json` contains `system.siteLocaleMap`, the importer resolves the Kontent locale and language id from `--locale`. In that setup, `--cms-lang-id` is optional and mainly useful as an override for debugging or incomplete config.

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
  --output-dir .solution/migrations/forex-com/locales/en-us/import-tests \
  --execute \
  --allow-updates
```

### Guarded live import run for the current Forex en-us -> en-SG workflow
```powershell
node "c:\Users\mark.stiles\.copilot\skills\kontent-ai-import\scripts\run-import.mjs" `
  --file ".solution/migrations/forex-com/locales/en-us/html/forex-trading.html" `
  --html-base-dir ".solution/migrations/forex-com/locales/en-us/html" `
  --analyzer-rules ".solution/migrations/forex-com/kontent-ai-analyzer-rules.json" `
  --page-nodes ".solution/migrations/forex-com/kontent-ai-page-nodes.json" `
  --locale "en-us" `
  --cms-path-prefix "master" `
  --output-dir ".solution/migrations/forex-com/locales/en-sg-live-test-20/import-tests" `
  --execute `
  --allow-updates
```

### Guarded live 10-page batch for the current Forex en-us -> en-SG workflow
```powershell
node "c:\Users\mark.stiles\.copilot\skills\kontent-ai-import\scripts\run-import.mjs" `
  --files ".solution/migrations/forex-com/locales/en-us/html/about-us.html,.solution/migrations/forex-com/locales/en-us/html/active-trader.html,.solution/migrations/forex-com/locales/en-us/html/bitcoin-futures-trading.html,.solution/migrations/forex-com/locales/en-us/html/central-banks.html,.solution/migrations/forex-com/locales/en-us/html/contact-forex-com.html,.solution/migrations/forex-com/locales/en-us/html/demo-account.html,.solution/migrations/forex-com/locales/en-us/html/demo-mt4-account.html,.solution/migrations/forex-com/locales/en-us/html/demo-mt5-account.html,.solution/migrations/forex-com/locales/en-us/html/earnings-release.html,.solution/migrations/forex-com/locales/en-us/html/forex-trading.html" `
  --html-base-dir ".solution/migrations/forex-com/locales/en-us/html" `
  --analyzer-rules ".solution/migrations/forex-com/kontent-ai-analyzer-rules.json" `
  --page-nodes ".solution/migrations/forex-com/kontent-ai-page-nodes.json" `
  --locale "en-us" `
  --cms-path-prefix "master" `
  --output-dir ".solution/migrations/forex-com/locales/en-sg-live-test-23/import-tests" `
  --execute `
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
| `--cms-lang-id` | Optional override for the target Kontent language UUID when locale mapping is unavailable or needs to be bypassed | `00000000-0000-0000-0000-000000000000` |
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
- resolved source locale and target Kontent locale metadata
- proposed extracted values from HTML
- live CMS values when credentials are available
- field-level status showing the expected import outcome
- a deterministic operation plan covering create-item, create-variant, update-variant-elements, and page-node reference writes
- blocked operations that still require follow-up work or manual review
- a summary section suitable for import review or batching

The batch change log contains:

- file-level planned operations
- file-level applied operations for executed runs
- resolved locale code plus target language id for each file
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
7. New child items are created without inheriting the page item's collection id; the default collection is used unless the target system resolves otherwise
8. Deterministic create-item codenames can fall back to a stable alternate codename when the original codename collides with an existing content-type namespace codename
9. If an entity has no resolved target content type id, the planner blocks it instead of sending an invalid create request with `type.id = null`
10. Permission-denied variant updates are downgraded to blocked operations so a page or batch can still finish and write artifacts

## Interpreting Runtime Output

The script currently surfaces some Kontent SDK request traces to stdout while still succeeding overall. During a live run, these messages are not automatically fatal by themselves:

- `404 Not Found` while checking `items/codename/...` usually means the deterministic item does not exist yet
- `403 Forbidden` on a variant update often becomes a blocked operation when the credential cannot edit that item or create a new version
- retry messages from the SDK do not indicate failure unless the process exits non-zero and no batch summary is written

Treat the run as successful when all of the following are true:

1. the process exits `0`
2. `import-summary.json` exists in the batch output directory
3. `import-change-log-<timestamp>.json` exists in the batch output directory

Treat the run as failed when either of the following is true:

1. the process exits non-zero
2. the batch output directory does not contain `import-summary.json`

## Common Blocked Operations

These blocked states are now expected report output and should be reviewed instead of treated as crashes:

- `permission-required`: the current key cannot update a variant or create a new version for it
- `review-required`: the importer found multiple candidate items and refused to guess
- `invalid-target-field`: the analyzer rules reference a field id that is not present on the live content type
- `missing-content-type`: the analyzer mapping did not resolve a live Kontent content type id, so item creation was skipped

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