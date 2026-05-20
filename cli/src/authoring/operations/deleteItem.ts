import { AuthoringClient } from '../client';
import { DELETE_ITEM, DELETE_ITEM_VERSION } from '../graphql';
import { SitecoreItem, DeleteItemResponse, DeleteItemVersionResponse } from '../types';
import { formatGuid } from '../utils';
import { logOperation, logResult } from '../logger';

const DEFAULT_DATABASE = 'master';

/**
 * Delete an item by path.
 *
 * @param client      - The authoring GraphQL client
 * @param itemPath    - Full Sitecore path of the item to delete
 * @param permanently - If true, permanently deletes; otherwise moves to recycle bin (default: false)
 * @param database    - Target database (default: "master")
 * @returns true if the deletion was successful
 */
export async function deleteItemByPath(
  client: AuthoringClient,
  itemPath: string,
  permanently: boolean = false,
  database: string = DEFAULT_DATABASE
): Promise<boolean> {
  logOperation('deleteItemByPath', { itemPath, permanently, database });
  const result = await client.execute<DeleteItemResponse>(DELETE_ITEM, {
    database,
    path: itemPath,
    permanently,
  });
  logResult('deleteItemByPath', { itemPath, successful: result.deleteItem.successful });
  return result.deleteItem.successful;
}

/**
 * Delete an item by its GUID.
 *
 * @param client      - The authoring GraphQL client
 * @param itemId      - GUID of the item to delete
 * @param permanently - If true, permanently deletes; otherwise moves to recycle bin (default: false)
 * @param database    - Target database (default: "master")
 * @returns true if the deletion was successful
 */
export async function deleteItemById(
  client: AuthoringClient,
  itemId: string,
  permanently: boolean = false,
  database: string = DEFAULT_DATABASE
): Promise<boolean> {
  logOperation('deleteItemById', { itemId, permanently, database });
  const normalizedId = formatGuid(itemId);
  const result = await client.execute<DeleteItemResponse>(DELETE_ITEM, {
    database,
    itemId: normalizedId,
    permanently,
  });
  logResult('deleteItemById', { itemId: normalizedId, successful: result.deleteItem.successful });
  return result.deleteItem.successful;
}

/**
 * Delete a specific version of an item.
 *
 * @param client   - The authoring GraphQL client
 * @param itemPath - Full Sitecore path of the item
 * @param version  - Version number to delete
 * @param language - Language of the version (default: "en")
 * @param database - Target database (default: "master")
 * @returns The item after version deletion
 */
export async function deleteItemVersion(
  client: AuthoringClient,
  itemPath: string,
  version: number,
  language: string = 'en',
  database: string = DEFAULT_DATABASE
): Promise<SitecoreItem> {
  logOperation('deleteItemVersion', { itemPath, version, language, database });
  const result = await client.execute<DeleteItemVersionResponse>(DELETE_ITEM_VERSION, {
    database,
    path: itemPath,
    language,
    version,
  });
  const item = result.deleteItemVersion.item;
  logResult('deleteItemVersion', { itemId: item.itemId, name: item.name, path: item.path });
  return item;
}
