import { AuthoringClient } from '../client';
import { CREATE_ITEM } from '../graphql';
import { SitecoreItem, CreateItemResponse } from '../types';
import { formatGuid } from '../utils';
import { getItemByPath } from './getItem';
import { logOperation, logResult, logError } from '../logger';

const DEFAULT_DATABASE = 'master';

/**
 * Create a new item under a parent path.
 * Resolves the parent path to an ID internally (the mutation requires an ID, not a path).
 *
 * @param client     - The authoring GraphQL client
 * @param parentPath - Full Sitecore path of the parent item
 * @param name       - Name for the new item
 * @param templateId - GUID of the template to create from (with or without braces)
 * @param database   - Target database (default: "master")
 * @returns The newly created item
 */
export async function createItem(
  client: AuthoringClient,
  parentPath: string,
  name: string,
  templateId: string,
  database: string = DEFAULT_DATABASE
): Promise<SitecoreItem> {
  logOperation('createItem', { parentPath, name, templateId, database });
  // The createItem mutation requires the parent's item ID, not its path
  const parent = await getItemByPath(client, parentPath, database);
  if (!parent) {
    const err = new Error(`Parent item not found: ${parentPath}`);
    logError('createItem', err);
    throw err;
  }

  const normalizedTemplateId = formatGuid(templateId);
  const parentId = formatGuid(parent.itemId);

  const result = await client.execute<CreateItemResponse>(CREATE_ITEM, {
    database,
    parentId,
    name,
    templateId: normalizedTemplateId,
  });

  const item = result.createItem.item;
  logResult('createItem', { itemId: item.itemId, name: item.name, path: item.path });
  return item;
}
