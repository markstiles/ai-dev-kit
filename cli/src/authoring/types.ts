/**
 * Shared types for Sitecore authoring operations.
 */

/** Shape of an item returned from the Authoring GraphQL API */
export interface SitecoreItem {
  itemId: string;
  name: string;
  path: string;
  hasChildren?: boolean;
  template?: {
    templateId: string;
    name: string;
  };
  fields?: {
    nodes: FieldNode[];
  };
  children?: {
    nodes: SitecoreItem[];
  };
}

export interface FieldNode {
  name: string;
  value: string;
}

/** Input for updating a field value on an item */
export interface FieldValueInput {
  name: string;
  value: string;
}

/** Wrapper for GraphQL responses that return a single item */
export interface ItemResponse {
  item: SitecoreItem | null;
}

/** Wrapper for createItem mutation response */
export interface CreateItemResponse {
  createItem: {
    item: SitecoreItem;
  };
}
/** Response wrapper for deleteItem mutation */
export interface DeleteItemResponse {
  deleteItem: {
    successful: boolean;
  };
}

/** Response wrapper for deleteItemVersion mutation */
export interface DeleteItemVersionResponse {
  deleteItemVersion: {
    item: SitecoreItem;
  };
}
/** Wrapper for updateItem mutation response */
export interface UpdateItemResponse {
  updateItem: {
    item: SitecoreItem;
  };
}

/** Operation result that tracks whether an item was created or already existed */
export interface EnsureItemResult {
  item: SitecoreItem;
  created: boolean;
}

// ─── Template Types ────────────────────────────────────────────────

/** A template section as returned by the authoring API */
export interface TemplateSection {
  itemTemplateSectionId: string;
  name: string;
  sortOrder?: number;
}

/** A template field as returned by the authoring API */
export interface TemplateField {
  templateFieldId: string;
  name: string;
  title?: string;
  type: string;
  source?: string;
  defaultValue?: string;
  sortOrder?: number;
  section?: { name: string };
}

/** Full template shape from the itemTemplate query */
export interface ItemTemplate {
  templateId: string;
  name: string;
  fullName: string;
  icon?: string;
  sections?: {
    nodes: TemplateSection[];
  };
  ownFields?: {
    nodes: TemplateField[];
  };
}

/** Input for creating/updating a template field */
export interface TemplateFieldInput {
  name?: string;
  title?: string;
  type?: string;
  source?: string;
  defaultValue?: string;
  sortOrder?: number;
  templateFieldId?: string;
  validation?: string;
  validationText?: string;
}

/** Input for creating/updating a template section */
export interface TemplateSectionInput {
  name?: string;
  sortOrder?: number;
  templateSectionId?: string;
  fields?: TemplateFieldInput[];
}

/** Response wrapper for createItemTemplate */
export interface CreateItemTemplateResponse {
  createItemTemplate: {
    itemTemplate: ItemTemplate;
  };
}

/** Response wrapper for updateItemTemplate */
export interface UpdateItemTemplateResponse {
  updateItemTemplate: {
    itemTemplate: ItemTemplate;
  };
}

/** Response wrapper for createItemTemplateFolder */
export interface CreateItemTemplateFolderResponse {
  createItemTemplateFolder: {
    itemTemplateFolder: SitecoreItem;
  };
}

/** Response wrapper for deleteItemTemplate */
export interface DeleteItemTemplateResponse {
  deleteItemTemplate: {
    __typename: string;
  };
}

/** Response wrapper for itemTemplate query */
export interface ItemTemplateResponse {
  itemTemplate: ItemTemplate | null;
}

/** Result of ensureTemplate — tracks whether created or already existed */
export interface EnsureTemplateResult {
  template: ItemTemplate;
  created: boolean;
}

// ─── Media Types ───────────────────────────────────────────────────

/** A media item as returned by the authoring API */
export interface MediaItem {
  alt?: string;
  description?: string;
  extension?: string;
  mediaPath?: string;
  mimeType?: string;
  size: number;
  title?: string;
  url?: string;
  innerItem: SitecoreItem;
}

/** Response wrapper for mediaItem query */
export interface MediaItemResponse {
  mediaItem: MediaItem | null;
}

/** Response wrapper for uploadMedia mutation */
export interface UploadMediaResponse {
  uploadMedia: {
    presignedUploadUrl: string;
  };
}
