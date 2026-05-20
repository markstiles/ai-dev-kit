/**
 * Migration CLI commands.
 *
 * All project-specific data is organized by site:
 *   migration/<site-slug>/
 *     export-definition.json            — site manifest (domain, locales)
 *     export-<contentType>-<source>.json — export definitions
 *     plan-<contentType>-<source>.json   — migration plans
 *     import-<contentType>-<source>.json — import definitions
 *     data/<locale>/<dataType>/          — exported content (html/, media/ — created on demand)
 */

import { Command } from 'commander';
import chalk from 'chalk';
import fs from 'fs';
import path from 'path';
import {
  createExportDefinition, loadExportDefinition, saveExportDefinition,
  listExportDefinitions, runExport, runScreenshots,
  setMigrationBaseDir, getMigrationBaseDir, getSiteDir,
  getExportFilename, loadSiteManifest, saveSiteManifest, listSites,
} from './export';
import {
  loadMigrationPlan, saveMigrationPlan, listMigrationPlans,
  analyzeExportForPlanning, getPlanFilename,
} from './plan';
import {
  loadImportDefinition, saveImportDefinition, listImportDefinitions,
  runImport, getImportFilename,
} from './import';
import { listConnectorTypes } from './connectors';
import { listEndpointPlugins } from './endpoints';
import { detectLocales } from './export/locale-detector';
import type { ExportSource, DataFormat, Locale, SiteManifest, LocaleStrategy, TransformGroup } from './types';

/** Derive a URL-safe slug from a domain name */
function domainToSlug(domain: string): string {
  return domain
    .replace(/^www\./, '')
    .replace(/\.[a-z]{2,}$/i, '')
    .replace(/\./g, '-')
    .replace(/[^a-z0-9-]/gi, '-')
    .toLowerCase();
}

