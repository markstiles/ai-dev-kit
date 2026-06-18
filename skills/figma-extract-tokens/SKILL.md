---
name: figma-extract-tokens
description: "Phase 1 of the design-system sync pipeline. Transforms `.solution/collections/*.json` (written by figma-fetch-collections) into VXA theme CSS files. **No Figma access.** Dispatched inline by the `design-system-sync` orchestrator, or invoked standalone — requires `.solution/collections/*.json` to be pre-fetched by `figma-fetch-collections` before standalone use."
---

# Figma Extract Tokens

Transforms raw Figma collection JSON (written by `figma-fetch-collections`) into VXA theme CSS files consumed by the application at runtime. **No Figma connection.** No instruction docs — those are generated later by `generate-component-rules`.

The CLI writer is always run in full — there is no Bootstrap vs Sync distinction. Whether or not theme CSS files already exist on disk, the writer MUST always be invoked from scratch. **Never patch, hand-edit, or update only a subset of CSS variables in existing files.**

The input is always the same: the three required JSON files in `.solution/collections/` (`color-theming.json`, `color-semantics.json`, `tailwind-css-classes.json`) written by the upstream `figma-fetch-collections` skill. This skill never calls Figma MCP tools.

Execute every step below autonomously. Do not just describe the steps — run the tools, read the output, and write the files.

---

## State binding (when invoked by the design-system-sync orchestrator)

This skill is the `tokens` phase of the `design-system-sync` Ralph loop. When invoked by the orchestrator:

1. **Pre-check:** read `.solution/design-system-state.json`. Confirm `phases.fetch.status === "complete"`. Pull `docsDir` and `fileKey` from the state file (these override anything in `project-config.json` if they differ). Capture `phases.fetch.collectionsHash` for use in the post-write state record.
2. **Set status to `in-progress`** before doing any work:
   ```bash
   node "$HOME/.claude/cli/bin/cli.js" design-system:state set --phase tokens --status in-progress
   ```
3. **Post-write:** after Step 5 (sync) and the unit guard in Step 3 succeed, run **Step 7 — Update the state file** below to record `tokenHash`, `themeFiles`, `instructionFiles`, and the audit gate result.

When invoked **directly** by a user (legacy / standalone mode), skip the state-binding steps. Detect by checking whether `.solution/design-system-state.json` exists and whether `phases.fetch.status === "complete"` — if either is false, stop with: `"Token transform requires the fetch phase to have completed. Run the design-system-sync skill (ask Development to sync the design system) to fetch collections first."`

---

## Pre-flight

### Detect operation mode (reporting only — does NOT change execution path)

Check whether `headapps/nextjs-content-sdk/src/styles/themes/brand-*.css` exists and report what you found:

- **No existing files found** → report: `Bootstrap — creating theme CSS for the first time`
- **Existing files found** → report: `Sync — regenerating theme CSS from fresh collection data`

> **CRITICAL: Both branches run the exact same steps.** Existing theme files are NEVER a reason to skip Step 2, Step 3, or any audit gate. Finding existing files must NEVER cause you to patch a fileKey header, skip `vxa figma:write-theme-files`, or substitute manual checks for the real audit. The writer is idempotent — if the source data is unchanged, the output is byte-identical. Just run it.

> **Note:** This skill writes theme CSS only. Token instruction docs (`colors.instructions.md`, `spacing.instructions.md`, `typography.instructions.md`) are generated later by `generate-component-rules` so they can co-evolve with the actual component code that consumes them.

### Resolve paths

If invoked by `init-design-system`, use the `OUTPUT_DIR` passed explicitly. Otherwise:

- **Theme CSS**: Always `headapps/nextjs-content-sdk/src/styles/themes/`
- **Globals CSS**: Always `headapps/nextjs-content-sdk/src/styles/globals.css`

---

## Step 1 — Read collection JSON files

Read these files from `.solution/collections/`:

- `color-theming.json`
- `color-semantics.json`
- `tailwind-css-classes.json`

If any file is missing or unparseable → stop with: `"Required collection file <name> is missing or invalid. Re-run the fetch phase."` Do NOT attempt to fetch from Figma — that responsibility moved to `figma-fetch-collections`.

