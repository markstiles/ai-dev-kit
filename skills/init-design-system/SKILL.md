---
name: init-design-system
description: "Use when: setting up a design system from scratch from a Figma file, initializing design tokens for a new VXA project from Figma, running the full token extraction workflow from end to end, or onboarding a Figma file into the design-dev pipeline for the first time."
model: sonnet
effort: low
---

# Init Design System

Launcher for the design-system sync pipeline. The pipeline is a Ralph loop defined in `skills/design-system-sync/SKILL.md` — the `fetch` phase dispatches an isolated agent for context isolation (large Figma payloads); all other phases (preflight, tokens, fonts, componentRules) run inline.

## What you do

1. Confirm a Figma fileKey is available:
   - If the user provided a Figma URL in this conversation, parse `fileKey` from it.
   - Otherwise read `.solution/project-config.json` and use the active project's `figmaFileUrl`.
   - If neither is present, ask the user for a Figma URL and stop until provided.

2. Invoke the `design-system-sync` skill via the `Skill` tool. Pass `fileKey` plus any other inputs the user provided (`mode`, `componentSync`, `resync`, `fromPhase`).

3. Pass through whatever the pipeline reports. Do not add commentary, do not run the pipeline yourself.

## What you do NOT do

- Do not extract tokens, edit CSS, read Figma, or write instruction files.
- Do not run `node "$HOME/.claude/cli/bin/cli.js" design-system:state` directly — the orchestrator handles state.
- Do not loop. The `design-system-sync` skill owns the Ralph loop.

## Why this exists

The Setup agent's hand-off prompt and several docs reference `init-design-system` by name. This launcher preserves that contract while routing to the pipeline skill.
