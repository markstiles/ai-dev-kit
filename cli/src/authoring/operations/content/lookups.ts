import fs from 'fs';
import path from 'path';
import { RenderingLookupResult, TemplateLookupResult } from './types';
import { logOperation, logDecision, logResult } from '../../logger';

/**
 * Walk a directory tree and return all .yml files.
 */
function findYmlFiles(dir: string): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;

  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...findYmlFiles(fullPath));
    } else if (entry.name.endsWith('.yml')) {
      results.push(fullPath);
    }
  }
  return results;
}

/**
 * Lightweight parser for Sitecore serialization .yml files.
 *
 * Extracts top-level scalar fields (ID, Parent, Template, Path) and
 * SharedFields entries (array of { ID, Hint, Value }). Also extracts
 * Language-level Fields for display name lookup.
 *
 * Does NOT use a full YAML parser to avoid adding a dependency.
 */
interface ParsedSerializedItem {
  ID?: string;
  Parent?: string;
  Template?: string;
  Path?: string;
  SharedFields: Array<{ ID?: string; Hint?: string; Value?: string }>;
  DisplayName?: string;
}

function parseSerializedItem(filePath: string): ParsedSerializedItem | null {
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    const lines = content.split('\n');

    const result: ParsedSerializedItem = { SharedFields: [] };

    // Extract top-level fields
    for (const line of lines) {
      const idMatch = line.match(/^ID:\s*"?([^"\s]+)"?\s*$/);
      if (idMatch) { result.ID = idMatch[1]; continue; }

      const parentMatch = line.match(/^Parent:\s*"?([^"\s]+)"?\s*$/);
      if (parentMatch) { result.Parent = parentMatch[1]; continue; }

      const templateMatch = line.match(/^Template:\s*"?([^"\s]+)"?\s*$/);
      if (templateMatch) { result.Template = templateMatch[1]; continue; }

      const pathMatch = line.match(/^Path:\s*(.+?)\s*$/);
      if (pathMatch) { result.Path = pathMatch[1]; continue; }
    }

    // Extract SharedFields entries
    const sharedFieldsIdx = lines.findIndex(l => l.startsWith('SharedFields:'));
    if (sharedFieldsIdx !== -1) {
      let i = sharedFieldsIdx + 1;
      while (i < lines.length) {
        const line = lines[i];
        // Stop at next top-level key
        if (/^[A-Z]/.test(line) && !line.startsWith(' ') && !line.startsWith('-')) break;

        if (line.trim().startsWith('- ID:')) {
          const entry: { ID?: string; Hint?: string; Value?: string } = {};
          const fieldIdMatch = line.match(/- ID:\s*"?([^"\s]+)"?\s*$/);
          if (fieldIdMatch) entry.ID = fieldIdMatch[1];

          // Read Hint and Value on subsequent lines
          for (let j = i + 1; j < Math.min(i + 10, lines.length); j++) {
            const sub = lines[j];
            if (sub.trim().startsWith('- ID:') || (/^[A-Z]/.test(sub) && !sub.startsWith(' '))) break;

            const hintMatch = sub.match(/\s+Hint:\s*(.+?)\s*$/);
            if (hintMatch) entry.Hint = hintMatch[1];

            const valueMatch = sub.match(/\s+Value:\s*"?([^"]*)"?\s*$/);
            if (valueMatch) entry.Value = valueMatch[1];
          }
          result.SharedFields.push(entry);
        }
        i++;
      }
    }

    // Extract display name from Languages section
    const langIdx = lines.findIndex(l => l.startsWith('Languages:'));
    if (langIdx !== -1) {
      for (let i = langIdx; i < lines.length; i++) {
        if (lines[i].includes('__Display name') && i + 1 < lines.length) {
          const valLine = lines[i + 1];
          const valMatch = valLine.match(/\s+Value:\s*(.+?)\s*$/);
          if (valMatch) {
            result.DisplayName = valMatch[1];
            break;
          }
        }
      }
    }

    return result;
  } catch {
    return null;
  }
}

/**
 * Extract a shared field value from a parsed serialized item by field Hint.
 */
function getSharedFieldValue(
  item: ParsedSerializedItem,
  hint: string
): string | undefined {
  const field = item.SharedFields.find(f => f.Hint === hint);
  return field?.Value;
}

/**
 * Resolve the workspace root by looking for the sitecore.json marker.
 */
