/**
 * Utility functions for working with Figma URLs and organizing breakpoint-specific designs
 */

export interface FigmaUrlInfo {
  fileId: string
  nodeId?: string
  baseUrl: string
}

/**
 * Parse a Figma URL to extract file ID and node ID
 */
export function parseFigmaUrl(url: string): FigmaUrlInfo | null {
  try {
    // First extract the file ID
    const fileIdRegex = /https:\/\/(?:www\.)?figma\.com\/(?:file|design)\/([A-Za-z0-9]+)/
    const fileMatch = url.match(fileIdRegex)
    
    if (!fileMatch) return null
    
    const fileId = fileMatch[1]
    
    // Then extract node-id from query parameters
    const nodeIdRegex = /node-id=([A-Za-z0-9%-]+)/
    const nodeMatch = url.match(nodeIdRegex)
    const nodeId = nodeMatch ? decodeURIComponent(nodeMatch[1]) : undefined
    
    return {
      fileId,
      nodeId,
      baseUrl: `https://www.figma.com/design/${fileId}`
    }
  } catch (error) {
    return null
  }
}

/**
 * Generate breakpoint-specific Figma URLs from a base file with different node IDs
 */
export function generateBreakpointUrls(
  baseFileId: string,
  nodeIds: {
    mobile?: string
    tablet?: string
    desktop?: string
    wide?: string
  }
): { [breakpoint: string]: string } {
  const urls: { [breakpoint: string]: string } = {}
  
  Object.entries(nodeIds).forEach(([breakpoint, nodeId]) => {
    if (nodeId) {
      urls[breakpoint] = `https://www.figma.com/design/${baseFileId}?node-id=${encodeURIComponent(nodeId)}`
    }
  })
  
  return urls
}

/**
 * Create a helper for common Figma workflow patterns
 */
export function createFigmaBreakpointHelper(baseFileId: string) {
  return {
    mobile: (nodeId: string) => `https://www.figma.com/design/${baseFileId}?node-id=${encodeURIComponent(nodeId)}`,
    tablet: (nodeId: string) => `https://www.figma.com/design/${baseFileId}?node-id=${encodeURIComponent(nodeId)}`,
    desktop: (nodeId: string) => `https://www.figma.com/design/${baseFileId}?node-id=${encodeURIComponent(nodeId)}`,
    wide: (nodeId: string) => `https://www.figma.com/design/${baseFileId}?node-id=${encodeURIComponent(nodeId)}`,
    all: (nodeIds: { mobile?: string, tablet?: string, desktop?: string, wide?: string }) => 
      generateBreakpointUrls(baseFileId, nodeIds)
  }
}

/**
 * Validate Figma URLs and provide helpful error messages
 */
export function validateFigmaUrls(urls: { [breakpoint: string]: string }): { 
  isValid: boolean
  errors: string[]
  warnings: string[]
} {
  const errors: string[] = []
  const warnings: string[] = []
  
  for (const [breakpoint, url] of Object.entries(urls)) {
    if (!url) continue
    
    const parsed = parseFigmaUrl(url)
    if (!parsed) {
      errors.push(`Invalid Figma URL for ${breakpoint}: ${url}`)
      continue
    }
    
    if (!parsed.nodeId) {
      warnings.push(`${breakpoint} URL missing node-id - will use file root`)
    }
  }
  
  return {
    isValid: errors.length === 0,
    errors,
    warnings
  }
}

/**
 * Helper to generate CLI command examples for different breakpoint scenarios
 */
export function generateBreakpointExamples(componentName: string, localUrl: string, baseFileId: string) {
  return {
    singleUrl: `npm run vxa -- DesignIterate ${componentName} "https://www.figma.com/design/${baseFileId}?node-id=123-456" "${localUrl}"`,
    
    mobileDesktop: `npm run vxa -- DesignIterate ${componentName} "https://www.figma.com/design/${baseFileId}" "${localUrl}" --figma-mobile "https://www.figma.com/design/${baseFileId}?node-id=123-456" --figma-desktop "https://www.figma.com/design/${baseFileId}?node-id=789-012"`,
    
    allBreakpoints: `npm run vxa -- DesignIterate ${componentName} "https://www.figma.com/design/${baseFileId}" "${localUrl}" --figma-mobile "https://www.figma.com/design/${baseFileId}?node-id=123-456" --figma-tablet "https://www.figma.com/design/${baseFileId}?node-id=234-567" --figma-desktop "https://www.figma.com/design/${baseFileId}?node-id=345-678" --figma-wide "https://www.figma.com/design/${baseFileId}?node-id=456-789"`
  }
}