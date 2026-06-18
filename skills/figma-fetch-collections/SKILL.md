---
name: figma-fetch-collections
description: "Phase 0.5 of the design-system sync pipeline. Fetches every Figma variable collection and persists each as its own JSON file under .solution/collections/. The only phase with Figma access for token data. Dispatched by the design-system-sync skill. Do NOT invoke directly."
model: opus
effort: high
---

# Figma Fetch Collections

One unit of the Ralph loop driven by the `design-system-sync` skill. Pulls **every** Figma variable collection (resolving Path A or Path B based on `extractionPath`) and writes one JSON file per collection under `.solution/collections/`. Downstream token-transform phases (`tokens`, `fonts`) read **exclusively** from those files — no Figma MCP access.

## Read-Only Gate

All `use_figma` calls in this skill are **strictly read-only**. Before writing any `use_figma` code, perform the following self-check:

1. Scan the script for any token from the **Forbidden** list below.
2. If any forbidden token is found → **hard stop**. Do not call `use_figma`. Log: `"[READ-ONLY GATE] Forbidden write operation detected: <token>. Aborting."`
3. Only proceed if the script contains **only** tokens from the Allowed list (plus control flow: `const`, `let`, `for`, `return`, `await`, `async`, standard JS operators).

### Allowed read-only operations

| Operation | Purpose |
|---|---|
| `figma.root.children` | Enumerate pages |
| `figma.variables.getLocalVariableCollectionsAsync()` | List variable collections |
| `figma.variables.getVariableByIdAsync(id)` | Read a single variable |
| `figma.variables.getVariableCollectionByIdAsync(id)` | Read a single collection |
| `figma.getNodeByIdAsync(id)` | Read a node by ID |
| `.id`, `.name`, `.modes`, `.modeId`, `.variableIds` | Read-only property access |
| `.resolvedType`, `.valuesByMode`, `.children` | Read-only property access |
| `collections.find(...)`, `c.variableIds.slice(...)` | Array operations on read data |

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
| `figma.create` | Creates any Figma node (createFrame, createText, etc.) |
| `setSharedPluginData(` | Writes plugin metadata |
| `figma.notify(` | Side-effect UI call |
| `figma.setCurrentPageAsync(` | Mutates current page |
| `figma.currentPage.selection =` | Mutates selection |

## Inputs (passed by the orchestrator)

- `fileKey` — Figma file key.
- `extractionPath` — `"A"` or `"B"` (read from state file by the orchestrator).
- `exportFilePath` — required only when `extractionPath === "B"`.
- `unit` — **optional** — when present, the orchestrator is dispatching this skill for **one collection only** (e.g. `"color-theming"`). When omitted, fetch all expected collections.
- `expectedCollections` — defaults to:
  ```
  ["Color Theming", "Color Semantics", "Tailwind CSS Classes"]
  ```
  `"Tailwind CSS Font Classes"` is **deprecated** — the `textUtility` phase that consumed it has been removed (VSCPD-560). If the collection still exists in Figma it is persisted to disk (Hard rule 5) but is no longer required for completeness.
  This is a **completeness gate**, not an allowlist. The skill MUST persist every collection found in the file (forward-compatible). Missing entries from the expected list cause the phase to fail.
- `outputDir` — defaults to `.solution/collections/`.

### Per-collection unit mode (when `unit` is provided)

The orchestrator may dispatch this skill once per collection to limit context window usage. When `unit` is provided:

1. Only fetch and write the collection whose kebab-case slug matches `unit` (e.g. `unit = "color-theming"` → fetch only `Color Theming`).
2. After writing its file, update only that entry in `phases.fetch.collections` (use `node "$HOME/.claude/cli/bin/cli.js" design-system:state set --phase fetch --field 'collections.<slug>=...'`). Do **not** mark the phase complete — the orchestrator calls `node "$HOME/.claude/cli/bin/cli.js" design-system:state fetch:complete` only after all required collections are present on disk.
3. Skip Step 6 (completeness gate) — that gate runs only in full-collection mode.
4. Report completion of the single collection, then exit.

## Progress Heartbeats

This phase can run for 20–35 minutes due to Figma MCP call latency. Emit a plain-text status line at each checkpoint below so that a watching user can distinguish active work from a hung process. Emit these unconditionally — do not suppress them even when running as a dispatched subagent.

| Checkpoint | What to emit |
|---|---|
| Phase start | `[fetch] Starting — enumerating Figma collections…` |
| After Step 1 | `[fetch] Found {N} collections ({total} variables total). Beginning extraction…` |
| After each collection | `[fetch] {n}/{N} — "{collectionName}" fetched ({varCount} vars, {batchCount} batch(es))` |
| After each chunk within a large collection | `[fetch] {collectionName} — batch {batchNum}/{totalBatches} complete ({cumulative}/{total} vars)` |
| After all writes | `[fetch] All {N} collections written. Running completeness gate…` |
| On success | `[fetch] Complete. collectionsHash: {short}` |
| On failure | `[fetch] Failed: {reason}` |