export function registerMigrationCommands(program: Command): void {

  // Hook: if MIGRATION_DIR env var is set, use it as the base directory
  const envDir = process.env.MIGRATION_DIR;
  if (envDir) {
    setMigrationBaseDir(envDir);
  }

  // ── Site commands ───────────────────────────────────────────────────────

  program
    .command('migration:site:init')
    .description('Initialize a site folder for migration')
    .requiredOption('--domain <domain>', 'Site domain (e.g. www.driscolls.eu)')
    .option('--slug <slug>', 'URL-safe slug (defaults to derived from domain)')
    .option('--protocol <proto>', 'Protocol', 'https')
    .option('--locale-strategy <strategy>', 'How locales appear in URLs: path, subdomain, none', 'path')
    .option('--detect-locales', 'Auto-detect locales from the website')
    .option('--locale <locales...>', 'Manually specify available locale codes')
    .option('--dir <path>', 'Base migration directory', '.solution/migrations')
    .action(async (options) => {
      if (options.dir !== '.solution/migrations') setMigrationBaseDir(options.dir);

      const slug = options.slug || domainToSlug(options.domain);
      const siteDir = getSiteDir(slug);

      // Create site directory (data subfolders are created on demand during export)
      fs.mkdirSync(siteDir, { recursive: true });

      // Build available locales
      let availableLocales: SiteManifest['availableLocales'] = [];

      if (options.detectLocales) {
        const baseUrl = `${options.protocol}://${options.domain}`;
        console.log(chalk.cyan(`Detecting locales from ${baseUrl}...`));
        try {
          const detected = await detectLocales(baseUrl);
          availableLocales = detected.locales;
          console.log(chalk.green(`Detected ${detected.locales.length} locale(s): ${detected.locales.map((l) => l.code).join(', ')}`));
          if (detected.strategy !== 'none') {
            options.localeStrategy = detected.strategy;
            console.log(chalk.gray(`  Strategy: ${detected.strategy}`));
          }
        } catch (error) {
          console.warn(chalk.yellow(`Locale detection failed: ${(error as Error).message}`));
          console.log(chalk.gray('You can add locales manually later.'));
        }
      }

      if (options.locale) {
        for (const code of options.locale as string[]) {
          if (!availableLocales.find((l) => l.code === code)) {
            availableLocales.push({ code, detected: false });
          }
        }
      }

      // Default: at least one locale
      if (availableLocales.length === 0) {
        availableLocales.push({ code: 'en', detected: false });
      }

      const manifest: SiteManifest = {
        version: '1.0',
        slug,
        domain: options.domain,
        protocol: options.protocol,
        localeStrategy: options.localeStrategy as LocaleStrategy,
        availableLocales,
        exportLocales: availableLocales.map((l) => l.code),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      saveSiteManifest(manifest);
      console.log(chalk.green(`Site initialized: ${siteDir}/`));
      console.log(chalk.gray(`  Domain: ${manifest.domain}`));
      console.log(chalk.gray(`  Slug: ${manifest.slug}`));
      console.log(chalk.gray(`  Available locales: ${manifest.availableLocales.map((l) => l.code).join(', ')}`));
      console.log(chalk.gray(`  Export locales: ${manifest.exportLocales.join(', ')}`));
    });

  program
    .command('migration:site:list')
    .description('List all migration sites')
    .option('--dir <path>', 'Base migration directory', '.solution/migrations')
    .action((options) => {
      if (options.dir !== '.solution/migrations') setMigrationBaseDir(options.dir);

      const sites = listSites();
      if (sites.length === 0) {
        console.log(chalk.yellow('No migration sites found.'));
        return;
      }
      for (const slug of sites) {
        const manifest = loadSiteManifest(slug);
        const exportCount = listExportDefinitions(slug).length;
        const planCount = listMigrationPlans(slug).length;
        const importCount = listImportDefinitions(slug).length;
        console.log(`${chalk.cyan(manifest.domain)} (${slug})`);
        console.log(chalk.gray(`  Locales: ${manifest.availableLocales.map((l) => l.code).join(', ')} | Export: ${manifest.exportLocales.join(', ')}`));
        console.log(chalk.gray(`  Definitions: ${exportCount} export, ${planCount} plan, ${importCount} import`));
      }
    });

  program
    .command('migration:site:status')
    .description('Show detailed status of a migration site')
    .argument('<site>', 'Site slug')
    .option('--dir <path>', 'Base migration directory', '.solution/migrations')
    .action((site: string, options) => {
      if (options.dir !== '.solution/migrations') setMigrationBaseDir(options.dir);

      const manifest = loadSiteManifest(site);
      console.log(chalk.cyan(`\nSite: ${manifest.domain} (${manifest.slug})`));
      console.log(chalk.gray(`Protocol: ${manifest.protocol} | Strategy: ${manifest.localeStrategy}`));
      console.log(chalk.white(`\nAvailable Locales:`));
      for (const loc of manifest.availableLocales) {
        const prefix = loc.pathPrefix ? ` (${loc.pathPrefix})` : loc.subdomain ? ` (${loc.subdomain}.${manifest.domain})` : '';
        const exported = manifest.exportLocales.includes(loc.code) ? chalk.green(' [export]') : '';
        const detected = loc.detected ? chalk.gray(' [detected]') : '';
        console.log(`  ${loc.code}${prefix}${exported}${detected}${loc.name ? ` — ${loc.name}` : ''}`);
      }

      const exports = listExportDefinitions(site);
      if (exports.length) {
        console.log(chalk.white(`\nExports:`));
        for (const exp of exports) {
          console.log(`  ${chalk.cyan(exp.name)} [${exp.status}] — ${exp.contentType} via ${exp.source.connectorType}`);
        }
      }

      const plans = listMigrationPlans(site);
      if (plans.length) {
        console.log(chalk.white(`\nPlans:`));
        for (const plan of plans) {
          console.log(`  ${chalk.cyan(plan.name)} [${plan.status}] — ${plan.groups.length} group(s)`);
        }
      }

      const imports = listImportDefinitions(site);
      if (imports.length) {
        console.log(chalk.white(`\nImports:`));
        for (const imp of imports) {
          const ok = imp.log.filter((e) => e.status === 'success').length;
          const fail = imp.log.filter((e) => e.status === 'failed').length;
          console.log(`  ${chalk.cyan(imp.name)} [${imp.status}] — ${ok} ok, ${fail} failed`);
        }
      }
    });

  program
    .command('migration:site:detect-locales')
    .description('Auto-detect locales from a website and update the site manifest')
    .argument('<site>', 'Site slug')
    .option('--dir <path>', 'Base migration directory', '.solution/migrations')
    .action(async (site: string, options) => {
      if (options.dir !== '.solution/migrations') setMigrationBaseDir(options.dir);

      const manifest = loadSiteManifest(site);
      const baseUrl = `${manifest.protocol}://${manifest.domain}`;
      console.log(chalk.cyan(`Detecting locales from ${baseUrl}...`));

      const detected = await detectLocales(baseUrl);

      // Merge detected locales with existing
      for (const loc of detected.locales) {
        const existing = manifest.availableLocales.find((l) => l.code === loc.code);
        if (existing) {
          existing.detected = true;
          existing.pathPrefix = loc.pathPrefix || existing.pathPrefix;
          existing.subdomain = loc.subdomain || existing.subdomain;
          existing.name = loc.name || existing.name;
        } else {
          manifest.availableLocales.push(loc);
        }
      }

      if (detected.strategy !== 'none') {
        manifest.localeStrategy = detected.strategy;
      }

      saveSiteManifest(manifest);
      console.log(chalk.green(`Updated ${manifest.slug} with ${detected.locales.length} detected locale(s)`));
      for (const loc of manifest.availableLocales) {
        const inExport = manifest.exportLocales.includes(loc.code) ? chalk.green(' [export]') : '';
        console.log(chalk.gray(`  ${loc.code}${loc.pathPrefix ? ` (${loc.pathPrefix})` : ''}${inExport}`));
      }
    });

  program
    .command('migration:site:set-export-locales')
    .description('Set which locales to include in exports')
    .argument('<site>', 'Site slug')
    .argument('<locales...>', 'Locale codes to export')
    .option('--dir <path>', 'Base migration directory', '.solution/migrations')
    .action((site: string, locales: string[], options) => {
      if (options.dir !== '.solution/migrations') setMigrationBaseDir(options.dir);

      const manifest = loadSiteManifest(site);
      const available = manifest.availableLocales.map((l) => l.code);
      const invalid = locales.filter((l) => !available.includes(l));
      if (invalid.length) {
        console.error(chalk.red(`Unknown locales: ${invalid.join(', ')}. Available: ${available.join(', ')}`));
        process.exit(1);
      }

      manifest.exportLocales = locales;
      saveSiteManifest(manifest);
      console.log(chalk.green(`Export locales for ${site}: ${locales.join(', ')}`));
    });

  // ── Export commands ──────────────────────────────────────────────────────

  program
    .command('migration:export:init')
    .description('Create a new export definition for a site')
    .requiredOption('--site <slug>', 'Site slug')
    .requiredOption('--name <name>', 'Export name')
    .option('--source <type>', 'Source type for filename (e.g. website, api, database)', 'website')
    .option('--content-type <type>', 'Content type (e.g. pages, media, recipes)', 'pages')
    .option('--connector <type>', 'Source connector type', 'http')
    .option('--formats <formats...>', 'Data formats to capture', ['html', 'media'])
    .option('--dir <path>', 'Base migration directory', '.solution/migrations')
    .action((options) => {
      if (options.dir !== '.solution/migrations') setMigrationBaseDir(options.dir);

      const manifest = loadSiteManifest(options.site);

      const source: ExportSource = {
        connectorType: options.connector,
        name: options.source,
        config: {},
      };

      const def = createExportDefinition({
        name: options.name,
        source,
        contentType: options.contentType,
        formats: options.formats as DataFormat[],
        locales: manifest.exportLocales,
      });

      const filename = getExportFilename(options.contentType, options.source);
      const defPath = path.join(getSiteDir(options.site), filename);
      saveExportDefinition(def, defPath);
      console.log(chalk.green(`Export definition created: ${defPath}`));
      console.log(chalk.gray(`  Content type: ${options.contentType}`));
      console.log(chalk.gray(`  Source: ${options.source} (${options.connector})`));
      console.log(chalk.gray(`  Locales: ${manifest.exportLocales.join(', ')}`));
    });

  program
    .command('migration:export:screenshots')
    .description('Take screenshots for previously exported pages')
    .argument('<site>', 'Site slug')
    .argument('<file>', 'Export definition filename (e.g. export-pages-website.json)')
    .option('--dir <path>', 'Base migration directory', '.solution/migrations')
    .action(async (site: string, file: string, options) => {
      if (options.dir !== '.solution/migrations') setMigrationBaseDir(options.dir);

      const defPath = path.join(getSiteDir(site), file);
      if (!fs.existsSync(defPath)) {
        console.error(chalk.red(`Definition not found: ${defPath}`));
        process.exit(1);
      }

      const manifest = loadSiteManifest(site);
      const def = loadExportDefinition(defPath);
      console.log(chalk.cyan(`Running screenshot capture for: ${def.name}`));
      const { runScreenshots } = await import('./export/manager');
      await runScreenshots(def, defPath, manifest);
      console.log(chalk.green(`Screenshots completed for: ${def.name}`));
    });

  program
    .command('migration:export:run')
    .description('Execute an export')
    .argument('<site>', 'Site slug')
    .argument('<file>', 'Export definition filename (e.g. export-pages-website.json)')
    .option('--force', 'Delete existing data and re-export from scratch')
    .option('--dir <path>', 'Base migration directory', '.solution/migrations')
    .action(async (site: string, file: string, options) => {
      if (options.dir !== '.solution/migrations') setMigrationBaseDir(options.dir);

      const defPath = path.join(getSiteDir(site), file);
      if (!fs.existsSync(defPath)) {
        console.error(chalk.red(`Definition not found: ${defPath}`));
        process.exit(1);
      }

      const manifest = loadSiteManifest(site);
      const def = loadExportDefinition(defPath);
      console.log(chalk.cyan(`Running export: ${def.name}${options.force ? ' (force — re-downloading all data)' : ''}`));
      await runExport(def, defPath, manifest, { force: !!options.force });
      console.log(chalk.green(`Export ${def.status}: ${def.name}`));
    });

  program
    .command('migration:export:list')
    .description('List export definitions for a site')
    .argument('<site>', 'Site slug')
    .option('--dir <path>', 'Base migration directory', '.solution/migrations')
    .action((site: string, options) => {
      if (options.dir !== '.solution/migrations') setMigrationBaseDir(options.dir);

      const defs = listExportDefinitions(site);
      if (defs.length === 0) {
        console.log(chalk.yellow('No export definitions found.'));
        return;
      }
      for (const def of defs) {
        const localeCount = Object.keys(def.localeStatus).length;
        console.log(`${chalk.cyan(def.name)} [${def.status}] — ${def.contentType} (${localeCount} locale(s))`);
        console.log(chalk.gray(`  Source: ${def.source.name} (${def.source.connectorType})`));
      }
    });

  program
    .command('migration:export:status')
    .description('Show detailed status of an export')
    .argument('<site>', 'Site slug')
    .argument('<file>', 'Export definition filename')
    .option('--dir <path>', 'Base migration directory', '.solution/migrations')
    .action((site: string, file: string, options) => {
      if (options.dir !== '.solution/migrations') setMigrationBaseDir(options.dir);

      const def = loadExportDefinition(path.join(getSiteDir(site), file));
      console.log(chalk.cyan(`Export: ${def.name} [${def.status}]`));
      console.log(chalk.gray(`  Content type: ${def.contentType} | Formats: ${def.formats.join(', ')}`));
      for (const [locale, status] of Object.entries(def.localeStatus)) {
        const summary = status.summary;
        const stats = summary
          ? `Pages: ${summary.pageCount}, Media: ${summary.mediaCount}, Screenshots: ${summary.screenshotCount}, Errors: ${summary.errors.length}`
          : 'No data yet';
        console.log(`  ${chalk.white(locale)} [${status.status}] — ${stats}`);
      }
    });

  // ── Plan commands ────────────────────────────────────────────────────────

  program
    .command('migration:plan:analyze')
    .description('Analyze exported data for a site to inform planning')
    .argument('<site>', 'Site slug')
    .option('--dir <path>', 'Base migration directory', '.solution/migrations')
    .action((site: string, options) => {
      if (options.dir !== '.solution/migrations') setMigrationBaseDir(options.dir);

      const siteDir = getSiteDir(site);
      const analysis = analyzeExportForPlanning(siteDir);
      console.log(chalk.cyan(`Export Analysis for ${site}:`));
      console.log(`  HTML files:       ${analysis.htmlFiles.length}`);
      console.log(`  Media files:      ${analysis.mediaFiles.length}`);
      console.log(`  Screenshots:      ${analysis.screenshotFiles.length}`);
      console.log(`  JSON files:       ${analysis.jsonFiles.length}`);
      console.log(`  CSV files:        ${analysis.csvFiles.length}`);
      console.log(`  Other files:      ${analysis.otherFiles.length}`);

      const outputPath = path.join(siteDir, 'analysis.json');
      fs.mkdirSync(siteDir, { recursive: true });
      fs.writeFileSync(outputPath, JSON.stringify(analysis, null, 2), 'utf-8');
      console.log(chalk.green(`\nFull analysis written to: ${outputPath}`));
    });

  program
    .command('migration:plan:list')
    .description('List migration plans for a site')
    .argument('<site>', 'Site slug')
    .option('--dir <path>', 'Base migration directory', '.solution/migrations')
    .action((site: string, options) => {
      if (options.dir !== '.solution/migrations') setMigrationBaseDir(options.dir);

      const plans = listMigrationPlans(site);
      if (plans.length === 0) {
        console.log(chalk.yellow('No migration plans found.'));
        return;
      }
      for (const plan of plans) {
        console.log(`${chalk.cyan(plan.name)} [${plan.status}] — ${plan.groups.length} group(s)`);
        console.log(chalk.gray(`  Target: ${plan.target.name}`));
      }
    });

  program
    .command('migration:plan:status')
    .description('Show detailed status of a migration plan')
    .argument('<site>', 'Site slug')
    .argument('<file>', 'Plan filename (e.g. plan-pages-website.json)')
    .option('--dir <path>', 'Base migration directory', '.solution/migrations')
    .action((site: string, file: string, options) => {
      if (options.dir !== '.solution/migrations') setMigrationBaseDir(options.dir);

      const plan = loadMigrationPlan(path.join(getSiteDir(site), file));
      console.log(chalk.cyan(`Plan: ${plan.name} [${plan.status}]`));
      console.log(chalk.gray(`  Export ref: ${plan.exportRef.path}`));
      console.log(chalk.gray(`  Target: ${plan.target.name} (${plan.target.endpointPlugin})`));
      console.log(chalk.white(`\n  Groups:`));
      for (const group of plan.groups) {
        const deps = group.dependsOn?.length ? ` (depends: ${group.dependsOn.join(', ')})` : '';
        console.log(`    ${group.order}. ${chalk.white(group.name)} [${group.status}] — ${group.contentType}${deps}`);
        console.log(chalk.gray(`       Pattern: ${group.sourcePattern} | Rules: ${group.transforms.length}`));
      }
    });

  program
    .command('migration:plan:graph')
    .description('Topologically order plan groups by dependsOn and verify the graph has no cycles')
    .argument('<site>', 'Site slug')
    .argument('<file>', 'Plan filename')
    .option('--write', 'Write the topologically-sorted order back to the plan file')
    .option('--mermaid', 'Print a Mermaid graph definition of the dependency graph')
    .option('--dir <path>', 'Base migration directory', '.solution/migrations')
    .action((site: string, file: string, options) => {
      if (options.dir !== '.solution/migrations') setMigrationBaseDir(options.dir);

      const planPath = path.join(getSiteDir(site), file);
      const plan = loadMigrationPlan(planPath);

      const sorted = topologicalSort(plan.groups);
      if (!sorted) {
        console.error(chalk.red('Cycle detected in plan group dependencies. Aborting.'));
        process.exit(1);
      }

      console.log(chalk.cyan(`Topological order for "${plan.name}":`));
      sorted.forEach((g, i) => {
        const deps = g.dependsOn?.length ? ` (depends: ${g.dependsOn.join(', ')})` : '';
        console.log(`  ${i + 1}. ${chalk.white(g.name)} [${g.id}] — ${g.contentType}${deps}`);
      });

      if (options.mermaid) {
        console.log(chalk.gray('\nMermaid:'));
        console.log('graph TD');
        for (const g of sorted) {
          for (const d of g.dependsOn ?? []) {
            console.log(`  ${d} --> ${g.id}`);
          }
        }
      }

      if (options.write) {
        sorted.forEach((g, i) => { g.order = i + 1; });
        plan.groups = sorted;
        saveMigrationPlan(plan, planPath);
        console.log(chalk.green(`\nPlan updated with topological order: ${planPath}`));
      }
    });

  // ── Import commands ──────────────────────────────────────────────────────

  program
    .command('migration:import:run')
    .description('Execute an import')
    .argument('<site>', 'Site slug')
    .argument('<file>', 'Import definition filename (e.g. import-pages-website.json)')
    .option('--dry-run', 'Resolve transforms and report what would happen, without writing to the target')
    .option('--limit-per-group <n>', 'Process at most N source files per transform group', parseIntOrUndef)
    .option('--total-limit <n>', 'Process at most N total source files across the entire run', parseIntOrUndef)
    .option('--pages <slugs>', 'Comma-separated substrings — only source files whose path contains one will run')
    .option('--dir <path>', 'Base migration directory', '.solution/migrations')
    .action(async (site: string, file: string, options) => {
      if (options.dir !== '.solution/migrations') setMigrationBaseDir(options.dir);

      const defPath = path.join(getSiteDir(site), file);
      if (!fs.existsSync(defPath)) {
        console.error(chalk.red(`Definition not found: ${defPath}`));
        process.exit(1);
      }

      const def = loadImportDefinition(defPath);

      // Apply CLI overrides onto the definition (these are run-scoped).
      if (options.dryRun) def.dryRun = true;
      const limit = { ...(def.limit ?? {}) };
      if (options.limitPerGroup !== undefined) limit.perGroup = options.limitPerGroup;
      if (options.totalLimit !== undefined) limit.total = options.totalLimit;
      if (options.pages) limit.pageSlugs = String(options.pages).split(',').map((s: string) => s.trim()).filter(Boolean);
      if (Object.keys(limit).length) def.limit = limit;

      const tag = def.dryRun ? chalk.yellow(' (dry-run)') : '';
      console.log(chalk.cyan(`Running import: ${def.name}${tag}`));
      await runImport(def, defPath);
      console.log(chalk.green(`Import ${def.status}: ${def.name}`));
    });

  program
    .command('migration:import:list')
    .description('List import definitions for a site')
    .argument('<site>', 'Site slug')
    .option('--dir <path>', 'Base migration directory', '.solution/migrations')
    .action((site: string, options) => {
      if (options.dir !== '.solution/migrations') setMigrationBaseDir(options.dir);

      const defs = listImportDefinitions(site);
      if (defs.length === 0) {
        console.log(chalk.yellow('No import definitions found.'));
        return;
      }
      for (const def of defs) {
        const successCount = def.log.filter((e) => e.status === 'success').length;
        const failCount = def.log.filter((e) => e.status === 'failed').length;
        console.log(`${chalk.cyan(def.name)} [${def.status}] — ${successCount} ok, ${failCount} failed`);
        console.log(chalk.gray(`  Plan: ${def.planRef.path}`));
      }
    });

  program
    .command('migration:import:status')
    .description('Show detailed status of an import')
    .argument('<site>', 'Site slug')
    .argument('<file>', 'Import definition filename')
    .option('--dir <path>', 'Base migration directory', '.solution/migrations')
    .action((site: string, file: string, options) => {
      if (options.dir !== '.solution/migrations') setMigrationBaseDir(options.dir);

      const def = loadImportDefinition(path.join(getSiteDir(site), file));
      console.log(chalk.cyan(`Import: ${def.name} [${def.status}]`));
      console.log(chalk.gray(`  Plan ref: ${def.planRef.path}`));
      if (def.groupFilter?.length) {
        console.log(chalk.gray(`  Group filter: ${def.groupFilter.join(', ')}`));
      }
      if (def.localeFilter?.length) {
        console.log(chalk.gray(`  Locale filter: ${def.localeFilter.join(', ')}`));
      }

      if (def.log.length) {
        console.log(chalk.white(`\n  Log (${def.log.length} entries):`));
        for (const entry of def.log.slice(-20)) {
          const icon = entry.status === 'success' ? '✓' : entry.status === 'failed' ? '✗' : '–';
          const color = entry.status === 'success' ? chalk.green : entry.status === 'failed' ? chalk.red : chalk.yellow;
          console.log(color(`    ${icon} [${entry.groupId}] ${entry.action}: ${entry.message || ''}`));
        }
      }
    });

  // ── Info commands ─────────────────────────────────────────────────────────

  program
    .command('migration:connectors')
    .description('List available connector types')
    .action(() => {
      const types = listConnectorTypes();
      console.log(chalk.cyan('Available connectors:'));
      for (const t of types) {
        console.log(`  • ${t}`);
      }
    });

  program
    .command('migration:endpoints')
    .description('List available endpoint plugins')
    .action(() => {
      const plugins = listEndpointPlugins();
      console.log(chalk.cyan('Available endpoint plugins:'));
      for (const p of plugins) {
        console.log(`  • ${p}`);
      }
    });
}

/** Parse a string to int, returning undefined if it isn't a finite number. */
function parseIntOrUndef(value: string): number | undefined {
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * Topologically sort transform groups by `dependsOn`. Returns null if a cycle
 * is detected. Groups with the same dependency depth keep their relative
 * `order` value as a tie-break.
 */
function topologicalSort(groups: TransformGroup[]): TransformGroup[] | null {
  const byId = new Map(groups.map((g) => [g.id, g]));
  const indegree = new Map<string, number>();
  for (const g of groups) indegree.set(g.id, 0);
  for (const g of groups) {
    for (const dep of g.dependsOn ?? []) {
      if (byId.has(dep)) indegree.set(g.id, (indegree.get(g.id) ?? 0) + 1);
    }
  }

  const ready = groups
    .filter((g) => (indegree.get(g.id) ?? 0) === 0)
    .sort((a, b) => a.order - b.order);
  const out: TransformGroup[] = [];

  while (ready.length) {
    const next = ready.shift()!;
    out.push(next);
    for (const g of groups) {
      if (g.dependsOn?.includes(next.id)) {
        indegree.set(g.id, (indegree.get(g.id) ?? 0) - 1);
        if ((indegree.get(g.id) ?? 0) === 0) {
          ready.push(g);
          ready.sort((a, b) => a.order - b.order);
        }
      }
    }
  }

  return out.length === groups.length ? out : null;
}
