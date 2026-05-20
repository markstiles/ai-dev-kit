# Sitecore Authoring CLI — Command Reference & Constants

Full command reference and well-known IDs for the Sitecore Authoring CLI. Load this file when you need to look up command syntax, flags, or constants.

**Parent file:** [xmc-authoring-cli.instructions.md](xmc-authoring-cli.instructions.md) — always load that file first for auth, rules, and serialization.

---

## CLI Commands

All commands are invoked via:

```bash
node packages/cli/bin/cli.js <command> [arguments] [options]
```

### Common Options (all commands)

| Option | Default | Description |
|---|---|---|
| `--cm <url>` | `https://xmcloudcm.localhost` | CM host URL |
| `--api-key <key>` | (none) | API key for local container auth |
| `--token <token>` | (none) | Bearer access token for cloud auth |
| `--database <db>` | `master` | Target database |

---

### Item Commands

#### `get` — Read an item by path

Retrieves and displays an item's metadata and fields.

```bash
node packages/cli/bin/cli.js get <itemPath> [options]
```

#### `ensure` — Create an item if it doesn't exist

Idempotent create-or-get. If the item already exists at `<parentPath>/<name>`, it is returned without modification (unless `--field` is provided). If it doesn't exist, it is created using `<templateId>`.

```bash
node packages/cli/bin/cli.js ensure <parentPath> <name> <templateId> [options]
```

| Option | Description |
|---|---|
| `--field <pairs...>` | One or more `name=value` pairs to set on the item after ensuring it exists |

#### `set-field` — Update a field on an existing item

```bash
node packages/cli/bin/cli.js set-field <itemPath> <fieldName> [fieldValue] [options]
```

| Option | Description |
|---|---|
| `--stdin` | Read field value from stdin instead of the `fieldValue` argument — use this whenever the value contains XML, quotes, or braces to avoid shell quoting issues |

**Prefer `--stdin` for XML fields** (`__Renderings`, Rich Text, etc.) — pipe the value in PowerShell with a here-string:

```powershell
@"
<r xmlns:p="p" xmlns:s="s" p:p="1">...</r>
"@ | node packages/cli/bin/cli.js set-field "/sitecore/content/..." "__Renderings" --stdin
```

#### `delete` — Delete a Sitecore item by path

```bash
node packages/cli/bin/cli.js delete <itemPath> [options]
```

| Option | Description |
|---|---|
| `--permanently` | Permanently delete instead of recycling (default: recycle) |

#### `delete-version` — Delete a specific version of a Sitecore item

```bash
node packages/cli/bin/cli.js delete-version <itemPath> <version> [options]
```

| Option | Description |
|---|---|
| `--language <lang>` | Language version to delete (default: `en`) |

---

### Template Commands

#### `template:get` — Read a template's sections and fields

Retrieves the full template definition including all sections and their own fields.

```bash
node packages/cli/bin/cli.js template:get <templatePath> [options]
```

The template path can be in full Sitecore format (`/sitecore/templates/Feature/...`) or fullName format (`Feature/...`).

#### `template:ensure` — Create or update a template with sections and fields

This is the **preferred** way to create datasource, page, and base templates. Creates a full template with all its sections and fields in a single call. Idempotent — if the template already exists, it is returned (or updated if `--sections` provided).

```bash
node packages/cli/bin/cli.js template:ensure <parentPath> <name> [options]
```

| Option | Description |
|---|---|
| `--sections <json>` | JSON string defining sections and their fields |
| `--icon <path>` | Template icon (Sitecore system icon or media library path) |
| `--base-template <ids...>` | One or more base template GUIDs to inherit from |
| `--standard-values` | Create __Standard Values item on the template — **always include this flag** |

**Sections JSON format:**

```json
[
  {
    "name": "Data",
    "fields": [
      { "name": "title", "title": "Title", "type": "Single-Line Text" },
      { "name": "description", "title": "Description", "type": "Rich Text" },
      { "name": "image", "title": "Image", "type": "Image", "source": "query:$siteMedia" }
    ]
  },
  {
    "name": "Links",
    "fields": [
      { "name": "link", "title": "Link", "type": "General Link" }
    ]
  }
]
```

**Available field properties in the sections JSON:**

