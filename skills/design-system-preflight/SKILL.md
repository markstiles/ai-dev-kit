---
name: design-system-preflight
description: "Phase 0 of the design-system sync pipeline. Validates the Figma fileKey, resolves the docs directory, reads/initializes the extraction path, and creates `.solution/design-system-state.json` if missing. Dispatched by the design-system-sync skill. Do NOT invoke directly — go through the skill."
model: sonnet
effort: low
---

# Design-System Preflight

One unit of the Ralph loop driven by the `design-system-sync` skill. Validates inputs and ensures the state file exists with the correct top-level fields, then marks `phases.preflight` as complete.

## Read-Only Gate

All `use_figma` calls in this skill are **strictly read-only** (path-selection probes only). Before writing any `use_figma` code, perform the following self-check:

1. Scan the script for any token from the **Forbidden** list below.
2. If any forbidden token is found → **hard stop**. Do not call `use_figma`. Log: `"[READ-ONLY GATE] Forbidden write operation detected: <token>. Aborting."`
3. Only proceed if the script contains **only** tokens from the Allowed list (plus control flow: `const`, `let`, `for`, `return`, `await`, `async`, standard JS operators).

### Allowed read-only operations

| Operation | Purpose |
|---|---|
| `figma.root.children` | Enumerate pages |
| `figma.variables.getLocalVariableCollectionsAsync()` | Confirm plugin connectivity / count collections |
| `.id`, `.name`, `.children` | Read-only property access |

### Forbidden write operations

Any of the following patterns in the script code must trigger the gate:

| Forbidden pattern | Why |
|---|---|
| `createVariable(` | Creates a new variable |
| `createVariableCollection(` | Creates a new collection |
| `setValueForVariable(` | Writes a variable value |
| `setValue(` | Writes a value |
| `.name =` | Property mutation |
| `.remove(` | Deletes a node or variable |
| `appendChild(` | Modifies node tree |
| `insertChild(` | Modifies node tree |
| `figma.create` | Creates any Figma node |
| `setSharedPluginData(` | Writes plugin metadata |
| `figma.notify(` | Side-effect UI call |
| `figma.setCurrentPageAsync(` | Mutates current page |
| `figma.currentPage.selection =` | Mutates selection |

## Inputs (passed by the orchestrator)

- `fileKey` — Figma file key

## Steps

### Step 1 — Resolve the fileKey

If the orchestrator did not pass `fileKey`, read `.solution/project-config.json` and use the active project's `figmaFileUrl`. Parse:
- `figma.com/design/:fileKey/...` → `:fileKey`
- `figma.com/design/:fileKey/branch/:branchKey/...` → `:branchKey`

If still missing, stop with: `"No Figma fileKey provided and none found in .solution/project-config.json. Cannot continue."`

### Step 2 — Resolve the docs directory

1. Determine the **project root** — the CWD where the sync is being run (NOT `$HOME/.claude`).
2. Search for existing `**/*.instructions.md` files **scoped to the project root only**. Explicitly exclude:
   - `node_modules/`
   - `$HOME/.claude/` (the global agent config — these are not project docs)
   - Any path that resolves outside the project root
3. If any matching files are found within the project root, use the common parent directory of the first match.
4. Otherwise default to `<projectRoot>/instructions/design-system/`.

> **Critical:** The docs directory must always be inside the project workspace. If the resolved path falls outside the project root (e.g. starts with `$HOME/.claude`), discard it and use the default.

Record as `DOCS_DIR` (absolute path).

### Step 3 — Read the extraction path from project-config.json

Find the project entry whose `figmaFileUrl` contains `fileKey`. Read `designSystemExtraction.path`:

| Value | Action |
|---|---|
| `"A"` or `"A_DEFERRED"` | Use Path A (Figma Desktop). Pass through to CLI as `A`. |
| `"B"` | Use Path B (manual export). Confirm `designSystemExtraction.exportFilePath` exists on disk. If the file is missing, treat the path as stale and re-run **Path Selection** (§Step 3a) before continuing. |
| `null` / missing | Run **Path Selection** (§Step 3a), then continue. |

#### Step 3a — Path Selection

