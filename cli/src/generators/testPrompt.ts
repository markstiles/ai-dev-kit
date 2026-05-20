import { pascalCase } from "change-case"

/**
 * Generate a test-focused prompt for creating component tests
 */
export function generateTestPrompt(
  componentName: string,
  variants: string[],
  framework: string,
): string {
  const formattedComponentName = pascalCase(componentName)
  
  return `When generating code, please follow these user provided coding instructions:
<instructions>
@include:.github/copilot/core.md
@include:.github/copilot/components.md
@include:.github/copilot/data-typing.md
@include:.github/copilot/testing-docs.md
</instructions>

# ${formattedComponentName} Component Testing

## Task Overview
Create comprehensive tests for the ${formattedComponentName} component to ensure proper rendering and functionality.

## Required Steps
1. Analyze the existing component implementation to understand its structure and behavior
2. Create the following test files:
   - ${formattedComponentName}.test.tsx - Main component test suite
   - Additional test files if necessary for complex functionality

## Test Requirements
1. Test basic rendering without errors
2. Test all component variants:
   ${variants.map(v => `   - Test the ${v} variant renders correctly`).join('\n')}
3. Test field validation and fallbacks:
   - Test rendering with all required fields
   - Test rendering with missing required fields (should use NoDataFallback)
   - Test optional fields presence and absence
4. Test any interactive functionality if applicable
5. Test accessibility compliance

## Testing Approach
- Use React Testing Library for component testing
- Use Jest for test assertions
- Mock any necessary dependencies
- Create appropriate test fixtures based on component mock data
- Write meaningful test descriptions following our standards
- Focus on behavior rather than implementation details

This task is focused on creating a comprehensive test suite that verifies the component works correctly under various conditions.`
}