Build the same normalized structure that the previous cascade produced — the `collections[]` array with `name`, `modes`, `variables` — by reading each file's `collectionName`, `modes` array, and `variables` map. The shape downstream consumers expect is unchanged; only the source moved from a live MCP call to a local disk read.

### Normalized data shape

For reference, the in-memory structure built from the collection files looks like:

```json
{
  "collections": [
    {
      "name": "Color Semantics",
      "modes": ["brand-a", "brand-a-dark", "brand-b", "brand-b-dark"],
      "variables": [
        { "name": "color/primary", "resolvedType": "COLOR", "valuesByMode": { "brand-a": "#D1563C" } }
      ]
    }
  ]
}
```

Report the count of collections and total variables read so the user knows the input size.

### Categorize variables

Group all variables by `resolvedType` and name prefix:

| Prefix / Type | Category | Output target |
|---|---|---|
| `color/*` (COLOR) | colors | theme CSS + inline.css |
| `spacing/*` (FLOAT) | spacing | theme CSS + inline.css |
| `radius/*` or `border-radius/*` (FLOAT) | radii | theme CSS + inline.css |
| `fontSize/*` (FLOAT, plain) | typography — sizes | theme CSS + inline.css |
| `fontSize/*-min` + `fontSize/*-max` (FLOAT pair) | typography — fluid sizes | theme CSS (min, max + computed `clamp()`) + inline.css (var refs) |
| `fontFamily/*` or `font-family/*` (STRING) | typography — families | theme CSS + inline.css |
| `fontStyle/*` (STRING) | typography — styles | theme CSS |
| `fontWeight/*` or `font-weight/*` (FLOAT) | typography — weights | theme CSS + inline.css |
| `lineHeight/*` (FLOAT, single) | typography — line heights | theme CSS + inline.css. When paired with a fluid font-size pair, the px value is normalized to unitless and emitted as `--vxa-line-height-{name}`. **A `lineHeight/vxa-{size}` variable always emits `--vxa-line-height-vxa-{size}` into brand CSS and `--leading-vxa-{size}` into `inline.css` regardless of whether a paired `fontSize/vxa-{size}` exists** — it is a valid standalone utility. |
| `lineHeight/*-min` + `lineHeight/*-max` (FLOAT pair) | typography — fluid line heights | theme CSS (min/max unitless ratios + computed `clamp()`) + inline.css (var ref). Applied when both `-min` and `-max` variants exist for the same base name. |
| `letterSpacing/*` or `letter-spacing/*` (FLOAT) | typography — tracking | theme CSS + inline.css |
| `blur/*` (FLOAT) | blur | theme CSS + inline.css |
| `borderWidth/*` or `border-width/*` (FLOAT) | border widths | theme CSS + inline.css |
| `breakpoint/*` (FLOAT) | breakpoints | theme CSS + inline.css (as static rem literals) |
| `container/*` (FLOAT) | container widths | theme CSS + inline.css (as static rem literals) |
| `min-width/*` (FLOAT) | min-width scale | theme CSS + inline.css |
| `max-width/*` (FLOAT) | max-width scale | theme CSS + inline.css |
| `width/*` (FLOAT) | width scale | theme CSS + inline.css |
| `height/*` (FLOAT) | height scale | theme CSS + inline.css |
| `shadow/*` | shadows | visual reference only (no CSS var) |
| `disabled` (FLOAT) | disabled opacity | theme CSS + inline.css |

