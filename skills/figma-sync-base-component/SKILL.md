---
name: figma-sync-base-component
description: "Standalone skill — syncs ONE base component end-to-end: enumerate variants from Figma, extract design context, resolve tokens, update CVA + className strings, screenshot-verify. Run once per component after figma-sync-base-component-discover has populated the discovered list."
model: sonnet
effort: high
---

# Figma Sync Base Component (single)

One unit of the Ralph loop driven by `design-system-sync`. Syncs **exactly one** base component to its Figma design, then writes the result into the `phases.baseComponents.completed` (or `.failed`) array. The orchestrator dispatches this skill once per component so each component gets a fresh subagent budget.

> **State writes go through `node "$HOME/.claude/cli/bin/cli.js" design-system:state component:complete | component:skip | component:fail` only.** Do not edit `design-system-state.json` directly or via `node --input-type=module` heredocs.

## Inputs (passed by the orchestrator)

- `fileKey` — Figma file key
- `unit` — the component name (e.g., `Button`). Must already exist in `phases.baseComponents.discovered`.

## Pre-check

Read `.solution/design-system-state.json`:
- Confirm `phases.baseComponents.status === "in-progress"` and `unit` is present in `discovered`.
- Confirm `unit` is NOT already in `completed`, `skipped`, or `failed`. If it is → stop with `"<unit> already terminal in baseComponents. Use 'node "$HOME/.claude/cli/bin/cli.js" design-system:state set --phase baseComponents --reset-component <unit>' to retry."`
- Pull `filePath` and `figmaNodeId` for the unit from `discovered`.
- Read `phases.tokens.tokenHash` from state for the cache key.

### Figma input cache

Before calling any Figma MCP tool, check for a cached response:

```
CACHE_DIR = .solution/figma-cache/<fileKey>/<nodeId>-<short-tokenHash>.json
```

Where `short-tokenHash` is the first 12 characters of `phases.tokens.tokenHash` (or `"no-hash"` if null).

- **Cache hit** (file exists): load its contents and skip the corresponding MCP calls in Step 4. Log: `"✓ Figma cache hit for <unit> (<nodeId>)"`.
- **Cache miss**: proceed with live MCP calls in Step 4 and write the cache file after collecting all three responses.

The cache file is a JSON object:
```json
{
  "fileKey": "...",
  "nodeId": "...",
  "tokenHash": "...",
  "cachedAt": "<ISO>",
  "variableDefs": { /* get_variable_defs response */ },
  "designContext": { /* get_design_context response */ },
  "screenshotPath": "<relative path to screenshot file, if saved locally>" 
}
```

If a cached `screenshotPath` is present and the file exists, use it for Step 6 visual confirmation instead of re-calling `get_screenshot`.

## Steps

### Step 1 — Build the token resolution map

Read theme CSS to build mechanical Figma → Tailwind lookups:

1. `headapps/nextjs-content-sdk/src/styles/themes/brand-a.css` — `--vxa-*` raw values
2. `headapps/nextjs-content-sdk/src/styles/themes/inline.css` — Tailwind theme variable mappings

Build three maps:

**Color map** — `Figma "color/{name}"` → `bg-{name}` / `text-{name}` / `border-{name}`. Foreground variants: `color/{name}-foreground` → `text-{name}-foreground`.

**Radius map** — `Figma "radius/{name}"` → `rounded-{name}`.

**Typography map** — `Figma "fontSize/{size}" + "lineHeight/{size}"` → the project's typography class (see `typography.instructions.md`). `Figma "fontWeight/{name}"` → `font-{name}`.

These maps are reused for every variant in this run.

### Step 2 — Drill into the component set under the playground container

The orchestrator passes `figmaNodeId` for the playground container. Navigate inside it to find the actual component set:

