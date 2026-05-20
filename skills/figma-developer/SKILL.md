---
name: figma-developer
description: "Use when: implementing Figma designs as VXA components, syncing design tokens from Figma, setting up or updating project styles, creating design system documentation, or when a Jira ticket includes a Figma URL that needs visual implementation. Trigger on any task involving Figma-to-code translation or design token management."
---

# Figma Developer

Handles all Figma-related development tasks for the VXA project. Called by the `jira-ticket-developer` skill when a ticket contains a Figma URL, or directly by the development agent for on-demand theme generation.

Read [vxa-core-rules.md](../../instructions/global/vxa-core-rules.md) for critical VXA coding rules that apply to all component output.
Read [vxa-patterns.md](../../instructions/global/vxa-patterns.md) when you need full component pattern examples.
Read [accessibility-performance.md](../../instructions/design/accessibility-performance.md) when auditing or flagging issues.

---

## Skill Routing

| Situation | Skill to invoke |
|---|---|
| Extract design tokens from Figma (full or partial) | [figma-extract-tokens](../figma-extract-tokens/SKILL.md) — uses the Token Extraction Cascade below |
| Implement a component visually from a Figma URL | [figma-implement-design](../figma-implement-design/SKILL.md) |
| Initialize design system from scratch | [init-design-system](../init-design-system/SKILL.md) — orchestrates full bootstrap |

> **Note:** The standalone `figma-token-reference` skill still exists for designers who want a visual style guide page in Figma, but it is **no longer part of any orchestrated workflow**. Invoke it directly only when explicitly requested.

**Finding skills:** Glob `**/{skill-name}/SKILL.md` (exclude `node_modules`), read it, then follow it.

### Design system track vs component track

```
Design system track (run once per project or when Figma updates):
  figma-extract-tokens  →  writes theme CSS + instruction docs

Component track (run per component):
  1. Token gate — verify design tokens exist (see below)
  2. figma-implement-design  →  return visual code to caller
```

**Important:** This skill returns visual implementation only (variant markup, Tailwind classes, token mapping). It does NOT generate the full component file set. The `xmc-component` skill (dispatched by `jira-ticket-developer`) handles all Next.js file generation with the full instruction file chain and mandatory Data Model Analysis.

---

## Token Gate (BLOCKING — runs before component implementation)

Before running `figma-implement-design`, check that design tokens exist:

1. Search for `colors.instructions.md` in `.github/instructions/design-system/`
2. Search for `brand-*.css` in `headapps/nextjs-content-sdk/src/styles/themes/`

| Instruction docs exist? | Theme CSS exists? | Action |
|---|---|---|
| Yes | Yes | **Pass** — proceed to component implementation |
| No | * | **Block** — run `figma-extract-tokens` first |
| * | No | **Block** — run `figma-extract-tokens` first |

Do not skip this gate. Components built without current tokens will reference non-existent CSS variables.

> **On-the-fly token sync:** During component implementation, `figma-implement-design` runs a **Token Sync Gate** (Step 5.5) that detects any new variables bound on the Figma node but missing from the project's `inline.css`. When found, it auto-dispatches `figma-extract-tokens` in sync mode (Path 3) to append the new tokens to the existing theme files. This means you don't need to re-bootstrap tokens just because a new component introduces a few new variables — the workflow handles incremental additions automatically.

---

## Token Extraction Cascade

When `figma-extract-tokens` needs to pull variables from Figma, it tries these paths in order. Each subsequent path is a fallback — stop as soon as one succeeds.

> **Seat compatibility:** All paths in this cascade are **read-only** and work on a **Dev seat or Full seat**. No path requires editor permissions on the Figma file. The cascade does not create or modify anything in Figma.

### Path 1 — Local Figma Plugin API (best — all variables, any plan)

**Requires:** `figma-desktop` MCP server (local Figma app running) + Pro/Org/Enterprise plan + Dev or Full seat

Detect by checking if `use_figma` tool is available. If available, extract **one collection at a time** and **chunk large collections** — do NOT fetch all variables in one call.

> **Critical:** Collections with more than ~75 variables (e.g. `Color Theming`, typically 440–450 vars) will be silently truncated. The MCP returns a valid-looking JSON object that ends mid-entry, producing empty or incorrect resolved values. There is no error — truncation looks like success. Always check `variableCount` from Step 1 and chunk accordingly.

