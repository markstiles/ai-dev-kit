import { AuthoringClient } from '../../client';
import { SitecoreItem } from '../../types';
import { ensureTemplate } from '../ensureTemplate';
import { getItemByPath } from '../getItem';
import { setItemField } from '../updateItem';
import { logOperation, logResult } from '../../logger';
import { formatGuid } from '../../utils';
import { ensureTemplateFolderGroup } from './helpers';

/**
 * Creates a datasource folder template with insert options pointing to the datasource template.
 * Mirrors the SPE Create-DatasourceFolderTemplate function.
 */
export async function createDatasourceFolderTemplate(
  client: AuthoringClient,
  renderingGroup: string,
  datasourceFolderName: string,
  datasourceFolderPath: string,
  datasourceTemplateId: string,
  database: string = 'master'
): Promise<SitecoreItem> {
  logOperation('createDatasourceFolderTemplate', {
    renderingGroup,
    datasourceFolderName,
    datasourceFolderPath,
    datasourceTemplateId,
  });

  // 1. Ensure group folder
  const groupFolder = await ensureTemplateFolderGroup(client, datasourceFolderPath, renderingGroup, database);
  const displayName = datasourceFolderName.replace(/^VXA /, '');

  // 2. Create folder template with standard values
  const templateResult = await ensureTemplate(client, groupFolder.path, datasourceFolderName, undefined, {
    icon: 'office/32x32/folder_network.png',
    createStandardValuesItem: true,
    database,
  });

  // 3. Set display name
  await setItemField(client, templateResult.template.templateId, '__Display name', displayName, database);

  // 4. Set insert options on standard values
  if (datasourceTemplateId) {
    const svPath = `${groupFolder.path}/${datasourceFolderName}/__Standard Values`;
    const svItem = await getItemByPath(client, svPath, database);
    if (svItem) {
      await setItemField(client, svItem.itemId, '__Masters', formatGuid(datasourceTemplateId), database);
    }
  }

  const result: SitecoreItem = {
    itemId: templateResult.template.templateId,
    name: templateResult.template.name,
    path: templateResult.template.fullName,
  };

  logResult('createDatasourceFolderTemplate', {
    templateId: result.itemId,
    path: result.path,
  });

  return result;
}
