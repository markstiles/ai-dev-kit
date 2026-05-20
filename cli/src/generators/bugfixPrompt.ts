import { pascalCase } from "change-case"

/**
 * Generate a bug fix prompt focused on diagnosing and fixing issues
 * in an existing component based on a Jira ticket
 */
export function generateBugfixPrompt(
  componentName: string,
  jiraTicket: string | undefined,
  figmaUrl: string,
  variants: string[],
  framework: string,
): string {
  const formattedComponentName = pascalCase(componentName)

  // Format variants for reference if they exist
  const variantSection = variants.length > 0 
    ? `\n## Component Variants\nThis component has the following variants that may be affected:\n${variants.map(v => `- ${v}`).join('\n')}`
    : ''

  return `# Bug Fix: ${formattedComponentName} Component

## Bug Details
- Component: ${formattedComponentName}
${jiraTicket ? `- JIRA Ticket: ${jiraTicket} (Reference for detailed bug description)` : ''}
- Figma Design: ${figmaUrl} (Reference for correct design implementation)
- Framework: ${framework} ${variantSection}

## Analysis Approach
1. 🔍 **Understanding the Bug**:
${jiraTicket ? `   - Analyze the bug description in Jira ticket ${jiraTicket}` : '   - Analyze the component for potential issues'}
   - Identify whether it's a visual bug, functional issue, or performance problem
   - Check if the bug appears in specific variants or all implementations
   - Verify if the bug is reproducible in all environments or specific conditions

2. 📋 **Technical Investigation**:
   - Examine the ${formattedComponentName} component code thoroughly
   - Look for issues with field handling, validation, or component structure
   - Check for prop type issues, missing null checks, or undefined handling
   - Review event handlers and state management if applicable
   - Verify conditional rendering logic

3. 🧪 **Testing Considerations**:
   - Suggest tests that would have caught this bug
   - Ensure the fix includes appropriate test coverage
   - Consider edge cases that might be related to the issue

4. 🎨 **Design Compliance**:
   - Compare current implementation with Figma designs
   - Check if design tokens or Tailwind classes are used correctly
   - Verify responsive behavior matches design specifications

5. ♿ **Accessibility Impact**:
   - Check if the bug affects accessibility features
   - Ensure the fix maintains or improves WCAG compliance

## Implementation Guidelines
- Provide a clear explanation of the root cause
- Suggest a minimal fix that addresses the issue without introducing new complexity
- Follow the established patterns in the codebase
- Maintain compatibility with existing API
- Include any additional error handling or validation as needed

Please diagnose and fix this bug using the above structured approach, keeping changes minimal and focused on the specific issue at hand.`
}