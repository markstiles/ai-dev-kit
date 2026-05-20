import { AuthoringClient } from '../../client';
import { ensureItem } from '../ensureItem';
import { getItemByPath } from '../getItem';
import { logOperation, logResult } from '../../logger';
import {
  TEMPLATE_IDS,
  ITEM_IDS,
  PATHS,
} from '../../constants';
import { formatGuid } from '../../utils';
import { appendToField } from './helpers';

/**
 * Creates headless site setup items for datasource folders and rendering variants.
 * Mirrors the SPE Create-SiteSetupItems function.
 */
export async function createSiteSetupItems(
  client: AuthoringClient,
  renderingGroup: string,
  renderingName: string,
  datasourceFolderId: string,
  renderingVariantId: string,
  database: string = 'master'
): Promise<void> {
  logOperation('createSiteSetupItems', {
    renderingGroup,
    renderingName,
    datasourceFolderId,
    renderingVariantId,
  });

  const settingsPath = PATHS.vxaSettings;
  const renderingShortName = renderingName.replace(/^VXA /, '');

  // 1. Ensure group folder at settings path
  const groupResult = await ensureItem(
    client,
    settingsPath,
    renderingGroup,
    TEMPLATE_IDS.folder,
    undefined,
    database
  );

  // 2. Ensure headless site setup root
  const setupName = `${renderingGroup} Headless Site Setup`;
  const setupResult = await ensureItem(
    client,
    groupResult.item.path,
    setupName,
    TEMPLATE_IDS.siteSetupRoot,
    [
      { name: 'Name', value: renderingGroup },
      { name: 'Dependencies', value: ITEM_IDS.siteSetupDependencies },
      { name: 'Enabled', value: '1' },
      { name: 'IncludeByDefault', value: '1' },
    ],
    database
  );

  // 3. Append to VXA Site's "Site Modules" field
  const vxaSiteItem = await getItemByPath(client, PATHS.vxaSiteTemplate, database);
  if (vxaSiteItem) {
    await appendToField(client, vxaSiteItem.itemId, 'Site Modules', setupResult.item.itemId, database);
  }

  // 4. Create "Add" item for datasource folder
  if (datasourceFolderId) {
    const addDataName = `Add ${renderingShortName} Folder Data Item`;
    const folderName = renderingShortName.endsWith('s')
      ? `Shared ${renderingShortName}`
      : `Shared ${renderingShortName}s`;

    await ensureItem(
      client,
      setupResult.item.path,
      addDataName,
      TEMPLATE_IDS.addItem,
      [
        { name: 'Location', value: ITEM_IDS.siteCollectionDataFolder },
        { name: 'Template', value: formatGuid(datasourceFolderId) },
        { name: 'Name', value: folderName },
      ],
      database
    );
  }

  // 5. Create "Add" item for rendering variant
  if (renderingVariantId) {
    const addVariantName = `Add ${renderingShortName} Variant`;
    await ensureItem(
      client,
      setupResult.item.path,
      addVariantName,
      TEMPLATE_IDS.addItem,
      [
        { name: 'Location', value: ITEM_IDS.siteCollectionVariantFolder },
        { name: 'Template', value: formatGuid(renderingVariantId) },
        { name: 'Name', value: renderingName },
      ],
      database
    );
  }

  logResult('createSiteSetupItems', {
    setupItemId: setupResult.item.itemId,
    hasDatasourceFolder: !!datasourceFolderId,
    hasRenderingVariant: !!renderingVariantId,
  });
}