| Property | Description |
|---|---|
| `name` | Field item name (camelCase) |
| `title` | Display title for content authors |
| `type` | Sitecore field type (e.g., "Single-Line Text", "Rich Text", "General Link", "Image", "Treelist", "Droplink") |
| `source` | Field source — varies by type (query string, template ID, image source) |
| `defaultValue` | Default value for the field |
| `sortOrder` | Sort order within the section |
| `validation` | Validation rule |
| `validationText` | Validation error message |

#### `template:ensure-folder` — Ensure a template folder exists

```bash
node packages/cli/bin/cli.js template:ensure-folder <parentPath> <name> [options]
```

---

### Media Commands

#### `media:get` — Read a media item

Retrieves media item metadata including URL, MIME type, size, and alt text.

```bash
node packages/cli/bin/cli.js media:get <mediaPath> [options]
```

#### `media:upload` — Upload a file to the media library

Uploads a local file to Sitecore and creates a media item. Two-step process: gets a pre-signed URL, then PUTs the file content.

```bash
node packages/cli/bin/cli.js media:upload <filePath> <itemPath> [options]
```

| Option | Description |
|---|---|
| `--alt <text>` | Alt text for the media item |
| `--no-overwrite` | Don't overwrite if the item already exists |

#### `media:download` — Download a file from a URL

Downloads a file from a URL to a local path. Supports optional HTTP headers for authenticated downloads.

```bash
node packages/cli/bin/cli.js media:download <url> <destPath> [options]
```

| Option | Description |
|---|---|
| `--header <pairs...>` | HTTP headers as `key=value` pairs (e.g., `Authorization="Bearer token"`) |

#### `media:upload-url` — Download from URL and upload to Sitecore

Combines download and upload in a single command. Downloads a file from a URL to a temp file, uploads it to the Sitecore media library, then cleans up the temp file.

```bash
node packages/cli/bin/cli.js media:upload-url <url> <itemPath> [options]
```

| Option | Description |
|---|---|
| `--alt <text>` | Alt text for the media item |
| `--no-overwrite` | Don't overwrite if the item already exists |
| `--header <pairs...>` | HTTP headers for the download URL |

---

### Rendering Commands

High-level composite commands that chain multiple low-level operations (template creation, item creation, field setting, insert options) into single calls. Each rendering command targets a specific phase of the component creation workflow.

**Common positional arguments** for most rendering commands:
- `<renderingGroup>` — the rendering group label, e.g. `"VXA Body Content"` (see Rendering Group naming rules in `xmc-renderings.instructions.md`)
- `<renderingName>` — the full rendering name, e.g. `"VXA Summary"`

#### `rendering:datasource` — Create a datasource template

Creates the datasource template (template folder, sections, fields, standard values, insert options) for a component. Handles base template matching automatically against `BASE_FIELD_TEMPLATES`.

```bash
node packages/cli/bin/cli.js rendering:datasource <renderingGroup> <renderingName> [options]
```

| Option | Description |
|---|---|
| `--icon <path>` | Icon path (system icon or media library path) |
| `--fields <json>` | JSON array of field definitions — same schema as `template:ensure --sections` fields |
| `--managed-item-id <id>` | GUID of the managed item template (when component has child items) |

**Output:** Prints the created template ID — capture this for use in `rendering:branch`, `rendering:folder`, and `rendering:create`.

**Default template parent path:** `/sitecore/templates/Feature/Velir Experience Accelerator`

> **Extended rendering commands** (`rendering:branch`, `rendering:folder`, `rendering:variant`, `rendering:site-setup`, `rendering:parameters`, `rendering:placeholder`, `rendering:dictionary`) have been moved to [xmc-authoring-cli-commands-extended.instructions.md](xmc-authoring-cli-commands-extended.instructions.md). Load that file only when the data model analysis identifies managed items, shared folders, variants, rendering parameters, containers, or dictionary entries.

#### `rendering:create` — Create the rendering definition

Creates the JSON Rendering item — the core entity that ties all component parts together. **Always the final rendering command.** Handles component name conversion, datasource wiring, resolver setting, and GraphQL query attachment.

**Component name conversion:** The CLI converts `<renderingName>` to the component name automatically:
- Replace `VXA` with `Vxa`, remove all spaces and hyphens
- Examples: `VXA Summary` → `VxaSummary`, `VXA Pull Quote` → `VxaPullQuote`, `VXA CTA Banner` → `VxaCTABanner`

```bash
node packages/cli/bin/cli.js rendering:create <renderingGroup> <renderingName> [options]
```

