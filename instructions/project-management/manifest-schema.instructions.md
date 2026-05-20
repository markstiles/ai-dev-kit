# Manifest Schema

This document defines the JSON structure for project manifests generated during Phase 1 (Discovery) of the Project Management pipeline. Manifests are stored at `.solution/projects/{PROJECT-KEY}-manifest.json`.

## Purpose

The manifest is a lightweight index of all discovered Jira tickets. It enables:
- **Resumable processing** — tickets are marked processed/unprocessed; the pipeline can stop and resume at any point
- **Stats at a glance** — counts by status, classification, and processing state
- **Batch dispatching** — the ticket-analyzer sub-agent reads batches of unprocessed tickets from this list

## Schema

```json
{
  "$schema": "manifest-schema",
  "version": "1.0.0",

  "project": {
    "key": "string — Jira project key (e.g., VSCPD)",
    "name": "string — Jira project display name",
    "jiraUrl": "string — base Jira URL (e.g., https://velir.atlassian.net)",
    "figmaFileUrl": "string | null — primary Figma file URL",
    "siteName": "string | null — Sitecore site name"
  },

  "discoveredAt": "string — ISO 8601 timestamp of discovery run",
  "discoveryQueries": ["string — JQL queries used to find tickets"],

  "stats": {
    "total": "number — total ticket count",
    "byStatus": {
      "statusName": "number — count of tickets in this Jira status"
    },
    "byClassification": {
      "classification": "number — count of tickets with this classification hint"
    },
    "latestActivity": "string | null — ISO 8601 date of the most recently updated ticket",
    "processedCount": "number — tickets that have been fully extracted",
    "unprocessedCount": "number — tickets remaining to process"
  },

  "tickets": [
    {
      "key": "string — Jira ticket key (e.g., VSCPD-49)",
      "summary": "string — ticket title",
      "status": "string — current Jira workflow status",
      "issueType": "string — Jira issue type (Feature, Story, Chore, etc.)",
      "classification": "string — page | component | enumeration | variant | other",
      "processed": "boolean — whether full extraction has been completed",
      "processedAt": "string | null — ISO 8601 timestamp when processing completed"
    }
  ]
}
```

## Ticket URL Pattern

Ticket URLs are derived from `project.jiraUrl + "/browse/" + ticket.key`. They are not stored per-ticket to follow DRY.

## Classification Hints

During discovery, classification is assigned heuristically from the ticket summary and issue type:

| Classification | Heuristic |
|---|---|
| `page` | Summary contains "Page Template", "Page Type", or describes a page-level template |
| `component` | Summary describes a UI component, container, navigation element, or rendering |
| `enumeration` | Summary prefixed with "ENUM:" or "TAX:", or Chore-type ticket defining values |
| `variant` | Summary contains "Variant" and references a parent component |
| `other` | Does not match above — integrations, infrastructure, enhancements, migrations |

These hints are confirmed or overridden during Phase 2 processing when the full ticket description is read.

## Lifecycle

1. **Created** during Phase 1 (Discovery) — all tickets set to `processed: false`
2. **Updated** during Phase 2 (Processing) — each ticket set to `processed: true` with timestamp
3. **Read** during Phase 3 (Aggregation) — verifies all tickets are processed before synthesizing
4. **Retained** after analysis — serves as a project record and enables re-runs

## Processing Output

When a ticket is processed, its extracted data is written to:

```
`.solution/projects/{PROJECT-KEY}-tickets/{TICKET-KEY}.json`
```

The per-ticket JSON structure is defined in the [ticket-analyzer](../agents/ticket-analyzer.agent.md) agent.
