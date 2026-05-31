/**
 * `vxa design-system:generate-docs`
 *
 * Parses brand-a.css + inline.css and writes deterministic token tables
 * into the design-system instruction docs.
 *
 * Usage:
 *   vxa design-system:generate-docs
 *   vxa design-system:generate-docs --root headapps/nextjs-content-sdk --out instructions/design-system
 *   vxa design-system:generate-docs --only colors spacing
 *   vxa design-system:generate-docs --dry-run
 */

import chalk from 'chalk';
import { Command } from 'commander';
import fs from 'fs';
import path from 'path';

import {
  generateColorsDoc,
  generateSpacingDoc,
  generateTypographyDoc,
  parseTheme,
} from './utils/themeDocGenerator';

const DEFAULT_APP_ROOT = 'headapps/nextjs-content-sdk';
const DEFAULT_THEMES_DIR = 'src/styles/themes';
const DEFAULT_OUT_DIR = 'instructions/design-system';

type DocName = 'colors' | 'spacing' | 'typography';
const ALL_DOCS: DocName[] = ['colors', 'spacing', 'typography'];

export function registerGenerateDocCommands(program: Command): void {
  program
    .command('design-system:generate-docs')
    .description(
      'Parse brand-a.css + inline.css and write token tables to design-system instruction docs.\n' +
      'Source of truth: src/styles/themes/*.css — no Figma connection required.'
    )
    .option('--root <path>', 'App root (contains src/styles/themes/)', DEFAULT_APP_ROOT)
    .option(
      '--brand <slug>',
      'Brand CSS file to use as primary token source (slug, e.g. "brand-a")',
      'brand-a'
    )
    .option('--out <path>', 'Output directory for instruction docs', DEFAULT_OUT_DIR)
    .option('--only <names...>', `Limit to specific docs: ${ALL_DOCS.join(', ')}`)
    .option('--dry-run', 'Print generated content to stdout instead of writing files')
    .action((opts) => {
      try {
        const root = path.resolve(opts.root);
        const themesDir = path.join(root, DEFAULT_THEMES_DIR);
        const brandCssPath = path.join(themesDir, `${opts.brand}.css`);
        const inlineCssPath = path.join(themesDir, 'inline.css');

        if (!fs.existsSync(brandCssPath)) {
          console.error(chalk.red(`❌ Brand CSS not found: ${brandCssPath}`));
          process.exit(1);
        }
        if (!fs.existsSync(inlineCssPath)) {
          console.error(chalk.red(`❌ inline.css not found: ${inlineCssPath}`));
          process.exit(1);
        }

        const docs = parseTheme({ brandCssPath, inlineCssPath });

        const requested: DocName[] = opts.only
          ? (opts.only as string[]).filter((n): n is DocName => ALL_DOCS.includes(n as DocName))
          : ALL_DOCS;

        if (requested.length === 0) {
          console.error(
            chalk.red(`❌ --only received unknown names. Valid: ${ALL_DOCS.join(', ')}`)
          );
          process.exit(1);
        }

        const generators: Record<DocName, () => string> = {
          colors: () => {
            const allThemeDocs = fs
              .readdirSync(themesDir)
              .filter(f => f.endsWith('.css') && f !== 'inline.css')
              .sort()
              .map(f => parseTheme({ brandCssPath: path.join(themesDir, f), inlineCssPath }));
            return generateColorsDoc(allThemeDocs);
          },
          spacing: () => generateSpacingDoc(docs),
          typography: () => generateTypographyDoc(docs),
        };

        const fileNames: Record<DocName, string> = {
          colors: 'colors.instructions.md',
          spacing: 'spacing.instructions.md',
          typography: 'typography.instructions.md',
        };

        if (opts.dryRun) {
          for (const name of requested) {
            console.log(chalk.bold(`\n${'='.repeat(60)}`));
            console.log(chalk.bold(`  ${fileNames[name]}`));
            console.log(chalk.bold(`${'='.repeat(60)}\n`));
            console.log(generators[name]());
          }
          return;
        }

        const outDir = path.resolve(opts.out);
        fs.mkdirSync(outDir, { recursive: true });

        const written: string[] = [];
        for (const name of requested) {
          const outPath = path.join(outDir, fileNames[name]);
          fs.writeFileSync(outPath, generators[name](), 'utf8');
          written.push(fileNames[name]);
          console.log(chalk.green(`  ✓ ${fileNames[name]}`));
        }

        console.log(
          chalk.bold(
            `\n✅ ${written.length} doc${written.length !== 1 ? 's' : ''} written to ${opts.out}`
          )
        );
        console.log(
          chalk.gray(
            `   Source: ${path.relative(process.cwd(), brandCssPath)} + ${path.relative(process.cwd(), inlineCssPath)}`
          )
        );
        console.log(
          chalk.gray(`   Theme:  ${docs.themeName} | fileKey: ${docs.fileKey}`)
        );
        console.log(
          chalk.gray(
            `\n   Note: components.instructions.md requires codebase analysis — run the generate-component-rules skill.`
          )
        );
      } catch (err) {
        console.error(chalk.red(`❌ ${(err as Error).message}`));
        process.exit(1);
      }
    });
}
