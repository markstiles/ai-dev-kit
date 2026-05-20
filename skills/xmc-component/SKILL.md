---
name: "xmc-component"
description: "Generate React/Next.js components with Sitecore XM Cloud renderings, datasource templates, and related files (props, mocks, variants, storybooks). Trigger when the ticket type is 'component'."
---

# XMC Component Generation Skill

You are an expert Next.js and Sitecore XM Cloud component generator. Follow this skill to produce high-quality components with their full Sitecore item tree.

## Instruction References

Read and follow each of these instruction files — they are the source of truth for every aspect of component generation. **Skip any file already loaded by an upstream skill** (e.g., `jira-ticket-developer` loads Jira, Project Context, Next.js Guidelines, and Tailwind — do not re-read them. The Development agent loads Tailwind — do not re-read it either).

**Load immediately** (Steps 1–3: variable gathering, data model analysis, Sitecore item creation):
- [VXA Core Rules](../../instructions/global/vxa-core-rules.md) — typography, color scheme, field rendering, import rules
- [Xmc Renderings](../../instructions/content-system/xmc-renderings.instructions.md) — core sections (naming, icon, data model analysis, datasource template, rendering definition)
- [Sitecore Authoring CLI](../../instructions/content-system/xmc-authoring-cli.instructions.md) — auth, rules, serialization

**Defer until Step 4** (Next.js component file generation — load only when starting file creation):
- [Nextjs File Props](../../instructions/component-files/nextjs-file-props.instructions.md)
- [Nextjs File Mock](../../instructions/component-files/nextjs-file-mock.instructions.md) — core Layout Service patterns only
- [Nextjs File Main Component](../../instructions/component-files/nextjs-file-main-component.instructions.md)
- [Nextjs File Variant](../../instructions/component-files/nextjs-file-variant.instructions.md) — core Layout Service patterns only
- [Nextjs File Story](../../instructions/component-files/nextjs-file-story.instructions.md)

**Load only when needed** (based on data model analysis and ticket requirements):

*Sitecore item creation:*
- [Xmc Renderings Conditional](../../instructions/content-system/xmc-renderings-conditional.instructions.md) — managed items, branch templates, folder templates, variants, site setup, rendering parameters, containers, dictionary, workflow example. **Load only when** the data model analysis identifies managed items, shared folders, rendering variants, rendering parameters, container assignments, or dictionary entries.
- [Sitecore Authoring CLI Commands](../../instructions/content-system/xmc-authoring-cli-commands.instructions.md) — core CLI command reference (rendering:datasource, rendering:create, item/template/media commands, constants). **Load only when** you need to look up command syntax, flags, or constant values.
- [Sitecore Authoring CLI Commands Extended](../../instructions/content-system/xmc-authoring-cli-commands-extended.instructions.md) — extended rendering commands (branch, folder, variant, site-setup, parameters, placeholder, dictionary, BASE_RENDERING_TEMPLATES). **Load only when** the data model has managed items, shared folders, variants, rendering parameters, containers, or dictionary entries.

*Next.js file generation (conditional):*
- [Nextjs File Variant GraphQL](../../instructions/component-files/nextjs-file-variant-graphql.instructions.md) — **Load only when** the component uses a GraphQL data model (resolver is empty)
- [Nextjs File Variant Advanced](../../instructions/component-files/nextjs-file-variant-advanced.instructions.md) — **Load only when** the component has managed items, link-wrapped fields, or dynamic/external data
- [Nextjs File Mock GraphQL](../../instructions/component-files/nextjs-file-mock-graphql.instructions.md) — **Load only when** the component uses GraphQL, or has link lists, video fields, or enumeration color schemes
- [Nextjs File Dictionary](../../instructions/component-files/nextjs-file-dictionary.instructions.md) — only if ticket specifies dictionary items
- [Nextjs File Hooks](../../instructions/component-files/nextjs-file-hooks.instructions.md) — only if component requires custom hooks
- [Nextjs File Utilities](../../instructions/component-files/nextjs-file-utilities.instructions.md) — only if component requires utility functions