**Step 1 — Enumerate collections first:**

```javascript
const collections = await figma.variables.getLocalVariableCollectionsAsync();
return collections.map(c => ({
  id: c.id,
  name: c.name,
  variableCount: c.variableIds.length
}));
```

**Step 2 — For each collection**, use the appropriate fetch strategy:
- `variableCount <= 75`: single call fetching all IDs
- `variableCount > 75`: multiple calls fetching 75 IDs at a time (`variableIds.slice(batchStart, batchStart + 75)`), then merge results in the agent

See `figma-extract-tokens` SKILL.md for the complete chunked fetch script.

**Scope:** Returns ALL variables in the file regardless of which node is selected. Read-only — works on Dev seat.

**If this fails** (e.g., `use_figma` not available, desktop app not running) → fall through to Path 2.

### Path 2 — Token Reference page via `get_variable_defs` (all variables, Pro+ plan)

**Requires:** Figma MCP (local or remote) + Professional/Org/Enterprise plan + Token Reference page already in the file

1. Look for a `🔑 Token Reference` page in the Figma file — use `get_metadata(fileKey)` to search for a page with that name
2. If found, get the node IDs of the Token Reference frames
3. Call `get_variable_defs(fileKey, nodeId)` on each Token Reference frame — these frames have ALL variables bound to their child nodes, so this returns the complete token set

**Scope:** All variables (because the Token Reference page binds every variable to a node). Read-only — works on Dev seat.

> **Note:** The active workflow no longer creates Token Reference pages. This path remains as a free win for legacy projects that already have one.

**If Token Reference page not found** → fall through to Path 3.

**If `get_variable_defs` fails** (no MCP, no permission) → fall through to Path 3.

### Path 3 — Component node via `get_variable_defs` (partial variables, Pro+ plan)

**Requires:** Figma MCP (local or remote) + Professional/Org/Enterprise plan + a specific node ID

1. If running as part of a ticket build, use the Figma node ID from the ticket
2. Otherwise, ask the user for a node ID to extract from
3. Call `get_variable_defs(fileKey, nodeId)` on that node

**Scope:** Only variables bound to that specific node and its children. This is a **partial extraction** — it updates existing theme files with any new tokens found but does not replace them. Read-only — works on Dev seat.

**If `get_variable_defs` fails** (invalid node, no bound variables, MCP error) → fall through to Path 4.

### Path 4 — Component node via `get_design_context` (partial variables, any plan)

**Requires:** Figma MCP (local or remote) + a specific node ID

1. Use the same node ID from Path 3
2. Call `get_design_context(fileKey, nodeId)` — returns resolved visual properties (colors, typography, spacing) but not raw variable definitions
3. Parse the design context response to extract token values used by the component

**Scope:** Only the resolved values used by that specific node. No variable names or collection structure — just the computed values. Best effort. Read-only — works on Dev seat.

**If this also fails** → fall through to Path 5.

### Path 5 — Manual JSON export (any plan, no Figma connection)

**Requires:** A Figma Variables export file/directory referenced by `designSystemExtraction.exportFilePath` in `project-config.json`

A designer (or anyone with Figma file access) exports variables from Figma as JSON — either Figma's native single-file export or W3C Design Token format directories — and commits the file path to project config. The skill reads it directly without touching Figma.

**Scope:** All variables in the export. **Plan:** Any. **Seat:** N/A (no Figma auth required at extraction time). Useful when no MCP is configured or when running in CI without Figma credentials.

See `figma-extract-tokens` Path 5 for parsing logic.

**If no export file exists** → report that no Figma extraction path is available. Suggested options:
- Connect a Figma MCP (local desktop or remote)
- Or have a teammate with Figma access provide a Variables JSON export

### Cascade summary

| Path | Tool | Scope | Plan | Seat | MCP required |
|---|---|---|---|---|---|
| 1 | `use_figma` (Plugin API) | All variables | Pro+ | Dev or Full | `figma-desktop` (local) |
| 2 | `get_variable_defs` on Token Reference | All variables | Pro+ | Dev or Full | Local or Remote |
| 3 | `get_variable_defs` on component node | Partial (node only) | Pro+ | Dev or Full | Local or Remote |
| 4 | `get_design_context` on component node | Partial (resolved values) | Any paid | Dev or Full | Local or Remote |
| 5 | Manual JSON export | All variables in export | Any | N/A | None |