| Option | Description |
|---|---|
| `--icon <path>` | Icon path |
| `--parameters-template-id <id>` | GUID of the rendering parameters template (omit entirely when none) |
| `--datasource-location <location>` | Datasource location query string (omit entirely when no datasource) |
| `--datasource-template-id <id>` | GUID of the datasource or branch template (omit entirely when no datasource) |
| `--resolver <name>` | Rendering contents resolver name (omit entirely to use empty/custom GraphQL resolver) |
| `--graphql-query <query>` | GraphQL query string (required when resolver is omitted) |
| `--other-properties <json>` | JSON array of `{key, value}` objects controlling rendering behavior |

**`--other-properties` keys:**

| Key | Values | Description |
|---|---|---|
| `IsRenderingsWithDynamicPlaceholders` | `"1"` / `"0"` | Enables dynamic placeholder key resolution for nested components |
| `UsePlaceholderDatasourceContext` | `"1"` / `"0"` | Child renderings inherit parent's datasource context |
| `IsAutoDatasourceRendering` | `"1"` / `"0"` | Automatically creates a local datasource when component is added to a page |

**Output:** Prints the rendering item ID.

---

### Jira Commands

#### `jira:attachments` — List Jira ticket attachments

Lists all file attachments on a Jira issue. The CLI automatically marks the most likely icon (smallest image file) with `◀ likely icon`. Useful for manual inspection; for automated icon upload prefer `media:upload-jira-icon`.

```bash
node packages/cli/bin/cli.js jira:attachments <issueKey>
```

| Argument | Description |
|---|---|
| `<issueKey>` | Jira issue key (e.g. `ASHRR-265`) |

### Media Commands (Jira-integrated)

#### `media:upload-jira-icon` — Find and upload icon from Jira in one step

**Preferred for icon upload.** Fetches attachments from the Jira issue, selects the smallest image as the icon, downloads it, and uploads it to Sitecore. Prints the constructed `--icon` path for use in subsequent rendering commands.

```bash
node packages/cli/bin/cli.js media:upload-jira-icon <issueKey> <itemPath>
```

| Argument | Description |
|---|---|
| `<issueKey>` | Jira issue key (e.g. `ASHRR-265`) |
| `<itemPath>` | Target Sitecore media library path |

**Output:**
```
Icon: image-20260310-153014.png (0.7 KB)
Downloading https://velir.atlassian.net/rest/api/3/attachment/content/470938...
Uploading → /sitecore/media library/Feature/Velir Experience Accelerator/VXA Body Content/Icons/summary...
Uploaded icon: image-20260310-153014.png → /sitecore/media library/...
Icon path for --icon: /-/media/Feature/Velir-Experience-Accelerator/VXA-Body-Content/Icons/summary
```

Use the printed icon path as the `--icon` value for `rendering:datasource`, `rendering:branch`, and `rendering:create`.

---

## Constants

The package exports well-known Sitecore IDs, paths, and resolver mappings — ported from the PowerShell property files. Import from `@velir/cli`:

### `TEMPLATE_IDS`

