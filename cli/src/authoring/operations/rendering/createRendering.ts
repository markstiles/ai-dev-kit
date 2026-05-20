import { AuthoringClient } from '../../client';
import { SitecoreItem, FieldValueInput } from '../../types';
import { ensureItem } from '../ensureItem';
import { setItemField } from '../updateItem';
import { logOperation, logResult } from '../../logger';
import {
  TEMPLATE_IDS,
  RESOLVERS,
} from '../../constants';
import { formatGuid } from '../../utils';
import { RenderingOtherProperty } from './types';

/**
 * Creates the rendering definition item with all its field configurations.
 * Mirrors the SPE Create-Rendering function.
 */
export async function createRendering(
  client: AuthoringClient,
  renderingGroup: string,
  renderingName: string,
  renderingPath: string,
  otherProperties: RenderingOtherProperty[],
  parametersTemplateId: string,
  datasourceLocation: string,
  datasourceTemplateId: string,
  graphQLQuery: string,
  renderingContentsResolverName: string,
  icon: string = '',
  database: string = 'master'
): Promise<SitecoreItem> {
  logOperation('createRendering', {
    renderingGroup,
    renderingName,
    renderingPath,
    icon,
  });

  const displayName = renderingName.replace(/^VXA /, '');

  // 1. Ensure rendering folder
  const renderingFolderResult = await ensureItem(
    client,
    renderingPath,
    renderingGroup,
    TEMPLATE_IDS.renderingFolder,
    [{ name: '__Display name', value: displayName.replace(renderingName, renderingGroup).replace(/^VXA /, '') }],
    database
  );
  // Fix the display name for the folder
  const folderDisplayName = renderingGroup.replace(/^VXA /, '');
  await setItemField(client, renderingFolderResult.item.itemId, '__Display name', folderDisplayName, database);

  // 2. Build component name: "VXA My Component" → "VxaMyComponent"
  const componentName = renderingName.replace('VXA', 'Vxa').replace(/[\s-]/g, '');

  // 3. Build other properties as querystring
  const otherPropertiesString = otherProperties
    .map(p => `${p.key}=${p.value}`)
    .join('&');

  // 4. Resolve rendering contents resolver GUID
  const resolverGuid = renderingContentsResolverName
    ? (RESOLVERS[renderingContentsResolverName] ?? '')
    : '';

  // 5. Build fields for the rendering item
  const fields: FieldValueInput[] = [
    { name: '__Display name', value: displayName },
    { name: '__Icon', value: icon },
    { name: 'componentName', value: componentName },
    { name: 'OtherProperties', value: otherPropertiesString },
    { name: 'Parameters Template', value: parametersTemplateId ? formatGuid(parametersTemplateId) : '' },
    { name: 'Datasource Location', value: datasourceLocation },
  ];

  if (datasourceTemplateId) {
    fields.push({ name: 'Datasource Template', value: datasourceTemplateId });
  }

  if (graphQLQuery) {
    fields.push({ name: 'ComponentQuery', value: graphQLQuery });
  }

  if (resolverGuid) {
    fields.push({ name: 'Rendering Contents Resolver', value: resolverGuid });
  }

  // 6. Create the rendering item
  const renderingResult = await ensureItem(
    client,
    renderingFolderResult.item.path,
    renderingName,
    TEMPLATE_IDS.rendering,
    fields,
    database
  );

  logResult('createRendering', {
    renderingItemId: renderingResult.item.itemId,
    componentName,
    resolver: renderingContentsResolverName || '(none)',
  });

  return renderingResult.item;
}
