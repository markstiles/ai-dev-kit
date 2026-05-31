/**
 * `vxa audit:token-refs` and `vxa audit:theme-parity`.
 */

import chalk from 'chalk';
import { Command } from 'commander';
import path from 'path';

import { auditTokenRefs, type AuditResult } from './utils/auditTokenRefs';
import { applyFallbacks, auditThemeParity, type ParityFinding } from './utils/themeParity';
import { addKnownIssue, PHASE_ORDER, readState, resolveStatePath, writeState } from './utils/designSystemState';
import {
  validateThemeCss,
  validateTextUtilityCss,
  type ValidationResult,
} from './utils/themeCssValidator';
import { auditInstructionDocs, type InstructionDocsResult } from './utils/instructionDocsAudit';
import { getActiveProject, parseFileKeyFromUrl, readProjectConfig } from './utils/projectConfig';
import { registerAuditThemeCssCommand } from './figma/auditThemeCssCommand';

const DEFAULT_AUDIT_ROOT = 'headapps/nextjs-content-sdk';
const DEFAULT_THEMES_DIR = path.join(DEFAULT_AUDIT_ROOT, 'src/styles/themes');
const DEFAULT_TEXT_VXA = path.join(DEFAULT_AUDIT_ROOT, 'src/styles/text-vxa.css');
const DEFAULT_DOCS_DIR = 'instructions/design-system';

function printAuditTable(result: AuditResult): void {
  console.log(chalk.bold(`\nScanned ${result.scannedFiles} files`));
  console.log(chalk.gray(`  ${result.definedColorTokens.length} @theme color tokens`));
  console.log(chalk.gray(`  ${result.definedVxaVars.length} --vxa-* variables`));
  console.log(chalk.gray(`  ${result.definedTextUtilities.length} text utilities`));

  if (result.ok) {
    console.log(chalk.green('\n✅ All token references resolve.'));
  } else {
    console.log(chalk.red(`\n❌ ${result.unresolved.length} unresolved reference(s):\n`));
    for (const ref of result.unresolved) {
      console.log(`  ${chalk.cyan(ref.kind.padEnd(16))} ${chalk.yellow(ref.token)}`);
      console.log(`  ${' '.repeat(16)} ${chalk.gray(ref.file + ':' + ref.line)}`);
      if (ref.hint) console.log(`  ${' '.repeat(16)} ${chalk.gray('hint: ' + ref.hint)}`);
      console.log('');
    }
  }

  if (result.warnings.length > 0) {
    console.log(chalk.yellow(`\n⚠️  ${result.warnings.length} component markup warning(s) (non-blocking):\n`));
    for (const ref of result.warnings) {
      console.log(`  ${chalk.cyan(ref.kind.padEnd(16))} ${chalk.yellow(ref.token)}`);
      console.log(`  ${' '.repeat(16)} ${chalk.gray(ref.file + ':' + ref.line)}`);
      if (ref.hint) console.log(`  ${' '.repeat(16)} ${chalk.gray('hint: ' + ref.hint)}`);
      console.log('');
    }
  }
}