> **Expected runtime:** 20–35 min is normal for Path A. A period of silence with no heartbeat for more than 10 minutes during a batch call may indicate a stalled MCP socket — retry the phase once.

## Pre-check

1. Read `.solution/design-system-state.json`. Confirm `phases.preflight.status === "complete"` — stop otherwise.
2. Pull `fileKey`, `extractionPath`, `exportFilePath` from state.
3. Create `outputDir` if missing.
4. Mark the phase in-progress (skip if `unit` is set and the phase is already `in-progress`):
   ```bash
   node "$HOME/.claude/cli/bin/cli.js" design-system:state set --phase fetch --status in-progress
   ```
5. Emit: `[fetch] Starting — enumerating Figma collections…`

## Step 1 — Enumerate collections (Path A)

When `extractionPath === "A"`, call `use_figma`:

```javascript
const collections = await figma.variables.getLocalVariableCollectionsAsync();
return collections.map(c => ({
  id: c.id,
  name: c.name,
  modes: c.modes.map(m => ({ id: m.modeId, name: m.name })),
  variableCount: c.variableIds.length
}));
```

If `use_figma` is unavailable, fall back to `get_metadata(fileKey)` + `get_variable_defs` on Token Reference frames. If both fail → **stop** with a hard error. Path A failure does **not** fall through to Path B inside `fetch` — preflight owns path selection.

After enumeration succeeds, emit: `[fetch] Found {N} collections ({total} variables total). Beginning extraction…`

## Step 2 — Fetch each collection (Path A, chunked)

For each collection from Step 1:

- `variableCount <= 75` → single-batch script.
- `variableCount > 75` → chunked script (batches of 75, merged in-agent).

**Single-batch script (≤75 vars):**

```javascript
const collectionId = '<id from step 1>';
const collections = await figma.variables.getLocalVariableCollectionsAsync();
const c = collections.find(x => x.id === collectionId);
const vars = {};
for (const id of c.variableIds) {
  const v = await figma.variables.getVariableByIdAsync(id);
  vars[v.name] = { id: v.id, resolvedType: v.resolvedType, valuesByMode: v.valuesByMode };
}
return { collectionName: c.name, modes: c.modes.map(m => ({ id: m.modeId, name: m.name })), variables: vars };
```

**Chunked script (>75 vars), one call per batch:**

```javascript
const collectionId = '<COLLECTION_ID>';
const batchStart = <BATCH_START>;   // 0, 75, 150, 225, ...
const batchSize = 75;

const collections = await figma.variables.getLocalVariableCollectionsAsync();
const c = collections.find(x => x.id === collectionId);
const batchIds = c.variableIds.slice(batchStart, batchStart + batchSize);
const vars = {};
for (const id of batchIds) {
  const v = await figma.variables.getVariableByIdAsync(id);
  vars[v.name] = { id: v.id, resolvedType: v.resolvedType, valuesByMode: v.valuesByMode };
}
return {
  collectionName: c.name,
  modes: c.modes.map(m => ({ id: m.modeId, name: m.name })),
  batchStart,
  batchEnd: batchStart + batchIds.length,
  totalVars: c.variableIds.length,
  variables: vars
};
```

After each chunk completes, emit: `[fetch] {collectionName} — batch {batchNum}/{totalBatches} complete ({cumulative}/{total} vars)`

After all batches complete, merge into one `variables` map. **Assert** `Object.keys(merged).length === variableCount` before writing — silent truncation by MCP must fail loud.

After each collection is fully fetched (all batches merged), emit: `[fetch] {n}/{N} — "{collectionName}" fetched ({varCount} vars, {batchCount} batch(es))`

For each variable: capture `{ name, id, resolvedType, valuesByMode }`. Always include `id: v.id` — it is required by the normalizer to build the ID→name index used for alias resolution across collections. `VARIABLE_ALIAS` values are persisted as-is; the normalizer resolves them using the id index.

> **Why chunking matters:** the `Color Theming` collection in VXA-derived files typically contains 440–450 raw palette variables. A single extraction call is silently truncated. Always chunk any collection with more than 75 variables.

## Step 3 — Path B: split a manual export (W3C multi-file only)

When `extractionPath === "B"`:

1. Read `exportFilePath`. It MUST be a directory containing the W3C multi-file export from Figma's Variables panel ("Export variables"). One file per collection-mode, e.g.:
   ```
   Color Theming/Brand A.tokens.json
   Color Theming/Brand A Dark.tokens.json
   Tailwind CSS Font Classes/XS, SM.tokens.json
   ```
2. Parent directory name = collection name. Filename (or `$extensions["com.figma.modeName"]`) = mode name.
3. If `exportFilePath` is a single JSON file rather than a directory → stop with: `"Path B requires a directory of W3C token files (Figma's 'Export variables' produces this). exportFilePath points to a single file. Re-export and choose the directory output, then update designSystemExtraction.exportFilePath."` Single-file Figma-native exports are NOT supported in V1.
4. Collections present on disk but not in `expectedCollections` are still persisted (Hard rule 5).
5. For `expectedCollections` not found in the export → fail with: `"Export at <exportFilePath> is missing collection(s): <list>. Re-export from Figma."`

