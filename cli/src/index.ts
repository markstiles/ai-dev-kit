#!/usr/bin/env node

import dotenv from 'dotenv';
import path from 'path';
import { existsSync } from 'fs';

// Load credentials from .vscode/.env in the workspace root.
// This is the single discoverable location for all tool credentials.
// See .vscode/.env.example for the full list of required variables.
// Skip the env check for help/version requests so `--help` always works.
const _isHelpRequest = process.argv.some(a => a === '-h' || a === '--help' || a === '--version' || a === '-V');
const _envFile = path.resolve(process.cwd(), '.vscode', '.env');
if (!_isHelpRequest) {
  if (!existsSync(_envFile)) {
    console.error(
      `\nERROR: .vscode/.env not found.\n` +
      `Expected: ${_envFile}\n\n` +
      `To fix:\n` +
      `  1. Copy .vscode/.env.example to .vscode/.env\n` +
      `  2. Fill in the required values\n`
    );
    process.exit(1);
  }
  dotenv.config({ path: _envFile });
}

import { extractTranslationKeys } from './utils/exportDictionary';
import { hexToOklch, batchHexToOklch } from './utils/colorConvert';
import chalk from "chalk"
import { Command } from "commander"
import fs from "fs"
import { execSync } from 'child_process'
// import { 
//   generateDesignSystem,
//   type DesignSystemOptions
// } from "./generators"
// import { 
//   validateComponentName,
// } from "./validators"
import { parseFigmaUrl, generateBreakpointExamples, validateFigmaUrls } from "./utils/figmaHelpers"
import { registerAuthoringCommands } from "./authoring"
import { registerMigrationCommands } from "./migration"
import { registerDesignSystemStateCommands } from "./designSystemStateCommands"
import { registerRunReportCommands } from "./runReportCommands"
import { registerAuditCommands } from "./auditCommands"
import { registerFigmaCommands } from "./figmaCommands"
import { registerFontsCommands } from "./fontsCommands"
import { registerGenerateDocCommands } from "./generateDocCommands"
import { printMcpPreflight, runMcpPreflight } from './utils'

// CLI version from package.json
let version = "1.0.0"
try {
  const packageJsonPath = path.join(__dirname, "..", "package.json")
  if (!fs.existsSync(packageJsonPath)) {
    throw new Error(`Package.json not found at ${packageJsonPath}`)
  }
  const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, "utf8"))
  if (!packageJson.version) {
    throw new Error("No version field found in package.json")
  }
  version = packageJson.version
} catch (error) {
  // Fallback to default version if package.json can't be read
  console.error(chalk.yellow(`Warning: Using default version ${version}`))
  console.error(chalk.gray(`Reason: ${(error as Error).message}`))
}

