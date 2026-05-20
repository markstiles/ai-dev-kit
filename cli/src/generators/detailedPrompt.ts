import { pascalCase, kebabCase } from "change-case"
import { generateFileChecklist } from "../utils/stringFormatters"

/**
 * Generate a detailed prompt with more specific instructions
 */
export function generateDetailedPrompt(
  componentName: string,
  jiraTicket: string | undefined,
  figmaUrl: string,
  variants: string[],
  framework: string,
  isVariant = false,
  variantOf?: string,
): string {
  const title = isVariant
    ? `${componentName} Component - Additional Variant${variants.length > 1 ? "s" : ""}`
    : `${componentName} Component Implementation`

  const sourceComponent = variantOf || componentName;
  
  let intro;
  if (isVariant) {
    if (variantOf) {
      intro = `## Context\nThis is a variant of the existing ${sourceComponent} component. You should:\n- Reuse the existing props interface from ${sourceComponent}.props.ts\n- Inherit from existing mock data in ${sourceComponent}.mock.tsx\n- Add your new variant story to the existing ${sourceComponent}.stories.tsx file\n- Only create a new file in the variants/ folder`;
    } else {
      intro = `## Context\nThis is an extension to an existing component. The ${sourceComponent} component already exists and has a default implementation.`;
    }
  } else {
    intro = "";
  }
  
  // Generate file structure example
  let fileStructure;
  if (isVariant && variantOf) {
    // For variantOf scenario, show only the files that need to be created/modified
    const folderPath = `src/components/vxa/${kebabCase(variantOf)}/`;
    
    // Create a more reliable variant display - hardcode the variant for a test
    const variantsList = variants.length > 0 
      ? variants.map(variant => `    └── ${pascalCase(variant)}.tsx    # New variant to create`).join('\n')
      : `    └── ${pascalCase(componentName)}.tsx    # New variant to create`;
      
    fileStructure = `${folderPath}
├── ${pascalCase(variantOf)}.stories.tsx    # Update with new variants
└── variants/
${variantsList}`;
  } else {
    // For new component or general variant
    const folderPath = `src/components/vxa/${kebabCase(componentName)}/`;
    fileStructure = `${folderPath}
├── ${pascalCase(componentName)}.props.ts    # Type definitions
├── ${pascalCase(componentName)}.mock.tsx    # Mock data
├── ${pascalCase(componentName)}.stories.tsx # Storybook stories
├── ${pascalCase(componentName)}.tsx         # Main component
└── variants/
    ${variants.map(variant => `└── ${pascalCase(variant)}.tsx`).join('\n    ')}`;
  }

  return `
# ${title}

${intro}

## Requirements
${jiraTicket ? `- JIRA Ticket: ${jiraTicket}` : ''}
- Figma Design: ${figmaUrl}
- Framework: ${framework}

## Variant${variants.length > 1 ? "s" : ""} to Implement
${variants.map((variant) => `- ${variant}`).join("\n")}

## Technical Requirements
- Fully responsive design (mobile, tablet, desktop)
- Accessible (WCAG AA compliant)
- TypeScript with proper type definitions
- Props should be well-documented with JSDoc comments
- Unit tests for core functionality
- Storybook stories for each variant

## Files to Create/Modify
${generateFileChecklist(componentName, variants, isVariant, variantOf)}

## File Structure
\`\`\`
${fileStructure}
\`\`\`

## Code Style
- Follow project conventions for naming and structure
- Refer to copilot-instructions for design patterns and conventions.
- cross reference the design data from figma with the projects tailwind configuration to ensure accurate utility class usage.
- Use semantic HTML elements
- Include comments for complex logic
- Optimize for performance where possible
${isVariant ? `\n## Integration\n- Ensure the new variant(s) maintain API compatibility with the existing component\n- Follow the same patterns and conventions used in the existing component\n- Reuse existing utility functions and styles where appropriate` : ""}

Please implement ${isVariant ? "these variants" : "this component"} with clean, maintainable code that follows best practices.
`
}