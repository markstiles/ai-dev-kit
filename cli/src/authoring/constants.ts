/**
 * Well-known Sitecore template IDs (ported from powershell/spe/sitecore module/properties).
 *
 * These are the system and VXA template GUIDs used when creating items.
 * The naming convention drops the PowerShell `$` prefix and uses camelCase.
 */

// ─── System Templates ────────────────────────────────────────────────
export const TEMPLATE_IDS = {
  /** Rendering Folder template */
  renderingFolder: '{7EE0975B-0698-493E-B3A2-0B2EF33D0522}',
  /** JSON Rendering template */
  rendering: '{04646A89-996F-4EE7-878A-FFDBF1F0EF0D}',

  /** Branch Folder template */
  branchFolder: '{85ADBF5B-E836-4932-A333-FE0F9FA1ED1E}',
  /** Branch Template template */
  branch: '{35E75C72-4985-4E09-88C3-0EAC6CD1E64F}',

  /** Template Folder template */
  templateFolder: '{0437FEE2-44C9-46A6-ABE9-28858D9FEE8C}',
  /** Template template */
  template: '{AB86861A-6030-46C5-B394-E8F99E8B87DB}',
  /** Template Section template */
  templateSection: '{E269FBB5-3750-427A-9149-7AA950B49301}',
  /** Template Field template */
  field: '{455A3E98-A627-4B40-8035-E683A0331AC7}',

  /** Placeholder Settings Folder template */
  placeholderSettingsFolder: '{C3B037A0-46E5-4B67-AC7A-A144B962A56F}',
  /** Placeholder Settings template */
  placeholderSettings: '{5C547D4E-7111-4995-95B0-6B561751BF2E}',

  /** Media Folder template */
  mediaFolder: '{FE5DD826-48C6-436D-B87A-7C4210C7413B}',
  /** Common Folder template */
  folder: '{A87A00B1-E6DB-45AB-8B54-636FEC3B5523}',

  /** Dictionary Folder template */
  dictionaryFolder: '{267D9AC7-5D85-4E9D-AF89-99AB296CC218}',
  /** Dictionary Entry template */
  dictionaryEntry: '{6D1CD897-1936-4A3A-A511-289A94C2A7B1}',

  // ─── SXA Templates ──────────────────────────────────────────────
  /** Local Data Folder template */
  localDataFolder: '{1C82E550-EBCD-4E5D-8ABD-D50D0809541E}',
  /** Partial Design template */
  partialDesign: '{FD2059FD-6043-4DFE-8C04-E2437CE87634}',
  /** Page Design template */
  pageDesign: '{1105B8F8-1E00-426B-BF1F-C840742D827B}',
  /** Site Setup Root template */
  siteSetupRoot: '{BED31D6F-D968-45A9-B54E-12D7F977D861}',
  /** Add Item template */
  addItem: '{3AEA335C-D06D-45B1-841A-CBC8D2D1CE40}',
  /** Headless Variants template */
  headlessVariants: '{49C111D0-6867-4798-A724-1F103166E6E9}',
  /** Variant Definition template */
  variantDefinition: '{4D50CDAE-C2D9-4DE8-B080-8F992BFB1B55}',

  // ─── Enumeration / Taxonomy Templates ────────────────────────────
  /** Enumeration Folder template */
  enumFolder: '{64417ED1-E70E-4A9E-A8CA-637DCF9D19DB}',
  /** Enumeration Item template */
  enumItem: '{D060EC1A-B7CB-4F6B-A8AE-668E1A3CD081}',
  /** Taxonomy Folder template */
  taxonomyFolder: '{814F256E-48D2-401E-820D-48FE3B13EAB5}',
  /** Taxonomy Item template */
  taxonomyItem: '{2BA9F31C-6F86-46E9-99AB-4D264DE192F2}',
} as const;

// ─── Well-Known Item IDs ─────────────────────────────────────────────
export const ITEM_IDS = {
  /** Validation required marker */
  required: '{59D4EE10-627C-4FD3-A964-61A88B092CBC}',

  /** Standard Template base */
  standardTemplate: '{1930BBEB-7805-471A-A3BE-4858AC7CF696}',
  /** JSS Base Page template */
  jssBasePage: '{47151711-26CA-434E-8132-D3E0B7D26683}',
  /** VXA Base Rendering Parameters template */
  vxaBaseRenderingParameters: '{745A0AD2-F173-47A3-B4A6-AD29A4D12938}',
  /** SXA Base Rendering Variant template */
  sxaBaseRenderingVariant: '{A9F8A74E-5F7D-4506-8661-B08E7B9A7B91}',
  /** Horizon Datasource Grouping template (enables "Manage Items" in Pages) */
  horizonDatasourceGrouping: '{D0F6BE14-2A2D-4C56-ACB5-80CAA573B8E2}',

  // ─── SXA Site Collection Branch IDs ────────────────────────────────
  /** Site collection Data folder location for site setup add items */
  siteCollectionDataFolder: '{BA2F959D-A614-4C92-8B57-F1FC1A323ABE}',
  /** Site collection Variant folder location for site setup add items */
  siteCollectionVariantFolder: '{C6F65339-F4DA-40FA-88D1-E1ECFFD54B91}',
  /** VXA site setup dependencies value */
  siteSetupDependencies: '{24EC97FA-F22A-404E-BC39-9B0673D46271}',
} as const;

