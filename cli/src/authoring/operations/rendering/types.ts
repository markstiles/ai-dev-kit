import { SitecoreItem } from '../../types';

/** A field definition from a JIRA data table */
export interface RenderingFieldDefinition {
  name: string;
  title: string;
  section: string;
  fieldType: string;
  fieldSource?: string;
  required?: boolean;
  defaultValue?: string;
}

/** Result from creating a datasource template */
export interface DatasourceTemplateResult {
  templateItem: SitecoreItem;
  standardValuesItem?: SitecoreItem;
}

/** Result from creating a branch template */
export interface BranchTemplateResult {
  branchItem: SitecoreItem;
  nameItem: SitecoreItem;
}

/** Result from creating a rendering */
export interface RenderingResult {
  renderingItem: SitecoreItem;
}

/** Other properties for the rendering definition */
export interface RenderingOtherProperty {
  key: string;
  value: string;
}

/** A dictionary entry definition */
export interface DictionaryEntryDefinition {
  name: string;
  key: string;
  phrase: string;
}
