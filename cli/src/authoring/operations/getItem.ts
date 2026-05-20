import { AuthoringClient } from '../client';
import { GET_ITEM_BY_PATH, GET_ITEM_BY_ID, GET_ITEM_CHILDREN } from '../graphql';
import { formatGuid } from '../utils';
import { SitecoreItem, ItemResponse } from '../types';
import { logOperation, logDecision, logResult } from '../logger';

const DEFAULT_DATABASE = 'master';

/**
 * Get an item by its full Sitecore path.
 * Returns null if the item does not exist.
 */
export async function getItemByPath(
  client: AuthoringClient,
  itemPath: string,
  database: string = DEFAULT_DATABASE
): Promise<SitecoreItem | null> {
  logOperation('getItemByPath', { itemPath, database });
  const result = await client.execute<ItemResponse>(GET_ITEM_BY_PATH, {
    database,
    path: itemPath,
  });
  const item = result.item ?? null;
  logDecision('getItemByPath', item ? 'Item found' : 'Item not found', itemPath);
  if (item) logResult('getItemByPath', { itemId: item.itemId, name: item.name, path: item.path });
  return item;
}

/**
 * Get an item by its GUID.
 * Returns null if the item does not exist.
 */
export async function getItemById(
  client: AuthoringClient,
  itemId: string,
  database: string = DEFAULT_DATABASE
): Promise<SitecoreItem | null> {
  const formattedId = formatGuid(itemId);
  logOperation('getItemById', { itemId: formattedId, database });
  const result = await client.execute<ItemResponse>(GET_ITEM_BY_ID, {
    database,
    itemId: formattedId,
  });
  const item = result.item ?? null;
  logDecision('getItemById', item ? 'Item found' : 'Item not found', itemId);
  return item;
}

/**
 * Get the direct children of an item at the given path.
 * Returns an empty array if the parent doesn't exist or has no children.
 */
export async function getItemChildren(
  client: AuthoringClient,
  parentPath: string,
  database: string = DEFAULT_DATABASE
): Promise<SitecoreItem[]> {
  const result = await client.execute<ItemResponse>(GET_ITEM_CHILDREN, {
    database,
    path: parentPath,
  });
  return result.item?.children?.nodes ?? [];
}

/**
 * Read a specific field value from an item.
 * Returns undefined if the item or field is not found.
 */
export async function getFieldValue(
  client: AuthoringClient,
  itemPath: string,
  fieldName: string,
  database: string = DEFAULT_DATABASE
): Promise<string | undefined> {
  logOperation('getFieldValue', { itemPath, fieldName, database });
  const item = await getItemByPath(client, itemPath, database);
  if (!item) {
    logDecision('getFieldValue', 'Item not found, returning undefined', itemPath);
    return undefined;
  }

  const field = item.fields?.nodes.find(f => f.name === fieldName);
  logDecision('getFieldValue', field ? `Field "${fieldName}" found` : `Field "${fieldName}" not found`, field?.value);
  return field?.value;
}
