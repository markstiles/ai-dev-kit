/**
 * Mutation: Create a new item in the Sitecore content tree.
 * NOTE: The `parent` field requires a Sitecore item ID (GUID), not a path.
 * Callers must resolve the parent path to an ID before calling this mutation.
 */

export const CREATE_ITEM = `
  mutation CreateItem(
    $database: String,
    $parentId: ID!,
    $name: String!,
    $templateId: ID!
  ) {
    createItem(
      input: {
        database: $database,
        parent: $parentId,
        name: $name,
        templateId: $templateId,
        language: "en"
      }
    ) {
      item {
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
`;
