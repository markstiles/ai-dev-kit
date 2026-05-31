---
name: "figma-implement-design"
description: "Translate Figma nodes into production-ready VXA component code with 1:1 visual fidelity using the Figma MCP workflow (design context, screenshots, assets). Uses get_design_context + get_screenshot for component implementation — NOT get_variable_defs (that's for token extraction via figma-extract-tokens). Trigger when the user provides Figma URLs or node IDs, or asks to implement designs or components that must match Figma specs."
---


# Implement Design

## Overview

Translates Figma designs into production-ready VXA components for Sitecore XM Cloud with pixel-perfect accuracy. Uses the Figma MCP server's `get_design_context` and `get_screenshot` tools to understand component structure and validate visual fidelity.

**This skill is for component implementation only.** For design token extraction and theme CSS, use `figma-extract-tokens` instead.

## Prerequisites

- Figma MCP server must be connected and accessible
- User must provide a Figma URL in the format: `https://figma.com/design/:fileKey/:fileName?node-id=1-2`
  - `:fileKey` is the file key
  - `1-2` is the node ID (the specific component or frame to implement)
- **OR** when using `figma-desktop` MCP: User can select a node directly in the Figma desktop app (no URL required)
- Project should have an established design system or component library (preferred)

## Figma Input Formats

The skill accepts several levels of Figma design completeness. Richer inputs produce more accurate output. Detect the format from what the user provides and adapt accordingly — never reject a partial input.

### Format 1: Deliverable Frame (Best Case)

A single Figma frame that contains both a **color scheme section** and a **responsive design section**.

**Recommended structure:**
```
[Component Name] - Spec Frame
├── Color Schemes (desktop layout, all color variants)
│   ├── Default / Light
│   ├── Primary
│   ├── Muted / Gray
│   └── Dark
└── Responsive Design (one color scheme, all breakpoints)
    ├── Desktop (e.g., 3-column grid)
    ├── Tablet (e.g., 2-column grid)
    └── Mobile (e.g., 1-column stacked)
```

**Why this works:**
- Color tokens apply universally across breakpoints — once CVA variants are established from the desktop color scheme examples, mobile inherits them automatically. There is no need to repeat all color schemes at every breakpoint.
- The responsive section teaches layout changes (column counts, spacing, font size reflow) independently of color.

**How to process:**
1. Call `get_design_context` + `get_screenshot` on the **entire frame node**.
2. Parse the top section first → build CVA `colorScheme` variant mapping.
3. Parse the responsive section → extract breakpoint-specific layout classes (`@container`, grid columns, spacing).
4. Combine into the final component — CVA handles color, container queries handle layout.

**Detection:** The frame contains visually distinct rows or groups labeled with color scheme names (e.g., "Light", "Dark", "Primary") AND a separate row or group labeled "Responsive" or showing the same layout at multiple widths.

---

### Format 2: Multiple Figma URLs (Variant Splits)

The user provides two or more separate Figma URLs — one per color scheme, breakpoint, or state.

**Examples:**
- `https://figma.com/design/.../hero-light?node-id=1-1` and `https://figma.com/design/.../hero-dark?node-id=1-2`
- Separate URLs for desktop, tablet, and mobile frames

**How to process:**
1. Call `get_design_context` + `get_screenshot` on **each URL** in sequence.
2. Treat the first URL as the primary structural reference.
3. Diff subsequent URLs against the first to extract what changes per variant (colors, spacing, column count).
4. Map color differences → CVA `colorScheme` variants. Map layout differences → responsive classes.
5. Note in the implementation summary which URL contributed which variants.

**Detection:** The user provides more than one Figma URL, or references "here's the dark version" / "and the mobile layout" as separate links.

---

### Format 3: Single Component or Frame (Minimum Input)

The user provides a single Figma URL or selects a single component node — no color scheme variants, no responsive breakdowns.

**How to process:**
1. Call `get_design_context` + `get_screenshot` on the node.
2. Implement the component as designed — one visual state.
3. Infer responsive behavior from layout clues in the design context (auto-layout direction, min/max widths, wrap behavior).
4. Scaffold CVA `colorScheme` variants using VXA semantic tokens, but flag that they are inferred — not confirmed against a design.
5. After generating, note what's missing in the implementation summary:

