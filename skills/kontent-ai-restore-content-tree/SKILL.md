---
name: kontent-ai-restore-content-tree
description: >
  Restores a Kontent.ai linked content tree from the production source environment into the
  target migration environment by scanning descendants under a root item, finding missing
  target items or variants by codename, and replaying per-item export/import operations.
  Use after accidental deletions, placeholder-only restores, or broken nested references.
---

# Kontent.ai Restore Content Tree

## Purpose

This skill captures the restoration workflow used to recover the FOREX.com footer tree after
draft cleanup removed linked items.

The workflow is:

1. Start from a known root item in the target tree.
2. Scan the source environment recursively to a chosen depth.
3. Compare each source descendant against the target by codename plus language variant.
4. Identify descendants that are missing entirely or missing the requested language variant.
5. Export and import each missing codename individually so failures stay isolated and resumable.
6. Re-scan the tree and report what still remains missing.

This skill is designed for restoration, not generic migration planning.

## When To Use

Use this skill when:

1. A root item still exists, but some nested linked items were deleted or no longer resolve.
2. A previous package import recreated placeholder references, but not the real descendant items.
3. You need a repeatable way to reconstruct a shared content tree such as a footer, header, or utility navigation.
4. You want a scan-only report before deciding whether to restore.

## Current FOREX.com Implementation

The implementation currently lives in the migration repo at:

- `c:\src\velir-xmcloud-accelerator\.solution\migrations\forex-com\scripts\restore-content-tree.mjs`

The script expects:

1. Source credentials in `.env.prod`
2. Target credentials in `.env`
3. A migration-toolkit workspace under `<site-root>/migration-toolkit`

The script is reusable for any tree that can be anchored by a root item ID.

## Safety Model

1. Default mode is scan-only.
2. Live restoration requires `--execute`.
3. The script restores only descendants missing in the target; it does not overwrite already-present descendants intentionally.
4. Each missing codename is exported and imported individually, so one failure does not block identification of the rest.
5. The final output reports both the pre-restore and post-restore missing sets.

## Parameters

| Parameter | Description | Example |
|-----------|-------------|---------|
| `--site-root` | Required site migration root containing `.env`, `.env.prod`, and `migration-toolkit/` | `.solution/migrations/forex-com` |
| `--root-item-id` | Root content item ID for the tree you want to restore | `d363ecc5-06e8-40bf-b1ea-0cf80f51f2fe` |
| `--language-id` | Kontent language ID to validate variants against | `00000000-0000-0000-0000-000000000000` |
| `--max-depth` | Recursive depth limit for descendant scanning | `6` |
| `--execute` | Restore missing descendants instead of report-only scan | flag |

## Usage

### Scan a content tree without restoring

```powershell
Push-Location 'c:\src\velir-xmcloud-accelerator'
node '.\.solution\migrations\forex-com\scripts\restore-content-tree.mjs' \
  --site-root '.\.solution\migrations\forex-com' \
  --root-item-id 'd363ecc5-06e8-40bf-b1ea-0cf80f51f2fe' \
  --max-depth 6
Pop-Location
```

### Restore the full descendant tree

```powershell
Push-Location 'c:\src\velir-xmcloud-accelerator'
node '.\.solution\migrations\forex-com\scripts\restore-content-tree.mjs' \
  --site-root '.\.solution\migrations\forex-com' \
  --root-item-id 'd363ecc5-06e8-40bf-b1ea-0cf80f51f2fe' \
  --max-depth 6 \
  --execute
Pop-Location
```

### Restore a different shared content tree

```powershell
Push-Location 'c:\src\velir-xmcloud-accelerator'
node '.\.solution\migrations\forex-com\scripts\restore-content-tree.mjs' \
  --site-root '.\.solution\migrations\forex-com' \
  --root-item-id '<other-root-item-id>' \
  --max-depth 4 \
  --execute
Pop-Location
```

## Output

The script prints a JSON report with:

1. `missingCountBefore`
2. `missingBefore`
3. `restoredCount`
4. `restored`
5. `failureCount`
6. `missingCountAfter`
7. `missingAfter`
8. `failures`

Example:

```json
{
  "siteRoot": "c:\\src\\velir-xmcloud-accelerator\\.solution\\migrations\\forex-com",
  "maxDepth": 6,
  "missingCountBefore": 40,
  "missingBefore": [
    {
      "depth": 2,
      "codename": "footer___range_of_markets",
      "name": "Footer - Range of markets"
    }
  ],
  "restoredCount": 40,
  "restored": [
    "footer___range_of_markets"
  ],
  "failureCount": 0,
  "missingCountAfter": 0,
  "missingAfter": [],
  "failures": []
}
```

## FOREX.com Recovery Notes

These were the key recovery lessons from the footer incident:

1. Importing only the parent item can recreate placeholder references without restoring real descendants.
2. Restoration must recurse through the linked tree, not just the root item’s first-level children.
3. The migration toolkit is more reliable when restoring one root codename per export/import cycle.
4. Comparing by codename plus language variant is more stable than comparing by source item ID, because restored target descendants may receive new IDs.

## Recommended Operator Flow

1. Run scan-only first and inspect `missingBefore`.
2. Run the same command with `--execute`.
3. Confirm `missingCountAfter` is `0`.
4. If not, inspect `failures` and rerun after fixing the specific schema or content blocker.