export function registerAuditCommands(program: Command): void {
  registerAuditThemeCssCommand(program);

  program
    .command('audit:token-refs')
    .description('Scan src/**/*.{ts,tsx,css} for unresolved Tailwind tokens and var(--vxa-*) refs.')
    .option('--root <path>', 'Project root', DEFAULT_AUDIT_ROOT)
    .option('--ignore <pattern...>', 'Ignore paths containing this substring (repeatable)')
    .option('--json', 'Emit JSON to stdout (exit 1 on failure)')
    .action((opts) => {
      try {
        const result = auditTokenRefs({
          root: path.resolve(opts.root),
          ignore: opts.ignore as string[] | undefined,
        });
        if (opts.json) {
          process.stdout.write(JSON.stringify(result, null, 2) + '\n');
        } else {
          printAuditTable(result);
        }
        if (!result.ok) process.exit(1);
      } catch (err) {
        console.error(chalk.red(`❌ ${(err as Error).message}`));
        process.exit(1);
      }
    });

  program
    .command('audit:theme-parity')
    .description(
      'Cross-brand drift check: find --vxa-* tokens missing/zero in one brand while a sibling has a real value, and propose fallbacks.'
    )
    .option('--root <path>', 'Project root', DEFAULT_AUDIT_ROOT)
    .option('--brand <name...>', 'Limit to these brand file basenames (e.g. brand-a brand-b)')
    .option('--write-fallbacks', 'Write proposed fallback values back into the brand CSS file with a TODO marker comment')
    .option('--log-issues', "Append one design-system-state issue per finding (phase=tokens, category=missing-var)")
    .option('--phase <name>', 'Phase to log issues against', 'tokens')
    .option('--source <slug>', 'Source slug recorded on each issue', 'audit:theme-parity')
    .option('--state-path <path>', 'Override .solution/design-system-state.json path')
    .option('--json', 'Emit JSON to stdout (exit 1 if any findings)')
    .option('--strict', 'Exit non-zero when findings exist (default: warn-only)')
    .action((opts) => {
      try {
        if (opts.logIssues && !PHASE_ORDER.includes(opts.phase)) {
          throw new Error(
            `--phase '${opts.phase}' is not a valid phase. Valid phases: ${PHASE_ORDER.join(', ')}`
          );
        }
        const result = auditThemeParity({
          root: path.resolve(opts.root),
          brands: opts.brand as string[] | undefined,
        });

        let writeReport: ReturnType<typeof applyFallbacks> = [];
        if (opts.writeFallbacks && result.findings.length > 0) {
          writeReport = applyFallbacks(path.resolve(opts.root), result.findings);
        }

        let logged = 0;
        if (opts.logIssues && result.findings.length > 0) {
          const statePath = opts.statePath ? path.resolve(opts.statePath) : resolveStatePath();
          const state = readState(statePath);
          const phase = opts.phase;
          for (const f of result.findings) {
            const r = addKnownIssue(state, {
              phase: phase,
              issue: `Theme parity: ${f.brand} is ${f.reason} for --vxa-${f.varName}` +
                (f.currentValue !== null ? ` (current: ${f.currentValue})` : ''),
              resolution: opts.writeFallbacks
                ? `Fallback written: ${f.fallbackValue} (${f.fallbackSource})`
                : `Suggested fallback: ${f.fallbackValue} (${f.fallbackSource})`,
              severity: f.fallbackSource === 'default' ? 'warn' : 'info',
              category: 'missing-var',
              ref: `--vxa-${f.varName}@${f.brand}`,
              suggestedAction:
                f.fallbackSource === 'default'
                  ? `Define --vxa-${f.varName} for ${f.brand} in Figma — generic fallback is in use.`
                  : `Confirm fallback for --vxa-${f.varName} in ${f.brand} matches design intent.`,
              source: opts.source,
              dedupe: true,
            });
            if (r.added) logged++;
          }
          if (logged > 0) writeState(state, statePath);
        }

        if (opts.json) {
          process.stdout.write(
            JSON.stringify({ ...result, writeReport, loggedIssues: logged }, null, 2) + '\n'
          );
        } else {
          printParityReport(result, writeReport, logged);
        }

        if ((opts.strict || opts.json) && !result.ok) process.exit(1);
      } catch (err) {
        console.error(chalk.red(`❌ ${(err as Error).message}`));
        process.exit(1);
      }
    });

  program
    .command('audit:generated-css')
    .description('Validate generated theme CSS and text utility CSS for structural errors.')
    .option('--themes', 'Validate only themes/brand-*.css')
    .option('--text-utility', 'Validate only text utility CSS')
    .option('--themes-dir <path>', 'Override themes directory', DEFAULT_THEMES_DIR)
    .option('--text-vxa-path <path>', 'Override text utility CSS path', DEFAULT_TEXT_VXA)
    .option('--file-key <key>', 'Project Figma fileKey for header check (defaults to active project)')
    .option('--json', 'Machine-readable JSON output')
    .action((opts) => {
      try {
        const both = !opts.themes && !opts.textUtility;
        let projectFileKey: string | undefined = opts.fileKey;
        if (!projectFileKey) {
          try {
            const config = readProjectConfig();
            const { entry } = getActiveProject(config);
            const url = entry.figmaFileUrl ?? '';
            projectFileKey = parseFileKeyFromUrl(url) ?? undefined;
          } catch {
            // Active project not resolvable — skip header check silently.
            projectFileKey = undefined;
          }
        }

        const themesResult = (both || opts.themes)
          ? validateThemeCss(path.resolve(opts.themesDir), projectFileKey)
          : null;
        const textResult = (both || opts.textUtility)
          ? validateTextUtilityCss(path.resolve(opts.textVxaPath))
          : null;

        const merged = mergeValidationResults([themesResult, textResult].filter(Boolean) as ValidationResult[]);

        if (opts.json) {
          process.stdout.write(
            JSON.stringify(
              {
                themes: themesResult,
                textUtility: textResult,
                summary: {
                  errorCount: merged.errorCount,
                  warnCount: merged.warnCount,
                  filesChecked: merged.filesChecked,
                },
              },
              null,
              2
            ) + '\n'
          );
        } else {
          printValidationResult('Theme CSS validation', themesResult);
          printValidationResult('Text-utility CSS validation', textResult);
          printValidationSummary(merged);
        }

        if (merged.errorCount > 0) process.exit(1);
      } catch (err) {
        console.error(chalk.red(`❌ ${(err as Error).message}`));
        process.exit(1);
      }
    });

  program
    .command('audit:instruction-docs')
    .description(
      'Verify auto-generated design-system instruction docs (colors/typography/spacing) have a row for every token in the generated theme CSS.'
    )
    .option('--docs-dir <path>', 'Instruction docs directory', DEFAULT_DOCS_DIR)
    .option('--themes-dir <path>', 'Themes directory used to derive expected counts', DEFAULT_THEMES_DIR)
    .option('--doc <name...>', 'Limit to specific docs: colors, typography, spacing')
    .option('--json', 'Machine-readable JSON output')
    .action((opts) => {
      try {
        const allowed = new Set(['colors', 'typography', 'spacing']);
        const requested = (opts.doc as string[] | undefined)?.map((s) => s.toLowerCase()) ?? [];
        for (const name of requested) {
          if (!allowed.has(name)) {
            throw new Error(`Unknown --doc '${name}'. Allowed: colors, typography, spacing.`);
          }
        }
        const result = auditInstructionDocs({
          docsDir: path.resolve(opts.docsDir),
          themesDir: path.resolve(opts.themesDir),
          docs: requested.length > 0 ? (requested as Array<'colors' | 'typography' | 'spacing'>) : undefined,
        });

        if (opts.json) {
          process.stdout.write(JSON.stringify(result, null, 2) + '\n');
        } else {
          printInstructionDocsResult(result);
        }

        if (!result.ok) process.exit(1);
      } catch (err) {
        console.error(chalk.red(`❌ ${(err as Error).message}`));
        process.exit(1);
      }
    });
}

