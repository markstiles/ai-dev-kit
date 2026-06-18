---
name: jira-ticket-developer
description: "Use when: developing Sitecore items and Next.js code from a Jira ticket. Handles ticket lookup, classification, variable gathering, Figma detection, and dispatches to xmc-component/xmc-page/xmc-enumeration skills for Sitecore item creation and to figma-developer for visual implementation. Trigger when the development agent hands off one or more Jira ticket keys."
---

# Jira Ticket Developer

Coordinates the full development lifecycle for a single Jira ticket. Retrieves ticket details, classifies the ticket type, gathers all variables, detects external dependencies (Figma, Confluence), and dispatches to the appropriate skills for execution.

Read [vxa-core-rules.md](../../instructions/global/vxa-core-rules.md) for critical VXA coding rules that apply to all component output.

---

## Instruction References

Read and follow these instruction files — they are the source of truth. **Skip any file already loaded by the calling agent** (e.g., the Development agent loads Jira, Project Context, Next.js Guidelines, and Tailwind before dispatching here — do not re-read them).

- [Jira](../../instructions/tools/jira.instructions.md) — interpreting Jira feature tickets and data tables
- [Solution Context](../../instructions/global/solution-context.instructions.md) — tech stack, file locations, coding standards
- [Next.js Guidelines](../../instructions/component-files/nextjs-guidelines.instructions.md) — component file structure, import rules, styling
- [Tailwind](../../instructions/design/tailwind.instructions.md) — Tailwind CSS conventions and VXA design tokens

---

## Developer Config

Before starting work, check for a local developer config file at `.solution/developer-config.json`. This file is git-ignored and specific to each developer's environment. If it exists, read it and honor its settings throughout the session.

```bash
cat .solution/developer-config.json 2>/dev/null || echo "{}"
```

Key settings:

| Setting | Default | Effect |
|---------|---------|--------|
| `skipSitecoreItems` | `false` | When `true`, skip the `xmc-component` dispatch entirely. Proceed directly to `figma-developer` for visual implementation. No Sitecore CLI commands are run. |
| `enableTiming` | `false` | When `true`, emit build timing entries to `memories/session/build-timing.jsonl` for performance analysis. See **Build Timing** section above. |

If `.solution/developer-config.json` does not exist, treat all settings as their defaults. Do not ask the user about these settings — they are configured once in the file and not discussed at runtime.

To create the file, a developer can run:
```bash
echo '{ "skipSitecoreItems": true, "enableTiming": true }' > .solution/developer-config.json
```

---

## Skills Dispatched

Based on ticket classification and content, this skill routes to:

| Skill | Trigger |
|---|---|
| [xmc-component](../xmc-component/SKILL.md) | Ticket classified as `component` — Sitecore renderings, datasource templates, Next.js component files |
| [xmc-page](../xmc-page/SKILL.md) | Ticket classified as `page` — page templates, placeholder settings, branch templates |
| [xmc-enumeration](../xmc-enumeration/SKILL.md) | Ticket classified as `enumeration` — enum/taxonomy folders and value items |
| [figma-developer](../figma-developer/SKILL.md) | Ticket contains a Figma URL — visual implementation from Figma design (returns visual code only; `xmc-component` handles file generation) |

**BLOCKING REQUIREMENT**: Before doing any development work, you MUST read the skill file matching the task. Do not proceed without loading the skill.

For component tickets that include a Figma URL, load both `xmc-component` (for Sitecore authoring items) AND `figma-developer` (for the visual implementation from Figma).

---

## Workflow

### Step 1 — Look Up Ticket

1. Read `atlassianCloudId` from `.solution/developer-config.json` (written by Preflight). If the field is missing or null, call `getAccessibleAtlassianResources` once and use the result.
2. Use the Jira MCP `getJiraIssue` tool with the cached `cloudId` to retrieve the full ticket.
3. Parse the description for data tables, fields, variants, containers, and mapping links.

### Step 2 — Classify Ticket Type

Analyze the ticket content to determine its type:

| Classification | Indicators |
|---|---|
| **component** | Has a data table with component fields; mentions "rendering", "component", "module" |
| **page** | Has a data table with page-level fields (metadata, navigation, taxonomy); mentions "page type", "page template" |
| **enumeration** | Defines a list of values for a dropdown, droplink, or multi-select; mentions "enum", "taxonomy" |
| **other** | Does not match above — notify user of the gap and ask for guidance |

