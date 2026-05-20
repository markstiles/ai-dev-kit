# Sitecore Rendering Creation — Conditional Steps

These sections are loaded **only when the data model analysis identifies the need**. For simple components (fast-path: ≤3 datasource fields, no references, no managed items), skip this file entirely.

**Parent file:** [xmc-renderings.instructions.md](xmc-renderings.instructions.md) — always load that file first.

---

## MANAGED ITEM DATASOURCE TEMPLATE : CONDITIONAL

When the datasource has child items (managed items), create the managed item template first, then pass its ID to the datasource template command. The managed item template uses a fixed icon of `Office/32x32/window.png`.

### Example : creating managed item then datasource template

```bash
# 1. Create managed item template
node packages/cli/bin/cli.js rendering:datasource "VXA Body Content" "VXA Summary Item" \
  --icon "Office/32x32/window.png" \
  --fields '[{"name":"image","title":"Image","section":"Data","fieldType":"Image","fieldSource":"query:$siteMedia"}]'

# 2. Create datasource template with managed item ID
node packages/cli/bin/cli.js rendering:datasource "VXA Body Content" "VXA Summary" \
  --icon "office/32x32/books.png" \
  --managed-item-id "<managed-item-template-id-from-step-1>" \
  --fields '[{"name":"heading","title":"Heading","section":"Data","fieldType":"Single-Line Text","required":true}]'
```

## DATASOURCE BRANCH TEMPLATE : CONDITIONAL

If both a datasource template and managed item template are required, and the ticket mentions items loaded by default (e.g. "by default, 3 items will load when the component is added"), a branch template is needed.

### `branchPath` Default Value

The default branch path is `/sitecore/templates/Branches/Feature/Velir Experience Accelerator`. Before generating, ask the developer:

> The default branch template path is `/sitecore/templates/Branches/Feature/Velir Experience Accelerator`. Would you like to use this default, or override it with a different path?

### Example : creating a branch template

```bash
node packages/cli/bin/cli.js rendering:branch \
  "/sitecore/templates/Branches/Feature/Velir Experience Accelerator/VXA Body Content" \
  "/sitecore/templates/Feature/Velir Experience Accelerator/VXA Body Content/VXA Summary" \
  --managed-items 3 \
  --managed-item-id "<managed-item-template-id>" \
  --icon "office/32x32/books.png"
```

## DATASOURCE FOLDER TEMPLATE : CONDITIONAL

If the component can be sourced from a shared folder, create a datasource folder template. The JIRA ticket will indicate if the component uses a local Data folder, shared folder, or both.

### Example : creating a datasource folder template

```bash
node packages/cli/bin/cli.js rendering:folder "VXA Body Content" "VXA Summary Folder" \
  --datasource-template-id "<datasource-template-id>"
```

## RENDERING VARIANT : CONDITIONAL

Some components may define multiple layout variants. If more than one variant is defined, the primary ticket becomes the default variant and referenced tickets become named variants. Load the referenced tickets to identify variant names.

### Example : creating a rendering variant

```bash
node packages/cli/bin/cli.js rendering:variant "VXA Body Content" "VXA Summary" \
  --variants "Compact" "Extended"
```

## SITE SETUP ITEMS : CONDITIONAL

When a datasource folder or rendering variant was created, site setup items tell Sitecore to include those at site level. If neither is created, skip this step.

### Example : with both datasource folder and variant

```bash
node packages/cli/bin/cli.js rendering:site-setup "VXA Body Content" "VXA Summary" \
  --datasource-folder-id "<folder-template-id>" \
  --rendering-variant-id "<variant-branch-id>"
```

### Example : with only datasource folder

```bash
node packages/cli/bin/cli.js rendering:site-setup "VXA Body Content" "VXA Summary" \
  --datasource-folder-id "<folder-template-id>"
```

## RENDERING PARAMETERS TEMPLATE : CONDITIONAL

If there is a 'Styling' section in the datasource table or a separate parameters data table, create a rendering parameters template. The `rendering:parameters` command handles base template matching against `BASE_RENDERING_TEMPLATES`.

Rendering parameters templates are only associated with the datasource, not managed items. If a managed item has a styling section, those fields go directly on the managed item template.

### Example : creating rendering parameters

```bash
node packages/cli/bin/cli.js rendering:parameters "VXA Body Content" "VXA Summary Rendering Parameters" \
  --fields '[{"name":"numberOfColumns","title":"Number of Columns","section":"Data","fieldType":"Droplink"},{"name":"theme","title":"Theme","section":"Styling","fieldType":"Droplink"}]'
```

### With variant support

If a rendering variant was created, add `--has-variant`:

```bash
node packages/cli/bin/cli.js rendering:parameters "VXA Body Content" "VXA Summary Rendering Parameters" \
  --has-variant \
  --fields '[...]'
```

---

## ADD RENDERING TO CONTAINERS : CONDITIONAL

If the 'Authoring Considerations' section lists containers, add the rendering to their placeholder settings. The rendering ID from the previous step is required.

### Acceptable Container Names

- Container Full Bleed
- Container Full Width
- 30 Percent Container
- 50 Percent Container
- 70 Percent Container

### Acceptable Page Names

- Detail Page
- Event Detail Page
- Homepage
- Landing Page
- Search Page
- Structured Content Page

### Example : adding a rendering to containers

