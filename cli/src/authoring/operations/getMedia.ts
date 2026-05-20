import { AuthoringClient } from '../client';
import { GET_MEDIA_ITEM_BY_PATH, GET_MEDIA_ITEM_BY_ID } from '../graphql';
import { MediaItem, MediaItemResponse } from '../types';
import { logOperation, logDecision } from '../logger';

const DEFAULT_DATABASE = 'master';

/**
 * Get a media item by its Sitecore path.
 * Returns null if the media item does not exist.
 */
export async function getMediaByPath(
  client: AuthoringClient,
  mediaPath: string,
  database: string = DEFAULT_DATABASE
): Promise<MediaItem | null> {
  logOperation('getMediaByPath', { mediaPath, database });
  const result = await client.execute<MediaItemResponse>(GET_MEDIA_ITEM_BY_PATH, {
    database,
    path: mediaPath,
  });
  const media = result.mediaItem ?? null;
  logDecision('getMediaByPath', media ? 'Media found' : 'Media not found', mediaPath);
  return media;
}

/**
 * Get a media item by its GUID.
 * Returns null if the media item does not exist.
 */
export async function getMediaById(
  client: AuthoringClient,
  mediaItemId: string,
  database: string = DEFAULT_DATABASE
): Promise<MediaItem | null> {
  logOperation('getMediaById', { mediaItemId, database });
  const result = await client.execute<MediaItemResponse>(GET_MEDIA_ITEM_BY_ID, {
    database,
    mediaItemId,
  });
  const media = result.mediaItem ?? null;
  logDecision('getMediaById', media ? 'Media found' : 'Media not found', mediaItemId);
  return media;
}
