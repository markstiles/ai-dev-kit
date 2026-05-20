import { AuthoringClient } from '../../client';
import { SitecoreItem, FieldValueInput, TemplateSectionInput } from '../../types';
import { ensureItem } from '../ensureItem';
import { ensureTemplate } from '../ensureTemplate';
import { getItemByPath } from '../getItem';
import { updateItemFields } from '../updateItem';
import { logOperation, logDecision, logResult } from '../../logger';
import {
  TEMPLATE_IDS,
  ITEM_IDS,
  BASE_RENDERING_TEMPLATES,
  REQUIRED_VALIDATION_FIELDS,
} from '../../constants';
import { RenderingFieldDefinition } from './types';
import { getMatchingBaseTemplates, appendToField } from './helpers';

/**
 * Creates a rendering parameters template with base template matching.
 * Mirrors the SPE Create-RenderingParametersTemplate function.
 */
export async function createRenderingParametersTemplate(
  client: AuthoringClient,
  renderingGroup: string,
  renderingParametersName: string,
  renderingParametersPath: string,
  renderingParametersDefinition: RenderingFieldDefinition[],
  hasVariant: boolean = false,
  database: string = 'master'
): Promise<SitecoreItem> {
  logOperation('createRenderingParametersTemplate', {
    renderingGroup,
    renderingParametersName,
    renderingParametersPath,
    hasVariant,
  });

  // 1. Ensure group folder and "Rendering Parameters" sub-folder
  const groupFolderResult = await ensureItem(
    client,
    renderingParametersPath,
    renderingGroup,
    TEMPLATE_IDS.templateFolder,
    undefined,
    database
  );
  const paramsFolderResult = await ensureItem(
    client,
    groupFolderResult.item.path,
    'Rendering Parameters',
    TEMPLATE_IDS.templateFolder,
    undefined,
    database
  );

  // 2. Match base rendering templates
  const baseMatch = getMatchingBaseTemplates(BASE_RENDERING_TEMPLATES, renderingParametersDefinition);
  const templateName = renderingParametersName.replace(/^VXA /, '');

  const baseTemplateIds: string[] = [ITEM_IDS.vxaBaseRenderingParameters];
  if (hasVariant) {
    baseTemplateIds.push(ITEM_IDS.sxaBaseRenderingVariant);
  }
  baseTemplateIds.push(...baseMatch.baseTemplateIds);

  // 3. Build sections from definitions (skip inherited fields)
  const sectionMap = new Map<string, TemplateSectionInput>();
  for (const field of renderingParametersDefinition) {
    if (baseMatch.baseFieldNames.includes(field.name)) {
      logDecision('createRenderingParametersTemplate', `Skipping inherited field "${field.name}"`, field.name);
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
  const hasDefaults = renderingParametersDefinition.some(f => f.defaultValue != null && f.defaultValue !== '');

  // 4. Create the template (always create standard values)
  const templateResult = await ensureTemplate(client, paramsFolderResult.item.path, templateName, sections, {
    icon: 'sxa/16x16/container.png',
    baseTemplates: baseTemplateIds,
    createStandardValuesItem: true,
    database,
  });

  // 5. Set defaults on standard values if any
  if (hasDefaults) {
    const svPath = `${paramsFolderResult.item.path}/${templateName}/__Standard Values`;
    const svItem = await getItemByPath(client, svPath, database);
    if (svItem) {
      const defaults = renderingParametersDefinition.filter(f => f.defaultValue != null && f.defaultValue !== '');
      const fieldValues: FieldValueInput[] = defaults.map(f => ({
        name: f.name,
        value: f.defaultValue!,
      }));
      await updateItemFields(client, svItem.itemId, fieldValues, database);
    }
  }

  // 6. Set required validators
  for (const field of renderingParametersDefinition) {
    if (field.required) {
      const fieldPath = `${paramsFolderResult.item.path}/${templateName}/${field.section}/${field.name}`;
      const fieldItem = await getItemByPath(client, fieldPath, database);
      if (fieldItem) {
        for (const validationField of REQUIRED_VALIDATION_FIELDS) {
          await appendToField(client, fieldItem.itemId, validationField, ITEM_IDS.required, database);
        }
      }
    }
  }

  const result: SitecoreItem = {
    itemId: templateResult.template.templateId,
    name: templateResult.template.name,
    path: templateResult.template.fullName,
  };

  logResult('createRenderingParametersTemplate', {
    templateId: result.itemId,
    path: result.path,
    baseTemplates: baseTemplateIds.length,
    fieldsCreated: renderingParametersDefinition.length - baseMatch.baseFieldNames.length,
    fieldsSkipped: baseMatch.baseFieldNames.length,
  });

  return result;
}
