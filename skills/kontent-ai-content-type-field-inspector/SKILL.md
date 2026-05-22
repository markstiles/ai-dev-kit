---
name: kontent-ai-content-type-field-inspector
description: >
  Fetches a Kontent.ai content type schema and prints its element names, types,
  codenames, and IDs for migration/debugging work.
---

# Kontent.ai Content Type Field Inspector

## Purpose

Use this skill when you need the exact field inventory for a Kontent.ai content type while building mappings, selectors, or import scripts.

This skill owns the former FOREX.com one-off script that printed the `page_node` content type elements by ID. The migrated version is generalized and can inspect any content type ID.

## Script Ownership

- `C:/Users/mark.stiles/.copilot/skills/kontent-ai-content-type-field-inspector/scripts/load-env.mjs`
- `C:/Users/mark.stiles/.copilot/skills/kontent-ai-content-type-field-inspector/scripts/inspect-content-type-fields.mjs`

## Pre-requisites

1. `.vscode/.env` must contain:
   - `KONTENT_ENVIRONMENT_ID`
   - `KONTENT_API_KEY`
2. Run the script from the workspace root so `.vscode/.env` can be located.

## Usage

```powershell
node "C:/Users/mark.stiles/.copilot/skills/kontent-ai-content-type-field-inspector/scripts/inspect-content-type-fields.mjs" `
  eedd0af6-2e29-4e89-8af1-4d2347835df7
```

## Parameters

| Parameter | Description |
|---|---|
| `contentTypeId` | Kontent.ai content type UUID |

## Output

Prints one line per element including:

- element type
- element display name
- element codename
- element ID

## Relationship to Other Skills

- Use alongside `kontent-ai-align-content-to-models` when aligning extracted DOM to target fields
- Use alongside `kontent-ai-import` when validating which element IDs/codenames should be populated