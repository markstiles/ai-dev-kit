/**
 * Mutation: Create a full template with sections and fields in one call.
 * This is the preferred way to build datasource, page, and base templates.
 */

export const CREATE_ITEM_TEMPLATE = `
  mutation CreateItemTemplate(
    $database: String,
    $parent: ID!,
    $name: String!,
    $icon: String,
    $baseTemplates: [ID],
    $sections: [ItemTemplateSectionInput],
    $createStandardValuesItem: Boolean
  ) {
    createItemTemplate(
      input: {
        database: $database,
        parent: $parent,
        name: $name,
        icon: $icon,
        language: "en",
        baseTemplates: $baseTemplates,
        sections: $sections,
        createStandardValuesItem: $createStandardValuesItem
      }
    ) {
      itemTemplate {
        templateId
        name
        fullName
        icon
        sections {
          nodes {
            itemTemplateSectionId
            name
            sortOrder
          }
        }
        ownFields {
          nodes {
            templateFieldId
            name
            title(language: "en")
            type
            source
            defaultValue
            sortOrder
            section {
              name
            }
          }
        }
      }
    }
  }
`;

/**
 * Mutation: Update an existing template — add/modify sections and fields.
 * When deleteMissingFields is true, any fields not in the input are removed.
 */

export const UPDATE_ITEM_TEMPLATE = `
  mutation UpdateItemTemplate(
    $database: String,
    $templateId: ID!,
    $name: String,
    $icon: String,
    $baseTemplates: [ID],
    $sections: [ItemTemplateSectionInput],
    $createStandardValuesItem: Boolean,
    $deleteMissingFields: Boolean
  ) {
    updateItemTemplate(
      input: {
        database: $database,
        templateId: $templateId,
        name: $name,
        icon: $icon,
        language: "en",
        baseTemplates: $baseTemplates,
        sections: $sections,
        createStandardValuesItem: $createStandardValuesItem,
        deleteMissingFields: $deleteMissingFields
      }
    ) {
      itemTemplate {
        templateId
        name
        fullName
        icon
        sections {
          nodes {
            itemTemplateSectionId
            name
            sortOrder
          }
        }
        ownFields {
          nodes {
            templateFieldId
            name
            title(language: "en")
            type
            source
            defaultValue
            sortOrder
            section {
              name
            }
          }
        }
      }
    }
  }
`;

/**
 * Mutation: Create a template folder.
 */

export const CREATE_ITEM_TEMPLATE_FOLDER = `
  mutation CreateItemTemplateFolder(
    $database: String,
    $parent: ID!,
    $name: String!
  ) {
    createItemTemplateFolder(
      input: {
        database: $database,
        parent: $parent,
        name: $name,
        language: "en"
      }
    ) {
      itemTemplateFolder {
        itemId
        name
        path
      }
    }
  }
`;

/**
 * Mutation: Delete a template by ID.
 */

export const DELETE_ITEM_TEMPLATE = `
  mutation DeleteItemTemplate(
    $database: String,
    $templateId: ID!
  ) {
    deleteItemTemplate(
      input: {
        database: $database,
        templateId: $templateId
      }
    ) {
      __typename
    }
  }
`;
