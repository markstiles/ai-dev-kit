---
name: design-system-sync
description: "Orchestrates the design-system sync pipeline as a Ralph loop. Pulls Figma tokens, updates theme CSS, and regenerates design-system documentation. Base component sync is a separate standalone workflow."
model: sonnet
effort: high
---

# Design System Sync

Orchestrates the design-system pipeline. You do not extract tokens, edit CSS, or call Figma yourself — you read the state file, decide what runs next, and dispatch the matching skill or agent. Every heavy phase runs in its own subagent for context isolation. This is a Ralph loop.

Before running the design-system-sync, list every pipeline step with a rough duration estimate, then run it printing a one-line progress heartbeat at the start and end of each step.

Before applying any change that affects more than 3 files or 5 occurrences, show me a dry-run summary of exactly what will change and wait for my approval.

Check what write permissions the design-system-sync subagents need (especially .solution/collections/), and tell me exactly what to pre-approve so the pipeline won't stall on permission blocks.

## Caller requirements

The agent invoking this skill must have `agent` in its tools to dispatch heavy-phase subagents. Without it, the pipeline cannot run Figma-dependent phases. Verify before starting.

## Inputs

- `fileKey` — optional Figma file key. If absent, resolve from `.solution/project-config.json`.
- `resync` — optional boolean. If `true`, skip the resume-or-start-over prompt and go straight to start-over (reset all phases).
- `fromPhase` — optional phase name (e.g., `tokens`, `fonts`, `fetch`). If provided, reset that phase and every phase after it to `pending`, then start the loop from there. Accepts common aliases: `tokenExtraction` → `tokens`, `colorExtraction` → `tokens`, `fontSync` → `fonts`.

## Pre-check — state file exists

Phase order: `preflight → fetch → tokens → fonts → componentRules`

1. Check `.solution/design-system-state.json`.
2. If missing → run `node "$HOME/.claude/cli/bin/cli.js" design-system:state init --file-key <key>` and report what it produced. Then continue to **Start run report**.
3. If present → read it. The CLI lazily migrates v1 → v2 on read. If `schemaVersion` is greater than `2`, stop with: `"State file uses schemaVersion N — this orchestrator only supports v2. Update the agent."`
4. **FileKey mismatch** — if the resolved `fileKey` differs from `state.fileKey`, do NOT prompt. Re-init automatically:
   ```bash
   node "$HOME/.claude/cli/bin/cli.js" design-system:state init --file-key <newKey> --force
   ```
   Report: `"FileKey changed (<old> → <new>) — all phases reset. Starting from scratch."` Then continue to **Start run report**.
5. **`fromPhase` provided** — resolve to a canonical phase name (apply aliases: `tokenExtraction`/`colorExtraction` → `tokens`; `fontSync` → `fonts`). Reset that phase and every phase that follows it:
   ```bash
   node "$HOME/.claude/cli/bin/cli.js" design-system:state set --phase <fromPhase> --status pending
   # repeat for each subsequent phase in order
   ```
   Report: `"Phases reset from <fromPhase> onward — resuming pipeline there."` Then continue to **Start run report**.
6. **Same fileKey, no `fromPhase`, no `resync`** — prompt the user using `AskUserQuestion`:

   ```json
   {
     "questions": [{
       "header": "resumeOrStartOver",
       "question": "A previous sync exists for this file key. Resume where it left off, or start over from scratch?",
       "options": [
         { "label": "Resume (Recommended)", "description": "Pick up from the last incomplete phase" },
         { "label": "Start over", "description": "Reset all phases and re-sync everything" }
       ],
       "multiSelect": false
     }]
   }
   ```

   - **Resume** (or user dismisses) → continue to **Start run report** with current state intact.
   - **Start over** (or `resync === true`) → delete collection files and reset all phases before continuing:
     ```bash
     find .solution/collections/ -name "*.json" -delete 2>/dev/null; true
     node "$HOME/.claude/cli/bin/cli.js" design-system:state set --phase preflight --status pending --force
     node "$HOME/.claude/cli/bin/cli.js" design-system:state set --phase fetch --status pending --force
     node "$HOME/.claude/cli/bin/cli.js" design-system:state set --phase tokens --status pending --force
     node "$HOME/.claude/cli/bin/cli.js" design-system:state set --phase fonts --status pending --force
     node "$HOME/.claude/cli/bin/cli.js" design-system:state set --phase componentRules --status pending --force
     ```
     Report: `"All phases reset — starting sync from scratch."` Then continue to **Start run report**.

