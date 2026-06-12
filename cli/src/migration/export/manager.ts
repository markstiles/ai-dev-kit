/**
 * Export manager — orchestrates the export phase.
 *
 * Reads/writes export definition files within a site folder.
 * Each export definition is stored as `export-<contentType>-<source>.json`
 * at the root of the site folder.
 *
 * The site folder structure:
 *   migration/<site-slug>/
 *     export-definition.json
 *     export-<contentType>-<source>.json
 *     data/locales/<locale>/<dataType>/   (created on demand: html/, media/)
 */

import fs from 'fs';
import path from 'path';
import chalk from 'chalk';
import type { ExportDefinition, SiteManifest, Locale } from '../types';
import { crawlSite, type CrawlConfig } from './site-crawler';

interface AnalyzerRules {
  ignorePaths?: string[];
}

function loadAnalyzerIgnorePaths(siteDir: string): string[] {
  const analyzerRulesPath = path.join(siteDir, 'kontent-ai-analyzer-rules.json');
  if (!fs.existsSync(analyzerRulesPath)) return [];

  try {
    const raw = fs.readFileSync(analyzerRulesPath, 'utf-8');
    const rules = JSON.parse(raw) as AnalyzerRules;
    return Array.isArray(rules.ignorePaths) ? rules.ignorePaths.filter((value): value is string => typeof value === 'string') : [];
  } catch {
    return [];
  }
}

// ─── Site Directory Context ──────────────────────────────────────────────────

/** Filename for the site manifest within a site folder */
export const SITE_MANIFEST_FILENAME = 'export-definition.json';

/** Base migration directory (project-level). Defaults to `migration/`. */
let migrationBaseDir = '.solution/migrations';

/** Set the base migration directory (contains site folders) */
export function setMigrationBaseDir(dir: string): void {
  migrationBaseDir = dir;
}

/** Get the current base migration directory */
export function getMigrationBaseDir(): string {
  return migrationBaseDir;
}

/** Get the path to a site folder */
export function getSiteDir(siteSlug: string): string {
  return path.join(migrationBaseDir, siteSlug);
}

// ─── File Naming Convention ──────────────────────────────────────────────────

/** Slugify a value for use in filenames */
function slugify(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/** Build the filename for an export definition: export-<contentType>-<source>.json */
export function getExportFilename(contentType: string, sourceName: string): string {
  return `export-${slugify(contentType)}-${slugify(sourceName)}.json`;
}

/** Build the full path to an export definition within a site folder */
export function getExportPath(siteSlug: string, contentType: string, sourceName: string): string {
  return path.join(getSiteDir(siteSlug), getExportFilename(contentType, sourceName));
}

// ─── Site Manifest I/O ───────────────────────────────────────────────────────

/** Load a site manifest from its folder */
export function loadSiteManifest(siteSlug: string): SiteManifest {
  const manifestPath = path.join(getSiteDir(siteSlug), SITE_MANIFEST_FILENAME);
  const raw = fs.readFileSync(manifestPath, 'utf-8');
  return JSON.parse(raw) as SiteManifest;
}

/** Save a site manifest to its folder */
export function saveSiteManifest(manifest: SiteManifest): void {
  const siteDir = getSiteDir(manifest.slug);
  if (!fs.existsSync(siteDir)) fs.mkdirSync(siteDir, { recursive: true });
  manifest.updatedAt = new Date().toISOString();
  fs.writeFileSync(path.join(siteDir, SITE_MANIFEST_FILENAME), JSON.stringify(manifest, null, 2), 'utf-8');
}

/** List all site slugs in the migration directory */
export function listSites(): string[] {
  if (!fs.existsSync(migrationBaseDir)) return [];
  return fs.readdirSync(migrationBaseDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(migrationBaseDir, d.name, SITE_MANIFEST_FILENAME)))
    .map((d) => d.name);
}

// ─── Export Definition I/O ───────────────────────────────────────────────────

/** Load an export definition from disk */
export function loadExportDefinition(filePath: string): ExportDefinition {
  const raw = fs.readFileSync(filePath, 'utf-8');
  return JSON.parse(raw) as ExportDefinition;
}

/** Save an export definition to disk */
export function saveExportDefinition(def: ExportDefinition, filePath: string): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  def.updatedAt = new Date().toISOString();
  fs.writeFileSync(filePath, JSON.stringify(def, null, 2), 'utf-8');
}