export function cli(args: string[]): void {
  const program = new Command()

  // Cross-platform fix: Ensure we handle arguments correctly on Windows
  // Windows sometimes doesn't pass arguments through npm scripts properly
  // If we only have the node and script path (length <= 2), use process.argv instead
  const processedArgs = args.length <= 2 ? process.argv : args;

  program
    .name("vxa")
    .description("Velir XM Cloud Accelerator CLI tools")
    .version(version)
    .configureOutput({
      writeOut: (str) => process.stdout.write(str),
      writeErr: (str) => process.stderr.write(chalk.red(str)),
      outputError: (str, write) => write(chalk.red(str))
    });

  // Only add global usage examples to the root help
  if (processedArgs.includes('-h') || processedArgs.includes('--help') || processedArgs.includes('help')) {
    // Only add if help is requested for the root (no subcommand present)
    const subcommands = [
      'ExportDictionary',
      'TokenSync',
      'TokenSync:custom',
      'TailwindAudit',
      'color:convert',
      'PreflightMcp',
      'get',
      'ensure',
      'set-field',
      'delete',
      'delete-version',
      'template:get',
      'template:ensure',
      'template:ensure-folder',
      'media:get',
      'media:upload',
      'media:download',
      'media:upload-url',
      'media:upload-jira-icon',
      'rendering:datasource',
      'rendering:branch',
      'rendering:folder',
      'rendering:parameters',
      'rendering:variant',
      'rendering:site-setup',
      'rendering:create',
      'rendering:placeholder',
      'rendering:dictionary',
      'jira:attachments',
      'content:create-page',
      'content:test-page',
      'content:lookup-rendering',
      'content:lookup-template',
      'migration:site:init',
      'migration:site:list',
      'migration:site:status',
      'migration:site:detect-locales',
      'migration:site:set-export-locales',
      'migration:export:init',
      'migration:export:run',
      'migration:export:list',
      'migration:export:status',
      'migration:plan:analyze',
      'migration:plan:list',
      'migration:plan:status',
      'migration:import:run',
      'migration:import:list',
      'migration:import:status',
      'migration:connectors',
      'migration:endpoints',
      'design-system',
      'design-system:state',
      'design-system:run',
      'audit:token-refs',
      'audit:theme-parity',
      'audit:generated-css',
      'audit:instruction-docs',
      'audit:theme-css',
      'figma:export-collection',
      'figma:sync-component',
      'figma:write-theme-files',
      'figma:normalize-export',
      'fonts:detect',
    ];
    // If 'help' is present, check if it is followed by a subcommand
    let hasSubcommand = false;
    const helpIdx = processedArgs.indexOf('help');
    if (helpIdx !== -1 && processedArgs.length > helpIdx + 1) {
      hasSubcommand = subcommands.includes(processedArgs[helpIdx + 1]);
    } else {
      hasSubcommand = processedArgs.some(arg => subcommands.includes(arg));
    }
    if (!hasSubcommand) {
      program.addHelpText('afterAll', `
Examples:
  $ vxa TokenSync
  $ vxa TokenSync:custom -i headapps/nextjs-content-sdk/tokens.json -o headapps/nextjs-content-sdk
  $ vxa TailwindAudit --output both
  $ vxa ExportDictionary --json
  $ vxa color:convert '#d31f32' --css-var
  $ vxa design-system --help
  $ vxa design-system:state next
  $ vxa design-system:state init --file-key ABC123
  $ vxa design-system:run start --json
  $ vxa figma:normalize-export --collections-dir .solution/collections --out .solution/figma-tokens.json
  $ vxa figma:write-theme-files --input .solution/figma-tokens.json --output headapps/nextjs-content-sdk/src/styles/themes
  $ vxa audit:token-refs
  $ vxa audit:theme-css
  $ vxa fonts:detect
  
To run from project root:
  $ npm run vxa -- TokenSync
  Note: The double dash (--) is required when using npm run.
`);
    }
  }


program
  .command('TokenSync:custom')
  .description('Process style tokens for your project')
  .option('-i, --input <path>', 'Input tokens file path', 'headapps/nextjs-content-sdk/tokens.json')
  .option('-o, --output <path>', 'Output directory', 'headapps/nextjs-content-sdk')
  .option('-ci, --continuous-integration <boolean>', 'CI mode', 'true')
  .option('-skip, --skip-validation <boolean>', 'Skip validation', 'true')
  .option('-p, --prefix <string>', 'Prefix for generated files', 'vxa')
  .action((options) => {
    try {
      const command = `npx apex-dx style-tokens -i ${options.input} -o ${options.output} -ci ${options.continuousIntegration} -skip ${options.skipValidation} -p ${options.prefix}`;
      
      console.log(`Executing: ${command}`);
      execSync(command, { stdio: 'inherit' });
      console.log('Command executed successfully');
    } catch (error) {
      console.error('Error executing command:', (error as Error).message);
      process.exit(1);
    }
  });

// Add a shortcut command that uses the exact parameters from your example
program
  .command('TokenSync')
  .description('Run TokenSync with default parameters')
  .action(() => {
    try {
      const command = 'npx apex-dx style-tokens -i headapps/nextjs-content-sdk/tokens.json -o headapps/nextjs-content-sdk -ci true -skip true -p vxa';
      
      console.log(`Executing default command: ${command}`);
      execSync(command, { stdio: 'inherit' });
      console.log('Command executed successfully');
    } catch (error) {
      console.error('Error executing command:', (error as Error).message);
      process.exit(1);
    }
  });

  // TailwindAudit command
  program
    .command("TailwindAudit")
    .description("Analyze Tailwind CSS usage in your project")
    .option("-s, --src <path>", "Source directory to analyze", "headapps/nextjs-content-sdk/src/components")
    .option("-c, --combinations", "Find commonly used class combinations", true)
    .option("-a, --arbitrary", "Find arbitrary value classes", true)
    .option("-o, --output <format>", "Output format (console, file, both)", "both")
    .option("-f, --find <class>", "Find specific class usage", "")
    .action((options) => {
      try {
        // Build command with options
        const scriptPath = path.resolve(__dirname, "..", "bin", "tailwind-audit.js");
        let command = `node "${scriptPath}"`;
        
        // Add options to command
        if (options.src) command += ` --src "${options.src}"`;
        if (options.combinations) command += " --combinations";
        if (options.arbitrary) command += " --arbitrary";
        if (options.output) command += ` --output "${options.output}"`;
        if (options.find) command += ` --find "${options.find}"`;
        
        console.log(chalk.cyan(`\nRunning Tailwind Audit...`));
        console.log(chalk.yellow(`Command: ${command}\n`));
        
        execSync(command, { stdio: 'inherit' });
        console.log(chalk.green('\n✅ Tailwind audit completed successfully!'));
      } catch (error) {
        console.error(chalk.red('\n❌ Error running Tailwind audit:'), (error as Error).message);
        process.exit(1);
      }
    });

  // ExportDictionary command - extract translation keys and export to file or console 
  program
    .command("ExportDictionary")
    .description("Export all useTranslate dictionary keys to JSON format or console output.")
    .option('--console', 'Write output to console (default)')
    .option('--json', 'Write output to DictionaryData.json')
    .option('--outfile <path>', 'Write output to specified file')
    .action((options) => {
      try {
        const results = extractTranslationKeys();
        let wroteToFile = false;
        if (options.outfile) {
          fs.writeFileSync(options.outfile, JSON.stringify(results, null, 2), 'utf8');
          console.log(chalk.green(`✅ Dictionary export written to file: ${options.outfile}`));
          wroteToFile = true;
        } else if (options.json) {
          fs.writeFileSync('DictionaryData.json', JSON.stringify(results, null, 2), 'utf8');
          console.log(chalk.green('✅ Dictionary export written to file: DictionaryData.json'));
          wroteToFile = true;
        }
        if (!wroteToFile || options.console) {
          // Default: write to console
          console.log(JSON.stringify(results, null, 2));
        }
      } catch (error) {
        console.error(chalk.red('❌ Error running dictionary export:'), (error as Error).message);
        process.exit(1);
      }
    });

  // color:convert command — deterministic hex-to-OKLCH using culori
  program
    .command('color:convert')
    .description('Convert CSS colors to VXA-formatted OKLCH values using culori')
    .argument('<colors...>', 'One or more CSS color values (hex, rgb, hsl, named, etc.)')
    .option('-j, --json', 'Output as JSON instead of table')
    .option('--css-var', 'Output as CSS custom property assignments')
    .option('-p, --prefix <prefix>', 'CSS variable prefix (used with --css-var)', 'vxa-color')
    .action((colors: string[], options: { json?: boolean; cssVar?: boolean; prefix?: string }) => {
      const results: Array<{ input: string; oklch: string; l: number; c: number; h: number }> = [];
      const errors: string[] = [];

      for (const color of colors) {
        const result = hexToOklch(color);
        if (result) {
          results.push({ input: color, oklch: result.oklch, l: result.l, c: result.c, h: result.h });
        } else {
          errors.push(color);
        }
      }

      if (options.json) {
        console.log(JSON.stringify(results, null, 2));
      } else if (options.cssVar) {
        for (const r of results) {
          // Derive variable name from hex: #d31f32 → --vxa-color-d31f32
          const name = r.input.startsWith('#') ? r.input.slice(1).toLowerCase() : r.input;
          console.log(`--${options.prefix}-${name}: ${r.oklch};`);
        }
      } else {
        // Table output
        console.log(chalk.bold('\n  Input          → OKLCH'));
        console.log(chalk.gray('  ─'.repeat(20)));
        for (const r of results) {
          console.log(`  ${chalk.cyan(r.input.padEnd(15))}→ ${chalk.white(r.oklch)}`);
        }
        console.log();
      }

      if (errors.length > 0) {
        console.error(chalk.red(`\n❌ Could not parse: ${errors.join(', ')}`));
        process.exit(1);
      }
    });

  // design-system — top-level group command; shows all design-system:* subcommands
  program
    .command('design-system')
    .description('Design-system sync pipeline. Use --help to see all grouped commands.')
    .addHelpText('after', `
State management (design-system:state):
  init                 Create or refresh .solution/design-system-state.json
  read                 Print state (--phase, --json)
  set                  Set phase status or fields
  fetch:complete       Close out the figma-fetch-collections phase
  next                 Print next pending phase + unit (exit 0)
  check                Exit non-zero if state is stale or in-progress
  hash                 Compute sha256 of a token JSON input
  stop-base-components Halt base-component iterations
  issue add            Add a known issue entry
  issue list           List known issues
  component:complete   Mark a base component complete
  component:skip       Skip a base component
  component:fail       Fail a base component
  schema-version       Print the state schema version

Run reports (design-system:run):
  start                Create a new orchestrator run report
  event                Append a dispatch/complete/fail/etc. event
  finish               Finalize the run report with summary

Figma pipeline:
  figma:normalize-export     Normalize raw Figma collection JSON → TokenDocument
  figma:write-theme-files    Write brand-*.css + inline.css from TokenDocument
  figma:export-collection    Export one Figma variable collection as JSON
  figma:sync-component       Per-component Tailwind sync plan

Audit / validation:
  audit:token-refs       Scan src for unresolved Tailwind tokens + var(--vxa-*)
  audit:theme-parity     Cross-brand drift check for missing --vxa-* tokens
  audit:generated-css    Validate theme CSS and text utility CSS for structural errors
  audit:instruction-docs Audit instruction docs against state
  audit:theme-css        Lockdown gate: header + drift + CSS validation
  fonts:detect           Detect Google vs local fonts referenced in theme CSS

Examples:
  $ vxa design-system:state next
  $ vxa design-system:state init --file-key ABC123
  $ vxa design-system:state set --phase tokens --status complete
  $ vxa design-system:run start --json
  $ vxa figma:normalize-export --collections-dir .solution/collections --out .solution/figma-tokens.json
  $ vxa figma:write-theme-files --input .solution/figma-tokens.json --output headapps/nextjs-content-sdk/src/styles/themes
  $ vxa audit:token-refs
  $ vxa audit:theme-css
  $ vxa fonts:detect --json
`)
    .action(function (this: { help: () => void }) {
      this.help();
    });

  // Register Sitecore authoring commands (get, ensure, set-field, template:*, media:*, rendering:*)
  registerAuthoringCommands(program);

  // Register content migration commands (migration:export:*, migration:plan:*, migration:import:*)
  registerMigrationCommands(program);

  // Register design-system:state commands (init/read/set/stop-base-components/fetch:complete/next/check/hash/issue/component:*/schema-version)
  registerDesignSystemStateCommands(program);

  // Register design-system:run commands (start/event/finish)
  registerRunReportCommands(program);

  // Register Session E commands: audit:token-refs, figma:export-collection, fonts:detect
  registerAuditCommands(program);
  registerFigmaCommands(program);
  registerFontsCommands(program);
  registerGenerateDocCommands(program);

  program
    .command('PreflightMcp')
    .description('Validate MCP configuration and HTTP endpoint reachability for workspace preflight')
    .option('-r, --repo-root <path>', 'Workspace repository root', process.cwd())
    .action(async (options) => {
      try {
        const repoRoot = path.resolve(options.repoRoot)
        const { results, hasFailure } = await runMcpPreflight(repoRoot)
        printMcpPreflight(results)

        if (hasFailure) {
          process.exit(1)
        }
      } catch (error) {
        console.error(chalk.red('\n❌ Error running MCP preflight:'), (error as Error).message)
        process.exit(1)
      }
    })

  // Error handling for commander
  program.exitOverride()
  
  try {
    program.parse(processedArgs)
  } catch (err) {
    const error = err as { code?: string, message: string }
    const helpOrVersionCodes = new Set([
      'commander.help',
      'commander.helpDisplayed',
      'commander.version',
      'commander.versionDisplayed',
    ])
    
    if (helpOrVersionCodes.has(error.code ?? '') || error.message === '(outputHelp)') {
      process.exit(0)
    }
    
    console.error(chalk.red('Error:'), error.message)
    process.exit(1)
  }
}

// Execute CLI if this file is run directly
if (require.main === module) {
  cli(process.argv)
}