**Fluid typography pairs** — When `fontSize/` variables exist as complementary `-min` / `-max` pairs (e.g. `fontSize/heading-a-min` + `fontSize/heading-a-max`), the writer automatically:
1. Emits the individual `--vxa-font-size-{name}-min` and `--vxa-font-size-{name}-max` declarations.
2. Reads `breakpoint/sm` and `breakpoint/xl` from the token document to determine the viewport range. **Never hardcode these values** — they must come from the Figma `breakpoint/*` variables.
3. Computes the clamp formula: `slope = (maxSize − minSize) / (maxWidth − minWidth)`, `y = minSize − (slope × minWidth)`, and emits `--vxa-font-size-{name}-fluid: clamp(minRem, calc(yRem + slope×100vw), maxRem)`.
4. In `inline.css`, maps `--text-{name}: var(--vxa-font-size-{name})` so the Tailwind `text-{name}` utility is available. **Note:** Tailwind v4 uses `--text-*` as the font-size namespace (NOT `--font-size-*`) — `--font-size-*` generates no utility classes.
5. Emits `--vxa-line-height-{name}` as a **unitless** value using the three-pattern normalization below (evaluated in order for each fluid pair).
6. In `inline.css`, maps the companion variable `--text-{name}--line-height: var(--vxa-line-height-{name})` alongside the font-size entry. **Only emit this companion entry when a matching `fontSize/` variable exists for the same size** — a `lineHeight/` variable without a paired `fontSize/` must NOT produce a companion `--line-height` entry (there is no text utility class to attach it to). This is the Tailwind v4 **companion variable pattern** — defining `--text-{name}--line-height` (double-dash) causes Tailwind to embed `line-height` directly in the `text-{name}` utility class. **Note:** Do NOT also emit a standalone `--leading-{name}` for utilities that already include line-height — that would create a redundant separate utility and conflict with the companion value.

Components then use the **single-class pattern**: `text-{name}` (e.g. `text-heading-a`). The line-height is automatically included — no separate `leading-*` class is needed or correct.

### Line height pixel normalization (evaluated in order per fluid font-size pair)

Figma exports all variable values in pixels, not unitless ratios. The writer must convert to unitless before emitting CSS. Evaluate the three patterns below **in order** for each fluid pair:

#### Pattern 0 — No line height token (default fallback)
When **no** `lineHeight/{name}` token exists for the fluid pair, derive a default unitless line height from the max font size:

```
defaultUnitless = (maxFontSizePx + 8) / maxFontSizePx
// e.g., (48 + 8) / 48 = 56 / 48 ≈ 1.167
```

Emit:
```css
--vxa-line-height-{name}: 1.167; /* unitless — no unit suffix */
```

#### Pattern 1 — Single line height (`lineHeight/{name}`)
Divide the pixel line height by the **max font size** (also in px from Figma) to produce a unitless ratio:

```
unitless = lineHeightPx / maxFontSizePx
// e.g., 64px / 48px ≈ 1.333
```

Emit:
```css
--vxa-line-height-{name}: 1.333; /* unitless — no unit suffix */
```

#### Pattern 2 — Paired min/max line heights (`lineHeight/{name}-min` + `lineHeight/{name}-max`)
When **both** `-min` and `-max` line height variables exist for the same base name, apply the same clamp slope formula used for font sizes, operating on unitless ratios at each end:

```
unitlessMin = lineHeightMinPx / fontSizeMinPx
unitlessMax = lineHeightMaxPx / fontSizeMaxPx

slope             = (unitlessMax − unitlessMin) / (maxWidth − minWidth)
yAxisIntersection = unitlessMin − (slope × minWidth)
preferred         = yAxisIntersection + (slope × 100)vw
```

Emit:
```css
--vxa-line-height-{name}: clamp({unitlessMin}, calc({y} + {slope*100}vw), {unitlessMax});
```

> **Critical:** The emitted `--vxa-line-height-{name}` value must **never** have a `px`, `rem`, or any other unit suffix — only a bare number or a `clamp()` of bare numbers. CSS `line-height` with a unit creates a fixed value unrelated to font size; unitless creates a ratio relative to the element's computed font size.

**Breakpoints and containers** — Tailwind requires literal rem values for `@breakpoint`/`@container` queries (it cannot resolve `var()` refs). Write the computed rem value directly: `--breakpoint-md: 52.125rem` (derived from `breakpoint/md = 834px ÷ 16`). Do not write `var(--vxa-breakpoint-md)` for these two categories in `inline.css`.

**min-width, max-width, width, height** — These create custom Tailwind sizing utilities beyond the default scale. The Figma token name becomes the Tailwind suffix: `max-width/113` → `max-w-113`. Write as `var()` refs in `inline.css` like colors and spacing.

### Identify modes

From the variable collections, extract all unique mode names. Classify each:

| Mode name pattern | Classification |
|---|---|
| Contains "dark" | Dark variant of the base mode (e.g., `brand-a-dark` → dark variant of `brand-a`) |
| Everything else | Light/default mode → becomes a theme file |