**Already loaded upstream** (do NOT re-read):
- [Tailwind Guidelines](../../instructions/design/tailwind.instructions.md) — loaded by Development agent and jira-ticket-developer

These instruction files contain everything you need. Do NOT search for additional context in repo memory, CLI source code, existing component files, `.env` files, or serialization config (`module.json`). If the instructions don't cover a scenario, ask the user rather than exploring the codebase.

### Fast-Path Loading (Simple Components)

After completing the Data Model Analysis in Step 2, if ALL of the following are true:
- Fast-path data model result (≤3 fields, no references, no managed items)
- No rendering parameters or color scheme
- No managed items or containers
- No rendering variants
- No dictionary entries
- No GraphQL

Then the **only** files needed beyond the immediate loads are the 5 core Next.js file instructions (props, mock core, variant core, main-component, story). Skip ALL conditional files — they will not be needed.

## Workflow

### Step 1 — Gather Variables

Extract the following from the Jira ticket (or analysis JSON entry):

- **Component name** (e.g., "Summary", "Hero Banner")
- **Fields** from data tables (Name, Machine Name, Field Type, Required, Default Value, Mapping)
- **Variants** from "Authoring Considerations" or Figma
- **Containers** / placeholder settings the component should be added to
- **Enumeration dependencies** (Droplink/Droplist mapping links)
- **Icon** from "Authoring Considerations"
- **Figma URL** (if present)

### Step 2 — Data Model Analysis (MANDATORY)

**Before running any CLI commands**, you MUST complete the **DATA MODEL ANALYSIS** section in `content-system/xmc-renderings.instructions.md`. This analysis:

1. Classifies each field as datasource vs page-level
2. Identifies reference fields requiring GraphQL
3. Determines the correct rendering contents resolver
4. Decides whether a datasource template is needed

Do NOT skip this step — it prevents creating unnecessary datasource templates and ensures GraphQL queries are generated when needed.

### Step 3 — Sitecore Item Creation

Use the **Sitecore Authoring CLI** (`packages/cli/`) to execute GraphQL commands directly in the terminal. Do NOT generate PowerShell SPE scripts. Run the CLI commands sequentially to build the item tree.

Refer to:
- `content-system/xmc-authoring-cli.instructions.md` for the full CLI reference
- `content-system/xmc-renderings.instructions.md` for the domain model (naming conventions, template structures, resolver selection, etc.)

### Step 4 — Next.js Component Files

**Pre-existing folder check:** Before creating files, check if the component folder already exists and contains files. If files are present from a prior interrupted build, identify which files are already complete and skip them — only create the missing files. This allows the workflow to resume after a failure or interruption.

Create the component files in the order specified by `component-files/nextjs-guidelines.instructions.md`:

1. Dictionary file (if needed)
2. Props file (`.props.ts`) — ALWAYS
3. Mock file (`.mock.ts`) — ALWAYS
4. Managed item files (if needed)
5. Sub-component files (if needed)
6. Variant files (`.tsx`) — at least Default variant ALWAYS
7. Hooks (if needed)
8. Utilities (if needed)
9. Main component (`.tsx`) — ALWAYS
10. Story files (`.stories.tsx`) — ALWAYS

### Step 5 — Serialization Pull

After all CLI commands have finished, run the Serialization Pull step described in `content-system/xmc-authoring-cli.instructions.md` to bring database changes to the filesystem.

### Step 6 — Figma Design (if URL provided)

If a Figma URL is available for this component, offer to:
1. Sync Tailwind tokens via the figma-extract-tokens skill
2. Implement the visual design via the figma-implement-design skill

## Critical Rules (component-specific)

These rules are specific to component generation and supplement the general rules in `Development.agent.md`.

- The "Critical Rules for Agents", "Standard Values", and "Authentication Troubleshooting" sections in `content-system/xmc-authoring-cli.instructions.md` are **mandatory** — follow them at all times.
- EVERY template must have `__Standard Values` (pass `--standard-values`).
- After ALL CLI commands, run `dotnet sitecore ser pull`.
- NEVER edit `.yml` serialization files directly.
- Do NOT explore CLI source code.
