/**
 * Import manager — orchestrates the import phase.
 *
 * Loads a migration plan + export data, applies transforms,
 * and pushes results to the target system via its endpoint plugin.
 *
 * Import files live in the site folder as `import-<contentType>-<source>.json`.
 */

import fs from 'fs';
import path from 'path';
import chalk from 'chalk';
import type { ImportDefinition, ImportLogEntry, TransformGroup } from '../types';
import { loadMigrationPlan } from '../plan/manager';
import type { EndpointPlugin } from '../endpoints/types';
import { getEndpointPlugin } from '../endpoints/registry';
import { getSiteDir } from '../export/manager';

// ─── File Naming Convention ──────────────────────────────────────────────────

/** Slugify a value for use in filenames */
function slugify(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/** Build the filename for an import: import-<contentType>-<source>.json */
export function getImportFilename(contentType: string, sourceName: string): string {
  return `import-${slugify(contentType)}-${slugify(sourceName)}.json`;
}

/** Build the full path to an import within a site folder */
export function getImportPath(siteSlug: string, contentType: string, sourceName: string): string {
  return path.join(getSiteDir(siteSlug), getImportFilename(contentType, sourceName));
}

// ─── Definition I/O ──────────────────────────────────────────────────────────

export function loadImportDefinition(filePath: string): ImportDefinition {
  const raw = fs.readFileSync(filePath, 'utf-8');
  return JSON.parse(raw) as ImportDefinition;
}

export function saveImportDefinition(def: ImportDefinition, filePath: string): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  def.updatedAt = new Date().toISOString();
  fs.writeFileSync(filePath, JSON.stringify(def, null, 2), 'utf-8');
}

/** List all import definitions for a site */
export function listImportDefinitions(siteSlug: string): ImportDefinition[] {
  const siteDir = getSiteDir(siteSlug);
  if (!fs.existsSync(siteDir)) return [];
  return fs.readdirSync(siteDir)
    .filter((f) => f.startsWith('import-') && f.endsWith('.json'))
    .map((f) => loadImportDefinition(path.join(siteDir, f)));
}

// ─── Import Execution ────────────────────────────────────────────────────────