| Key | GUID | Description |
|---|---|---|
| `renderingFolder` | `{7EE0975B-0698-493E-B3A2-0B2EF33D0522}` | Rendering Folder |
| `rendering` | `{04646A89-996F-4EE7-878A-FFDBF1F0EF0D}` | JSON Rendering |
| `branchFolder` | `{85ADBF5B-E836-4932-A333-FE0F9FA1ED1E}` | Branch Folder |
| `branch` | `{35E75C72-4985-4E09-88C3-0EAC6CD1E64F}` | Branch Template |
| `templateFolder` | `{0437FEE2-44C9-46A6-ABE9-28858D9FEE8C}` | Template Folder |
| `template` | `{AB86861A-6030-46C5-B394-E8F99E8B87DB}` | Template |
| `templateSection` | `{E269FBB5-3750-427A-9149-7AA950B49301}` | Template Section |
| `field` | `{455A3E98-A627-4B40-8035-E683A0331AC7}` | Template Field |
| `placeholderSettingsFolder` | `{C3B037A0-46E5-4B67-AC7A-A144B962A56F}` | Placeholder Settings Folder |
| `placeholderSettings` | `{5C547D4E-7111-4995-95B0-6B561751BF2E}` | Placeholder Settings |
| `mediaFolder` | `{FE5DD826-48C6-436D-B87A-7C4210C7413B}` | Media Folder |
| `folder` | `{A87A00B1-E6DB-45AB-8B54-636FEC3B5523}` | Common Folder |
| `dictionaryFolder` | `{267D9AC7-5D85-4E9D-AF89-99AB296CC218}` | Dictionary Folder |
| `dictionaryEntry` | `{6D1CD897-1936-4A3A-A511-289A94C2A7B1}` | Dictionary Entry |
| `localDataFolder` | `{1C82E550-EBCD-4E5D-8ABD-D50D0809541E}` | Local Data Folder |
| `partialDesign` | `{FD2059FD-6043-4DFE-8C04-E2437CE87634}` | Partial Design |
| `pageDesign` | `{1105B8F8-1E00-426B-BF1F-C840742D827B}` | Page Design |
| `siteSetupRoot` | `{BED31D6F-D968-45A9-B54E-12D7F977D861}` | Site Setup Root |
| `addItem` | `{3AEA335C-D06D-45B1-841A-CBC8D2D1CE40}` | Add Item |
| `headlessVariants` | `{49C111D0-6867-4798-A724-1F103166E6E9}` | Headless Variants |
| `variantDefinition` | `{4D50CDAE-C2D9-4DE8-B080-8F992BFB1B55}` | Variant Definition |
| `enumFolder` | `{64417ED1-E70E-4A9E-A8CA-637DCF9D19DB}` | Enumeration Folder |
| `enumItem` | `{D060EC1A-B7CB-4F6B-A8AE-668E1A3CD081}` | Enumeration Item |
| `taxonomyFolder` | `{814F256E-48D2-401E-820D-48FE3B13EAB5}` | Taxonomy Folder |
| `taxonomyItem` | `{2BA9F31C-6F86-46E9-99AB-4D264DE192F2}` | Taxonomy Item |

### `ITEM_IDS`

| Key | GUID | Description |
|---|---|---|
| `required` | `{59D4EE10-627C-4FD3-A964-61A88B092CBC}` | Validation required marker |
| `standardTemplate` | `{1930BBEB-7805-471A-A3BE-4858AC7CF696}` | Standard Template |
| `jssBasePage` | `{47151711-26CA-434E-8132-D3E0B7D26683}` | JSS Base Page |
| `vxaBaseRenderingParameters` | `{745A0AD2-F173-47A3-B4A6-AD29A4D12938}` | VXA Base Rendering Parameters |
| `sxaBaseRenderingVariant` | `{A9F8A74E-5F7D-4506-8661-B08E7B9A7B91}` | SXA Base Rendering Variant |
| `horizonDatasourceGrouping` | `{D0F6BE14-2A2D-4C56-ACB5-80CAA573B8E2}` | Horizon Datasource Grouping |
| `siteCollectionDataFolder` | `{BA2F959D-A614-4C92-8B57-F1FC1A323ABE}` | Site Collection Data Folder |
| `siteCollectionVariantFolder` | `{C6F65339-F4DA-40FA-88D1-E1ECFFD54B91}` | Site Collection Variant Folder |
| `siteSetupDependencies` | `{24EC97FA-F22A-404E-BC39-9B0673D46271}` | Site Setup Dependencies |

### `PATHS`

| Key | Path |
|---|---|
| `vxaRenderings` | `/sitecore/layout/Renderings/Feature/Velir Experience Accelerator` |
| `vxaDatasourceTemplates` | `/sitecore/templates/Feature/Velir Experience Accelerator` |
| `vxaBranchTemplates` | `/sitecore/templates/Branches/Feature/Velir Experience Accelerator` |
| `vxaPageBranchTemplates` | `/sitecore/templates/Branches/Project/Velir Experience Accelerator/VXA Pages` |
| `vxaPlaceholderSettings` | `/sitecore/layout/Placeholder Settings/Project/Velir Experience Accelerator/VXA Pages` |
| `vxaSiteSetup` | `/sitecore/system/Settings/Feature/Velir Experience Accelerator/VXA Site/VXA Site Setup` |
| `vxaSettings` | `/sitecore/system/Settings/Feature/Velir Experience Accelerator` |
| `vxaMedia` | `/sitecore/media library/Project` |
| `vxaPartialDesignsBranch` | `/sitecore/templates/Branches/Feature/Velir Experience Accelerator/VXA Site/VXA Main Partial Designs` |
| `vxaPageDesignsBranch` | `/sitecore/templates/Branches/Feature/Velir Experience Accelerator/VXA Site/VXA Page Designs` |
| `vxaEnumParent` | `/sitecore/templates/Branches/Feature/Velir Experience Accelerator/VXA Site Collection Settings/vxaSiteCollectionSettings/Settings/Enumerations` |
| `vxaTaxonomyParent` | `/sitecore/templates/Branches/Feature/Velir Experience Accelerator/VXA Taxonomy/VxaTaxonomyFolder/$name` |
| `vxaDictionaryBranch` | `/sitecore/templates/Branches/Feature/Velir Experience Accelerator/VXA Site/Site Dictionary/Velir Experience Accelerator/Feature` |
| `vxaSiteTemplate` | `/sitecore/system/Settings/Feature/Velir Experience Accelerator/VXA Site/Templates/VXA Site` |

