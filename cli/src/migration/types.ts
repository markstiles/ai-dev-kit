/**
 * Core types for the content migration framework.
 *
 * The migration pipeline has three phases:
 *   1. Export — pull data from a source system into local storage
 *   2. Plan   — design transformation rules that map exported data to target format
 *   3. Import — execute the plan, transforming and pushing data to a target system
 *
 * Each phase produces a JSON definition file stored in a site folder:
 *   migration/<site-slug>/
 *     export-definition.json             — site manifest
 *     export-<source>-<contentType>.json — export definitions
 *     plan-<contentType>.json            — migration plans
 *     import-<contentType>.json          — import definitions
 *     locales/<locale>/             — exported content (html/, media/ — created on demand)
 */

// ─── Common ──────────────────────────────────────────────────────────────────

/** ISO 639-1 language code with optional region, e.g. "en", "en-US", "fr-BE" */
export type Locale = string;

/** Supported data formats for stored export artifacts */
export type DataFormat = 'html' | 'json' | 'csv' | 'xml' | 'media' | 'screenshot';

/** Status of any pipeline phase */
export type PhaseStatus = 'pending' | 'in-progress' | 'completed' | 'failed' | 'partial';

/** A reference from one definition file to another (relative to the site folder) */
export interface DefinitionRef {
  /** Relative path to the referenced definition JSON (within the site folder) */
  path: string;
  /** Phase that produced the definition */
  phase: 'export' | 'plan' | 'import';
}

// ─── Site Manifest ───────────────────────────────────────────────────────────

/** How locales are expressed in URLs */
export type LocaleStrategy = 'path' | 'subdomain' | 'none';

/** Information about a single locale on a site */
export interface LocaleInfo {
  /** Locale code, e.g. "en", "en-US", "fr-BE" */
  code: Locale;
  /** Human-readable name, e.g. "French (Belgium)" */
  name?: string;
  /** URL path prefix for 'path' strategy, e.g. "/fr-be" */
  pathPrefix?: string;
  /** Subdomain for 'subdomain' strategy, e.g. "fr" */
  subdomain?: string;
  /** Whether this locale was auto-detected or manually added */
  detected: boolean;
}

/** Top-level site manifest — one per migration site folder (export-definition.json) */
export interface SiteManifest {
  /** Schema version */
  version: '1.0';
  /** URL-safe slug derived from domain, e.g. "driscolls-eu" */
  slug: string;
  /** Primary domain, e.g. "www.driscolls.eu" */
  domain: string;
  /** Protocol */
  protocol: 'http' | 'https';
  /** How locales are expressed in URLs */
  localeStrategy: LocaleStrategy;
  /** All locales detected or configured for this site */
  availableLocales: LocaleInfo[];
  /** Locale codes selected for export (subset of availableLocales) */
  exportLocales: Locale[];
  createdAt: string;
  updatedAt: string;
}

// ─── Export ──────────────────────────────────────────────────────────────────

/**
 * Export definition — stored as `export-<source>-<contentType>.json` in a site folder.
 *
 * Each export captures one content type from one source for the site.
 * The site's domain, protocol, and locale config come from export-definition.json.
 */
export interface ExportDefinition {
  /** Schema version for forward compatibility */
  version: '1.0';
  /** Unique identifier for this export */
  id: string;
  /** Human-readable name */
  name: string;
  /** When this export was created */
  createdAt: string;
  /** When this export was last updated */
  updatedAt: string;
  /** Overall status */
  status: PhaseStatus;

  /** The source system to export from */
  source: ExportSource;
  /** What content type this export captures, e.g. "pages", "media", "recipes" */
  contentType: string;
  /** Data formats to capture */
  formats: DataFormat[];
  /** Per-locale export status (keyed by locale code) */
  localeStatus: Record<Locale, ExportLocaleStatus>;
}

/** Source system connection details */
export interface ExportSource {
  /** Connector type used to access the source */
  connectorType: 'browser' | 'http' | 'graphql' | 'database' | 'mcp' | 'filesystem';
  /** Display name for the source system */
  name: string;
  /** Connection-specific configuration (no secrets — those come from env/credentials) */
  config: Record<string, unknown>;
  /** Environment variable names that hold credentials */
  credentialEnvVars?: string[];
}

/** Per-locale export status and summary */
export interface ExportLocaleStatus {
  /** Current status of this locale's export */
  status: PhaseStatus;
  /** Summary of what was captured */
  summary?: ExportLocaleSummary;
}

export interface ExportLocaleSummary {
  pageCount: number;
  mediaCount: number;
  screenshotCount: number;
  redirectCount: number;
  errors: string[];
}

// ─── Plan ────────────────────────────────────────────────────────────────────

