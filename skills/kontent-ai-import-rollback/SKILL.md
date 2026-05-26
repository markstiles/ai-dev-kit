---
name: kontent-ai-import-rollback
description: >
  Reads a kontent-ai-import change log, builds a rollback plan, and can execute
  supported rollback operations against Kontent.ai. Use after a failed import or
  when you need to reset content touched by a logged import batch.
---

# Kontent.ai Import Rollback

## Purpose
This skill reverses applied operations recorded by `kontent-ai-import`.

It reads an executed change log, derives rollback steps in reverse order, writes a rollback plan, and can optionally execute the supported steps against Kontent.ai.

## Supported Rollback Actions

1. Restore previously updated variant elements using the logged pre-import values
2. Delete created items when a future import log records `create-item` operations
3. Delete created variants when a future import log records `create-variant` operations

## Safety Model

1. Default mode is plan-only
2. Live rollback requires `--execute --allow-delete`
3. Operations run in reverse file/order sequence
4. Unsupported rollback actions are reported and skipped

## Usage

### Plan a rollback
```bash
node "$HOME/.copilot/skills/kontent-ai-import-rollback/scripts/rollback-import.mjs" \
  --log .solution/migrations/forex-com/locales/ie/import-tests/import-change-log-2026-05-25T18-30-00-000Z.json
```

### Execute a rollback
```bash
node "$HOME/.copilot/skills/kontent-ai-import-rollback/scripts/rollback-import.mjs" \
  --log .solution/migrations/forex-com/locales/ie/import-tests/import-change-log-2026-05-25T18-30-00-000Z.json \
  --execute \
  --allow-delete
```

## Outputs

The skill writes:

1. `rollback-plan-<timestamp>.json`
2. `rollback-summary-<timestamp>.json`

Both files are written next to the input change log unless `--output-dir` is provided.