Build a mode map:
```
brand-a       → brand-a.css (light)
brand-a-dark  → brand-a-dark.css (dark, inherits from brand-a)
brand-b       → brand-b.css (light)
brand-b-dark  → brand-b-dark.css (dark, inherits from brand-b)
```

---

## Step 2 — Write canonical token JSON

After Step 1 confirms the three required collection files are present, serialize them into the canonical union document `.solution/figma-tokens.json`. This file is the single source of truth that the deterministic writer consumes.

Use the normalizer's `--collections-dir` flag — it reads every `*.json` file in `.solution/collections/` and treats each as one collection:

```bash
node "$HOME/.claude/cli/bin/cli.js" figma:normalize-export \
  --collections-dir .solution/collections/ \
  --file-key <fileKey> \
  --theme-collections "Color Theming" "Color Semantics" \
  --output .solution/figma-tokens.json
```

The `--theme-collections` flag restricts which collections may register theme-mode bindings (i.e. generate a `themes/*.css` file per mode). Only color collections — `"Color Theming"` and `"Color Semantics"` — should produce theme files. Without this flag, any multi-mode collection (including `"Tailwind CSS Classes"` with breakpoint modes like `xs-sm`, `md-lg`, `xl-2xl-3xl`) would generate spurious theme files.

The canonical schema is defined in `packages/cli/src/figma/tokenSchema.ts`. Do not hand-construct it — always go through `figma:normalize-export`.

---

## Step 3 — Write VXA theme CSS files

**BLOCKING:** Theme CSS emission is delegated to the deterministic writer. Do NOT hand-write theme CSS, do NOT call `node` to generate CSS, do NOT use `sed`/`awk`/string templating to build theme files. The only sanctioned way to produce `themes/*.css` is the CLI command below. **If you find yourself constructing CSS variable strings or iterating token collections to write CSS properties, you are bypassing the writer — stop immediately.**

### Pre-flight check — writer available

Before writing any CSS, verify the CLI writer is available:

```bash
node "$HOME/.claude/cli/bin/cli.js" figma:write-theme-files --help
```

If this command fails, STOP and surface: `"CLI writer unavailable — cannot proceed. Do NOT write CSS manually."` Do not attempt to write theme files by any other means.

### Run the writer

```bash
node "$HOME/.claude/cli/bin/cli.js" figma:write-theme-files \
  --input .solution/figma-tokens.json \
  --output headapps/nextjs-content-sdk/src/styles/themes
```

The writer:
- Resolves modes per theme (brand-a, brand-a-dark, brand-b, brand-b-dark) and aliases (with cycle detection).
- Converts `{r,g,b,a}` to OKLCH using the canonical `hexToOklch()` utility.
- Converts pixel values to rem at base 16 (configurable via `--rem-base`).
- Maps `fontFamily/*` to `var(--g-font-*)` runtime variables (prefix configurable via `--font-runtime-prefix`).
- Emits one file per theme plus `inline.css` (the Tailwind v4 `@theme inline` bridge).
- Produces byte-identical output for byte-identical input — re-running with no JSON change yields zero diff.

Use `--dry-run` to preview which files would change before committing. Use `--themes brand-a,brand-a-dark` to scope a partial sync (e.g. when only a subset of brands is in the extraction).

The writer's selector convention, file headers, ordering, and the `inline.css` mapping rule (`--vxa-{name}` → `--{name}`) are owned by `packages/cli/src/figma/cssEmitter.ts` and `inlineEmitter.ts`. To change formatting or naming, change the writer + its golden tests — never patch the generated CSS by hand.

### Selective write — out-of-scope themes

The writer only emits themes present in the canonical JSON's `modes` map. Theme files in the output directory whose base name is NOT in that map are left untouched (e.g. `brand-c.css` from a different source survives a `brand-a/b` extraction). No additional gating is required from this skill.

Report the writer's stdout to the user — it lists every file written and skipped.

### Update `globals.css` imports

Read `globals.css` and ensure all in-scope theme files are imported. Add missing imports for newly created theme files. Do not remove imports for out-of-scope themes — they belong to a different source. Do not reorder or modify anything below the import block.

