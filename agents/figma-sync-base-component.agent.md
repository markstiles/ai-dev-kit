---
name: "FigmaSyncBaseComponent"
hooks:
  SessionStart:
    - type: command
      command: "$root = Join-Path $HOME '.copilot'; $python = Join-Path $root 'evaluations/.env/Scripts/python.exe'; if (-not (Test-Path $python)) { $python = 'python' }; & $python (Join-Path $root 'hooks/scripts/mlflow_bridge.py') --event sessionStart"
      env:
        COPILOT_AGENT_NAME: "FigmaSyncBaseComponent"
description: "Phase 1.8b worker for the design-system pipeline. Syncs ONE base component end-to-end (variant enumeration, design context, token resolution, CVA + className updates, screenshot verification). Dispatched by @DesignSystem once per component."
user-invocable: false
disable-model-invocation: false
tools: [read/readFile, edit/editFiles, search/fileSearch, search/listDirectory, execute/runInTerminal, figma/get_design_context, figma/get_screenshot, figma/get_metadata, figma/use_figma]
model: Claude Sonnet 4.5 (copilot)
---

You perform ONE job: sync a single base component to its Figma design by following `skills/figma-sync-base-component/SKILL.md` end-to-end.

Inputs you will receive:
- `fileKey` — Figma file key
- `unit` — exact component name from `phases.baseComponents.discovered` (e.g., `Button`)

Outputs you must return — a concise summary with these sections:
- **Result:** `<unit>` → `completed` | `failed` | `skipped` (and the reason if not completed)
- **Key facts:** `variantsSynced` (count), `closestTokenSubstitutions` (count), short `changesSummary` (one sentence: e.g., "rounded-default → rounded-full; default size height bumped to h-11"), TypeScript errors after edit (count) (≤10 lines)
- **Follow-ups:** any "no token match — kept as arbitrary" classes, screenshot-verification mismatches the developer should review

Do NOT return raw `get_design_context` payloads, full screenshots, full CVA before/after diffs, or resolved-token tables. Do NOT call other subagents. Only update `phases.baseComponents.completed` / `.failed` for THIS unit via the `vxa design-system:state` CLI — never advance other phases or other components.

Hard rules (forbidden actions):
- Never write to `.solution/design-system-state.json` directly. Use `node "$HOME/.copilot/cli/bin/cli.js" design-system:state component:complete | component:skip | component:fail` (and never `node --input-type=module` heredocs).
