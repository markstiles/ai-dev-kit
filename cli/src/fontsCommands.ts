/**
 * `vxa fonts:detect`.
 */

import chalk from 'chalk';
import { Command } from 'commander';
import path from 'path';

import { detectFonts } from './utils/fontsDetect';

const DEFAULT_AUDIT_ROOT = 'headapps/nextjs-content-sdk';

export function registerFontsCommands(program: Command): void {
  program
    .command('fonts:detect')
    .description('Read typography tokens from themes/brand-*.css and classify Google vs local fonts.')
    .option('--root <path>', 'Project root', DEFAULT_AUDIT_ROOT)
    .option('--google <name...>', 'Treat these names as Google fonts (overrides built-in list)')
    .option('--local <name...>', 'Treat these names as local fonts (overrides --google + built-in list)')
    .option('--brand <slug...>', 'Restrict to these brand slugs (e.g. a b → brand-a.css brand-b.css)')
    .option(
      '--figma-tokens <path>',
      'Path to .solution/figma-tokens.json (auto-fallback when CSS uses var(--g-font-*) passthroughs)'
    )
    .option('--no-figma-tokens', 'Disable the figma-tokens.json fallback')
    .option('--json', 'Emit JSON (default)', true)
    .action((opts) => {
      try {
        // Commander represents --no-figma-tokens by setting opts.figmaTokens === false; the
        // explicit `--figma-tokens <path>` overrides that with a string.
        const figmaTokensPath: string | false | undefined =
          opts.figmaTokens === false
            ? false
            : typeof opts.figmaTokens === 'string'
              ? opts.figmaTokens
              : undefined;
        const result = detectFonts({
          root: path.resolve(opts.root),
          extraGoogle: opts.google as string[] | undefined,
          extraLocal: opts.local as string[] | undefined,
          brands: opts.brand as string[] | undefined,
          figmaTokensPath,
        });
        process.stdout.write(JSON.stringify({ google: result.google, local: result.local, bySource: result.bySource, byBrandRole: result.byBrandRole }, null, 2) + '\n');
      } catch (err) {
        console.error(chalk.red(`❌ ${(err as Error).message}`));
        process.exit(1);
      }
    });
}
