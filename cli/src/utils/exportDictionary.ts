import { Project, SourceFile, Node, CallExpression } from "ts-morph";
import { NEXTJS_CONTENT_SDK_PATH } from "./constants";

interface TranslationKey {
  file: string;
  key: string;
  defaultText: string;
}

/**
 * Extracts translation keys from useTranslate calls that are imported from '@/hooks/use-translate'.
 */
export function extractTranslationKeys() {
  const project = new Project();
  project.addSourceFilesAtPaths(`${NEXTJS_CONTENT_SDK_PATH}/src/**/*.ts`);
  project.addSourceFilesAtPaths(`${NEXTJS_CONTENT_SDK_PATH}/src/**/*.tsx`);

  const results: TranslationKey[] = [];
  project.getSourceFiles().forEach((sourceFile: SourceFile) => {
    // Find the import for useTranslate from '@/hooks/use-translate'
    let useTranslateImportName: string | null = null;
    sourceFile.getImportDeclarations().forEach((importDecl) => {
      const moduleSpecifier = importDecl.getModuleSpecifierValue();
      if (moduleSpecifier === '@/hooks/use-translate') {
        const namedImports = importDecl.getNamedImports();
        namedImports.forEach((namedImport) => {
          if (namedImport.getName() === 'useTranslate') {
            // Handles both: import { useTranslate } ... and import { useTranslate as X } ...
            useTranslateImportName = namedImport.getAliasNode()?.getText() || 'useTranslate';
          }
        });
      }
    });

    if (!useTranslateImportName) {
      // No relevant import, skip this file
      return;
    }

    sourceFile.forEachDescendant((node: Node) => {
      if (Node.isCallExpression(node)) {
        const expr = node as CallExpression;
        const identifier = expr.getExpression();
        // Only match if the identifier matches the imported name
        if (identifier.getText() === useTranslateImportName) {
          const args = expr.getArguments();
          const keyArg = args[0]?.getText() || "";
          const defaultTextArg = args[1]?.getText() || "";
          const absPath = sourceFile.getFilePath();
          const line = sourceFile.getLineAndColumnAtPos(expr.getStart()).line;
          const cleanKey = keyArg.replace(/^'|'$/g, "");
          const cleanDefaultText = defaultTextArg.replace(/^'|'$/g, "");
          results.push({
            file: `${absPath}:${line}`,
            key: cleanKey,
            defaultText: cleanDefaultText
          });
        }
      }
    });
  });
  return results;
}