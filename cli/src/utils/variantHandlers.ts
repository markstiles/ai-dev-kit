/**
 * Process and validate variant names
 */
export function processVariants(
  componentName: string,
  variantsList: string[],
  isVariant: boolean = false
): string[] {
  if (isVariant) {
    // When creating variants for existing components, only use provided variants
    return variantsList
  }
  
  // For new components, ensure we have at least a default variant
  if (variantsList.length > 0) {
    return [`${componentName}Default`, ...variantsList]
  }
  
  return [`${componentName}Default`]
}

/**
 * Parse variants from command line input
 */
export function parseVariantsFromInput(
  variantsFlag?: string,
  positionalArgs?: string[]
): string[] {
  if (variantsFlag) {
    // Handle comma-separated variants from the --variants flag
    return variantsFlag.split(',').map((v: string) => v.trim())
  }
  
  if (positionalArgs && positionalArgs.length > 0) {
    // Filter out any args that start with -- (these are flags, not variant names)
    // Also filter out any args that follow a flag (these are flag values, not variant names)
    const filteredArgs: string[] = []
    let skipNext = false
    
    for (const arg of positionalArgs) {
      if (skipNext) {
        skipNext = false
        continue
      }
      
      if (arg.startsWith('--')) {
        skipNext = true // Skip the next argument as it's likely a flag value
        continue
      }
      
      filteredArgs.push(arg)
    }
    
    return filteredArgs
  }
  
  // Return empty array if no variants provided
  return []
}

/**
 * Validate variant names
 */
export function validateVariantNames(variants: string[]): { valid: boolean; errors: string[] } {
  const errors: string[] = []
  
  for (const variant of variants) {
    // Check if variant name is PascalCase
    if (!/^[A-Z][a-zA-Z0-9]*$/.test(variant)) {
      errors.push(`Variant name "${variant}" must be PascalCase (e.g., ButtonPrimary)`)
    }
    
    // Check if variant name is too short
    if (variant.length < 2) {
      errors.push(`Variant name "${variant}" is too short`)
    }
    
    // Check if variant name is too long
    if (variant.length > 50) {
      errors.push(`Variant name "${variant}" is too long (max 50 characters)`)
    }
  }
  
  return {
    valid: errors.length === 0,
    errors
  }
}