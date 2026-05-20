/**
 * `vxa figma:export-collection <name>` — return a single canonical JSON
 * document describing one Figma variable collection, with all aliases
 * resolved.
 *
 * Path A (Figma Desktop / MCP `use_figma`): the CLI cannot directly call
 *   the MCP server. Two integration modes:
 *     1. `--input <file|-, repeatable>` — the agent ran `use_figma` and
 *        saved one or more JSON chunks; we merge + alias-resolve.
 *     2. Programmatic API: pass `useFigmaFn` to `exportCollection()` for
 *        tests or future bridging.
 *
 * Path B (manual export): read `exportFilePath` from the active project
 * entry (or `--input`) and filter to the requested collection.
 *
 * Retro items addressed:
 *  - #2 (use_figma 20KB cap)  — chunk merging
 *  - #3 (cross-collection alias recursion) — alias resolution
 *  - #7 (VECTOR/LINE node guard) — skipped during merge
 */

import fs from 'fs';
import path from 'path';

import {
  type ProjectConfig,
  type ExtractionPath,
  getActiveProject,
  parseFileKeyFromUrl,
  readProjectConfig,
} from './projectConfig';
import {
  type AliasRef,
  type VariableIndex,
  asAlias,
  buildVariableIndex as buildAliasIndex,
  resolveAlias as resolveAliasShared,
} from './figmaAliasResolver';

export interface FigmaVariableValue {
  type?: string;
  value?: unknown;
  alias?: { collection?: string; name?: string } | null;
  [k: string]: unknown;
}

export interface FigmaVariable {
  id?: string;
  name: string;
  resolvedType?: string;
  valuesByMode: Record<string, FigmaVariableValue | unknown>;
  [k: string]: unknown;
}

export interface FigmaCollection {
  id?: string;
  name: string;
  modes: Array<{ modeId: string; name: string }>;
  variables: FigmaVariable[];
  [k: string]: unknown;
}

export interface FigmaExportPayload {
  fileKey?: string;
  collections: FigmaCollection[];
  [k: string]: unknown;
}

export interface ExportCollectionOptions {
  collectionName: string;
  fileKey?: string;
  /** When set, ignore project-config and use this path directly. */
  extractionPath?: ExtractionPath;
  /** Path A: one or more JSON chunks from `use_figma`; Path B: one full export file. */
  inputs?: string[];
  /** Optional override of `exportFilePath` from project config. */
  exportFilePath?: string | null;
  /** Optional pre-loaded ProjectConfig (tests). */
  projectConfig?: ProjectConfig;
  /**
   * Programmatic Path A integration: invoke MCP `use_figma` and return
   * one or more `FigmaExportPayload`-shaped JSON blobs. Tests pass a mock.
   */
  useFigmaFn?: (args: { fileKey: string; collectionName: string }) => Promise<FigmaExportPayload[]>;
}

export interface ExportCollectionResult {
  fileKey: string;
  collection: FigmaCollection;
  /** Aliases that could not be resolved to a concrete value. */
  unresolvedAliases: Array<{ variable: string; mode: string; alias: string }>;
}

// ---------------------------------------------------------------------------
// Loading inputs
// ---------------------------------------------------------------------------

function loadJson(file: string): unknown {
  const resolved = file === '-' ? '/dev/stdin' : path.resolve(file);
  const raw = fs.readFileSync(resolved, 'utf8');
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new Error(`Failed to parse JSON from ${file}: ${(err as Error).message}`);
  }
}

