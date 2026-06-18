---
name: figma-sync-base-component-discover
description: "Standalone skill — discovers base components on the Figma 'ShadCN' page, matches each to a code file under src/components/vxa/ui/, and populates phases.baseComponents.discovered in the state file. Run before figma-sync-base-component."
model: sonnet
effort: medium
---

# Figma Sync Base Component — Discover

One unit of the Ralph loop driven by `design-system-sync`. Runs **once per pipeline run**. Lists every base component on the Figma "ShadCN" page, matches each to a code file under `src/components/vxa/ui/` (or `image/`), and writes the `discovered` array to the state file. Per-component sync runs in subsequent loop iterations via `figma-sync-base-component`.

## Inputs

- `fileKey` — Figma file key (passed by orchestrator)

## Pre-check

Read `.solution/design-system-state.json`. Confirm:
- `phases.baseComponents.discovered.length === 0` — if non-empty, the discover step already ran. Stop with `"baseComponents.discovered already populated (<N> entries). Use 'node "$HOME/.claude/cli/bin/cli.js" design-system:state set --phase baseComponents --status pending --force' to redo."` and exit without changing state.

## Steps

### Step 1 — Find the "ShadCN" page in Figma

Call `get_metadata(fileKey)` and find the page named `ShadCN` (case-insensitive). Record its node ID.

If not found, ask the user: `"I can't find a page named 'ShadCN' in the Figma file. What is the page name for the base component designs?"` — accept the answer and use that page.

If the user has no such page → mark the phase `skipped` with reason `"no shadcn page in figma file"` and exit:

```
node "$HOME/.claude/cli/bin/cli.js" design-system:state set --phase baseComponents --status skipped \
  --field errorMessage='no shadcn page in figma file'
```

### Step 2 — List child layers (playground containers)

List the page's child layers. Each top-level layer is typically a **playground container** — a doc-page frame wrapping the actual component plus header chrome, padding, and a "View Docs" button. It is NOT the component itself; later per-component dispatch must drill into the component set.

For each layer, record:
- `name` — the Figma layer name
- `figmaNodeId` — the layer's node ID (the orchestrator passes this to `figma-sync-base-component`)

### Step 3 — Match each layer to a code file

For each layer:
1. Normalize the layer name: lowercase, remove spaces (`Aspect Ratio` → `aspectratio`).
2. Match against `headapps/nextjs-content-sdk/src/components/vxa/ui/*.tsx` (also normalized).
3. Apply the alias map for non-obvious matches:
   ```
   "Aspect Ratio" → src/components/vxa/image/ImageWrapper.tsx
   ```
4. Categorize:
   - **Styleable** — file uses `cva()`, `cn()`, or has Tailwind utility classes in `className` strings → include in the discovered list.
   - **Functional-only** — wrapper with no visual styling (e.g., ImageWrapper) → add to `skipped` with reason `"functional wrapper, no styling to update"`.
5. **Exclude**: `Sheet`, `Sidebar`, `Dialog`, `DropdownMenu`, and other complex overlay/layout components. Add to `skipped` with reason `"excluded — complex overlay/layout"`.
6. Layers with no matching code file → add to `skipped` with reason `"new in figma — no matching code file at src/components/vxa/ui/<name>.tsx"`. The user can decide later whether to add the file.

### Step 3b — Validate node selection (avoid mis-mapping)

Before recording a `figmaNodeId`, validate it actually contains the component (not an unrelated playground frame that visually includes the component as a sample):

1. Call `get_design_context(fileKey, figmaNodeId)` and inspect the response.
2. The response must reference a `COMPONENT_SET` whose name matches the layer name (case-insensitive). If the top-level node is `Popover` but the response is dominated by a `Button` instance — the wrong node was picked.
3. **Dedupe by `(name, filePath)` pair** before writing. If two layers map to the same code file, keep only the one whose `get_design_context` response best matches the component name and discard the others (record them in `skipped` with reason `"duplicate playground frame for <name>"`).

This step prevents the most common discovery bug: a containing frame (e.g., a Popover example that happens to render a Button) being recorded as the Button node.

### Step 4 — Write the discovered list to the state file

Sort the styleable component list before writing: **Button must be first**, followed by the remaining components in Figma page order. Button is the most fundamental VXA base component and establishes the token resolution pattern for all others.

For each styleable component, append to `discovered`:
```json
{ "name": "Button", "filePath": "headapps/nextjs-content-sdk/src/components/vxa/ui/button.tsx", "figmaNodeId": "1:234" }
```

Write the full list at once via:

```
node "$HOME/.claude/cli/bin/cli.js" design-system:state set --phase baseComponents --status in-progress \
  --field 'discovered=[{"name":"Button","filePath":"headapps/nextjs-content-sdk/src/components/vxa/ui/button.tsx","figmaNodeId":"1:234"}, ...]' \
  --field 'skipped=[{"name":"Sheet","reason":"excluded — complex overlay/layout"}, ...]'
```

JSON-encode the arrays carefully — `--field` parses values as JSON when possible.

### Step 5 — Report

```
Phase 1.8a — Base component discovery:
  • ShadCN page found: <yes | no — used user-provided page '<name>'>
  • Discovered: <N> styleable components
  • Skipped:    <M> (functional / excluded / no code file)
  • Discovered list:
      <component> → <filePath>   (figmaNodeId: <id>)
      ...
  • Skipped list:
      <component> — <reason>
      ...
```

## Hard rules

1. Run **once**. Refuse to re-run when `discovered` is already populated.
2. Never sync a component here — only discover. Per-component sync is `figma-sync-base-component`.
3. Always target the playground container's `figmaNodeId` (the per-component skill drills into the component set itself).
4. Never advance `phases.baseComponents` to `complete` from this skill. Status moves to `in-progress` (or `skipped` if no ShadCN page).
