/**
 * Sitecore Authoring endpoint plugin.
 *
 * Pushes content into Sitecore XM Cloud via the existing Authoring GraphQL API.
 * Reuses the CLI's authoring client for all operations.
 */

import type { EndpointPlugin, TransformContext, TransformResult } from '../types';
import { createAuthoringClient, type AuthoringClient, type AuthoringClientConfig } from '../../../authoring/client';
import {
  ensureItem,
  setItemField,
  uploadMedia,
  getItemByPath,
} from '../../../authoring/operations';
import type { TransformRule } from '../../types';

export class SitecoreAuthoringPlugin implements EndpointPlugin {
  readonly id = 'sitecore-authoring';
  readonly name = 'Sitecore XM Cloud (Authoring API)';

  private client: AuthoringClient | null = null;
  private database = 'master';

  async initialize(config: Record<string, unknown>): Promise<void> {
    const clientConfig: Partial<AuthoringClientConfig> = {
      cmUrl: config.cmUrl as string,
      apiKey: config.apiKey as string,
      accessToken: config.accessToken as string,
    };
    this.client = createAuthoringClient(clientConfig);
    this.database = (config.database as string) || 'master';

    // Test connection
    try {
      await getItemByPath(this.client, '/sitecore', this.database);
    } catch (error) {
      throw new Error(`Sitecore connection failed: ${(error as Error).message}`);
    }
  }

  async transform(
    sourceData: string,
    rule: TransformRule,
    context: TransformContext
  ): Promise<TransformResult> {
    if (!this.client) {
      return { success: false, message: 'Plugin not initialized' };
    }

    try {
      switch (rule.transformType) {
        case 'direct':
          return await this.directSet(sourceData, rule);
        case 'map':
          return await this.mapFields(sourceData, rule);
        case 'extract':
          return await this.extractAndSet(sourceData, rule);
        default:
          return { success: false, message: `Unsupported transform type: ${rule.transformType}` };
      }
    } catch (error) {
      return { success: false, message: (error as Error).message };
    }
  }

  /** Direct field set — sourceData is the value, targetField is the item path + field */
  private async directSet(sourceData: string, rule: TransformRule): Promise<TransformResult> {
    const [itemPath, fieldName] = parseTargetField(rule.targetField);

    await setItemField(this.client!, itemPath, fieldName, sourceData, this.database);

    return {
      success: true,
      targetPath: `${itemPath}/${fieldName}`,
      message: `Set ${fieldName} on ${itemPath}`,
    };
  }

  /** Map fields from parsed data (JSON/CSV) to Sitecore fields */
  private async mapFields(sourceData: string, rule: TransformRule): Promise<TransformResult> {
    const data = JSON.parse(sourceData);
    const mapping = rule.config?.fieldMap as Record<string, string> | undefined;
    if (!mapping) {
      return { success: false, message: 'map transform requires config.fieldMap' };
    }

    const itemPath = rule.targetField;
    for (const [sourceField, targetField] of Object.entries(mapping)) {
      const value = data[sourceField];
      if (value !== undefined && value !== null) {
        await setItemField(this.client!, itemPath, targetField, String(value), this.database);
      }
    }

    return {
      success: true,
      targetPath: itemPath,
      message: `Mapped ${Object.keys(mapping).length} fields to ${itemPath}`,
    };
  }

  /** Extract content from HTML using a CSS selector and set it as a field value */
  private async extractAndSet(sourceData: string, rule: TransformRule): Promise<TransformResult> {
    // The agent would use cheerio or similar to extract the content
    // before calling this method. For now, treat sourceData as already extracted.
    const [itemPath, fieldName] = parseTargetField(rule.targetField);

    await setItemField(this.client!, itemPath, fieldName, sourceData, this.database);

    return {
      success: true,
      targetPath: `${itemPath}/${fieldName}`,
      message: `Extracted and set ${fieldName} on ${itemPath}`,
    };
  }

  async dispose(): Promise<void> {
    this.client = null;
  }
}

/** Parse "itemPath::fieldName" format */
function parseTargetField(targetField: string): [string, string] {
  const sep = targetField.lastIndexOf('::');
  if (sep === -1) {
    throw new Error(`Invalid targetField format "${targetField}". Expected "itemPath::fieldName"`);
  }
  return [targetField.substring(0, sep), targetField.substring(sep + 2)];
}
