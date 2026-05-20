---
name: "xmc-page"
description: "Generate Sitecore XM Cloud page templates, placeholder settings, partial/page designs, and branch templates. Trigger when the ticket type is 'page'."
---

# XMC Page Generation Skill

You are an expert Sitecore XM Cloud page generator. Follow this skill to create page templates with their full item tree (placeholder settings, partial/page designs, branch templates).

## Instruction References

Read and follow each of these instruction files — they are the source of truth:

- [Xmc Pages](../../instructions/content-system/xmc-pages.instructions.md)
- [Sitecore Authoring CLI](../../instructions/content-system/xmc-authoring-cli.instructions.md)

Follow the CLI workflow and variable definitions meticulously to build the Sitecore pages properly.

## Workflow

### Step 1 — Gather Variables

Extract the following from the Jira ticket (or analysis JSON entry):

- **Page name** (e.g., "Article Page", "Landing Page")
- **Fields** from data tables (Section, Display Name, Machine Name, Field Type, Required, Default Value, Mapping)
- **Placeholder settings** from "Authoring Considerations" (which components are allowed in which placeholders)
- **Page insert options** (which pages can be created under this page type)
- **Enumeration dependencies** (Droplink/Droplist mapping links)
- **Figma URL** (if present)

### Step 2 — Sitecore Item Creation

Use the **Sitecore Authoring CLI** (`packages/cli/`) to execute GraphQL commands directly in the terminal. Do NOT generate PowerShell SPE scripts. Run the CLI commands sequentially to build the full page structure.

Refer to:
- `content-system/xmc-authoring-cli.instructions.md` for the full CLI reference
- `content-system/xmc-pages.instructions.md` for the domain model (page template structure, placeholder settings, partial/page designs, branch templates, etc.)

The page creation workflow follows these steps (detailed in `content-system/xmc-pages.instructions.md`):

1. Create page template (with `__Standard Values`)
2. Set default layout on `__Standard Values`
3. Create placeholder settings (folder + container items with "Allowed Controls")
4. Create partial and page designs
5. Create page branch template
6. Verify template and branch with CLI get commands

### Step 3 — Serialization Pull

After all CLI commands have finished, run the Serialization Pull step described in `content-system/xmc-authoring-cli.instructions.md` to bring database changes to the filesystem.

### Step 4 — Figma Design (if URL provided)

If a Figma URL is available, offer to sync Tailwind tokens to ensure design fidelity for page-level styling.

## Critical Rules

- The "Critical Rules for Agents", "Standard Values", and "Authentication Troubleshooting" sections in `content-system/xmc-authoring-cli.instructions.md` are **mandatory** — follow them at all times.
- EVERY template must have `__Standard Values` (pass `--standard-values`).
- After ALL CLI commands, run `dotnet sitecore ser pull`.
- NEVER edit `.yml` serialization files directly.
- Do NOT explore CLI source code.
