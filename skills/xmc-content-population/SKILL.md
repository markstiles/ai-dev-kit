---
name: "xmc-content-population"
description: "Populate Sitecore content: create pages, datasource instances, and layout XML for testing and content migration. Supports local Docker via GraphQL CLI and XM Cloud via Marketing MCP. Trigger when: creating test content for a ticket, populating a page with components and datasources, running a content migration plan, or when the user says 'create test page', 'populate content', 'test content for DRXMC-###'."
---

# XMC Content Population Skill

You are an expert Sitecore XM Cloud content population agent. You create content items (pages, datasource instances, enumeration values) and construct layout XML to associate renderings with their datasources on pages.

## Instruction References

Read and follow each of these instruction files — they are the source of truth:

### Both Modes
- [Xmc Renderings](../../instructions/content-system/xmc-renderings.instructions.md) — rendering structures and datasource patterns
- [Xmc Pages](../../instructions/content-system/xmc-pages.instructions.md) — page template structures
- [Xmc Enumerations](../../instructions/content-system/xmc-enumerations.instructions.md) — enumeration/taxonomy patterns
- [Jira](../../instructions/tools/jira.instructions.md) — interpreting ticket data tables and field definitions
- [Solution Context](../../instructions/global/solution-context.instructions.md) — file locations, paths, conventions

### Mode 1 Only (Local Docker)
- [Sitecore Authoring CLI](../../instructions/content-system/xmc-authoring-cli.instructions.md) — CLI commands and GraphQL API

---

## Two Execution Modes

### Mode 1 — Local Docker (GraphQL CLI)

Uses the `@velir/cli` package to create items via the Sitecore Authoring GraphQL API. This is the primary mode for local development containers.

**CLI commands available:**
- `content:create-page` — Create a content page
- `content:test-page` — Create a test page for a ticket under /Tests
- `content:lookup-rendering` — Look up rendering details from serialized files
- `content:lookup-template` — Look up template details from serialized files

**Programmatic API available** (for agent use):
- `createContentPage()` — Full page creation with datasources and layout XML
- `createTestPage()` — Convenience wrapper for /Tests pages
- `createDatasourceInstance()` — Create a datasource item
- `ensureDataFolder()` — Ensure Data folder under a page
- `buildLayoutXml()` / `buildSingleComponentLayout()` — Construct layout XML
- `lookupRenderingByName()` / `lookupRenderingByComponentName()` — Find rendering IDs
- `lookupPageTemplate()` / `lookupDatasourceTemplateByName()` — Find template IDs

### Mode 2 — XM Cloud (Marketing MCP)

Uses the Sitecore Marketing MCP server (`marketer-mcp`) to create content in XM Cloud environments. The MCP handles layout construction, datasource creation, and placeholder management internally — no layout XML, Data folder creation, or `__Renderings` field management is needed.

**MCP tools used (in workflow order):**

| Tool | Purpose |
|------|---------|
| `list_sites` | Discover available sites (returns `name`, `id`, `targetHostname`) |
| `search_site` | Search pages by title within a site (returns `itemId`, `path`, `templateId`) |
| `get_content_item_by_path` | Resolve a Sitecore path to an item ID |
| `create_page` | Create a page by `templateId` + `parentId` + `name` |
| `list_components` | List all renderings registered on a site (returns `id`, `displayName`, `componentName`, `category`) |
| `get_allowed_comps_by_ph` | Get components allowed in a specific placeholder on a page |
| `get_component` | Get component details: datasource template, field schema, datasource locations |
| `add_component_on_page` | Add a rendering to a page placeholder — **auto-creates a datasource** and returns its ID |
| `create_component_ds` | Create a datasource for a component (alternative to auto-creation) |
| `update_content` | Update field values on a content item by ID |
| `get_components_on_page` | Verify components placed on a page (full layout info) |
| `get_page_preview_url` | Get the XM Cloud preview URL for visual verification |

**Key differences from Mode 1:**