```css
@import "tailwindcss";
@import "./themes/brand-a.css";
@import "./themes/brand-a-dark.css";
@import "./themes/brand-b.css";
@import "./themes/brand-b-dark.css";
@import "./themes/inline.css";
@import "./text-vxa.css";
```

### Post-write validation — fileKey gate

After the writer completes, verify the `@figmaFileKey` header in each in-scope theme file matches the active `fileKey` from the state file. This catches the case where the writer ran but produced stale headers (e.g. wrong `--file-key` was passed to the normalizer).

```js
// Run with node
const fs = require('fs');
const path = require('path');
const state = JSON.parse(fs.readFileSync('.solution/design-system-state.json', 'utf8'));
const expected = state.fileKey;
const themesDir = 'headapps/nextjs-content-sdk/src/styles/themes';
const stale = [];
for (const file of fs.readdirSync(themesDir)) {
  if (!file.endsWith('.css')) continue;
  const css = fs.readFileSync(path.join(themesDir, file), 'utf8');
  const match = css.match(/@figmaFileKey\s+(\S+)/);
  if (!match || match[1] !== expected) {
    stale.push({ file, found: match ? match[1] : 'MISSING', expected });
  }
}
if (stale.length) {
  console.error('FAIL — stale fileKey headers:', JSON.stringify(stale, null, 2));
  process.exit(1);
} else {
  console.log('All theme files have correct @figmaFileKey');
}
```

If any files fail this check, do NOT mark the phase as `complete`. Set `phases.tokens.status` to `failed` with an error message describing the stale files and surface the failure to the orchestrator.

### Post-write validation — CLI bypass detection gate

After the fileKey gate passes, scan every in-scope brand CSS file for evidence it was hand-generated rather than emitted by the CLI writer:

```js
// Run with node — immediately after the fileKey gate
const WRITER_HEADER = 'Generated by vxa figma:write-theme-files';
const bypass = [];
for (const file of fs.readdirSync(themesDir).filter(f => /^brand-.+\.css$/.test(f))) {
  const abs = path.join(themesDir, file);
  const css = fs.readFileSync(abs, 'utf8');
  // Wrong header — agent wrote the file directly
  if (!css.slice(0, 600).includes(WRITER_HEADER)) {
    bypass.push({ file, reason: 'Missing CLI writer header' });
  }
  // "/" in custom property names — raw Figma variable names leaked into CSS
  if (/--[\w][\w-]*\//.test(css)) {
    bypass.push({ file, reason: 'CSS custom property names contain "/" (hand-generated variable names)' });
  }
}
if (bypass.length) {
  console.error('FAIL — CLI writer bypass detected:', JSON.stringify(bypass, null, 2));
  process.exit(1);
} else {
  console.log('CLI writer bypass check passed');
}
```

If any bypass violations are found, do NOT mark the phase as `complete`. Set `phases.tokens.status` to `failed` with errorMessage `"CLI writer bypass detected — theme CSS was hand-generated"` and surface the findings to the orchestrator.

The legacy unit guard (px-leak / `[object Object]` scan) is no longer required — the deterministic writer's converters cannot emit either failure mode, and the conditions are covered by the writer's unit tests.

---

## Step 4 — Notes on re-runs (both modes)

The deterministic writer (Step 3) is idempotent — re-running with unchanged input produces zero diff, and re-running with changed input produces only the necessary updates. There is no manual diff/merge logic to perform. Always run `vxa figma:write-theme-files` regardless of whether theme files already exist.
Writer is always run in full (no sync-mode shortcut)

The CLI writer (`vxa figma:write-theme-files`) is deterministic and idempotent regardless of whether theme CSS files exist on disk. There is no manual diff/merge step — always run the writer as described in Step 3
## Step 5 — Report

