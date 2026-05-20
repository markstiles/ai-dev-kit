/**
 * `vxa audit:theme-css` — Phase 4 lockdown gate.
 *
 * Runs two checks, in order:
 *
 *   1. Header check (always): every `themes/*.css` carries a recognised
 *      generator header (writer-format or legacy agent-format).
 *
 *   2. Drift check (if canonical token JSON is present): re-emits theme CSS
 *      from the JSON and diffs the bytes against on-disk files.
 *
 * Exit codes:
 *   0 — all checks passed (or drift skipped because no input JSON exists)
 *   1 — any header violation, any drift, or `--require-input` set with no JSON
 */

import path from 'path';
import chalk from 'chalk';
import { Command } from 'commander';

import {
  checkThemeDrift,
  checkThemeHeaders,
  type DriftCheckResult,
  type HeaderCheckResult,
} from './themeCssLockdown';

const DEFAULT_THEMES_DIR = 'headapps/nextjs-content-sdk/src/styles/themes';
const DEFAULT_INPUT_PATH = '.solution/figma-tokens.json';

export interface AuditThemeCssCliOptions {
  input?: string;
  themesDir?: string;
  themes?: string[];
  ignore?: string[];
  requireInput?: boolean;
  json?: boolean;
}

export interface AuditThemeCssReport {
  headers: HeaderCheckResult;
  drift: DriftCheckResult;
  ok: boolean;
}

export function runAuditThemeCss(opts: AuditThemeCssCliOptions): AuditThemeCssReport {
  const themesDir = path.resolve(opts.themesDir ?? DEFAULT_THEMES_DIR);
  const inputPath = path.resolve(opts.input ?? DEFAULT_INPUT_PATH);

  const headers = checkThemeHeaders(themesDir, {
    themes: opts.themes,
    ignore: opts.ignore,
  });
  const drift = checkThemeDrift(inputPath, themesDir, { themes: opts.themes });

  const requireInputViolation = Boolean(opts.requireInput) && drift.skipped;
  const ok = headers.ok && drift.ok && !requireInputViolation;

  return { headers, drift, ok };
}

export function registerAuditThemeCssCommand(program: Command): void {
  program
    .command('audit:theme-css')
    .description(
      'Lockdown gate: verify themes/*.css carry the generator header and match what the writer would emit.'
    )
    .option('--input <path>', 'Canonical Figma token JSON', DEFAULT_INPUT_PATH)
    .option('--themes-dir <path>', 'Override themes directory', DEFAULT_THEMES_DIR)
    .option(
      '--themes <names>',
      'Comma-separated subset of themes to check (inline.css always included for drift)'
    )
    .option(
      '--ignore <names>',
      'Comma-separated theme basenames to skip entirely (e.g. legacy hand-authored brand themes)'
    )
    .option(
      '--require-input',
      'Fail when the canonical Figma token JSON is missing (default: skip drift with a warning)'
    )
    .option('--json', 'Machine-readable JSON output')
    .action((opts) => {
      try {
        const themes =
          typeof opts.themes === 'string' && opts.themes.length > 0
            ? opts.themes.split(',').map((t: string) => t.trim()).filter(Boolean)
            : undefined;

        const ignore =
          typeof opts.ignore === 'string' && opts.ignore.length > 0
            ? opts.ignore.split(',').map((t: string) => t.trim()).filter(Boolean)
            : undefined;

        const report = runAuditThemeCss({
          input: opts.input,
          themesDir: opts.themesDir,
          themes,
          ignore,
          requireInput: Boolean(opts.requireInput),
          json: Boolean(opts.json),
        });

        if (opts.json) {
          process.stdout.write(JSON.stringify(report, null, 2) + '\n');
        } else {
          printReport(report, Boolean(opts.requireInput));
        }

        if (!report.ok) process.exit(1);
      } catch (err) {
        console.error(chalk.red(`❌ ${(err as Error).message}`));
        process.exit(1);
      }
    });
}

function printReport(report: AuditThemeCssReport, requireInput: boolean): void {
  // Headers
  console.log(chalk.bold('\nHeader check'));
  console.log(chalk.gray(`  ${report.headers.filesChecked.length} file(s) checked`));
  if (report.headers.ok) {
    console.log(chalk.green('  ✅ all theme files carry a recognised generator header.'));
  } else {
    console.log(chalk.red(`  ❌ ${report.headers.violations.length} violation(s):`));
    for (const v of report.headers.violations) {
      console.log(chalk.red(`     - ${path.relative(process.cwd(), v.file)}`));
      console.log(chalk.gray(`       ${v.reason}`));
    }
  }

  // Drift
  console.log(chalk.bold('\nDrift check'));
  if (report.drift.skipped) {
    const msg = `Canonical Figma token JSON not found at ${path.relative(
      process.cwd(),
      report.drift.inputPath
    )} — drift comparison skipped.`;
    if (requireInput) {
      console.log(chalk.red(`  ❌ ${msg} (--require-input)`));
    } else {
      console.log(chalk.yellow(`  ⚠️  ${msg}`));
    }
  } else {
    const matches = report.drift.findings.filter((f) => f.status === 'match');
    const differs = report.drift.findings.filter((f) => f.status === 'differ');
    const missing = report.drift.findings.filter((f) => f.status === 'missing-on-disk');
    console.log(
      chalk.gray(
        `  ${matches.length} match · ${differs.length} differ · ${missing.length} missing`
      )
    );
    if (report.drift.ok) {
      console.log(chalk.green('  ✅ on-disk theme CSS matches writer output byte-for-byte.'));
    } else {
      for (const f of [...differs, ...missing]) {
        console.log(
          chalk.red(`  ❌ ${f.status.padEnd(16)} ${path.relative(process.cwd(), f.file)}`)
        );
        if (f.sample) {
          for (const line of f.sample.split('\n').slice(0, 10)) {
            console.log(chalk.gray(`       ${line}`));
          }
        }
      }
    }
  }

  console.log('');
  if (report.ok) {
    console.log(chalk.green('✅ audit:theme-css passed.'));
  } else {
    console.log(chalk.red('❌ audit:theme-css failed.'));
  }
}
