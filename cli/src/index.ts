#!/usr/bin/env node

import dotenv from 'dotenv';
import path from 'path';

// Load .env from the packages/cli root for Sitecore authoring credentials
dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

import { extractTranslationKeys } from './utils/exportDictionary';
import { hexToOklch, batchHexToOklch } from './utils/colorConvert';
import chalk from "chalk"
import { Command } from "commander"
import clipboardy from "clipboardy"
import fs from "fs"
import { execSync } from 'child_process'
import { 
  generateIterativeDesignPrompt,
  generateDesignIterationWorkflow,
  generateDesignSystem,
  type IterationState,
  type DesignSystemOptions
} from "./generators"
import { 
  validateComponentName,
} from "./validators"
import { parseFigmaUrl, generateBreakpointExamples, validateFigmaUrls } from "./utils/figmaHelpers"
import { registerAuthoringCommands } from "./authoring"
import { registerMigrationCommands } from "./migration"
import { registerDesignSystemStateCommands } from "./designSystemStateCommands"
import { registerRunReportCommands } from "./runReportCommands"
import { registerAuditCommands } from "./auditCommands"
import { registerFigmaCommands } from "./figmaCommands"
import { registerFontsCommands } from "./fontsCommands"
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
      'DesignIterate',
      'FigmaHelper',
      'TailwindAudit',
      'DesignSystem',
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
      'design-system:state',
      'audit:token-refs',
      'figma:export-collection',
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
  $ vxa DesignSystem --figma "https://www.figma.com/design/ABC123/Design-System"
  $ vxa FigmaHelper parse "https://www.figma.com/design/FILE_ID/Design?node-id=1-2"
  $ vxa ExportDictionary --json
  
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

  // DesignIterate command - iterative design matching with screenshots
  program
    .command("DesignIterate")
    .description("Iteratively improve component design by comparing screenshots with Figma")
    .argument("<componentName>", "Name of the component to iterate on")
    .argument("<figmaUrl>", "Main Figma design URL (or use breakpoint-specific flags)")
    .argument("<localUrl>", "Local development URL to screenshot")
    .option("-v, --variants <variants>", "Comma-separated list of variant names")
    .option("-i, --iteration <number>", "Current iteration number", "1")
    .option("-m, --max <number>", "Maximum iterations", "5")
    .option("-o, --output <format>", "Output format: 'console', 'clipboard', or 'both'", "both")
    .option("--framework <framework>", "Framework to use", "React")
    .option("--figma-mobile <url>", "Figma URL for mobile design")
    .option("--figma-tablet <url>", "Figma URL for tablet design")
    .option("--figma-desktop <url>", "Figma URL for desktop design")
    .option("--figma-wide <url>", "Figma URL for wide/large desktop design")
    .action((componentName, figmaUrl, localUrl, options) => {
      // Input validation
      const componentValidation = validateComponentName(componentName);
      if (!componentValidation.valid) {
        console.error(chalk.red(`❌ Component Name Error: ${componentValidation.error}`));
        process.exit(1);
      }

      const iteration = parseInt(options.iteration as string, 10) || 1;
      const maxIterations = parseInt(options.max as string, 10) || 5;
      
      if (iteration < 1 || iteration > maxIterations) {
        console.error(chalk.red(`❌ Iteration must be between 1 and ${maxIterations}`));
        process.exit(1);
      }

      // Parse variants
      const variants = options.variants ? options.variants.split(',').map((v: string) => v.trim()) : [componentName];

      // Build Figma URLs object
      const figmaUrls: any = {};
      if (options.figmaMobile) figmaUrls.mobile = options.figmaMobile;
      if (options.figmaTablet) figmaUrls.tablet = options.figmaTablet;
      if (options.figmaDesktop) figmaUrls.desktop = options.figmaDesktop;
      if (options.figmaWide) figmaUrls.wide = options.figmaWide;
      
      // Use single URL or breakpoint-specific URLs
      const finalFigmaUrl = Object.keys(figmaUrls).length > 0 
        ? { ...figmaUrls, default: figmaUrl }
        : figmaUrl;

      console.log(chalk.bold("\n🎨 Design Iteration Workflow"));
      console.log(chalk.cyan(`Component: ${chalk.white(componentName)}`));
      
      if (typeof finalFigmaUrl === 'string') {
        console.log(chalk.cyan(`Figma URL: ${chalk.white(finalFigmaUrl)}`));
      } else {
        console.log(chalk.cyan(`Figma URLs:`));
        Object.entries(finalFigmaUrl).forEach(([breakpoint, url]) => {
          if (url) console.log(chalk.gray(`  ${breakpoint}: ${url}`));
        });
      }
      
      console.log(chalk.cyan(`Local URL: ${chalk.white(localUrl)}`));
      console.log(chalk.cyan(`Iteration: ${chalk.white(iteration)} of ${maxIterations}`));
      console.log(chalk.cyan(`Variants: ${chalk.white(variants.join(', '))}`));

      // Create iteration state
      const state: IterationState = {
        componentName,
        figmaUrl: finalFigmaUrl,
        localUrl,
        variants,
        currentIteration: iteration,
        maxIterations,
        changeHistory: [],
        screenshotHistory: [],
        improvements: []
      };

      // Generate workflow prompt
      const prompt = generateDesignIterationWorkflow(state);

      // Handle output
      if (options.output === "console" || options.output === "both") {
        console.log(prompt);
      }

      if (options.output === "clipboard" || options.output === "both") {
        try {
          clipboardy.writeSync(prompt);
          console.log(chalk.green("\n✅ Design iteration prompt copied to clipboard!"));
        } catch (error) {
          console.error(chalk.red("\n❌ Failed to copy to clipboard:"), (error as Error).message);
        }
      }

      // Show next steps
      if (iteration < maxIterations) {
        console.log(chalk.cyan(`\n💡 After completing this iteration, run:`));
        console.log(chalk.white(`   vxa DesignIterate ${componentName} "${figmaUrl}" "${localUrl}" --iteration ${iteration + 1}`));
      } else {
        console.log(chalk.green(`\n🎉 This is the final iteration! Use --iteration 1 to start over if needed.`));
      }
    });

  // FigmaHelper command - utilities for working with Figma URLs
  program
    .command("FigmaHelper")
    .description("Utilities for working with Figma URLs and breakpoints")
    .argument("<action>", "Action to perform: 'parse', 'examples', or 'validate'")
    .argument("[url]", "Figma URL to parse (required for 'parse' action)")
    .option("-c, --component <name>", "Component name for examples", "Button")
    .option("-l, --local <url>", "Local URL for examples", "http://localhost:6006")
    .option("--mobile <url>", "Mobile Figma URL for validation")
    .option("--tablet <url>", "Tablet Figma URL for validation")  
    .option("--desktop <url>", "Desktop Figma URL for validation")
    .option("--wide <url>", "Wide Figma URL for validation")
    .action((action, url, options) => {
      console.log(chalk.bold("\n🎨 Figma Helper"));
      
      switch (action) {
        case 'parse':
          if (!url) {
            console.error(chalk.red("❌ URL is required for parse action"));
            process.exit(1);
          }
          
          const parsed = parseFigmaUrl(url);
          if (!parsed) {
            console.error(chalk.red("❌ Invalid Figma URL"));
            process.exit(1);
          }
          
          console.log(chalk.cyan(`File ID: ${chalk.white(parsed.fileId)}`));
          console.log(chalk.cyan(`Node ID: ${chalk.white(parsed.nodeId || 'None')}`));
          console.log(chalk.cyan(`Base URL: ${chalk.white(parsed.baseUrl)}`));
          break;
          
        case 'examples':
          const fileId = url ? parseFigmaUrl(url)?.fileId : 'YOUR_FILE_ID';
          if (!fileId) {
            console.error(chalk.red("❌ Please provide a valid Figma URL to extract file ID"));
            process.exit(1);
          }
          
          const examples = generateBreakpointExamples(
            options.component, 
            options.local, 
            fileId
          );
          
          console.log(chalk.cyan("\n📋 Command Examples:"));
          console.log(chalk.white("\n1. Single URL (works for all breakpoints):"));
          console.log(chalk.gray(examples.singleUrl));
          
          console.log(chalk.white("\n2. Mobile + Desktop specific:"));
          console.log(chalk.gray(examples.mobileDesktop));
          
          console.log(chalk.white("\n3. All breakpoints:"));
          console.log(chalk.gray(examples.allBreakpoints));
          break;
          
        case 'validate':
          const urls: { [key: string]: string } = {};
          if (options.mobile) urls.mobile = options.mobile;
          if (options.tablet) urls.tablet = options.tablet;
          if (options.desktop) urls.desktop = options.desktop;
          if (options.wide) urls.wide = options.wide;
          
          if (Object.keys(urls).length === 0) {
            console.error(chalk.red("❌ Please provide at least one breakpoint URL to validate"));
            process.exit(1);
          }
          
          const validation = validateFigmaUrls(urls);
          
          if (validation.isValid) {
            console.log(chalk.green("✅ All Figma URLs are valid!"));
          } else {
            console.log(chalk.red("❌ Validation errors:"));
            validation.errors.forEach(error => console.log(chalk.red(`  ${error}`)));
          }
          
          if (validation.warnings.length > 0) {
            console.log(chalk.yellow("\n⚠️  Warnings:"));
            validation.warnings.forEach(warning => console.log(chalk.yellow(`  ${warning}`)));
          }
          break;
          
        default:
          console.error(chalk.red(`❌ Unknown action: ${action}`));
          console.log(chalk.cyan("Available actions: parse, examples, validate"));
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

  // DesignSystem command - generate design-system.md from tokens.json and Figma URL
  program
    .command("DesignSystem")
    .description("Generate a design-system.md file from tokens.json and Figma URL, or fetch tokens directly from Figma API")
    .option("-t, --tokens <path>", "Path to tokens.json file", "headapps/nextjs-content-sdk/tokens.json")
    .option("-f, --figma <url>", "Figma design system URL")
    .option("-o, --output <path>", "Output path for design-system.md", "./design-system.md")
    .option("-p, --project <n>", "Project name for the design system", "VXA")
    .option("-b, --brand <theme>", "Brand theme to use from tokens (e.g., 'Brand A', 'Brand B')", "Brand A")
    .option("--console", "Output to console instead of file")
    .option("--all-themes", "Generate separate design system files for all available themes (Brand A, Brand B, etc.)")
    .option("--figma-only", "Use Figma-only mode (fetch design tokens directly from Figma API)")
    .option("--figma-token <token>", "Figma personal access token (required for --figma-only mode)")
    .action(async (options) => {
      try {
        // Validate required parameters
        if (!options.figma) {
          console.error(chalk.red("❌ Figma URL is required. Use --figma <url>"));
          console.log(chalk.cyan("Example: vxa DesignSystem --figma 'https://www.figma.com/design/X17sXaB4iVZfB7I1Yj0KNX/VXA-Master-File-1.2'"));
          process.exit(1);
        }

        // Validate Figma-only mode requirements
        if (options.figmaOnly) {
          if (!options.figmaToken) {
            console.error(chalk.red("❌ Figma token is required when using --figma-only mode."));
            console.log(chalk.cyan("Use --figma-token <token> to provide your Figma personal access token."));
            console.log(chalk.gray("You can create a personal access token at: https://www.figma.com/developers/api"));
            process.exit(1);
          }
          console.log(chalk.bold("\n🎨 Generating Design System Documentation (Figma-only mode)"));
          console.log(chalk.cyan(`Figma URL: ${chalk.white(options.figma)}`));
          console.log(chalk.cyan(`Project Name: ${chalk.white(options.project)}`));
        } else {
          if (!fs.existsSync(options.tokens)) {
            console.error(chalk.red(`❌ Tokens file not found: ${options.tokens}`));
            console.log(chalk.cyan("Make sure the tokens.json file exists at the specified path."));
            console.log(chalk.gray("Or use --figma-only mode to fetch tokens directly from Figma."));
            process.exit(1);
          }
          console.log(chalk.bold("\n🎨 Generating Design System Documentation"));
          console.log(chalk.cyan(`Tokens File: ${chalk.white(options.tokens)}`));
          console.log(chalk.cyan(`Figma URL: ${chalk.white(options.figma)}`));
          console.log(chalk.cyan(`Project Name: ${chalk.white(options.project)}`));
        }
        
        if (options.allThemes) {
          console.log(chalk.cyan(`Mode: ${chalk.white('All Themes')}`));
        } else {
          console.log(chalk.cyan(`Brand Theme: ${chalk.white(options.brand)}`));
        }
        
        if (!options.console && !options.allThemes) {
          console.log(chalk.cyan(`Output File: ${chalk.white(options.output)}`));
        }

        // Generate design system
        const designSystemOptions: DesignSystemOptions = {
          tokensFilePath: options.figmaOnly ? undefined : options.tokens,
          figmaUrl: options.figma,
          outputPath: options.console ? undefined : options.output,
          projectName: options.project,
          brandTheme: options.brand,
          allThemes: options.allThemes,
          figmaOnly: options.figmaOnly,
          figmaToken: options.figmaToken
        };

        const result = await generateDesignSystem(designSystemOptions);

        if (options.console) {
          console.log(chalk.green("\n📋 Generated Design System Documentation:\n"));
          console.log(result);
        } else if (options.allThemes) {
          console.log(chalk.green(`\n✅ ${result}`));
          console.log(chalk.gray("\nYou can now use these files as references for your design tokens."));
        } else {
          console.log(chalk.green(`\n✅ Design system documentation generated successfully!`));
          console.log(chalk.cyan(`📁 Saved to: ${options.output}`));
          console.log(chalk.gray("\nYou can now use this file as a reference for your design tokens."));
        }

        // Show usage instructions
        console.log(chalk.yellow("\n💡 Usage Tips:"));
        console.log(chalk.white("• Use the generated CSS variables in your stylesheets"));
        console.log(chalk.white("• Reference the Tailwind classes in your components"));
        if (options.figmaOnly) {
          console.log(chalk.white("• Design tokens were fetched directly from Figma"));
          console.log(chalk.white("• Re-run with your Figma token to get the latest updates"));
        } else {
          console.log(chalk.white("• Update this file whenever you modify tokens.json"));
        }
        
        console.log(chalk.gray("\n📖 Command Examples:"));
        console.log(chalk.white("Standard mode: vxa DesignSystem --tokens <path> --figma <url>"));
        console.log(chalk.white("Figma-only mode: vxa DesignSystem --figma-only --figma <url> --figma-token <token>"));
        console.log(chalk.white("All themes: vxa DesignSystem --all-themes --figma <url>"));

      } catch (error) {
        console.error(chalk.red('\n❌ Error generating design system:'), (error as Error).message);
        console.log(chalk.yellow('\nCommon issues:'));
        if (options.figmaOnly) {
          console.log(chalk.white('• Check that your Figma token is valid and has access to the file'));
          console.log(chalk.white('• Verify the Figma URL is accessible and contains design variables'));
          console.log(chalk.white('• Ensure your Figma file has properly configured variables'));
        } else {
          console.log(chalk.white('• Check that the tokens.json file is valid JSON'));
          console.log(chalk.white('• Verify the Figma URL is accessible'));
          console.log(chalk.white('• Ensure the brand theme exists in your tokens'));
        }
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

  // Register Sitecore authoring commands (get, ensure, set-field, template:*, media:*, rendering:*)
  registerAuthoringCommands(program);

  // Register content migration commands (migration:export:*, migration:plan:*, migration:import:*)
  registerMigrationCommands(program);

  // Register design-system:state commands (init/read/set/next/check/hash)
  registerDesignSystemStateCommands(program);

  // Register design-system:run commands (start/event/finish)
  registerRunReportCommands(program);

  // Register Session E commands: audit:token-refs, figma:export-collection, fonts:detect
  registerAuditCommands(program);
  registerFigmaCommands(program);
  registerFontsCommands(program);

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
    
    if (error.code === 'commander.help' || error.code === 'commander.version') {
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