```
⚠ Color scheme variants: inferred from VXA tokens — no Figma color scheme examples provided.
⚠ Responsive layout: inferred from auto-layout constraints — no mobile/tablet frame provided.
Consider providing a deliverable frame for higher-fidelity output.
```

**Detection:** Exactly one URL or node ID is provided and the frame does not contain multiple visually distinct color or breakpoint groups.

---

## Required Workflow

**Follow these steps in order. Do not skip steps.**

### Step 0: Set up Figma MCP (if not already configured)

If any MCP call fails because Figma MCP is not connected, pause and set it up:

1. Add the Figma MCP:
   - `codex mcp add figma --url https://mcp.figma.com/mcp`
2. Enable remote MCP client:
   - Set `[features].rmcp_client = true` in `config.toml` **or** run `codex --enable rmcp_client`
3. Log in with OAuth:
   - `codex mcp login figma`

After successful login, the user will have to restart codex. You should finish your answer and tell them so when they try again they can continue with Step 1.

### Step 1: Get Node ID

#### Option A: Parse from Figma URL

When the user provides a Figma URL, extract the file key and node ID to pass as arguments to MCP tools.

**URL format:** `https://figma.com/design/:fileKey/:fileName?node-id=1-2`

**Extract:**

- **File key:** `:fileKey` (the segment after `/design/`)
- **Node ID:** `1-2` (the value of the `node-id` query parameter)

**Note:** When using the local desktop MCP (`figma-desktop`), `fileKey` is not passed as a parameter to tool calls. The server automatically uses the currently open file, so only `nodeId` is needed.

**Example:**

- URL: `https://figma.com/design/kL9xQn2VwM8pYrTb4ZcHjF/DesignSystem?node-id=42-15`
- File key: `kL9xQn2VwM8pYrTb4ZcHjF`
- Node ID: `42-15`

#### Option B: Use Current Selection from Figma Desktop App (figma-desktop MCP only)

When using the `figma-desktop` MCP and the user has NOT provided a URL, the tools automatically use the currently selected node from the open Figma file in the desktop app.

**Note:** Selection-based prompting only works with the `figma-desktop` MCP server. The remote server requires a link to a frame or layer to extract context. The user must have the Figma desktop app open with a node selected.

### Step 2: Fetch Design Context

Run `get_design_context` with the extracted file key and node ID.

```
get_design_context(fileKey=":fileKey", nodeId="1-2")
```

This provides the structured data including:

- Layout properties (Auto Layout, constraints, sizing)
- Typography specifications
- Color values and design tokens
- Component structure and variants
- Spacing and padding values

**If the response is too large or truncated:**

1. Run `get_metadata(fileKey=":fileKey", nodeId="1-2")` to get the high-level node map
2. Identify the specific child nodes needed from the metadata
3. Fetch individual child nodes with `get_design_context(fileKey=":fileKey", nodeId=":childNodeId")`

### Step 3: Capture Visual Reference

Run `get_screenshot` with the same file key and node ID for a visual reference.

```
get_screenshot(fileKey=":fileKey", nodeId="1-2")
```

This screenshot serves as the source of truth for visual validation. Keep it accessible throughout implementation.

### Step 4: Download Required Assets

Download any assets (images, icons, SVGs) returned by the Figma MCP server.

**IMPORTANT:** Follow these asset rules:

- If the Figma MCP server returns a `localhost` source for an image or SVG, download it to disk — do not reference the localhost URL directly in story or component code, as it won't be available when Storybook is opened on another machine or in CI
- DO NOT import or add new icon packages - all assets should come from the Figma payload
- Assets are served through the Figma MCP server's built-in assets endpoint

**Where to save assets:**

Save downloaded component images to:
```
headapps/nextjs-content-sdk/.storybook/public/assets/{component-kebab-name}/
```

Reference them in the `FigmaDefault` story as:
```
/assets/{component-kebab-name}/filename.png
```

Storybook's `staticDirs` config already includes `.storybook/public`, so these paths resolve correctly during Storybook rendering. The files are tracked in source control (via `.storybook/`) but are not included in the Next.js app build or deployment artifacts.

If Figma assets are unavailable (remote-only MCP without localhost asset URLs), fall back to `https://picsum.photos/id/{n}/{width}/{height}` stable placeholder URLs. Never leave broken image references in the story.

