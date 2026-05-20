# Sitecore Authoring CLI — Extended Rendering Commands

**Load only when** the data model analysis identifies managed items, shared folders, rendering variants, rendering parameters, containers, placeholder assignments, or dictionary entries. For simple components (datasource fields only, no managed items), this file is not needed.

**Parent file:** [xmc-authoring-cli-commands.instructions.md](xmc-authoring-cli-commands.instructions.md) — always load that file first.

---

## Extended Rendering Commands

### `rendering:branch` — Create a branch template

Creates a branch template for components with managed items that should pre-populate when the component is added to a page.

```bash
node packages/cli/bin/cli.js rendering:branch <branchParentPath> <datasourceTemplatePath> [options]
```

| Argument | Description |
|---|---|
| `<branchParentPath>` | Parent folder for the branch, e.g. `/sitecore/templates/Branches/Feature/Velir Experience Accelerator/VXA Body Content` |
| `<datasourceTemplatePath>` | Full path to the datasource template, e.g. `/sitecore/templates/Feature/Velir Experience Accelerator/VXA Body Content/VXA Summary` |

| Option | Description |
|---|---|
| `--managed-items <count>` | Number of managed item children to pre-create in the branch |
| `--managed-item-id <id>` | GUID of the managed item template |
| `--icon <path>` | Icon path |

**Output:** Prints the branch template ID — use this as `<datasourceTemplateId>` in `rendering:create` when a branch was created.

### `rendering:folder` — Create a datasource folder template

Creates the shared datasource folder template. Only needed when the ticket indicates the component can source data from a site-level shared folder.

```bash
node packages/cli/bin/cli.js rendering:folder <renderingGroup> <folderName> [options]
```

| Option | Description |
|---|---|
| `--datasource-template-id <id>` | GUID of the datasource template |

**Output:** Prints the folder template ID — capture this for `rendering:site-setup --datasource-folder-id`.

### `rendering:variant` — Create rendering variants

Creates the headless variants item and one variant definition item per named variant. Only needed when the component has multiple named layout variants.

```bash
node packages/cli/bin/cli.js rendering:variant <renderingGroup> <renderingName> [options]
```

| Option | Description |
|---|---|
| `--variants <names...>` | One or more variant names, space-separated (e.g. `"Compact" "Extended"`) |

**Output:** Prints the variant branch ID — capture this for `rendering:site-setup --rendering-variant-id`.

### `rendering:site-setup` — Create site setup items

Creates the site-level Add Items that wire a datasource folder and/or rendering variant into each site at creation time. Skip entirely if no folder or variant was created.

```bash
node packages/cli/bin/cli.js rendering:site-setup <renderingGroup> <renderingName> [options]
```

| Option | Description |
|---|---|
| `--datasource-folder-id <id>` | GUID of the datasource folder template (omit when no shared folder) |
| `--rendering-variant-id <id>` | GUID of the variant branch (omit when no variants) |

### `rendering:parameters` — Create a rendering parameters template

Creates the rendering parameters template for components that expose styling or configuration fields in the Pages editor. Handles base template matching automatically against `BASE_RENDERING_TEMPLATES`.

```bash
node packages/cli/bin/cli.js rendering:parameters <renderingGroup> <parametersName> [options]
```

| Option | Description |
|---|---|
| `--fields <json>` | JSON array of field definitions |
| `--has-variant` | Include this flag when a rendering variant was created for this component |

**Output:** Prints the parameters template ID — capture this for `rendering:create --parameters-template-id`.

### `rendering:placeholder` — Add rendering to placeholder settings

Registers the rendering in the allowed renderings list for the specified containers and/or pages. Requires the rendering item ID (not the template ID) from `rendering:create`.

```bash
node packages/cli/bin/cli.js rendering:placeholder <renderingItemId> [options]
```

| Option | Description |
|---|---|
| `--containers <names...>` | Container names, space-separated (see acceptable names in `xmc-renderings.instructions.md`) |
| `--pages <names...>` | Page names, space-separated (see acceptable names in `xmc-renderings.instructions.md`) |

### `rendering:dictionary` — Create dictionary entries

Creates dictionary entry items scoped to this rendering in the site's dictionary branch. Use for any UI labels, aria strings, or translatable text the component needs.

```bash
node packages/cli/bin/cli.js rendering:dictionary <renderingGroup> <renderingName> [options]
```

| Option | Description |
|---|---|
| `--entries <json>` | JSON array of `{name, key, phrase}` objects |

**Entry format:**
```json
[
  { "name": "readMoreLabel", "key": "summary_readMoreLabel", "phrase": "Read More" },
  { "name": "closeLabel", "key": "summary_closeLabel", "phrase": "Close" }
]
```
- `name`: camelCase item name
- `key`: `<renderingName>_<name>` in camelCase with underscore delimiter
- `phrase`: default display text

---

## Extended Constants

### `BASE_RENDERING_TEMPLATES`

Maps VXA base rendering parameter template GUIDs to the fields they provide. Used to auto-detect which base templates to inherit on **rendering parameters templates**.

| GUID | Fields |
|---|---|
| `{E9695468-93C1-42B9-B0A3-4456668E2F66}` | buttonStyle (Droplist) |
| `{8CBFDD13-DF7C-4245-B85B-05E6E20953FB}` | numberOfColumns (Droplist) |
| `{750BD1D9-6045-40DF-B23B-9C48DAFA2F50}` | subTheme (Droplist) |
| `{7C4AEB10-702A-4199-9632-45A52D2225F7}` | marginTop (Droplist), marginBottom (Droplist), gap (Droplist) |
| `{915D7791-3773-46AF-AEF8-3267E622A430}` | inset (Checkbox) |
| `{6A82EF8A-750F-40E1-BC1E-81A6B96A412C}` | textOrientation (Droplist) |
