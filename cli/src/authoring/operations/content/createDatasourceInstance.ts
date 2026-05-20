import { AuthoringClient } from '../../client';
import { SitecoreItem, FieldValueInput } from '../../types';
import { TEMPLATE_IDS } from '../../constants';
import { ensureItem } from '../ensureItem';
import { logOperation, logResult } from '../../logger';
import { ContentFieldValue } from './types';

/**
 * Create a datasource instance under a parent folder.
 *
 * A datasource instance is a content item created from a datasource template.
 * It is typically placed under a page's Data folder and referenced by a
 * rendering in the page's layout XML.
 *
 * @param client - The authoring GraphQL client
 * @param parentPath - Full Sitecore path of the parent (usually the Data folder)
 * @param itemName - Name for the datasource instance
 * @param templateId - GUID of the datasource template
 * @param fields - Field values to populate
 * @param database - Target database (default: "master")
 * @returns The created datasource item
 */
export async function createDatasourceInstance(
  client: AuthoringClient,
  parentPath: string,
  itemName: string,
  templateId: string,
  fields: ContentFieldValue[] = [],
  database: string = 'master'
): Promise<SitecoreItem> {
  logOperation('createDatasourceInstance', {
    parentPath,
    itemName,
    templateId,
    fieldCount: fields.length,
  });

  const fieldValues: FieldValueInput[] = fields.map(f => ({
    name: f.name,
    value: f.value,
  }));

  const result = await ensureItem(
    client,
    parentPath,
    itemName,
    templateId,
    fieldValues.length > 0 ? fieldValues : undefined,
    database
  );

  logResult('createDatasourceInstance', {
    itemId: result.item.itemId,
    path: result.item.path,
    created: result.created,
  });

  return result.item;
}

/**
 * Ensure a Data folder exists under a page item for datasource instances.
 *
 * Sitecore convention is to store component datasources under a "Data"
 * child item of the Local Data Folder template.
 *
 * @param client - The authoring GraphQL client
 * @param pagePath - Full Sitecore path of the page
 * @param database - Target database (default: "master")
 * @returns The Data folder item
 */
export async function ensureDataFolder(
  client: AuthoringClient,
  pagePath: string,
  database: string = 'master'
): Promise<SitecoreItem> {
  logOperation('ensureDataFolder', { pagePath });

  const result = await ensureItem(
    client,
    pagePath,
    'Data',
    TEMPLATE_IDS.localDataFolder,
    undefined,
    database
  );

  logResult('ensureDataFolder', {
    itemId: result.item.itemId,
    path: result.item.path,
    created: result.created,
  });

  return result.item;
}

/**
 * Ensure a datasource subfolder exists under the Data folder for a
 * specific component type (e.g. "CTA Banner" gets its own folder).
 *
 * @param client - The authoring GraphQL client
 * @param dataFolderPath - Full Sitecore path of the Data folder
 * @param folderName - Name for the component-specific folder
 * @param database - Target database (default: "master")
 * @returns The created/existing folder item
 */
export async function ensureDatasourceSubfolder(
  client: AuthoringClient,
  dataFolderPath: string,
  folderName: string,
  database: string = 'master'
): Promise<SitecoreItem> {
  logOperation('ensureDatasourceSubfolder', { dataFolderPath, folderName });

  const result = await ensureItem(
    client,
    dataFolderPath,
    folderName,
    TEMPLATE_IDS.folder,
    undefined,
    database
  );

  logResult('ensureDatasourceSubfolder', {
    itemId: result.item.itemId,
    path: result.item.path,
    created: result.created,
  });

  return result.item;
}
