# kontent-ai-global-elements-import

Use when the migration needs to discover, map, validate, or import shared global elements such as the site header, footer, utility navigation, logos, or other reusable chrome that does not belong to a page-node component slot.

## Purpose

This skill supports a separate global-elements pipeline for Kontent.ai where matching is based on ordered slot filling rather than page-node location matching.

The intent is:

1. Inspect one representative HTML page per locale.
2. Extract `<head>`, `<header>`, and `<footer>` structures.
3. Compare those structures to known Kontent.ai header/footer content items.
4. Generate or refine a mapping file that explains which HTML areas populate which child items.
5. Validate coverage before a live import is created.

## For FOREX.com

- Site folder: `.solution/migrations/forex-com`
- Mapping file: `.solution/migrations/forex-com/kontent-ai-global-elements-mapping.json`
- Skill-owned scripts:
  - `C:/Users/mark.stiles/.copilot/skills/kontent-ai-global-elements-import/scripts/load-env.mjs`
  - `C:/Users/mark.stiles/.copilot/skills/kontent-ai-global-elements-import/scripts/global-elements-core.mjs`
  - `C:/Users/mark.stiles/.copilot/skills/kontent-ai-global-elements-import/scripts/run-global-elements-alignment.mjs`
  - `C:/Users/mark.stiles/.copilot/skills/kontent-ai-global-elements-import/scripts/run-global-elements-alignment-all.mjs`
  - `C:/Users/mark.stiles/.copilot/skills/kontent-ai-global-elements-import/scripts/plan-global-elements-import.mjs`
  - `C:/Users/mark.stiles/.copilot/skills/kontent-ai-global-elements-import/scripts/run-global-elements-import.mjs`
- Initial target items:
  - Header: `999ea2c5-fdc3-4fc8-a89a-c7d1917c5692`
  - Footer: `d363ecc5-06e8-40bf-b1ea-0cf80f51f2fe`

## Script Ownership

All scripts created for the FOREX.com header/footer workflow belong to this skill.

- `global-elements-core.mjs`
  - Shared extraction, Kontent.ai lookup, ordered-slot comparison, markdown report generation, and import-plan generation.
- `run-global-elements-alignment.mjs`
  - Single-locale entrypoint for writing one global-elements alignment report.
- `run-global-elements-alignment-all.mjs`
  - Multi-locale entrypoint that runs the same discovery flow for every locale with an exported sample page.
- `plan-global-elements-import.mjs`
  - Generates the ordered-slot import-plan JSON used to review create/update/unused-slot operations before any live write path is built.
- `run-global-elements-import.mjs`
  - Executes the reviewed global-elements plan, writes a dry-run or live execution log, retries published variants by requesting a new version when permissions allow it, and records blocked operations when the key cannot update a protected item.

Do not treat these scripts as generic migration utilities. They are part of the `kontent-ai-global-elements-import` skill and should evolve with this skill's workflow and assumptions.

The scripts now live inside the shared skill folder and operate against a migration site by reading `--site-root <path>` or the current working directory.

## Core Rules

- Do not reuse page-node component mapping logic for global elements.
- Treat header/footer child items as ordered slots.
- If the source has fewer items than Kontent, populate only the earliest matching slots.
- If the source has more items than Kontent, create new child items for overflow during the import phase.
- Value mismatches across locales are acceptable; ordering and slot coverage are the primary concern.
- `<head>` metadata should be inspected during discovery, but should only be imported into header/footer if a real target structure exists there.

## FOREX Header And Footer Rules

- The working field inventory and selector guidance for FOREX global elements now lives in `.solution/migrations/forex-com/kontent-ai-global-elements-mapping.json` under `requirements`.
- Header imports are not a single flat ordered-link fill. The header nested field contains a mixed tree of disclaimers, direct links, logos, umbrella links, and numbered mega menu link groups.
- Footer imports are locale-sensitive. The field inventory is fixed, but selectors must be audited per locale homepage because the footer markup varies by locale.
- Some header/footer entities are intentionally ignored. These exclusions must remain explicit in the mapping instead of being inferred from missing matches.
- Some entities are seeded from the master item and then localized by changing only the allowed fields, such as locale-sensitive URLs on shared logos.
- The live importer must preserve a rollback-safe log for every create, update, inserted child reference, and blocked operation.

## Workflow

1. Run discovery on a known-good sample page in the target locale.
2. Fetch the target header/footer item variants for the same locale.
3. Classify the target children into ordered buckets such as:
   - disclaimers
   - direct link slots
   - logo groups
   - primary navigation groups
   - footer CTA slots
   - footer link groups
4. Compare HTML extraction counts and order against those buckets.
5. Write a markdown report under `locales/<locale>/import-tests/`.
6. Generate an ordered-slot import-plan JSON for the same locale.
7. Refine the mapping file until the report and plan show the expected slot coverage.
8. Only then draft the live import implementation.

## Validation

For FOREX.com, use:

```powershell
$siteRoot = 'c:\src\velir-xmcloud-accelerator\.solution\migrations\forex-com'
$skillRoot = 'c:\Users\mark.stiles\.copilot\skills\kontent-ai-global-elements-import\scripts'
node --env-file="$siteRoot\.env" "$skillRoot\run-global-elements-alignment.mjs" --site-root "$siteRoot"
node --env-file="$siteRoot\.env" "$skillRoot\run-global-elements-alignment-all.mjs" --site-root "$siteRoot"
node --env-file="$siteRoot\.env" "$skillRoot\plan-global-elements-import.mjs" --site-root "$siteRoot" --locale ie
```

The skill currently writes artifacts such as:

- `locales/ie/import-tests/global-elements-about-us.md`
- `locales/en-us/import-tests/global-elements-about-us.md`
- `locales/ie/import-tests/global-elements-about-us-plan.json`
- `locales/en-us/import-tests/global-elements-about-us-plan.json`

## Output Expectations

- A mapping file that documents selectors, target items, and ordered-slot rules.
- A discovery report that shows:
  - direct text matches
  - ordered slot counts
  - overflow create requirements
  - remaining unresolved areas
- An import-plan JSON that records `report-only`, `review-direct-value`, `update-existing-slot`, `create-overflow-slot`, and `leave-unused-slot` operations.