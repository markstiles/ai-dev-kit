# Sitecore Rendering Creation (CLI)

A Sitecore rendering is a reusable component that can be added to pages within the Sitecore content management system. When creating a Sitecore rendering item, it is essential to define at least the rendering definition which will represent the entity on the page where the user interface, design, and interaction are built. There are several other key elements that are optional and may be required to ensure that the rendering functions correctly and meets the rendering requirements.

All creation operations use the **Sitecore Authoring CLI** (`packages/cli/`) which calls the Authoring GraphQL API. High-level `rendering:*` commands chain multiple low-level operations (template creation, field setting, base template matching) into single calls.

**Execution path:** Rather than changing directories, you should invoke the CLI from the workspace root (e.g. `node packages/cli/bin/cli.js <command>`). The `run_in_terminal` tool preserves current working directory state across commands, so repeatedly running `cd` relative folder commands will cause paths to be lost.

## CLI SETUP

The **preflight skill** (Check 1) validates that the CLI is built, `.env` is configured, and authentication is working. If preflight has passed, no additional CLI setup is needed before running rendering commands.

If you are running rendering commands **outside** the Development agent workflow (e.g., manual CLI usage), verify the CLI is operational:

```bash
node packages/cli/bin/cli.js get /sitecore/content
```

If the command fails, refer to `xmc-authoring-cli.instructions.md` for auth configuration.

> **Do not run `npm run build` routinely.** The CLI ships pre-compiled in `dist/`. Only rebuild if you have modified CLI source files. The preflight agent will rebuild automatically when `dist/` is missing.

Authentication is resolved automatically from `packages/cli/.env` and `.sitecore/user.json`. You do not need to pass `--api-key` or `--token` flags to every command — they are only needed as overrides. All examples below omit these flags for clarity.

## RENDERING GROUP : REQUIRED

When creating a Sitecore rendering item, it is essential to organize the rendering into a rendering group. A rendering group is a parent folder within Sitecore that helps categorize and manage renderings based on their functionality or purpose. This organization aids content authors in easily locating and selecting the appropriate rendering when building pages.

### Naming Rules

The rendering group should be prefixed with `VXA`. Apply the ticket value to this lookup table:

| Ticket says | Use |
|---|---|
| Content | `VXA Body Content` |
| Listings | `VXA Listings` |
| Navigation | `VXA Navigation` |
| Media | `VXA Media` |
| Headers | `VXA Headers` |
| _(anything else)_ | `VXA {ticket value}` |

"Content" → "VXA Body Content" is the only non-obvious translation. All others follow the `VXA {value}` pattern.

## RENDERING NAME : REQUIRED

The rendering name is a unique identifier for the rendering within Sitecore and is used by content authors to select and add the rendering to pages. This value should be derived from the JIRA ticket title.

The rendering name must always be prefixed with `VXA `. For example, if the ticket title is "Summary", the rendering name should be `VXA Summary`. If the ticket title is "Pull Quote", the rendering name should be `VXA Pull Quote`.

## ICON : REQUIRED

When creating a Sitecore datasource template and rendering item, an icon can be set to help users easily identify it. The icon value should be located in the ticket under 'Authoring Considerations'.

There are two types of icon references:

**1. System icon paths** -- paths that reference built-in Sitecore icons:

- `Office/32x32/keyboard_key_g.png`
- `/~/icon/office/32x32/books.png`

For these, convert to a relative path by stripping the leading `/~/icon/`. For example, `/~/icon/office/32x32/books.png` becomes `office/32x32/books.png`.

**2. Media library paths** -- paths that reference an uploaded image:

- `/-/media/6c8f87cd976e4fd6b9813c121037651a.ashx?thn=1&&db=master`

For these, use the path as-is.

### Media Library Icon Path

The icon upload path **must** include the rendering group folder. The correct pattern is:

```
/sitecore/media library/Feature/Velir Experience Accelerator/<RenderingGroup>/Icons/<icon-name>
```