function mergeValidationResults(results: ValidationResult[]): ValidationResult {
  const findings = results.flatMap((r) => r.findings);
  const errorCount = results.reduce((s, r) => s + r.errorCount, 0);
  const warnCount = results.reduce((s, r) => s + r.warnCount, 0);
  const filesChecked = results.reduce((s, r) => s + r.filesChecked, 0);
  return { findings, errorCount, warnCount, filesChecked };
}

export function printValidationResult(label: string, result: ValidationResult | null): void {
  if (!result) return;
  console.log(chalk.bold(`\n${label}:`));
  if (result.errorCount === 0 && result.warnCount === 0) {
    console.log(chalk.green(`  ✅ ${result.filesChecked} file(s) clean.`));
    return;
  }
  // Group findings by file
  const byFile = new Map<string, typeof result.findings>();
  for (const f of result.findings) {
    if (!byFile.has(f.file)) byFile.set(f.file, []);
    byFile.get(f.file)!.push(f);
  }
  for (const [file, items] of byFile) {
    const errs = items.filter((i) => i.severity === 'error').length;
    const warns = items.filter((i) => i.severity === 'warn').length;
    const marker = errs > 0 ? chalk.red('  ✗') : chalk.yellow('  ⚠');
    const summary = [
      errs > 0 ? `${errs} error${errs === 1 ? '' : 's'}` : null,
      warns > 0 ? `${warns} warning${warns === 1 ? '' : 's'}` : null,
    ]
      .filter(Boolean)
      .join(', ');
    console.log(`${marker} ${file} — ${summary}`);
    for (const it of items.slice(0, 20)) {
      const sev = it.severity === 'error' ? chalk.red('err ') : chalk.yellow('warn');
      console.log(
        `    ${sev} L${String(it.line).padStart(4)}  ${it.message}  ${chalk.gray('(check #' + it.check + ')')}`
      );
    }
    if (items.length > 20) {
      console.log(chalk.gray(`    … and ${items.length - 20} more`));
    }
  }
}

