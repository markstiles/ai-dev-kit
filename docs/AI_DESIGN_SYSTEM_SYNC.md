# Design System Sync — Pipeline & CLI Reference

End-to-end reference for the design-system sync workflow: how the `@DesignSystem` orchestrator runs, the phases it dispatches, the state file it pivots on, and the full set of `vxa` CLI commands that support the pipeline.

If you only want to run a sync, start at the [Quick Start](#quick-start) and let the orchestrator drive everything. The rest of this doc is the contract that skills, agents, and human operators all share.

---

## Table of contents

1. [Quick start](#quick-start)
2. [Architecture overview](#architecture-overview)
3. [Pipeline phases](#pipeline-phases)
4. [State file — `.solution/design-system-state.json`](#state-file)
5. [Project config inputs — `.solution/project-config.json`](#project-config-inputs)
6. [Generated artifacts](#generated-artifacts)
7. [CLI command reference](#cli-command-reference)
8. [Troubleshooting](#troubleshooting)

---

## Quick start

```bash
# 1. Make sure your active project in .solution/project-config.json has figmaFileUrl set.
# 2. Hand off to the orchestrator (from the Development agent or directly):
#    @DesignSystem fileKey: <fileKey>
#
# The orchestrator will:
#   - call `vxa design-system:state init` if no state exists
#   - run `vxa design-system:run start` to open a run report
#   - loop: read `state next` → dispatch the next phase's worker subagent →
#     re-read state → emit `run event` → optionally checkpoint → repeat
#   - exit when all phases are `complete` or `skipped`
```

To resume an interrupted run, just invoke `@DesignSystem` again — it picks up from the next pending unit recorded in the state file.

---

## Architecture overview

The pipeline is a **Ralph loop**: a single orchestrator that, on every tick, asks the state file what to do next, dispatches a fresh subagent to do that one unit of work, and reads the state file again to decide whether to advance, checkpoint, or stop.

```
┌─────────────────────────────────────────────────────────────────┐
│  @DesignSystem orchestrator   (.github/agents/design-system…)   │
│                                                                 │
│   ┌───────────────────────┐    ┌────────────────────────┐       │
│   │ vxa design-system:    │    │ vxa design-system:run  │       │
│   │   state next --json   │    │   start | event | finish│      │
│   └───────────┬───────────┘    └───────────┬────────────┘       │
│               │                            │                    │
│               ▼                            ▼                    │
│        decide phase + unit         per-run timeline             │
│               │                                                 │
│               ▼                                                 │
│   ┌──────────────────────────────────────────────────┐          │
│   │ runSubagent → worker agent → SKILL.md execution  │          │
│   │                                                  │          │
│   │  ┌─ DesignSystemPreflight    (preflight)         │          │
│   │  ├─ FigmaExtractTokens       (tokens)            │          │
│   │  ├─ FigmaSyncFonts           (fonts)             │          │
│   │  ├─ FigmaSyncTextUtility     (textUtility)       │          │
│   │  ├─ FigmaSyncBaseComponentDiscover (discover)    │          │
│   │  ├─ FigmaSyncBaseComponent   (one component)     │          │
│   │  └─ GenerateComponentRules   (componentRules)    │          │
│   └──────────────────────────────────────────────────┘          │
│               │                                                 │
│               ▼                                                 │
│   skill writes state via `vxa design-system:state set`          │
│   orchestrator reads state, emits a run event, loops            │
└─────────────────────────────────────────────────────────────────┘
```

Three rules make the loop safe:

1. **One unit, one subagent.** Every phase runs in a fresh `runSubagent` call so context pressure stays low and any session can resume the work.
2. **State is the only source of truth.** The orchestrator reads `.solution/design-system-state.json` between every step. If a worker returns but the state did not advance, the orchestrator refuses to retry — surfaces the error and stops.
3. **CLI mediates writes.** Skills MUST call `vxa design-system:state …` to update phase status and component buckets. No skill writes the JSON directly.

---

## Pipeline phases

Phases run in this order (defined in `packages/cli/src/utils/designSystemState.ts` as `PHASE_ORDER`):

| # | Phase | Skill | Worker agent | What it does |
|---|---|---|---|---|
| 0 | `preflight` | `design-system-preflight` | `DesignSystemPreflight` | Resolve Figma `fileKey`, pick extraction Path A/B (Figma Desktop vs. manual export), initialize state file. Clears stale generated docs when fileKey changes. |
| 1 | `tokens` | `figma-extract-tokens` | `FigmaExtractTokens` | Extract Figma variables → write `themes/brand-*.css`, `inline.css`, and instruction docs (`colors`, `typography`, `spacing`). |
| 2 | `fonts` | `figma-sync-fonts` | `FigmaSyncFonts` | Detect Google vs local fonts in the new theme CSS; update `FontContext.tsx`. Reads `vxa fonts:detect`. |
| 3 | `textUtility` | `figma-sync-text-utility` | `FigmaSyncTextUtility` | Generate `text-vxa.css` responsive text utilities from the Figma "Tailwind CSS Font Classes" collection. |
| 4a | `baseComponents` (discover, `unit === null`) | `figma-sync-base-component-discover` | `FigmaSyncBaseComponentDiscover` | List components on the Figma "ShadCN" page, match each to `src/components/vxa/ui/*.tsx`, write `phases.baseComponents.discovered[]`. Runs **once** per pipeline. |
| 4b | `baseComponents` (sync, `unit === <Name>`) | `figma-sync-base-component` | `FigmaSyncBaseComponent` | Sync **one** component end-to-end: enumerate variants, extract design context, resolve to closest tokens, update CVA + className strings, screenshot-verify. Dispatched once per unit in `discovered[]`. |
| 5 | `componentRules` | `generate-component-rules` | `GenerateComponentRules` | Generate `components.instructions.md` from a codebase scan. Idempotent — skips if the file already exists. |

### Extraction paths (Path A vs Path B)

Set during preflight and recorded in `project-config.json` → `designSystemExtraction.path`:

| Value | Meaning | What downstream phases use |
|---|---|---|
| `A` | Figma Desktop plugin available (`use_figma` MCP tool works). | Live extraction via `use_figma` / `get_variable_defs`. |
| `A_DEFERRED` | User wanted A but the plugin probe failed and they declined to switch. Treated like A; phases will surface the gap. |
| `B` | Manual export — user pasted a path to `.json` files exported from the Figma Variables panel. | Reads exported JSON via `vxa figma:normalize-export` etc. |

### Checkpoints between base components

After every base-component unit reaches a terminal state (`completed`/`skipped`/`failed`), the orchestrator checkpoints unless one of these is true:

- `phases.baseComponents.autoContinueAfterEach === true` (set by `vxa design-system:state set --phase baseComponents --auto-continue`)
- `phases.baseComponents.stopAfterComponent === <unit>` (set by `--stop-after-component`) → orchestrator exits after that unit

Checkpoint prompt offers four choices:
- **Enter (default)** — stop component sync, advance to `componentRules` (calls `vxa design-system:state stop-base-components`)
- **`c`** — continue with the next single component
- **`a`** — auto-continue all remaining components
- **`x`** — exit cleanly, leave state as-is

---

## State file

Path: `.solution/design-system-state.json`. Owned by `vxa design-system:state` — never edit by hand.

### Top-level shape

```jsonc
{
  "schemaVersion": 1,
  "fileKey": "X17sXaB4iVZfB7I1Yj0KNX",
  "extractionPath": "A",                  // "A" | "A_DEFERRED" | "B"
  "exportFilePath": null,                 // absolute path when extractionPath === "B"
  "docsDir": ".github/instructions/design-system",
  "phases": {
    "preflight":      { "status": "complete", … },
    "tokens":         { "status": "complete", "tokenHash": "sha256:…", "themeFiles": [...], "instructionFiles": [...], "auditGate": { "command": "audit:token-refs", "passed": true } },
    "fonts":          { "status": "complete", "google": [...], "local": [...] },
    "textUtility":    { "status": "complete", "outputFile": "...", "auditGate": {...} },
    "baseComponents": {
      "status": "complete",
      "discovered": [ { "name": "Button", "filePath": "...", "figmaNodeId": "1:234" }, ... ],
      "completed":  [ { "name": "Button", "filePath": "...", "variantsSynced": 12, "changesSummary": "...", "completedAt": "…" } ],
      "skipped":    [ { "name": "Sheet", "reason": "excluded — complex overlay/layout" } ],
      "failed":     [],
      "stopAfterComponent": null,
      "autoContinueAfterEach": false
    },
    "componentRules": { "status": "complete", "outputFile": "…/components.instructions.md", "alreadyExisted": false }
  },
  "knownIssues": [
    { "phase": "tokens", "issue": "…", "severity": "warn", "category": "missing-var", "ref": "--vxa-…", "source": "audit:theme-parity", "loggedAt": "…" }
  ],
  "lastUpdatedAt": "2026-05-06T14:30:22Z"
}
```

### Phase status values

`pending` → `in-progress` → `complete` | `failed` | `skipped`

Each CSS-producing phase (`tokens`, `fonts`, `textUtility`) has a **generated-CSS validation gate**: `vxa design-system:state set --status complete` will refuse the transition if `vxa audit:generated-css` reports any error-severity finding. Bypass with `--force` (not recommended).

### `knownIssues[]`

Per-phase triage log. Skills append entries via `vxa design-system:state issue add` instead of rewriting the array. Each entry carries `phase`, `issue`, `severity` (`info`/`warn`/`error`), `category`, `ref`, `suggestedAction`, and `source`.

### Run reports — `.solution/runs/<runId>.json`

Separate from the state file. The orchestrator opens one run report per orchestration via `vxa design-system:run start` and emits dispatch / complete / skip / fail / checkpoint / stop / auto-continue / exit events through `vxa design-system:run event`. `vxa design-system:run finish` writes the summary plus a final state snapshot. Useful for retrospectives and `@Diagnostics`.

---

## Project config inputs

The orchestrator reads `.solution/project-config.json` for the active project entry:

```jsonc
{
  "activeProject": "drxmc",
  "projects": {
    "drxmc": {
      "figmaFileUrl": "https://figma.com/design/X17sXaB4iVZfB7I1Yj0KNX/...",
      "designSystemExtraction": {
        "path": "A",                      // set during preflight Step 3a
        "configuredAt": "2026-05-06T…",
        "exportFilePath": null            // populated when path === "B"
      },
      "figmaPages": {
        "tokenReference": ["123:0", ...],
        "components":     ["456:0", ...]
      }
    }
  }
}
```

Preflight is the **only** phase allowed to write to this file (and only the four fields above).

---

## Generated artifacts

All artifacts that the pipeline writes:

| Artifact | Owner phase | Notes |
|---|---|---|
| `headapps/nextjs-content-sdk/src/styles/themes/brand-*.css` | `tokens` | One per Figma brand mode. Carries `@figmaFileKey` header (used by `audit:generated-css` and stale-state checks). |
| `headapps/nextjs-content-sdk/src/styles/themes/inline.css` | `tokens` | Tailwind v4 `@theme inline` mappings — bridges `--vxa-*` tokens into Tailwind utility classes. |
| `headapps/nextjs-content-sdk/src/styles/text-vxa.css` | `textUtility` | Responsive `text-vxa-*` classes generated from the "Tailwind CSS Font Classes" collection. |
| `headapps/nextjs-content-sdk/src/contexts/FontContext.tsx` | `fonts` | Updated in place when new Google fonts are detected. |
| `.github/instructions/design-system/colors.instructions.md` | `tokens` | Auto-regenerated. Cleared on `fileKey` change. |
| `.github/instructions/design-system/typography.instructions.md` | `tokens` | Auto-regenerated. Cleared on `fileKey` change. |
| `.github/instructions/design-system/spacing.instructions.md` | `tokens` | Auto-regenerated. Cleared on `fileKey` change. |
| `.github/instructions/design-system/components.instructions.md` | `componentRules` | Hand-tunable after first write — never overwritten. |
| `headapps/nextjs-content-sdk/src/components/vxa/ui/*.tsx` | `baseComponents` (sync) | Edited in place — only Tailwind class strings + CVA variant values change. |
| `.solution/design-system-state.json` | All phases | The Ralph loop state. |
| `.solution/runs/*.json` | Orchestrator | Per-run timeline + final summary. |
| `.solution/figma-tokens.json` (when present) | `tokens` (intermediate) | Canonical normalized JSON used by `figma:write-theme-files`, `figma:sync-component`, and `fonts:detect` fallback. |

---

## CLI command reference

All commands run through `npm run vxa -- <command>` (the double dash forwards args to the CLI).

### Pipeline state — `vxa design-system:state`

Read/write `.solution/design-system-state.json`.

| Subcommand | Purpose |
|---|---|
| `init --file-key <key> [--extraction-path A\|A_DEFERRED\|B] [--export-file <path>] [--docs-dir <path>] [--state-path <path>] [--no-clear-docs] [--force]` | Create or refresh the state file. On `fileKey` change, resets all phases, clears `knownIssues`, and deletes generated docs (`colors`/`typography`/`spacing`). `--no-clear-docs` opts out. |
| `read [--phase <name>] [--component <name>] [--state-path <path>]` | Print the full state file or a single phase. With `--phase baseComponents --component <Name>`, shows that one component's discovered/terminal status plus next-step hints. |
| `set --phase <name> [--status <pending\|in-progress\|complete\|failed\|skipped>] [--field key=value …] [--reset-component <name>] [--stop-after-component <name>] [--clear-stop-after] [--auto-continue\|--no-auto-continue] [--force]` | Update a phase's status and/or fields. Repeatable `--field` accepts dotted keys (`auditGate.passed=true`). For `tokens`/`fonts`/`textUtility`, `--status complete` runs the generated-CSS validation gate first. |
| `next [--json]` | Print the next phase + unit to run. Exit 0 in all cases. The orchestrator's loop driver. |
| `check [--max-age <duration>] [--with-audit\|--strict] [--audit-root <path>] [--json]` | Exit non-zero if state is stale (older than `--max-age`, e.g. `7d`) or any phase is `in-progress`. With `--with-audit`, also runs `audit:token-refs` when `tokens`/`textUtility` are complete. |
| `hash --input <path\|->` | Deterministic sha256 of a canonicalized JSON token input. Used to detect token-source changes. |
| `stop-base-components --reason <text>` | Move all still-pending entries from `discovered[]` into `skipped[]` (with the supplied reason) and mark `phases.baseComponents` complete. Used by the orchestrator on the default checkpoint choice. |
| `component:complete --name <Component> --file <relative-path> [--variants <n>] [--summary <str>] [--substitutions <n>] [--screenshot-diff <path>] [--phase-started-at <ISO>] [--allow-stale-mtime] [--force]` | Mark a baseComponents unit as completed. Includes an **mtime guard**: refuses the call if the source file wasn't touched since `phases.baseComponents.startedAt`. Skills MUST use this rather than editing JSON directly. |
| `component:skip --name <Component> --reason <str> [--force]` | Mark a baseComponents unit as skipped for this run. |
| `component:fail --name <Component> --reason <str> [--force]` | Mark a baseComponents unit as failed. |
| `issue add --phase <name> --message <text> [--resolution <text>] [--severity info\|warn\|error] [--category <slug>] [--ref <value>] [--suggested-action <text>] [--source <slug>] [--dedupe]` | Append an entry to `knownIssues[]`. Use `--dedupe` to skip when an entry with the same `phase`+`ref`+`category` exists. |
| `issue list [--phase <name>] [--json]` | Inspect `knownIssues[]`. |
| `schema-version` | Print the schema version this CLI supports (currently `1`). |

### Per-run reports — `vxa design-system:run`

Per-orchestration timeline written to `.solution/runs/<runId>.json`.

| Subcommand | Purpose |
|---|---|
| `start [--state-path <path>] [--runs-dir <path>] [--json]` | Create a new run report with an initial state snapshot. Returns `{ runId, filePath }`. |
| `event --run-id <id> --kind <dispatch\|complete\|skip\|fail\|checkpoint\|stop\|auto-continue\|exit> [--phase <name>] [--unit <name>] [--data <json>]` | Append an event. Called by the orchestrator at every loop step. |
| `finish --run-id <id> --reason <slug> [--state-path <path>] [--runs-dir <path>] [--json]` | Compute summary, set `exitReason`, capture final state snapshot. Idempotent (no-op if already finished). |

### Figma extraction & emission — `vxa figma:*`

| Command | Purpose |
|---|---|
| `figma:export-collection <collectionName> [--file-key <key>] [--input <path…>] [--out <path>]` | Export ONE Figma variable collection (e.g. `"Color Semantics"`) as a single canonical JSON document. Resolves variable aliases. Warns when aliases couldn't be resolved. |
| `figma:normalize-export --input <path…> [--output <path>] [--file-key <key>] [--fetched-at <iso>] [--strict]` | Normalize raw Figma extraction JSON (single file or directory of W3C-format files from the Variables panel export) into the canonical `TokenDocument` consumed by `figma:write-theme-files`. |
| `figma:write-theme-files --input <path> --output <dir> [--themes <a,b,c>] [--rem-base 16] [--font-runtime-prefix g-font] [--dry-run]` | Deterministically write VXA theme CSS files (`themes/brand-*.css`) from a canonical Figma token JSON. Adds the `@figmaFileKey` / `@sourceHash` header used by audits. |
| `figma:sync-component <componentName> [--file-key <key>] [--state-path <path>] [--input <path…>] [--out <path>] [--strict] [--theme-root <path>]` | Per-component sync plan: enumerate variants × intended Tailwind classes + closest-token substitutions for ONE component recorded in `phases.baseComponents.discovered`. Used by `figma-sync-base-component`. |

### Audits — `vxa audit:*`

| Command | Purpose |
|---|---|
| `audit:token-refs [--root <path>] [--ignore <pattern…>] [--json]` | Scan `src/**/*.{ts,tsx,css}` for unresolved Tailwind tokens and `var(--vxa-*)` refs. Exit 1 on unresolved findings. The default audit gate after `tokens` and `textUtility`. |
| `audit:theme-parity [--root <path>] [--brand <name…>] [--write-fallbacks] [--log-issues] [--phase <name>] [--source <slug>] [--state-path <path>] [--json] [--strict]` | Cross-brand drift check: find `--vxa-*` tokens missing/zero in one brand while a sibling has a real value, propose fallbacks. With `--write-fallbacks`, writes proposed values back into the brand CSS with a TODO marker. With `--log-issues`, appends one `knownIssues` entry per finding. |
| `audit:generated-css [--themes] [--text-utility] [--themes-dir <path>] [--text-vxa-path <path>] [--file-key <key>] [--json]` | Validate generated theme CSS and `text-vxa.css` for structural errors. Used as the gate inside `vxa design-system:state set --status complete` for CSS-producing phases. |
| `audit:instruction-docs [--docs-dir <path>] [--themes-dir <path>] [--doc colors\|typography\|spacing …] [--json]` | Verify auto-generated design-system instruction docs have a row for every token in the generated theme CSS. |
| `audit:theme-css [--input <path>] [--themes-dir <path>] [--themes <names>] [--ignore <names>] [--require-input] [--file-key <key>] [--skip-validation] [--json]` | Lockdown gate: (1) generator header check, (2) byte-for-byte drift check against writer output, (3) CSS structural validation — corruption markers, invalid OKLCH, missing units, missing selectors, dark/light parity. Errors block exit 0; validation warnings are informational. |

### Fonts — `vxa fonts:detect`

```
vxa fonts:detect [--root <path>] [--google <name…>] [--local <name…>] [--brand <slug…>] [--figma-tokens <path>] [--no-figma-tokens]
```

Reads `--vxa-font-family-*` declarations from `themes/brand-*.css` and classifies each family as Google or local. When a brand uses `var(--g-font-*)` passthroughs, falls back to `.solution/figma-tokens.json` (the `Tailwind CSS Classes` collection's `fontFamily/*` STRING variables). Output JSON:

```json
{ "google": ["Inter", "Open Sans"], "local": [], "bySource": { "brand-a.css": ["Inter"] }, "byBrandRole": { "a": { "heading": "Inter", "body": "Open Sans" } } }
```

`byBrandRole` is the source of truth for `figma-sync-fonts`'s `FontContext.tsx` updates.

### Color helper — `vxa color:convert`

Convert hex → OKLCH (used during base-component sync to find the closest semantic color token). See `packages/cli/src/index.ts` for full options.

---

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `Skill <skill> returned but state did not advance.` | The worker exited without calling `vxa design-system:state set …`. | Inspect the worker's output. Re-run after fixing the worker — the orchestrator refuses to retry the same unit silently. |
| `Theme CSS files are stale (fileKey mismatch). Re-run the tokens phase before fonts.` | `phases.fonts` ran but `themes/brand-*.css` headers reference a different `fileKey`. | Run `vxa design-system:state set --phase tokens --status pending --force` then re-invoke `@DesignSystem`. |
| `mtime guard: refusing component:complete for '<Name>' …` | The base-component sync skill called `component:complete` but the source file mtime is older than `phases.baseComponents.startedAt`. Usually means the skill didn't actually edit the file. | Verify the skill's edit landed. `--allow-stale-mtime` exists as a test escape hatch. |
| `Generated CSS validation failed for phase '<phase>': N error(s) …` | `audit:generated-css` flagged structural errors in the generated CSS. | Run `vxa audit:generated-css` for the full list. Fix and re-run the phase. `--force` bypass exists but isn't recommended. |
| `baseComponents.discovered already populated (<N> entries).` | `figma-sync-base-component-discover` was re-invoked. | If you really need to redo discovery: `vxa design-system:state set --phase baseComponents --status pending --force` and clear `discovered`. |
| `State file uses schemaVersion N — this orchestrator only supports v1.` | Future schema. | Update `@DesignSystem` agent (or roll back the CLI). |
| Pipeline pauses unexpectedly between components | `phases.baseComponents.stopAfterComponent` is set, or `autoContinueAfterEach` is `false`. | `vxa design-system:state set --phase baseComponents --clear-stop-after` and/or `--auto-continue`. |
| `audit:token-refs` reports unresolved `--vxa-*` refs after a sync | A token used in code was renamed/removed in Figma. | Inspect the report; either rename the code reference or restore the token in Figma and re-run `tokens`. `audit:theme-parity --write-fallbacks` can patch the gap brand-wise. |

---

## Related skills & agents

- Orchestrator: [`.github/agents/design-system.agent.md`](../../.github/agents/design-system.agent.md)
- Workers: [`design-system-preflight.agent.md`](../../.github/agents/design-system-preflight.agent.md), [`figma-extract-tokens.agent.md`](../../.github/agents/figma-extract-tokens.agent.md), [`figma-sync-fonts.agent.md`](../../.github/agents/figma-sync-fonts.agent.md), [`figma-sync-text-utility.agent.md`](../../.github/agents/figma-sync-text-utility.agent.md), [`figma-sync-base-component-discover.agent.md`](../../.github/agents/figma-sync-base-component-discover.agent.md), [`figma-sync-base-component.agent.md`](../../.github/agents/figma-sync-base-component.agent.md), [`generate-component-rules.agent.md`](../../.github/agents/generate-component-rules.agent.md)
- Skills: [`.github/skills/init-design-system/SKILL.md`](../../.github/skills/init-design-system/SKILL.md) and the matching `figma-*` / `design-system-*` / `generate-component-rules` SKILL.md files
- Token reference docs (generated): [`.github/instructions/design-system/`](../../.github/instructions/design-system/)
