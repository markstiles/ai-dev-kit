---
name: figma-sync-text-utility
description: "Phase 1.7 of the design-system sync pipeline. Generates `text-vxa.css` (responsive text utilities) from the Figma 'Tailwind CSS Font Classes' collection. Dispatched by the @DesignSystem orchestrator. Do NOT invoke directly."
model: sonnet
effort: medium
deprecated: true
---

# Figma Sync Text Utility

One unit of the Ralph loop driven by `@DesignSystem`. Builds `headapps/nextjs-content-sdk/src/styles/text-vxa.css` so each `text-vxa-{size}` class resolves to different `--vxa-font-size-*` / `--vxa-line-height-*` vars per breakpoint, then marks `phases.textUtility` complete with an audit-gate result.

## Inputs

- `fileKey` — Figma file key (passed by orchestrator)

## Pre-check

Read `.solution/design-system-state.json`. Confirm `phases.tokens.status === "complete"` AND `phases.fetch.status === "complete"`. Stop if either is not.

Confirm `.solution/collections/tailwind-css-font-classes.json` and `.solution/collections/tailwind-css-classes.json` both exist and are non-empty. Stop if either is missing with: `"Required collection file <name> is missing or invalid. Re-run the fetch phase."` Do NOT call Figma MCP tools as a fallback.

## Steps

### Step 1 — Read the "Tailwind CSS Font Classes" collection

Read `.solution/collections/tailwind-css-font-classes.json`. Build the in-memory `{ modes, variables }` shape from the file's `modes` array and `variables` map. The shape downstream consumers expect is identical to what the previous Path A produced — only the source moved from a live MCP call to a local disk read.

Capture the file's per-collection hash (recorded in `phases.fetch.collections["tailwind-css-font-classes"].hash`) into `$FONT_CLASSES_HASH` for the post-write state record.

### Step 2 — Build the breakpoint configuration

Derive breakpoints from Figma's `breakpoint/*` variables — never hardcode pixel values.

1. Read the `breakpoint/*` FLOAT variables from `.solution/collections/tailwind-css-classes.json` (the same source the `tokens` phase uses). Build a lookup `{ xs: 402, sm: 704, md: 834, lg: 1024, xl: 1280, ... }` (px values, keys are the suffix).
2. List all mode names from the collection (e.g., `["XS, SM", "MD, LG", "XL, 2XL, 3XL"]`).
3. Viewport label order: `XS < SM < MD < LG < XL < 2XL < 3XL`.
4. Sort modes by the smallest viewport label. The smallest is the **mobile-first default** (no media query).
5. For every other mode, find the smallest label, lowercase it, look up `breakpoint/<label>` for the px value, convert px → rem (÷ 16).
6. **Validate:** if any mode label has no matching `breakpoint/<label>` variable, stop with: `"Mode '<label>' has no matching breakpoint/<label> variable in Figma. Add the breakpoint variable or confirm the mode-to-breakpoint mapping manually."`

### Step 3 — Generate `text-vxa.css`

Write `headapps/nextjs-content-sdk/src/styles/text-vxa.css` using the `@utility` syntax. Include a header comment with `@figmaFileKey` and `@generatedDate`.

```css
/*
VXA Text Styles — AUTO-GENERATED from Figma "Tailwind CSS Font Classes" collection
@figmaFileKey {fileKey}
@generatedDate {ISO date}

Do not edit manually — run init-design-system to regenerate from Figma.

{mapping table — mode → breakpoint rem from Step 2}

Breakpoint media queries are omitted when both font-size and line-height are
identical to the previous breakpoint (eliminates dead CSS).
*/

@utility text-vxa-{size} {
  font-size: var(--vxa-font-size-{mobile-value});
  line-height: var(--vxa-line-height-{mobile-value});

  /* Use the rem value derived from breakpoint/md in Figma — NOT a hardcoded 768px */
  @media (min-width: {md-rem-from-figma}) {
    font-size: var(--vxa-font-size-{md-value});
    line-height: var(--vxa-line-height-{md-value});
  }

  @media (min-width: {xl-rem-from-figma}) {
    font-size: var(--vxa-font-size-{xl-value});
    line-height: var(--vxa-line-height-{xl-value});
  }
}
```

