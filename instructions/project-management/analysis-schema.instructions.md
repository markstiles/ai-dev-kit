# Analysis Schema

This document defines the canonical JSON structure for Project Management files output by the **Project Management** agent. Every analysis file stored in `.solution/projects/{project-key}.json` must conform to this schema.

## Purpose

The analysis JSON captures all requirements extracted from a Jira project so that downstream agents (**Development**, **Content Migration**) can consume a consistent, structured representation of the work to be done.

## Schema Definition

```json
{
  "$schema": "analysis-schema",
  "version": "1.0.0",

  "project": {
    "key": "string — Jira project key (e.g., DRXMC)",
    "name": "string — Jira project name",
    "analyzedAt": "string — ISO 8601 timestamp of analysis run",
    "jiraUrl": "string — base URL of the Jira project"
  },

  "figma": {
    "fileUrl": "string | null — primary Figma file URL if discovered",
    "nodeIds": ["string — node IDs referenced across tickets"],
    "tokens": {
      "colors": {
        "tokenName": "string — resolved value (hex, oklch, etc.)"
      },
      "typography": {
        "tokenName": "string — font-size / line-height / weight values"
      },
      "spacing": {
        "tokenName": "string — px or rem value"
      },
      "radii": {
        "tokenName": "string — border-radius value"
      }
    }
  },

  "tickets": {
    "components": [
      {
        "key": "string — Jira ticket key (e.g., DRXMC-42)",
        "summary": "string — ticket title",
        "type": "component",
        "status": "string — Jira status (e.g., Open, In Progress, Done)",
        "buildStatus": "not-started | in-progress | completed",
        "url": "string — full Jira ticket URL",
        "figmaUrl": "string | null — Figma URL for this component",
        "icon": "string | null — icon name or media path from Authoring Considerations",
        "renderingGroup": "string | null — VXA rendering group name",
        "fields": [
          {
            "id": "string — unique field identifier (ticketKey_machineName)",
            "section": "string — field section (e.g., Styling, Image, Text)",
            "displayName": "string — human-readable name",
            "machineName": "string — camelCase machine name",
            "fieldType": "string — Sitecore field type (e.g., Single-Line Text, Rich Text)",
            "required": "boolean",
            "defaultValue": "string | null",
            "mapping": "string | null — link to related ticket or documentation",
            "classification": "datasource | page-level | rendering-parameter",
            "sharedFieldId": "string | null — reference to sharedFields[].id if shared"
          }
        ],
        "variants": ["string — variant names extracted from ticket"],
        "containers": [
          {
            "name": "string — placeholder or container name",
            "type": "placeholder | insert-option"
          }
        ],
        "dependencies": [
          {
            "ticketKey": "string — dependent ticket key",
            "relationship": "requires-enum | requires-page | requires-component | blocks"
          }
        ]
      }
    ],

    "pages": [
      {
        "key": "string",
        "summary": "string",
        "type": "page",
        "status": "string",
        "buildStatus": "not-started | in-progress | completed",
        "url": "string",
        "figmaUrl": "string | null",
        "fields": [
          {
            "id": "string",
            "section": "string",
            "displayName": "string",
            "machineName": "string",
            "fieldType": "string",
            "required": "boolean",
            "defaultValue": "string | null",
            "mapping": "string | null",
            "classification": "datasource | page-level | rendering-parameter",
            "sharedFieldId": "string | null"
          }
        ],
        "placeholderSettings": [
          {
            "name": "string — placeholder key",
            "allowedControls": ["string — rendering names allowed in this placeholder"]
          }
        ],
        "pageInsertOptions": ["string — ticket keys of pages allowed as children"],
        "dependencies": [
          {
            "ticketKey": "string",
            "relationship": "requires-enum | requires-page | requires-component | blocks"
          }
        ]
      }
    ],

    "enumerations": [
      {
        "key": "string",
        "summary": "string",
        "type": "enumeration",
        "status": "string",
        "buildStatus": "not-started | in-progress | completed",
        "url": "string",
        "enumerationType": "enum | taxonomy",
        "values": [
          {
            "displayName": "string",
            "value": "string — machine value"
          }
        ],
        "usedBy": ["string — ticket keys that reference this enumeration"]
      }
    ],

    "other": [
      {
        "key": "string",
        "summary": "string",
        "type": "other",
        "status": "string",
        "url": "string",
        "detectedType": "string — best-guess label (e.g., integration, migration, uat)",
        "gapReason": "string — why no skill covers this ticket"
      }
    ]
  },

  "sharedFields": [
    {
      "id": "string — unique identifier for the shared field group",
      "displayName": "string",
      "machineName": "string",
      "fieldType": "string",
      "required": "boolean",
      "defaultValue": "string | null",
      "usedByTickets": ["string — ticket keys that contain this identical field"],
      "recommendation": "string — suggestion for base template inheritance"
    }
  ],

  "insertOptions": {
    "containerInserts": [
      {
        "containerName": "string — name of the placeholder or container component",
        "containerTicketKey": "string | null — ticket key of the container if it's a component",
        "placeholder": "string — placeholder key where components can be inserted",
        "allowedComponents": ["string — ticket keys of components allowed in this placeholder"]
      }
    ],
    "pageInserts": [
      {
        "parentPageTicketKey": "string — ticket key of the parent page",
        "parentPageName": "string — display name of the parent page",
        "allowedChildren": ["string — ticket keys of pages allowed as children"]
      }
    ]
  },

  "dependencyGraph": {
    "TICKET-KEY": {
      "dependsOn": ["string — ticket keys this ticket depends on"],
      "dependedOnBy": ["string — ticket keys that depend on this ticket"]
    }
  },

  "buildOrder": [
    {
      "phase": "number — execution phase (1 = first)",
      "label": "string — phase description (e.g., Enumerations, Pages, Components, Insert Options)",
      "tickets": ["string — ticket keys to build in this phase"]
    }
  ],

  "gaps": [
    {
      "ticketKey": "string",
      "summary": "string",
      "detectedType": "string",
      "reason": "string — explanation of why no skill covers this"
    }
  ]
}
```