function loadInputs(inputs: string[]): FigmaExportPayload[] {
  const out: FigmaExportPayload[] = [];
  for (const inp of inputs) {
    const stat = inp === '-' ? null : fs.statSync(inp);
    if (stat && stat.isDirectory()) {
      for (const f of fs.readdirSync(inp).sort()) {
        if (f.endsWith('.json')) {
          out.push(loadJson(path.join(inp, f)) as FigmaExportPayload);
        }
      }
    } else {
      out.push(loadJson(inp) as FigmaExportPayload);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Merge + filter + alias resolution
// ---------------------------------------------------------------------------

const SKIP_NODE_TYPES = new Set(['VECTOR', 'LINE']);

function isSkippableNode(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const t = (value as { type?: unknown }).type;
  return typeof t === 'string' && SKIP_NODE_TYPES.has(t);
}

/**
 * Merge multiple chunked payloads into one. Variables and collections are
 * deduped by `id` (or `name` if no id is present), but later chunks DEEP-MERGE
 * their `modes` and `valuesByMode` into the existing entry. This matters
 * because `use_figma`'s 20KB cap (retro item #2) routinely splits a single
 * collection or variable across multiple chunks, with each chunk carrying a
 * different subset of modes.
 */
function mergeChunks(chunks: FigmaExportPayload[]): FigmaExportPayload {
  const collectionsByKey = new Map<string, FigmaCollection>();
  let fileKey: string | undefined;

  const variableKey = (v: FigmaVariable): string => (v.id as string | undefined) ?? v.name;

  for (const chunk of chunks) {
    if (chunk?.fileKey) fileKey = chunk.fileKey;
    if (!Array.isArray(chunk?.collections)) continue;
    for (const coll of chunk.collections) {
      if (!coll || typeof coll !== 'object' || typeof coll.name !== 'string') continue;
      const key = (coll.id as string | undefined) ?? coll.name;
      let merged = collectionsByKey.get(key);
      if (!merged) {
        merged = { ...coll, modes: [...(coll.modes ?? [])], variables: [] };
        collectionsByKey.set(key, merged);
      } else {
        // Merge modes (dedupe by modeId, keep first-seen ordering).
        const seenModeIds = new Set(merged.modes.map((m) => m.modeId));
        for (const mode of coll.modes ?? []) {
          if (!seenModeIds.has(mode.modeId)) {
            merged.modes.push(mode);
            seenModeIds.add(mode.modeId);
          }
        }
      }
      const variableIndex = new Map<string, FigmaVariable>();
      for (const existing of merged.variables) variableIndex.set(variableKey(existing), existing);

      for (const v of coll.variables ?? []) {
        if (!v || typeof v !== 'object' || typeof v.name !== 'string') continue;
        if (isSkippableNode(v)) continue;
        const vKey = variableKey(v);
        const existing = variableIndex.get(vKey);
        if (!existing) {
          // Defensive copy of valuesByMode so subsequent merges don't mutate input.
          const cloned: FigmaVariable = { ...v, valuesByMode: { ...(v.valuesByMode ?? {}) } };
          merged.variables.push(cloned);
          variableIndex.set(vKey, cloned);
        } else {
          // Deep-merge valuesByMode — later chunks fill in any modes missing from
          // the first chunk; existing keys are NOT overwritten (first-seen wins).
          for (const [modeId, value] of Object.entries(v.valuesByMode ?? {})) {
            if (!(modeId in existing.valuesByMode)) {
              existing.valuesByMode[modeId] = value;
            }
          }
          // Backfill scalar fields (resolvedType, etc.) only if missing.
          for (const [k, val] of Object.entries(v)) {
            if (k === 'valuesByMode' || k === 'name' || k === 'id') continue;
            if (!(k in existing) || (existing as Record<string, unknown>)[k] === undefined) {
              (existing as Record<string, unknown>)[k] = val;
            }
          }
        }
      }
    }
  }

  return { fileKey, collections: Array.from(collectionsByKey.values()) };
}

function buildVariableIndex(
  payload: FigmaExportPayload
): Map<string, { collection: FigmaCollection; variable: FigmaVariable }> {
  return buildAliasIndex(payload) as unknown as Map<
    string,
    { collection: FigmaCollection; variable: FigmaVariable }
  >;
}

function resolveAlias(
  alias: AliasRef,
  modeName: string,
  payload: FigmaExportPayload,
  visited: Set<string>,
  variableIndex: Map<string, { collection: FigmaCollection; variable: FigmaVariable }>
): { value: unknown; unresolved?: string } {
  return resolveAliasShared(alias, modeName, payload, visited, variableIndex as unknown as VariableIndex);
}

function resolveCollectionAliases(
  coll: FigmaCollection,
  payload: FigmaExportPayload
): { collection: FigmaCollection; unresolvedAliases: ExportCollectionResult['unresolvedAliases'] } {
  const unresolved: ExportCollectionResult['unresolvedAliases'] = [];
  const modes = coll.modes ?? [];
  const variableIndex = buildVariableIndex(payload);
  const variables = coll.variables.map((v) => {
    const newValuesByMode: Record<string, unknown> = {};
    for (const [modeId, raw] of Object.entries(v.valuesByMode)) {
      const modeName = modes.find((m) => m.modeId === modeId)?.name ?? modeId;
      const alias = asAlias(raw);
      if (!alias) {
        newValuesByMode[modeId] = raw;
        continue;
      }
      const result = resolveAlias(alias, modeName, payload, new Set(), variableIndex);
      if (result.unresolved) {
        unresolved.push({ variable: v.name, mode: modeName, alias: result.unresolved });
        newValuesByMode[modeId] = raw; // keep original
      } else {
        newValuesByMode[modeId] = result.value;
      }
    }
    return { ...v, valuesByMode: newValuesByMode };
  });
  return { collection: { ...coll, variables }, unresolvedAliases: unresolved };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export async function exportCollection(opts: ExportCollectionOptions): Promise<ExportCollectionResult> {
  let extractionPath: ExtractionPath = opts.extractionPath ?? 'A';
  let fileKey = opts.fileKey;
  let exportFilePath = opts.exportFilePath;

  // If not overridden, consult project-config.json for path + fileKey.
  if (!opts.extractionPath || !fileKey || (extractionPath === 'B' && !exportFilePath && !opts.inputs?.length)) {
    try {
      const cfg = opts.projectConfig ?? readProjectConfig();
      const { entry } = getActiveProject(cfg, fileKey);
      const ds = entry.designSystemExtraction;
      if (!opts.extractionPath && ds?.path) extractionPath = ds.path as ExtractionPath;
      if (!fileKey && entry.figmaFileUrl) {
        const k = parseFileKeyFromUrl(entry.figmaFileUrl);
        if (k) fileKey = k;
      }
      if (extractionPath === 'B' && !exportFilePath) exportFilePath = ds?.exportFilePath ?? null;
    } catch {
      // Allowed to fail: caller may have supplied --inputs and --file-key directly.
    }
  }

  if (!fileKey) {
    throw new Error(`figma:export-collection: --file-key is required (or set figmaFileUrl in project-config.json)`);
  }

  // Gather payloads
  let payloads: FigmaExportPayload[] = [];

  if (opts.inputs && opts.inputs.length > 0) {
    payloads = loadInputs(opts.inputs);
  } else if (extractionPath === 'B') {
    if (!exportFilePath) {
      throw new Error(
        `figma:export-collection: extractionPath B requires --input <path> or designSystemExtraction.exportFilePath in project-config.json`
      );
    }
    payloads = loadInputs([exportFilePath]);
  } else if (extractionPath === 'A' || extractionPath === 'A_DEFERRED') {
    if (opts.useFigmaFn) {
      payloads = await opts.useFigmaFn({ fileKey, collectionName: opts.collectionName });
    } else {
      throw new Error(
        `figma:export-collection: extractionPath '${extractionPath}' requires --input <path> ` +
          `(run use_figma in your MCP client and pass the JSON chunk(s) here)`
      );
    }
  } else {
    throw new Error(`figma:export-collection: unknown extractionPath '${extractionPath}'`);
  }

  if (payloads.length === 0) {
    throw new Error(`figma:export-collection: no input payloads to process`);
  }

  const merged = mergeChunks(payloads);
  const collection = merged.collections.find((c) => c.name === opts.collectionName);
  if (!collection) {
    const available = merged.collections.map((c) => c.name).join(', ') || '(none)';
    throw new Error(
      `figma:export-collection: collection '${opts.collectionName}' not found. Available: ${available}`
    );
  }

  const resolved = resolveCollectionAliases(collection, merged);
  return { fileKey, collection: resolved.collection, unresolvedAliases: resolved.unresolvedAliases };
}