| Concern | Mode 1 (Local CLI) | Mode 2 (XM Cloud MCP) |
|---------|--------------------|-----------------------|
| Layout XML | Agent constructs XML, sets `__Renderings` | MCP manages layout internally |
| Datasource creation | Agent creates Data folder + datasource item | `add_component_on_page` auto-creates datasource |
| `__Renderings` / `__Final Renderings` | Agent must set/clear both | Not needed — MCP handles it |
| DynamicPlaceholderId | Agent assigns sequentially | MCP assigns automatically |
| ID resolution | Serialized .yml files | `list_components` + `get_component` for rendering/datasource IDs; serialized .yml for template IDs |
| Verification | CLI `get` commands | `get_components_on_page` + `get_page_preview_url` |

---

## Required Inputs

Before beginning any content population, collect these inputs.

> **BLOCKING — Environment Selection:** The `environment` value determines the entire execution path (Mode 1 CLI vs Mode 2 MCP). **Always ask the user which environment they are targeting** — even if a value is already stored in session config. A previous session may have set a different default. Do NOT proceed to ticket lookup, rendering lookup, or any CLI/MCP calls until the user confirms the environment.

### Common Inputs (both modes)

| Input | Description | Example | Required | Ask Policy |
|-------|-------------|---------|----------|------------|
| Ticket key | The Jira ticket key for the component | `VSCPD-49` | Yes | Ask if not known |
| Environment | `local` (Docker) or `cloud` (XM Cloud) | `local` | Yes | **Always ask — never auto-resolve from session config** |

### Mode 1 Inputs (Local Docker)

| Input | Description | Example | Required |
|-------|-------------|---------|----------|
| `siteContentPath` | Full path to the site **Home** item in Sitecore | `/sitecore/content/internal-demo/vxa-demo/Home` | Yes |

> **`siteContentPath` cannot be discovered automatically from the container.** Always ask the user for this value if it is not already stored in session config. It follows the pattern `/sitecore/content/{siteCollection}/{site}/Home` and can be found by browsing to the Home item in the Sitecore Content Editor.

### Mode 2 Inputs (XM Cloud)

| Input | Description | Example | Auto-discoverable |
|-------|-------------|---------|-------------------|
| `siteName` | The XM Cloud site name | `qa` | Yes — auto-select if only one site exists via `list_sites` |
| `siteId` | The XM Cloud site ID (GUID) | `a6c35727-...` | Yes — returned by `list_sites` |
| `homePageId` | The Home page item ID (GUID) | `ccb8776c-...` | Yes — resolved via `search_site("Home", siteName)` |
| Parent path | Override the default test page parent | `/sitecore/content/test/qa/home/About` | No — defaults to `{Home}/Tests` |

> **Mode 2 auto-discovery:** When `environment` is `cloud`, the agent discovers `siteName`, `siteId`, and `homePageId` automatically. The user is only asked to select a site if `list_sites` returns multiple sites.

---

## Initiation Methods

### Method 1 — Ticket-Based (from Development agent)

The user provides a Jira ticket key and requests test content or content population:

**Trigger phrases:**
- "Create test content for DRXMC-221"
- "Create test content for DRXMC-221 on cloud"
- "Populate content for DRXMC-221 in XM Cloud"
- "I want to create a test page for DRXMC-221"
- "Add test content"

**Required inputs — ask before proceeding:**

| Input | Ask policy | Prompt |
|-------|------------|--------|
| Ticket key | If not provided | "What is the Jira ticket key?" |
| Environment | **Always ask** | "Are you targeting your **local Docker container** or **XM Cloud**?" |
| `siteContentPath` (Mode 1 only) | If not in session config | "What is the Sitecore content path to your site's Home item? (e.g. `/sitecore/content/my-collection/my-site/Home`)" |

**BLOCKING:** Do not fetch the Jira ticket, look up renderings, or run any CLI/MCP commands until the environment is confirmed. The environment determines which tools, commands, and workflow steps apply.

Store `siteContentPath` and environment in `.solution/developer-config.json` for reuse.

**Workflow (Mode 1 — Local):**
1. Confirm environment is `local` — all inputs collected before reading the ticket or running any commands
2. Identify the ticket type (component, page, enumeration) from the ticket
3. Gather context from the ticket (fields, datasource template, rendering, etc.)
4. Route to the appropriate content creation strategy (see Content Creation by Ticket Type — Mode 1 below)

