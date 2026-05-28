/**
 * `vxa figma:normalize-export` — convert raw Figma extraction JSON into the
 * canonical `TokenDocument` shape consumed by `figma:write-theme-files`.
 */

import { Command } from 'commander';
import chalk from 'chalk';
import fs from 'fs';
import path from 'path';

import {
  normalizeFigmaExport,
  type SourcePayload,
  type NormalizeResult,
} from './normalizeFigmaExport';

export interface NormalizeExportCliOptions {
  inputs?: string[];
  /** Directory of `.solution/collections/*.json` files written by figma-fetch-collections. */
  collectionsDir?: string;
  output?: string;
  fileKey?: string;
  fetchedAt?: string;
  /**
   * Explicit allowlist of collection names that may register theme-mode
   * bindings. When omitted the normalizer defaults to the "contains Color"
   * heuristic. Pass e.g. ["Color Theming","Color Semantics"] to pin the set.
   */
  themeCollections?: string[];
  /**
   * Collection names that are palette/reference collections and should not
   * generate CSS theme files or emit variables into theme CSS.
   * e.g. ["Color Theming"]
   */
  paletteCollections?: string[];
}

export function runNormalizeExport(
  options: NormalizeExportCliOptions
): NormalizeResult {
  const inputs = options.inputs ?? [];
  const hasCollectionsDir = !!options.collectionsDir;
  if (!hasCollectionsDir && inputs.length === 0) {
    throw new Error('--input <path> or --collections-dir <path> is required.');
  }
  const payloads: SourcePayload[] = [];

  if (hasCollectionsDir) {
    const dir = path.resolve(options.collectionsDir!);
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
      throw new Error(`--collections-dir does not exist or is not a directory: ${dir}`);
    }
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
    if (files.length === 0) {
      throw new Error(`--collections-dir is empty (no .json files): ${dir}`);
    }
    for (const f of files) {
      payloads.push(loadJson(path.join(dir, f)));
    }
  }

  for (const input of inputs) {
    const abs = path.resolve(input);
    const stat = fs.statSync(abs);
    if (stat.isDirectory()) {
      for (const f of fs.readdirSync(abs).sort()) {
        if (f.endsWith('.json')) {
          payloads.push(loadJson(path.join(abs, f)));
        }
      }
    } else {
      payloads.push(loadJson(abs));
    }
  }

  const result = normalizeFigmaExport(payloads, {
    fileKey: options.fileKey,
    fetchedAt: options.fetchedAt,
    themeCollections: options.themeCollections,
    paletteCollections: options.paletteCollections,
  });

  if (options.output) {
    const target = path.resolve(options.output);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, JSON.stringify(result.document, null, 2) + '\n', 'utf8');
  }

  return result;
}

function loadJson(file: string): SourcePayload {
  const raw = fs.readFileSync(file, 'utf8');
  try {
    const parsed = JSON.parse(raw);
    return coerceToPayload(parsed);
  } catch (err) {
    throw new Error(`Failed to parse JSON from ${file}: ${(err as Error).message}`);
  }
}

/**
 * Accept a few common shapes the agent might write:
 *   - Canonical `{ collections: [...] }` (FigmaExportPayload)
 *   - Single collection `{ name, modes, variables }` → wrapped in collections
 *   - The "figma-raw-variables.json" debug shape with `typographyVariables`
 *     keyed map → flatten to a variables array.
 */
function coerceToPayload(parsed: unknown): SourcePayload {
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Top-level JSON value is not an object.');
  }
  const obj = parsed as Record<string, unknown>;

  if (Array.isArray(obj.collections)) {
    return {
      fileKey: typeof obj.fileKey === 'string' ? obj.fileKey : undefined,
      collections: (obj.collections as unknown[]).map(coerceCollection),
    };
  }

  // Single-collection shorthand.
  if (Array.isArray(obj.modes) && (Array.isArray(obj.variables) || obj.variables)) {
    return {
      fileKey: typeof obj.fileKey === 'string' ? obj.fileKey : undefined,
      collections: [coerceCollection(obj)],
    };
  }

  throw new Error('Unrecognized payload shape — expected { collections: [...] } or a single collection.');
}