### Step 5: Translate to VXA Conventions

Translate the Figma output into VXA component patterns. The MCP output is a reference, not final code.

**VXA translation rules:**

- **Typography:** Replace all Figma `text-*` classes with the project's typography utility classes listed in `typography.instructions.md`. Never use bare Tailwind `text-sm`, `text-xl`, etc. The project's typography utilities are fluid (clamp-based) — do not stack manual breakpoint overrides. Not all typography classes include a line-height; check the generated docs before assuming one is present.
- **Colors:** Use `getColorClassNamesCva(colorScheme)` for themed sections. Map Figma color values to VXA semantic tokens (`bg-primary`, `text-primary-foreground`), not raw hex or Tailwind palette classes.
- **Layout:** Add `@container` to all section root elements. Use `max-w-480` (full-width), `max-w-300` (content), `max-w-226` (narrow) for width constraints.
- **Border radius:** Always use `rounded-default` — never `rounded-lg` or arbitrary values.
- **Sitecore fields:** Use Content SDK components for all editable content: `<Text>`, `<RichText>`, `<SitecoreImage>` / `<ImageWrapper>`, `<ButtonBase>` / `<SitecoreLink>`. Never use plain `<img>` or hardcoded text.
- **Imports:** All Sitecore imports from `@sitecore-content-sdk/nextjs`. The `@sitecore-jss/*` packages do not exist.
- **Optional fields:** Gate with `{(!!fields.title?.value || isPageEditing) && ...}`. Return `<NoDataFallback>` when `fields` is undefined.
- **Existing components:** Reuse VXA components (buttons, cards, image wrappers) instead of duplicating functionality.
- **`use client`:** Only add if the component uses `useState`, `useEffect`, browser APIs, or event handlers.

### Step 5.5: Token Sync Gate (auto-extend tokens on the fly)

Before finalizing the variant markup, verify every Tailwind utility you plan to emit resolves to an existing token. If the Figma node binds variables that aren't yet present in the project's theme, sync them now.

**Why:** Components built referencing missing tokens render with no styles or fall back silently to defaults.

**Procedure:**

1. **Collect referenced token names** from the markup you've drafted. Examples:
   - `bg-primary-soft` → expects `--color-primary-soft` in `inline.css`
   - `text-{name}-display` → expects `--font-size-display` in `inline.css`
   - `rounded-card` → expects `--radius-card` in `inline.css`
2. **Verify each name** exists in `headapps/nextjs-content-sdk/src/styles/themes/inline.css`. Use `grep_search` with the exact `--{prefix}-{name}:` pattern.
3. **For any missing names**, also check the design context response from Step 2 — does Figma bind a variable for that property on this node?
   - **No bound variable** → the value is a one-off; replace your Tailwind utility with the resolved value (e.g., `bg-[#aabbcc]` only as a last resort, or pick the nearest existing token).
   - **Bound variable found** → trigger a partial sync (next step).
4. **Trigger partial token sync** by dispatching `figma-extract-tokens` in sync mode against the same `nodeId`:
   - Find the skill: Glob `**/figma-extract-tokens/SKILL.md`, read it.
   - Invoke with `fileKey` and `nodeId` from Step 1. The skill auto-detects sync mode (existing files present) and runs Path 3 (`get_variable_defs` on the node) to fetch only that node's bound variables.
   - The skill **appends** new variables to the correct category groups in `brand-*.css` and adds `@theme inline` entries in `inline.css`. It will not remove existing tokens.
5. **Re-verify** the previously missing names now resolve in `inline.css`. If any still don't, the variable wasn't actually bound on the Figma side — fall back to a one-off value with a `TODO` comment for the designer.

**Skip conditions:**

- Path 1 (local Plugin API) wasn't used in the original cascade and remote MCP isn't available → fall back to one-off values; flag for follow-up sync
- User is on a Free/Starter plan (no Dev Mode MCP) → cannot run partial sync; flag missing tokens in the final report

**Reporting:** When the partial sync runs, include a one-line note in the final implementation summary:

```
Token sync: added N new tokens from this node ({list of variable names})
```

### Step 6: Achieve 1:1 Visual Parity

Strive for pixel-perfect visual parity with the Figma design.

**Guidelines:**

