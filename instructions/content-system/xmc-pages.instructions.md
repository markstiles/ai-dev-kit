# Sitecore Page Creation

A Sitecore page is a primary data element that represents a website page and defines the structure of a URL. Pages are arranged in a tree structure within the Sitecore content management system. When creating a Sitecore page, you must define at least the page template (which represents the data schema for the page). Several supporting items are also required: placeholder settings, partial/page designs, and a page branch template.

All Sitecore items are created using the **Sitecore Authoring CLI** (`packages/cli/`). Do NOT generate PowerShell SPE scripts. Instead, run CLI commands sequentially in the terminal.

Refer to `xmc-authoring-cli.instructions.md` for the full CLI reference and authentication details.

---

## PAGE NAME : REQUIRED

The page name should be derived from the JIRA ticket title, prefixed with "VXA". For example, if the page name is "Article Page", the page name should be "VXA Article Page".

---

## PAGE TEMPLATE PATH : REQUIRED

The page template parent path determines where the page template is created in Sitecore. This is a client-specific value. Before generating commands, ask the developer:

> The default page template path is `/sitecore/templates/Feature/Velir Experience Accelerator`. Would you like to use this default, or override it with a different path?

Use the developer's confirmed value as `<pageTemplatePath>` in subsequent commands.

---

## ICON : REQUIRED

The icon parameter should be set if provided in the ticket, otherwise leave it empty so it can be updated later. See `xmc-renderings.instructions.md` for the full icon reference (system icons vs media library paths).

---

## Step 1: Create the Page Template (Template API) : REQUIRED

Use `template:ensure` to create the page template with all sections and fields in one call. Include `--standard-values` to create the __Standard Values item and `--base-template` with the JSS Base Page template ID.

**Page Definition:** Define the fields as a JSON `--sections` array. Group fields by their section name (e.g., "Image", "Title", "Text", "Taxonomy", "Navigation", "Index", "Page Metadata", "Custom Code"). If a section is not specified, default to "Data".

### Image Field Type

When a field has a Jira field type of `Image`, use `"type": "Image"` and `"source": "query:$siteMedia"`.

### Example : creating a page template

```bash
node packages/cli/bin/cli.js template:ensure \
  "<pageTemplatePath>" \
  "VXA Article Page" \
  --icon "" \
  --standard-values \
  --base-template "{47151711-26CA-434E-8132-D3E0B7D26683}" \
  --sections '[{"name":"Image","fields":[{"name":"primaryImage","title":"Primary Image","type":"Image","source":"query:$siteMedia"}]},{"name":"Title","fields":[{"name":"title","title":"Title","type":"Single-Line Text","defaultValue":"$name"},{"name":"shortTitle","title":"Short Title","type":"Single-Line Text","defaultValue":"$name"},{"name":"headerTitle","title":"Header Title","type":"Single-Line Text","defaultValue":"$name"},{"name":"subtitle","title":"Subtitle","type":"Single-Line Text"}]},{"name":"Text","fields":[{"name":"excerpt","title":"Excerpt","type":"Rich Text"},{"name":"copy","title":"Copy","type":"Rich Text"}]},{"name":"Taxonomy","fields":[{"name":"generalTagging","title":"General Tagging","type":"Multi-Select with search"}]},{"name":"Navigation","fields":[{"name":"suppressInSubNav","title":"Suppress in Sub-Navigation","type":"Checkbox"}]},{"name":"Index","fields":[{"name":"noIndex","title":"No Index","type":"Checkbox"},{"name":"noFollow","title":"No Follow","type":"Checkbox"},{"name":"excludefromSitemap","title":"Exclude from Sitemap","type":"Checkbox"}]},{"name":"Page Metadata","fields":[{"name":"metadataTitle","title":"Metadata Title","type":"Single-Line Text"},{"name":"metadataKeywords","title":"Metadata Keywords","type":"text"},{"name":"metadataDescription","title":"Metadata Description","type":"text"},{"name":"metadataImage","title":"Metadata Image","type":"text"}]},{"name":"Custom Code","fields":[{"name":"javascript","title":"Javascript","type":"Multi-Line Text"},{"name":"css","title":"CSS","type":"Multi-Line Text"}]}]' \
  --api-key C9697649EEE0489CB83CAF97128E9167
```