/** List all export definitions for a site */
export function listExportDefinitions(siteSlug: string): ExportDefinition[] {
  const siteDir = getSiteDir(siteSlug);
  if (!fs.existsSync(siteDir)) return [];
  return fs.readdirSync(siteDir)
    .filter((f) => f.startsWith('export-') && f.endsWith('.json'))
    .map((f) => loadExportDefinition(path.join(siteDir, f)));
}

import { createConnector } from '../connectors';

// ─── Export Execution ────────────────────────────────────────────────────────

export interface RunExportOptions {
  /** When true, delete existing data and re-export from scratch */
  force?: boolean;
}

/** Run an export based on its definition, using the site manifest for locale/domain config */
export async function runExport(def: ExportDefinition, defPath: string, manifest: SiteManifest, options?: RunExportOptions): Promise<void> {
  def.status = 'in-progress';
  saveExportDefinition(def, defPath);

  const siteDir = path.dirname(defPath);
  const baseUrl = `${manifest.protocol}://${manifest.domain}`;
  const ignorePathPatterns = loadAnalyzerIgnorePaths(siteDir);

  // Initialize the connector
  const connector = createConnector(def.source.connectorType, def.source.config as unknown as import('../connectors/types').ConnectorConfig);

  try {
    // Process each export locale
    for (const localeCode of manifest.exportLocales) {
      const localeInfo = manifest.availableLocales.find((l) => l.code === localeCode);
      if (!localeInfo) {
        console.warn(chalk.yellow(`Locale ${localeCode} not found in site manifest, skipping`));
        continue;
      }

      // Initialize status if missing
      if (!def.localeStatus[localeCode]) {
        def.localeStatus[localeCode] = { status: 'pending' };
      }
      def.localeStatus[localeCode].status = 'in-progress';
      saveExportDefinition(def, defPath);

      const outputDir = path.join(siteDir, 'locales', localeCode);
      const pathPrefix = localeInfo.pathPrefix || '';

      console.log(chalk.cyan(`Exporting ${baseUrl}${pathPrefix} [${localeCode}] → ${outputDir}`));

      try {
        if (def.formats.includes('html')) {
          const crawlConfig: CrawlConfig = {
            domain: baseUrl,
            pathPrefix,
            includePathPatterns: Array.isArray(def.source.config.includePathPatterns)
              ? def.source.config.includePathPatterns as string[]
              : typeof def.source.config.scopePath === 'string' && def.source.config.scopePath.trim()
                ? [
                    def.source.config.scopePath as string,
                    `${String(def.source.config.scopePath).replace(/\/$/, '')}/*`,
                  ]
                : [],
            seedPaths: Array.isArray(def.source.config.seedPaths)
              ? def.source.config.seedPaths as string[]
              : typeof def.source.config.scopePath === 'string' && def.source.config.scopePath.trim()
                ? [def.source.config.scopePath as string]
                : [],
            ignorePathPatterns,
            outputDir,
            downloadMedia: def.formats.includes('media'),
            concurrency: (def.source.config.concurrency as number) || 3,
            timeout: (def.source.config.timeout as number) || 30000,
            force: options?.force,
            fetchFn: async (url, _timeout) => {
              // Cast connector to FetchConnector since we know browser/http have fetch
              const fetcher = connector as import('../connectors/types').FetchConnector;
              if (typeof fetcher.fetch !== 'function') {
                 throw new Error(`Connector ${def.source.connectorType} does not support fetch()`);
              }
              const res = await fetcher.fetch(url, { timeout: _timeout, waitUntil: 'domcontentloaded' });
              if (!res.success) {
                console.log(`Fetch error from connector: ${res.error || 'Unknown error'}`);
              }
              return res.success ? (res.data as string) : null;
            },
            onProgress: (progress) => {
              process.stdout.write(
                `\r  [${progress.phase}] ${progress.processedLinks}/${progress.totalLinks} - ${progress.currentUrl.substring(0, 60)}`
              );
            },
          };

          const result = await crawlSite(crawlConfig);
          def.localeStatus[localeCode].summary = result.summary;
          console.log(''); // Newline after progress
          console.log(chalk.green(`  Pages: ${result.summary.pageCount}, Media: ${result.summary.mediaCount}, Redirects: ${result.summary.redirectCount}`));
          if (result.summary.errors.length) {
            console.log(chalk.yellow(`  Errors: ${result.summary.errors.length}`));
          }
        }

        def.localeStatus[localeCode].status = 'completed';
      } catch (error) {
        def.localeStatus[localeCode].status = 'failed';
        def.localeStatus[localeCode].summary = {
          pageCount: 0,
          mediaCount: 0,
          screenshotCount: 0,
          redirectCount: 0,
          errors: [(error as Error).message],
        };
      }

      saveExportDefinition(def, defPath);
    }

    // Overall status
    const statuses = Object.values(def.localeStatus).map((s) => s.status);
    const allCompleted = statuses.every((s) => s === 'completed');
    const anyFailed = statuses.some((s) => s === 'failed');
    def.status = allCompleted ? 'completed' : anyFailed ? 'partial' : 'completed';
  } catch (error) {
    def.status = 'failed';
    console.error(chalk.red(`Export failed: ${(error as Error).message}`));
  } finally {
    if ('dispose' in connector && typeof connector.dispose === 'function') {
      await connector.dispose();
    }
    saveExportDefinition(def, defPath);
  }
}