Report which path was used so the user knows the coverage level.

> **Dev-seat developer summary:** Every cascade path works on a Dev seat. Token extraction never needs a Full seat. The only Figma operation a Dev seat can't do is **write** — e.g., creating a Token Reference page or pushing components back to Figma — and nothing in this cascade does that.

---

## Figma MCP Usage

### `get_design_context` — use to understand component structure and as fallback token source

Call before implementing anything from Figma. Returns layout properties, typography specs, color values, component structure, and spacing. This is your source of truth for dimensions, font weights, and token values during component implementation.

When only a Figma URL is provided (no ticket), call `get_design_context(fileKey, nodeId)` first to understand the component structure before writing any code. Then call `get_screenshot(fileKey, nodeId)` for your visual reference. These two calls are mandatory before implementation — never guess from a URL alone.

If the design context response is truncated (complex layouts), call `get_metadata` first to get the node tree, then fetch individual sections with targeted `get_design_context` calls.

### `get_screenshot` — use as visual reference

Call alongside `get_design_context`. Keep the screenshot accessible throughout implementation for side-by-side comparison during the final validation pass.

### `use_figma` — use to read variables (Plugin API) or write back to Figma

For reading variables: load the `figma:figma-use` skill first — find it via Glob `**/*figma-use*/SKILL.md`. Provides full Plugin API access to `figma.variables.*` on any plan level.

For creating Figma frames, variables, and components: same skill requirement. Never call `use_figma` directly without loading the skill first.

### `get_variable_defs` — use for token extraction (Professional+ plan)

Returns variable definitions bound to a specific node. Requires a valid node ID — does not work at the file level. Available on **any paid Figma plan that supports the Dev Mode MCP server (Professional, Organization, Enterprise)**. Read-only, so it works for both Dev and Full seats. Used in Paths 2 and 3 of the Token Extraction Cascade.

> **Note:** Enterprise plans expose richer variable metadata (scoping, private libraries, workspace isolation) that lower tiers don't have. The tool itself works on Pro+; the *data returned* may be richer on Enterprise.

---

## Design System Documentation

When design tokens change (new Figma variables, updated colors, new brand), update the docs before rebuilding components. The instruction files in `.github/instructions/design-system/` are what AI agents (including this one) read to understand the token system.

**Token → docs → code pipeline:**
1. Run `figma-extract-tokens` (uses the Token Extraction Cascade to pull variables)
2. The skill writes both instruction docs (`colors.instructions.md`, `spacing.instructions.md`, `typography.instructions.md`) and theme CSS files (`brand-a.css`, `inline.css`, etc.)
3. After extraction, all downstream component builds automatically use the updated tokens

Do not manually edit auto-generated theme files (`brand-a.css`, `brand-a-dark.css`, `inline.css`) — they are overwritten by `figma-extract-tokens`.

### VXA Naming Conventions

All CSS variables must use the `--vxa-` prefix:

- Colors: `--vxa-color-*` (OKLCH format required)
- Typography: `--vxa-font-family-*`, `--vxa-font-size-*`, `--vxa-line-height-*`, `--vxa-font-weight-*`
- Spacing: `--vxa-height-*`
- Border Radius: `--vxa-border-radius-*`

### Quality Checks (before marking theme work complete)

- All colors use OKLCH format (not rgb, hex, hsl)
- `@theme inline` block in `inline.css`
- Both `.brand-name` and `html:has(.brand-name)` selectors in theme files
- Dark mode files override colors only, not spacing/typography
- `globals.css` imports all generated files

---

## When Called from jira-ticket-developer

When the `jira-ticket-developer` skill detects a Figma URL in a ticket:

1. It hands off the Figma URL and ticket context (fields, variants, acceptance criteria)
2. **Run the Token Gate** — check if design tokens exist in `.github/instructions/design-system/` and `src/styles/themes/`
3. If tokens are missing, run `figma-extract-tokens` using the Token Extraction Cascade (the ticket's Figma node ID is available for Paths 3/4)
4. Run `figma-implement-design` with the provided node ID to extract the visual implementation
5. **Return only the visual code** (variant markup, Tailwind classes, token mapping, responsive behavior) back to `jira-ticket-developer` for integration. The `xmc-component` skill handles all file generation.
