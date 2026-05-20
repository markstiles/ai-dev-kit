import { SitecoreItem } from '../../types';

// ─── Layout Builder Types ──────────────────────────────────────────

/** A rendering entry within a layout XML definition */
export interface LayoutRendering {
  /** Unique ID for this rendering instance (auto-generated if omitted) */
  uid?: string;
  /** Rendering item ID (s:id) — the rendering definition GUID */
  renderingId: string;
  /** Placeholder path (s:ph) — e.g. "headless-main" or "/headless-main/container-fullwidth-1" */
  placeholderPath: string;
  /** Rendering parameters as key-value pairs (will be encoded into s:par) */
  parameters?: Record<string, string>;
  /** Datasource item ID to reference (added to s:ds if provided) */
  datasourceId?: string;
  /** Position hint — "first" adds p:before="*", otherwise p:after="*[1=2]" */
  position?: 'first' | 'append';
}

/** Options for building a layout XML string */
export interface LayoutBuildOptions {
  /** The renderings to place in the layout */
  renderings: LayoutRendering[];
}

// ─── Content Population Types ──────────────────────────────────────

/** A field value to set on a content item */
export interface ContentFieldValue {
  /** Sitecore field name */
  name: string;
  /** Value to set — for reference fields, use pipe-delimited GUIDs */
  value: string;
}

/** Definition for a datasource instance to create */
export interface DatasourceInstanceDefinition {
  /** Display name for the datasource item */
  name: string;
  /** Path to the datasource template in Sitecore */
  datasourceTemplatePath?: string;
  /** GUID of the datasource template */
  datasourceTemplateId?: string;
  /** Rendering item ID (GUID) that this datasource is for */
  renderingId: string;
  /** Placeholder path where the rendering should be placed */
  placeholderPath: string;
  /** Rendering parameters as key-value pairs */
  renderingParameters?: Record<string, string>;
  /** Field values to populate on the datasource instance */
  fields: ContentFieldValue[];
}

/** Definition for a content page to create */
export interface ContentPageDefinition {
  /** Page name (used as item name) */
  name: string;
  /** Page template name (looked up to resolve the template ID) */
  pageTemplateName?: string;
  /** Page template ID (used directly if provided; takes precedence over name) */
  pageTemplateId?: string;
  /** Field values to set on the page item */
  fields?: ContentFieldValue[];
  /** Datasource instances to create under the page's Data folder */
  datasources?: DatasourceInstanceDefinition[];
}

/** Result of creating a content page with its components */
export interface ContentPageResult {
  /** The created page item */
  pageItem: SitecoreItem;
  /** The Data folder under the page (if datasources were created) */
  dataFolder?: SitecoreItem;
  /** Datasource items created under the Data folder */
  datasourceItems: DatasourceItem[];
  /** The final __Renderings layout XML set on the page */
  layoutXml: string;
}

/** A created datasource item with its rendering association */
export interface DatasourceItem {
  /** The created Sitecore item */
  item: SitecoreItem;
  /** The rendering ID this datasource is associated with */
  renderingId: string;
  /** The rendering UID assigned in the layout XML */
  renderingUid: string;
}

// ─── Lookup Types ──────────────────────────────────────────────────

/** Result of looking up a rendering from serialized files */
export interface RenderingLookupResult {
  /** Rendering item ID */
  renderingId: string;
  /** Rendering name */
  name: string;
  /** Datasource template path (if any) */
  datasourceTemplatePath?: string;
  /** Parameters template ID (if any) */
  parametersTemplateId?: string;
  /** Component name (Next.js componentName field) */
  componentName?: string;
}

/** Result of looking up a template from serialized files */
export interface TemplateLookupResult {
  /** Template item ID */
  templateId: string;
  /** Template name */
  name: string;
  /** Template path */
  path: string;
}

// ─── Content Plan Types (placeholder for content migration) ────────

/** A prepared content plan from the content migration agent */
export interface ContentPlan {
  /** Plan name/identifier */
  name: string;
  /** Site content path root */
  siteContentPath: string;
  /** Pages to create */
  pages: ContentPageDefinition[];
}
