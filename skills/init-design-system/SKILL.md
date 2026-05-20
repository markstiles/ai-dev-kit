---
name: init-design-system
description: "Use when: setting up a design system from scratch from a Figma file, initializing design tokens for a new VXA project from Figma, running the full token extraction workflow from end to end, or onboarding a Figma file into the design-dev pipeline for the first time."
model: sonnet
effort: low
---

# Init Design System

Launcher for the design-system sync pipeline. The pipeline is a Ralph loop driven by the `@DesignSystem` orchestrator agent — each phase runs in a fresh subagent so context pressure stays low and any session can be safely resumed.

## What you do

1. Confirm a Figma fileKey is available:
   - If the user provided a Figma URL in this conversation, parse `fileKey` from it.
   - Otherwise read `.solution/project-config.json` and use the active project's `figmaFileUrl`.
   - If neither is present, ask the user for a Figma URL and stop until provided.

2. Hand off to the orchestrator. Delegate via the `runSubagent` tool (alias `agent`) so the orchestrator runs in an isolated context:

   ```
   Use the runSubagent tool to call the DesignSystem orchestrator agent with prompt:
     Run the @DesignSystem orchestrator with:
       fileKey: <fileKey>
     Return its final output verbatim.
   ```

   Note: `search/searchSubagent` is a codebase-search tool, not an agent runner. The orchestrator itself dispatches each phase to its matching worker agent (e.g., `DesignSystemPreflight`, `FigmaFetchCollections`, `FigmaExtractTokens`, `FigmaSyncFonts`, `FigmaSyncTextUtility`, `FigmaSyncBaseComponentDiscover`, `FigmaSyncBaseComponent`, `GenerateComponentRules`) via `runSubagent`.

3. Pass through whatever the orchestrator reports. Do not add commentary, do not run the pipeline yourself.

## What you do NOT do

- Do not extract tokens, edit CSS, read Figma, or write instruction files.
- Do not run `vxa design-system:state` directly — the orchestrator handles state.
- Do not loop. The orchestrator owns the Ralph loop.

## Why this exists

The Setup agent's hand-off prompt and several docs reference `init-design-system` by name. This launcher preserves that contract while routing to the new pipeline.