/** Top-level migration plan — stored as JSON */
export interface MigrationPlan {
  /** Schema version */
  version: '1.0';
  /** Unique identifier */
  id: string;
  /** Human-readable name */
  name: string;
  createdAt: string;
  updatedAt: string;
  status: PhaseStatus;

  /** Reference to the export definition this plan is based on */
  exportRef: DefinitionRef;

  /** Target system for this migration */
  target: PlanTarget;
  /** Groups of transforms to execute */
  groups: TransformGroup[];
}

/** Target system the plan will push data to */
export interface PlanTarget {
  /** Connector type for the target */
  connectorType: 'graphql' | 'http' | 'mcp' | 'database';
  /** Display name */
  name: string;
  /** Endpoint plugin identifier (subfolder under endpoints/) */
  endpointPlugin: string;
  /** Plugin-specific config */
  config: Record<string, unknown>;
  /** Environment variable names for target credentials */
  credentialEnvVars?: string[];
}

/** A batch of related transforms that can be executed together */
export interface TransformGroup {
  /** Unique group id */
  id: string;
  /** Human-readable name, e.g. "Page content", "Enumeration items", "Media upload" */
  name: string;
  /** What type of content this group handles */
  contentType: 'pages' | 'components' | 'media' | 'enumerations' | 'taxonomy' | 'dictionary' | 'custom';
  /** Execution order (lower runs first) */
  order: number;
  /** Source data format */
  sourceFormat: DataFormat;
  /** Glob or path pattern to match source files */
  sourcePattern: string;
  /** Locale filter — if set, only process these locales */
  localeFilter?: Locale[];
  /** Transform rules */
  transforms: TransformRule[];
  /** Dependencies on other groups (by id) that must complete first */
  dependsOn?: string[];
  /**
   * How items in this group are matched against existing items in the target.
   * Endpoint plugins consult this to decide create-vs-update behavior.
   */
  matching?: MatchingRule;
  /** Status of this group */
  status: PhaseStatus;
}

/**
 * Defines how to locate an existing item in the target system.
 *
 * Strategies:
 *   - `slug`         — match by canonical URL slug (typical for pages)
 *   - `external-id`  — match by an external/source id stored on the target item
 *   - `codename`     — match by a deterministic codename derived from source content
 *   - `none`         — always create (no lookup)
 */
export interface MatchingRule {
  strategy: 'slug' | 'external-id' | 'codename' | 'none';
  /** JSON-path / selector that yields the match key from the source data */
  keySource?: string;
  /** Optional template applied to the resolved key before lookup, e.g. "page::{key}" */
  keyTemplate?: string;
  /** What to do if no match is found in the target */
  onMissing?: 'create' | 'skip' | 'fail';
}

/** A single transform rule describing how to map source data to target */
export interface TransformRule {
  /** Rule id */
  id: string;
  /** Human-readable description */
  description: string;
  /** Source field or selector */
  sourceSelector: string;
  /** Target field or path */
  targetField: string;
  /** Transform type */
  transformType: 'direct' | 'map' | 'extract' | 'lookup' | 'template' | 'custom';
  /** Additional config for the transform */
  config?: Record<string, unknown>;
}

// ─── Import ──────────────────────────────────────────────────────────────────

/** Top-level import definition — stored as JSON */
export interface ImportDefinition {
  /** Schema version */
  version: '1.0';
  /** Unique identifier */
  id: string;
  /** Human-readable name */
  name: string;
  createdAt: string;
  updatedAt: string;
  status: PhaseStatus;

  /** Reference to the migration plan */
  planRef: DefinitionRef;
  /** Which groups from the plan to execute (by id). Empty = all groups. */
  groupFilter?: string[];
  /** Which locales to import. Empty = all locales. */
  localeFilter?: Locale[];

  /** Target endpoint override (if different from plan target) */
  targetOverride?: PlanTarget;

  /**
   * If true, no mutations are performed against the target.
   * Endpoint plugins must short-circuit any write operations and return a
   * synthetic result so the agent can preview what *would* happen.
   */
  dryRun?: boolean;

  /**
   * Limit how much work the import does. Useful for test-batches.
   * - `perGroup`     — at most this many source files per transform group
   * - `total`        — at most this many total source files across the run
   * - `pageSlugs`    — restrict to source files matching one of these slugs
   *                    (matched as a substring of the source path)
   */
  limit?: {
    perGroup?: number;
    total?: number;
    pageSlugs?: string[];
  };

  /**
   * Path (relative to the site folder) where the most recent dry-run report
   * was written. Set automatically by the import manager when dryRun is true.
   */
  lastDryRunReport?: string;

  /** Execution log */
  log: ImportLogEntry[];
}

/** Log entry for a single import operation */
export interface ImportLogEntry {
  timestamp: string;
  groupId: string;
  ruleId?: string;
  action: string;
  sourcePath?: string;
  targetPath?: string;
  status: 'success' | 'failed' | 'skipped';
  message?: string;
}