Rules:
- Preserve the `@utility` syntax (Tailwind v4 custom utilities).
- One `@utility` block per `text-vxa-{size}`.
- **Omit a breakpoint's `@media` block when BOTH its font-size AND line-height match the previous breakpoint.**
- If all breakpoints match, emit only the base declaration.
- Substitute the rem values computed in Step 2 — never `768px` or `1280px`.

### Step 4 — Audit gate (validate variable references)

Mechanically verify every `var(--vxa-*)` reference in the generated file exists as a declaration in the theme CSS.

```js
const fs = require('fs');
const css = fs.readFileSync('headapps/nextjs-content-sdk/src/styles/text-vxa.css', 'utf8');
const theme = fs.readFileSync('headapps/nextjs-content-sdk/src/styles/themes/brand-a.css', 'utf8');
const refs = [...new Set((css.match(/var\((--vxa-[^)]+)\)/g) || []).map(m => m.slice(4, -1)))].sort();
const decls = new Set((theme.match(/--vxa-(?:font-size|line-height)-[^:;\s]+/g) || []));
const missing = refs.filter(r => !decls.has(r));
if (missing.length) console.error(JSON.stringify({ missing }));
else console.log(JSON.stringify({ refs: refs.length }));
```

If `missing.length > 0` → **stop**, do not advance the phase, and surface the missing refs. The state must record the failure:

```
vxa design-system:state set --phase textUtility --status failed \
  --field errorMessage='Audit gate failed: missing CSS var declarations' \
  --field 'auditGate.command=vxa audit:token-refs' \
  --field auditGate.passed=false \
  --field 'auditGate.missingRefs=["--vxa-font-size-xxx","--vxa-line-height-xxx"]'
```

### Step 5 — Update the state file (success path)

```
vxa design-system:state set --phase textUtility --status complete \
  --field outputFile=headapps/nextjs-content-sdk/src/styles/text-vxa.css \
  --field lastFontClassesHash="$FONT_CLASSES_HASH" \
  --field 'breakpoints={"md":"52.125rem","xl":"80rem"}' \
  --field 'auditGate.command=vxa audit:token-refs' \
  --field auditGate.passed=true \
  --field 'auditGate.missingRefs=[]'
```

Where `$FONT_CLASSES_HASH` is the value captured from `phases.fetch.collections["tailwind-css-font-classes"].hash` during pre-check. Recording it here is what enables the orchestrator's dirty-check guard to skip future `textUtility` runs when the source collection hasn't changed.

Substitute the actual breakpoint map computed in Step 2.

### Step 6 — Validate generated CSS

Before advancing the phase to `complete`, run:

```
node "$HOME/.copilot/cli/bin/cli.js" audit:generated-css --text-utility
```

If any **errors** are reported (missing `font-size`/`line-height`, `[object Object]`, etc.), do NOT mark the phase complete. Surface the validation output to the user and stop. The `node "$HOME/.copilot/cli/bin/cli.js" design-system:state set --phase textUtility --status complete` command will refuse the transition automatically when error-severity findings exist in `text-vxa.css`.

### Step 7 — Report

```
Phase 1.7 — Responsive text utilities:
  • text-vxa.css: <N> utilities generated
  • Source: .solution/collections/tailwind-css-font-classes.json
  • Breakpoints (from Figma): <mode → rem>
  • Redundant blocks omitted: <N>
  • Audit gate: <PASS | FAIL — list missing refs>
```

## Hard rules

1. Never hardcode breakpoint pixel values — always derive from `breakpoint/*` in `.solution/collections/tailwind-css-classes.json`.
2. Never write a file with invalid var references — the audit gate is blocking.
3. Always advance `phases.textUtility` to `complete` or `failed` before exiting.
4. Do not touch theme CSS or instruction docs. This skill writes one file: `text-vxa.css`.
5. Never call Figma MCP tools. Font-class data is read from `.solution/collections/tailwind-css-font-classes.json` (written by `figma-fetch-collections`).