### Step 1b: Set the default page layout on Standard Values

After creating the page template, set the `__Renderings` field on the Standard Values item to the default page layout XML. The template:ensure command returns the template ID — use it to construct the standard values path.

```bash
node packages/cli/bin/cli.js set-field \
  "<pageTemplatePath>/VXA Article Page/__Standard Values" \
  "__Renderings" \
  '<r xmlns:xsd="http://www.w3.org/2001/XMLSchema"><d id="{FE5D7FDF-89C0-4D99-9AA3-B5FBD009C9F3}" l="{96E5F4BA-A2CF-4A4C-A4E7-64DA88226362}" /></r>' \
  --api-key C9697649EEE0489CB83CAF97128E9167
```

---

## Step 2: Create Placeholder Settings (Item API) : REQUIRED

Create the placeholder settings folder and container items. The page name without the "VXA " prefix is used as the folder name. Each container gets an "Allowed Controls" field set with pipe-separated rendering item IDs.

The containers and their default allowed controls are project-specific. The agent should ask the developer which renderings are allowed in each container, or reference the rendering IDs from the Sitecore instance.

```bash
# Create the page placeholder settings folder
node packages/cli/bin/cli.js ensure \
  "/sitecore/layout/Placeholder Settings/Project/Velir Experience Accelerator/VXA Pages" \
  "Article Page" \
  "{C3B037A0-46E5-4B67-AC7A-A144B962A56F}" \
  --api-key C9697649EEE0489CB83CAF97128E9167

# Create the Containers sub-folder
node packages/cli/bin/cli.js ensure \
  "/sitecore/layout/Placeholder Settings/Project/Velir Experience Accelerator/VXA Pages/Article Page" \
  "Containers" \
  "{C3B037A0-46E5-4B67-AC7A-A144B962A56F}" \
  --api-key C9697649EEE0489CB83CAF97128E9167

# Create each container placeholder setting and set Allowed Controls
node packages/cli/bin/cli.js ensure \
  "/sitecore/layout/Placeholder Settings/Project/Velir Experience Accelerator/VXA Pages/Article Page/Containers" \
  "30 Percent Container" \
  "{5C547D4E-7111-4995-95B0-6B561751BF2E}" \
  --api-key C9697649EEE0489CB83CAF97128E9167

node packages/cli/bin/cli.js set-field \
  "/sitecore/layout/Placeholder Settings/Project/Velir Experience Accelerator/VXA Pages/Article Page/Containers/30 Percent Container" \
  "Allowed Controls" \
  "<pipe-separated-rendering-IDs>" \
  --api-key C9697649EEE0489CB83CAF97128E9167

# Repeat for: 50 Percent Container, 70 Percent Container, Container Full Bleed, Container Full Width
```

---

## Step 3: Create Partial and Page Designs (Item API) : REQUIRED

Create partial design and page design items in the VXA site branch structure. These are created under the `$name` items in the branch paths. Set `__Display name` to the page name without the "VXA " prefix.

```bash
# Create Partial Design
node packages/cli/bin/cli.js ensure \
  "/sitecore/templates/Branches/Feature/Velir Experience Accelerator/VXA Site/VXA Main Partial Designs/\$name" \
  "VXA Article Page" \
  "{FD2059FD-6043-4DFE-8C04-E2437CE87634}" \
  --api-key C9697649EEE0489CB83CAF97128E9167

node packages/cli/bin/cli.js set-field \
  "/sitecore/templates/Branches/Feature/Velir Experience Accelerator/VXA Site/VXA Main Partial Designs/\$name/VXA Article Page" \
  "__Display name" \
  "Article Page" \
  --api-key C9697649EEE0489CB83CAF97128E9167

# Create Page Design
node packages/cli/bin/cli.js ensure \
  "/sitecore/templates/Branches/Feature/Velir Experience Accelerator/VXA Site/VXA Page Designs/\$name" \
  "VXA Article Page" \
  "{1105B8F8-1E00-426B-BF1F-C840742D827B}" \
  --api-key C9697649EEE0489CB83CAF97128E9167

node packages/cli/bin/cli.js set-field \
  "/sitecore/templates/Branches/Feature/Velir Experience Accelerator/VXA Site/VXA Page Designs/\$name/VXA Article Page" \
  "__Display name" \
  "Article Page" \
  --api-key C9697649EEE0489CB83CAF97128E9167
```