```
✅ Design tokens transformed from .solution/collections/

Mode: [bootstrap (first run) / sync (regenerated from fresh data)]
Source: .solution/collections/ ([N] collection files, [M] total variables)

Figma collections processed:
  • [Collection Name] — [N] variables, modes: [mode1, mode2, ...]

Theme CSS files:
  • themes/brand-a.css — [N] variables [created / updated (M changed, K added)]
  • themes/brand-a-dark.css — [N] color overrides [created / updated]
  • themes/brand-b.css — [N] variables [created / updated]
  • themes/brand-b-dark.css — [N] color overrides [created / updated]
  • themes/inline.css — [N] Tailwind mappings [created / updated]

globals.css: [no changes / added N imports]

[If audit:token-refs found unresolved refs — always include this block even if it's just 1 ref:]
⚠️  Unresolved token references ([N] total) — these tokens are used in code but not defined in the theme CSS.
    They will render as empty values at runtime until resolved. Logged to knownIssues[].

    [token-name]
      └─ used in: [file1.tsx], [file2.tsx]

    To resolve: define the token in Figma and re-run sync, or replace with an existing token in the affected files.
    Review all logged issues: node "$HOME/.claude/cli/bin/cli.js" design-system:state issue list --category unresolved-token-ref
```

---

## Step 6 — Update the design-system state file (orchestrator-invoked only)

If this skill was launched by the `design-system-sync` orchestrator (state file exists and `phases.fetch.status === "complete"`), record the result so the orchestrator can advance.

### 6a — Compute `tokenHash`

Hash the canonical JSON of all extracted Figma variables (after the normalization in Step 1, BEFORE rendering CSS). Use the deterministic CLI hasher so re-runs produce identical output:

```bash
# Write the normalized extraction to a temp file, then hash it
node -e 'process.stdout.write(JSON.stringify(<normalized-extraction>))' > /tmp/vxa-tokens.json
TOKEN_HASH=$(node "$HOME/.claude/cli/bin/cli.js" design-system:state hash --input /tmp/vxa-tokens.json)
```

The hash output looks like `sha256:abc123…`.

### 6b — Run the audit gate

> **CRITICAL — NO SUBSTITUTIONS ALLOWED:** The inline post-write checks in Step 3 (fileKey header check and CLI bypass detection) are validation only — they are NOT the audit gate. You MUST run the commands below. Do NOT report `auditGate.passed=true` based on the Step 3 checks passing. Do NOT invent alternative checks (e.g. grepping for a string, checking file timestamps, reading the fileKey header). The only valid audit gate is the two-command sequence below.

The audit gate runs two checks in sequence.

**Check 1 — Theme CSS audit** (header + drift):

1. **Header check** — every brand CSS file and `inline.css` must carry the CLI writer header (`Generated by vxa figma:write-theme-files`). Any other header is a hand-generated bypass and hard-fails.
> **Critical — no invented checks:** The audit gate MUST use the CLI commands below. Do NOT substitute self-invented pattern checks (e.g., `@figmaFileKey header check`, `CLI bypass detection check`, `manual extraction verification`). These are not audit commands and do not satisfy the gate. If `vxa audit:theme-css` cannot be invoked, the phase MUST be marked `failed` — never `complete`.

2. **Drift check** — re-runs the writer in a temp dir and diffs the output byte-for-byte against the on-disk files. Any difference (wrong variable names, missing `inline.css`, hand-edited values) is a hard failure. `--require-input` makes a missing `.solution/figma-tokens.json` a hard failure rather than a silent skip.

```bash
node "$HOME/.claude/cli/bin/cli.js" audit:theme-css \
  --input .solution/figma-tokens.json \
  --require-input \
  --ignore "*sub-themes*" \
  --json
```

Exit code 0 = pass; exit code 1 = any violation. If this gate fails, **do not advance the phase to `complete`** — write `failed` instead and surface the full report so the orchestrator stops the loop.

**Check 2 — Token reference scan (non-blocking)**:

After the CSS audit passes, scan for component source files that reference an undefined `--vxa-*` variable:

```bash
node "$HOME/.claude/cli/bin/cli.js" audit:token-refs --root headapps/nextjs-content-sdk --json > /tmp/vxa-token-refs.json
```

Exit code 0 = no unresolved refs. Exit code 1 = unresolved refs found. **This check is non-blocking — do NOT fail the phase on exit code 1.** Instead:

1. Parse `/tmp/vxa-token-refs.json` and extract the `unresolved[]` array.
2. For each unresolved ref, append an entry to `knownIssues[]` via the CLI:
   ```bash
   node "$HOME/.claude/cli/bin/cli.js" design-system:state issue add \
     --phase tokens \
     --category unresolved-token-ref \
     --ref "<token-name>" \
     --message "Token <token-name> is used in code but not defined in theme CSS" \
     --files "<comma-separated file list>" \
     --severity warn \
     --source audit:token-refs
   ```
