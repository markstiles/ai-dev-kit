import { pascalCase } from "change-case"
import { formatVariantListItems } from "../utils/stringFormatters"

/**
 * Generate a scaffold-focused prompt for creating initial component structure
 * using JIRA data via MCP
 */
export function generateScaffoldPrompt(
  componentName: string,
  jiraTicket: string | undefined,
  variants: string[],
  framework: string,
  isVariant = false,
): string {
  const formattedComponentName = pascalCase(componentName)
  
  // Format variants nicely for display
  const variantListItems = formatVariantListItems(variants, componentName)
  
  return `When generating code, please follow these user provided coding instructions:
<instructions>
@include:.github/copilot/core.md
@include:.github/copilot/components.md
@include:.github/copilot/data-typing.md
@include:.github/copilot/mcp-integration.md
</instructions>

# ${formattedComponentName} Component Scaffolding

## Task Overview
Create the basic structure and files for a ${formattedComponentName} component ${jiraTicket ? 'using data from the JIRA ticket' : 'following best practices'}.

${jiraTicket 
  ? `## Data Source
- JIRA Ticket: ${jiraTicket} (Use this to extract field definitions and component requirements)

## Required Steps
1. Use the \`jira_get_issue\` tool to retrieve complete details from JIRA ticket ${jiraTicket}
2. Analyze the field definitions, requirements, and variants needed from the ticket description`
  : `## Required Steps
1. Design appropriate field definitions for this component type based on similar components
2. Define required and optional fields with proper types`}
3. Create the following files with appropriate code structure:
   - ${formattedComponentName}.props.ts - Type definitions ${jiraTicket ? 'based on JIRA field specifications' : 'for the component'}
   - ${formattedComponentName}.mock.tsx - Realistic mock data for all required and optional fields
   - variants/${formattedComponentName}Default.tsx - Basic implementation with field validation
   - ${isVariant ? '' : `${formattedComponentName}.tsx - Main component file with Sitecore pageContext wrappers`}
   
## Component Variants to Create
${variantListItems}

## Focus Areas
- Ensure accurate field type mapping from JIRA field types to Sitecore JSS types
- Implement proper type definitions for all fields and parameters
- Create comprehensive mock data following our conventions
- Set up basic component structure with proper field validation
- Only implement minimal UI elements and placeholder content

This task is focused on creating a correct data structure and component scaffold, not on styling or complex UI implementation.`
}