---
name: generate-component-rules
description: "Phase 1.9 of the design-system sync pipeline. Generates the design-system instruction docs (`colors.instructions.md`, `spacing.instructions.md`, `typography.instructions.md`, `components.instructions.md`) from `.solution/figma-tokens.json` and the synced base components. Dispatched by the @DesignSystem orchestrator. Do NOT invoke directly."
model: sonnet
effort: medium
---

# Generate Component & Token Rules

One unit of the Ralph loop driven by `@DesignSystem`. Generates the four design-system instruction docs in `<docsDir>` from the tokens already extracted in the `tokens` phase and the components already synced in `baseComponents`. No Figma connection required.

## Inputs

- `fileKey` — passed by orchestrator (recorded in each doc's frontmatter).

## Pre-check

Read `.solution/design-system-state.json`:
- Confirm `phases.tokens.status === "complete"` (token JSON must exist).
- Confirm `phases.baseComponents.status` is `complete` or `skipped`.
- Pull `docsDir` from the state file. Default: `<projectRoot>/instructions/design-system/` (where `projectRoot` is the CWD where the sync is running).
- **Validate `docsDir`:** if the resolved path falls outside the project root (e.g. it points into `$HOME/.copilot/`), discard it and use the default. Log a warning: `"⚠️ docsDir in state points outside project root — using default."`

Read `.solution/figma-tokens.json` — this is the source of truth for every token-table emission below. If it is missing or empty, stop and report: `"figma-tokens.json missing — re-run the tokens phase before componentRules."`

## Steps

### Step 1 — Idempotency check with token-hash gate

Read the current token hash from state:

```bash
node "$HOME/.copilot/cli/bin/cli.js" design-system:state get --field phases.tokens.tokenHash
```

Store it as `CURRENT_TOKEN_HASH`.

Read `phases.componentRules.lastTokenHash` from state (may be null on first run).

Check each of the four files individually in `<docsDir>`:

| File | Purpose |
|---|---|
| `colors.instructions.md` | Color token tables × modes |
| `spacing.instructions.md` | Spacing scale + radius scale + max-widths |
| `typography.instructions.md` | Type scale + font families per brand |
| `components.instructions.md` | CVA conventions, when to use which primitive, anti-patterns |

For each file, apply this logic:

1. **File does not exist** → write it (proceed to the matching sub-step below).
2. **File exists AND `CURRENT_TOKEN_HASH === lastTokenHash`** → skip writing it. Record `alreadyExisted=true, hashMatch=true` for that file.
3. **File exists BUT `CURRENT_TOKEN_HASH !== lastTokenHash` (or `lastTokenHash` is null)** → the token source has changed since the file was generated. Delete the stale file and re-write it in the matching sub-step. Log: `"Token hash changed — regenerating <filename>."`

After writing each doc, record the token hash so future runs can use it:

```bash
node "$HOME/.copilot/cli/bin/cli.js" design-system:state set --phase componentRules \
  --field lastTokenHash="<CURRENT_TOKEN_HASH>"
```

This is per-file granularity. The phase as a whole is complete only when all four files are present (either pre-existing with a matching hash, or freshly written).

### Step 2 — Write `colors.instructions.md`

Pull every color variable from `.solution/figma-tokens.json` (the `Color Semantics`, `Color Theming`, and any other color collections). Emit one row per token × per mode.

```markdown
---
applyTo: "**"
figmaFileKey: "{fileKey}"
generatedDate: "{YYYY-MM-DD}"
---

# Color Tokens

## Token Reference

| Token | Hex | OKLCH | Mode |
|---|---|---|---|
| background | #FFFFFF | oklch(100% 0 0) | brand-a |
| background | #000000 | oklch(0% 0 0) | brand-a-dark |
| primary | #D1563C | oklch(57.71% 0.2152 27.33) | brand-a |
<!-- ... every color token × every mode ... -->

## Usage

### CSS Variables
All color tokens use the `--vxa-color-{name}` CSS variable pattern.
Theme files define the values; `inline.css` maps them to Tailwind.

### Tailwind Classes
```html
<!-- Background + text pairs -->
<div class="bg-primary text-primary-foreground">...</div>
<div class="bg-secondary text-secondary-foreground">...</div>
<div class="bg-accent text-accent-foreground">...</div>

<!-- Hover states -->
<button class="bg-primary hover:bg-primary-hover">...</button>

<!-- Color scheme sections (use getColorClassNamesCva) -->
import { getColorClassNamesCva } from '@/lib/utils/colorSchemeCva';
const { bgClass, textClass } = getColorClassNamesCva(colorScheme);
```

### Anti-patterns
- ❌ Never use arbitrary OKLCH values inline: `bg-[oklch(50%_0.2_180)]`
- ❌ Never use hex colors: `bg-[#FF0000]`
- ❌ Never use RGB/HSL: `bg-[rgb(255,0,0)]`
- ❌ Never use default Tailwind palette classes: `bg-sky-600`, `bg-blue-500`, `bg-gray-900`, `text-slate-700` etc. — these bypass the project's brand tokens entirely
- ❌ Never interpolate token names into class strings: `bg-${color}-600`, `text-${tone}-800` — Tailwind's scanner cannot detect dynamically-constructed class names and the CSS will never be generated
- ✅ Always use semantic token utilities: `bg-primary`, `text-foreground`, `border-border`
- ✅ For runtime color switching, use CSS variables directly: `bg-[var(--primary)]` is safe because the full string is static
```

### Step 3 — Write `spacing.instructions.md`

Pull every `spacing/*`, `radius/*`, and `max-width/*` variable from `.solution/figma-tokens.json`.

```markdown
---
applyTo: "**"
figmaFileKey: "{fileKey}"
generatedDate: "{YYYY-MM-DD}"
---

# Spacing Tokens

## Spacing Scale

| Token | px | rem | Tailwind |
|---|---|---|---|
| spacing-0 | 0 | 0 | p-0 / gap-0 |
| spacing-1 | 4 | 0.25rem | p-1 / gap-1 |
<!-- ... all spacing tokens ... -->

## Radius Scale

| Token | px | rem | Tailwind |
|---|---|---|---|
| radius-none | 0 | 0 | rounded-none |
| radius-sm | 2 | 0.125rem | rounded-sm |
| radius-default | 4 | 0.25rem | rounded-default |
<!-- ... all radius tokens ... -->

## Max-width Scale
{list each max-width/* variable as: `max-w-{suffix}` — {px value}}

## Usage
Use Tailwind's numeric spacing scale (`p-4`, `gap-6`, `m-8`).
For border radius, always use the named token utility (`rounded-default`, `rounded-lg`) — never arbitrary values.
```

### Step 4 — Write `typography.instructions.md`

Pull every `fontSize/*`, `lineHeight/*`, `fontWeight/*`, and `fontFamily/*` variable from `.solution/figma-tokens.json`. For the **fluid type scale** min/max values and unitless line-height ratios, read them from the generated `brand-a.css` theme file — it is the authoritative source because the CLI may apply rounding and normalization not present in the raw token JSON.

> **Source priority:** `brand-a.css` > `figma-tokens.json` for any fluid clamp value or unitless line-height ratio. Never use hardcoded values from this SKILL template — always read the live CSS.

**Dual typography API.** Emit BOTH the legacy `text-vxa-*` type scale (from `text-vxa.css` / static `--vxa-font-size-*` tokens) AND the new fluid utilities. The `text-vxa-*` classes remain the standard for existing components; fluid classes are preferred for new components.

**Include `body-xs`.** This utility (`text-body-xs-fluid`) must always appear in the fluid table.

The `## Type Scale` section must contain ALL `--vxa-font-size-*` tokens from `brand-a.css` (audit requirement). Emit three tables:
1. The legacy `text-vxa-*` rows (Size | Value | VXA Class) — one row per static `--vxa-font-size-*` token
2. The fluid utility rows (Tailwind Class | Min Size | Max Size | Use For) under a `### Fluid Utilities` subheading
3. A "Full token reference" table with every remaining `--vxa-font-size-*` token (static sizes + fluid min/max variants)

The `## Line Height` section must contain ALL `--vxa-line-height-*` tokens — both the static rem-valued entries AND the unitless fluid ratios (e.g., `line-height-heading-a: 1.1`).

```markdown
---
applyTo: "**"
figmaFileKey: "{fileKey}"
generatedDate: "{YYYY-MM-DD}"
---

# Typography Tokens

## Type Scale

| Size | Value | VXA Class |
|---|---|---|
<!-- ... all static font-size-* tokens as: size | rem value | text-vxa-{size} ... -->

### Fluid Utilities (preferred for new components)

Single class, line-height included automatically via companion variable:

| Tailwind Class | Min Size | Max Size | Line Height (unitless) | Use For |
|---|---|---|---|---|
| text-heading-a-fluid | {heading-a-min}rem | {heading-a-max}rem | {heading-a-lh-unitless} | H1, hero headings |
| text-heading-b-fluid | {heading-b-min}rem | {heading-b-max}rem | {heading-b-lh-unitless} | H2 headings |
| text-heading-c-fluid | {heading-c-min}rem | {heading-c-max}rem | {heading-c-lh-unitless} | H3 headings |
| text-body-lg-fluid | {body-lg-min}rem | {body-lg-max}rem | {body-lg-lh-unitless} | Lead / large body |
| text-body-base-fluid | {body-base-min}rem | {body-base-max}rem | {body-base-lh-unitless} | Standard body text |
| text-body-sm-fluid | {body-sm-min}rem | {body-sm-max}rem | {body-sm-lh-unitless} | Small text, labels |
| text-body-xs-fluid | {body-xs-min}rem | {body-xs-max}rem | {body-xs-lh-unitless} | Captions, legal |

Full `--vxa-font-size-*` token reference:

| Token | Value |
|---|---|
<!-- ... all static font-size-* tokens (e.g. font-size-2xs, font-size-xs, ..., font-size-10xl) ... -->
<!-- ... all fluid font-size-*-min and font-size-*-max tokens ... -->
<!-- (do NOT include the -fluid entries here — they are already above) -->

## Line Height

| Token | Value |
|---|---|
<!-- ... all static --vxa-line-height-* tokens (rem-valued) ... -->
<!-- ... all fluid --vxa-line-height-* tokens (unitless ratios, e.g. line-height-heading-a: 1.1) ... -->

## Font Families

| Role | CSS Variable | Tailwind Class |
|---|---|---|
| accent | --vxa-font-family-accent | font-accent |
| body | --vxa-font-family-body | font-body |
| heading | --vxa-font-family-heading | font-heading |
| informational | --vxa-font-family-informational | font-informational |

## Font Weights

| Token | Value |
|---|---|
<!-- ... all --vxa-font-weight-* tokens from brand-a.css ... -->

## Letter Spacing

| Token | Value |
|---|---|
<!-- ... all --vxa-letter-spacing-* tokens from brand-a.css ... -->

## Usage
Use `text-vxa-*` classes for font sizing in existing components. For new components, prefer the **single-class** fluid pattern (`text-heading-a-fluid`, etc.) which includes line-height automatically. Never use bare `text-sm`, `text-xl`.
The `text-vxa-*` utilities include responsive adjustments at `md:` and `xl:` — do not stack manual breakpoint overrides. Fluid classes use `clamp()` to scale continuously between `sm` (44rem) and `xl` (80rem) breakpoints.

## Fluid Typography

For new components, use the single-class fluid pattern — line-height is included automatically:
```html
<h1 class="text-heading-a-fluid font-heading">...</h1>
<p class="text-body-base-fluid font-body">...</p>
```

Available fluid utilities:
| Tailwind Class | Min Size | Max Size | Use For |
|---|---|---|---|
| text-heading-a-fluid | {min}rem | {max}rem | H1, hero headings |
| text-heading-b-fluid | {min}rem | {max}rem | H2 headings |
| text-heading-c-fluid | {min}rem | {max}rem | H3 headings |
| text-body-lg-fluid | {min}rem | {max}rem | Lead / large body |
| text-body-base-fluid | {min}rem | {max}rem | Standard body text |
| text-body-sm-fluid | {min}rem | {max}rem | Small text, labels |
| text-body-xs-fluid | {min}rem | {max}rem | Captions, legal |
```

### Step 5 — Run the instruction-doc audit gate

Before writing `components.instructions.md`, validate the three token docs:

```bash
node "$HOME/.copilot/cli/bin/cli.js" audit:instruction-docs
```

`audit:instruction-docs` enforces that `colors.instructions.md`, `typography.instructions.md`, and `spacing.instructions.md` contain a row for every `--vxa-*` token in the generated theme CSS. Missing rows mean a doc was sampled/truncated and must be regenerated to full per-token-per-mode coverage.

If the audit reports **errors**, do NOT proceed. Re-execute Steps 2–4 for any file the audit flagged, then re-run the audit. The phase MUST NOT be marked complete with audit errors outstanding.

### Step 6 — Write `components.instructions.md`

Call `create_design_system_rules` (or the equivalent codebase-rules generator available in this environment) with the detected frameworks and languages. Use the prompt it returns to:

1. Analyze `headapps/nextjs-content-sdk/src/components/vxa/`:
   - Component file structure
   - CVA variant patterns
   - shared `cn()` / `cva()` usage
   - import conventions
2. Read the three token docs just written (Steps 2–4).
4. Read `inline.css` and `text-vxa.css` for the actual Tailwind utility surface.
4. Synthesize a `components.instructions.md` that documents:
   - When to use each shadcn primitive
   - CVA variant conventions
   - Token usage rules (referencing the three docs above)
   - Anti-patterns (e.g., `text-vxa-sm` + `leading-5`, arbitrary-value classes, `rounded-full` on non-circular elements, `bg-sky-600` default-palette leakage, dynamic class interpolation `bg-${color}-600`, bare `outline-none` without a `focus-visible:ring-*` replacement, conflicting utilities like `grid flex` or `w-full w-64` on the same element)
   - A **"Dynamic classes"** section explaining that Tailwind detects classes through plain-text scanning and cannot detect string interpolation (`bg-${color}-600`). CVA is the required solution because `cva()` variant maps appear as complete static strings that the scanner finds. The safe runtime alternative for CSS variable switching is `bg-[var(--token-name)]`.
   - An **"Accessibility"** section covering: (a) never use bare `outline-none` without replacing it with a visible `focus-visible:ring-2 focus-visible:ring-{token}` — bare outline removal makes interactive elements keyboard-invisible; (b) always pair `hover:*` states with `focus-visible:*` equivalents; (c) touch targets should use explicit `min-h-*`/`min-w-*` rather than relying on padding alone.

Write the output to `<docsDir>/components.instructions.md`.

### Step 7 — Pre-write assertion (BLOCKING — instruction-file gate)

Before writing `status=complete`, confirm all four files exist on disk:

```bash
DOCS_DIR="instructions/design-system"   # or whatever was resolved in pre-check
for f in colors.instructions.md spacing.instructions.md typography.instructions.md components.instructions.md; do
  if [ ! -f "$DOCS_DIR/$f" ]; then
    echo "MISSING: $DOCS_DIR/$f"
    exit 1
  fi
done
```

If any file is missing, **do not write `status=complete`**. Go back to the matching step and re-execute, then re-run this assertion.

### Step 8 — Update the state file

```bash
vxa design-system:state set --phase componentRules --status complete \
  --field 'instructionFiles=["<docsDir>/colors.instructions.md","<docsDir>/spacing.instructions.md","<docsDir>/typography.instructions.md","<docsDir>/components.instructions.md"]' \
  --field 'wroteFiles=[<list of files actually written this run>]' \
  --field 'preExistingFiles=[<list of files that were skipped due to idempotency>]' \
  --field lastTokenHash="<CURRENT_TOKEN_HASH>"
```

### Step 9 — Report

```
Phase 1.9 — Component & token rules:
  • colors.instructions.md       — <written | skipped: already exists>
  • spacing.instructions.md      — <written | skipped: already exists>
  • typography.instructions.md   — <written | skipped: already exists>
  • components.instructions.md   — <written | skipped: already exists>
  • audit:instruction-docs       — passed
```

## Hard rules

1. Never call any Figma MCP tool. This phase is codebase + tokens-JSON only.
2. Never overwrite an existing instruction file — each is hand-tuneable after first write. The user can delete a file manually to force regeneration.
3. The `audit:instruction-docs` gate (Step 5) is BLOCKING — never advance the phase to `complete` while it reports errors.
4. The four-file gate (Step 7) is BLOCKING — `instructionFiles` in the state write MUST be a four-entry array; passing fewer than four is forbidden.
5. Always advance `phases.componentRules` to `complete` before exiting.
6. **Do NOT create a helper script.** Write the instruction docs directly — do not write a `.mjs`, `.ts`, or any other helper script to generate them. Every instruction file must be written inline by this skill using the `create_file` / `replace_string_in_file` tools. Subagent-generated scripts are not tracked, not tested, and will diverge. If a reusable generator is ever desired, it belongs in `packages/cli/src/` as a proper CLI command.
