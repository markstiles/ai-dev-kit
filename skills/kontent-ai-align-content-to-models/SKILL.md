---
name: kontent-ai-align-content-to-models
description: "Use when: aligning downloaded HTML pages to target CMS content models using DOM-based mapping. Produces structured schemas for a recursive migration import pattern. Trigger phrases: 'align content', 'map DOM to models', 'align to Target types'. Reads exported HTML + a schema type JSON, writes alignment structure under the site folder."
---

# Align Content to target CMS Models

Map scraped HTML DOM architectures to the specific target CMS (target CMS) JSON structures. This skill avoids flat Component mappings and focuses on extracting nested trees (e.g. mapping `<h1>` to a `Market name` in an `Instrument` object vs treating it merely as a generic text region).

## When to run

After a successful export and after generating the `kontent-ai-models-and-fields.json` or equivalent model layout configurations.

## Inputs

- `.solution/migrations/<site>/locales/<locale>/html/` — exported HTML pages.
- `.solution/migrations/<site>/kontent-ai-models-and-fields.json` — the target CMS models with all reference fields documented.
- `.solution/migrations/<site>/kontent-ai-analyzer-rules.json` — **always read this first if it exists.** Contains:
  - `ignoreComponents` — CSS class names to skip entirely during component scanning.
  - `ignoreFields` — Kontent field names that are locale/URL variants; never flag as alignment gaps.
  - `componentMappings` — the primary mapping table, keyed by HTML component CSS class. Each entry declares the full round-trip: which Kontent type the component becomes, which Page node field receives the reference, how to look up an existing entity (`matchStrategy`, `signatureHeadingSelector`, `onMissing`), and per-field extraction+target mappings (`selector`/`extract` → `kontentField: {name, id}`). Children components that are nested inside a parent component are expressed as `children` entries, each with a `parentField` and `ref` or inline rule. The `iterateSelector` key indicates the component produces multiple sibling items (one Kontent item per matched element).
  - `strategies.Page node.fields` — scalar fields on the Page node itself (Meta title, H1, Hero subtitle, etc.). Each entry now also carries `kontentField: {name, id}`.
  - `strategies.Page node.references` — Page node reference fields that map directly from specific page-heading DOM regions (Image main, Images additional), not from generic component classes.
  - `_status: "partial"` on any entry means its selectors are unvalidated against enough pages; the engine should warn and skip rather than silently applying the rule.
  - Do not re-derive these rules from scratch. When you encounter a component class that has no entry, add the entry to the file as part of the alignment output.
- Project-specific configuration or model mappings defined in `instructions/client-specific/`.

## Process
1. **Evaluate Target Type:** Determine if the HTML file represents a generic layout page (`Page node`) or a specific specialized type (`Lesson`, `Instrument`, `Event`) using client-specific matching rules.
2. **Locate Existing CMS Item:** Before assuming a node does not exist, check if it already resides in the target CMS.
   * *API Optimization (Bulk Pre-Caching):* The Kontent.ai Management API doesn't support querying directly by specific element values. To minimize API queries across a large migration, implement an up-front caching strategy rather than querying per-page:
     1. Fetch all items for the target type using `list-content-item-variants` (filtering only by `content_types` like the Page node ID).
     2. Chunk the references (up to 100) and use `bulk-get-content-item-variants` to hydrate all candidate items in a few API calls.
     3. Build an in-memory dictionary (e.g., a `Map`) keyed by the specific element value you want to filter on (e.g., extracting the `URL` element `6393cd99-d83c-4cc8-b95d-43b6bb382001` from the payload).
     4. During the HTML parsing phase, perform an `O(1)` memory lookup against this dictionary instead of making network requests.
3. **Schema Matcher:** Based on the layout type's structure in `kontent-ai-models-and-fields.json`, traverse the HTML identifying DOM tags that map to CMS fields.
4. **Handle Primitives & Atoms:** Identify elements within the HTML that need to be deconstructed into independent child objects first (like `Text - rich`).
5. **Handle Nested `.component` Elements:** A `.component` element found *inside* the `col-img`, `col-text`, or any non-root column of a parent `.component` is structurally owned by that parent — treat it as a child `modular_content` reference, not as an independent top-level component. Only elements whose `.component` ancestor is a direct child of a layout row (`.row > div.component`) should be treated as top-level. When a child component maps to a Kontent type, create its items first (bottom-up) and reference them in the parent's `modular_content` field. Express this nesting in `kontent-ai-analyzer-rules.json` via the parent's `children` key.
6. **Extend `kontent-ai-analyzer-rules.json` during alignment:** When you encounter an HTML component CSS class that has no entry in `componentMappings`, add one as part of the alignment output — do not leave it in Section 3 (Unmapped) without also writing the rule. New entries must include: `kontentType`, `pageNodeField`, `matchStrategy`, `signatureHeadingSelector`, `allowMultiple`, `onMissing`, `onMatch`, `onSignatureCollision`, and a `fields` block with `kontentField` targets. Set `_status: "partial"` if you have fewer than 3 pages validating the selectors. Remove `_status` once confirmed.
   - **`allowMultiple`**: Set `true` if this component class can legitimately appear more than once as distinct top-level entities on a single page (e.g. `forex-promo`). Set `false` if only one instance per page is expected (e.g. `faq`, `teasers-list`) — the engine will warn if it finds more.
   - **`onMatch`**: `"merge"` (default) fills empty Kontent fields from HTML; `"trust"` leaves all existing fields untouched; `"update"` overwrites all mapped fields. Never use `"update"` on entities shared across multiple pages without understanding the blast radius.
   - **`onSignatureCollision`**: Set `"position-suffix"` for `allowMultiple: true` components (appends a position index to the SHA1 input to force distinct codenames per page-position). Set `"warn-and-skip"` for `allowMultiple: false` components. Note: `position-suffix` only guarantees cross-page reuse for the instance at position 1.
