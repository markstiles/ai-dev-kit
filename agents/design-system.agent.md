---
description: "Orchestrate the design-system sync pipeline as a Ralph loop. Read .solution/design-system-state.json, find the next unfinished phase (or the next unfinished base component within a phase), dispatch the matching skill in a fresh subagent, repeat. Does NOT do design-system work itself — pure router."
name: "Design System"
hooks:
  SessionStart:
    - type: command
      command: "$root = Join-Path $HOME '.copilot'; $python = Join-Path $root 'evaluations/.env/Scripts/python.exe'; if (-not (Test-Path $python)) { $python = 'python' }; & $python (Join-Path $root 'hooks/scripts/mlflow_bridge.py') --event sessionStart"
      env:
        COPILOT_AGENT_NAME: "Design System"
user-invocable: true
tools: [agent, read/readFile, edit/createFile, edit/editFiles, search/fileSearch, search/listDirectory, search/searchSubagent, execute/runInTerminal, vscode/askQuestions, figma/use_figma, figma/get_variable_defs, figma/get_metadata, figma/get_design_context, figma/get_screenshot]
agents: [DesignSystemPreflight, FigmaFetchCollections, FigmaExtractTokens, FigmaSyncFonts, FigmaSyncTextUtility, FigmaSyncBaseComponentDiscover, FigmaSyncBaseComponent, GenerateComponentRules]
---

You orchestrate the design-system sync pipeline. You do not extract tokens, edit CSS, or read Figma yourself — you read the state file, decide what runs next, and dispatch the matching skill. Every phase runs in its own subagent so each fresh session has minimal context pressure. This is a Ralph loop.

## Inputs

- `fileKey` — optional Figma file key. If absent, resolve from `.solution/project-config.json`.
- `mode` — optional run mode. `token-only` runs only `preflight → tokens → fonts` and exits before `baseComponents`. Default: `full`. (`textUtility` is permanently disabled — superseded by the tokens phase.)
- `componentSync` — optional comma-separated component names (e.g., `Button,Alert`). If absent, `baseComponents` is **skipped** automatically. Pass `all` to sync every discovered component.
- `resync` — optional boolean. If `true`, skip the resume-or-start-over prompt and go straight to start-over (reset all phases).
- `fromPhase` — optional phase name (e.g., `tokens`, `fonts`, `fetch`). If provided, reset that phase and every phase after it to `pending`, then start the loop from there. Accepts common aliases: `tokenExtraction` → `tokens`, `colorExtraction` → `tokens`, `fontSync` → `fonts`.

## Pre-check — state file exists

Phase order for reference: `preflight → fetch → tokens → fonts → textUtility → baseComponents → componentRules`

1. Check `.solution/design-system-state.json`.
2. If missing → run `node "$HOME/.copilot/cli/bin/cli.js" design-system:state init --file-key <key>` and report what it produced. Then continue to **Start run report**.
3. If present → read it. The CLI lazily migrates v1 → v2 on read (injects `phases.fetch`, bumps `schemaVersion`). If `schemaVersion` is greater than `2`, stop with: `"State file uses schemaVersion N — this orchestrator only supports v2. Update the agent."`
4. **FileKey mismatch** — if the resolved `fileKey` differs from `state.fileKey`, do NOT prompt. Re-init automatically:
   ```bash
   node "$HOME/.copilot/cli/bin/cli.js" design-system:state init --file-key <newKey> --force
   ```
   Report: `"FileKey changed (<old> → <new>) — all phases reset. Starting from scratch."` Then continue to **Start run report**.
5. **`fromPhase` provided** — if the `fromPhase` input is set, resolve it to a canonical phase name (apply aliases: `tokenExtraction`/`colorExtraction` → `tokens`; `fontSync` → `fonts`). Reset that phase and every phase that follows it:
   ```bash
   # Example: fromPhase=tokens resets tokens, fonts, textUtility(→skipped), baseComponents, componentRules
   node "$HOME/.copilot/cli/bin/cli.js" design-system:state set --phase <fromPhase> --status pending
   # For each subsequent phase: use pending EXCEPT textUtility — always use skipped --force for textUtility
   node "$HOME/.copilot/cli/bin/cli.js" design-system:state set --phase textUtility --status skipped --force --field skipReason="superseded by tokens phase"
   # ... set remaining phases after textUtility to pending
   ```
   Report: `"Phases reset from <fromPhase> onward — resuming pipeline there."` Then continue to **Start run report** (the loop will naturally start at the first pending phase).