### `RESOLVERS`

| Resolver Name | GUID |
|---|---|
| `Context Item Children Resolver` | `{207769CC-38C0-4DE1-B893-A6B037B3AEC4}` |
| `Context Item Resolver` | `{6CCCBCDE-5E95-44E4-AE66-CFE7D3A0589E}` |
| `Datasource Item Children Resolver` | `{2F5C334E-5615-423C-8281-9FC180191302}` |
| `Datasource Resolver` | `{3DF775BF-3F56-446F-9D81-43DE64DA4DDA}` |
| `Folder Filter Resolver` | `{5F8249B6-9290-4061-BD92-8DD72C7C6F7C}` |
| `Navigation Contents Resolver` | `{B28B1B20-953B-4BFF-925A-9AE48CA00CDC}` |

### `BASE_FIELD_TEMPLATES`

Maps VXA base template GUIDs to the fields they provide. Used to auto-detect which base templates to inherit on **datasource and page templates**. When all fields of a base template are present in the field definition list, that base template GUID is added to `__Base template` and those fields are skipped (not re-created on the new template).

| GUID | Fields |
|---|---|
| `{589AA472-165A-4EBA-A3AF-780EAF9F944A}` | bodyContent (Rich Text) |
| `{5225C22D-067A-4400-8DC2-A48D9A039B3A}` | displayDate (Datetime) |
| `{12970CAA-5B5E-45BC-A3BF-BED08A48B4D2}` | startDate, endDate, timeZone, isVirtualEvent, venueName, address1, address2, city, state, postalCode, mapLink, registrationLink, taxEventType |
| `{39CEBE35-D417-48A1-884E-682ABAE3B0C0}` | noIndex (Checkbox), noFollow (Checkbox) |
| `{29D94086-1215-491E-A703-CDF0A69D718E}` | suppressInSubNav (Checkbox) |
| `{F01CA264-60C6-435E-9377-FCBC2C7E423A}` | ogTitle (Single-Line Text), ogDescription (Multi-Line Text), ogImage (Image) |
| `{9DC86600-5C51-41E6-B67E-C911A96C949C}` | headerImage (Image) |
| `{55692F62-787B-42FB-9CBB-D395011489FA}` | thumbnailImage (Image) |
| `{803DDECF-17FD-4368-A97D-129DF1218766}` | metadataTitle (Single-Line Text), metadataKeywords (text), metadataDescription (text) |
| `{4728048A-35F7-4729-964E-E33C39AA8214}` | summary (Multi-Line Text) |
| `{A0BD4D49-C7AD-462A-BAA2-11BC87CA7BD5}` | title (Single-Line Text), shortTitle (Single-Line Text) |
| `{FE915A00-39EF-4967-B20B-70DF03155BFA}` | headerTitle (Single-Line Text), subtitle (Single-Line Text) |

> **`BASE_RENDERING_TEMPLATES`** has been moved to [xmc-authoring-cli-commands-extended.instructions.md](xmc-authoring-cli-commands-extended.instructions.md). Load that file when creating rendering parameters templates.

### Base Template Matching Algorithm

When creating a datasource, page, or rendering parameters template, the agent should:

1. Iterate over the appropriate lookup (`BASE_FIELD_TEMPLATES` for datasource/page, `BASE_RENDERING_TEMPLATES` for rendering parameters — load the extended commands file for the latter).
2. For each base template entry, check if **every** field name and type in the entry exists in the field definition list.
3. If all fields match, add the base template GUID to the `--base-template` list and **remove those fields** from the `--sections` JSON (they will be inherited).
4. Pass the matched GUIDs via `--base-template` on the `template:ensure` command.
