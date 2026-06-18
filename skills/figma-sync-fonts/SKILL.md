---
name: figma-sync-fonts
description: "Phase 1.5 of the design-system sync pipeline. After tokens are written, detect Google fonts referenced by the generated typography tokens and update FontContext.tsx accordingly. Dispatched by the design-system-sync skill. Do NOT invoke directly."
model: sonnet
effort: medium
---

# Figma Sync Fonts

One unit of the Ralph loop driven by the `design-system-sync` skill. Reads the freshly written theme CSS, classifies each font family as Google or local, updates `FontContext.tsx` for any new Google fonts, and marks `phases.fonts` complete.

## Inputs

- `fileKey` — passed by orchestrator (informational; not strictly required for this skill).
- `.solution/collections/tailwind-css-classes.json` — written by `figma-fetch-collections` (`fetch` phase). The `fonts:detect` CLI reads this to supplement `var(--g-font-*)` passthrough values. The Pre-check gate confirms this file exists before proceeding.
- Theme CSS files — `headapps/nextjs-content-sdk/src/styles/themes/brand-*.css` — written by `figma-extract-tokens` (`tokens` phase). The Pre-check gate confirms `phases.tokens.status === "complete"` and the fileKey header matches before any font detection runs.

## Pre-check

Read `.solution/design-system-state.json`. Confirm `phases.tokens.status === "complete"` AND `phases.fetch.status === "complete"` — if either is not, stop with: `"Cannot run figma-sync-fonts before phases.fetch and phases.tokens are complete."` (Defensive — the orchestrator should not dispatch this skill out of order, but the gate is cheap.)

Confirm `.solution/collections/tailwind-css-classes.json` exists. If missing, stop with: `"Required collection file tailwind-css-classes.json is missing. Re-run the fetch phase."`

### FileKey freshness check

Before reading font families from CSS, verify that at least one `brand-*.css` file in `headapps/nextjs-content-sdk/src/styles/themes/` has a `@figmaFileKey` header matching `state.fileKey`. If none match, stop with: `"Theme CSS files are stale (fileKey mismatch). Re-run the tokens phase before fonts."` — this prevents reading font families from a previous project's CSS.

## Steps

### Step 1 — Detect font families

Run:

```
node "$HOME/.claude/cli/bin/cli.js" fonts:detect
```

This emits JSON with `{ google, local, bySource, byBrandRole }`. The detector:

1. Reads `--vxa-font-family-*` declarations from `headapps/nextjs-content-sdk/src/styles/themes/brand-*.css`.
2. For any brand whose CSS values are `var(--g-font-*)` passthroughs (the writer's default after `figma:write-theme-files`), supplements that brand from `.solution/collections/tailwind-css-classes.json` — specifically the `fontFamily/*` STRING variables under the brand's mode in that collection's `variables` map.
3. Classifies every detected family as `google` (in the bundled list, including Poppins, Inter, Open Sans, DM Sans, IBM Plex Sans, Lato, etc.) or `local`.

Use:
- `byBrandRole[<bareSlug>][<role>]` — authoritative per-brand, per-role family. This is what you write into `FontContext.tsx`'s brand-switch block. Roles: `heading`, `body`, `accent`, `informational`.
- `bySource[brand-<slug>.css]` — per-brand de-duplicated family list (handy for sanity checks).
- `google` / `local` — flat classification across all brands.

Do **not** fall back to scraping `typography.instructions.md` — `byBrandRole` is the source of truth.

Flags:
- `--brand a b` — restrict to specific brand slugs
- `--google "My Font"` / `--local "My Font"` — override classification
- `--no-figma-tokens` — disable the figma-tokens fallback (debug only)

Normalize for `next/font/google` import matching: `Open Sans` → `Open_Sans`, `DM Sans` → `DM_Sans`, etc. (spaces and hyphens become `_`).

### Step 2 — Classify (already done by `vxa fonts:detect`)

The `google` and `local` arrays returned by `vxa fonts:detect` are the classification. No additional probing required.

If a name lands in `local` but you know it's a Google font, re-run with `--google "Name"` to override.

### Step 3 — Update FontContext when Google fonts are detected

If any role uses a Google font, update `headapps/nextjs-content-sdk/src/contexts/FontContext.tsx` following the existing pattern:

1. Add `next/font/google` imports for newly required families. Don't remove existing imports unless they become unused.
2. Add font loader constants for each new family with the existing option shape (`weight`, `variable`, `subsets`, `display`).
3. Keep role variable names consistent:
   - heading → `--g-font-heading`
   - body → `--g-font-body`
   - accent → `--g-font-accent`
   - informational → `--g-font-informational`
4. Update `FontContextType` unions to include new font constants.
5. Preserve the brand-switch structure in `FontProvider`:
   - default assignment for non-`brand-a`
   - override inside `if (theme === 'brand-a') { ... }`
   - if both themes share the same family for a role, use one shared assignment.
6. Declare all 4 role variables (`heading`, `body`, `accent`, `informational`) with `let`, not `const` — any role may be reassigned in the brand-switch block.
7. Keep the `cn(body.variable, heading.variable, accent.variable, informational.variable)` usage unchanged.

For `local` fonts, append a TODO comment in FontContext describing what the developer needs to wire via `next/font/local`. Do not invent local font configs.

### Step 4 — Verify

After editing, confirm:
- `FontContext.tsx` compiles without type errors.
- All referenced font constants are imported and used.
- Role-to-variable mapping is intact.

### Step 5 — Update the state file

Build the result fields and write them via the CLI:

```
node "$HOME/.claude/cli/bin/cli.js" design-system:state set --phase fonts --status complete \
  --field googleFonts='["Open Sans"]' \
  --field localFonts='[]' \
  --field fontContextUpdated=true
```

(`--field` values are JSON-decoded when possible — pass JSON arrays/booleans verbatim.)

If no Google fonts were detected and FontContext was not modified, set `fontContextUpdated=false` and still mark the phase `complete`.

### Step 6 — Validate generated CSS

Before advancing the phase to `complete`, run:

```
node "$HOME/.claude/cli/bin/cli.js" audit:generated-css --themes
```

If any **errors** are reported (e.g. `[object Object]` or invalid `oklch()` introduced by an upstream regression), do NOT mark the phase complete. Surface the output and stop. The `state set --status complete` command will refuse the transition automatically when errors exist.

### Step 7 — Report

```
Phase 1.5 — Fonts:
  • google fonts: <list>
  • local fonts:  <list>
  • FontContext:  updated | no changes required
```

## Hard rules

1. Never write theme CSS or instruction docs. That's Phase 1 (`figma-extract-tokens`).
2. Never call Figma MCP tools. Font data is read from `.solution/collections/tailwind-css-classes.json` (written by `figma-fetch-collections`) plus `themes/brand-*.css`. No live Figma calls.
3. Always advance `phases.fonts` to `complete` (or `failed`) before exiting.