function printValidationSummary(merged: ValidationResult): void {
  if (merged.errorCount === 0 && merged.warnCount === 0) {
    console.log(chalk.green(`\n✅ Clean across ${merged.filesChecked} file(s).`));
  } else if (merged.errorCount === 0) {
    console.log(chalk.yellow(`\n⚠️  ${merged.warnCount} warning(s) across ${merged.filesChecked} file(s).`));
  } else {
    console.log(
      chalk.red(
        `\n❌ ${merged.errorCount} error(s), ${merged.warnCount} warning(s) across ${merged.filesChecked} file(s).`
      )
    );
  }
}

function printParityReport(
  result: ReturnType<typeof auditThemeParity>,
  writeReport: ReturnType<typeof applyFallbacks>,
  loggedIssues: number
): void {
  console.log(chalk.bold(`\nScanned ${result.scannedFiles} brand file(s): ${result.brands.join(', ')}`));
  console.log(chalk.gray(`  ${result.totalVars} unique --vxa-* variables`));

  if (result.ok) {
    console.log(chalk.green('\n✅ All brand files are in parity.'));
    return;
  }

  const byBrand = new Map<string, ParityFinding[]>();
  for (const f of result.findings) {
    if (!byBrand.has(f.brand)) byBrand.set(f.brand, []);
    byBrand.get(f.brand)!.push(f);
  }

  console.log(chalk.yellow(`\n⚠️  ${result.findings.length} parity finding(s):\n`));
  for (const [brand, items] of byBrand) {
    console.log(chalk.bold(`  ${brand}`) + chalk.gray(` (${items.length})`));
    for (const f of items) {
      const reason =
        f.reason === 'absent' ? chalk.red('absent') : f.reason === 'zero-while-sibling-nonzero' ? chalk.yellow('zero') : chalk.yellow('empty');
      console.log(
        `    ${reason.padEnd(18)} ${chalk.cyan('--vxa-' + f.varName)}` +
          chalk.gray(`  →  ${f.fallbackValue}  (${f.fallbackSource})`)
      );
    }
    console.log('');
  }

  if (writeReport.length > 0) {
    const total = writeReport.reduce((s, r) => s + r.added + r.rewritten, 0);
    console.log(chalk.green(`✏️  Wrote ${total} fallback(s) across ${writeReport.length} file(s).`));
  }
  if (loggedIssues > 0) {
    console.log(chalk.green(`📝 Logged ${loggedIssues} state issue(s).`));
  }
}

function printInstructionDocsResult(result: InstructionDocsResult): void {
  console.log(chalk.bold(`\nInstruction docs audit (${result.docsDir}):`));
  if (result.checks.length === 0) {
    console.log(chalk.gray('  no checks ran.'));
    return;
  }
  for (const c of result.checks) {
    const ok = c.rowCount >= c.expectedRows && c.expectedRows > 0;
    const marker = ok ? chalk.green('✔') : c.expectedRows === 0 ? chalk.gray('•') : chalk.red('✘');
    const detail =
      c.expectedRows === 0
        ? chalk.gray(`(no matching tokens in theme CSS)`)
        : `${c.rowCount}/${c.expectedRows} rows` +
          (c.shortfall > 0 ? chalk.red(`  shortfall ${c.shortfall}`) : '');
    console.log(`  ${marker} ${c.label.padEnd(54)} ${detail}`);
  }

  if (result.findings.length === 0) {
    console.log(chalk.green('\n✅ All instruction docs are complete.'));
    return;
  }

  console.log(chalk.red(`\n❌ ${result.findings.length} finding(s):\n`));
  for (const f of result.findings) {
    const sev = f.severity === 'error' ? chalk.red('err ') : chalk.yellow('warn');
    console.log(`  ${sev} ${chalk.cyan(path.relative(process.cwd(), f.file))}`);
    console.log(`       ${f.message}\n`);
  }
}
