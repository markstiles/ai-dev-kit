/**
 * Read `.solution/project-config.json` and resolve the active project's
 * design-system extraction settings. Used by figma:export-collection to
 * decide between Path A (Figma Desktop / MCP) and Path B (manual export).
 */

import fs from 'fs';
import path from 'path';

export type ExtractionPath = 'A' | 'A_DEFERRED' | 'B';

export interface DesignSystemExtraction {
  path: ExtractionPath;
  exportFilePath?: string | null;
  [k: string]: unknown;
}

export interface ProjectEntry {
  jiraBaseUrl?: string;
  figmaFileUrl?: string;
  designSystemExtraction?: DesignSystemExtraction;
  /** Brand slugs (without `brand-` prefix) declared for this project, e.g. `['a', 'b']`. */
  brands?: string[];
  [k: string]: unknown;
}

export interface ProjectConfig {
  bootstrapped?: boolean;
  projects: Record<string, ProjectEntry>;
  [k: string]: unknown;
}

export const PROJECT_CONFIG_FILENAME = 'project-config.json';
export const PROJECT_CONFIG_DIR = '.solution';

export function resolveProjectConfigPath(cwd: string = process.cwd()): string {
  let dir = path.resolve(cwd);
  while (true) {
    const candidate = path.join(dir, PROJECT_CONFIG_DIR, PROJECT_CONFIG_FILENAME);
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return path.join(path.resolve(cwd), PROJECT_CONFIG_DIR, PROJECT_CONFIG_FILENAME);
}

export function readProjectConfig(configPath: string = resolveProjectConfigPath()): ProjectConfig {
  if (!fs.existsSync(configPath)) {
    throw new Error(`project-config.json not found at ${configPath}`);
  }
  const raw = fs.readFileSync(configPath, 'utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Failed to parse ${configPath}: ${(err as Error).message}`);
  }
  if (!parsed || typeof parsed !== 'object' || !('projects' in (parsed as object))) {
    throw new Error(`Invalid project-config.json at ${configPath}: missing 'projects'`);
  }
  return parsed as ProjectConfig;
}

export function parseFileKeyFromUrl(url: string): string | null {
  const branchMatch = url.match(/figma\.com\/(?:design|file)\/[^/?#]+\/branch\/([^/?#]+)/i);
  if (branchMatch) return branchMatch[1];
  const m = url.match(/figma\.com\/(?:design|file|board|make)\/([^/?#]+)/i);
  return m ? m[1] : null;
}

/**
 * Find the project entry whose `figmaFileUrl` contains `fileKey`. If no
 * fileKey is given, return the only project (fail if 0 or >1).
 */
export function getActiveProject(
  config: ProjectConfig,
  fileKey?: string
): { key: string; entry: ProjectEntry } {
  const entries = Object.entries(config.projects ?? {});
  if (entries.length === 0) {
    throw new Error(`project-config.json has no projects`);
  }
  if (fileKey) {
    for (const [key, entry] of entries) {
      const url = entry.figmaFileUrl ?? '';
      if (parseFileKeyFromUrl(url) === fileKey) {
        return { key, entry };
      }
    }
    throw new Error(`No project in project-config.json matches fileKey '${fileKey}'`);
  }
  if (entries.length > 1) {
    throw new Error(
      `Multiple projects in project-config.json (${entries
        .map(([k]) => k)
        .join(', ')}); pass --file-key to disambiguate`
    );
  }
  return { key: entries[0][0], entry: entries[0][1] };
}
