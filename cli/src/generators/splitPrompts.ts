import { pascalCase } from "change-case"
import { formatVariantListItems } from "../utils/stringFormatters"
import { SplitPrompts } from "../types"

/**
 * Generate split prompts for a more manageable component development workflow.
 * Returns four separate prompts for scaffolding, data modeling, styling, and design system alignment.
 */
export function generateSplitPrompts(
  componentName: string,
  jiraTicket: string | undefined,
  figmaUrl: string,
  variants: string[],
  framework: string,
  isVariant = false,
): SplitPrompts {
  const formattedComponentName = pascalCase(componentName)
  
  // Format variants nicely for display
  const variantListItems = formatVariantListItems(variants, componentName)
  
  // SCAFFOLD PROMPT
  const scaffoldPrompt = `When generating code, please follow these user provided coding instructions:
<instructions>
@include:.github/copilot/core.md
@include:.github/copilot/scaffold-component.md
</instructions>

# ${formattedComponentName} Component - Scaffolding Phase

## Overview
Create the basic structure for a Sitecore JSS ${formattedComponentName} component.
${jiraTicket ? `- JIRA Ticket: ${jiraTicket} (Extract component requirements from this ticket)` : ''}
- Framework: ${framework}

## Task
${jiraTicket 
  ? `1. First retrieve the component field definitions from JIRA ticket ${jiraTicket} using mcp-atlassian
2. Analyze and organize the required fields, optional fields, and parameters`
  : `1. Define appropriate fields for this component type based on similar existing components
2. Organize the fields into required and optional categories`}
3. Create a basic component scaffold with the following files:

## Files to Create (Scaffold Phase)
- ${formattedComponentName}.props.ts - Type definitions based on Jira fields
- ${formattedComponentName}.mock.tsx - Basic mock data structure (minimal implementation)
- variants/${formattedComponentName}Default.tsx - Default implementation with field validation
${variants.filter(v => v !== `${formattedComponentName}Default`).map(variant => `- variants/${pascalCase(variant)}.tsx - Minimal implementation of ${variant}`).join('\n')}
- ${formattedComponentName}.tsx - Basic exports with Sitecore pageContext
- ${formattedComponentName}.stories.tsx - Story file for component

## Variants to Create
${variantListItems}

## Focus Areas
- Create a minimal working component (no styling focus yet)
- Ensure the component structure follows our established patterns

Important: This is just the scaffolding phase - focus on structure and types, not appearance or styling.`

  // DATA MODELING PROMPT
  const dataModelingPrompt = `When generating code, please follow these user provided coding instructions:
<instructions>
@include:.github/copilot/core.md
@include:.github/copilot/mcp-integration.md
@include:.github/copilot/data-typing.md
@include:.github/copilot/data-modeling.md
</instructions>

# ${formattedComponentName} Component - Data Modeling Phase

## Overview
Implement detailed data modeling for the ${formattedComponentName} component ${jiraTicket ? 'based on Jira specifications' : 'following best practices'}.
${jiraTicket ? `- JIRA Ticket: ${jiraTicket} (Extract detailed field definitions from this ticket)` : ''}
- Framework: ${framework}

## Task
${jiraTicket 
  ? `1. Use mcp-atlassian to retrieve complete JIRA ticket ${jiraTicket} data
2. Extract the field definitions table, noting:`
  : `1. Review the component scaffolding created in the previous phase
2. Enhance the data model with best practices, considering:`}
   - Field names and machine names
   - Field types and corresponding Sitecore field types
   - Required vs optional status
   - Any special validation rules or constraints
   - Enumeration values for dropdown fields
3. Update the component files with proper type definitions and mock data

## Files to Update
- ${formattedComponentName}.props.ts - Update with complete type definitions
- ${formattedComponentName}.mock.tsx - Create comprehensive mock data for all fields
- variants/${formattedComponentName}Default.tsx - Ensure proper field validation
- ${formattedComponentName}.tsx - Update export with proper pageContext integration

## Focus Areas
- Implement accurate TypeScript interfaces based on Jira field definitions
- Create realistic, comprehensive mock data for all fields
- Map Jira field types to Sitecore JSS field types correctly
- Implement proper null checking and field validation
- Handle complex data types correctly (link lists, video fields, etc.)

Important: This phase focuses on data structure accuracy - ensure all fields are correctly typed and mock data is realistic.`

  // STYLING PROMPT
  const stylingPrompt = `When generating code, please follow these user provided coding instructions:
<instructions>
@include:.github/copilot/core.md
@include:.github/copilot/mcp-integration.md
@include:.github/copilot/styling-single-attempt.md
</instructions>

# ${formattedComponentName} Component - Styling Phase

## Overview
Apply detailed styling to the ${formattedComponentName} component based on Figma design specifications.
- Figma Design: ${figmaUrl}
- Framework: ${framework}

## Task
1. Use figma MCP to retrieve detailed design specifications from the Figma URL
2. Analyze design tokens, spacing, typography, and layout structure
3. Apply appropriate Tailwind classes to match the design exactly
4. Implement responsive behavior based on mobile, tablet, and desktop designs

## Files to Update
${variants.map(variant => `- variants/${pascalCase(variant)}.tsx - Apply styling to the ${variant} variant`).join('\n')}

## Focus Areas
- Match the Figma design exactly using Tailwind utility classes
- Map Figma colors to design system tokens and CSS variables
- Implement precise spacing, padding, and margins
- Apply correct typography (font size, weight, line height)
- Create responsive layouts using container queries
- Ensure accessibility with proper contrast and semantic HTML

Important: This phase focuses on visual styling - reference the design-system.md file for available tokens and variables.`

  // DESIGN SYSTEM PROMPT
  const designSystemPrompt = `When generating code, please follow these user provided coding instructions:
<instructions>
@include:.github/copilot/core.md
@include:.github/copilot/design-system.md
</instructions>

# ${formattedComponentName} Component - Design System Alignment & Code Formatting Phase

## Overview
This phase focuses on two main aspects:
1. Ensuring proper alignment with VXA design system tokens and guidelines
2. Applying consistent code formatting and linting standards
- Figma Design: ${figmaUrl}
- Framework: ${framework}

## Task 1: Design System Alignment
1. Review the design system documentation (.github/copilot/design-system.md):
   - Color tokens and variables
   - Typography classes and scales
   - Spacing utilities
   - Border radius values
   - Shadow definitions
2. Analyze and update component markup:
   - Replace direct color values with design system tokens
   - Update typography to use vxa-prefixed classes
   - Fix inconsistent spacing patterns
   - Standardize border radius and shadow values

3. Apply design system classes to all variants:
${variants.map(variant => `   - variants/${pascalCase(variant)}.tsx - Align ${variant} with design system`).join('\n')}

## Task 2: Code Formatting and Linting
1. Apply consistent code formatting:
   - Indentation: 2 spaces
   - Line endings: LF (Unix-style)
   - Trailing commas where appropriate
   - No trailing whitespace
   - Single blank line at end of files
   
2. Format JSX and TSX:
   - Organize imports (React first, then external, then internal)
   - Use consistent attribute ordering in JSX elements
   - Break long lines at logical points (max 100 characters)
   - Add proper spacing around operators and brackets
   - Use parentheses for multi-line JSX
   
3. Format Tailwind Classes:
   - Group related utilities (layout, typography, spacing, etc.)
   - Remove duplicate or conflicting classes
   - Sort responsive/state variants consistently
   - Break long class strings into multiple lines for readability

4. TypeScript and ESLint Standards:
   - Fix any TypeScript errors or warnings
   - Address ESLint issues (unused vars, proper hooks usage, etc.)
   - Use proper type annotations where inferred types are unclear
   - Remove any eslint-disable comments if possible

## Focus Areas
- Replace hardcoded colors with design system tokens
- Use vxa-prefixed classes instead of standard Tailwind classes
- Apply consistent spacing using design system scale
- Implement proper responsive typography scaling
- Use standard component patterns from design system
- Maintain visual hierarchy with design system tokens
- Ensure consistent code style across all files
- Follow project linting rules without exceptions
- Format code for maximum readability
- Remove any unnecessary whitespace or comments

Important: This phase is the final quality check - ensure both design system compliance and perfect code formatting.`

  return {
    scaffoldPrompt,
    dataModelingPrompt,
    stylingPrompt,
    designSystemPrompt
  }
}