export async function runScreenshots(def: ExportDefinition, defPath: string, manifest: SiteManifest) {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();

  try {
    for (const localeCode of Object.keys(def.localeStatus)) {
      const loc = manifest.availableLocales.find((l: any) => l.code === localeCode);
      if (!loc) continue;

      const localeDir = path.join(path.dirname(defPath), 'locales', localeCode);
      const htmlDir = path.join(localeDir, 'html');
      const screenshotDir = path.join(localeDir, 'screenshots');

      if (!fs.existsSync(htmlDir)) {
        console.log(`No HTML files found for locale ${localeCode}. Run migration:export:run first.`);
        continue;
      }

      if (!fs.existsSync(screenshotDir)) {
        fs.mkdirSync(screenshotDir, { recursive: true });
      }

      const files = fs.readdirSync(htmlDir).filter((file: string) => file.endsWith('.html'));
      console.log(`Found ${files.length} HTML files for locale ${localeCode}. Starting screenshots...`);
      
      let screencount = def.localeStatus[localeCode].summary?.screenshotCount || 0;
      let count = 0;

      for (const file of files) {
        const screenshotFileName = file.replace('.html', '.png');
        const screenshotPath = path.join(screenshotDir, screenshotFileName);

        if (fs.existsSync(screenshotPath)) {
          // skip existing
          continue;
        }
        
        let targetUrl = '';
        if (loc.subdomain) {
            targetUrl = `${manifest.protocol}://${loc.subdomain}.${manifest.domain}`;
        } else {
            targetUrl = `${manifest.protocol}://${manifest.domain}`;
        }

        const htmlContent = fs.readFileSync(path.join(htmlDir, file), 'utf-8');
        const canonicalMatch = htmlContent.match(/<link\s+rel=["']canonical["']\s+href=["']([^"']+)["']/i);

        let navUrl = targetUrl;
        if(canonicalMatch && canonicalMatch[1]){
          navUrl = canonicalMatch[1];
        }else{
           let partialPath = file.replace('.html', '').replace(/__/g, '/');
           if(partialPath === 'index' || partialPath === 'home'){
             partialPath = '';
           }
           navUrl = `${targetUrl}/${partialPath}`;
        }

        process.stdout.write(`\rScreenshotting ${++count}/${files.length} (${navUrl})...`);
        try {
            const page = await context.newPage();
            await page.goto(navUrl, { waitUntil: 'load', timeout: 30000 });
            await page.screenshot({ path: screenshotPath, fullPage: true });
            await page.close();
            screencount++;
        }catch(err: any){
           console.error(`\nFailed to screenshot ${navUrl}`, err);
           def.localeStatus[localeCode].summary!.errors.push(`Screenshot failed for ${navUrl}: ${(err as Error).message}`);
        }
      }
      
      console.log(`\nCompleted screenshots for locale ${localeCode}.`);
      if(def.localeStatus[localeCode].summary) {
        def.localeStatus[localeCode].summary!.screenshotCount = screencount;
      }
      saveExportDefinition(def, defPath);
    }
  } catch (error: any) {
     console.error(`Screenshot run failed: ${(error as Error).message}`);
  } finally {
     await context.close();
     await browser.close();
  }
}