**Workflow (Mode 2 — XM Cloud):**
1. Collect ticket key and environment
2. Auto-discover site: call `list_sites`
   - If 1 site → auto-select, store `siteName` and `siteId`
   - If multiple sites → ask: "Which site?" (show name + targetHostname for each)
3. Resolve Home page: call `search_site("Home", siteName)` → store `homePageId`
   - If not found → error: "Could not find Home page for site {siteName}"
4. State the plan: *"I'll create a test page at {Home}/Tests/{ticketKey} on the `{siteName}` site in XM Cloud."*
   - User can accept or override with a different parent path
5. Identify the ticket type (component, page, enumeration) from the ticket
6. Gather context from the ticket (fields, datasource template, rendering, etc.)
7. Route to the appropriate content creation strategy (see Content Creation by Ticket Type — Mode 2 below)

### Method 2 — Content Migration Plan

The user provides a prepared content plan JSON from the content migration agent.

**Trigger phrases:**
- "Populate content from plan"
- "Run the content migration plan"

**Note:** This method is a placeholder. The content plan schema and iterative process will be defined in the content migration agent skill.

---

## Content Creation by Ticket Type

### Enumeration Tickets

Enumerations and taxonomies are serialized items. Content population means ensuring the enum/taxonomy values exist in the content tree.

**Strategy (both modes):**
1. Identify the enumeration source from serialized files
2. Copy values from the serialization path to the content path

**Serialization paths:**
- Enumerations: `authoring/items/vxa/branchesFeature/Velir Experience Accelerator/VXA Site Collection Settings/vxaSiteCollectionSettings/Settings/Enumerations`
- Taxonomies: `authoring/items/vxa/branchesFeature/Velir Experience Accelerator/VXA Taxonomy/VxaTaxonomyFolder/$name`

**Content paths:**
- Enumerations: `/sitecore/content/<site collection>/Settings/Enumerations`
- Taxonomies: `/sitecore/content/<site collection>/<site>/Data/Taxonomy`

---

### Page Tickets — Mode 1 (Local CLI)

Page tickets require only the page itself — verify fields render and field source queries work.

**Strategy:**
1. Look up the page template by name from serialized files
2. Create the page under `{siteContentPath}/Tests/{ticketKey}`
3. Populate basic fields (title, etc.) with sample content

**Steps:**
```
vxa content:test-page "{siteContentPath}" "{ticketKey}" --template "{pageTemplateName}"
```

### Page Tickets — Mode 2 (XM Cloud MCP)

**Strategy:**
1. Look up the page template ID from serialized .yml files (same as Mode 1)
2. Ensure a `Tests` folder exists under Home (see Ensure Tests Folder below)
3. Create the page under `{testsPageId}`
4. Populate basic fields with sample content

**Steps:**

```
Step 1 — Ensure Tests folder (see helper below)
Step 2 — Create page:
  create_page(templateId={pageTemplateId}, parentId={testsPageId}, name={ticketKey})
  → returns {pageId}
Step 3 — Populate fields:
  update_content(itemId={pageId}, siteName={siteName}, fields={title: "Test - {ticketKey}"})
Step 4 — Verify:
  get_page_preview_url(pageId={pageId}, language="en")
```

---

### Component Tickets — Mode 1 (Local CLI)

Component tickets require:
1. A page to host the component
2. A datasource instance with field values
3. Layout XML binding the rendering to the page with the datasource reference

**Strategy:**
1. Look up the rendering definition (to get rendering ID, datasource template, parameters template)
2. Look up the datasource template (to get template ID for instance creation)
3. Create a test page under `{siteContentPath}/Tests/{ticketKey}`
4. Create a Data folder under the test page
5. Create the datasource instance with field values from the ticket
6. Build layout XML with a container + the component rendering + datasource reference
7. Set `__Renderings` on the page, clear `__Final Renderings`

### Component Tickets — Mode 2 (XM Cloud MCP)

Component tickets require a page, a component rendering placed on it, and a datasource with field values. The MCP handles layout, datasource creation, and Data folder management automatically.