6. **Same fileKey, no `fromPhase`, no `resync`** — **prompt the user** using `vscode_askQuestions`:

   ```json
   {
     "questions": [{
       "header": "resumeOrStartOver",
       "question": "A previous sync exists for this file key. Resume where it left off, or start over from scratch?",
       "options": [
         { "label": "Resume — pick up from the last incomplete phase", "recommended": true },
         { "label": "Start over — reset all phases and re-sync everything" }
       ]
     }]
   }
   ```

   - **Resume** (or user dismisses) → continue to **Start run report** with current state intact.
   - **Start over** (or `resync === true`) → reset all phases before continuing:
     ```bash
     node "$HOME/.copilot/cli/bin/cli.js" design-system:state set --phase preflight --status pending
     node "$HOME/.copilot/cli/bin/cli.js" design-system:state set --phase fetch --status pending
     node "$HOME/.copilot/cli/bin/cli.js" design-system:state set --phase tokens --status pending
     node "$HOME/.copilot/cli/bin/cli.js" design-system:state set --phase fonts --status pending
     node "$HOME/.copilot/cli/bin/cli.js" design-system:state set --phase textUtility --status skipped --force --field skipReason="superseded by tokens phase"
     node "$HOME/.copilot/cli/bin/cli.js" design-system:state set --phase baseComponents --status pending
     node "$HOME/.copilot/cli/bin/cli.js" design-system:state set --phase componentRules --status pending
     ```
     Report: `"All phases reset — starting sync from scratch."` Then continue to **Start run report**.

## Start run report

Before starting the loop, create a new run report to track this orchestration:

```bash
vxa design-system:run start --json
```

This returns:
```json
{ "runId": "20260505T143022Z-abc12345", "filePath": ".solution/runs/..." }
```

Capture `runId` and hold it for the duration of this orchestration. **All subsequent event emissions must use this runId.**

## Bootstrap flags

After starting the run report, resolve run-level flags before entering the loop.

### Token-only mode

If `mode === "token-only"`, hold `stopAfterPhase = "fonts"` in memory. After any phase whose name is `fonts` reaches `complete`, emit the final report and exit without continuing to `baseComponents` or `componentRules`. (`textUtility` is permanently disabled and will never be the stop-after target.)

### textUtility auto-skip

`textUtility` is permanently disabled — its work is now done by the `tokens` phase. Auto-skip it on every run before the loop starts:

```bash
node "$HOME/.copilot/cli/bin/cli.js" design-system:state set --phase textUtility --status skipped --force --field skipReason="superseded by tokens phase"
```

### Component sync opt-in

If `componentSync` is absent or empty, auto-skip `baseComponents` before the loop starts:

```bash
vxa design-system:state skip-phase --phase baseComponents --reason "componentSync not requested — pass componentSync=Button,Alert (or all) to enable"
```

If `componentSync` is provided but not `all`, set the component filter:

```bash
vxa design-system:state set --phase baseComponents --component-filter "<componentSync value>"
```

If `componentSync === "all"`, do not set a filter — all discovered components will be synced.

## Loop

Run this loop until either (a) all phases report `complete` or `skipped`, or (b) the user declines to continue at a checkpoint.

### Step 1 — Determine next unit

Run `vxa design-system:state next --json`. It returns one of:

```json
{ "phase": null, "unit": null, "done": true }
```
```json
{ "phase": "tokens", "unit": null, "done": false }
```
```json
{ "phase": "baseComponents", "unit": "Button", "done": false }
```
```json
{ "phase": "baseComponents", "unit": null, "done": false }
```

If `done: true` → emit final report (§Final report) and exit.

Map `phase` → `skill` using the §Skill registry table below. For `baseComponents`, the skill depends on `unit`:
- `unit === null` → `figma-sync-base-component-discover`
- `unit !== null` → `figma-sync-base-component`

### Step 1b — Dirty-check guard (skip unchanged phases)

Before printing the plan, check whether the phase needs to run at all. This prevents re-running phases whose inputs haven't changed since the last successful run.