function resolveWorkspaceRoot(): string {
  let dir = process.cwd();
  for (let i = 0; i < 10; i++) {
    if (fs.existsSync(path.join(dir, 'sitecore.json'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  // Fallback: assume cwd is the root
  return process.cwd();
}

// ─── Rendering Lookups ─────────────────────────────────────────────

const RENDERINGS_PATH = 'authoring/items/vxa/renderingsFeature/Velir Experience Accelerator';

/**
 * Look up a rendering definition by component name from serialized files.
 *
 * Searches the rendering serialization path for a .yml file whose
 * `componentName` shared field matches the given name.
 *
 * @param componentName - The Next.js component name (e.g. "VxaCtaBanner")
 * @param workspaceRoot - Workspace root (auto-detected if omitted)
 */
export function lookupRenderingByComponentName(
  componentName: string,
  workspaceRoot?: string
): RenderingLookupResult | null {
  logOperation('lookupRenderingByComponentName', { componentName });
  const root = workspaceRoot || resolveWorkspaceRoot();
  const renderingsDir = path.join(root, RENDERINGS_PATH);
  const ymlFiles = findYmlFiles(renderingsDir);

  for (const file of ymlFiles) {
    const item = parseSerializedItem(file);
    if (!item) continue;

    const name = getSharedFieldValue(item, 'componentName');
    if (name === componentName) {
      const result: RenderingLookupResult = {
        renderingId: `{${(item.ID || '').toUpperCase()}}`,
        name: item.Path || '',
        componentName: name,
        datasourceTemplatePath: getSharedFieldValue(item, 'Datasource Template'),
        parametersTemplateId: getSharedFieldValue(item, 'Parameters Template'),
      };
      logResult('lookupRenderingByComponentName', { ...result });
      return result;
    }
  }

  logDecision('lookupRenderingByComponentName', 'Rendering not found', componentName);
  return null;
}

/**
 * Look up a rendering definition by its display name or item name.
 *
 * @param renderingName - Display name (e.g. "CTA Banner") or item name (e.g. "VXA CTA Banner")
 * @param workspaceRoot - Workspace root (auto-detected if omitted)
 */
export function lookupRenderingByName(
  renderingName: string,
  workspaceRoot?: string
): RenderingLookupResult | null {
  logOperation('lookupRenderingByName', { renderingName });
  const root = workspaceRoot || resolveWorkspaceRoot();
  const renderingsDir = path.join(root, RENDERINGS_PATH);
  const ymlFiles = findYmlFiles(renderingsDir);

  const normalizedSearch = renderingName.toLowerCase().replace(/\s+/g, '');

  for (const file of ymlFiles) {
    const item = parseSerializedItem(file);
    if (!item) continue;

    // Match against item name from Path
    const itemPath = item.Path || '';
    const itemName = itemPath.split('/').pop() || '';
    const normalizedItemName = itemName.toLowerCase().replace(/\s+/g, '');

    // Also check __Display name
    const displayName = item.DisplayName || '';
    const normalizedDisplayName = displayName.toLowerCase().replace(/\s+/g, '');

    if (normalizedItemName === normalizedSearch || normalizedDisplayName === normalizedSearch) {
      const result: RenderingLookupResult = {
        renderingId: `{${(item.ID || '').toUpperCase()}}`,
        name: itemName,
        componentName: getSharedFieldValue(item, 'componentName'),
        datasourceTemplatePath: getSharedFieldValue(item, 'Datasource Template'),
        parametersTemplateId: getSharedFieldValue(item, 'Parameters Template'),
      };
      logResult('lookupRenderingByName', { ...result });
      return result;
    }
  }

  logDecision('lookupRenderingByName', 'Rendering not found', renderingName);
  return null;
}

// ─── Template Lookups ──────────────────────────────────────────────

const PAGE_TEMPLATES_PATH = 'authoring/items/vxa/templatesProject/Velir Experience Accelerator';
const DATASOURCE_TEMPLATES_PATH = 'authoring/items/vxa/templatesFeature/Velir Experience Accelerator';

/**
 * Look up a page template by name from serialized files.
 *
 * Searches the page templates directory for a matching template.
 *
 * @param templateName - Template name (e.g. "VXA Landing Page")
 * @param workspaceRoot - Workspace root (auto-detected if omitted)
 * @param clientFolder - Client-specific folder name (falls back to "VXA Pages")
 */
export function lookupPageTemplate(
  templateName: string,
  workspaceRoot?: string,
  clientFolder?: string
): TemplateLookupResult | null {
  logOperation('lookupPageTemplate', { templateName, clientFolder });
  const root = workspaceRoot || resolveWorkspaceRoot();

  // Try client folder first, then fall back to VXA Pages
  const foldersToSearch = clientFolder
    ? [
        path.join(root, PAGE_TEMPLATES_PATH, clientFolder),
        path.join(root, PAGE_TEMPLATES_PATH, 'VXA Pages'),
      ]
    : [path.join(root, PAGE_TEMPLATES_PATH, 'VXA Pages')];

  const normalizedSearch = templateName.toLowerCase().replace(/\s+/g, '');

  for (const dir of foldersToSearch) {
    const ymlFiles = findYmlFiles(dir);
    for (const file of ymlFiles) {
      const item = parseSerializedItem(file);
      if (!item) continue;

      // Only match actual template items (Template = ab86861a-...)
      const templateType = (item.Template || '').toLowerCase();
      if (templateType !== 'ab86861a-6030-46c5-b394-e8f99e8b87db') continue;

      const itemPath = item.Path || '';
      const itemName = itemPath.split('/').pop() || '';
      const normalizedItemName = itemName.toLowerCase().replace(/\s+/g, '');

      if (normalizedItemName === normalizedSearch) {
        const result: TemplateLookupResult = {
          templateId: `{${(item.ID || '').toUpperCase()}}`,
          name: itemName,
          path: itemPath,
        };
        logResult('lookupPageTemplate', { ...result });
        return result;
      }
    }
  }

  logDecision('lookupPageTemplate', 'Page template not found', templateName);
  return null;
}

/**
 * Look up a datasource template by its Sitecore path from serialized files.
 *
 * @param templatePath - Full Sitecore path to the datasource template
 * @param workspaceRoot - Workspace root (auto-detected if omitted)
 */
export function lookupDatasourceTemplate(
  templatePath: string,
  workspaceRoot?: string
): TemplateLookupResult | null {
  logOperation('lookupDatasourceTemplate', { templatePath });
  const root = workspaceRoot || resolveWorkspaceRoot();
  const datasourceDir = path.join(root, DATASOURCE_TEMPLATES_PATH);
  const ymlFiles = findYmlFiles(datasourceDir);

  for (const file of ymlFiles) {
    const item = parseSerializedItem(file);
    if (!item) continue;

    if ((item.Path || '') === templatePath) {
      const result: TemplateLookupResult = {
        templateId: `{${(item.ID || '').toUpperCase()}}`,
        name: (item.Path || '').split('/').pop() || '',
        path: item.Path || '',
      };
      logResult('lookupDatasourceTemplate', { ...result });
      return result;
    }
  }

  logDecision('lookupDatasourceTemplate', 'Datasource template not found', templatePath);
  return null;
}

/**
 * Look up a datasource template by name from serialized files.
 *
 * @param templateName - Template name (e.g. "CTA Banner")
 * @param workspaceRoot - Workspace root (auto-detected if omitted)
 */
export function lookupDatasourceTemplateByName(
  templateName: string,
  workspaceRoot?: string
): TemplateLookupResult | null {
  logOperation('lookupDatasourceTemplateByName', { templateName });
  const root = workspaceRoot || resolveWorkspaceRoot();
  const datasourceDir = path.join(root, DATASOURCE_TEMPLATES_PATH);
  const ymlFiles = findYmlFiles(datasourceDir);

  const normalizedSearch = templateName.toLowerCase().replace(/\s+/g, '');

  for (const file of ymlFiles) {
    const item = parseSerializedItem(file);
    if (!item) continue;

    // Only match template items
    const templateType = (item.Template || '').toLowerCase();
    if (templateType !== 'ab86861a-6030-46c5-b394-e8f99e8b87db') continue;

    const itemPath = item.Path || '';
    const itemName = itemPath.split('/').pop() || '';
    const normalizedItemName = itemName.toLowerCase().replace(/\s+/g, '');

    if (normalizedItemName === normalizedSearch) {
      const result: TemplateLookupResult = {
        templateId: `{${(item.ID || '').toUpperCase()}}`,
        name: itemName,
        path: itemPath,
      };
      logResult('lookupDatasourceTemplateByName', { ...result });
      return result;
    }
  }

  logDecision('lookupDatasourceTemplateByName', 'Datasource template not found', templateName);
  return null;
}