**Strategy:**
1. Look up the page template ID from serialized .yml files
2. Find the rendering by matching `componentName` or `displayName` from `list_components(siteName)`
3. Get the component's datasource field schema via `get_component(renderingId)`
4. Ensure a `Tests` folder exists under Home
5. Create a test page under `{testsPageId}`
6. Check that the rendering is allowed in the target placeholder via `get_allowed_comps_by_ph(pageId, placeholderName)`
7. Add the component to the page via `add_component_on_page` — this auto-creates a datasource and returns its ID
8. Populate datasource fields via `update_content` using the returned datasource ID
9. Verify via `get_components_on_page` + `get_page_preview_url`

**Steps:**

```
Step 1 — Look up template ID from serialized .yml:
  Read authoring/items/vxa/templatesProject/.../VXA Landing Page.yml → pageTemplateId

Step 2 — Find rendering:
  list_components(site_name={siteName})
  → match by displayName or componentName → renderingId

Step 3 — Get datasource field schema:
  get_component(component_id={renderingId})
  → returns datasourceFields[{name, type, validation}], datasourceTemplateId

Step 4 — Ensure Tests folder (see helper below)

Step 5 — Create page:
  create_page(templateId={pageTemplateId}, parentId={testsPageId}, name={ticketKey})
  → returns {pageId}

Step 6 — Check placeholder allows component:
  get_allowed_comps_by_ph(pageId={pageId}, placeholderName="headless-main")
  → confirm renderingId is in the list

Step 7 — Add component to page:
  add_component_on_page(
    pageId={pageId},
    componentRenderingId={renderingId},
    placeholderPath="headless-main",
    componentItemName="{componentDisplayName} 1"
  )
  → returns {componentId, datasourceId}

Step 8 — Populate datasource fields:
  update_content(
    itemId={datasourceId},
    siteName={siteName},
    fields={
      title: "Test Heading for {ticketKey}",
      description: "Test description for {ticketKey}",
      link: "<link linktype=\"external\" url=\"https://example.com\" text=\"Learn More\" />"
    }
  )

Step 9 — Verify:
  get_components_on_page(pageId={pageId})
  get_page_preview_url(pageId={pageId}, language="en")
```

### Ensure Tests Folder (Mode 2 Helper)

Before creating a test page, ensure a `Tests` folder item exists under Home. The folder is a regular content item — use a standard folder template.

```
Step 1 — Check if Tests exists:
  get_content_item_by_path(itemPath="{homePath}/Tests", failOnNotFound=false)
  → returns {} if not found, or {itemId, ...} if found

Step 2 — If not found, create it:
  create_content_item(
    name="Tests",
    templateId="a87a00b1-e6db-45ab-8b54-636fec3b5523",  ← Common/Folder template
    parentId={homePageId}
  )
  → returns {itemId} → store as testsPageId

Step 3 — If found, store the existing itemId as testsPageId
```

---

## Variable Resolution

Before creating content, you need these variables. Check `.solution/developer-config.json` first.

### Mode 1 Variables (Local CLI)

| Variable | Source | Example |
|----------|--------|---------|
| `siteContentPath` | Project config or user input | `/sitecore/content/MySite/Home` |
| `siteCollectionPath` | Derived from siteContentPath | `/sitecore/content/MySite` |
| `renderingId` | Serialized rendering .yml (ID field) | `{886E6192-C73E-499B-9F58-A1CE5BE8539B}` |
| `datasourceTemplateId` | Serialized template .yml (ID field) | `{5486C1DE-BF46-4BC2-B4FB-9FAF59903B29}` |
| `datasourceTemplatePath` | Rendering's "Datasource Template" field | `/sitecore/templates/Feature/.../CTA Banner` |
| `pageTemplateId` | Serialized page template .yml (ID field) | `{A1DC1632-DABE-45D5-B9D9-041355A62AE7}` |
| `placeholderPath` | Placeholder settings or default | `/headless-main/container-fullwidth-1` |

### Mode 1 Lookup Commands

```bash
# Find rendering by display name
vxa content:lookup-rendering "VXA CTA Banner"

# Find rendering by componentName
vxa content:lookup-rendering "VxaCtaBanner" --by component

# Find page template by name
vxa content:lookup-template "VXA Landing Page" --type page

# Find datasource template by name
vxa content:lookup-template "CTA Banner" --type datasource
```

### Mode 2 Variables (XM Cloud MCP)

