/**
 * Mutation: Upload media to Sitecore.
 * Returns a pre-signed URL that the caller must PUT the file content to.
 */

export const UPLOAD_MEDIA = `
  mutation UploadMedia(
    $database: String,
    $itemPath: String!,
    $alt: String,
    $overwriteExisting: Boolean,
    $includeExtensionInItemName: Boolean
  ) {
    uploadMedia(
      input: {
        database: $database,
        itemPath: $itemPath,
        alt: $alt,
        language: "en",
        overwriteExisting: $overwriteExisting,
        includeExtensionInItemName: $includeExtensionInItemName
      }
    ) {
      presignedUploadUrl
    }
  }
`;