---

## Step 4: Create Page Branch Template (Item API) : REQUIRED

Create the page branch template which is the master copy content authors use to create new pages. It contains a branch item, a `$name` page item (using the new page template), and a "Data" local data folder.

```bash
# Create the branch item
node packages/cli/bin/cli.js ensure \
  "/sitecore/templates/Branches/Project/Velir Experience Accelerator/VXA Pages" \
  "VXA Article Page" \
  "{35E75C72-4985-4E09-88C3-0EAC6CD1E64F}" \
  --api-key C9697649EEE0489CB83CAF97128E9167

node packages/cli/bin/cli.js set-field \
  "/sitecore/templates/Branches/Project/Velir Experience Accelerator/VXA Pages/VXA Article Page" \
  "__Display name" \
  "Article Page" \
  --api-key C9697649EEE0489CB83CAF97128E9167

# Create the $name page item under the branch (uses the page template ID from Step 1)
node packages/cli/bin/cli.js ensure \
  "/sitecore/templates/Branches/Project/Velir Experience Accelerator/VXA Pages/VXA Article Page" \
  "\$name" \
  "<page-template-ID-from-step-1>" \
  --api-key C9697649EEE0489CB83CAF97128E9167

# Create the Local Data Folder under the page
node packages/cli/bin/cli.js ensure \
  "/sitecore/templates/Branches/Project/Velir Experience Accelerator/VXA Pages/VXA Article Page/\$name" \
  "Data" \
  "{1C82E550-EBCD-4E5D-8ABD-D50D0809541E}" \
  --api-key C9697649EEE0489CB83CAF97128E9167
```

---

## Step 5: Verify

```bash
# Check the page template
node packages/cli/bin/cli.js template:get \
  "<pageTemplatePath>/VXA Article Page" \
  --api-key C9697649EEE0489CB83CAF97128E9167

# Check the branch template
node packages/cli/bin/cli.js get \
  "/sitecore/templates/Branches/Project/Velir Experience Accelerator/VXA Pages/VXA Article Page" \
  --api-key C9697649EEE0489CB83CAF97128E9167
```

---

## Key Constants Reference

| Constant | Value | Description |
|---|---|---|
| JSS Base Page | `{47151711-26CA-434E-8132-D3E0B7D26683}` | Base template for all pages |
| Placeholder Settings Folder | `{C3B037A0-46E5-4B67-AC7A-A144B962A56F}` | Folder template for organizing placeholder settings |
| Placeholder Settings | `{5C547D4E-7111-4995-95B0-6B561751BF2E}` | Individual placeholder settings item template |
| Partial Design | `{FD2059FD-6043-4DFE-8C04-E2437CE87634}` | Partial design template |
| Page Design | `{1105B8F8-1E00-426B-BF1F-C840742D827B}` | Page design template |
| Branch Template | `{35E75C72-4985-4E09-88C3-0EAC6CD1E64F}` | Branch template template |
| Local Data Folder | `{1C82E550-EBCD-4E5D-8ABD-D50D0809541E}` | Local data folder template |
| Default Page Layout | `<r xmlns:xsd="http://www.w3.org/2001/XMLSchema"><d id="{FE5D7FDF-89C0-4D99-9AA3-B5FBD009C9F3}" l="{96E5F4BA-A2CF-4A4C-A4E7-64DA88226362}" /></r>` | XML for __Renderings standard value |
