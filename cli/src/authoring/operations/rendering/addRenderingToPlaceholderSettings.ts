import { AuthoringClient } from '../../client';
import { SitecoreItem } from '../../types';
import { getItemChildren } from '../getItem';
import { logOperation, logResult } from '../../logger';
import { TEMPLATE_IDS } from '../../constants';
import { formatGuid } from '../../utils';
import { appendToField } from './helpers';

/**
 * Adds a rendering to the "Allowed Controls" field on matching placeholder settings items.
 * Mirrors the SPE Add-RenderingToPlaceholderSettings function.
 *
 * Recursively searches under the provided paths for placeholder settings items
 * that match the given container names and page names, then appends the rendering ID.
 */
export async function addRenderingToPlaceholderSettings(
  client: AuthoringClient,
  containerNames: string[],
  placeholderPaths: string[],
  pageNames: string[],
  renderingId: string,
  database: string = 'master'
): Promise<number> {
  logOperation('addRenderingToPlaceholderSettings', {
    containerNames,
    placeholderPaths,
    pageNames,
    renderingId,
  });

  const normalizedRenderingId = formatGuid(renderingId);
  let updatedCount = 0;

  // Recursively collect all items under the placeholder paths
  async function collectDescendants(path: string): Promise<SitecoreItem[]> {
    const children = await getItemChildren(client, path, database);
    const all: SitecoreItem[] = [...children];
    for (const child of children) {
      if (child.hasChildren) {
        const subChildren = await collectDescendants(child.path);
        all.push(...subChildren);
      }
    }
    return all;
  }

  for (const basePath of placeholderPaths) {
    const items = await collectDescendants(basePath);

    for (const item of items) {
      // Filter: must be a placeholder settings template
      if (item.template?.templateId !== TEMPLATE_IDS.placeholderSettings.replace(/[{}]/g, '')) {
        // Compare without braces
        const normalizedTemplateId = TEMPLATE_IDS.placeholderSettings.replace(/[{}]/g, '').toLowerCase();
        const itemTemplateId = (item.template?.templateId ?? '').replace(/[{}]/g, '').toLowerCase();
        if (itemTemplateId !== normalizedTemplateId) continue;
      }

      // Filter: name must match one of the container names
      if (!containerNames.includes(item.name)) continue;

      // Filter: grandparent (page) name must match
      // Path structure: .../PageName/placeholders/ContainerName
      const pathParts = item.path.split('/');
      const pageName = pathParts.length >= 3 ? pathParts[pathParts.length - 3] : '';
      if (!pageNames.includes(pageName)) continue;

      // Append rendering to Allowed Controls
      await appendToField(client, item.itemId, 'Allowed Controls', normalizedRenderingId, database);
      updatedCount++;
    }
  }

  logResult('addRenderingToPlaceholderSettings', {
    placeholdersUpdated: updatedCount,
  });

  return updatedCount;
}
