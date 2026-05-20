/**
 * Mutation: Delete an item by path or ID.
 * Supports soft-delete (recycle bin) and permanent deletion.
 */

export const DELETE_ITEM = `
  mutation DeleteItem(
    $database: String,
    $path: String,
    $itemId: ID,
    $permanently: Boolean
  ) {
    deleteItem(
      input: {
        database: $database,
        path: $path,
        itemId: $itemId,
        permanently: $permanently
      }
    ) {
      successful
    }
  }
`;

/**
 * Mutation: Delete a specific version of an item.
 */

export const DELETE_ITEM_VERSION = `
  mutation DeleteItemVersion(
    $database: String,
    $path: String,
    $itemId: ID,
    $language: String,
    $version: Int
  ) {
    deleteItemVersion(
      input: {
        database: $database,
        path: $path,
        itemId: $itemId,
        language: $language,
        version: $version
      }
    ) {
      item {
        itemId
        name
        path
      }
    }
  }
`;
