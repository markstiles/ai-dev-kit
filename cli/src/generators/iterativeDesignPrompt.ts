import { pascalCase } from "change-case"
import { formatVariantListItems } from "../utils/stringFormatters"

/**
 * Generate an iterative design matching prompt that takes screenshots
 * and compares with Figma designs to progressively improve component styling
 */
export function generateIterativeDesignPrompt(
  componentName: string,
  figmaUrl: string,
  variants: string[],
  framework: string,
  localUrl: string,
  iteration: number = 1,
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
@include:.github/copilot/design-system.md
</instructions>

# ${formattedComponentName} Component - Iterative Design Matching (Iteration ${iteration})

## Task Overview
Progressively improve the ${formattedComponentName} component by comparing screenshots of the current implementation with Figma designs. Each iteration should get the component closer to the target design.

## Design Sources
- Figma Design: ${figmaUrl}
- Local Development: ${localUrl}

## Required Steps
1. **Capture Current State**: Use the \`puppeteer_navigate\` and \`puppeteer_screenshot\` tools to capture the current component at ${localUrl}
2. **Get Figma Reference**: Use the \`get_figma_data\` tool to retrieve design specifications from the Figma URL  
3. **Compare & Analyze**: Compare the screenshot with Figma design and identify specific differences:
   - Layout discrepancies (positioning, sizing, alignment)
   - Typography differences (font size, weight, line height, color)
   - Spacing issues (padding, margins, gaps)
   - Color variations (background, text, borders)
   - Visual hierarchy problems
   - Responsive behavior differences
4. **Prioritize Changes**: Focus on the most impactful visual differences first
5. **Implement Improvements**: Update the component with targeted fixes

## Variants to Improve
${variantListItems}

## Iteration Strategy
This is iteration ${iteration}. Focus on:
${iteration === 1 ? 
  '- Overall layout structure and major spacing\n- Primary colors and typography\n- Basic responsiveness' :
  iteration === 2 ?
  '- Fine-tune spacing and padding\n- Adjust typography details\n- Improve color accuracy' :
  '- Polish final details\n- Perfect micro-interactions\n- Ensure pixel-perfect alignment'
}

## Files to Update
${variants.map(v => `- variants/${pascalCase(v)}.tsx - Update styling for the ${v} variant`).join('\n')}

## Success Criteria
- Screenshot matches Figma design more closely than previous iteration
- No regressions in existing functionality
- Improved visual consistency across variants
- Better responsive behavior at different screen sizes

## Analysis Framework
For each discrepancy found, provide:
1. **What's different**: Specific description of the visual difference
2. **Why it matters**: Impact on user experience or design consistency
3. **How to fix**: Specific Tailwind classes or CSS changes needed
4. **Priority**: High/Medium/Low based on visual impact

This iterative approach ensures steady progress toward pixel-perfect design implementation while maintaining code quality and functionality.`
}

/**
 * Generate a comparison analysis prompt for analyzing differences
 * between current implementation and Figma design
 */
export function generateDesignComparisonPrompt(
  componentName: string,
  figmaUrl: string,
  screenshotPath: string,
  previousChanges: string[] = []
): string {
  const formattedComponentName = pascalCase(componentName)
  
  return `# ${formattedComponentName} Design Comparison Analysis

## Task
Analyze the visual differences between the current component implementation and the Figma design to identify specific improvements needed.

## Sources
- Figma Design: ${figmaUrl}
- Current Screenshot: ${screenshotPath}

## Analysis Required
1. **Get Figma Data**: Use \`get_figma_data\` tool to extract design specifications
2. **Capture Screenshot**: Use \`puppeteer_navigate\` and \`puppeteer_screenshot\` to capture current state
3. **Compare Visual Elements**:
   - Layout structure and positioning
   - Typography (size, weight, line-height, color)
   - Spacing (padding, margins, gaps)
   - Colors (backgrounds, text, borders)
   - Dimensions (width, height, aspect ratios)
   - Visual hierarchy and alignment

3. **Identify Priority Differences**:
   - **High Priority**: Major layout or branding inconsistencies
   - **Medium Priority**: Typography and spacing refinements
   - **Low Priority**: Minor visual polish

## Previous Changes Applied
${previousChanges.length > 0 ? previousChanges.map(change => `- ${change}`).join('\n') : 'None - this is the first iteration'}

## Output Format
Provide analysis in this format:

### Differences Found
1. **[Element/Area]**: Description of difference
   - Current state: [what it looks like now]
   - Target state: [what it should look like]
   - Priority: High/Medium/Low
   - Suggested fix: [specific implementation]

### Recommended Changes
List specific Tailwind classes or CSS changes needed, prioritized by impact.

### Next Iteration Focus
Recommend which changes to tackle in the next iteration for maximum visual improvement.`
}