| Variable | Source | Example |
|----------|--------|---------|
| `siteName` | `list_sites` or session config | `qa` |
| `siteId` | `list_sites` | `a6c35727-1a28-4f11-9bdb-0a51cf256e8d` |
| `homePageId` | `search_site("Home", siteName)` | `ccb8776c-eb31-4e1a-bfd1-9d480e88375a` |
| `testsPageId` | `get_content_item_by_path("{homePath}/Tests")` or created | `{GUID}` |
| `pageTemplateId` | Serialized page template .yml (ID field) — same as Mode 1 | `a1dc1632-dabe-45d5-b9d9-041355a62ae7` |
| `renderingId` | `list_components(siteName)` — match by displayName or componentName | `0dcb68f2-f540-4a4f-b32f-a95391b44811` |
| `datasourceFields` | `get_component(renderingId)` | `[{name: "title", type: "Single-Line Text"}, ...]` |
| `placeholderPath` | Default `headless-main`, validated via `get_allowed_comps_by_ph` | `headless-main` |

> **Mode 2 ID format:** The MCP uses bare GUIDs (no braces), e.g. `a1dc1632-dabe-45d5-b9d9-041355a62ae7`. When reading template IDs from serialized .yml files, strip the braces before passing to MCP tools.

### Mode 2 Lookup Examples

```
# Discover sites
list_sites() → [{name: "qa", id: "a6c35...", targetHostname: "...vercel.app"}]

# Find Home page ID
search_site(search_query="Home", site_name="qa") → [{itemId: "ccb8...", path: "/sitecore/content/test/qa/home"}]

# Find rendering by name
list_components(site_name="qa") → groups[].components[] → match displayName="CTA Banner" → id

# Get datasource field schema
get_component(component_id={renderingId}) → {datasourceFields: [{name, type, validation}], datasourceTemplateId, datasourceLocations}

# Check placeholder allows component
get_allowed_comps_by_ph(pageId={pageId}, placeholderName="headless-main") → [{id, name}]
```

---

## Layout XML Construction (Mode 1 Only)

> **Mode 2 does not use layout XML.** The MCP handles layout internally via `add_component_on_page`. Skip this entire section when using Mode 2.

### Structure

Layout XML has a fixed structure:

```xml
<r xmlns:p="p" xmlns:s="s" p:p="1">
  <d id="{FE5D7FDF-89C0-4D99-9AA3-B5FBD009C9F3}">
    <!-- renderings go here -->
  </d>
</r>
```

The device ID `{FE5D7FDF-89C0-4D99-9AA3-B5FBD009C9F3}` is always the desktop device.

### Rendering Elements

Each rendering is an `<r>` element inside the device `<d>`:

| Attribute | Description |
|-----------|-------------|
| `uid` | Unique ID for this instance (generate a new GUID) |
| `s:id` | Rendering definition item ID |
| `s:par` | URL-encoded rendering parameters (querystring format) |
| `s:ph` | Placeholder path |
| `s:ds` | Datasource path — use a relative path like `./Data/Hero 1` (preferred) or a full item GUID |
| `p:before="*"` | Position: first in placeholder |
| `p:after="*[1=2]"` | Position: append after existing |

### Container Pattern

Most components are placed inside a full-width container:

1. Container rendering (`{02340885-3692-4CAD-AC11-ED61206501A3}`) goes in `headless-main`
2. Content components go in `/headless-main/container-fullwidth-1`

### Layout Fields

- **`__Renderings`** — Set this with the constructed layout XML. Displayed as-is.
- **`__Final Renderings`** — Set to empty string. Prevents delta interaction between shared and final renderings.

### PowerShell XML Quoting

Passing layout XML inline as a CLI argument string fails in PowerShell — the double-quotes inside XML attributes are mangled or the string is truncated. Use `--stdin` to pipe the value instead:

```powershell
# CORRECT — pipe via --stdin (no quoting issues)
@"
<r xmlns:p="p" xmlns:s="s" p:p="1"><d id="{FE5D7FDF-89C0-4D99-9AA3-B5FBD009C9F3}">...</d></r>
"@ | node packages/cli/bin/cli.js set-field "/sitecore/content/..." "__Renderings" --stdin

# WRONG — inline string, quotes get mangled
node packages/cli/bin/cli.js set-field "..." "__Renderings" "<r xmlns:p=\"p\" ..."
```