Run detection silently — do not show intermediate tool output.

**Combined check — Page discovery + plugin availability**

Call `use_figma` with:

```javascript
const pages = figma.root.children.map(p => ({ id: p.id, name: p.name }));
const collections = await figma.variables.getLocalVariableCollectionsAsync();
return { pages, collectionCount: collections.length };
```

This single call discovers all pages in the file AND confirms whether the Figma Desktop plugin is connected.

- If it **succeeds**: `pluginApiAvailable: true`. Use the returned `pages` array for page classification below.
- If it **throws or the tool is unavailable**: `pluginApiAvailable: false`. Fall back to `get_metadata(fileKey)` (no nodeId) to retrieve the page list.

Classify pages and stash the IDs for `figmaPages` in config:

- **Token Reference pages** — name contains "Token Reference"
- **Component library pages** — name matches any of: "ShadCN", "Components", "Design System", "UI Kit", "Component Library" (case-insensitive)

**Present options** via `vscode/askQuestions`. Show only options that are actually available:

> I've checked your Figma file. Here are the ways I can extract your design tokens:
>
> {If pluginApiAvailable} **Option A — Connect via Figma Desktop** *(recommended)* — direct, real-time variable read.
>
> **Option B — Export manually from Figma** — you export from the Variables panel (~2 min) and give me the file/directory path.
>
> - A — Connect via Figma Desktop *(recommended, if available)*
> - B — Export manually from Figma

allowFreeformInput: false

**If user chose A:**

> Please make sure the Figma Desktop app is open and your project file is loaded. (Not the browser — the app installed on your computer.)
> - Ready — the Figma app is open
> - Switch to Option B — I'll export manually instead

After confirmation, re-run the combined probe.

- Success → "Connected. I can see {N} variable collections."
- Failure → guide MCP reconnect: open Command Palette (Cmd/Ctrl+Shift+P), run "MCP: List Servers", start/reconnect the Figma server, then type "ready".
- Still fails → offer to switch to Option B. If declined, set `path: "A_DEFERRED"`.

Update `.solution/project-config.json`:

- `designSystemExtraction.path: "A"` (or `"A_DEFERRED"`), `configuredAt: <ISO date>`
- `figmaPages.tokenReference: [...]`, `figmaPages.components: [...]` from the probe (if available)

**If user chose B:**

> Here's how to export from Figma:
> 1. Open your Figma file
> 2. Open the Variables panel (Cmd+Option+V on Mac, Ctrl+Alt+V on Windows — or click the grid icon in the left sidebar)
> 3. Click the three-dot menu (⋯) at the top right of the panel
> 4. Choose "Export variables"
> 5. Save the file(s) — Figma may export a single JSON or a folder of JSON files
>
> Paste the full path here when done — either a single JSON file or a directory of JSON files.

Validate the path:

1. Determine if it is a file or directory.
2. **File:** read it and confirm valid JSON containing variable definitions.
3. **Directory:** list contents and look for `.json` files (W3C token format).
4. Confirm the file(s) include expected collections (any of: "Brand A", "Brand B", "Typography", "Color", "Spacing", "Tailwind CSS Classes", "Tailwind CSS Font Classes").

If valid → "Found {N} variable definitions across {M} collection(s)." If invalid → ask the user to recheck or re-export.

Update `.solution/project-config.json`:

- `designSystemExtraction.path: "B"`, `configuredAt: <ISO date>`, `exportFilePath: "<absolute path>"`
- `figmaPages.tokenReference: [...]`, `figmaPages.components: [...]` (if obtained from the plugin probe)

**Capability note**

| Path | What it generates | `use_figma` used? |
|---|---|---|
| A — Figma Desktop | Full token extraction + responsive text utility + component rules | Yes |
| B — Manual export | Full token extraction + responsive text utility (from exported files) + component rules | No |

`"A"` = Figma Desktop, `"B"` = manual export. These values are consumed by downstream phases — do not change them.

After Path Selection completes, re-read `designSystemExtraction.path` and proceed.

### Step 3b — Ensure `.vscode/.env` exists

Before invoking any VXA CLI command, confirm that `.vscode/.env` exists in the project root. The CLI exits with `ERROR: .vscode/.env not found` if the file is absent — it checks for presence, not contents.

