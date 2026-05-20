import { pascalCase, kebabCase } from "change-case"
import { formatVariantListItems, generateFileChecklist, generateFieldsSection, formatInstructionModules } from "../utils/stringFormatters"

/**
 * Generate a modular prompt leveraging the split copilot instructions
 * for more predictable results
 */
export function generateModularPrompt(
  componentName: string,
  jiraTicket: string | undefined,
  figmaUrl: string,
  variants: string[],
  framework: string,
  isVariant = false,
  instructionModules: string[] = ["core", "components", "data-typing", "styling", "mcp-integration"],
  variantOf?: string
): string {
  const formattedComponentName = pascalCase(componentName)
  const sourceComponent = variantOf || componentName;
  
  // Generate file structure example
  let fileStructure;
  if (isVariant && variantOf) {
    // For variantOf scenario, show only the files that need to be created/modified
    const folderPath = `src/components/vxa/${kebabCase(variantOf)}/`;
    
    // Create a more reliable variant display - hardcode the variant for a test
    const variantsList = variants.length > 0 
      ? variants.map(variant => `    └── ${pascalCase(variant)}.tsx    # New variant to create`).join('\n')
      : `    └── ${formattedComponentName}.tsx    # New variant to create`;
      
    fileStructure = `${folderPath}
├── ${pascalCase(variantOf)}.stories.tsx    # Update with new variants
└── variants/
${variantsList}`;
  } else {
    // For new component or general variant
    const folderPath = `src/components/vxa/${kebabCase(componentName)}/`;
    fileStructure = `${folderPath}
├── ${formattedComponentName}.props.ts    # Type definitions
├── ${formattedComponentName}.mock.tsx    # Mock data
├── ${formattedComponentName}.stories.tsx # Storybook stories
├── ${formattedComponentName}.tsx         # Main component
└── variants/
    ${variants.map(variant => `└── ${pascalCase(variant)}.tsx`).join('\n    ')}`;
  }
  const defaultModules = ["core", "components", "data-typing"]
  
  // Use provided modules or fallback to default modules
  const modules = instructionModules.length > 0 ? instructionModules : defaultModules
  
  // Create include statements for each module
  const moduleIncludes = formatInstructionModules(modules)
  
  // Format variants nicely for display
  const variantListItems = formatVariantListItems(variants, componentName)
  
  // Generate sections
  const fieldsSection = jiraTicket ? generateFieldsSection(jiraTicket) : ''
  const fileChecklist = generateFileChecklist(componentName, variants, isVariant, variantOf)
  
  // Determine the context section based on whether this is a variant
  let contextSection = ''
  if (isVariant) {
    contextSection = variantOf 
      ? `## Context\nCreate a variant of the existing ${pascalCase(variantOf)} component. This new variant, ${formattedComponentName}, should maintain API compatibility with the original component where possible while implementing the specific design requirements.\n\nNOTE: Since this is a variant of an existing component, you should:\n- Reuse the existing props interface from ${pascalCase(variantOf)}.props.ts\n- Inherit from existing mock data in ${pascalCase(variantOf)}.mock.tsx\n- Add your new variant story to the existing ${pascalCase(variantOf)}.stories.tsx file\n- Only create a new file in the variants/ folder`
      : `## Context\nThis is an extension to an existing component. The ${formattedComponentName} component already exists and has a default implementation.`
  }
  
  return `When generating code, please follow these user provided coding instructions:
<instructions>
${moduleIncludes}
</instructions>

# ${formattedComponentName} Component Implementation Task

${contextSection}

## Overview
Create a complete Sitecore JSS ${formattedComponentName} component following the Velir Front-End Team's patterns.
${jiraTicket ? `- JIRA Ticket: ${jiraTicket} (Reference for detailed requirements)` : ''}
- Figma Design: ${figmaUrl} (Reference for styling details)
- Framework: ${framework}

${fieldsSection}

## Variants to Create
${variantListItems}

## Required Files
${fileChecklist}

## File Structure
\`\`\`
${fileStructure}
\`\`\`

## Implementation Requirements
1. 🧩 **Component Structure**:
   - Each component must use a container query layout with \`@container\` class
   - Add \`data-component="${formattedComponentName}"\` attribute to the root element
   - Use NoDataFallback when required fields are missing
   - Follow the established folder structure pattern

2. 🔍 **Field Validation**:
   - Check all required fields with \`if (!fields) return <NoDataFallback />\`
   - Use optional chaining for all field access
   - Provide fallbacks for all optional fields

3. 🖼️ **Mock Data**:
   - Use \`https://picsum.photos/id/XXX/width/height\` format for image mocks
   - Use \`{00000000-0000-0000-0000-000000000000}\` for all rendering UIDs
   - Create realistic mock data examples for all variants

4. 📱 **Responsive Design**:
   - Implement mobile-first approach with appropriate Tailwind classes
   - Use grid/flex layouts with proper spacing between elements
   - Test and adjust layouts across all viewport sizes

5. ♿ **Accessibility**:
   - Use semantic HTML elements (e.g., section, article, nav)
   - Provide proper alt text for all images
   - Ensure color contrast meets WCAG AA standards
   - Add appropriate ARIA attributes where needed

6. 🔄 **State Handling**:
   - Use React hooks for any state management
   - Implement proper loading, error, and empty states
   - Consider edge cases in data handling

7. 📎 **Import Patterns**:
   - Use \`@/\` alias for imports (e.g., \`import { Component } from '@/components/Component'\`)
   - Group and order imports consistently

Implement this component following the above requirements, creating all necessary files and variants in a single, complete generation.`
}