import { AuthoringClient } from '../client';
import { GET_TEMPLATE_BY_PATH, GET_TEMPLATE_BY_ID } from '../graphql';
import { ItemTemplate, ItemTemplateResponse } from '../types';
import { logOperation, logDecision, logResult, logError } from '../logger';

const DEFAULT_DATABASE = 'master';
const TEMPLATES_ROOT = '/sitecore/templates/';

/**
 * Normalize a template path to the fullName format the API expects.
 * The itemTemplate query uses "path" but expects the template's fullName,
 * which is the path without the "/sitecore/templates/" prefix.
 *
 * Accepts either:
 *   "/sitecore/templates/Feature/VXA/MyTemplate" → "Feature/VXA/MyTemplate"
 *   "Feature/VXA/MyTemplate" → unchanged
 */
function toTemplatePath(templatePath: string): string {
  if (templatePath.toLowerCase().startsWith(TEMPLATES_ROOT.toLowerCase())) {
    return templatePath.substring(TEMPLATES_ROOT.length);
  }
  return templatePath;
}

/**
 * Get a template by its full Sitecore path or fullName.
 * Returns null if the template does not exist.
 *
 * Accepts both formats:
 *   "/sitecore/templates/Feature/VXA/MyTemplate"
 *   "Feature/VXA/MyTemplate"
 */
export async function getTemplateByPath(
  client: AuthoringClient,
  templatePath: string,
  database: string = DEFAULT_DATABASE
): Promise<ItemTemplate | null> {
  logOperation('getTemplateByPath', { templatePath, database });
  const path = toTemplatePath(templatePath);
  try {
    const result = await client.execute<ItemTemplateResponse>(GET_TEMPLATE_BY_PATH, {
      database,
      path,
    });
    const template = result.itemTemplate ?? null;
    logDecision('getTemplateByPath', template ? 'Template found' : 'Template not found', templatePath);
    if (template) logResult('getTemplateByPath', { templateId: template.templateId, fullName: template.fullName });
    return template;
  } catch (error) {
    // The API throws when a template doesn't exist rather than returning null
    if ((error as Error).message?.includes("doesn't exist")) {
      logDecision('getTemplateByPath', 'Template not found (API threw error)', templatePath);
      return null;
    }
    logError('getTemplateByPath', error as Error);
    throw error;
  }
}

/**
 * Get a template by its GUID.
 * Returns null if the template does not exist.
 */
export async function getTemplateById(
  client: AuthoringClient,
  templateId: string,
  database: string = DEFAULT_DATABASE
): Promise<ItemTemplate | null> {
  logOperation('getTemplateById', { templateId, database });
  try {
    const result = await client.execute<ItemTemplateResponse>(GET_TEMPLATE_BY_ID, {
      database,
      templateId,
    });
    const template = result.itemTemplate ?? null;
    logDecision('getTemplateById', template ? 'Template found' : 'Template not found', templateId);
    return template;
  } catch (error) {
    if ((error as Error).message?.includes("doesn't exist")) {
      logDecision('getTemplateById', 'Template not found (API threw error)', templateId);
      return null;
    }
    logError('getTemplateById', error as Error);
    throw error;
  }
}