The `<icon-name>` is derived from the rendering name by:
1. Removing the `VXA ` prefix
2. Converting to lowercase-kebab-case

Existing examples: `accordion`, `body-text`, `Rich-Text`, `hero-parallax`, `search-results`, `cta-banner`

For example, for a rendering named `VXA Summary` in the `VXA Body Content` group:
```
/sitecore/media library/Feature/Velir Experience Accelerator/VXA Body Content/Icons/summary
```

For `VXA Pull Quote` in `VXA Body Content`:
```
/sitecore/media library/Feature/Velir Experience Accelerator/VXA Body Content/Icons/pull-quote
```

### Icon Retrieval & Upload

Ignore `blob:` URLs in ticket descriptions — they are Jira internal references. The MCP tools do not return attachment data. Use the CLI instead.

**Primary workflow (1 command):**

Use `media:upload-jira-icon` to find the icon attachment and upload it in a single step:

```bash
node packages/cli/bin/cli.js media:upload-jira-icon <ISSUE-KEY> "/sitecore/media library/Feature/Velir Experience Accelerator/<RenderingGroup>/Icons/<icon-name>"
```

The command automatically:
1. Fetches all attachments from the Jira issue
2. Selects the smallest image (likely the icon)
3. Downloads and uploads it to Sitecore
4. Prints the `--icon` path to use in subsequent commands

Pass the printed icon path to `rendering:datasource`, `rendering:branch`, and `rendering:create`. **Do NOT call `set-field` for `__Icon` separately** — those commands already set it internally.

#### Edge Cases

| Situation | Action |
|---|---|
| Zero image attachments | The command exits with an error. Ask the user to download the icon manually, then use `media:upload <local-file-path> <sitecore-path>` |
| Upload returns 403/404 | Same as zero attachments — fall back to manual download + `media:upload` |
| Need to list attachments without uploading | Use `jira:attachments <ISSUE-KEY>` |

## DATA MODEL ANALYSIS : REQUIRED

**Before executing any CLI commands**, analyze the ticket's data table and classify each field. This analysis determines which CLI steps to run and prevents creating unnecessary items.

### Fast Path (simple components)

If ALL of the following are true, skip the full 3-step analysis and use the result directly:

- The data table has **≤ 3 fields**
- **No** field has a Mapping column referencing another ticket, template, or "page-level"
- **No** field type is a reference type (Treelist, Multilist, Droplink, Droptree)
- **No** managed items / child items are mentioned

**Fast-path result:** All fields are datasource fields → create datasource template → resolver is `Datasource Resolver` → no GraphQL needed.

### Full Analysis (complex components)

If the fast path does not apply, complete all three steps below.

#### Step 1: Classify every field

For each field in the ticket's data table, determine:

| Classification | Meaning |
|---|---|
| **Datasource field** | Field lives on the component's own datasource template. The 'Mapping' column does NOT say "Page-level field." |
| **Page-level field (simple)** | Field lives on the page template and contains a simple value (text, date, checkbox, image). The Layout Service can return it directly. |
| **Page-level field (reference)** | Field lives on the page template but is a reference type (Treelist, Multilist, Droplink, Droptree, etc.) that points to items from another template. The Layout Service can only return raw IDs — **GraphQL is required** to expand these. |

Clues that a field is a **reference** type: the 'Mapping' column mentions another template (e.g., "Person taxonomy," "Category items"), the field type is Treelist/Multilist/Droplink/Droptree, or the ticket describes data that comes from "linked" or "referenced" items.

#### Step 2: Determine the data model

Based on the field classifications, determine:

| Question | Answer | Consequence |
|---|---|---|
| Are there any datasource fields? | **Yes** → Create a datasource template | **No** → Skip datasource template entirely, even if the ticket mentions "data source" or "local Data folder" |
| Are there any page-level reference fields? | **Yes** → GraphQL query with `$contextItem` + `targetItems` is required; resolver must be `""` (empty) | **No** → No GraphQL needed for page fields |
| Are there both datasource fields AND managed items? | **Yes** → GraphQL query with `$datasource` + `children` is required; resolver must be `""` (empty) | **No** → Use a Layout Service resolver |

