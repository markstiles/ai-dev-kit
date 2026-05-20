// Default prompt generator - no additional imports needed

/**
 * Generate a default prompt
 */
export function generateDefaultPrompt(
  componentName: string,
  jiraTicket: string | undefined,
  figmaUrl: string,
  variants: string[],
  framework: string,
  isVariant = false,
  variantOf?: string
): string {
  let promptStart = '';
  const sourceComponent = variantOf || componentName;
  
  if (isVariant) {
    if (variantOf) {
      if (jiraTicket) {
        promptStart = `Build a variant (${componentName}) for the existing ${sourceComponent} component for ${framework} based on JIRA ticket ${jiraTicket} and Figma design at ${figmaUrl}.`;
      } else {
        promptStart = `Build a variant (${componentName}) for the existing ${sourceComponent} component for ${framework} based on Figma design at ${figmaUrl}.`;
      }
    } else {
      if (jiraTicket) {
        promptStart = `Build additional variant(s) for the existing ${componentName} component for ${framework} based on JIRA ticket ${jiraTicket} and Figma design at ${figmaUrl}.`;
      } else {
        promptStart = `Build additional variant(s) for the existing ${componentName} component for ${framework} based on Figma design at ${figmaUrl}.`;
      }
    }
  } else {
    if (jiraTicket) {
      promptStart = `Build a ${componentName} component for ${framework} based on JIRA ticket ${jiraTicket} and Figma design at ${figmaUrl}.`;
    } else {
      promptStart = `Build a ${componentName} component for ${framework} based on Figma design at ${figmaUrl}.`;
    }
  }

  return `
${promptStart}

Please create the following variant${variants.length > 1 ? "s" : ""}:
${variants.map((variant) => `- ${variant}`).join("\n")}

The component should be responsive, accessible, and follow best practices.
Use TypeScript and include proper prop types.
Include comments explaining any complex logic.
Cross reference the design data from figma with the projects tailwind configuration to ensure accurate utility class usage.
Use the copilot-instructions for design patterns and conventions.
${isVariant ? `\nEnsure the new variant(s) match the style and API of the existing component.` : ""}
`
}