## Field Reference

### project
| Field | Type | Description |
|-------|------|-------------|
| `key` | string | Jira project key (e.g., `DRXMC`) |
| `name` | string | Jira project display name |
| `analyzedAt` | string | ISO 8601 timestamp when analysis was run |
| `jiraUrl` | string | Base URL of the Jira instance + project path |

### figma
| Field | Type | Description |
|-------|------|-------------|
| `fileUrl` | string \| null | Primary Figma file URL discovered across tickets |
| `nodeIds` | string[] | All unique Figma node IDs referenced |
| `tokens` | object | Snapshot of extracted design tokens (colors, typography, spacing, radii). Development agent can refresh these. |

### tickets (all types)
| Field | Type | Description |
|-------|------|-------------|
| `key` | string | Jira ticket key |
| `summary` | string | Ticket title/summary |
| `type` | string | Classification: `component`, `page`, `enumeration`, or `other` |
| `status` | string | Current Jira workflow status |
| `buildStatus` | string | Development progress: `not-started`, `in-progress`, or `completed` |
| `url` | string | Full URL to the Jira ticket |

### fields (on components and pages)
| Field | Type | Description |
|-------|------|-------------|
| `id` | string | Unique identifier: `{ticketKey}_{machineName}` |
| `classification` | string | Where the field lives: `datasource`, `page-level`, or `rendering-parameter` |
| `sharedFieldId` | string \| null | If this field is identical to others, references a `sharedFields[].id` |

### sharedFields
Fields that appear identically across multiple tickets. The `recommendation` describes whether they should be extracted into a shared Sitecore base template (e.g., "Create a shared SEO base template with metadataTitle, metadataDescription, metadataKeywords").

### insertOptions
Captures which components are allowed in which placeholders (`containerInserts`) and which pages accept which child pages (`pageInserts`). This data is extracted from "Authoring Considerations" in Jira tickets and is applied **after** all components and pages are built.

### buildOrder
Phased execution order. Standard ordering:
1. **Enumerations** — no dependencies, build first
2. **Pages** — may depend on enumerations
3. **Components** — may depend on enumerations and pages
4. **Insert Options** — applied after components and pages exist

### gaps
Tickets that no skill can handle. Logged so users can track what still requires manual work or future skill development.

## Rules for Analysis Agents

1. **Always output valid JSON** conforming to this schema.
2. **Classify every feature ticket** — nothing should be silently skipped.
3. **Cross-reference fields** across all tickets to build the `sharedFields` array. Two fields are "shared" when they have the same `machineName`, `fieldType`, and `required` value.
4. **Follow mapping links** — when a field's `mapping` column contains a Jira URL, look up that ticket to resolve enumeration values or dependencies.
5. **Build the dependency graph** by tracking which tickets reference others via mapping links, insert options, or explicit blocking relationships.
6. **Compute build order** from the dependency graph using the standard phase ordering above. Within a phase, tickets with fewer dependencies should be built first.
7. **Extract Figma tokens** if any Figma URLs are found — use the `get_variable_defs` MCP tool and record both the URL and extracted tokens.
8. **Set all `buildStatus` fields to `not-started`** on initial analysis.