#### Step 3: Select the resolver

Use the RENDERING CONTENTS RESOLVER table below. The resolver selection follows directly from the data model analysis — do not second-guess it based on ticket wording about "data sources."

**Common mistake:** The ticket says "a data source will be created" but the data table has zero datasource fields — all data comes from page-level fields. In this case, there is NO datasource template and the resolver is determined solely by the page field types. Do NOT create an empty datasource template.

## DATASOURCE TEMPLATE : OPTIONAL

When defining a rendering, the component may need to store data for content authors to modify the content. The datasource template defines the fields and structure of the datasource item. The CLI `rendering:datasource` command handles:

- Creating the template folder group
- Matching and inheriting base templates (automatically via `BASE_FIELD_TEMPLATES`)
- Creating sections and fields
- Setting up standard values with defaults and insert options
- Setting required field validators

**No fields = no datasource template.** If the ticket's data table contains only page-level fields (no datasource-specific fields), do NOT create a datasource template — even if the ticket mentions "local Data folder" or "data source." A datasource template is only meaningful when the component has its own fields to store. When all data comes from the page context, skip the datasource template entirely and use the appropriate resolver (see RENDERING CONTENTS RESOLVER).

### Field Definition Format

Field definitions are passed as a JSON array to `--fields`:

```json
[
  {
    "name": "title",
    "title": "Title",
    "section": "Data",
    "fieldType": "Single-Line Text",
    "required": true,
    "defaultValue": "$name"
  },
  {
    "name": "link",
    "title": "Link",
    "section": "Data",
    "fieldType": "General Link"
  }
]
```

**IMPORTANT:** Omit `fieldSource`, `defaultValue`, and `required` keys entirely when they have no meaningful value. Do NOT pass empty strings (`""`) or `false` — the CLI treats missing keys as absent, but empty strings can cause GraphQL errors.

**`required: true` IS supported by the CLI.** When a field should be required, include `"required": true` in the field definition. The CLI handles this automatically by setting four Sitecore validation fields (`Quick Action Bar`, `Validate Button`, `Validator Bar`, `Workflow`) on the template field item — this is done as a post-creation step, NOT as a GraphQL mutation property. Do NOT remove `required: true` to work around unrelated GraphQL errors; diagnose the actual cause instead.

### Page Fields

If the 'Mapping' value mentions a 'Page-level field', that field should NOT be included in the datasource definition — it is already available to the rendering from the page template.

**Reference fields require GraphQL.** When a page-level field is a reference type (Treelist, Multilist, Multilist with Search, Droplink, Droptree, etc.) that points to other item templates, the Layout Service only returns raw item IDs — not the referenced items' fields. To retrieve the full data from referenced items, a **Component GraphQL Query** with `$contextItem` is required, and the rendering contents resolver must be set to `""` (empty). See the RENDERING CONTENTS RESOLVER and GRAPHQL QUERY sections below.

When analyzing the ticket data table, identify reference fields by their field type AND by whether the 'Mapping' description mentions data sourced from another template (e.g., "Person taxonomy", "references Category items", "linked Author items"). If any page-level field references another item template whose fields the component needs to display, GraphQL is mandatory — do NOT skip this step.

### Image Field Type

When a field has a Jira field type of `Image`, use `"fieldType": "Image"` and `"fieldSource": "query:$siteMedia"`. This applies to all Image fields.

### Example : creating a datasource template

```bash
node packages/cli/bin/cli.js rendering:datasource "VXA Body Content" "VXA Summary" \
  --icon "office/32x32/books.png" \
  --fields '[{"name":"title","title":"Title","section":"Data","fieldType":"Single-Line Text","required":true,"defaultValue":"$name"},{"name":"link","title":"Link","section":"Data","fieldType":"General Link"}]'
```

