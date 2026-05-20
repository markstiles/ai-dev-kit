/**
 * Query: Get a template by path or ID.
 * Returns full template structure including sections and fields.
 */

export const GET_TEMPLATE_BY_PATH = `
  query GetTemplateByPath($database: String, $path: String!) {
    itemTemplate(where: { database: $database, path: $path }) {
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
`;

export const GET_TEMPLATE_BY_ID = `
  query GetTemplateById($database: String, $templateId: ID!) {
    itemTemplate(where: { database: $database, templateId: $templateId }) {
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
`;
