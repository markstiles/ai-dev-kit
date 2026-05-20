# Enumerations

Sitecore Enumerations (Enums) and Taxonomies are created using the **Sitecore Authoring CLI** (`packages/cli/`). Do NOT generate PowerShell SPE scripts. Instead, run CLI commands sequentially in the terminal.

Refer to `xmc-authoring-cli.instructions.md` for the full CLI reference and authentication details.

## Required Procedure (Instruction-First)

When generating enumeration items, follow this sequence in order:

1. Read this instruction file first and treat it as the source of truth.
2. Retrieve ticket details from Jira (summary, values, and any path exceptions).
3. Determine whether the ticket is an **enum** or **taxonomy** based on the ticket summary/content.
4. Execute the CLI commands using the rules in this file.

Jira feature tickets contain the requirements for enumerations, such as taxonomy or display options, that need to be created in the CMS. You can extract the parent path, folder name, and values from the tickets. The ticket number should be provided by the user. If one is not provided, request it.

## Enum vs Taxonomy

| Property | Enum | Taxonomy |
|---|---|---|
| Folder template ID | `{64417ED1-E70E-4A9E-A8CA-637DCF9D19DB}` | `{814F256E-48D2-401E-820D-48FE3B13EAB5}` |
| Item template ID | `{D060EC1A-B7CB-4F6B-A8AE-668E1A3CD081}` | `{2BA9F31C-6F86-46E9-99AB-4D264DE192F2}` |
| Value field name | `value` | `title` |
| Default parent path | `/sitecore/templates/Branches/Feature/Velir Experience Accelerator/VXA Site Collection Settings/vxaSiteCollectionSettings/Settings/Enumerations` | `/sitecore/templates/Branches/Feature/Velir Experience Accelerator/VXA Taxonomy/VxaTaxonomyFolder/$name` |
| Jira prefix | `ENUM:` | `TAX:` |

## CLI Workflow

### Step 1: Create the parent folder

Use `ensure` with the appropriate folder template ID to create the grouping folder if it doesn't exist.

**For Enums:**

```bash
node packages/cli/bin/cli.js ensure \
  "/sitecore/templates/Branches/Feature/Velir Experience Accelerator/VXA Site Collection Settings/vxaSiteCollectionSettings/Settings/Enumerations" \
  "Number of Columns" \
  "{64417ED1-E70E-4A9E-A8CA-637DCF9D19DB}" \
  --api-key C9697649EEE0489CB83CAF97128E9167
```

**For Taxonomies:**

```bash
node packages/cli/bin/cli.js ensure \
  "/sitecore/templates/Branches/Feature/Velir Experience Accelerator/VXA Taxonomy/VxaTaxonomyFolder/\$name" \
  "Content Type" \
  "{814F256E-48D2-401E-820D-48FE3B13EAB5}" \
  --api-key C9697649EEE0489CB83CAF97128E9167
```

### Step 2: Create each value item

For each value in the enumeration, use `ensure` with the item template ID and `--field` to set the value/title field in a single call.

**For Enums:**

```bash
node packages/cli/bin/cli.js ensure \
  "/sitecore/templates/Branches/Feature/Velir Experience Accelerator/VXA Site Collection Settings/vxaSiteCollectionSettings/Settings/Enumerations/Number of Columns" \
  "2" \
  "{D060EC1A-B7CB-4F6B-A8AE-668E1A3CD081}" \
  --field "value=2" \
  --api-key C9697649EEE0489CB83CAF97128E9167

node packages/cli/bin/cli.js ensure \
  "/sitecore/templates/Branches/Feature/Velir Experience Accelerator/VXA Site Collection Settings/vxaSiteCollectionSettings/Settings/Enumerations/Number of Columns" \
  "3" \
  "{D060EC1A-B7CB-4F6B-A8AE-668E1A3CD081}" \
  --field "value=3" \
  --api-key C9697649EEE0489CB83CAF97128E9167

node packages/cli/bin/cli.js ensure \
  "/sitecore/templates/Branches/Feature/Velir Experience Accelerator/VXA Site Collection Settings/vxaSiteCollectionSettings/Settings/Enumerations/Number of Columns" \
  "4" \
  "{D060EC1A-B7CB-4F6B-A8AE-668E1A3CD081}" \
  --field "value=4" \
  --api-key C9697649EEE0489CB83CAF97128E9167
```

**For Taxonomies:**

```bash
node packages/cli/bin/cli.js ensure \
  "/sitecore/templates/Branches/Feature/Velir Experience Accelerator/VXA Taxonomy/VxaTaxonomyFolder/\$name/Content Type" \
  "Award" \
  "{2BA9F31C-6F86-46E9-99AB-4D264DE192F2}" \
  --field "title=Award" \
  --api-key C9697649EEE0489CB83CAF97128E9167

node packages/cli/bin/cli.js ensure \
  "/sitecore/templates/Branches/Feature/Velir Experience Accelerator/VXA Taxonomy/VxaTaxonomyFolder/\$name/Content Type" \
  "Patient Education" \
  "{2BA9F31C-6F86-46E9-99AB-4D264DE192F2}" \
  --field "title=Patient Education" \
  --api-key C9697649EEE0489CB83CAF97128E9167

# Repeat for each additional value...
```

### Step 3: Verify

```bash
# Check the folder was created and contains the expected children
node packages/cli/bin/cli.js get \
  "/sitecore/templates/Branches/Feature/Velir Experience Accelerator/VXA Site Collection Settings/vxaSiteCollectionSettings/Settings/Enumerations/Number of Columns" \
  --api-key C9697649EEE0489CB83CAF97128E9167
```

---

## Key Constants Reference

| Constant | Value | Description |
|---|---|---|
| Enum Folder | `{64417ED1-E70E-4A9E-A8CA-637DCF9D19DB}` | Template for enum grouping folders |
| Enum Item | `{D060EC1A-B7CB-4F6B-A8AE-668E1A3CD081}` | Template for individual enum values |
| Taxonomy Folder | `{814F256E-48D2-401E-820D-48FE3B13EAB5}` | Template for taxonomy grouping folders |
| Taxonomy Item | `{2BA9F31C-6F86-46E9-99AB-4D264DE192F2}` | Template for individual taxonomy values |

## Path Overrides

The default parent paths listed above should always be used unless another path is explicitly specified in the Jira ticket. If a different path is specified, use that path instead.
