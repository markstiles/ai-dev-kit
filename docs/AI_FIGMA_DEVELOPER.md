# Figma Developer Guide

This guide explains how to use the `figma-developer` skill — the Figma-to-code execution layer that handles design implementation, token extraction, theme generation, and design system documentation for VXA projects.

**Skill file:** `.github/skills/figma-developer/SKILL.md`

---

## Table of Contents

1. [What It Does](#what-it-does)
2. [When to Use It](#when-to-use-it)
3. [How to Trigger It](#how-to-trigger-it)
4. [Task Routing](#task-routing)
5. [Building a Component from Figma](#building-a-component-from-figma)
6. [Setting Up or Updating the Design System](#setting-up-or-updating-the-design-system)
7. [Updating an Existing Component from Figma](#updating-an-existing-component-from-figma)
8. [Sub-Skills Reference](#sub-skills-reference)

---

## What It Does

The `figma-developer` skill handles all Figma-related development tasks:

- Translating Figma designs into production VXA components with pixel-perfect fidelity
- Extracting design tokens (colors, typography, spacing, radii) from Figma variables
- Generating Tailwind v4 multi-brand theme CSS from Figma
- Creating and updating design system documentation
- Keeping design tokens in sync between Figma and the codebase

It is called by the `jira-ticket-developer` skill when a Jira ticket contains a Figma URL, or directly by the `@Development` agent for on-demand theme generation.

---

## When to Use It

Use this skill when you need to:

- Implement a Figma design into production VXA code
- Sync updated design tokens from Figma into the project
- Set up or re-initialize the project's CSS and design token wiring
- Create or update design system documentation from Figma
- Update an existing component's visuals to match a new Figma design

---

## How to Trigger It

Describe what you want. The agent loads this skill automatically when the task involves Figma.

**Examples:**

```
Implement this Figma design as a VXA component:
https://figma.com/design/ABC123/MyProject?node-id=42-15

The brand colors changed in Figma — sync the updated tokens to the project

Set up the design system from the Figma file:
https://figma.com/design/ABC123/DesignSystem

Update the PromoCard to match the new Figma design
```

When working through the `@Development` agent on a Jira ticket that has a Figma URL, the `jira-ticket-developer` skill routes to `figma-developer` automatically.

---

## Task Routing

The skill decides which sub-skill to invoke based on what you give it:

| What you provide | What happens |
|---|---|
| Figma URL for a component (from Jira ticket) | `figma-implement-design` → returns visual code to `jira-ticket-developer` for merging with `xmc-component` output |
| Figma file — sync or bootstrap tokens | `figma-extract-tokens` (writes theme CSS + instruction docs) |
| Existing component + new Figma URL | Direct edit of `variants/{Name}Default.tsx` using VXA rules |

For a brand new project, the full sequence is:

```
figma-extract-tokens  (writes theme CSS + instruction docs in one pass)
                               ↓
              figma-implement-design  (returns visual code)
                               ↓
              jira-ticket-developer → xmc-component  (generates full component)
```

For a single new component from Figma when design tokens are already set up:

```
figma-implement-design → return visual code to xmc-component
```

---

## Building a Component from Figma

**What you need:** A Figma URL with a node ID pointing to the component or section frame.

**How to start:**

```
Implement this Figma component as a VXA component:
https://figma.com/design/kL9xQn2VwM8pYrTb4ZcHjF/DesignSystem?node-id=42-15
```

**What happens:**

1. Calls `get_design_context` on the node to read layout, typography, colors, and spacing
2. Calls `get_screenshot` to get a visual reference for comparison
3. Maps Figma tokens to CSS variables (`bg-primary`, typography classes from `typography.instructions.md`, etc.)
4. Generates the full 5-file VXA component set
5. Registers it in `component-map.ts`
6. Compares a Storybook screenshot against the Figma screenshot (if Storybook is running)

**Tips:**

- For complex designs with many nested layers, `get_metadata` is called first to get the node tree, then individual sections are fetched separately
- If you want Figma frames pushed back (Code Connect), mention it: "also push a Figma frame and write the Code Connect file"
- If you want the Sitecore rendering created too, say so: "and create the Sitecore rendering definition"

---

## Setting Up or Updating the Design System

The design system lives in two places:
- **Instruction files** (`.github/instructions/design-system/`) — documents the tokens so AI knows how to use them
- **Theme CSS files** (`headapps/nextjs-content-sdk/src/styles/themes/`) — the actual CSS that ships in the product

When Figma variables change (new brand, updated colors, new tokens), run both updates:

### First time / no tokens set up yet

```
Set up the design system from the Figma file:
https://figma.com/design/ABC123/DesignSystem
```

This will run `figma-extract-tokens` to extract all variables via `get_variable_defs`, write theme CSS files, and generate instruction docs.

### Updating existing tokens

```
The brand colors updated in Figma — sync the new tokens to the project
```

This runs `figma-extract-tokens` in sync mode — it detects existing files, diffs against Figma, and updates only changed values.

> **Note:** The theme CSS files (`brand-a.css`, `inline.css`, etc.) are auto-generated. Never edit them by hand — they will be overwritten on the next sync.

---

## Updating an Existing Component from Figma

When a component exists but needs visual changes to match a new Figma design:

```
Update the Hero component to match the new Figma design:
https://figma.com/design/ABC123/DesignSystem?node-id=12-5

The PromoCard spacing feels tight — update it to match current design tokens
```

This will:
1. Read the current component files to understand the existing structure
2. Get the Figma reference via `get_design_context` + `get_screenshot`
3. Edit `variants/{Name}Default.tsx` (and only that file, unless props need to change)
4. Verify the change doesn't break the mock or story

---

## Sub-Skills Reference

These are the sub-skills the `figma-developer` orchestrates:

| Skill | What it does |
|---|---|
| `figma-implement-design` | Translates a Figma node into production VXA code with pixel-perfect fidelity using `get_design_context` + `get_screenshot` |
| `figma-extract-tokens` | Extracts all design variables from Figma via `get_variable_defs` and writes both theme CSS files and instruction docs |
| `init-project-styles` | Wires design system tokens into the project entry stylesheet |

> **Standalone skill (not orchestrated):** `figma-token-reference` creates an optional visual `🔑 Token Reference` page in Figma as a style guide for designers. It is no longer part of any automated workflow — invoke it directly only when a designer explicitly requests it.
