import { pascalCase } from "change-case"
import { formatVariantListItems } from "../utils/stringFormatters"

/**
 * Generate a styling-focused prompt for refining component appearance
 * using Figma data via MCP
 */
export function generateStylePrompt(
  componentName: string,
  figmaUrl: string,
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
@include:.github/copilot/styling.md
@include:.github/copilot/mcp-integration.md
</instructions>

# ${formattedComponentName} Component Styling

## Task Overview
Enhance the visual design and layout of the existing ${formattedComponentName} component using Figma designs.

## Design Source
- Figma Design: ${figmaUrl}

## Required Steps
1. Use the \`get_figma_data\` tool to retrieve design specifications from the Figma URL
2. Analyze the design tokens, spacing, typography, and responsive behavior
3. Update the component implementation with appropriate Tailwind classes
4. Enhance the following files with proper styling:
   ${variants.map(v => `   - variants/${pascalCase(v)}.tsx - Styling for the ${v} variant`).join('\n')}

## Variants to Style
${variantListItems}

## Focus Areas
- Map Figma design values to appropriate Tailwind classes and CSS variables
- Implement accurate spacing, padding, margins according to design specs
- Ensure proper responsive behavior with appropriate breakpoints
- Apply correct typography styles (font size, weight, line height)
- Implement appropriate container queries for component-specific responsiveness
- Create consistent styling across all variants while maintaining their unique appearance

This task is focused on visual styling and layout refinement based on Figma designs - assume the component's data structure and field handling are already correctly implemented.`
}