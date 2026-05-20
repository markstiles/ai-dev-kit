# Velir XM Cloud Accelerator CLI Tools

This package provides command-line tools to accelerate development with the Velir XM Cloud Accelerator.

## Installation and Usage

The CLI is included in the VXA project. Run commands from the project root:

```bash
npm run vxa -- <command>
```

Note: The double dash (`--`) is required when using `npm run` so arguments are forwarded to the CLI.

## Available Commands

### TokenSync

Process design tokens with default settings:

```bash
npm run vxa -- TokenSync
```

Defaults:
- Input: `headapps/nextjs-content-sdk/tokens.json`
- Output: `headapps/nextjs-content-sdk`
- CI mode: `true`
- Skip validation: `true`
- Prefix: `vxa`

### TokenSync:custom

Process design tokens with custom options:

```bash
npm run vxa -- TokenSync:custom [options]
```

Options:
- `-i, --input <path>` input tokens file path
- `-o, --output <path>` output directory
- `-ci, --continuous-integration <boolean>` CI mode
- `-skip, --skip-validation <boolean>` skip validation
- `-p, --prefix <string>` prefix for generated files

### TailwindAudit

Analyze Tailwind CSS usage to identify class patterns and optimization opportunities:

```bash
npm run vxa -- TailwindAudit [options]
```

Options:
- `-s, --src <path>` source directory to analyze
- `-c, --combinations` find common class combinations
- `-a, --arbitrary` find arbitrary value classes
- `-o, --output <format>` output format: `console`, `file`, `both`
- `-f, --find <class>` find specific class usage

### DesignSystem

Generate design system documentation from `tokens.json` plus Figma, or fetch tokens directly from Figma API:

```bash
npm run vxa -- DesignSystem [options]
```

Key options:
- `-t, --tokens <path>` tokens file path
- `-f, --figma <url>` Figma URL
- `-o, --output <path>` output file path
- `-p, --project <name>` project name label
- `-b, --brand <theme>` theme/brand to generate
- `--console` output to console
- `--all-themes` generate for all themes
- `--figma-only` fetch tokens directly from Figma API
- `--figma-token <token>` Figma token for `--figma-only`

### DesignIterate

Generate iterative design-improvement prompts by comparing local screenshots against Figma references:

```bash
npm run vxa -- DesignIterate <componentName> <figmaUrl> <localUrl> [options]
```

### FigmaHelper

Utilities for parsing and validating Figma URLs and generating breakpoint examples:

```bash
npm run vxa -- FigmaHelper <action> [url] [options]
```

Actions:
- `parse`
- `examples`
- `validate`

### ExportDictionary

Export `useTranslate` keys and default values from the codebase:

```bash
npm run vxa -- ExportDictionary [options]
```

Options:
- `--json` output to JSON file

---

## Design System Sync Commands

These commands power the `@DesignSystem` orchestrator pipeline. For the full architectural reference (phases, state file shape, run reports, troubleshooting), see [`.solution/docs/AI_DESIGN_SYSTEM_SYNC.md`](../../.solution/docs/AI_DESIGN_SYSTEM_SYNC.md).

### `design-system:state` — Pipeline state

Read/write `.solution/design-system-state.json`. The CLI is the only safe writer for this file.

| Subcommand | Purpose |
|---|---|
| `init --file-key <key> [--extraction-path A\|A_DEFERRED\|B] [--export-file <path>] [--docs-dir <path>] [--no-clear-docs] [--force]` | Create/refresh state file. Resets phases on `fileKey` change and clears stale generated docs. |
| `read [--phase <name>] [--component <name>] [--json]` | Print full state or a single phase/component. |
| `set --phase <name> [--status …] [--field key=value …] [--reset-component <name>] [--stop-after-component <name>] [--clear-stop-after] [--auto-continue\|--no-auto-continue] [--force]` | Update phase status/fields. CSS phases run a validation gate before `--status complete`. |
| `next [--json]` | Print the next phase + unit. The orchestrator's loop driver. |
| `check [--max-age 7d] [--with-audit\|--strict] [--audit-root <path>] [--json]` | Exit non-zero if state is stale or any phase is `in-progress`. |
| `hash --input <path\|->` | Deterministic sha256 of a canonicalized JSON token input. |
| `stop-base-components --reason <text>` | Move pending discovered entries to `skipped[]` and complete the phase. |
| `component:complete --name <C> --file <path> [--variants <n>] [--summary <str>] [--substitutions <n>] [--screenshot-diff <path>] [--allow-stale-mtime] [--force]` | Mark a baseComponents unit completed. Has an mtime guard against no-op syncs. |
| `component:skip --name <C> --reason <str> [--force]` | Mark a baseComponents unit skipped. |
| `component:fail --name <C> --reason <str> [--force]` | Mark a baseComponents unit failed. |
| `issue add --phase <p> --message <text> [--severity info\|warn\|error] [--category <slug>] [--ref <v>] [--source <slug>] [--dedupe]` | Append to `knownIssues[]`. |
| `issue list [--phase <p>] [--json]` | Inspect `knownIssues[]`. |
| `schema-version` | Print the schema version this CLI supports. |

