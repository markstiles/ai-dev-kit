import { AuthoringClient } from '../../client';
import { SitecoreItem } from '../../types';
import { ensureItem } from '../ensureItem';
import { setItemField } from '../updateItem';
import { logOperation, logDecision, logResult, logError } from '../../logger';
import { TEMPLATE_IDS } from '../../constants';
import {
  ContentPageDefinition,
  ContentPageResult,
  DatasourceItem,
  LayoutRendering,
} from './types';
import { buildLayoutXml, generateUid } from './layoutBuilder';
import {
  createDatasourceInstance,
  ensureDataFolder,
} from './createDatasourceInstance';
import {
  lookupPageTemplate,
  lookupRenderingByName,
  lookupDatasourceTemplate,
} from './lookups';

/**
 * Create a content page with optional datasource instances and layout XML.
 *
 * This is the primary orchestrator for content population. It:
 * 1. Resolves the page template (by name or ID)
 * 2. Creates the page item under the specified parent path
 * 3. Sets field values on the page
 * 4. Creates a Data folder and datasource instances if needed
 * 5. Builds the layout XML with rendering references and datasource associations
 * 6. Sets __Renderings and clears __Final Renderings on the page
 *
 * @param client - The authoring GraphQL client
 * @param parentPath - Full Sitecore path where the page should be created
 * @param definition - The page definition with fields and datasources
 * @param database - Target database (default: "master")
 * @returns Result containing the page, datasources, and layout XML
 */
export async function createContentPage(
  client: AuthoringClient,
  parentPath: string,
  definition: ContentPageDefinition,
  database: string = 'master'
): Promise<ContentPageResult> {
  logOperation('createContentPage', {
    parentPath,
    pageName: definition.name,
    pageTemplate: definition.pageTemplateName || definition.pageTemplateId,
    fieldCount: definition.fields?.length || 0,
    datasourceCount: definition.datasources?.length || 0,
  });

  // ─── Step 1: Resolve page template ─────────────────────────────
  let pageTemplateId = definition.pageTemplateId;

  if (!pageTemplateId && definition.pageTemplateName) {
    const lookup = lookupPageTemplate(definition.pageTemplateName);
    if (!lookup) {
      const err = new Error(
        `Page template "${definition.pageTemplateName}" not found in serialized files. ` +
        `Provide pageTemplateId directly or ensure the template is serialized.`
      );
      logError('createContentPage', err);
      throw err;
    }
    pageTemplateId = lookup.templateId;
    logDecision('createContentPage', 'Resolved page template', `${definition.pageTemplateName} → ${pageTemplateId}`);
  }

  if (!pageTemplateId) {
    const err = new Error('Either pageTemplateName or pageTemplateId must be provided');
    logError('createContentPage', err);
    throw err;
  }

  // ─── Step 2: Create the page item ─────────────────────────────
  const pageFields = (definition.fields || []).map(f => ({
    name: f.name,
    value: f.value,
  }));

  const pageResult = await ensureItem(
    client,
    parentPath,
    definition.name,
    pageTemplateId,
    pageFields.length > 0 ? pageFields : undefined,
    database
  );

  const pageItem = pageResult.item;
  logDecision('createContentPage', pageResult.created ? 'Page created' : 'Page already existed', pageItem.path);

  // ─── Step 3: Create datasource instances & build layout ────────
  const datasourceItems: DatasourceItem[] = [];
  const layoutRenderings: LayoutRendering[] = [];
  let dataFolder: SitecoreItem | undefined;

  if (definition.datasources && definition.datasources.length > 0) {
    // Ensure the Data folder exists
    dataFolder = await ensureDataFolder(client, pageItem.path, database);

    for (const dsDef of definition.datasources) {
      // Resolve the datasource template ID
      let dsTemplateId = dsDef.datasourceTemplateId;
      if (!dsTemplateId && dsDef.datasourceTemplatePath) {
        const dsLookup = lookupDatasourceTemplate(dsDef.datasourceTemplatePath);
        if (dsLookup) {
          dsTemplateId = dsLookup.templateId;
        }
      }

      if (!dsTemplateId) {
        logDecision('createContentPage', 'Skipping datasource — no template ID resolved', dsDef.name);
        continue;
      }

      // Create the datasource instance
      const dsItem = await createDatasourceInstance(
        client,
        dataFolder.path,
        dsDef.name,
        dsTemplateId,
        dsDef.fields,
        database
      );

      // Generate a UID for the rendering XML
      const renderingUid = generateUid();

      datasourceItems.push({
        item: dsItem,
        renderingId: dsDef.renderingId,
        renderingUid,
      });

      layoutRenderings.push({
        uid: renderingUid,
        renderingId: dsDef.renderingId,
        placeholderPath: dsDef.placeholderPath,
        parameters: dsDef.renderingParameters,
        datasourceId: dsItem.itemId,
      });
    }
  }

  // ─── Step 4: Build & set layout XML ────────────────────────────
  const layoutXml = layoutRenderings.length > 0
    ? buildLayoutXml({ renderings: layoutRenderings })
    : '';

  if (layoutXml) {
    await setItemField(client, pageItem.itemId, '__Renderings', layoutXml, database);
    // Clear __Final Renderings to prevent delta interaction
    await setItemField(client, pageItem.itemId, '__Final Renderings', '', database);
    logDecision('createContentPage', 'Layout XML set', `${layoutRenderings.length} rendering(s)`);
  }

  const result: ContentPageResult = {
    pageItem,
    dataFolder,
    datasourceItems,
    layoutXml,
  };

  logResult('createContentPage', {
    pageId: pageItem.itemId,
    pagePath: pageItem.path,
    datasourceCount: datasourceItems.length,
    hasLayout: layoutXml.length > 0,
  });

  return result;
}

/**
 * Create a test page for a ticket under the /Tests folder.
 *
 * This is a convenience wrapper that automatically places the page
 * under {siteContentPath}/Tests/{ticketKey}.
 *
 * @param client - The authoring GraphQL client
 * @param siteContentPath - The site content root (e.g. /sitecore/content/MySite/Home)
 * @param ticketKey - The Jira ticket key (e.g. "DRXMC-221") — used as the page name
 * @param definition - The page definition
 * @param database - Target database (default: "master")
 */
export async function createTestPage(
  client: AuthoringClient,
  siteContentPath: string,
  ticketKey: string,
  definition: ContentPageDefinition,
  database: string = 'master'
): Promise<ContentPageResult> {
  logOperation('createTestPage', { siteContentPath, ticketKey });

  // Ensure Tests folder exists
  await ensureItem(
    client,
    siteContentPath,
    'Tests',
    TEMPLATE_IDS.folder,
    undefined,
    database
  );

  const testsPath = `${siteContentPath}/Tests`;

  // Override the page name with the ticket key
  const testDef: ContentPageDefinition = {
    ...definition,
    name: ticketKey,
  };

  return createContentPage(client, testsPath, testDef, database);
}