6. **Capture `data-variantitemid` attributes:** Images and icons in the scraped HTML often carry `data-variantitemid="{GUID}"` pointing to the original Sitecore source item. Record this value in the alignment output for every image/icon field — it is a valuable audit trail and can be used to cross-reference assets during QA.
7. **Classify Kontent-only fields correctly:** When a Kontent item variant contains fields that are absent from the HTML, determine the cause before flagging as a gap:
   - Fields listed in `kontent-ai-analyzer-rules.json` `ignoreFields` (locale URLs, `URL`, `Label`, `Sub navigation name`, etc.) → **Section 5 (Ignored)** — never a gap.
   - Fields present only in the default/fallback language variant but not in the locale being migrated → **Section 2 Fallback Language Values** — these are *not* gaps. They will carry forward automatically from the default language via Kontent's fallback mechanism; do not attempt to re-import them into a locale variant.
   - Fields genuinely absent from both HTML and Kontent → flag as true gaps requiring editorial action.
8. **Compute `componentSignature` for new items:** For every new referenced item identified during alignment (cards, promos, FAQs, bullets, etc.), compute and record a `componentSignature` in the alignment output. This is required by the import matching rules to deterministically resolve or create items across locales. Formula (from `kontent-ai-matching-rules.md`):
   1. Kebab-case the most specific CSS class on the component's root element (e.g. `forex-promo`).
   2. Take the first 5 words of the primary heading (h1/h2/h3) — lowercased, non-alphanumerics removed (e.g. `teach yourself about yourself step`).
   3. Concatenate with `--`: `forex-promo--teach-yourself-about-yourself-step`.
   4. SHA1 the result and keep the first 12 hex chars as a stability suffix: e.g. `forex_promo__teach_yourself_about_yourself_step__a3f9c2b1d804`.
   5. Normalise to Kontent codename rules (lowercase, runs of non-alphanumeric → `_`, strip leading/trailing `_`, truncate to 60 chars).
9. **Document Alignment:** Write mapping documents to `.solution/migrations/<site>/locales/<locale>/page-alignments/` using the standard 6-section format below.

## Output Format

Alignment reports are Markdown files written to `.solution/migrations/<site>/locales/<locale>/page-alignments/<page-slug>.md`. Each report has exactly these sections:

```
# Deep Page Alignment Report: <filename>.html

## 1. Non-component content in `head, main`
Items in the main content area NOT wrapped in a `.component` class.
✅ None found.  — OR — bullet list of selectors + text previews.

## 2. Kontent.ai Content not located in HTML (`head, main` or `<head>`)
String values that exist in the Kontent item variant tree but were NOT found in the HTML.
### Fallback Language Values
- Bullet per field: **<emoji> <type> "<item name>" / Field "<field>"**: "<value preview>..."

## 3. Unmapped HTML Components (in `head, main`)
`.component` nodes whose text didn't match any Kontent value.
Either: ✅ All components resolved — see Section 6.
Or: bullet list — **<css-class>**: `<text preview>...`

## 4. Successfully Mapped HTML Components
`.component` nodes that DID match a Kontent value.
- Bullet per component: **<css-class>**: `<text preview>...`

## 5. Ignored Missing Fields
Fields absent from HTML but excluded per kontent-ai-analyzer-rules.json ignoreFields, or auto-generated/predictable values.
- Bullet per field: **<emoji> <type> "<item name>" / Field "<field>"** (Fallback Language): "<value>"
```

When a component in Section 3 is resolved, update its entry to ✅ and add the mapping rule to `kontent-ai-analyzer-rules.json`. The detail lives in the rules file, not in the alignment report.

## Ingestion Order Rule

Always list child items before their parents in Section 6. The import engine processes items in the order they appear — a parent referencing a not-yet-created child will fail. For example: `Card` items → parent `All purpose`; `FAQ` items → parent `FAQ Group`.

## Scripts

Scripts live in `scripts/` inside this skill folder. Run them from the **workspace root** so `.vscode/.env` is found automatically.

### `scripts/load-env.mjs`
Utility — imported by entry-point scripts. Loads `.vscode/.env` into `process.env`. Checks `process.cwd()/.vscode/.env` first (workspace root invocation), then walks up `__dirname`. Exits with a clear error if the file is not found.

### `scripts/run-page-alignment.mjs`
Runs deep page alignment for a list of Kontent.ai page node IDs against their HTML counterparts. For each page, fetches the current Kontent variant, parses the local HTML, and writes a markdown alignment report to `locales/<locale>/page-alignments/`.

Requires a `page-alignment-list.json` file with the page node IDs and relative HTML file paths.

```bash
# Create page-alignment-list.json in the site root:
# [{ "nodeId": "<uuid>", "htmlFile": "relative/path.html" }, ...]

node "C:\Users\mark.stiles\.copilot\skills\kontent-ai-align-content-to-models\scripts\run-page-alignment.mjs" \
  --site-root .solution/migrations/forex-com \
  --locale ie \
  --locale-id <kontent-language-uuid> \
  --pages-file .solution/migrations/forex-com/page-alignment-list.json
```

Dependencies (`@kontent-ai/management-sdk`, `cheerio`) are loaded from the **site root's** `node_modules` via `createRequire`.