### `design-system:run` — Per-run reports

Per-orchestration timeline written to `.solution/runs/<runId>.json`.

| Subcommand | Purpose |
|---|---|
| `start [--runs-dir <path>] [--json]` | Open a new run report. Returns `{ runId, filePath }`. |
| `event --run-id <id> --kind <dispatch\|complete\|skip\|fail\|checkpoint\|stop\|auto-continue\|exit> [--phase <p>] [--unit <u>] [--data <json>]` | Append an event. |
| `finish --run-id <id> --reason <slug> [--json]` | Compute summary, capture final state snapshot. Idempotent. |

### `figma:*` — Extraction & emission

| Command | Purpose |
|---|---|
| `figma:export-collection <collectionName> [--file-key <key>] [--input <path…>] [--out <path>]` | Export ONE Figma variable collection as a single canonical JSON document with aliases resolved. |
| `figma:normalize-export --input <path…> [--output <path>] [--file-key <key>] [--strict]` | Normalize raw Figma extraction JSON (single file or W3C export directory) into the canonical `TokenDocument`. |
| `figma:write-theme-files --input <path> --output <dir> [--themes <a,b,c>] [--rem-base 16] [--font-runtime-prefix g-font] [--dry-run]` | Deterministically write `themes/brand-*.css` from a canonical Figma token JSON. Adds `@figmaFileKey` / `@sourceHash` headers. |
| `figma:sync-component <componentName> [--file-key <key>] [--input <path…>] [--out <path>] [--strict] [--theme-root <path>]` | Per-component sync plan: variants × intended Tailwind classes + closest-token substitutions. |

### `audit:*` — Pipeline gates

| Command | Purpose |
|---|---|
| `audit:token-refs [--root <path>] [--ignore <pattern…>] [--json]` | Scan `src/**` for unresolved Tailwind tokens and `var(--vxa-*)` refs. Default audit gate after `tokens`/`textUtility`. |
| `audit:theme-parity [--root <path>] [--brand <name…>] [--write-fallbacks] [--log-issues] [--phase <p>] [--state-path <path>] [--json] [--strict]` | Cross-brand drift check. With `--write-fallbacks`, patches missing `--vxa-*` values into the brand CSS with a TODO marker. With `--log-issues`, appends one `knownIssues` entry per finding. |
| `audit:generated-css [--themes] [--text-utility] [--themes-dir <path>] [--text-vxa-path <path>] [--file-key <key>] [--json]` | Validate generated theme CSS and `text-vxa.css` for structural errors. Used as the gate inside `design-system:state set --status complete` for CSS-producing phases. |
| `audit:instruction-docs [--docs-dir <path>] [--themes-dir <path>] [--doc colors\|typography\|spacing …] [--json]` | Verify auto-generated instruction docs cover every token in the generated theme CSS. |
| `audit:theme-css [--input <path>] [--themes-dir <path>] [--themes <names>] [--ignore <names>] [--require-input] [--json]` | Lockdown gate: confirm `themes/*.css` carry the generator header and match what the writer would emit. Catches hand edits that drift from the canonical source. |

### `fonts:detect`

```bash
npm run vxa -- fonts:detect [--root <path>] [--google <name…>] [--local <name…>] [--brand <slug…>] [--figma-tokens <path>] [--no-figma-tokens]
```

Reads `--vxa-font-family-*` declarations from `themes/brand-*.css` and classifies each family as Google or local. When a brand uses `var(--g-font-*)` passthroughs, falls back to `.solution/figma-tokens.json`. Output JSON includes `google`, `local`, `bySource`, and `byBrandRole` (the source of truth for `FontContext.tsx` updates).

### `color:convert`

Convert hex → OKLCH (used during base-component sync to find the closest semantic color token). Run `npm run vxa -- color:convert --help` for full options.

---

## Development

### Build

```bash
npm run build
```

### Test

```bash
npm test
npm run test:watch
npm run test:coverage
```
