import { AuthoringClient } from '../client';
import { UPDATE_ITEM } from '../graphql';
import { SitecoreItem, FieldValueInput, UpdateItemResponse } from '../types';
import { formatGuid } from '../utils';
import { logOperation, logResult } from '../logger';

const DEFAULT_DATABASE = 'master';

/**
 * Update one or more fields on an item identified by its GUID.
 *
 * @param client   - The authoring GraphQL client
 * @param itemId   - GUID of the item to update (any format: raw hex, braced, or hyphenated)
 * @param fields   - Array of { name, value } pairs to set
 * @param database - Target database (default: "master")
 * @returns The updated item
 */
export async function updateItemFields(
  client: AuthoringClient,
  itemId: string,
  fields: FieldValueInput[],
  database: string = DEFAULT_DATABASE
): Promise<SitecoreItem> {
  logOperation('updateItemFields', { itemId, fields, database });
  if (fields.length === 0) {
    throw new Error('updateItemFields requires at least one field to update');
  }

  const normalizedId = formatGuid(itemId);

  const result = await client.execute<UpdateItemResponse>(UPDATE_ITEM, {
    database,
    itemId: normalizedId,
    fieldValues: fields,
  });

  const item = result.updateItem.item;
  logResult('updateItemFields', { itemId: item.itemId, path: item.path, fieldsUpdated: fields.map(f => f.name) });
  return item;
}

/**
 * Convenience: set a single field on an item.
 */
export async function setItemField(
  client: AuthoringClient,
  itemId: string,
  fieldName: string,
  fieldValue: string,
  database: string = DEFAULT_DATABASE
): Promise<SitecoreItem> {
  logOperation('setItemField', { itemId, fieldName, fieldValue, database });
  return updateItemFields(client, itemId, [{ name: fieldName, value: fieldValue }], database);
}
