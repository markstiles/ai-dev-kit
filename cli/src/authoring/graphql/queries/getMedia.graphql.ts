/**
 * Query: Get a media item by path or ID.
 */

export const GET_MEDIA_ITEM_BY_PATH = `
  query GetMediaItemByPath($database: String, $path: String!) {
    mediaItem(where: { database: $database, path: $path }) {
      alt
      description
      extension
      mediaPath
      mimeType
      size
      title
      url
      innerItem {
        itemId
        name
        path
      }
    }
  }
`;

export const GET_MEDIA_ITEM_BY_ID = `
  query GetMediaItemById($database: String, $mediaItemId: ID!) {
    mediaItem(where: { database: $database, mediaItemId: $mediaItemId }) {
      alt
      description
      extension
      mediaPath
      mimeType
      size
      title
      url
      innerItem {
        itemId
        name
        path
      }
    }
  }
`;
