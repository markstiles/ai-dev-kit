/**
 * `vxa audit:theme-css` — Phase 4 lockdown gate.
 *
 * Runs three checks, in order:
 *
 *   1. Header check (always): every `themes/*.css` carries a recognised
 *      generator header (writer-format or legacy agent-format).
 *
 *   2. Drift check (if canonical token JSON is present): re-emits theme CSS
 *      from the JSON and diffs the bytes against on-disk files.
 *
 *   3. CSS validation (always, unless --skip-validation): parses every
 *      `themes/brand-*.css` for structural errors — corruption markers
 *      ([object Object], NaN, undefined), invalid OKLCH values, numeric
 *      tokens missing units, missing theme selectors, and dark/light parity.
 *
 * Exit codes:
 *   0 — all checks passed (or drift skipped because no input JSON exists)
 *   1 — any header violation, any drift, `--require-input` set with no JSON,
 *       or any CSS validation error (warnings are non-blocking)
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
import {
  validateThemeCss,
  type ValidationResult,
} from '../utils/themeCssValidator';

const DEFAULT_THEMES_DIR = 'headapps/nextjs-content-sdk/src/styles/themes';
const DEFAULT_INPUT_PATH = '.solution/figma-tokens.json';

export interface AuditThemeCssCliOptions {
  input?: string;
  themesDir?: string;
  themes?: string[];
  ignore?: string[];
  requireInput?: boolean;
  json?: boolean;
  /** Figma file key passed to CSS validator for @figmaFileKey header check (check 7). */
  fileKey?: string;
  /** Skip CSS structural validation (checks 1–8 in validateThemeCss). Header + drift still run. */
  skipValidation?: boolean;
}

export interface AuditThemeCssReport {
  headers: HeaderCheckResult;
  drift: DriftCheckResult;
  /** Structural CSS validation (corruption, OKLCH, units, selectors, parity). Errors block ok; warnings are informational. */
  validity: ValidationResult;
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

  const validity: ValidationResult = opts.skipValidation
    ? { findings: [], errorCount: 0, warnCount: 0, filesChecked: 0 }
    : validateThemeCss(themesDir, opts.fileKey);

  const requireInputViolation = Boolean(opts.requireInput) && drift.skipped;
  const ok = headers.ok && drift.ok && !requireInputViolation && validity.errorCount === 0;

  return { headers, drift, validity, ok };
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
    .option(
      '--file-key <key>',
      'Figma file key used to validate @figmaFileKey headers in brand CSS files'
    )
    .option(
      '--skip-validation',
      'Skip CSS structural validation (header + drift checks still run)'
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
          fileKey: typeof opts.fileKey === 'string' ? opts.fileKey : undefined,
          skipValidation: Boolean(opts.skipValidation),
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

  // CSS validation
  console.log(chalk.bold('\nCSS validation'));
  if (report.validity.filesChecked === 0) {
    console.log(chalk.gray('  Skipped (--skip-validation or no brand CSS files found).'));
  } else {
    console.log(chalk.gray(`  ${report.validity.filesChecked} file(s) checked`));
    const errors = report.validity.findings.filter((f) => f.severity === 'error');
    const warnings = report.validity.findings.filter((f) => f.severity === 'warn');
    if (errors.length === 0 && warnings.length === 0) {
      console.log(chalk.green('  ✅ no errors or warnings.'));
    }
    if (errors.length > 0) {
      console.log(chalk.red(`  ❌ ${errors.length} error(s):`));
      for (const f of errors) {
        console.log(chalk.red(`     - ${f.file}:${f.line}  [check ${f.check}] ${f.message}`));
      }
    }
    if (warnings.length > 0) {
      console.log(chalk.yellow(`  ⚠️  ${warnings.length} warning(s) (non-blocking):`));
      for (const f of warnings) {
        console.log(chalk.yellow(`     - ${f.file}:${f.line}  [check ${f.check}] ${f.message}`));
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