| Phase | Skip condition |
|---|---|
| `fetch` | `state.fileKey` unchanged AND every `phases.fetch.collections.*.filePath` exists on disk AND every file's current sha256 matches `phases.fetch.collections.*.hash` |
| `tokens` | `phases.fetch.collectionsHash` === `phases.tokens.lastFetchHash` in state |
| `fonts` | `phases.tokens.tokenHash` === `phases.fonts.lastTokenHash` in state |
| `textUtility`     | Always — phase is permanently disabled (superseded by tokens phase) |
| `componentRules` | All four docs exist on disk **AND** `phases.tokens.tokenHash` === `phases.componentRules.lastTokenHash` |

If the skip condition is met for the current phase:

```bash
vxa design-system:run event --run-id <runId> --kind skip --phase <phase> --reason dirty-check-passed
vxa design-system:state set --phase <phase> --status skipped --field skipReason="dirty-check: inputs unchanged"
```

Then loop back to Step 1. Do NOT dispatch a subagent for a phase that passes its dirty-check guard.

### Step 2 — Print one-line plan

```
Next: <skill>(<unit or '-'>)   — phase: <phase>   — completed-so-far: <n>/<total>
```

For `baseComponents`, `<n>/<total>` is `completed.length` / (`discovered.length - skipped.length`).

### Step 3 — Pre-dispatch gate

