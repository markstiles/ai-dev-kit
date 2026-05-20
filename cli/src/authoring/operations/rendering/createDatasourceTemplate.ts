import { AuthoringClient } from '../../client';
import { SitecoreItem, FieldValueInput, TemplateSectionInput } from '../../types';
import { ensureTemplate } from '../ensureTemplate';
import { getItemByPath } from '../getItem';
import { updateItemFields, setItemField } from '../updateItem';
import { logOperation, logDecision, logResult } from '../../logger';
import {
  ITEM_IDS,
  BASE_FIELD_TEMPLATES,
  REQUIRED_VALIDATION_FIELDS,
} from '../../constants';
import { formatGuid } from '../../utils';
import { RenderingFieldDefinition, DatasourceTemplateResult } from './types';
import { getMatchingBaseTemplates, ensureTemplateFolderGroup, appendToField } from './helpers';

/**
 * Creates a datasource template with sections, fields, base template inheritance,
 * and standard values. Mirrors the SPE Create-DatasourceTemplate function.
 *
 * @param client              - The authoring GraphQL client
 * @param renderingGroup      - Rendering group name (e.g. "VXA Body Content")
 * @param datasourceName      - Datasource template name (e.g. "VXA Summary")
 * @param datasourcePath      - Base path for datasource templates
 * @param datasourceDefinition - Array of field definitions
 * @param icon                - Icon path
 * @param managedItemId       - If set, the managed item template ID for insert options
 * @param database            - Target database
 */
export async function createDatasourceTemplate(
  client: AuthoringClient,
  renderingGroup: string,
  datasourceName: string,
  datasourcePath: string,
  datasourceDefinition: RenderingFieldDefinition[],
  icon: string = '',
  managedItemId?: string,
  database: string = 'master'
): Promise<DatasourceTemplateResult> {
  logOperation('createDatasourceTemplate', { renderingGroup, datasourceName, datasourcePath, icon, managedItemId });

  // 1. Ensure group folder
  const groupFolder = await ensureTemplateFolderGroup(client, datasourcePath, renderingGroup, database);
  const displayName = datasourceName.replace(/^VXA /, '');

  // 2. Match base templates
  const baseMatch = getMatchingBaseTemplates(BASE_FIELD_TEMPLATES, datasourceDefinition);
  const hasManagedItems = !!managedItemId;

  const baseTemplateIds: string[] = [ITEM_IDS.standardTemplate];
  if (hasManagedItems) {
    baseTemplateIds.push(ITEM_IDS.horizonDatasourceGrouping);
  }
  baseTemplateIds.push(...baseMatch.baseTemplateIds);

  // 3. Build sections from field definitions (skip fields covered by base templates)
  const sectionMap = new Map<string, TemplateSectionInput>();
  for (const field of datasourceDefinition) {
    if (baseMatch.baseFieldNames.includes(field.name)) {
      logDecision('createDatasourceTemplate', `Skipping field "${field.name}" — inherited from base template`, field.name);
      continue;
    }

    if (!sectionMap.has(field.section)) {
      sectionMap.set(field.section, { name: field.section, fields: [] });
    }
    const section = sectionMap.get(field.section)!;
    section.fields!.push({
      name: field.name,
      title: field.title,
      type: field.fieldType,
      source: field.fieldSource || undefined,
    });
  }

  const sections = Array.from(sectionMap.values());

  // 4. Create the template (always create standard values)
  const templateResult = await ensureTemplate(client, groupFolder.path, datasourceName, sections, {
    icon,
    baseTemplates: baseTemplateIds,
    createStandardValuesItem: true,
    database,
  });
  const templateItem = templateResult.template;

  // 5. Set the display name
  await setItemField(client, templateItem.templateId, '__Display name', displayName, database);

  // 6. Set required field validators
  for (const field of datasourceDefinition) {
    if (field.required) {
      // Need to find the field item and set validation
      const fieldPath = `${datasourcePath}/${renderingGroup}/${datasourceName}/${field.section}/${field.name}`;
      const fieldItem = await getItemByPath(client, fieldPath, database);
      if (fieldItem) {
        for (const validationField of REQUIRED_VALIDATION_FIELDS) {
          await appendToField(client, fieldItem.itemId, validationField, ITEM_IDS.required, database);
        }
      }
    }
  }

  // 7. Handle standard values (always created)
  let standardValuesItem: SitecoreItem | undefined;
  {
    const svPath = `${datasourcePath}/${renderingGroup}/${datasourceName}/__Standard Values`;
    standardValuesItem = await getItemByPath(client, svPath, database) ?? undefined;

    if (standardValuesItem) {
      // Set insert options if managed items
      if (managedItemId) {
        await setItemField(client, standardValuesItem.itemId, '__Masters', formatGuid(managedItemId), database);
      }

      // Set default values
      const defaults = datasourceDefinition.filter(f => f.defaultValue != null && f.defaultValue !== '');
      if (defaults.length > 0) {
        const fieldValues: FieldValueInput[] = defaults.map(f => ({
          name: f.name,
          value: f.defaultValue!,
        }));
        await updateItemFields(client, standardValuesItem.itemId, fieldValues, database);
      }
    }
  }

  logResult('createDatasourceTemplate', {
    templateId: templateItem.templateId,
    fullName: templateItem.fullName,
    baseTemplates: baseTemplateIds.length,
    fieldsCreated: datasourceDefinition.length - baseMatch.baseFieldNames.length,
    fieldsSkipped: baseMatch.baseFieldNames.length,
  });

  // Return as SitecoreItem shape for downstream use
  const itemResult: SitecoreItem = {
    itemId: templateItem.templateId,
    name: templateItem.name,
    path: templateItem.fullName,
  };
  return { templateItem: itemResult, standardValuesItem };
}