3. Capture the list for the end-of-sync warning summary (Step 5).
4. Continue to mark the phase `complete` regardless.

The only case where `audit:token-refs` blocks is if the command itself cannot be invoked (not found, crashes before producing JSON). In that case, surface the error and mark the phase `failed`.

### 6b.1 — Cross-brand parity check + missing-variable fallbacks

After the audit gate passes, run the parity check to find tokens that exist in one brand but are missing or zero in another. Auto-write fallbacks and log one issue per finding so the design team can resolve them:


> **Reminder:** `audit:token-refs` is a real `vxa` CLI command, not a pattern-search you perform inline. Run it via `node "$HOME/.claude/cli/bin/cli.js" audit:token-refs`. If the command is not available, surface the error and mark the phase `failed`.
```bash
node "$HOME/.claude/cli/bin/cli.js" audit:theme-parity \
  --root headapps/nextjs-content-sdk \
  --write-fallbacks \
  --log-issues \
  --source figma-extract-tokens
```

Each finding is appended to `knownIssues[]` with `category=missing-var`, the affected `--vxa-*` token in `ref`, and a `suggestedAction` ("Define in Figma" or "Confirm fallback matches design intent"). Fallback rules (in priority order): copy from sibling-mode (e.g. brand-a-dark fills from brand-a) → copy from sibling brand → name-pattern (`destructive`/`success`/`warning`/`info`/`*-foreground`/`*-hover`) → generic default. Written values are flagged in CSS with a `/* TODO: missing in Figma … */` comment.

This step is non-blocking: parity findings do not fail the phase. The team reviews them via `node "$HOME/.claude/cli/bin/cli.js" design-system:state issue list --category missing-var --json`.

### 6c — Write the result to state

**Success path:**

```bash
node "$HOME/.claude/cli/bin/cli.js" design-system:state set --phase tokens --status complete \
  --field tokenHash="$TOKEN_HASH" \
  --field lastFetchHash="$FETCH_HASH" \
  --field 'themeFiles=["headapps/nextjs-content-sdk/src/styles/themes/brand-a.css","headapps/nextjs-content-sdk/src/styles/themes/brand-a-dark.css","headapps/nextjs-content-sdk/src/styles/themes/brand-b.css","headapps/nextjs-content-sdk/src/styles/themes/brand-b-dark.css","headapps/nextjs-content-sdk/src/styles/themes/inline.css"]' \
  --field 'auditGate.command=node "$HOME/.claude/cli/bin/cli.js" audit:theme-css' \
  --field auditGate.passed=true \
  --field 'auditGate.missingRefs=["<token-ref-1>", ...]'
```

`auditGate.missingRefs` is populated from the `unresolved[]` array captured in Check 2 — use `[]` when no unresolved refs were found. `auditGate.passed` reflects only the blocking `audit:theme-css` check (Check 1) — unresolved token refs are warnings, not failures, and do not set this to `false`.

Where `$FETCH_HASH` is the value captured from `phases.fetch.collectionsHash` during the pre-check (Step 31 of state binding). Recording it here is what enables the orchestrator's dirty-check guard to skip future `tokens` runs when the upstream collection files haven't changed.