The `--path` defaults to `/sitecore/templates/Feature/Velir Experience Accelerator`.

> **Conditional sections** (managed items, branch templates, folder templates, rendering variants, site setup, rendering parameters, containers, dictionary, and full workflow example) have been moved to [xmc-renderings-conditional.instructions.md](xmc-renderings-conditional.instructions.md). Load that file only when the data model analysis identifies the need.

## RENDERING DEFINITION : REQUIRED

The rendering definition is the core entity that ties everything together. The `rendering:create` command handles:

- Creating the rendering folder group
- Creating the JSON rendering item
- Converting the rendering name to a component name using this algorithm:
  1. Replace `VXA` with `Vxa`
  2. Remove all spaces and hyphens
  3. Examples: `VXA Summary` → `VxaSummary`, `VXA Pull Quote` → `VxaPullQuote`, `VXA CTA Banner` → `VxaCTABanner`
- Setting display name, icon, other properties, parameters template, datasource location, datasource template, GraphQL query, and rendering contents resolver

### OTHER PROPERTIES : REQUIRED

Boolean properties controlling rendering behavior. Passed as `--other-properties` with a **JSON array of `{key, value}` objects**:

```bash
--other-properties '[{"key":"IsRenderingsWithDynamicPlaceholders","value":"0"},{"key":"UsePlaceholderDatasourceContext","value":"0"},{"key":"IsAutoDatasourceRendering","value":"1"}]'
```

| Property | Value | Description |
|---|---|---|
| `IsRenderingsWithDynamicPlaceholders` | `"1"` or `"0"` | Enables dynamic placeholder key resolution for nested components |
| `UsePlaceholderDatasourceContext` | `"1"` or `"0"` | Child renderings inherit parent's datasource context |
| `IsAutoDatasourceRendering` | `"1"` or `"0"` | Automatically creates local datasource when component is added to a page |

### DATASOURCE LOCATION : OPTIONAL

| Scenario | Value | How to identify |
|---|---|---|
| Local Data folder only | `./Data/` | Datasource template exists and ticket says "local Data folder" or does not mention a shared/global folder |
| Local + shared/global folder | `./Data/|query:$site/*[@@name='Data']/*[@@templatename='<Name> Folder']\|query:$sharedSites/*[@@name='Data']/*[@@templatename='<Name> Folder']` | Datasource template exists and ticket mentions both local and shared/global data |
| Shared/global folder only | `query:$site/*[@@name='Data']/*[@@templatename='<Name> Folder']\|query:$sharedSites/*[@@name='Data']/*[@@templatename='<Name> Folder']` | Datasource template exists and ticket only mentions shared/global data |
| No datasource | `""` (empty) | No datasource template was created — do not populate this field |

**Rule:** Only populate datasource location when a datasource template exists. When no datasource template was created, leave the value empty.

### RENDERING CONTENTS RESOLVER : REQUIRED

| Scenario | Resolver | Data Model |
|---|---|---|
| No datasource fields, only managed items | `Datasource Item Children Resolver` | Layout Service |
| Datasource fields, no managed items | `Datasource Resolver` | Layout Service |
| Both datasource fields AND managed items | `""` (empty — custom GraphQL) | GraphQL |
| Page-level reference fields that need expansion | `""` (empty — custom GraphQL) | GraphQL |
| All data from page context, no datasource, no references | `Context Item Resolver` | Layout Service |
| No datasource, page-level reference fields need expansion | `""` (empty — custom GraphQL) | GraphQL |

**Key rule:** Any time the component needs fields from items _referenced by_ a page-level or datasource field (Treelist, Multilist, Droplink, etc.), the resolver MUST be `""` (empty) and a GraphQL query MUST be attached. The Layout Service cannot expand references. This applies even when there is no datasource template — a component that reads only from page context but needs reference expansion still requires an empty resolver and a `$contextItem` GraphQL query.