- Prioritize Figma fidelity to match designs exactly
- Avoid hardcoded values - use design tokens from Figma where available
- When conflicts arise between design system tokens and Figma specs, prefer design system tokens but adjust spacing or sizes minimally to match visuals
- Follow WCAG requirements for accessibility
- Add component documentation as needed

### Step 7: Validate Against Figma

Before marking complete, validate the final UI against the Figma screenshot.

**Validation checklist:**

- [ ] Layout matches (spacing, alignment, sizing)
- [ ] Typography matches (font, size, weight, line height)
- [ ] Colors match exactly
- [ ] Interactive states work as designed (hover, active, disabled)
- [ ] Responsive behavior follows Figma constraints
- [ ] Assets render correctly
- [ ] Accessibility standards met

### Step 8: Add FigmaDefault Story

After the component files are created, add a `FigmaDefault` named export to the component's `.stories.tsx` file. This story is the source of truth for visual diff baselines used by the `automated-component-testing` skill.

Requirements:
- `layout: 'fullscreen'` — removes all Storybook padding so screenshots match Figma frame dimensions exactly
- Exact placeholder text from the Figma design (copy from the `get_design_context` response, not generic lorem ipsum)
- `https://picsum.photos/id/{n}/{width}/{height}` for all image placeholders — these are stable URLs that won't change between test runs
- A JSDoc comment referencing the Figma node ID so the story stays traceable to its design source

```tsx
/**
 * Visual diff baseline for automated testing.
 * Figma node: {fileKey}?node-id={nodeId}
 */
export const FigmaDefault: Story = {
  parameters: {
    layout: 'fullscreen',
  },
  args: {
    // Use exact text from Figma design context
    // Use https://picsum.photos/id/{n}/{width}/{height} for image fields
    ...figmaDefaultMockData,
  },
};
```

If the mock data for `FigmaDefault` is meaningfully different from the existing `Default` story mock, define a separate `figmaDefaultMockData` export in the `.mock.ts` file rather than duplicating inline args.

The `FigmaDefault` story will fail to render correctly if `layout: 'fullscreen'` is missing — the Storybook wrapper padding shifts element positions and corrupts the pixel diff.

### Step 9: Offer Automated Testing

After the component files and `FigmaDefault` story are created, check the developer config:

```bash
cat .solution/developer-config.json 2>/dev/null || echo "{}"
```

If `skipComponentTests` is `true` in the config, **skip this step entirely** — do not offer or mention testing. The developer will trigger it manually when they are ready.

Otherwise, ask:

> *"The component and FigmaDefault story are ready. Would you like to run automated testing now? This will compare the Storybook rendering against Figma and check accessibility and VXA conventions."*

If the user says yes, load and follow the `automated-component-testing` skill. The Figma file key and node ID from this session are the required inputs — no need to re-fetch them.

If the user says no or wants to review the component first, continue without loading the testing skill.

## VXA Implementation Rules

### Component Organization

All VXA components live in `headapps/nextjs-content-sdk/src/components/vxa/{component-name}/` with this structure:

| File | Purpose |
|---|---|
| `{Name}.props.ts` | TypeScript interfaces — Sitecore field types and rendering params |
| `{Name}.tsx` | Main export — reads `isPageEditing` from Sitecore and routes to variants |
| `variants/{Name}Default.tsx` | All visual JSX and Tailwind classes live here |
| `{Name}.mock.tsx` | Realistic mock data for Storybook and tests |
| `{Name}.stories.tsx` | Storybook story — default variant plus color scheme variants |

Register each new component in `src/lib/component-map.ts`.

### Design System Integration

- Map Figma colors to VXA semantic tokens: `bg-primary`, `text-foreground`, `bg-accent`, etc.
- Map Figma font sizes to the project's typography classes from `typography.instructions.md` (not Tailwind defaults)
- Map Figma spacing to Tailwind's numeric scale (`p-4`, `gap-6`, `m-8`)
- Map Figma border radius to `rounded-default` (not `rounded-lg` or `rounded-[8px]`)
- When a matching VXA component exists (`ButtonBase`, `ImageWrapper`, `SitecoreLink`), use it

### Code Quality

