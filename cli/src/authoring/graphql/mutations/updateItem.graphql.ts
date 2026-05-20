/**
 * Mutation: Update one or more fields on an existing item.
 * Can target by itemId or path (at least one required).
 */

export const UPDATE_ITEM = `
  mutation UpdateItem(
    $database: String,
    $itemId: ID,
    $fieldValues: [FieldValueInput!]
  ) {
    updateItem(
      input: {
        database: $database,
        itemId: $itemId,
        language: "en",
        version: 1,
        fields: $fieldValues
      }
    ) {
      item {
        itemId
        name
        path
        fields(ownFields: true, excludeStandardFields: false) {
          nodes {
            name
            value
          }
        }
      }
    }
  }
`;