**No datasource does NOT mean no GraphQL.** The presence or absence of a datasource template is independent of whether GraphQL is needed. GraphQL is driven by whether any field (datasource or page-level) contains references that need expansion.

Available resolver names: `Context Item Children Resolver`, `Context Item Resolver`, `Datasource Item Children Resolver`, `Datasource Resolver`, `Folder Filter Resolver`, `Navigation Contents Resolver`

### GRAPHQL QUERY : CONDITIONAL

**Required** when the rendering contents resolver is `""` (empty). This includes: components with both datasource fields AND managed items, and components that read page-level reference fields whose nested data must be expanded. Convert template names to capital camelCase:

```graphql
query ComponentNameQuery($datasource: String!, $language: String!) {
  datasource: item(path: $datasource, language: $language) {
    fieldName:field(name:"fieldName") {jsonValue}
    children {
      results {
        childFieldName:field(name:"childFieldName") {jsonValue}
      }
    }
  }
}
```

#### Example : GraphQL with datasource and context item fields

```graphql
query ComponentNameQuery($datasource: String!, $contextItem: String!, $language: String!) {
  datasource: item(path: $datasource, language: $language) {
    firstFieldName:field(name:"firstFieldName") {jsonValue}
  }
  contextItem: item(path: $contextItem, language: $language) {
    contextFieldName:field(name:"contextFieldName") {jsonValue}
  }
}
```

#### Example : GraphQL expanding a page-level reference field

When a page-level field (e.g., `authors`) is a Treelist/Multilist referencing items from another template (e.g., Person), use `$contextItem` and query the reference field with `targetItems` to retrieve the nested fields:

```graphql
query ComponentNameQuery($contextItem: String!, $language: String!) {
  contextItem: item(path: $contextItem, language: $language) {
    title:field(name:"title") {jsonValue}
    authors:field(name:"authors") {
      targetItems {
        firstName:field(name:"firstName") {jsonValue}
        lastName:field(name:"lastName") {jsonValue}
        profileImage:field(name:"profileImage") {jsonValue}
        title:field(name:"title") {jsonValue}
      }
    }
  }
}
```

**`targetItems`** is the key: it resolves the item IDs stored in a reference field (Treelist, Multilist, Droplink, etc.) into full item objects whose fields can be queried. Without `targetItems`, you only get the raw IDs.

#### Example : GraphQL with two level nested managed items

```graphql
query ComponentNameQuery($datasource: String!, $language: String!) {
  datasource: item(path: $datasource, language: $language) {
    fieldName:field(name:"fieldName") {jsonValue}
    children {
      results {
        childFieldName:field(name:"childFieldName") {jsonValue}
        children {
          results {
            subChildFieldName:field(name:"subChildFieldName") {jsonValue}
          }
        }
      }
    }
  }
}
```

### Datasource Template ID

- If both datasource + branch templates exist: use the branch template ID
- If only datasource template: use the datasource template ID
- If no datasource: empty string

### Optional Flags

Omit any optional flag entirely when it does not apply. **Do NOT pass an empty string** — for example, do not use `--parameters-template-id ""`. If there is no rendering parameters template, simply leave out `--parameters-template-id`. The same applies to `--datasource-location`, `--datasource-template-id`, `--resolver`, and `--graphql-query`.

### Example : creating a rendering definition

```bash
node packages/cli/bin/cli.js rendering:create "VXA Body Content" "VXA Summary" \
  --icon "office/32x32/books.png" \
  --parameters-template-id "<params-template-id>" \
  --datasource-location "./Data/" \
  --datasource-template-id "<datasource-template-id>" \
  --resolver "Datasource Resolver" \
  --other-properties '[{"key":"IsRenderingsWithDynamicPlaceholders","value":"false"},{"key":"UsePlaceholderDatasourceContext","value":"false"},{"key":"IsAutoDatasourceRendering","value":"true"}]'
```