### Step 3 — Gather Variables

Extract from the ticket:

| Ticket section | What to pull |
|---|---|
| Data table (Fields column) | Sitecore field names → map to field types |
| Data table (Required column) | Whether to show NoDataFallback or just hide when empty |
| Authoring Considerations | Variant names, rendering params, color scheme options, containers, icon |
| Figma URL | Node to implement — will trigger `figma-developer` skill |
| Acceptance Criteria | Accessibility, responsive, and behavior requirements |
| Mapping links | Related tickets for enumeration values or additional context |

Read `instructions/tools/jira.instructions.md` for the full field type mapping table.

Follow any mapping links to related tickets to resolve enumeration values or additional context.

#### Icon Retrieval

When the "Authoring Considerations" section references an icon (e.g., "will be represented by this icon"), the icon image is a Jira file attachment — **not** the `blob:` URL embedded in the description. Use the `media:upload-jira-icon` CLI command to find and upload the icon in a single step. See the **"Icon Retrieval & Upload"** section in `content-system/xmc-renderings.instructions.md` for the full workflow.

### Step 4 — Detect External Dependencies

#### Design-System Staleness (non-blocking)

If the ticket touches a base component (e.g., Button, Input, Card, Badge, Dialog, Select, etc. — anything under `headapps/nextjs-content-sdk/src/components/ui/`), run:

```bash
node "$HOME/.claude/cli/bin/cli.js" design-system:state check --max-age 7d
```

If it exits non-zero, surface a one-line **warning** to the user:

> ⚠️ Design system state is stale or missing (`node "$HOME/.claude/cli/bin/cli.js" design-system:state check` failed). Consider invoking the `init-design-system` skill to re-sync before continuing. Proceeding anyway.

Do NOT block. Continue with the ticket.

#### Figma URL

If the ticket contains a Figma URL:

1. Verify the Figma MCP server is responding (if not, notify the user and assist with getting it connected before continuing)
2. Hand off the Figma URL and gathered ticket context to the [figma-developer](../figma-developer/SKILL.md) skill
3. The figma-developer will return implemented visual code for integration

#### Confluence Links

If the ticket references Confluence pages:

1. Use the Confluence MCP tools to retrieve the linked page content
2. Extract additional requirements, content specs, or wireframes
3. Merge the gathered context with the ticket variables

### Step 5 — Execute Skill

If `skipSitecoreItems` is `true` in the developer config:
- **Skip** the `xmc-component`, `xmc-page`, and `xmc-enumeration` skill dispatches
- Proceed directly to Step 6 (Figma integration) if a Figma URL is present
- If there is no Figma URL, notify the user: "Sitecore items skipped per developer config. No Figma URL detected — nothing to build for this ticket."

Otherwise:
1. **Read the matching skill file** based on the classification (xmc-component, xmc-page, or xmc-enumeration)
2. **Load instruction files in phases** — do NOT front-load every instruction file. The xmc-component skill defines two loading phases:

   **Phase 1 (Steps 1–3: Sitecore items):** renderings (core), CLI (core), VXA core rules
   **Phase 2 (Step 4: Next.js files):** props, mock, variant, story, main-component — load only when starting file creation

   Additionally, load conditional files only when the data model requires them:

   | Complexity | Additional files |
   |---|---|
   | **With managed items** | + renderings-conditional, CLI commands |
   | **With shared folders** | + renderings-conditional |
   | **With rendering parameters** | + renderings-conditional |
   | **With containers** | + renderings-conditional |
   | **With GraphQL** | + CLI commands (for constant lookups) |
   | **With hooks/dictionary/utilities** | + those files, only when the ticket explicitly requires them |

3. Hand off the gathered variables to the skill workflow
4. Follow the skill instructions completely

### Step 6 — Integrate Figma Output (if applicable)

If `figma-developer` returned visual code in Step 4:

1. Merge the Figma-derived visual implementation with the Sitecore item structure from Step 5
2. Ensure props, mocks, and stories align between the Sitecore data model and the visual design
3. Run the Final Checklist from [vxa-core-rules.md](../../instructions/global/vxa-core-rules.md)

---

## Handling Gaps

When a ticket type is `other` (no matching skill):

1. Inform the user: "This ticket ({key}: {summary}) is classified as '{detectedType}' and doesn't have a matching development skill."
2. List what would be needed to support it
3. Ask if the user wants to proceed manually with guidance, or skip it