Substitute the actual list of in-scope theme files (from Step 3's "Theme write scope" report). The `instructionFiles` field is intentionally omitted — token instruction docs are written by `generate-component-rules` in the `componentRules` phase, not here.

> **Never set `auditGate.command` to a value that is not a real `vxa` CLI command.** Values like `"manual-extraction"` bypass the audit entirely and defeat the phase gate. The only valid values are `vxa audit:theme-css` (primary CSS drift + header check) and `vxa audit:token-refs` (secondary component ref scan). If the audit command cannot be run, the phase must be set to `failed`, not `complete`.

**Failure path (audit gate failed):**

```bash
node "$HOME/.claude/cli/bin/cli.js" design-system:state set --phase tokens --status failed \
  --field errorMessage='Audit gate failed: theme CSS drift or bypass detected' \
  --field tokenHash="$TOKEN_HASH" \
  --field 'auditGate.command=node "$HOME/.claude/cli/bin/cli.js" audit:theme-css' \
  --field auditGate.passed=false \
  --field 'auditGate.missingRefs=["--vxa-color-destructive", ...]'
```

### 6d — Same-hash short-circuit (sync mode)

If the state file already has `phases.tokens.tokenHash` and it equals the hash computed in 6a:
- The token JSON is unchanged since the last sync.
- Skip writing CSS files (they're already up to date), but still re-run the audit gate.
- Write the same hash back with status `complete` (idempotent) so `lastSyncedAt` updates.

Report this in Step 5 as `Mode: sync — no token changes detected (hash match)`.

---

## Troubleshooting

| Issue | Fix |
|---|---|
| Collection file missing (`color-theming.json` etc.) | Re-run the `fetch` phase. Token transforms never reach into Figma. |
| Collection file appears stale | Delete `.solution/collections/<name>.json` and re-run `fetch`. |
| Mode names don't match existing theme files | Normalize to kebab-case; ask user to confirm mapping |
| OKLCH values look wrong | Verify hex input is valid 6-digit hex (e.g., `#D1563C`). Check for alpha channel. |
| New theme not applied | Ensure `globals.css` has the `@import` for the new theme file |
| Tailwind utilities not generated | Check that `inline.css` has the `@theme inline` entry for the variable |
| Dark mode not working | Verify `@custom-variant dark (&:is(.dark *))` exists in `globals.css` |
| Popovers/modals unstyled | Verify theme selector uses `html:has(.{mode})` pattern |

---

## Final validation gate

Before marking the `tokens` phase `complete`, run the theme audit:

```bash
node "$HOME/.claude/cli/bin/cli.js" audit:theme-css --require-input --ignore "*sub-themes*"
```

If it reports **errors**, do NOT mark the phase complete. Surface the output to the user and stop. The `node "$HOME/.claude/cli/bin/cli.js" design-system:state set --phase tokens --status complete` command will refuse the transition automatically (and exit 1) when error-severity findings exist in `themes/brand-*.css`. Only `--force` bypasses this — never use `--force` to ship known-broken CSS.

> The `audit:instruction-docs` audit is run by `generate-component-rules` in the `componentRules` phase, not here.

Warnings (e.g. `@figmaFileKey` mismatch, dark/light parity gaps, unresolved token refs from `audit:token-refs`) do not block the phase but must be reported in the Step 5 summary and tracked via `node "$HOME/.claude/cli/bin/cli.js" design-system:state issue add`.

---

## Hard rules

1. **No ad-hoc tmp scripts.** Never leave `.solution/tmp-*` or repo-root `tmp-*` files behind. If a one-off probe script is genuinely unavoidable, delete it before this skill returns. Prefer existing CLI commands (`node "$HOME/.claude/cli/bin/cli.js" color:*`, `node "$HOME/.claude/cli/bin/cli.js" figma:*`) for color/token introspection — do not create parallel one-off scripts.
2. **State writes go through the CLI.** Update `.solution/design-system-state.json` via `node "$HOME/.claude/cli/bin/cli.js" design-system:state ...` only. Do not edit the JSON directly or via `node --input-type=module` heredocs.
3. **Theme CSS emission goes through `node "$HOME/.claude/cli/bin/cli.js" figma:write-theme-files`.** Never hand-write `themes/*.css` or `themes/inline.css`. Never use `node`, `sed`, `awk`, or string templating to generate theme files. Format, ordering, OKLCH conversion, px→rem conversion, and the `inline.css` mapping are owned by the writer + its golden tests. To change any of those, change the writer; do not patch generated CSS.
4. **Never call Figma MCP tools.** All Figma access happens in `figma-fetch-collections`. If a token value is missing, re-run `fetch` — do not work around it here.
5. **`lineHeight/` and `fontSize/` variables are independent outputs.** A `lineHeight/{size}` variable always emits `--vxa-line-height-{size}` (brand CSS) and `--leading-{size}` (inline.css) regardless of whether a `fontSize/{size}` pair exists — it is a usable standalone leading utility. Conversely, the Tailwind companion variable (`--text-{size}--line-height`) is only emitted when a matching `fontSize/{size}` also exists, because that companion only activates inside the text utility class.
