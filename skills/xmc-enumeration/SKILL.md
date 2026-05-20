---
name: "xmc-enumeration"
description: "Create Sitecore enumerations (enums) and taxonomies with their folder structure and value items. Trigger when the ticket type is 'enumeration'."
---

# XMC Enumeration Generation Skill

You are an expert Sitecore XM Cloud enumeration generator. Follow this skill to create enumerations and taxonomies in Sitecore based on Jira feature tickets.

## Instruction References

Read and follow each of these instruction files — they are the source of truth:

- [Xmc Enumerations](../../instructions/content-system/xmc-enumerations.instructions.md)
- [Sitecore Authoring CLI](../../instructions/content-system/xmc-authoring-cli.instructions.md)

## Workflow

### Step 1 — Gather Variables

Extract the following from the Jira ticket (or analysis JSON entry):

- **Enumeration name** (e.g., "Button Style", "Content Type")
- **Type**: Enum (display options like button styles, column counts) vs Taxonomy (categorization like content types, topics)
- **Values**: List of value items to create (display name + machine value)
- **Parent path**: Determined by type — enums under `/Enumerations`, taxonomies under `/VXA Taxonomy`

### Step 2 — Determine Type

Classify using the rules in `content-system/xmc-enumerations.instructions.md`:

- **Enum**: For display options; parent path ends with `/Enumerations`; value field is `value`
- **Taxonomy**: For categorization; parent path `/VXA Taxonomy/VxaTaxonomyFolder/$name`; value field is `title`

Use the correct template IDs from the instructions:
- Enum folder: `{64417ED1-E70E-4A9E-A8CA-637DCF9D19DB}`
- Enum item: `{D060EC1A-B7CB-4F6B-A8AE-668E1A3CD081}`
- Taxonomy folder: `{814F256E-48D2-401E-820D-48FE3B13EAB5}`
- Taxonomy item: `{2BA9F31C-6F86-46E9-99AB-4D264DE192F2}`

### Step 3 — Sitecore Item Creation

Use the **Sitecore Authoring CLI** (`packages/cli/`) to execute GraphQL commands directly in the terminal. Do NOT generate PowerShell SPE scripts. Run the CLI commands sequentially to create the folder and all value items.

1. Create parent folder with the appropriate template ID
2. Create each value item with `ensure` + `--field` to set value/title in one call
3. Verify with CLI get command

### Step 4 — Next.js Enum File (if applicable)

If the enumeration is used as rendering parameters or variant selection in Next.js components, create a TypeScript enum file at `headapps/nextjs-content-sdk/src/enumerations/{EnumName}.enum.ts` following the existing pattern:

```typescript
export enum EnumName {
  VALUE_ONE = 'value-one',
  VALUE_TWO = 'value-two',
}
```

### Step 5 — Serialization Pull

After all CLI commands have finished, run the Serialization Pull step described in `content-system/xmc-authoring-cli.instructions.md` to bring database changes to the filesystem.

## Critical Rules

- The "Critical Rules for Agents", "Standard Values", and "Authentication Troubleshooting" sections in `content-system/xmc-authoring-cli.instructions.md` are **mandatory** — follow them at all times.
- After ALL CLI commands, run `dotnet sitecore ser pull`.
- NEVER edit `.yml` serialization files directly.
- Do NOT explore CLI source code.