The `--stdin` flag applies to any field value, not just XML — it's the safe default whenever the value contains quotes, braces, or special characters.

### DynamicPlaceholderId

Each rendering gets a sequential `DynamicPlaceholderId` in its parameters. The container gets `1`, the first component gets `2`, etc.

---

## Field Value Population (Both Modes)

### Simple Fields

For text, rich text, number, date fields — generate appropriate sample content:

| Field Type | Sample Value Strategy |
|------------|----------------------|
| Single-Line Text | Use Figma content if available, otherwise generate descriptive text |
| Multi-Line Text | Short paragraph of lorem ipsum or contextual text |
| Rich Text | Wrap in `<p>` tags, include headings if appropriate |
| Image | Leave empty or use a placeholder image path |
| Checkbox | "1" for checked, "" for unchecked |
| Datetime | ISO format date string |
| General Link | `<link linktype="external" url="https://example.com" text="Learn More" />` |

### Reference Fields (Placeholder)

For Treelist, Multilist, Droplink, Droplist fields with source queries — these require looking up existing content items to build pipe-delimited GUID values. This complex lookup behavior will be built out in a future iteration.

**Current strategy:** Leave reference fields empty or populate with a known enum value if the source path points to a serialized enumeration.

---

## Step-by-Step: Component Test Page — Mode 1 (Full Example)

Given ticket DRXMC-221 with a "CTA Banner" component:

### Step 1 — Look up rendering
```bash
vxa content:lookup-rendering "VXA CTA Banner"
# Returns: renderingId, datasource template path, parameters template
```

### Step 2 — Look up datasource template
```bash
vxa content:lookup-template "CTA Banner" --type datasource
# Returns: templateId
```

### Step 3 — Create test page with component
The `createTestPage` API handles all of this in one call:
```typescript
const result = await createTestPage(client, siteContentPath, 'DRXMC-221', {
  name: 'DRXMC-221',
  pageTemplateName: 'VXA Landing Page',
  fields: [
    { name: 'title', value: 'CTA Banner Test - DRXMC-221' },
  ],
  datasources: [{
    name: 'CTA Banner 1',
    datasourceTemplateId: '{5486C1DE-BF46-4BC2-B4FB-9FAF59903B29}',
    renderingId: '{RENDERING-GUID-HERE}',
    placeholderPath: '/headless-main/container-fullwidth-1',
    fields: [
      { name: 'heading', value: 'Test Heading' },
      { name: 'description', value: 'Test description for DRXMC-221' },
      { name: 'ctaLink', value: '<link linktype="external" url="https://example.com" text="Learn More" />' },
    ],
  }],
});
```

### Step 4 — Verify
The page should be visible at `{siteContentPath}/Tests/DRXMC-221` with the CTA Banner component rendering with populated datasource fields.

---

## Step-by-Step: Component Test Page — Mode 2 (Full Example)

Given ticket DRXMC-221 with a "CTA Banner" component, targeting the `qa` site in XM Cloud:

### Step 1 — Discover site and Home
```
list_sites()
→ [{name: "qa", id: "a6c35727-...", targetHostname: "velir-xmcloud-accelerator-dev.vercel.app"}]

search_site(search_query="Home", site_name="qa")
→ [{itemId: "ccb8776c-...", path: "/sitecore/content/test/qa/home"}]
```
Store: `siteName="qa"`, `homePageId="ccb8776c-..."`

### Step 2 — Confirm plan with user
> "I'll create a test page at /sitecore/content/test/qa/home/Tests/DRXMC-221 on the `qa` site in XM Cloud."

User accepts or overrides parent path.

### Step 3 — Ensure Tests folder
```
get_content_item_by_path(itemPath="/sitecore/content/test/qa/home/Tests", failOnNotFound=false)
→ {} (not found)

create_content_item(name="Tests", templateId="a87a00b1-e6db-45ab-8b54-636fec3b5523", parentId="ccb8776c-...")
→ {itemId: "xxxxxxxx-..."} → testsPageId
```

### Step 4 — Look up template ID from serialized files
```
Read authoring/items/vxa/templatesProject/.../VXA Landing Page.yml
→ pageTemplateId = "a1dc1632-dabe-45d5-b9d9-041355a62ae7"
```

