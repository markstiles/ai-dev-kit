---
name: kontent-ai-file-to-node-lookup
description: >
  Iterates through exported HTML files, resolves each one to a page_node in the
  Kontent.ai target using multiple matching strategies. The output captures
  confirmed matches, review candidates, blocked conflicts, and unmatched pages
  in a single report.
---

# Kontent.ai File-to-Node Lookup

## Purpose
This skill resolves crawled local HTML files to `page_node` items in Kontent.ai.

Cross-reference crawled local HTML files against `kontent-ai-page-nodes.json` and resolve each HTML file to a single `page_node` using this sequence:
- Direct path lookup
- Path remapping lookup
- Fuzzy sibling-path matching using Jaccard + Levenshtein similarity
- Content search fallback using page signatures (`h1`, title, canonical, etc.)

If multiple HTML files resolve to the same destination node, the conflict is moved to `blocked` and not treated as a valid match.

Only `exact` and remapped `renamed` resolutions are treated as confirmed `matched` results. `fuzzy` and `search` resolutions are written to review buckets and require human approval before being treated as mapped.

## Pre-requisites
1. A populated `kontent-ai-page-nodes.json` (generated via `kontent-ai-sync-page-nodes`).
2. Crawled HTML data from the VXA CLI export phase (e.g. `locales/en-us/html/`).
3. A valid `kontent-ai-analyzer-rules.json` at `.solution/migrations/<site>/kontent-ai-analyzer-rules.json` if you want `ignorePaths`, `pathRemappings`, or path conflict handling applied.
4. Check `.solution/migrations/<site>/export-definition.json` for the `cmsLangCode` for the target locale.

## Run the Lookup Script
Run the Node.js script to produce the resolution report:
```bash
node "$HOME/.copilot/skills/kontent-ai-file-to-node-lookup/scripts/lookup.mjs" <pathToHtmlDir> <pageNodesJsonPath> <localLangCode> <cmsLangCode> <outputReportPath> [extensionToStrip] [indexFileName]
```
*Example:*
```bash
node "$HOME/.copilot/skills/kontent-ai-file-to-node-lookup/scripts/lookup.mjs" \
  .solution/migrations/forex-com/locales/en-us/html \
  .solution/migrations/forex-com/kontent-ai-page-nodes.json \
  en-us master \
  .solution/migrations/forex-com/locales/en-us/page-node-report.json \
  .html index
```

The output report has this shape:
```json
{
  "generatedAt": "<ISO timestamp>",
  "totalScanned": 297,
  "summary": {
    "exactMatches": 180,
    "renamedMatches": 12,
    "fuzzyReviewCandidates": 31,
    "searchReviewCandidates": 19,
    "blockedConflicts": 4,
    "unmatched": 51
  },
  "matched": {
    "about-us.html": {
      "nodeId": "<item-uuid>",
      "urlPath": "/master/about-us",
      "matchType": "exact",
      "fileUrlPath": "/about-us"
    }
  },
  "review": {
    "fuzzy": {
      "some-page.html": {
        "nodeId": "<item-uuid>",
        "urlPath": "/master/some-page",
        "matchType": "fuzzy",
        "confidence": 0.74
      }
    },
    "search": {
      "other-page.html": {
        "nodeId": "<item-uuid>",
        "urlPath": "/master/other-page",
        "matchType": "search",
        "confidence": 0.81
      }
    }
  },
  "blocked": [
    {
      "file": "duplicate-about-us.html",
      "attemptedNodeId": "<item-uuid>",
      "blockedReason": "destination-conflict"
    }
  ],
  "unmatched": [
    { "file": "some-new-page.html", "fileUrlPath": "/some-new-page" }
  ]
}
```

`matched` entries use only:
- `matchType: exact`
- `matchType: renamed`

`review.fuzzy` entries contain similarity evidence from the path-based fallback.

`review.search` entries contain extracted page signature, content match sources, confidence, and alternative candidates.

## Key Rules
- Destination conflicts are blocked rather than silently overwritten.
- Only exact and renamed resolutions are stored under `matched`.
- Fuzzy and search resolutions are stored under `review` until approved.
- If `kontent-ai-page-nodes.json` is stale, re-run `kontent-ai-sync-page-nodes` first.