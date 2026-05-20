import { AuthoringClient } from '../../client';
import { SitecoreItem } from '../../types';
import { ensureItem } from '../ensureItem';
import { getItemById } from '../getItem';
import { setItemField } from '../updateItem';
import { logDecision } from '../../logger';
import { TEMPLATE_IDS } from '../../constants';
import { RenderingFieldDefinition } from './types';

// ─── Base Template Matching ──────────────────────────────────────────

interface BaseTemplateMatchResult {
  baseTemplateIds: string[];
  baseFieldNames: string[];
}

/**
 * Scans the field definitions against a base template dictionary and returns
 * which base template IDs should be inherited and which field names are already
 * covered (so they should NOT be re-created on the template).
 */
export function getMatchingBaseTemplates(
  baseDictionary: Record<string, Array<{ name: string; type: string }>>,
  fieldDefinitions: RenderingFieldDefinition[]
): BaseTemplateMatchResult {
  const fieldNames = fieldDefinitions.map(f => f.name);
  const matchedIds: string[] = [];
  const coveredFields: string[] = [];

  for (const [templateId, templateFields] of Object.entries(baseDictionary)) {
    const templateFieldNames = templateFields.map(f => f.name);
    const allFieldsPresent = templateFieldNames.every(n => fieldNames.includes(n));
    if (allFieldsPresent) {
      matchedIds.push(templateId);
      coveredFields.push(...templateFieldNames);
    }
  }

  return {
    baseTemplateIds: matchedIds,
    baseFieldNames: [...new Set(coveredFields)],
  };
}

// ─── Helper: ensure template folder group ────────────────────────────

/**
 * Ensures a template folder group exists (e.g. "VXA Body Content" under the
 * datasource templates path). Returns the group folder item.
 */
export async function ensureTemplateFolderGroup(
  client: AuthoringClient,
  basePath: string,
  groupName: string,
  database: string = 'master'
): Promise<SitecoreItem> {
  const result = await ensureItem(
    client,
    basePath,
    groupName,
    TEMPLATE_IDS.templateFolder,
    undefined,
    database
  );
  return result.item;
}

// ─── Helper: append to a pipe-delimited field ────────────────────────

/**
 * Appends a value to a pipe-delimited field (like __Base template or Allowed Controls).
 * Reads the current value, appends if not already present, then writes back.
 */
export async function appendToField(
  client: AuthoringClient,
  itemId: string,
  fieldName: string,
  appendValue: string,
  database: string = 'master'
): Promise<void> {
  const currentItem = await getItemById(client, itemId, database);
  if (!currentItem) {
    throw new Error(`Item not found for ID: ${itemId}`);
  }

  const existingField = currentItem.fields?.nodes.find(f => f.name === fieldName);
  const existingValue = existingField?.value ?? '';

  if (existingValue.includes(appendValue)) {
    logDecision('appendToField', 'Value already present, skipping', `${fieldName}=${appendValue}`);
    return;
  }

  const newValue = existingValue ? `${existingValue}|${appendValue}` : appendValue;
  await setItemField(client, itemId, fieldName, newValue, database);
}
