/**
 * `vxa figma:export-collection` and `vxa figma:sync-component`.
 */

import chalk from 'chalk';
import { Command } from 'commander';
import path from 'path';

import { exportCollection } from './utils/figmaExportCollection';
import { syncComponent } from './utils/figmaSyncComponent';
import { registerWriteThemeFilesCommand } from './figma/writeThemeFilesCommand';
import { registerNormalizeExportCommand } from './figma/normalizeExportCommand';

export function registerFigmaCommands(program: Command): void {
  registerWriteThemeFilesCommand(program);
  registerNormalizeExportCommand(program);


  program
    .command('figma:export-collection')
    .description('Export one Figma variable collection as a single canonical JSON document.')
    .argument('<collectionName>', 'Collection name (e.g. "Color Semantics")')
    .option('--file-key <key>', 'Figma file key (overrides active project)')
    .option('--input <path...>', 'Path to JSON chunk(s) or directory (repeatable)')
    .option('--out <path>', 'Write JSON to this file instead of stdout')
    .option('--json', 'Emit JSON (default)', true)
    .action(async (collectionName: string, opts) => {
      try {
        const result = await exportCollection({
          collectionName,
          fileKey: opts.fileKey,
          inputs: opts.input as string[] | undefined,
        });
        const payload = JSON.stringify(result, null, 2) + '\n';
        if (opts.out) {
          const fs = await import('fs');
          fs.writeFileSync(path.resolve(opts.out), payload, 'utf8');
          console.error(chalk.green(`✅ Wrote ${path.resolve(opts.out)}`));
        } else {
          process.stdout.write(payload);
        }
        if (result.unresolvedAliases.length > 0) {
          console.error(
            chalk.yellow(
              `⚠️  ${result.unresolvedAliases.length} unresolved alias(es) (kept original values).`
            )
          );
        }
      } catch (err) {
        console.error(chalk.red(`❌ ${(err as Error).message}`));
        process.exit(1);
      }
    });

  program
    .command('figma:sync-component')
    .description('Per-component sync plan: variants × intended Tailwind classes + closest-token substitutions.')
    .argument('<componentName>', 'Component name as recorded in phases.baseComponents.discovered (e.g. "Button")')
    .option('--file-key <key>', 'Figma file key (overrides project-config + state)')
    .option('--state-path <path>', 'Override .solution/design-system-state.json path')
    .option('--input <path...>', 'Path to JSON design-context chunk(s) or directory (repeatable)')
    .option('--out <path>', 'Write JSON to this file instead of stdout')
    .option('--strict', 'Exit non-zero when unresolvedRefs is non-empty (default: warn-only)')
    .option('--theme-root <path>', 'Project root containing src/styles/themes', 'headapps/nextjs-content-sdk')
    .option('--json', 'Emit JSON (default)', true)
    .action(async (componentName: string, opts) => {
      try {
        const plan = await syncComponent({
          componentName,
          fileKey: opts.fileKey,
          inputs: opts.input as string[] | undefined,
          statePath: opts.statePath,
          themeRoot: opts.themeRoot,
        });
        const payload = JSON.stringify(plan, null, 2) + '\n';
        if (opts.out) {
          const fs = await import('fs');
          fs.writeFileSync(path.resolve(opts.out), payload, 'utf8');
          console.error(chalk.green(`✅ Wrote ${path.resolve(opts.out)}`));
        } else {
          process.stdout.write(payload);
        }
        if (plan.unresolvedRefs.length > 0) {
          console.error(
            chalk.yellow(
              `⚠️  ${plan.unresolvedRefs.length} unresolved ref(s) (no closest token found).`
            )
          );
          if (opts.strict) process.exit(1);
        }
      } catch (err) {
        console.error(chalk.red(`❌ ${(err as Error).message}`));
        process.exit(1);
      }
    });
}
