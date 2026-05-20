/**
 * Query: Get a single item by path or ID.
 * Used to check existence before creating, and to read item state.
 */

export const GET_ITEM_BY_PATH = `
  query GetItemByPath($database: String!, $path: String!) {
    item(where: { database: $database, path: $path }) {
      itemId
      name
      path
      hasChildren
      template {
        templateId
        name
      }
      fields(ownFields: true, excludeStandardFields: false) {
        nodes {
          name
          value
        }
      }
    }
  }
`;

export const GET_ITEM_BY_ID = `
  query GetItemById($database: String!, $itemId: String!) {
    item(where: { database: $database, path: $itemId }) {
      itemId
      name
      path
      hasChildren
      template {
        templateId
        name
      }
      fields(ownFields: true, excludeStandardFields: false) {
        nodes {
          name
          value
        }
      }
    }
  }
`;

export const GET_ITEM_CHILDREN = `
  query GetItemChildren($database: String!, $path: String!) {
    item(where: { database: $database, path: $path }) {
      itemId
      name
      path
      children {
        nodes {
          itemId
          name
          path
          template {
            templateId
            name
          }
        }
      }
    }
  }
`;
