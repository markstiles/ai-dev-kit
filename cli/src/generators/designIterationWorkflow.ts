import { pascalCase } from "change-case"
import { formatVariantListItems } from "../utils/stringFormatters"

/**
 * Interface for tracking iteration state
 */
export interface IterationState {
  componentName: string
  figmaUrl: string | FigmaBreakpointUrls
  localUrl: string
  variants: string[]
  currentIteration: number
  maxIterations: number
  changeHistory: string[]
  screenshotHistory: string[]
  improvements: string[]
}

export interface FigmaBreakpointUrls {
  mobile?: string
  tablet?: string
  desktop?: string
  wide?: string
  default?: string // fallback URL
}

/**
 * Generate a comprehensive workflow prompt for iterative design matching
 * that coordinates screenshot capture, Figma comparison, and progressive improvements
 */
export function generateDesignIterationWorkflow(state: IterationState): string {
  const formattedComponentName = pascalCase(state.componentName)
  const variantListItems = formatVariantListItems(state.variants, state.componentName)
  
  // Handle multiple Figma URLs for different breakpoints
  const figmaUrls = typeof state.figmaUrl === 'string' 
    ? { default: state.figmaUrl }
    : state.figmaUrl
  
  return `When generating code, please follow these user provided coding instructions:
<instructions>
@include:.github/copilot/core.md
@include:.github/copilot/components.md
@include:.github/copilot/styling.md
@include:.github/copilot/mcp-integration.md
@include:.github/copilot/design-system.md
</instructions>

# ${formattedComponentName} Design Iteration Workflow

## Current State
- **Component**: ${formattedComponentName}
- **Iteration**: ${state.currentIteration} of ${state.maxIterations}
- **Local URL**: ${state.localUrl}
- **Figma Design(s)**: ${typeof state.figmaUrl === 'string' ? state.figmaUrl : 'Multiple breakpoint-specific URLs'}
- **Progress**: ${Math.round((state.currentIteration / state.maxIterations) * 100)}% complete

## Workflow Steps
Follow these steps in order for this iteration:

### 1. Capture Current State
Use the MCP Puppeteer tools to capture responsive screenshots:

\`\`\`
# Navigate to the component
Call puppeteer_navigate with: ${state.localUrl}

# Capture screenshots at different breakpoints:
Call puppeteer_screenshot for each viewport:
- Mobile (375x667): name "screenshots/${formattedComponentName.toLowerCase()}/iteration-${state.currentIteration}/mobile.png"
- Tablet (768x1024): name "screenshots/${formattedComponentName.toLowerCase()}/iteration-${state.currentIteration}/tablet.png" 
- Desktop (1440x900): name "screenshots/${formattedComponentName.toLowerCase()}/iteration-${state.currentIteration}/desktop.png"
- Wide (1920x1080): name "screenshots/${formattedComponentName.toLowerCase()}/iteration-${state.currentIteration}/wide.png"

Optional: Use selector "[data-testid='${formattedComponentName.toLowerCase()}']" to capture just the component
\`\`\`

### 2. Get Figma Reference Data
Use the get_figma_data tool to extract design specifications for each breakpoint:

${Object.entries(figmaUrls).map(([breakpoint, url]) => 
  url ? `**${breakpoint.charAt(0).toUpperCase() + breakpoint.slice(1)}**: \`get_figma_data\` with ${url}` : ''
).filter(Boolean).join('\n')}

Focus on: layout, typography, colors, spacing, responsive behavior for each breakpoint

### 3. Perform Visual Comparison
Compare the screenshot with Figma design and identify:
- **Layout differences**: positioning, sizing, alignment issues
- **Typography variances**: font size, weight, line height, color mismatches
- **Spacing problems**: incorrect padding, margins, or gaps
- **Color discrepancies**: background, text, border color differences
- **Responsive behavior**: breakpoint and container query issues

### 4. Prioritize Changes for This Iteration
${state.currentIteration === 1 ? `
**Iteration 1 Focus - Foundation**:
- Establish correct overall layout structure
- Set primary typography (font families, base sizes)
- Apply main brand colors
- Implement basic responsive grid` : 
state.currentIteration === 2 ? `
**Iteration 2 Focus - Refinement**:
- Fine-tune spacing and padding values
- Adjust typography details (line heights, font weights)
- Perfect color accuracy and contrast
- Improve responsive behavior` : `
**Iteration ${state.currentIteration} Focus - Polish**:
- Address remaining micro-details
- Perfect pixel-level alignment
- Ensure cross-browser consistency
- Optimize performance`}

### 5. Implement Changes
Update these component files with targeted improvements:
${state.variants.map(v => `- src/components/vxa/${state.componentName.toLowerCase()}/variants/${pascalCase(v)}.tsx`).join('\n')}

### 6. Document Changes
Record specific changes made in this iteration for tracking progress.

## Variants to Process
${variantListItems}

## Change History
${state.changeHistory.length > 0 ? 
  state.changeHistory.map((change, i) => `${i + 1}. ${change}`).join('\n') : 
  'No previous changes - starting fresh iteration process'
}

## Success Criteria for This Iteration
- [ ] Screenshot captures current state accurately
- [ ] Figma design data extracted successfully
- [ ] Visual differences identified and prioritized
- [ ] At least 3-5 targeted improvements implemented
- [ ] Component renders without errors
- [ ] Visual similarity to Figma design improved from previous iteration

## Next Steps
After completing this iteration:
1. Save the updated screenshot to compare with next iteration
2. Document the specific changes made
3. ${state.currentIteration < state.maxIterations ? 
     `Prepare for iteration ${state.currentIteration + 1}` : 
     'Finalize component and create summary of all improvements'}

## Quality Checks
Before marking this iteration complete:
- [ ] All variants render correctly
- [ ] No console errors or warnings
- [ ] Responsive behavior works across breakpoints
- [ ] Typography is readable and accessible
- [ ] Colors meet contrast requirements
- [ ] Code follows project conventions

This systematic approach ensures steady progress toward pixel-perfect design implementation while maintaining high code quality.`
}

/**
 * Generate a summary prompt for completed iterations
 */
export function generateIterationSummary(state: IterationState): string {
  const formattedComponentName = pascalCase(state.componentName)
  
  return `# ${formattedComponentName} Design Iteration Summary

## Process Completed
Successfully completed ${state.currentIteration} iterations of design matching for the ${formattedComponentName} component.

## Original vs Final Comparison
- **Figma Design**: ${state.figmaUrl}
- **Final Implementation**: ${state.localUrl}
- **Total Iterations**: ${state.currentIteration}

## Improvements Made
${state.improvements.length > 0 ? 
  state.improvements.map((improvement, i) => `${i + 1}. ${improvement}`).join('\n') : 
  'No improvements tracked'
}

## Change History
${state.changeHistory.length > 0 ? 
  state.changeHistory.map((change, i) => `**Iteration ${i + 1}**: ${change}`).join('\n') : 
  'No changes tracked'
}

## Final Assessment
Use the \`take_screenshot\` tool one final time to capture the completed component and compare with the original Figma design to assess final accuracy.

## Recommendations
Based on the iteration process, provide:
1. **Design System Improvements**: Patterns or tokens that could be added
2. **Component Enhancements**: Additional variants or features that would be valuable
3. **Process Improvements**: Ways to make future iterations more efficient

The component is now ready for production use with improved design fidelity.`
}