// ─── Sitecore Paths ──────────────────────────────────────────────────
export const PATHS = {
  // Root
  content: '/sitecore/content',
  layout: '/sitecore/layout',
  mediaLibrary: '/sitecore/media library',
  system: '/sitecore/system',
  templates: '/sitecore/templates',

  // Layout sub-paths
  layouts: '/sitecore/layout/Layouts',
  renderings: '/sitecore/layout/Renderings',
  placeholderSettings: '/sitecore/layout/Placeholder Settings',

  // System sub-paths
  dictionary: '/sitecore/system/Dictionary',

  // Template sub-paths
  branchTemplates: '/sitecore/templates/Branches',

  // VXA-specific paths
  vxaSettings: '/sitecore/system/Settings/Feature/Velir Experience Accelerator',
  vxaPlaceholderSettings: '/sitecore/layout/Placeholder Settings/Project/Velir Experience Accelerator/VXA Pages',
  vxaMedia: '/sitecore/media library/Project',
  vxaSiteSetup: '/sitecore/system/Settings/Feature/Velir Experience Accelerator/VXA Site/VXA Site Setup',
  vxaRenderings: '/sitecore/layout/Renderings/Feature/Velir Experience Accelerator',
  vxaDatasourceTemplates: '/sitecore/templates/Feature/Velir Experience Accelerator',
  vxaBranchTemplates: '/sitecore/templates/Branches/Feature/Velir Experience Accelerator',
  vxaPageBranchTemplates: '/sitecore/templates/Branches/Project/Velir Experience Accelerator/VXA Pages',
  vxaPartialDesignsBranch: '/sitecore/templates/Branches/Feature/Velir Experience Accelerator/VXA Site/VXA Main Partial Designs',
  vxaPageDesignsBranch: '/sitecore/templates/Branches/Feature/Velir Experience Accelerator/VXA Site/VXA Page Designs',
  vxaDictionaryBranch: '/sitecore/templates/Branches/Feature/Velir Experience Accelerator/VXA Site/Site Dictionary/Velir Experience Accelerator/Feature',
  vxaSiteTemplate: '/sitecore/system/Settings/Feature/Velir Experience Accelerator/VXA Site/Templates/VXA Site',

  // Enumeration paths
  vxaEnumParent: '/sitecore/templates/Branches/Feature/Velir Experience Accelerator/VXA Site Collection Settings/vxaSiteCollectionSettings/Settings/Enumerations',
  vxaTaxonomyParent: '/sitecore/templates/Branches/Feature/Velir Experience Accelerator/VXA Taxonomy/VxaTaxonomyFolder/$name',
} as const;

// ─── Rendering Contents Resolvers ────────────────────────────────────
export const RESOLVERS: Record<string, string> = {
  'Context Item Children Resolver': '{207769CC-38C0-4DE1-B893-A6B037B3AEC4}',
  'Context Item Resolver': '{6CCCBCDE-5E95-44E4-AE66-CFE7D3A0589E}',
  'Datasource Item Children Resolver': '{2F5C334E-5615-423C-8281-9FC180191302}',
  'Datasource Resolver': '{3DF775BF-3F56-446F-9D81-43DE64DA4DDA}',
  'Folder Filter Resolver': '{5F8249B6-9290-4061-BD92-8DD72C7C6F7C}',
  'Navigation Contents Resolver': '{B28B1B20-953B-4BFF-925A-9AE48CA00CDC}',
};

// ─── Fields that mark a template field as required ────────────────────
export const REQUIRED_VALIDATION_FIELDS = [
  'Quick Action Bar',
  'Validate Button',
  'Validator Bar',
  'Workflow',
];

// ─── Default Page Layout XML ─────────────────────────────────────────
/** Default __Renderings value for page template standard values */
export const DEFAULT_PAGE_LAYOUT = '<r xmlns:xsd="http://www.w3.org/2001/XMLSchema"><d id="{FE5D7FDF-89C0-4D99-9AA3-B5FBD009C9F3}" l="{96E5F4BA-A2CF-4A4C-A4E7-64DA88226362}" /></r>';
/** Desktop device ID used in layout XML */
export const DEVICE_ID = '{FE5D7FDF-89C0-4D99-9AA3-B5FBD009C9F3}';

