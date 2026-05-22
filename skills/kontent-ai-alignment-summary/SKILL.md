---
name: kontent-ai-alignment-summary
description: >
  Aggregates per-page alignment markdown reports under a locale's page-alignments folder
  and prints summary statistics for field match coverage, mapped components, and common
  mismatch patterns.
---

# Kontent.ai Alignment Summary

## Purpose

Use this skill when alignment reports already exist under `locales/<locale>/page-alignments/` and you need a fast aggregate view of:

1. Scalar field match rate across the sampled pages
2. HTML component mapping coverage
3. Pages with mismatches or no detected HTML components
4. Which Kontent fields most frequently appear without matching HTML evidence

This is a reporting skill. It does not modify alignment files.

## Script Ownership

- `C:/Users/mark.stiles/.copilot/skills/kontent-ai-alignment-summary/scripts/aggregate-alignment.mjs`

This script was migrated from `.solution/migrations/forex-com/scripts/aggregate-alignment.mjs` and generalized so it can run against any alignment directory.

## Usage

```powershell
node "C:/Users/mark.stiles/.copilot/skills/kontent-ai-alignment-summary/scripts/aggregate-alignment.mjs" `
  "C:/src/velir-xmcloud-accelerator/.solution/migrations/forex-com/locales/ie/page-alignments"
```

## Parameters

| Parameter | Description |
|---|---|
| `alignmentDir` | Directory containing per-page alignment markdown reports |

## Output

Prints a console summary including:

- number of reports scanned
- scalar match / mismatch totals
- mapped vs unmapped component totals
- pages with mismatches
- pages with zero detected HTML components
- frequency of fields that appear in the Kontent-only section of the report

## Relationship to Other Skills

- Run after `kontent-ai-align-content-to-models`
- Use the summary to identify where analyzer rules need refinement before building or revising import plans