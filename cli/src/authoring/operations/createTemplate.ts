import { AuthoringClient } from '../client';
import {
  CREATE_ITEM_TEMPLATE,
  UPDATE_ITEM_TEMPLATE,
  CREATE_ITEM_TEMPLATE_FOLDER,
  DELETE_ITEM_TEMPLATE,
} from '../graphql';
import {
  ItemTemplate,
  TemplateSectionInput,
  CreateItemTemplateResponse,
  UpdateItemTemplateResponse,
  CreateItemTemplateFolderResponse,
  DeleteItemTemplateResponse,
  SitecoreItem,
} from '../types';
import { formatGuid } from '../utils';
import { getItemByPath } from './getItem';
import { logOperation, logResult, logError } from '../logger';

const DEFAULT_DATABASE = 'master';

/**
 * Create a full template with sections and fields in one call.
 *
 * This is the preferred way to build datasource, page, and base templates.
 * The parent can be a path (resolved to ID internally) or a GUID.
 *
 * @param client               - The authoring GraphQL client
 * @param parentPath            - Full Sitecore path of the parent folder
 * @param name                  - Template name
 * @param sections              - Array of sections, each containing an array of fields
 * @param options.icon          - Template icon path
 * @param options.baseTemplates - Array of base template GUIDs to inherit from
 * @param options.createStandardValuesItem - Whether to create __Standard Values
 * @param options.database      - Target database (default: "master")
 */
export async function createTemplate(
  client: AuthoringClient,
  parentPath: string,
  name: string,
  sections?: TemplateSectionInput[],
  options: {
    icon?: string;
    baseTemplates?: string[];
    createStandardValuesItem?: boolean;
    database?: string;
  } = {}
): Promise<ItemTemplate> {
  logOperation('createTemplate', { parentPath, name, sections, icon: options.icon, baseTemplates: options.baseTemplates, createStandardValuesItem: options.createStandardValuesItem, database: options.database });
  const database = options.database ?? DEFAULT_DATABASE;

  // Resolve the parent path to an ID
  const parent = await getItemByPath(client, parentPath, database);
  if (!parent) {
    const err = new Error(`Parent item not found: ${parentPath}`);
    logError('createTemplate', err);
    throw err;
  }

  const parentId = formatGuid(parent.itemId);
  const baseTemplates = options.baseTemplates?.map(formatGuid);

  const result = await client.execute<CreateItemTemplateResponse>(CREATE_ITEM_TEMPLATE, {
    database,
    parent: parentId,
    name,
    icon: options.icon,
    baseTemplates,
    sections,
    createStandardValuesItem: options.createStandardValuesItem,
  });

  const template = result.createItemTemplate.itemTemplate;
  logResult('createTemplate', { templateId: template.templateId, fullName: template.fullName });
  return template;
}

/**
 * Update an existing template — add/modify sections and fields.
 *
 * @param client   - The authoring GraphQL client
 * @param templateId - GUID of the template to update (any format)
 * @param options    - Fields to update (name, icon, sections, baseTemplates, etc.)
 */
export async function updateTemplate(
  client: AuthoringClient,
  templateId: string,
  options: {
    name?: string;
    icon?: string;
    baseTemplates?: string[];
    sections?: TemplateSectionInput[];
    createStandardValuesItem?: boolean;
    deleteMissingFields?: boolean;
    database?: string;
  } = {}
): Promise<ItemTemplate> {
  logOperation('updateTemplate', { templateId, ...options });
  const database = options.database ?? DEFAULT_DATABASE;
  const normalizedId = formatGuid(templateId);
  const baseTemplates = options.baseTemplates?.map(formatGuid);

  const result = await client.execute<UpdateItemTemplateResponse>(UPDATE_ITEM_TEMPLATE, {
    database,
    templateId: normalizedId,
    name: options.name,
    icon: options.icon,
    baseTemplates,
    sections: options.sections,
    createStandardValuesItem: options.createStandardValuesItem,
    deleteMissingFields: options.deleteMissingFields,
  });

  const template = result.updateItemTemplate.itemTemplate;
  logResult('updateTemplate', { templateId: template.templateId, fullName: template.fullName });
  return template;
}

/**
 * Create a template folder under a parent path.
 */
export async function createTemplateFolder(
  client: AuthoringClient,
  parentPath: string,
  name: string,
  database: string = DEFAULT_DATABASE
): Promise<SitecoreItem> {
  logOperation('createTemplateFolder', { parentPath, name, database });
  const parent = await getItemByPath(client, parentPath, database);
  if (!parent) {
    const err = new Error(`Parent item not found: ${parentPath}`);
    logError('createTemplateFolder', err);
    throw err;
  }

  const parentId = formatGuid(parent.itemId);

  const result = await client.execute<CreateItemTemplateFolderResponse>(CREATE_ITEM_TEMPLATE_FOLDER, {
    database,
    parent: parentId,
    name,
  });

  const folder = result.createItemTemplateFolder.itemTemplateFolder;
  logResult('createTemplateFolder', { itemId: folder.itemId, path: folder.path });
  return folder;
}

/**
 * Delete a template by its GUID.
 */
export async function deleteTemplate(
  client: AuthoringClient,
  templateId: string,
  database: string = DEFAULT_DATABASE
): Promise<void> {
  logOperation('deleteTemplate', { templateId, database });
  const normalizedId = formatGuid(templateId);
  await client.execute<DeleteItemTemplateResponse>(DELETE_ITEM_TEMPLATE, {
    database,
    templateId: normalizedId,
  });
  logResult('deleteTemplate', { templateId: normalizedId, deleted: true });
}
