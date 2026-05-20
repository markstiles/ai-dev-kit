/**
 * `vxa figma:write-theme-files` — Phase 1 deterministic token writer.
 *
 * Reads a canonical Figma token JSON (see `tokenSchema.ts`) and writes one
 * theme CSS file per declared theme plus a single `inline.css` mapping.
 *
 * The agent-driven extraction pipeline (`figma-extract-tokens` skill) is still
 * authoritative as of Phase 1 — this command exists to be exercised against a
 * synthetic fixture and to land golden tests. Phase 2 captures real Figma data
 * into the canonical JSON; Phase 3 switches authority.
 */

import { Command } from 'commander';
import chalk from 'chalk';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

import { parseTokenDocument, type TokenDocument } from './tokenSchema';
import { emitThemeCss } from './cssEmitter';
import { emitInlineCss } from './inlineEmitter';

export interface WriteThemeFilesOptions {
  inputPath: string;
  outputDir: string;
  themes?: string[]; // limit to a subset; default = all themes in doc.modes
  remBase?: number;
  fontRuntimePrefix?: string;
  dryRun?: boolean;
}

export interface WriteThemeFilesResult {
  outputDir: string;
  filesWritten: string[];
  sourceHash: string;
}

export function writeThemeFiles(
  options: WriteThemeFilesOptions
): WriteThemeFilesResult {
  const inputAbs = path.resolve(options.inputPath);
  const outputAbs = path.resolve(options.outputDir);

  if (!fs.existsSync(inputAbs)) {
    throw new Error(`Input file not found: ${inputAbs}`);
  }

  const raw = fs.readFileSync(inputAbs, 'utf8');
  const doc: TokenDocument = parseTokenDocument(JSON.parse(raw));
  const sourceHash = sha256(raw);

  const themesToEmit = options.themes && options.themes.length > 0
    ? options.themes
    : Object.keys(doc.modes);

  for (const t of themesToEmit) {
    if (!doc.modes[t]) {
      throw new Error(
        `Theme '${t}' requested but not declared in token document modes.`
      );
    }
  }

  if (!options.dryRun) {
    fs.mkdirSync(outputAbs, { recursive: true });
  }

  const filesWritten: string[] = [];

  for (const theme of themesToEmit) {
    const css = emitThemeCss(doc, theme, sourceHash, {
      remBase: options.remBase,
      fontRuntimePrefix: options.fontRuntimePrefix,
    });
    const target = path.join(outputAbs, `${theme}.css`);
    if (!options.dryRun) writeIfChanged(target, css);
    filesWritten.push(target);
  }

  // inline.css uses the first non-dark theme as the literal-rem source.
  const literalSource =
    themesToEmit.find((t) => !t.endsWith('-dark')) ?? themesToEmit[0];
  const inlineCss = emitInlineCss(doc, sourceHash, {
    remBase: options.remBase,
    literalSourceTheme: literalSource,
  });
  const inlineTarget = path.join(outputAbs, 'inline.css');
  if (!options.dryRun) writeIfChanged(inlineTarget, inlineCss);
  filesWritten.push(inlineTarget);

  return {
    outputDir: outputAbs,
    filesWritten,
    sourceHash,
  };
}

function sha256(s: string): string {
  return crypto.createHash('sha256').update(s, 'utf8').digest('hex');
}

function writeIfChanged(target: string, content: string): void {
  if (fs.existsSync(target)) {
    const existing = fs.readFileSync(target, 'utf8');
    if (existing === content) return;
  }
  fs.writeFileSync(target, content, 'utf8');
}

/** Register the command on a Commander program. */
export function registerWriteThemeFilesCommand(program: Command): void {
  program
    .command('figma:write-theme-files')
    .description(
      'Deterministically write VXA theme CSS files from a canonical Figma token JSON.'
    )
    .requiredOption('--input <path>', 'Path to the canonical Figma token JSON')
    .requiredOption('--output <dir>', 'Directory to write theme CSS files into')
    .option(
      '--themes <names>',
      'Comma-separated subset of themes to emit (defaults to every theme in the document)'
    )
    .option('--rem-base <n>', 'Pixel base for px → rem conversion', '16')
    .option(
      '--font-runtime-prefix <prefix>',
      'CSS variable prefix for runtime font references',
      'g-font'
    )
    .option('--dry-run', 'Validate input and report planned output without writing')
    .action((opts) => {
      try {
        const themes = typeof opts.themes === 'string' && opts.themes.length > 0
          ? opts.themes.split(',').map((t: string) => t.trim()).filter(Boolean)
          : undefined;
        const remBase = opts.remBase ? parseFloat(opts.remBase) : undefined;
        if (remBase != null && (Number.isNaN(remBase) || remBase <= 0)) {
          throw new Error(`Invalid --rem-base value: ${opts.remBase}`);
        }
        const result = writeThemeFiles({
          inputPath: opts.input,
          outputDir: opts.output,
          themes,
          remBase,
          fontRuntimePrefix: opts.fontRuntimePrefix,
          dryRun: Boolean(opts.dryRun),
        });
        const action = opts.dryRun ? 'Would write' : 'Wrote';
        console.error(
          chalk.green(
            `✅ ${action} ${result.filesWritten.length} file(s) to ${result.outputDir}`
          )
        );
        console.error(chalk.gray(`   Source hash: ${result.sourceHash}`));
        for (const f of result.filesWritten) {
          console.error(chalk.gray(`   - ${path.relative(process.cwd(), f)}`));
        }
      } catch (err) {
        console.error(chalk.red(`❌ ${(err as Error).message}`));
        process.exit(1);
      }
    });
}