- No hardcoded values when a VXA token exists
- No arbitrary Tailwind values (`text-[24px]`, `max-w-[800px]`) when a token matches
- TypeScript interfaces follow the three-part props pattern (see VXA patterns reference)
- No `@sitecore-jss/*` imports — use `@sitecore-content-sdk/nextjs`

## Examples

### Example 1: Implementing a Hero Component

User says: "Implement this Figma hero: https://figma.com/design/kL9xQn2VwM8pYrTb4ZcHjF/DesignSystem?node-id=42-15"

**Actions:**

1. Parse URL → fileKey=`kL9xQn2VwM8pYrTb4ZcHjF`, nodeId=`42-15`
2. Run `get_design_context(fileKey="kL9xQn2VwM8pYrTb4ZcHjF", nodeId="42-15")`
3. Run `get_screenshot(fileKey="kL9xQn2VwM8pYrTb4ZcHjF", nodeId="42-15")` for visual reference
4. Download any hero images from the assets endpoint
5. Map Figma tokens: heading → typography class from `typography.instructions.md` + `font-semibold`, body → typography class, CTA → `<ButtonBase>`
6. Create 5-file VXA component set: `Hero.props.ts`, `Hero.tsx`, `variants/HeroDefault.tsx`, `Hero.mock.tsx`, `Hero.stories.tsx`
7. Use `@container` on section root, `getColorClassNamesCva(colorScheme)` for themed background
8. Register in `component-map.ts`
9. Validate against screenshot for spacing, colors, typography

**Result:** VXA Hero component with Sitecore field editing support, matching Figma design.

### Example 2: Implementing a Card Grid Section

User says: "Build this card grid: https://figma.com/design/pR8mNv5KqXzGwY2JtCfL4D/Components?node-id=10-5"

**Actions:**

1. Parse URL → fileKey=`pR8mNv5KqXzGwY2JtCfL4D`, nodeId=`10-5`
2. Run `get_metadata` to understand the grid structure (section wrapper + individual cards)
3. Run `get_design_context` for the section and a sample card separately
4. Run `get_screenshot` for the full section
5. Map: section heading → `<Text>` + typography class from `typography.instructions.md`, cards → `bg-card text-card-foreground rounded-default`, images → `<ImageWrapper>`
6. Use `@container` for responsive grid column count
7. Gate optional fields: `{(!!fields.description?.value || isPageEditing) && ...}`
8. Create full VXA component set, register in `component-map.ts`

**Result:** VXA card grid with responsive container queries and Sitecore editing support.

## Best Practices

### Always Start with Context

Never implement based on assumptions. Always fetch `get_design_context` and `get_screenshot` first.

### Incremental Validation

Validate frequently during implementation, not just at the end. This catches issues early.

### Document Deviations

If you must deviate from the Figma design (e.g., for accessibility or technical constraints), document why in code comments.

### Reuse Over Recreation

Always check for existing components before creating new ones. Consistency across the codebase is more important than exact Figma replication.

### Design System First

When in doubt, prefer the project's design system patterns over literal Figma translation.

## Common Issues and Solutions

### Issue: Figma output is truncated

**Cause:** The design is too complex or has too many nested layers to return in a single response.
**Solution:** Use `get_metadata` to get the node structure, then fetch specific nodes individually with `get_design_context`.

### Issue: Design doesn't match after implementation

**Cause:** Visual discrepancies between the implemented code and the original Figma design.
**Solution:** Compare side-by-side with the screenshot from Step 3. Check spacing, colors, and typography values in the design context data.

### Issue: Assets not loading

**Cause:** The Figma MCP server's assets endpoint is not accessible or the URLs are being modified.
**Solution:** Verify the Figma MCP server's assets endpoint is accessible. The server serves assets at `localhost` URLs. Use these directly without modification.

### Issue: Design token values differ from Figma

**Cause:** The project's design system tokens have different values than those specified in the Figma design.
**Solution:** When project tokens differ from Figma values, prefer project tokens for consistency but adjust spacing/sizing to maintain visual fidelity.

## Related Skills

| Skill | When to use instead |
|---|---|
| `figma-extract-tokens` | Extracting design variables for theme CSS and instruction docs (uses `get_variable_defs`) |
| `xmc-component` | Building a VXA component with full Sitecore items + Next.js files (via `jira-ticket-developer`) |
| `figma-token-reference` | Creating a visual token reference page in Figma (optional) |