```bash
if [ ! -f ".vscode/.env" ]; then
  if [ -f ".vscode/.env.example" ]; then
    cp .vscode/.env.example .vscode/.env
    echo "✅ Created .vscode/.env from .vscode/.env.example"
  else
    echo "❌ .vscode/.env not found and no .vscode/.env.example to copy from."
    exit 1
  fi
fi
```

If `.vscode/.env.example` is also missing, stop with: `".vscode/.env is missing and no .env.example was found. Create .vscode/.env (even an empty file) before running the pipeline."`

### Step 4 — Initialize or refresh the state file

Run:

```bash
node "$HOME/.claude/cli/bin/cli.js" design-system:state init \
  --file-key <fileKey> \
  --extraction-path <A|B> \
  [--export-file <path>]   \
  --docs-dir <DOCS_DIR>
```

`init` is idempotent — if the file already exists it updates the top-level fields without resetting phase status. **Exception:** if the incoming `fileKey` differs from the recorded one (project switch), `init` resets all phases, clears `knownIssues`, and deletes the generated docs (`colors.instructions.md`, `typography.instructions.md`, `spacing.instructions.md`) from `docsDir` so downstream phases cannot read stale data from a prior Figma file. Hand-authored docs (e.g. `components.instructions.md`) are preserved. Watch the CLI output for a `⚠️ fileKey changed` or `⚠️ Cleared stale generated docs` line.

#### Step 4a — Validate path B recency (only when `extractionPath === "B"`)

If the user provided `extractionPath B` (or it was already stored), check that the export file is present and recent:

1. Confirm `designSystemExtraction.exportFilePath` exists on disk. If missing → stop with: `"Export file not found at <path>. Re-export from Figma (Variables panel → ⋯ → Export variables) and re-run."`
2. Check the file's modification time. If older than 7 days, warn: `"⚠️ Export file is <N> days old. Consider re-exporting for accuracy."`  — but do NOT block; continue with the existing file.

### Step 5 — Mark the phase complete

```bash
node "$HOME/.claude/cli/bin/cli.js" design-system:state set --phase preflight --status complete
```

> Snapshot fingerprints (`tokenHash`, `lastFetchHash`) are written by their owning phases (`tokens`, `fetch`) when they run — preflight does not seed them. The orchestrator's dirty-check guards treat missing fingerprints as "never run", which is the correct semantic.

### Step 6 — Report

```
✅ Preflight complete
   fileKey: <fileKey>
   extractionPath: <A|B>
   docsDir: <DOCS_DIR>
   stateFile: .solution/design-system-state.json
   nextPhase: fetch
```

## Output

On success, `.solution/design-system-state.json` is created or updated and `phases.preflight.status === "complete"`. Fields written:

- `fileKey` — string — the resolved Figma file key
- `extractionPath` — `"A"` | `"B"` | `"A_DEFERRED"` — confirmed extraction path
- `docsDir` — string — absolute path to the design-system docs directory
- `phases.preflight.status` — `"complete"`

On failure: stops with a user-visible error message. Never exits silently with an incomplete state or a missing/partial `design-system-state.json`.

## Hard rules

1. Never extract tokens or read variable definitions. The only Figma MCP calls allowed are the path-selection probes in Step 3a (`use_figma` for the combined page+plugin probe, and `get_metadata` as a fallback). All other Figma MCP work belongs to later phases.
2. Always advance `phases.preflight` to `complete` before exiting — or stop and surface the blocking error. The orchestrator refuses to retry the same unit.
3. Only edit `project-config.json` during Path Selection (Step 3a) — to persist `designSystemExtraction.path`, `exportFilePath`, `configuredAt`, and `figmaPages`. Never edit any other field.
4. Do **not** probe MCP server installation via shell commands. Specifically, never run `npm list`, `npm ls`, `npx @modelcontextprotocol/inspector`, or any other package/process inspection to check whether the Figma MCP server is installed. The presence of the `use_figma` tool in the available tool list is the only signal that matters — call it directly and let it succeed or fail. If it fails, follow the MCP reconnect guidance in Step 3a.
