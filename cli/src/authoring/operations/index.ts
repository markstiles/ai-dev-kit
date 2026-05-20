// Item operations
export { getItemByPath, getItemById, getItemChildren, getFieldValue } from './getItem';
export { createItem } from './createItem';
export { updateItemFields, setItemField } from './updateItem';
export { deleteItemByPath, deleteItemById, deleteItemVersion } from './deleteItem';
export { ensureItem } from './ensureItem';

// Template operations
export { getTemplateByPath, getTemplateById } from './getTemplate';
export { createTemplate, updateTemplate, createTemplateFolder, deleteTemplate } from './createTemplate';
export { ensureTemplate } from './ensureTemplate';

// Media operations
export { getMediaByPath, getMediaById } from './getMedia';
export { uploadMedia } from './uploadMedia';
export { downloadFile } from './downloadFile';

// Rendering operations (high-level composites)
export {
  createDatasourceTemplate,
  createDatasourceBranchTemplate,
  createDatasourceFolderTemplate,
  createRenderingParametersTemplate,
  createRenderingVariant,
  createSiteSetupItems,
  createRendering,
  addRenderingToPlaceholderSettings,
  createDictionaryEntries,
} from './rendering/index';

export type {
  RenderingFieldDefinition,
  RenderingOtherProperty,
  DatasourceTemplateResult,
  BranchTemplateResult,
  RenderingResult,
  DictionaryEntryDefinition,
} from './rendering/index';

// Content population operations
export {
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
} from './content/index';

export type {
  LayoutRendering,
  LayoutBuildOptions,
  ContentFieldValue,
  DatasourceInstanceDefinition,
  ContentPageDefinition,
  ContentPageResult,
  DatasourceItem,
  RenderingLookupResult,
  TemplateLookupResult,
  ContentPlan,
} from './content/index';