1. Locate the `COMPONENT_SET` (or, if the component isn't published as a set, the group of `COMPONENT`/`INSTANCE` frames whose names match the component name lowercased).
2. If no `COMPONENT_SET` exists and only one frame matches, it's a single-frame component (Card, Accordion). Skip variant enumeration; treat the leaf instance as the only variant.

**Always target the leaf instance node — never the playground container.** Container frames include header chrome, doc text, "View Docs" button, and padding wrappers — sizing/radius/color reads from them are wrong.

### Step 3 — Enumerate variants

For a `COMPONENT_SET`, list every child variant. Variant names use Figma's `Property=Value, Property2=Value2` convention — parse them into:

```
[
  { nodeId, props: { Size: 'default', Purpose: 'default', State: 'rest' } },
  { nodeId, props: { Size: 'sm',      Purpose: 'default', State: 'rest' } },
  ...
]
```

For a single-frame component, the list has one entry with empty `props`.

### Step 4 — For each variant: extract variables, design context, and screenshot

**If a cache hit was found in the Pre-check, skip to Step 4 item 4 (resolve values).** Use the cached `variableDefs` and `designContext` in place of fresh MCP responses. Only call `get_screenshot` for visual confirmation (Step 6) if no `screenshotPath` cache entry exists.

For each variant node (on cache miss), call MCP in this exact order:

1. **`get_variable_defs(fileKey, variantNodeId)` — MANDATORY, FIRST.**  
2. `get_design_context(fileKey, variantNodeId)` — structural reference only.  
3. `get_screenshot(fileKey, variantNodeId)` — **source of truth for shape verification.**

**After collecting all three responses (cache miss only), write the cache file:**

```bash
mkdir -p .solution/figma-cache/<fileKey>
# Write the JSON cache file at the path computed in Pre-check
```

4. Resolve every value using the maps from Step 1: Returns the named Figma variable bindings (e.g., `radius/default: 4`, `primary: #dc2626`, `fontSize/sm: 16`). These bindings are the **sole source of truth for tokens** — every variable returned here MUST resolve to its corresponding Tailwind class via the Step 1 maps. If `get_variable_defs` returns a key for a CSS property (radius, color, spacing, font), you MUST emit the matching token class; never override it from screenshot intuition or Code Connect.
2. `get_design_context(fileKey, variantNodeId)` — structural reference only.
   - **If the response is a Code Connect snippet** (`<CodeConnectSnippet>` wrapper, e.g., `<Button variant="default" size="default" />`), it provides ZERO token data. Treat it as integration metadata only. Do NOT infer classes from it. Do NOT treat its presence as a parity assertion (see "Code Connect handling" below).
   - **If the response is generated React+Tailwind**, use it as a structural reference for prop names and JSX shape, but still defer to `get_variable_defs` for every token value. Generated arbitrary-value classes (`rounded-[4px]`, `bg-[#dc2626]`) MUST be remapped to the matching named token (`rounded-default`, `bg-primary`).
3. `get_screenshot(fileKey, variantNodeId)` — **source of truth for shape verification, explicit height, padding ratios.** Use it to confirm the resolved classes look right, never to override `get_variable_defs`.
4. Resolve every value using the maps from Step 1:

   **Variable-bound values** (e.g., `color/popover`, `radius/default`, `fontSize/sm`): look up directly → single Tailwind class.

   **Raw (unbound) values**: find the **closest token** in the appropriate map:
   - Color: convert hex → OKLCH (use `node "$HOME/.claude/cli/bin/cli.js" color:convert --json "<hex>"`), find the token with smallest Euclidean distance in OKLCH space.
   - Spacing/radius/border-width: closest numeric token. Within ±1px of a token → use the token. Beyond ±1px → still use the closest, but flag in the report.
   - Font-size + line-height pairs: if matches a typography utility (within ±1px), emit only that single utility — never split into separate `text-*` + `leading-*`.
   - **Never emit arbitrary-value Tailwind classes** (`rounded-[7px]`, `bg-[#F4F4F4]`, `p-[18px]`) unless every token differs by more than the threshold; in that case, report as "no token match — kept as arbitrary".

5. Build per-variant intended classes:
   ```
   { Size: 'default', Purpose: 'default' }
   → 'h-11 min-h-10 min-w-10 px-4 py-2 rounded-default bg-primary text-primary-foreground'
   ```

### Step 4b — Generate a diff plan before applying changes (plan-only pass)

Before touching `filePath`, compute the intended diff mentally and check it against the token-resolution constraints. This avoids writes that would immediately fail the verification gate.

```bash
node "$HOME/.claude/cli/bin/cli.js" figma:sync-component --plan-only \
  --file <filePath> \
  --component <unit> \
  --variants-json '<per-variant intended classes JSON from Step 4>'
```

If `figma:sync-component --plan-only` is available, review its output:

- **No changes detected** → confirm via `get_screenshot` (Step 6) that the current file already matches. If it does, proceed directly to Step 7 (`component:complete --allow-stale-mtime`). If the screenshot shows drift, the plan-only check produced a false no-op \u2014 force-write the intended classes manually.
- **Changes detected** → review the diff. If any planned change would: rename a CVA key, alter a prop type, or touch JSX structure \u2014 remove it from the plan and document as a `knownIssue`. Apply the remaining changes in Step 5.

If `figma:sync-component --plan-only` is NOT available, skip this step and proceed to Step 5 directly.

### Step 5 \u2014 Update component classes (styling only)

Open `filePath`. Compare per-variant intended classes against the current CVA / `className` strings and update **only**:

- Tailwind utility classes in `className` and `cn()` calls
- CVA variant **values** in `cva()` (colors, spacing, typography, borders)
- CVA `defaultVariants` if Figma shows a different default
- CVA structure when a property varies across a different axis than where it currently lives (see CVA restructuring below)

**Do NOT change:**
- Component props or TypeScript types
- JSX structure or element hierarchy
- Imports (unless a new Tailwind plugin class requires it)
- Component API (exported names, prop signatures)
- Radix UI primitive usage or slot patterns
- **CVA variant keys themselves** — if a Figma token was renamed (old `tertiary` color is now expressed via `on-primary`), keep the variant key (`tertiary`) and only remap the underlying class string. Renaming variant keys breaks every caller.

#### Typography pitfalls
- Never stack `leading-*` next to a typography utility that already includes line-height — check `typography.instructions.md`.
- Never stack `md:text-*` overrides on top of fluid typography utilities.

#### Sizing pitfalls
- When Figma reports both an explicit height (`h-11`) and a minimum (`min-h-10`, `min-w-10`), emit **both**.

#### CVA restructuring
When Figma shows a property (e.g., `border-radius`) varying across a CVA axis (e.g., `size`) but the code has it in a different axis or the base string:
1. **Detect:** compare Figma values for the property across all variants in each axis.
2. **Move:** remove from current location, add to each variant value in the axis where it varies.
3. Restructure only when Figma clearly shows different values per variant. If all variants share a value, keep it in the shared base.

### Step 6 — Verify changes

1. No TypeScript errors in `filePath`.
2. No removed exports / changed APIs / renamed CVA variant keys.
3. Every color class used (`bg-popover`, `bg-secondary`, …) has a backing CSS variable in `inline.css` — check via the resolution map from Step 1.
4. Every typography class used exists in the project's typography system (check `typography.instructions.md`).
5. **Variable-binding parity gate (BLOCKING).** For every variant, cross-check `get_variable_defs` output against the final class list:
   - If `radius/{name}` was returned → output MUST contain `rounded-{name}` (or `rounded-{name} ` somewhere in the resolved CVA path for that variant). `rounded-full` is only allowed when `get_variable_defs` returned `radius/full`.
   - If `color/{name}` (or a foreground variant) was returned → output MUST contain the matching `bg-{name}` / `text-{name}` / `border-{name}`.
   - If `fontSize/{size}` + `lineHeight/{size}` was returned → output MUST contain the matching typography class (never split utilities).
   - If `spacing/{n}` was returned for padding/gap → output MUST contain the matching `p-*` / `gap-*` / etc.
   - **Any mismatch is a hard fail.** Re-edit the file before exiting. Do NOT call `component:complete` while a mismatch remains. If a mismatch cannot be reconciled (e.g., the token doesn't exist in `inline.css`), record the gap as a `knownIssue` via `node "$HOME/.claude/cli/bin/cli.js" design-system:state issue:add` and use `component:skip` with `--reason "variable-binding mismatch: <details>"`.
6. **Visual confirmation (always run, even when no edits were made):** for at least one variant, re-call `get_screenshot` and eyeball the resulting class list against the screenshot for height, padding, radius. JSON parity is not enough — sizing and shape must be visually verified. **Do NOT skip this step on a "no changes required" verdict** — false-positive parity (see Known false-positives below) is the most common failure mode of this skill, and the screenshot diff is the only catch.

### Known false-positives (parity check pitfalls)

The token-resolution map (Step 1) compares Tailwind class strings to Figma values. Several patterns cause the worker to declare parity when the rendered output actually differs:

| Pattern | Why it fools the check | Required fix |
|---|---|---|
| `rounded-full` (9999px) vs Figma `radius/default` (4px) | Both classes "set a radius" — string presence ≠ value match. | Resolve the Tailwind class to its computed pixel value via `inline.css` before comparing. |
| `rounded-full` vs Figma `radius/full` (9999px) on a circular element (avatar, slider thumb) | Same class string, but ambiguous because `radius/full` can map to either `rounded-full` OR a fully-pill `rounded-default` at small sizes. | Always confirm via screenshot — never trust class-string match alone. |
| Spacing tokens with the same numeric value but different intent (`p-2` vs `gap-2`) | The worker may match on numeric value without checking which CSS property Figma is setting. | Read the Figma property name (padding/gap/margin) explicitly before mapping. |
| Custom typography classes — the worker doesn't know what size they expand to | "It's a typography class, must be right." | Resolve via the theme CSS and `typography.instructions.md` to the actual `font-size` + `line-height` and compare. |

**When in doubt, write the change.** A diff that re-asserts the same class is harmless; a false no-op leaves drift in the codebase.

### Code Connect handling

If Figma's Code Connect for this component imports from the file you are about to edit (e.g. `import { Button } from "./button"`), do **NOT** treat that as "the file is canonical, no work needed." Code Connect declares the file is the *integration target* — your job is still to verify every variant's classes match the Figma design. Treat Code Connect as documentation, not as a parity assertion.

**Critical:** when `get_design_context` returns a Code Connect snippet (recognizable by the `<CodeConnectSnippet>` wrapper), the response contains **no token data, no class hints, and no design properties** — just the connected component's prop values. You MUST get all token values from `get_variable_defs` (Step 4.1). Inferring classes from a Code Connect-only response is the documented root cause of the `rounded-full` parity bug; the variable-binding gate (Step 6.5) exists to catch this regression.

### Step 7 — Move the unit into a terminal list

Pick **one** of the three terminal outcomes and write it via the dedicated CLI. Never edit `design-system-state.json` directly; never use `node --input-type=module` heredocs.

**Success → `completed`** (with mtime guard — refuses if `filePath` was not modified during this phase):

```
node "$HOME/.claude/cli/bin/cli.js" design-system:state component:complete \
  --name <unit> \
  --file <relative/path/to/component.tsx> \
  --variants <N> \
  --summary "<one-sentence changes summary>" \
  --substitutions <N>
```

Optional flags: `--screenshot-diff <path>`, `--force` (overwrite an existing terminal record; logs a warn known-issue), `--allow-stale-mtime` (skip the mtime guard — tests only), `--phase-started-at <ISO>` (override the guard reference; defaults to `phases.baseComponents.startedAt`).

**Could not match Figma to code (skip permanently for this run) → `skipped`:**

```
node "$HOME/.claude/cli/bin/cli.js" design-system:state component:skip \
  --name <unit> \
  --reason "<why>"
```

**Hard failure (e.g., file edit produced TS errors and could not be reconciled) → `failed`:**

```
node "$HOME/.claude/cli/bin/cli.js" design-system:state component:fail \
  --name <unit> \
  --reason "<why>"
```

After moving the unit, check whether all `discovered` entries are now terminal (in `completed`/`skipped`/`failed`). If yes, also mark the phase complete:

```
node "$HOME/.claude/cli/bin/cli.js" design-system:state set --phase baseComponents --status complete
```

### Step 8 — Report

```
Phase 1.8b — <unit>:
  • Variants enumerated: <N>
  • Updated classes: <summary>
  • Closest-token substitutions: <N>
  • No-token-match (kept arbitrary): <list, if any>
  • Visual confirmation: <variant name> matches <yes | drift: ...>
  • State: moved to <completed | skipped | failed>
```

## Hard rules

1. **One component per dispatch.** Never sync more than the `unit` passed by the orchestrator.
2. Never edit theme CSS, instruction docs, or other components — only the file at `filePath`.
3. Always move `unit` into one of the three terminal lists before exiting. The orchestrator refuses to retry if state did not advance.
4. Never rename CVA variant keys. Never change component APIs.
5. JSON-class-only changes — TypeScript types, JSX structure, and props stay untouched.
6. **State-write assertion (exit gate).** Before returning your Step 8 report, run `node "$HOME/.claude/cli/bin/cli.js" design-system:state next --json` and confirm the `unit` no longer appears as the next pending component. If it does, the state write failed — attempt the CLI command again before exiting. Do not return a success report without this confirmation.
