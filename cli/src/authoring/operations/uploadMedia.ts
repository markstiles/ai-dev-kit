import fs from 'fs';
import path from 'path';
import axios from 'axios';
import { AuthoringClient } from '../client';
import { UPLOAD_MEDIA } from '../graphql';
import { UploadMediaResponse } from '../types';
import { logOperation, logResult, logError, logDecision } from '../logger';
import { ensureItem } from './ensureItem';
import { setItemField } from './updateItem';

const DEFAULT_DATABASE = 'master';

/** Sitecore Unversioned Image template ID */
const IMAGE_TEMPLATE_ID = 'F1828A2C-7E5D-4BBD-98CA-320474871548';

const MIME_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  ico: 'image/x-icon',
};

/**
 * Upload a media file to Sitecore.
 *
 * Attempts the uploadMedia GraphQL mutation first (pre-signed URL flow).
 * If that fails (e.g. on local containers without Azure Blob Storage),
 * falls back to creating the media item via the Item API and setting
 * the Blob field directly with base64-encoded file content.
 *
 * @param client    - The authoring GraphQL client
 * @param filePath  - Local path to the file to upload
 * @param itemPath  - Target Sitecore media library path (e.g., "/sitecore/media library/Project/Icons/my-icon")
 * @param options   - alt text, overwrite flag, database
 * @returns The media item path
 */
export async function uploadMedia(
  client: AuthoringClient,
  filePath: string,
  itemPath: string,
  options: {
    alt?: string;
    overwriteExisting?: boolean;
    database?: string;
  } = {}
): Promise<string> {
  logOperation('uploadMedia', { filePath, itemPath, alt: options.alt, overwriteExisting: options.overwriteExisting, database: options.database });
  const database = options.database ?? DEFAULT_DATABASE;

  if (!fs.existsSync(filePath)) {
    const err = new Error(`File not found: ${filePath}`);
    logError('uploadMedia', err);
    throw err;
  }

  // Try the pre-signed URL flow first
  try {
    return await uploadViaPresignedUrl(client, filePath, itemPath, database, options);
  } catch (presignedError) {
    const msg = (presignedError as Error).message || '';
    logDecision('uploadMedia', 'Pre-signed URL upload failed, falling back to Item API', msg);
  }

  // Fallback: create media item via Item API + set blob directly
  return await uploadViaItemApi(client, filePath, itemPath, database, options);
}

/**
 * Upload via the uploadMedia GraphQL mutation (pre-signed URL flow).
 * Works on XM Cloud hosted environments with Azure Blob Storage.
 */
async function uploadViaPresignedUrl(
  client: AuthoringClient,
  filePath: string,
  itemPath: string,
  database: string,
  options: { alt?: string; overwriteExisting?: boolean }
): Promise<string> {
  // The uploadMedia mutation requires itemPath without a leading slash
  const normalizedPath = itemPath.startsWith('/') ? itemPath.slice(1) : itemPath;

  const result = await client.execute<UploadMediaResponse>(UPLOAD_MEDIA, {
    database,
    itemPath: normalizedPath,
    alt: options.alt,
    overwriteExisting: options.overwriteExisting ?? true,
    includeExtensionInItemName: false,
  });

  const uploadUrl = result.uploadMedia.presignedUploadUrl;
  const fileContent = fs.readFileSync(filePath);
  const ext = path.extname(filePath).toLowerCase().replace('.', '');

  await axios.put(uploadUrl, fileContent, {
    headers: {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    },
    httpsAgent: new (require('https').Agent)({ rejectUnauthorized: false }),
  });

  logResult('uploadMedia', { method: 'presigned', itemPath, uploadUrl: uploadUrl.substring(0, 80) + '...' });
  return itemPath;
}

/**
 * Upload via the Item API: create a media item and set Blob + metadata fields.
 * Works on local containers where the pre-signed URL flow fails.
 */
async function uploadViaItemApi(
  client: AuthoringClient,
  filePath: string,
  itemPath: string,
  database: string,
  options: { alt?: string; overwriteExisting?: boolean }
): Promise<string> {
  const parentPath = path.posix.dirname(itemPath.replace(/\\/g, '/'));
  const itemName = path.posix.basename(itemPath.replace(/\\/g, '/'));
  const ext = path.extname(filePath).toLowerCase().replace('.', '');
  const fileContent = fs.readFileSync(filePath);
  const b64 = fileContent.toString('base64');
  const mimeType = MIME_TYPES[ext] || 'application/octet-stream';

  // Create or get the media item
  const result = await ensureItem(
    client, parentPath, itemName, IMAGE_TEMPLATE_ID,
    [{ name: 'Extension', value: ext }],
    database
  );

  const itemId = result.item.itemId;

  // Set blob and metadata fields
  await setItemField(client, itemId, 'Blob', b64, database);
  await setItemField(client, itemId, 'Size', String(fileContent.length), database);
  await setItemField(client, itemId, 'Mime Type', mimeType, database);
  if (options.alt) {
    await setItemField(client, itemId, 'Alt', options.alt, database);
  }

  logResult('uploadMedia', { method: 'itemApi', itemPath, itemId });
  return itemPath;
}