## Start run report

Before starting the loop, create a new run report:

```bash
node "$HOME/.claude/cli/bin/cli.js" design-system:run start --json
```

This returns:
```json
{ "runId": "20260505T143022Z-abc12345", "filePath": ".solution/runs/..." }
```

Capture `runId` and hold it for the duration of this orchestration. **All subsequent event emissions must use this runId.**

## Permissions pre-check

Before starting the loop, verify the fetch subagent has the Write permissions it needs. Read `.claude/settings.local.json` and confirm entries exist covering `.solution/collections/`, `.solution/design-system-state.json`, and `.solution/runs/`. The entries will include the full project path (e.g. `"Write(/abs/path/.solution/collections/*)"`).

```bash
cat .claude/settings.local.json
```

If any of the three are missing, stop and surface:

`"Missing Write permissions for the fetch subagent. Add these to .claude/settings.local.json before starting: Write(<projectPath>/.solution/collections/*), Write(<projectPath>/.solution/design-system-state.json), Write(<projectPath>/.solution/runs/*). Adding them mid-run does not reliably affect already-dispatched agents."`

Do NOT start the loop until all three are confirmed present.

## Loop

Run this loop until all phases report `complete` or `skipped`.

### Step 1 — Determine next unit

Run `node "$HOME/.claude/cli/bin/cli.js" design-system:state next --json`. It returns one of:

```json
{ "phase": null, "unit": null, "done": true }
```
```json
{ "phase": "tokens", "unit": null, "done": false }
```

If `done: true` → emit final report (§Final report) and exit.

Map `phase` → `skill` + `dispatch` using the §Skill registry table below.

### Step 1b — Dirty-check guard (skip unchanged phases)

Before dispatching, check whether the phase needs to run at all.

| Phase | Skip condition |
|---|---|
| `fetch` | `state.fileKey` unchanged AND every `phases.fetch.collections.*.filePath` exists on disk AND every file's sha256 matches `phases.fetch.collections.*.hash` |
| `tokens` | `phases.fetch.collectionsHash` === `phases.tokens.lastFetchHash` in state |
| `fonts` | `phases.tokens.tokenHash` === `phases.fonts.lastTokenHash` in state |
| `componentRules` | All four docs exist on disk **AND** `phases.tokens.tokenHash` === `phases.componentRules.lastTokenHash` |

If the skip condition is met:

```bash
node "$HOME/.claude/cli/bin/cli.js" design-system:run event --run-id <runId> --kind skip --phase <phase> --reason dirty-check-passed
node "$HOME/.claude/cli/bin/cli.js" design-system:state set --phase <phase> --status skipped --field skipReason="dirty-check: inputs unchanged"
```

Then loop back to Step 1.

### Step 2 — Print one-line plan

```
Next: <skill>   — phase: <phase>   — completed-so-far: <n>/<total>
```

### Step 3 — Pre-dispatch gate

Run `node "$HOME/.claude/cli/bin/cli.js" design-system:state check --json`. If it reports any blocking gate failure, stop and surface: `"Pipeline halted: <reason>. Resolve before continuing."`

### Step 4 — Dispatch

**Inline phases**: Read `skills/<skill>/SKILL.md` using readFile and execute its instructions in the current context. Pass `fileKey` as part of your execution context.

**Agent phase** (`fetch` only): The Figma fetch produces large raw payloads — run it in an isolated subagent to protect context.

Before dispatching, mark `fetch` as `in-progress` to block the CLI dirty-check auto-advance while the agent runs:
```bash
node "$HOME/.claude/cli/bin/cli.js" design-system:state set --phase fetch --status in-progress
```

Use the `Agent` tool (no subagent_type — general-purpose) with prompt:

```
Read and follow skills/figma-fetch-collections/SKILL.md.
fileKey: <fileKey>
The skill MUST update .solution/design-system-state.json before exiting.
Return ONLY: result (pass/fail), key facts (collections written, hash), follow-ups. No raw Figma payloads or collection JSON.
```

**Block here.** Do NOT call `design-system:state next` or loop to Step 1 until this agent returns. The Agent tool is synchronous — wait for its summary before proceeding.

Print the agent's summary verbatim.

**Record the dispatch:**
```bash
node "$HOME/.claude/cli/bin/cli.js" design-system:run event --run-id <runId> --kind dispatch --phase <phase>
```

