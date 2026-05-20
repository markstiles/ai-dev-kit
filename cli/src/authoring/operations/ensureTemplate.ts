import { AuthoringClient } from '../client';
import {
  ItemTemplate,
  TemplateSectionInput,
  TemplateFieldInput,
  EnsureTemplateResult,
} from '../types';
import { getTemplateByPath } from './getTemplate';
import { createTemplate } from './createTemplate';
import { updateTemplate } from './createTemplate';
import { logOperation, logDecision, logResult } from '../logger';

const DEFAULT_DATABASE = 'master';

/**
 * Filter out fields that already exist on the template, returning only new fields.
 * Compares by field name (case-insensitive) within each section.
 */
function filterNewFields(
  sections: TemplateSectionInput[],
  existing: ItemTemplate
): TemplateSectionInput[] {
  const existingFieldNames = new Set(
    (existing.ownFields?.nodes ?? []).map((f) => f.name.toLowerCase())
  );

  const filtered: TemplateSectionInput[] = [];
  for (const section of sections) {
    const newFields = (section.fields ?? []).filter(
      (f) => !existingFieldNames.has((f.name ?? '').toLowerCase())
    );
    if (newFields.length > 0) {
      filtered.push({ ...section, fields: newFields });
    }
  }
  return filtered;
}

/**
 * Ensure a template exists at the given path. If it doesn't exist, create it.
 * If it exists and sections are provided, update the template with only new fields.
 *
 * This is the template-level equivalent of ensureItem — idempotent create-or-get
 * with optional updates.
 *
 * @param client       - The authoring GraphQL client
 * @param parentPath   - Full Sitecore path of the parent folder
 * @param name         - Template name
 * @param sections     - Optional sections with fields
 * @param options      - icon, baseTemplates, createStandardValuesItem, database
 */
export async function ensureTemplate(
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
): Promise<EnsureTemplateResult> {
  logOperation('ensureTemplate', { parentPath, name, sections, ...options });
  const database = options.database ?? DEFAULT_DATABASE;
  const fullPath = `${parentPath}/${name}`;

  // Check if the template already exists
  const existing = await getTemplateByPath(client, fullPath, database);
  if (existing) {
    logDecision('ensureTemplate', 'Template already exists, skipping creation', fullPath);
    // Template exists — update if sections provided, but only with new fields
    if (sections?.length) {
      const newSections = filterNewFields(sections, existing);
      if (newSections.length === 0) {
        logDecision('ensureTemplate', 'All fields already exist, skipping update', fullPath);
        logResult('ensureTemplate', { action: 'no-op', templateId: existing.templateId, fullName: existing.fullName });
        return { template: existing, created: false };
      }
      logDecision('ensureTemplate', 'Updating with new fields only', `${newSections.reduce((n, s) => n + (s.fields?.length ?? 0), 0)} new field(s)`);
      const updated = await updateTemplate(client, existing.templateId, {
        sections: newSections,
        icon: options.icon,
        baseTemplates: options.baseTemplates,
        createStandardValuesItem: options.createStandardValuesItem,
        database,
      });
      logResult('ensureTemplate', { action: 'updated', templateId: updated.templateId, fullName: updated.fullName });
      return { template: updated, created: false };
    }
    logResult('ensureTemplate', { action: 'no-op', templateId: existing.templateId, fullName: existing.fullName });
    return { template: existing, created: false };
  }

  logDecision('ensureTemplate', 'Template does not exist, creating', fullPath);
  // Template doesn't exist — create it
  const created = await createTemplate(client, parentPath, name, sections, options);
  logResult('ensureTemplate', { action: 'created', templateId: created.templateId, fullName: created.fullName });
  return { template: created, created: true };
}