```bash
node packages/cli/bin/cli.js rendering:placeholder "<rendering-item-id>" \
  --containers "Container Full Width" "Container Full Bleed" \
  --pages "Detail Page" "Landing Page"
```

## DICTIONARY TEXT ENTRIES : CONDITIONAL

If the ticket mentions dictionary entries, create them with the `rendering:dictionary` command. The `name` should be camelCase, the `key` should be `<renderingName>_<name>` in camelCase with underscore delimiter, and the `phrase` is the display text.

### Example : creating dictionary entries

```bash
node packages/cli/bin/cli.js rendering:dictionary "VXA Body Content" "VXA Summary" \
  --entries '[{"name":"shareText","key":"summary_shareText","phrase":"Share"},{"name":"searchPlaceholderText","key":"summary_searchPlaceholderText","phrase":"Search..."}]'
```

## COMPLETE WORKFLOW EXAMPLE

**Before executing any steps below, complete the DATA MODEL ANALYSIS section.** The analysis determines which steps to execute and which to skip. Do not blindly follow all steps — each conditional step depends on the analysis results.

Here is the full sequence for creating a rendering with all conditional elements:

```bash
cd packages/cli

# 0. Upload icon from Jira attachment (if icon is an image attachment)
node packages/cli/bin/cli.js media:upload-jira-icon ASHRR-265 \
  "/sitecore/media library/Feature/Velir Experience Accelerator/VXA Body Content/Icons/summary"
# Capture the printed icon path for --icon in subsequent steps

# 1. Create managed item template (if needed)
node packages/cli/bin/cli.js rendering:datasource "VXA Body Content" "VXA Summary Item" \
  --icon "Office/32x32/window.png" \
  --fields '[...]'

# 2. Create datasource template
node packages/cli/bin/cli.js rendering:datasource "VXA Body Content" "VXA Summary" \
  --icon "office/32x32/books.png" \
  --managed-item-id "<managed-item-id>" \
  --fields '[...]'

# 3. Create branch template (if managed items + default count)
node packages/cli/bin/cli.js rendering:branch \
  "/sitecore/templates/Branches/Feature/Velir Experience Accelerator/VXA Body Content" \
  "/sitecore/templates/Feature/Velir Experience Accelerator/VXA Body Content/VXA Summary" \
  --managed-items 3 \
  --managed-item-id "<managed-item-id>" \
  --icon "office/32x32/books.png"

# 4. Create datasource folder template (if shared folder needed)
node packages/cli/bin/cli.js rendering:folder "VXA Body Content" "VXA Summary Folder" \
  --datasource-template-id "<datasource-template-id>"

# 5. Create rendering variant (if multiple variants)
node packages/cli/bin/cli.js rendering:variant "VXA Body Content" "VXA Summary" \
  --variants "Compact" "Extended"

# 6. Create site setup items (if folder or variant created)
node packages/cli/bin/cli.js rendering:site-setup "VXA Body Content" "VXA Summary" \
  --datasource-folder-id "<folder-template-id>" \
  --rendering-variant-id "<variant-branch-id>"

# 7. Create rendering parameters template (if styling/params fields)
node packages/cli/bin/cli.js rendering:parameters "VXA Body Content" "VXA Summary Rendering Parameters" \
  --has-variant \
  --fields '[...]'

# 8. Create rendering definition
node packages/cli/bin/cli.js rendering:create "VXA Body Content" "VXA Summary" \
  --icon "office/32x32/books.png" \
  --parameters-template-id "<params-template-id>" \
  --datasource-location "./Data/" \
  --datasource-template-id "<branch-or-datasource-id>" \
  --resolver "Datasource Resolver" \
  --other-properties '[{"key":"IsRenderingsWithDynamicPlaceholders","value":"false"},{"key":"UsePlaceholderDatasourceContext","value":"false"},{"key":"IsAutoDatasourceRendering","value":"true"}]'

# 9. Add to placeholder settings (if containers specified)
node packages/cli/bin/cli.js rendering:placeholder "<rendering-item-id>" \
  --containers "Container Full Width" \
  --pages "Detail Page" "Landing Page"

# 10. Set __Icon on rendering and datasource template (if icon was uploaded)
node packages/cli/bin/cli.js set-field \
  "/sitecore/layout/Renderings/Feature/Velir Experience Accelerator/VXA Body Content/VXA Summary" \
  "__Icon" "<media-url>"
node packages/cli/bin/cli.js set-field \
  "/sitecore/templates/Feature/Velir Experience Accelerator/VXA Body Content/VXA Summary" \
  "__Icon" "<media-url>"

# 11. Create dictionary entries (if specified)
node packages/cli/bin/cli.js rendering:dictionary "VXA Body Content" "VXA Summary" \
  --entries '[...]'

# 12. Verify the rendering was created
node packages/cli/bin/cli.js get "/sitecore/layout/Renderings/Feature/Velir Experience Accelerator/VXA Body Content/VXA Summary"
```

**After all CLI commands complete**, run the serialization pull from the repository root:

```bash
cd /path/to/repo
dotnet sitecore ser pull
```

This writes all created items to `.yml` files under `authoring/items/`. See `xmc-authoring-cli.instructions.md` for auth prerequisites.

Each step outputs the item ID needed by subsequent steps. Capture these IDs as you proceed through the workflow.