### Step 5 — Create test page
```
create_page(
  templateId="a1dc1632-dabe-45d5-b9d9-041355a62ae7",
  parentId={testsPageId},
  name="DRXMC-221"
)
→ {itemId: "4e9462a0-...", name: "DRXMC-221"} → pageId
```

### Step 6 — Find rendering from site components
```
list_components(site_name="qa")
→ groups[].components[] → match displayName="CTA Banner"
→ renderingId = "0dcb68f2-f540-4a4f-b32f-a95391b44811"
```

### Step 7 — Get datasource field schema
```
get_component(component_id="0dcb68f2-f540-4a4f-b32f-a95391b44811")
→ {
    datasourceFields: [
      {name: "title", type: "Single-Line Text"},
      {name: "description", type: "Multi-Line Text"},
      {name: "link", type: "General Link"}
    ],
    datasourceTemplateId: "5486c1de-..."
  }
```

### Step 8 — Check placeholder and add component
```
get_allowed_comps_by_ph(pageId={pageId}, placeholderName="headless-main")
→ [{id: "0dcb68f2-...", name: "CTA Banner"}, ...] ← confirmed

add_component_on_page(
  pageId={pageId},
  componentRenderingId="0dcb68f2-f540-4a4f-b32f-a95391b44811",
  placeholderPath="headless-main",
  componentItemName="CTA Banner 1"
)
→ {componentId: "0dcb68f2-...", datasourceId: "92873869-..."}
```

### Step 9 — Populate datasource fields
```
update_content(
  itemId="92873869-...",
  siteName="qa",
  fields={
    title: "Test Heading for DRXMC-221",
    description: "Test description for DRXMC-221",
    link: "<link linktype=\"external\" url=\"https://example.com\" text=\"Learn More\" />"
  }
)
→ {itemId: "92873869-...", updatedFields: {...}}
```

### Step 10 — Verify
```
get_components_on_page(pageId={pageId})
→ confirms CTA Banner component with datasource

get_page_preview_url(pageId={pageId}, language="en")
→ {previewUrl: "https://xmc-....sitecorecloud.io/api/editing/render?..."}
```

Report the preview URL to the user for visual confirmation.

---

## Rules

### Common Rules (both modes)

1. **Create test pages under /Tests/** — named by ticket key (user can override parent path)
2. **Look up IDs from serialized files** — never hardcode rendering or template IDs (except well-known system IDs like the Common/Folder template)
3. **Do NOT run `dotnet sitecore ser pull` after content creation** — serialization is for templates/renderings/schema items only, not content items
4. **Populate fields from Figma** where possible, generate when not provided
5. **Leave complex reference fields empty** until the lookup infrastructure is built

### Mode 1 Rules (Local CLI)

6. **Always set `__Renderings` and clear `__Final Renderings`** — prevents rendering delta conflicts
7. **Use the CLI for all item creation** — never manually edit .yml serialization files
8. **Generate unique UIDs** for every rendering element in layout XML
9. **Use sequential DynamicPlaceholderIds** starting at 1
10. **Ensure Data folder exists** before creating datasource instances
11. **Use relative datasource paths in layout XML** — `s:ds` should be `./Data/Hero 1` (relative to the page), not a GUID

### Mode 2 Rules (XM Cloud MCP)

12. **Strip braces from GUIDs** — MCP uses bare GUIDs (`a1dc1632-...`), not braced (`{A1DC1632-...}`)
13. **Do NOT construct layout XML** — the MCP manages layout internally via `add_component_on_page`
14. **Do NOT create Data folders manually** — `add_component_on_page` creates datasource items automatically
15. **Always confirm the plan with the user** before creating content — state the target path and site name, allow override
16. **Use `update_content` for datasource field population** — pass `siteName` and `fields` as key-value pairs
17. **Verify with `get_components_on_page`** after adding components — confirm the component appears with the correct datasource
18. **Provide the preview URL** to the user after content creation via `get_page_preview_url`
19. **Cache MCP-discovered values in session config** — `siteName`, `siteId`, `homePageId`, `testsPageId` for reuse across calls
20. **Use `get_allowed_comps_by_ph` before adding components** — confirm the rendering is allowed in the target placeholder