/** Run an import based on its definition */
export async function runImport(def: ImportDefinition, defPath: string): Promise<void> {
  def.status = 'in-progress';
  def.log = [];
  saveImportDefinition(def, defPath);

  // The site's locale directories are siblings to the import definition
  const siteDir = path.dirname(defPath);
  const dataDir = siteDir;

  // Load the plan (path is relative to the site folder)
  const planPath = path.resolve(siteDir, def.planRef.path);
  const plan = loadMigrationPlan(planPath);

  // Resolve target
  const target = def.targetOverride || plan.target;

  // Load the endpoint plugin
  const plugin = getEndpointPlugin(target.endpointPlugin);
  if (!plugin) {
    throw new Error(`Endpoint plugin "${target.endpointPlugin}" not found`);
  }

  // Initialize plugin (skip live connection check on dry-run when supported)
  await plugin.initialize({ ...target.config, __dryRun: !!def.dryRun });

  // Dry-run report accumulator
  const dryRunReport: DryRunReport | null = def.dryRun
    ? { startedAt: new Date().toISOString(), site: path.basename(siteDir), groups: [] }
    : null;

  // Total-file limiter shared across groups
  const totalLimit = def.limit?.total;
  let totalProcessed = 0;

  try {
    // Filter groups
    const groups = plan.groups
      .filter((g) => !def.groupFilter?.length || def.groupFilter.includes(g.id))
      .sort((a, b) => a.order - b.order);

    // Check dependencies are met
    const completedGroups = new Set<string>();

    for (const group of groups) {
      if (totalLimit !== undefined && totalProcessed >= totalLimit) {
        console.log(chalk.yellow(`Total limit (${totalLimit}) reached — stopping.`));
        break;
      }

      // Check dependencies
      if (group.dependsOn?.length) {
        const unmet = group.dependsOn.filter((dep) => !completedGroups.has(dep));
        if (unmet.length) {
          const entry: ImportLogEntry = {
            timestamp: new Date().toISOString(),
            groupId: group.id,
            action: 'skip',
            status: 'skipped',
            message: `Unmet dependencies: ${unmet.join(', ')}`,
          };
          def.log.push(entry);
          console.log(chalk.yellow(`Skipping group "${group.name}" — unmet dependencies: ${unmet.join(', ')}`));
          continue;
        }
      }

      // Filter by locale
      const localeGroup = { ...group };
      if (def.localeFilter?.length && group.localeFilter) {
        localeGroup.localeFilter = group.localeFilter.filter((l) =>
          def.localeFilter!.includes(l)
        );
      }

      const dryTag = def.dryRun ? chalk.yellow(' [dry-run]') : '';
      console.log(chalk.cyan(`Executing group: ${group.name} (${group.contentType})${dryTag}`));

      const groupReport: DryRunGroupReport | null = dryRunReport
        ? { groupId: group.id, name: group.name, operations: [] }
        : null;

      try {
        const remaining = totalLimit !== undefined ? totalLimit - totalProcessed : undefined;
        const groupProcessed = await executeGroup(plugin, localeGroup, dataDir, def, groupReport, remaining);
        totalProcessed += groupProcessed;
        completedGroups.add(group.id);
        group.status = 'completed';
      } catch (error) {
        group.status = 'failed';
        const entry: ImportLogEntry = {
          timestamp: new Date().toISOString(),
          groupId: group.id,
          action: 'execute',
          status: 'failed',
          message: (error as Error).message,
        };
        def.log.push(entry);
        console.error(chalk.red(`Group "${group.name}" failed: ${(error as Error).message}`));
      }

      if (dryRunReport && groupReport) dryRunReport.groups.push(groupReport);
      saveImportDefinition(def, defPath);
    }

    const allSuccess = def.log.every((e) => e.status !== 'failed');
    def.status = allSuccess ? 'completed' : 'partial';
  } catch (error) {
    def.status = 'failed';
    console.error(chalk.red(`Import failed: ${(error as Error).message}`));
  } finally {
    await plugin.dispose();

    // Write dry-run report
    if (dryRunReport) {
      const dir = path.join(siteDir, 'dry-runs');
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const reportPath = path.join(dir, `dry-run-${stamp}.json`);
      dryRunReport.finishedAt = new Date().toISOString();
      fs.writeFileSync(reportPath, JSON.stringify(dryRunReport, null, 2), 'utf-8');
      def.lastDryRunReport = path.relative(siteDir, reportPath).replace(/\\/g, '/');
      console.log(chalk.cyan(`Dry-run report: ${reportPath}`));
    }

    saveImportDefinition(def, defPath);
  }
}

