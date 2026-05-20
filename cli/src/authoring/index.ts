export { registerAuthoringCommands } from './cli';
export { createAuthoringClient, resolveConfig } from './client';
export type { AuthoringClient, AuthoringClientConfig } from './client';

export {
  // Item operations
  getItemByPath,
  getItemById,
  getItemChildren,
  getFieldValue,
  createItem,
  updateItemFields,
  setItemField,
  deleteItemByPath,
  deleteItemById,
  deleteItemVersion,
  ensureItem,
  // Template operations
  getTemplateByPath,
  getTemplateById,
  createTemplate,
  updateTemplate,
  createTemplateFolder,
  deleteTemplate,
  ensureTemplate,
  // Media operations
  getMediaByPath,
  getMediaById,
  uploadMedia,
  downloadFile,
  // Rendering operations (high-level composites)
  createDatasourceTemplate,
  createDatasourceBranchTemplate,
  createDatasourceFolderTemplate,
  createRenderingParametersTemplate,
  createRenderingVariant,
  createSiteSetupItems,
  createRendering,
  addRenderingToPlaceholderSettings,
  createDictionaryEntries,
  // Content population operations
  buildLayoutXml,
  buildEmptyLayout,
  buildSingleComponentLayout,
  generateUid,
  encodeRenderingParameters,
  CONTAINER_RENDERING_ID,
  createContentPage,
  createTestPage,
  createDatasourceInstance,
  ensureDataFolder,
  ensureDatasourceSubfolder,
  lookupRenderingByComponentName,
  lookupRenderingByName,
  lookupPageTemplate,
  lookupDatasourceTemplate,
  lookupDatasourceTemplateByName,
} from './operations';

export { formatGuid } from './utils';
export * from './types';
export * from './constants';
