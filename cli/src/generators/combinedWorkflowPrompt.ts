import { pascalCase } from "change-case"
import { formatVariantListItems } from "../utils/stringFormatters"
import { WorkflowOptions } from "../types"

/**
 * Generate a combined workflow prompt that includes scaffolding, styling, and/or testing
 * based on which flags are enabled
 */
export function generateCombinedWorkflowPrompt(
  componentName: string,
  jiraTicket: string | undefined,
  figmaUrl: string,
  variants: string[],
  framework: string,
  isVariant = false,
  options: WorkflowOptions
): string {
  const formattedComponentName = pascalCase(componentName)
  
  // Format variants nicely for display
  const variantListItems = formatVariantListItems(variants, componentName)
  
  // Determine which instruction modules to include
  const modules = [
    "@include:.github/copilot/core.md",
    "@include:.github/copilot/components.md",
    "@include:.github/copilot/data-typing.md"
  ]
  
  if (options.style) {
    modules.push("@include:.github/copilot/styling.md")
  }
  
  if (options.scaffold || options.style) {
    modules.push("@include:.github/copilot/mcp-integration.md")
  }
  
  if (options.test) {
    modules.push("@include:.github/copilot/testing-docs.md")
  }
  
  // Build workflow steps based on enabled flags
  const workflowSteps = []
  
  if (options.scaffold) {
    workflowSteps.push(`
### 1. Component Scaffolding
${jiraTicket 
  ? `1. Use the \`jira_get_issue\` tool to retrieve complete details from JIRA ticket ${jiraTicket}
2. Analyze the field definitions, requirements, and variants needed from the ticket description`
  : `1. Design appropriate field definitions for this component type based on similar components
2. Define required and optional fields with proper types`}
3. Create the component's type definitions and data structure
4. Implement proper field validation and basic component structure`)
  }
  
  if (options.style) {
    workflowSteps.push(`
### ${options.scaffold ? '2' : '1'}. Component Styling
1. Use the \`get_figma_data\` tool to retrieve design specifications from the Figma URL (${figmaUrl})
2. Analyze the design tokens, spacing, typography, and responsive behavior
3. Implement appropriate Tailwind classes and CSS variables
4. Ensure proper responsive layout and visual styling for all variants`)
  }
  
  if (options.test) {
    workflowSteps.push(`
### ${options.scaffold && options.style ? '3' : (options.scaffold || options.style ? '2' : '1')}. Component Testing
1. Create comprehensive test cases for the component
2. Test all variants and field validation scenarios
3. Ensure proper handling of required and optional fields
4. Test any interactive functionality if applicable`)
  }
  
  // Build files to create based on workflow
  const filesToCreate = []
  
  if (options.scaffold) {
    filesToCreate.push(
      `- ${formattedComponentName}.props.ts - Type definitions ${jiraTicket ? 'based on JIRA field specifications' : 'for the component'}`,
      `- ${formattedComponentName}.mock.tsx - Realistic mock data for all fields`,
      `- ${formattedComponentName}.stories.tsx - Storybook stories for the component`
    )
  }
  
  filesToCreate.push(
    ...variants.map(variant => `- variants/${pascalCase(variant)}.tsx - ${options.scaffold ? 'Structure and' : ''} ${options.style ? 'styling for' : ''} ${variant} variant`)
  )
  
  if (options.scaffold) {
    filesToCreate.push(`- ${formattedComponentName}.tsx - Main component file with Sitecore pageContext wrappers`)
  }
  
  if (options.test) {
    filesToCreate.push(`- ${formattedComponentName}.test.tsx - Test suite for the component`)
  }
  
  return `When generating code, please follow these user provided coding instructions:
<instructions>
${modules.join('\n')}
</instructions>

# ${formattedComponentName} Component ${isVariant ? 'Variant' : ''} Development

## Task Overview
${options.scaffold && options.style && options.test ? 
  `Complete end-to-end development of the ${formattedComponentName} component including data structure, styling, and testing.` :
  `Develop the ${formattedComponentName} component with focus on ${[
    options.scaffold ? 'data structure' : '', 
    options.style ? 'visual styling' : '', 
    options.test ? 'testing' : ''
  ].filter(Boolean).join(', ')}.`
}

## Resources
${options.scaffold && jiraTicket ? `- JIRA Ticket: ${jiraTicket} (Component requirements and field definitions)` : ''}
${options.style ? `- Figma Design: ${figmaUrl} (Visual design specifications)` : ''}

## Component Variants
${variantListItems}

## Workflow Steps
${workflowSteps.join('\n')}

## Files to Create/Update
${filesToCreate.join('\n')}

## Implementation Requirements
- Follow our established patterns and conventions for component structure
- Ensure proper field validation and error handling
- Create maintainable, well-documented code
- Implement responsive design with container queries
- Ensure the component is accessible and follows best practices

${isVariant ? 'Ensure the new variants maintain API compatibility with the existing component structure.' : ''}`
}