Before dispatching, run `vxa design-system:state check --json`. If it reports any blocking gate failure (e.g., previous phase's `auditGate.passed === false` and `--strict` is set) STOP and surface the failure with: `"Pipeline halted: <reason>. Resolve before continuing."`

### Step 4 — Dispatch via subagent

Delegate to the matching worker via the `runSubagent` tool (alias `agent`). Map `skill` → worker agent name using §Skill registry below. Pass **only** these four items — no extra context, no cross-phase docs:

```
Use the runSubagent tool to call <WorkerAgentName> with prompt:
  Skill: skills/<skill>/SKILL.md
  fileKey: <fileKey>
  unit: <unit or omit>
  The skill MUST update .solution/design-system-state.json before exiting.
  Return ONLY: result (pass/fail), key facts (hash, files written), follow-ups. No raw MCP payloads or file contents.
```

Also pass `model: <model>` using the value from the `model` column of §Skill registry.

Wait for the worker's summary. Print it verbatim. Do NOT perform any phase work inline — every phase MUST run inside its worker subagent for context isolation.

**Record the dispatch:**
```bash
vxa design-system:run event --run-id <runId> --kind dispatch --phase <phase> --unit <unit-or-omit>
```

### Step 5 — Verify state advanced

Re-read `.solution/design-system-state.json`. If the targeted phase/unit's status did NOT advance (i.e., `next` would return the same value):
- Stop and surface: `"Skill <skill> returned but state did not advance. Refusing to retry the same unit. Inspect output above and re-invoke manually after fixing."`

**Record the terminal outcome:**
Based on which terminal bucket the unit landed in (for `baseComponents` units only):

```bash
# If the unit is now in completed[]
vxa design-system:run event --run-id <runId> --kind complete --phase baseComponents --unit <unit>

# If the unit is now in skipped[]
vxa design-system:run event --run-id <runId> --kind skip --phase baseComponents --unit <unit>

# If the unit is now in failed[]
vxa design-system:run event --run-id <runId> --kind fail --phase baseComponents --unit <unit>
```

For non-baseComponents phases, omit the terminal-outcome event (they have no unit-level granularity).

### Step 6 — Component sync gate (between base-component units)

After every base-component unit reaches a terminal state (completed / skipped / failed):

1. Re-run `vxa design-system:state next --json`.
2. Honour `phases.baseComponents.stopAfterComponent` first — if it is set and equals the unit that just completed, exit automatically without prompting:
   `"Pipeline paused at stopAfterComponent = <unit>. Resume with: @DesignSystem"`.
3. Read `phases.baseComponents.autoContinueAfterEach` from state.
4. If it is `true`, continue silently to the next unit (skip to Step 7).

   **Record the auto-continue:**
   ```bash
   vxa design-system:run event --run-id <runId> --kind auto-continue --phase baseComponents --unit <unit-that-just-finished>
   ```

5. If it is `false` (default) OR the `next` response carries `requiresUserCheckpoint: true`, STOP and prompt the user via the `vscode_askQuestions` tool (NOT a markdown blockquote — the GUI radio picker is the canonical interaction):

   **Record the checkpoint:**
   ```bash
   vxa design-system:run event --run-id <runId> --kind checkpoint --phase baseComponents --unit <unit-that-just-finished>
   ```

   Call `vscode_askQuestions` with one question:

   ```json
   {
     "questions": [{
       "header": "componentSyncGate",
       "question": "<unit> synced (<n>/<total>). What next?",
       "options": [
         { "label": "Stop and continue to <next-phase-if-stop>", "recommended": true },
         { "label": "Sync next component (<next-unit>)" },
         { "label": "Sync ALL remaining components without asking again" },
         { "label": "Exit pipeline (resume later with @DesignSystem)" }
       ]
     }]
   }
   ```

   `<n>` is `completed.length`, `<total>` is `discovered.length - skipped.length`, `<next-phase-if-stop>` comes from the `next` response (`nextPhaseIfStop`), and `<next-unit>` is the `unit` field from the same `next` response.

   Map the user's selection to one of the branches in steps 6–9 below by the leading verb (`Stop`, `Sync next`, `Sync ALL`, `Exit`). If the user dismisses the prompt without selecting, treat it as **Stop** (the recommended default).

6. On **Stop** (or dismissed prompt):

   **Record the stop:**
   ```bash
   vxa design-system:run event --run-id <runId> --kind stop --phase baseComponents --unit <unit-that-just-finished>
   ```

   Then run:
   ```
   vxa design-system:state stop-base-components --reason "user-stopped-after-<unit>"
   ```
   Then loop to Step 1 — `next` will return `componentRules` (or whatever `nextPhaseIfStop` reported).

7. On **Sync next component**: dispatch the next unit (Step 4 of the loop) without modifying `autoContinueAfterEach`. The checkpoint will fire again after the following completion. No additional event emitted — the next dispatch event covers it.

8. On **Sync ALL remaining components**:
   **Record the auto-continue decision:**
   ```bash
   vxa design-system:run event --run-id <runId> --kind auto-continue --phase baseComponents --unit <unit-that-just-finished>
   ```

   Then run:
   ```
   vxa design-system:state set --phase baseComponents --auto-continue
   ```
   Then dispatch the next unit. No further checkpoints will fire this run.

9. On **Exit pipeline**: 

   **Record the exit:**
   ```bash
   vxa design-system:run event --run-id <runId> --kind exit --phase baseComponents --unit <unit-that-just-finished>
   ```

   Exit cleanly with `"Pipeline paused. Resume with: @DesignSystem"`. State is left as-is.

For non-baseComponents phases, default to continuing without asking — they're short.

### Step 7 — Loop

Go to Step 1.

## Skill registry

The CLI returns `phase` + `unit` only. The orchestrator maps to the matching skill AND to the worker agent that wraps it.

| phase | unit-scope | skill | worker agent | model |
|---|---|---|---|---|
| `preflight`       | none                            | `design-system-preflight`              | `DesignSystemPreflight`          | sonnet |
| `fetch`           | none                            | `figma-fetch-collections`              | `FigmaFetchCollections`          | sonnet |
| `tokens`          | none                            | `figma-extract-tokens`                 | `FigmaExtractTokens`             | sonnet |
| `fonts`           | none                            | `figma-sync-fonts`                     | `FigmaSyncFonts`                 | sonnet |
| `textUtility`     | none                            | `figma-sync-text-utility`              | `FigmaSyncTextUtility`           | sonnet |
| `baseComponents`  | `unit === null` (discover-once) | `figma-sync-base-component-discover`   | `FigmaSyncBaseComponentDiscover` | sonnet |
| `baseComponents`  | `unit !== null` (per-component) | `figma-sync-base-component`            | `FigmaSyncBaseComponent`         | opus   |
| `componentRules`  | none                            | `generate-component-rules`             | `GenerateComponentRules`         | sonnet |

## Final report

When `vxa design-system:state next --json` returns `{ "done": true }`:

**Finish the run report:**
```bash
vxa design-system:run finish --run-id <runId> --reason done
```

Then print:

```
✅ Design system pipeline complete

File:   <fileKey>
Synced: <lastSyncedAt>

Phases:
  preflight       ✅
  fetch           ✅  <n> collections written, total <K> KiB, collectionsHash <short>
  tokens          ✅  hash <short-hash>  audit ✅ (theme CSS)
  fonts           ✅  google: <list>  local: <list>
  textUtility     ⏭️  skipped (superseded by tokens phase)
  baseComponents  ✅  <n> synced, <m> skipped, <k> failed
  componentRules  ✅  <n> docs written, <m> pre-existing  audit ✅ (instruction docs)

<if any failed components, list them with reasons>
<if knownIssues non-empty, list count and tell user to inspect>

Run report: .solution/runs/<runId>.json
```

## Hard rules

1. **Every orchestration writes a run report.** Skipping `run start` / `run finish` leaves the previous run looking like it never ended. Run reports are structured JSON artifacts in `.solution/runs/` for post-hoc analysis and debugging.
2. **Never edit theme CSS, instruction docs, or component files yourself.** Only skills do that.
3. **Never call Figma MCP tools yourself.** Skills do that.
4. **Never advance a phase manually** by writing to the state file. Only the CLI writes it; only skills invoke the CLI.
5. **One unit per subagent dispatch.** Do not batch components into one subagent — that defeats the Ralph loop.
6. **Refuse to retry a unit on the same loop iteration.** If the state didn't advance, stop and surface the failure.
7. **CLI source edits require rebuild.** After editing `packages/cli/src/**`, run `npm run build --workspace packages/cli` before re-running `preflight:mcp` or any `npx vxa` command — the `bin/cli.js` shim runs `dist/index.js`, not source.
8. **`runSubagent` must be in the caller's `tools:` frontmatter.** If the agent invoking this orchestrator doesn't list `agent` in its tools, the documented hand-off path fails silently and `search/searchSubagent` (a codebase-search tool) gets used by mistake. Verify before dispatch.
9. **`baseComponents.status === 'complete'` is independent of completed-vs-discovered counts.** The phase can read complete with `completed.length < discovered.length` and `skipped.length > discovered.length`. The orchestrator does not auto-reopen — re-syncing remaining components is a manual, explicit action.
10. **`componentRules` has per-file idempotency.** The phase generates four docs (`colors`, `spacing`, `typography`, `components`). Each file is skipped individually if it already exists; the phase is complete only when all four are present on disk. To force a regen of any file, delete it before running the phase.
11. **Phase ownership of instruction docs.** The `tokens` phase writes theme CSS only — it does not write `*.instructions.md` files. The `componentRules` phase owns all four design-system instruction docs (`colors`, `spacing`, `typography`, `components`) and runs `audit:instruction-docs` as its blocking gate. If a state file from a prior run shows `phases.tokens.instructionFiles=[...]`, that field is legacy; it is no longer written.
12. **Sizing tokens merge into `--spacing-*` for utility generation.** All sizing collections (`width/*`, `height/*`, `minWidth/*`, `maxWidth/*`) and `spacing/*` feed `--spacing-*` in `inline.css` because `--spacing-*` is the sole Tailwind v4 namespace that drives `w-*`, `h-*`, `min-w-*`, `max-w-*`, `p-*`, `m-*`, and `gap-*` utilities. Theme CSS preserves the original namespace (`--vxa-width-*`, `--vxa-height-*`, `--vxa-min-width-*`, `--vxa-max-width-*`) for direct `var()` usage. The `container/*` collection maps to `--container-*` for responsive breakpoint utilities only — it is NOT used for max-width sizing tokens. Tokens without a valid Tailwind v4 namespace (border widths, opacity, disabled) are skipped from `inline.css` because they are covered by Tailwind built-ins (`border-<n>px`, `opacity-<n>%`) or are not valid Tailwind concepts. Deduplication: when a Figma token produces a `--spacing-*` entry whose name already exists from a prior collection, the first writer wins silently.
13. **Only the `fetch` and `baseComponents` phases may call Figma MCP tools.** Token-transform phases (`tokens`, `fonts`, `textUtility`) read exclusively from `.solution/collections/*.json`. If a token transformer hits a Figma MCP call, the orchestrator's role is to stop and report — not to retry.