Mode name normalization: `"Brand A"` → `"brand-a"`, `"Brand A Dark"` → `"brand-a-dark"`, `"XS, SM"` stays as is (kept verbatim — text-utility consumer matches against the literal label).

## Step 4 — Write per-collection JSON files

For each collection write `<outputDir>/<kebab-case-name>.json` with this schema:

```json
{
  "$schema": "https://vxa.local/schemas/figma-collection.v1.json",
  "schemaVersion": 1,
  "fileKey": "atJCaEXcr8EjNCn8cAcLyc",
  "collectionName": "Color Theming",
  "collectionId": "VariableCollectionId:123:456",
  "modes": [
    { "id": "1:0", "name": "brand-a" },
    { "id": "1:1", "name": "brand-a-dark" }
  ],
  "variables": {
    "Blue-100": {
      "id": "VariableID:123:456",
      "resolvedType": "COLOR",
      "valuesByMode": {
        "1:0": { "r": 0.8, "g": 0.85, "b": 0.92, "a": 1 },
        "1:1": { "r": 0.8, "g": 0.85, "b": 0.92, "a": 1 }
      }
    }
  },
  "fetchedAt": "2026-05-14T21:00:00.000Z",
  "extractionPath": "A",
  "sourcePath": null
}
```

Rules:
- File naming: lowercase the Figma collection name → replace runs of non-alphanumeric chars with `-` → trim. Examples: `Color Theming` → `color-theming.json`; `Tailwind CSS Font Classes` → `tailwind-css-font-classes.json`.
- For Path B, `sourcePath` = absolute path of the source directory. For Path A, `sourcePath` is `null`.
- Sort `variables` keys lexicographically for stable output. 2-space JSON indent. Trailing newline.
- **Per-collection hash:** sha256 of the canonical JSON of the file body **with the `fetchedAt` field excluded** (so re-fetches with no Figma changes produce a stable hash).
- Overwrite on each fetch — no history. (Versioning lives in git.)

## Step 5 — Empty-collection handling

A collection with `variableIds.length === 0` IS persisted (an empty `variables: {}` object). The phase does NOT fail for empty collections. The downstream transformer is responsible for deciding what to do with one (warn / skip / fail).

## Step 6 — Completeness gate

After all writes, emit: `[fetch] All {N} collections written. Running completeness gate…`

After all writes:

- For each name in `expectedCollections`, confirm the matching `<kebab>.json` exists and parses as JSON with a `variables` object (which may be `{}` per Step 5).

If any `expectedCollections` entry is missing → status `failed`.

## Step 7 — Compute aggregate `collectionsHash`

`collectionsHash` is the sha256 of the concatenation of the per-collection hashes for the three collections that feed `tokens`:

```
collectionsHash = sha256(
  collections["color-theming"].hash +
  collections["color-semantics"].hash +
  collections["tailwind-css-classes"].hash
)
```

Note: `tailwind-css-font-classes` is no longer included in `collectionsHash` — the `textUtility` phase that used it has been removed (VSCPD-560). If the collection is still present on disk it is ignored by all downstream phases.

## Step 8 — State update

**Success — use the dedicated command (preferred):**

```bash
node "$HOME/.claude/cli/bin/cli.js" design-system:state fetch:complete \
  --collections-dir .solution/collections/
```

This command reads every `*.json` in `.solution/collections/`, computes per-file sha256 hashes, rebuilds the `collections` map and `collectionsHash`, and marks `phases.fetch.status = "complete"`. It replaces the error-prone `--field 'collections=<large JSON blob>'` pattern that breaks in most shells due to nested double-quotes.

**Failure:**

```bash
node "$HOME/.claude/cli/bin/cli.js" design-system:state set --phase fetch --status failed \
  --field errorMessage='<reason>' \
  --field 'missingCollections=["color-theming"]'
```

## Step 9 — Report

```
Phase 0.5 — Fetch:
  • Path: A | B
  • Collections fetched:
      color-theming (440 vars, 4 modes) → .solution/collections/color-theming.json [sha256:ab12…]
      color-semantics (120 vars, 4 modes) → ...
      tailwind-css-classes (310 vars, 2 modes) → ...
      tailwind-css-font-classes (15 vars, 3 modes) → ... [deprecated — persisted but not required]
  • Extras: <list or "none">
  • collectionsHash: <short>
  • Total time: <Ns>
```

## Hard rules

1. **The only phase besides `baseComponents` that may call Figma MCP tools.** All other token phases are local-disk-only.
2. Never write CSS, TSX, or instruction docs.
3. Never interpret token values (no OKLCH conversion, no px→rem). Persist raw shape only.
4. **Idempotent.** Re-running with no Figma changes produces byte-identical files for byte-identical input (modulo `fetchedAt`, which is excluded from the hash).
5. **Persist all collections** — don't filter to `expectedCollections`. The expected list is a completeness gate, not an allowlist.