function coerceCollection(input: unknown): SourcePayload['collections'][number] {
  const c = input as Record<string, unknown>;
  // Accept both 'name' (legacy) and 'collectionName' (figma-fetch-collections schema)
  const name = (typeof c.name === 'string' ? c.name : typeof c.collectionName === 'string' ? c.collectionName : null);
  if (!name) {
    throw new Error('Collection is missing a string `name` or `collectionName`.');
  }
  const rawModes = Array.isArray(c.modes) ? (c.modes as Array<Record<string, unknown>>) : [];
  const modes = rawModes.map((m) => ({
    // Some payloads use `id` instead of `modeId`.
    modeId: String(m.modeId ?? m.id ?? ''),
    name: String(m.name ?? ''),
  }));

  let variables: Array<Record<string, unknown>>;
  if (Array.isArray(c.variables)) {
    variables = c.variables as Array<Record<string, unknown>>;
  } else if (c.variables && typeof c.variables === 'object') {
    variables = Object.entries(c.variables as Record<string, Record<string, unknown>>).map(
      ([key, body]) => {
        // Two object-keyed shapes coexist in raw Figma extractions:
        //   Shape A: key = `VariableID:NNN:NNN`, body has `name`.
        //   Shape B: key = variable name, body has no `name`.
        const looksLikeId = key.startsWith('VariableID:');
        const bodyHasName = typeof (body as { name?: unknown }).name === 'string';
        if (looksLikeId || bodyHasName) {
          return { id: key, ...body };
        }
        return { name: key, ...body };
      }
    );
  } else if (
    (c as Record<string, unknown>).typographyVariables &&
    typeof (c as Record<string, unknown>).typographyVariables === 'object'
  ) {
    // .solution/refactors/figma-raw-variables.json debug shape.
    variables = Object.entries(
      (c as Record<string, Record<string, Record<string, unknown>>>).typographyVariables
    ).map(([id, body]) => ({ id, ...body }));
  } else {
    variables = [];
  }

  return {
    id: typeof c.id === 'string' ? c.id : undefined,
    name,
    modes,
    variables: variables.map((v) => ({
      id: typeof v.id === 'string' ? v.id : undefined,
      name: String(v.name ?? ''),
      resolvedType: v.resolvedType as string | undefined,
      valuesByMode: (v.valuesByMode as Record<string, unknown>) ?? {},
    })),
  };
}

export function registerNormalizeExportCommand(program: Command): void {
  program
    .command('figma:normalize-export')
    .description(
      'Normalize raw Figma extraction JSON into the canonical TokenDocument consumed by figma:write-theme-files.'
    )
    .option('--input <path...>', 'Path(s) to Figma extraction JSON file(s) or directory (repeatable)')
    .option('--collections-dir <path>', 'Directory of per-collection JSON files written by figma-fetch-collections (e.g. .solution/collections)')
    .option('--output <path>', 'Write canonical JSON to this file (default: stdout)')
    .option('--file-key <key>', 'Override fileKey when not present in payload')
    .option('--fetched-at <iso>', 'ISO timestamp recorded in document (default: now)')
    .option(
      '--theme-collections <names...>',
      'Space-separated collection names allowed to register theme-mode bindings (overrides the default "contains Color" heuristic). e.g. "Color Theming" "Color Semantics"'
    )
    .option(
      '--palette-collections <names...>',
      'Collections that are palette/reference sources — kept for alias resolution but excluded from CSS theme file generation and direct CSS emission. e.g. "Color Theming"'
    )
    .option('--strict', 'Exit non-zero when warnings are produced (default: warn-only)')
    .action((opts) => {
      try {
        const result = runNormalizeExport({
          inputs: (opts.input as string[] | undefined) ?? [],
          collectionsDir: opts.collectionsDir,
          output: opts.output,
          fileKey: opts.fileKey,
          fetchedAt: opts.fetchedAt,
          themeCollections: opts.themeCollections as string[] | undefined,
          paletteCollections: opts.paletteCollections as string[] | undefined,
        });

        if (!opts.output) {
          process.stdout.write(JSON.stringify(result.document, null, 2) + '\n');
        } else {
          console.error(chalk.green(`✅ Wrote ${path.resolve(opts.output)}`));
        }

        if (result.warnings.length > 0) {
          console.error(chalk.yellow(`⚠️  ${result.warnings.length} warning(s):`));
          for (const w of result.warnings) {
            const where = [w.collection, w.variable].filter(Boolean).join('::');
            console.error(chalk.gray(`   [${w.kind}] ${where ? where + ' — ' : ''}${w.detail}`));
          }
          if (opts.strict) process.exit(1);
        }
      } catch (err) {
        console.error(chalk.red(`❌ ${(err as Error).message}`));
        process.exit(1);
      }
    });
}
