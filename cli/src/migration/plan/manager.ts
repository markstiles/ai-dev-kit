/**
 * Plan manager — orchestrates the planning phase.
 *
 * Loads export definitions, helps the agent/user build transform groups,
 * and persists the migration plan to disk.
 *
 * Plan files live in the site folder as `plan-<contentType>-<source>.json`.
 */

import fs from 'fs';
import path from 'path';
import type { MigrationPlan } from '../types';
import { getSiteDir } from '../export/manager';

// ─── File Naming Convention ──────────────────────────────────────────────────

/** Slugify a value for use in filenames */
function slugify(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/** Build the filename for a plan: plan-<contentType>-<source>.json */
export function getPlanFilename(contentType: string, sourceName: string): string {
  return `plan-${slugify(contentType)}-${slugify(sourceName)}.json`;
}

/** Build the full path to a plan within a site folder */
export function getPlanPath(siteSlug: string, contentType: string, sourceName: string): string {
  return path.join(getSiteDir(siteSlug), getPlanFilename(contentType, sourceName));
}

// ─── Plan I/O ────────────────────────────────────────────────────────────────

/** Load a migration plan from disk */
export function loadMigrationPlan(filePath: string): MigrationPlan {
  const raw = fs.readFileSync(filePath, 'utf-8');
  return JSON.parse(raw) as MigrationPlan;
}

/** Save a migration plan to disk */
export function saveMigrationPlan(plan: MigrationPlan, filePath: string): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  plan.updatedAt = new Date().toISOString();
  fs.writeFileSync(filePath, JSON.stringify(plan, null, 2), 'utf-8');
}

/** List all plans for a site */
export function listMigrationPlans(siteSlug: string): MigrationPlan[] {
  const siteDir = getSiteDir(siteSlug);
  if (!fs.existsSync(siteDir)) return [];
  return fs.readdirSync(siteDir)
    .filter((f) => f.startsWith('plan-') && f.endsWith('.json'))
    .map((f) => loadMigrationPlan(path.join(siteDir, f)));
}

/**
 * Analyze an export directory and suggest transform groups.
 * Returns a summary of what was found for the agent to review with the user.
 */
export function analyzeExportForPlanning(exportOutputDir: string): ExportAnalysis {
  const analysis: ExportAnalysis = {
    htmlFiles: [],
    mediaFiles: [],
    screenshotFiles: [],
    jsonFiles: [],
    csvFiles: [],
    otherFiles: [],
  };

  if (!fs.existsSync(exportOutputDir)) return analysis;

  function walk(dir: string): void {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else {
        const rel = path.relative(exportOutputDir, fullPath);
        const ext = path.extname(entry.name).toLowerCase();

        if (ext === '.html') analysis.htmlFiles.push(rel);
        else if (ext === '.png' || ext === '.jpg' || ext === '.jpeg' || ext === '.gif' || ext === '.webp' || ext === '.svg') {
          // Distinguish screenshots from content images by path
          if (rel.includes('media/') || rel.includes('images/')) {
            analysis.mediaFiles.push(rel);
          } else {
            analysis.screenshotFiles.push(rel);
          }
        }
        else if (ext === '.json') analysis.jsonFiles.push(rel);
        else if (ext === '.csv') analysis.csvFiles.push(rel);
        else analysis.otherFiles.push(rel);
      }
    }
  }

  walk(exportOutputDir);
  return analysis;
}

export interface ExportAnalysis {
  htmlFiles: string[];
  mediaFiles: string[];
  screenshotFiles: string[];
  jsonFiles: string[];
  csvFiles: string[];
  otherFiles: string[];
}
