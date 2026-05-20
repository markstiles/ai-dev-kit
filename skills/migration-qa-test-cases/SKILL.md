---
name: migration-qa-test-cases
description: "Use when: generating per-page QA test cases for a content migration so a QA engineer can verify the imported result. Trigger phrases: 'generate QA test cases', 'build migration test plan', 'create test cases for migration', 'QA the migration'. Reads alignment + plan files, writes a Markdown checklist and a CSV for tracking."
---

# Migration QA Test Cases

Generate executable QA test cases for a migration run. This skill pairs with the SOW QA Engineer role: they execute the cases against the target sandbox, log defects in Jira, and re-running the affected subset is then driven via `migration:import:run --pages <slugs>`.

## When to run

After alignment (`align-content-to-kontent-ai-models`) and after the migration rules exist. Re-run after meaningful changes to the mapping instructions, the plan, or the matching rules — the case sheet must reflect current intent.

## Inputs

- Mapping documentation generated during the alignment phase.
- `.solution/migrations/<site>/plan-*.json` — the migration plan(s).
- `.solution/migrations/<site>/<target>-models.json` — the target content-model snapshot.
- `.solution/migrations/<site>/export-definition.json` — for domain + locale path-prefix info.
- (optional) Latest dry-run report under `.solution/migrations/<site>/dry-runs/` — used to populate the "expected verdict" column (create vs update).

## Outputs

In `.solution/migrations/<site>/qa/`:

- `test-cases-<locale>.md` — human-readable checklist, one section per page, one row per assertion. Markdown so QA can paste into Confluence/Jira.
- `test-cases-<locale>.csv` — same data, machine-readable for tracking. Columns:
  `caseId,locale,sourceUrl,targetCodename,contentType,assertionType,assertionDetail,expected,acceptCriteria,jiraTicket`
- `test-summary-<locale>.json` — counts per content type, per assertion type, and links to the source files used.

## Assertion types

| Type | What it verifies |
|---|---|
| `presence` | The target item exists at the expected codename for the expected locale variant |
| `field-value` | A specific field on the target equals the expected value (with allowed transforms documented) |
| `field-non-empty` | A required field is populated with non-empty content |
| `linked-item` | A modular/linked-content slot resolves to the expected child codename |
| `asset-link` | An asset reference resolves and the asset itself exists |
| `locale-variant` | Variant exists and is in the expected workflow step (default: `draft`) |
| `idempotency` | Re-running the import for this page produces zero changes (sourced from a follow-up dry-run) |

## Process

1. **Read** all inputs. If alignment or plan is missing, stop and tell the user what to run first.
2. For each page in `alignment-<locale>.json`:
   1. Generate a `presence` case for the page item itself.
   2. For every component region in the page, generate a `presence` + `linked-item` case (the page's slot must reference the child).
   3. For every field in `fieldMap`, generate `field-non-empty`. Add `field-value` only when the source value is short (≤120 chars) and unambiguous — long rich-text bodies are checked manually.
   4. For every asset reference, generate `asset-link`.
   5. Generate one `locale-variant` case per page.
   6. Generate one `idempotency` case per page (executed by re-running dry-run after live import).
3. Stamp every case with a stable `caseId` of the form `<sitelug>-<locale>-<pageHash>-<sequence>`. The page hash is the first 8 chars of SHA1 over the source URL — stable across regeneration.
4. **Write** the three output files. Pre-create the `qa/` directory.
5. **Pre-populate** `jiraTicket` as empty for QA to fill in if the case fails.

## Acceptance criteria template

Each case row's `acceptCriteria` follows the pattern:
> "Open `{targetCodename}` in Kontent for locale `{locale}`. Confirm `{assertionDetail}`. PASS = matches expected; FAIL = file Jira with caseId."

The QA Engineer pastes the failed `caseId` into the Jira ticket title; `migration:import:run --pages <slug>` then reruns just that page after fix.

## Verification

- Sanity-check totals: every page in `alignment-<locale>.json` produces at least one `presence` case.
- The CSV must round-trip through Excel/Sheets (UTF-8 BOM, properly quoted values).
- Pilot batch (5–10 pages) cases reviewed by QA before scaling.

## Notes for future targets

Like `align-components-to-models`, this skill is target-agnostic. Codename, content type, and asset semantics come from the alignment file. To support a new target, only the wording in `acceptCriteria` and the asset-resolution detail need adjusting.