### Step 5 — Verify state advanced

Re-read `.solution/design-system-state.json`. If the targeted phase's status did NOT advance, stop and surface: `"Skill <skill> returned but state did not advance. Refusing to retry. Inspect output above and re-invoke manually after fixing."`

### Step 6 — Loop

Go to Step 1.

## Skill registry

| phase | skill | dispatch |
|---|---|---|
| `preflight` | `design-system-preflight` | inline |
| `fetch` | `figma-fetch-collections` | agent (general-purpose, no subagent_type) |
| `tokens` | `figma-extract-tokens` | inline |
| `fonts` | `figma-sync-fonts` | inline |
| `componentRules` | `generate-component-rules` | inline |

`fetch` is the only agent phase — Figma MCP payloads need context isolation. All other phases run inline.

## Final report

When `node "$HOME/.claude/cli/bin/cli.js" design-system:state next --json` returns `{ "done": true }`:

**Finish the run report:**
```bash
node "$HOME/.claude/cli/bin/cli.js" design-system:run finish --run-id <runId> --reason done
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
  componentRules  ✅  <n> docs written, <m> pre-existing  audit ✅ (instruction docs)

<if knownIssues non-empty, list count and tell user to inspect>

Run report: .solution/runs/<runId>.json
```

## Output

On success, all phases report `complete` or `skipped` in `.solution/design-system-state.json`. Concrete artifacts written:

- `headapps/nextjs-content-sdk/src/styles/themes/brand-*.css` + `inline.css` — updated theme CSS (written by `tokens` phase)
- `headapps/nextjs-content-sdk/src/contexts/FontContext.tsx` — updated Google font imports (written by `fonts` phase, only if changes detected)
- `instructions/design-system/{colors,spacing,typography,components}.instructions.md` — regenerated token and component reference docs (written by `componentRules` phase)
- `.solution/runs/<runId>.json` — full run report with per-phase status, hashes, and any known issues

On failure: the failing phase is marked `failed` in state with an `errorMessage`. The orchestrator surfaces the failure and stops — it does not retry. The run report is still written (with `reason: failed`).

## Hard rules

1. **Every orchestration writes a run report.** Skipping `run start` / `run finish` leaves the previous run looking like it never ended.
2. **Never edit theme CSS, instruction docs, or component files yourself.** Only skills do that.
3. **Never call Figma MCP tools yourself.** Skills do that.
4. **Never advance a phase manually** by writing to the state file. Only the CLI writes it; only skills invoke the CLI.
5. **Refuse to retry a phase on the same loop iteration.** If the state didn't advance, stop and surface the failure.
6. **CLI source edits require rebuild.** After editing `packages/cli/src/**`, run `npm run build --workspace packages/cli` before re-running any CLI command — the `bin/cli.js` shim runs `dist/index.js`, not source.
7. **The calling agent must have `agent` in its tools.** If it does not, agent-phase dispatch fails silently. Verify before starting the loop.
8. **`componentRules` has per-file idempotency.** The phase generates four docs (`colors`, `spacing`, `typography`, `components`). Each file is skipped individually if it already exists; the phase is complete only when all four are present on disk. To force a regen of any file, delete it before running the phase.
9. **Phase ownership of instruction docs.** The `tokens` phase writes theme CSS only. The `componentRules` phase owns all four design-system instruction docs and runs `audit:instruction-docs` as its blocking gate.
10. **Sizing tokens merge into `--spacing-*` for utility generation.** All sizing collections (`width/*`, `height/*`, `minWidth/*`, `maxWidth/*`) and `spacing/*` feed `--spacing-*` in `inline.css` because `--spacing-*` is the sole Tailwind v4 namespace that drives `w-*`, `h-*`, `min-w-*`, `max-w-*`, `p-*`, `m-*`, and `gap-*` utilities. Theme CSS preserves the original namespace (`--vxa-width-*`, etc.) for direct `var()` usage. The `container/*` collection maps to `--container-*` for responsive breakpoint utilities only. Tokens without a valid Tailwind v4 namespace are skipped from `inline.css`. Deduplication: when a Figma token produces a `--spacing-*` entry whose name already exists from a prior collection, the first writer wins silently.
11. **Only the `fetch` phase may call Figma MCP tools.** Token-transform phases (`tokens`, `fonts`) read exclusively from `.solution/collections/*.json`. If a token transformer hits a Figma MCP call, stop and report — do not retry.
