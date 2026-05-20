/**
 * Migration module barrel.
 *
 * Public API for the content migration framework.
 */

// Core types
export type {
  Locale,
  DataFormat,
  PhaseStatus,
  DefinitionRef,
  LocaleStrategy,
  LocaleInfo,
  SiteManifest,
  ExportDefinition,
  ExportSource,
  ExportLocaleStatus,
  ExportLocaleSummary,
  MigrationPlan,
  PlanTarget,
  TransformGroup,
  TransformRule,
  MatchingRule,
  ImportDefinition,
  ImportLogEntry,
} from './types';

// Connectors
export {
  registerConnector,
  createConnector,
  listConnectorTypes,
  HttpConnector,
  GraphQLConnector,
  BrowserConnector,
  DatabaseConnector,
} from './connectors';
export type {
  Connector,
  FetchConnector,
  PushConnector,
  ConnectorConfig,
  ConnectionStatus,
  FetchResult,
  PushResult,
  AnyAuthConfig,
} from './connectors';

// Export phase
export {
  createExportDefinition,
  crawlSite,
  getSitemapLinks,
  extractPageLinks,
  extractMediaUrls,
  loadExportDefinition,
  saveExportDefinition,
  listExportDefinitions,
  runExport,
  setMigrationBaseDir,
  getMigrationBaseDir,
  getSiteDir,
  getExportFilename,
  getExportPath,
  loadSiteManifest,
  saveSiteManifest,
  listSites,
  detectLocales,
} from './export';
export type { CrawlConfig, CrawlResult, CrawlProgress, CreateExportOptions, LocaleDetectionResult } from './export';

// Plan phase
export {
  createMigrationPlan,
  loadMigrationPlan,
  saveMigrationPlan,
  listMigrationPlans,
  analyzeExportForPlanning,
  getPlanFilename,
  getPlanPath,
} from './plan';
export type { CreatePlanOptions, ExportAnalysis } from './plan';

// Import phase
export {
  createImportDefinition,
  loadImportDefinition,
  saveImportDefinition,
  listImportDefinitions,
  runImport,
  getImportFilename,
  getImportPath,
} from './import';
export type { CreateImportOptions } from './import';

// Endpoint plugins
export {
  registerEndpointPlugin,
  getEndpointPlugin,
  listEndpointPlugins,
  SitecoreAuthoringPlugin,
  SitecoreMcpPlugin,
} from './endpoints';
export type { EndpointPlugin, TransformContext, TransformResult } from './endpoints';

// CLI registration
export { registerMigrationCommands } from './cli';