/** Container (full-width) rendering definition ID */
export const CONTAINER_FULLWIDTH_RENDERING_ID = '{02340885-3692-4CAD-AC11-ED61206501A3}';
// ─── Base Template Field Lookups ─────────────────────────────────────
/**
 * Maps VXA base template GUIDs to the fields they provide.
 * Used by the agent to auto-detect which base templates to inherit on datasource
 * and page templates — fields covered by a matched base template are skipped
 * (not re-created) and the base template GUID is added to __Base template.
 *
 * Ported from `$baseFieldTemplates` in powershell/spe/sitecore module/properties/lookups.ps1
 */
export const BASE_FIELD_TEMPLATES: Record<string, Array<{ name: string; type: string }>> = {
  '{589AA472-165A-4EBA-A3AF-780EAF9F944A}': [{ name: 'bodyContent', type: 'Rich Text' }],
  '{5225C22D-067A-4400-8DC2-A48D9A039B3A}': [{ name: 'displayDate', type: 'Datetime' }],
  '{12970CAA-5B5E-45BC-A3BF-BED08A48B4D2}': [
    { name: 'startDate', type: 'Datetime' },
    { name: 'endDate', type: 'Datetime' },
    { name: 'timeZone', type: 'Droplink' },
    { name: 'isVirtualEvent', type: 'Checkbox' },
    { name: 'venueName', type: 'Single-Line Text' },
    { name: 'address1', type: 'Single-Line Text' },
    { name: 'address2', type: 'Single-Line Text' },
    { name: 'city', type: 'Single-Line Text' },
    { name: 'state', type: 'Droplink' },
    { name: 'postalCode', type: 'Single-Line Text' },
    { name: 'mapLink', type: '' },
    { name: 'registrationLink', type: '' },
    { name: 'taxEventType', type: 'General Link' },
  ],
  '{39CEBE35-D417-48A1-884E-682ABAE3B0C0}': [
    { name: 'noIndex', type: 'Checkbox' },
    { name: 'noFollow', type: 'Checkbox' },
  ],
  '{29D94086-1215-491E-A703-CDF0A69D718E}': [{ name: 'suppressInSubNav', type: 'Checkbox' }],
  '{F01CA264-60C6-435E-9377-FCBC2C7E423A}': [
    { name: 'ogTitle', type: 'Single-Line Text' },
    { name: 'ogDescription', type: 'Multi-Line Text' },
    { name: 'ogImage', type: 'Image' },
  ],
  '{9DC86600-5C51-41E6-B67E-C911A96C949C}': [{ name: 'headerImage', type: 'Image' }],
  '{55692F62-787B-42FB-9CBB-D395011489FA}': [{ name: 'thumbnailImage', type: 'Image' }],
  '{803DDECF-17FD-4368-A97D-129DF1218766}': [
    { name: 'metadataTitle', type: 'Single-Line Text' },
    { name: 'metadataKeywords', type: 'text' },
    { name: 'metadataDescription', type: 'text' },
  ],
  '{4728048A-35F7-4729-964E-E33C39AA8214}': [{ name: 'summary', type: 'Multi-Line Text' }],
  '{A0BD4D49-C7AD-462A-BAA2-11BC87CA7BD5}': [
    { name: 'title', type: 'Single-Line Text' },
    { name: 'shortTitle', type: 'Single-Line Text' },
  ],
  '{FE915A00-39EF-4967-B20B-70DF03155BFA}': [
    { name: 'headerTitle', type: 'Single-Line Text' },
    { name: 'subtitle', type: 'Single-Line Text' },
  ],
};

/**
 * Maps VXA base rendering parameter template GUIDs to the fields they provide.
 * Used by the agent to auto-detect which base templates to inherit on rendering
 * parameters templates — fields covered by a matched base template are skipped.
 *
 * Ported from `$baseRenderingTemplates` in powershell/spe/sitecore module/properties/lookups.ps1
 */
export const BASE_RENDERING_TEMPLATES: Record<string, Array<{ name: string; type: string }>> = {
  '{E9695468-93C1-42B9-B0A3-4456668E2F66}': [{ name: 'buttonStyle', type: 'Droplist' }],
  '{8CBFDD13-DF7C-4245-B85B-05E6E20953FB}': [{ name: 'numberOfColumns', type: 'Droplist' }],
  '{750BD1D9-6045-40DF-B23B-9C48DAFA2F50}': [{ name: 'subTheme', type: 'Droplist' }],
  '{7C4AEB10-702A-4199-9632-45A52D2225F7}': [
    { name: 'marginTop', type: 'Droplist' },
    { name: 'marginBottom', type: 'Droplist' },
    { name: 'gap', type: 'Droplist' },
  ],
  '{915D7791-3773-46AF-AEF8-3267E622A430}': [{ name: 'inset', type: 'Checkbox' }],
  '{6A82EF8A-750F-40E1-BC1E-81A6B96A412C}': [{ name: 'textOrientation', type: 'Droplist' }],
};