/** Execute a single transform group */
async function executeGroup(
  plugin: EndpointPlugin,
  group: TransformGroup,
  exportOutputDir: string,
  importDef: ImportDefinition,
  dryRunGroup: DryRunGroupReport | null,
  remainingTotal: number | undefined
): Promise<number> {
  // Find source files matching the pattern
  let sourceFiles = findSourceFiles(exportOutputDir, group.sourcePattern);

  // Apply locale filter (path-based)
  if (group.localeFilter?.length) {
    sourceFiles = sourceFiles.filter((f) => {
      const rel = path.relative(exportOutputDir, f).replace(/\\/g, '/');
      const top = rel.split('/')[0];
      return group.localeFilter!.includes(top);
    });
  }

  // Apply page-slug filter from limit (substring match against the rel path)
  const slugs = importDef.limit?.pageSlugs;
  if (slugs?.length) {
    sourceFiles = sourceFiles.filter((f) => {
      const rel = path.relative(exportOutputDir, f).replace(/\\/g, '/');
      return slugs.some((s) => rel.includes(s));
    });
  }

  // Apply per-group + remaining-total caps
  const perGroup = importDef.limit?.perGroup;
  if (perGroup !== undefined) sourceFiles = sourceFiles.slice(0, perGroup);
  if (remainingTotal !== undefined) sourceFiles = sourceFiles.slice(0, remainingTotal);

  console.log(chalk.gray(`  Found ${sourceFiles.length} source files matching "${group.sourcePattern}"`));

  let processed = 0;
  for (const sourceFile of sourceFiles) {
    const rel = path.relative(exportOutputDir, sourceFile).replace(/\\/g, '/');
    const locale = rel.split('/')[0];

    for (const rule of group.transforms) {
      try {
        const sourceData = fs.readFileSync(sourceFile, 'utf-8');

        const result = await plugin.transform(sourceData, rule, {
          sourceFile,
          group,
          exportOutputDir,
          dryRun: !!importDef.dryRun,
          locale,
        });

        const entry: ImportLogEntry = {
          timestamp: new Date().toISOString(),
          groupId: group.id,
          ruleId: rule.id,
          action: rule.transformType,
          sourcePath: sourceFile,
          targetPath: result.targetPath,
          status: result.success ? 'success' : 'failed',
          message: result.message,
        };
        importDef.log.push(entry);

        if (dryRunGroup) {
          dryRunGroup.operations.push({
            sourcePath: rel,
            ruleId: rule.id,
            transformType: rule.transformType,
            targetPath: result.targetPath,
            verdict: result.verdict,
            payload: result.payload,
            message: result.message,
            success: result.success,
          });
        }

        const prefix = importDef.dryRun ? chalk.yellow('    [dry] ') : '    ';
        if (result.success) {
          const verdict = result.verdict ? chalk.gray(` (${result.verdict})`) : '';
          console.log(prefix + chalk.green(`✓ ${rule.description}`) + verdict);
        } else {
          console.log(prefix + chalk.red(`✗ ${rule.description}: ${result.message}`));
        }
      } catch (error) {
        const entry: ImportLogEntry = {
          timestamp: new Date().toISOString(),
          groupId: group.id,
          ruleId: rule.id,
          action: rule.transformType,
          sourcePath: sourceFile,
          status: 'failed',
          message: (error as Error).message,
        };
        importDef.log.push(entry);
      }
    }
    processed++;
  }
  return processed;
}

// ─── Dry-run report types ────────────────────────────────────────────────────

interface DryRunReport {
  startedAt: string;
  finishedAt?: string;
  site: string;
  groups: DryRunGroupReport[];
}

interface DryRunGroupReport {
  groupId: string;
  name: string;
  operations: DryRunOperation[];
}

interface DryRunOperation {
  sourcePath: string;
  ruleId: string;
  transformType: string;
  targetPath?: string;
  verdict?: 'create' | 'update' | 'skip';
  payload?: Record<string, unknown>;
  message?: string;
  success: boolean;
}

/** Find files in a directory matching a glob-like pattern */
function findSourceFiles(baseDir: string, pattern: string): string[] {
  const files: string[] = [];
  const fullBase = path.resolve(baseDir);

  if (!fs.existsSync(fullBase)) return files;

  function walk(dir: string): void {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else {
        const rel = path.relative(fullBase, fullPath).replace(/\\/g, '/');
        if (matchSimpleGlob(rel, pattern)) {
          files.push(fullPath);
        }
      }
    }
  }

  walk(fullBase);
  return files;
}

/** Simple glob matching: supports * and ** */
function matchSimpleGlob(filePath: string, pattern: string): boolean {
  const regex = pattern
    .replace(/\./g, '\\.')
    .replace(/\*\*/g, '@@GLOBSTAR@@')
    .replace(/\*/g, '[^/]*')
    .replace(/@@GLOBSTAR@@/g, '.*');
  return new RegExp(`^${regex}$`).test(filePath);
}
