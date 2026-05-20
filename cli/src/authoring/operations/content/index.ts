// ─── Content Population Types ──────────────────────────────────────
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
} from './types';

// ─── Layout Builder ───────────────────────────────────────────────
export {
  buildLayoutXml,
  buildEmptyLayout,
  buildSingleComponentLayout,
  generateUid,
  encodeRenderingParameters,
  CONTAINER_RENDERING_ID,
} from './layoutBuilder';

// ─── Content Creation ──────────────────────────────────────────────
export {
  createContentPage,
  createTestPage,
} from './createContentPage';

export {
  createDatasourceInstance,
  ensureDataFolder,
  ensureDatasourceSubfolder,
} from './createDatasourceInstance';

// ─── Serialization Lookups ─────────────────────────────────────────
export {
  lookupRenderingByComponentName,
  lookupRenderingByName,
  lookupPageTemplate,
  lookupDatasourceTemplate,
  lookupDatasourceTemplateByName,
} from './lookups';
