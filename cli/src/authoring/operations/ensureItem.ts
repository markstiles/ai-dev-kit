import { AuthoringClient } from '../client';
import { SitecoreItem, FieldValueInput, EnsureItemResult } from '../types';
import { getItemByPath } from './getItem';
import { createItem } from './createItem';
import { updateItemFields } from './updateItem';
import { logOperation, logDecision, logResult } from '../logger';

/**
 * Ensure an item exists at the given path. If it doesn't exist, create it.
 * Optionally update fields on the item (whether newly created or pre-existing).
 *
 * This is the GraphQL equivalent of the SPE `Create-ItemIfNotExists` function
 * combined with optional field updates.
 *
 * @param client     - The authoring GraphQL client
 * @param parentPath - Full Sitecore path of the parent item
 * @param name       - Name for the item
 * @param templateId - GUID of the template (only used if creating)
 * @param fields     - Optional fields to set/update after ensuring existence
 * @param database   - Target database (default: "master")
 * @returns The item and whether it was newly created
 */
export async function ensureItem(
  client: AuthoringClient,
  parentPath: string,
  name: string,
  templateId: string,
  fields?: FieldValueInput[],
  database: string = 'master'
): Promise<EnsureItemResult> {
  logOperation('ensureItem', { parentPath, name, templateId, fields, database });
  const fullPath = `${parentPath}/${name}`;

  // Check if the item already exists
  const existing = await getItemByPath(client, fullPath, database);
  if (existing) {
    logDecision('ensureItem', 'Item already exists, skipping creation', fullPath);
    // Item exists — update fields if provided
    if (fields?.length) {
      logDecision('ensureItem', 'Fields provided, updating existing item', `${fields.length} field(s)`);
      const updated = await updateItemFields(client, existing.itemId, fields, database);
      logResult('ensureItem', { action: 'updated', itemId: updated.itemId, path: updated.path });
      return { item: updated, created: false };
    }
    logResult('ensureItem', { action: 'no-op', itemId: existing.itemId, path: existing.path });
    return { item: existing, created: false };
  }

  logDecision('ensureItem', 'Item does not exist, creating', fullPath);
  // Item doesn't exist — create it
  const created = await createItem(client, parentPath, name, templateId, database);

  // Apply field updates if provided
  if (fields?.length) {
    logDecision('ensureItem', 'Fields provided, setting on new item', `${fields.length} field(s)`);
    const updated = await updateItemFields(client, created.itemId, fields, database);
    logResult('ensureItem', { action: 'created+updated', itemId: updated.itemId, path: updated.path });
    return { item: updated, created: true };
  }

  logResult('ensureItem', { action: 'created', itemId: created.itemId, path: created.path });
  return { item: created, created: true };
}
