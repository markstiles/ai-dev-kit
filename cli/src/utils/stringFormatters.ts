import { pascalCase, kebabCase } from "change-case"

/**
 * Format variants for display in prompts
 */
export function formatVariantListItems(variants: string[], componentName: string): string {
  return variants.map(variant => {
    const displayName = variant.replace(componentName, '')
    const description = displayName === 'Default' ? 'Default implementation' : `${displayName} variant`
    return `- ${variant}: ${description}`
  }).join("\n")
}

/**
 * Generate file checklist for component creation
 */
export function generateFileChecklist(
  componentName: string, 
  variants: string[], 
  isVariant: boolean = false,
  variantOf?: string
): string {
  const formattedComponentName = pascalCase(componentName)
  const formattedVariantOf = variantOf ? pascalCase(variantOf) : null
  
  // Case for variant of existing component
  if (isVariant && formattedVariantOf) {
    // Need a safe string for kebabCase to avoid type errors
    const safeVariantOf = variantOf || componentName;
    
    // For --variantOf flag, only add variant implementations to the existing component's structure
    const variantsList = variants.length > 0 
      ? variants.map(variant => 
          `- src/components/vxa/${kebabCase(safeVariantOf)}/variants/${pascalCase(variant)}.tsx - ${pascalCase(variant)} variant implementation`
        ).join("\n")
      : `- src/components/vxa/${kebabCase(safeVariantOf)}/variants/${formattedComponentName}.tsx - ${formattedComponentName} variant implementation`;
    
    return `- src/components/vxa/${kebabCase(safeVariantOf)}/${formattedVariantOf}.stories.tsx - Update with new variant stories\n${variantsList}`;
  }
  
  // Case for general variant (--isVariant without --variantOf)
  if (isVariant) {
    return variants.map(variant => 
      `- variants/${pascalCase(variant)}.tsx - ${pascalCase(variant).replace(formattedComponentName, '')} variant implementation`
    ).join("\n");
  }
  
  // Case for new component
  const defaultFiles = [
    `- ${formattedComponentName}.props.tsx - Type definitions`,
    `- ${formattedComponentName}.mock.tsx - Realistic mock data`,
    `- ${formattedComponentName}.stories.tsx - Storybook stories`,
    `- variants/${formattedComponentName}Default.tsx - Default implementation`
  ]
  
  const variantFiles = variants
    .filter(v => v !== `${formattedComponentName}Default`)
    .map(variant => `- variants/${pascalCase(variant)}.tsx - ${pascalCase(variant).replace(componentName, '')} variant implementation`)
  
  const mainFile = `- ${formattedComponentName}.tsx - Exports with Sitecore pageContext`
  
  return [...defaultFiles, ...variantFiles, mainFile].join("\n")
}

/**
 * Generate fields section for prompts
 */
export function generateFieldsSection(jiraTicket: string): string {
  return `
## Fields
- Check ${jiraTicket} for the actual field requirements.`;
}

/**
 * Format instruction modules for inclusion
 */
export function formatInstructionModules(modules: string[]): string {
  return modules
    .map(module => `@include:.github/copilot/${module}.md`)
    .join('\n')
}