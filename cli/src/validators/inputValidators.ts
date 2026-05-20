import { ValidationResult } from "../types"

/**
 * Validate component name format
 */
export function validateComponentName(name: string): ValidationResult {
  if (!name) {
    return { valid: false, error: 'Component name is required' }
  }
  
  if (!name.match(/^[A-Z][a-zA-Z0-9]*$/)) {
    return { 
      valid: false, 
      error: 'Component name must be PascalCase (start with uppercase letter, contain only letters and numbers)' 
    }
  }
  
  if (name.length < 2) {
    return { valid: false, error: 'Component name must be at least 2 characters long' }
  }
  
  if (name.length > 50) {
    return { valid: false, error: 'Component name must be 50 characters or less' }
  }
  
  return { valid: true }
}

/**
 * Validate JIRA ticket format
 */
export function validateJiraTicket(ticket: string): ValidationResult {
  if (!ticket) {
    return { valid: false, error: 'JIRA ticket is required' }
  }
  
  if (!ticket.match(/^[A-Z]+-\d+$/)) {
    return { 
      valid: false, 
      error: 'JIRA ticket must be in format: PROJECT-123 (uppercase letters, dash, numbers)' 
    }
  }
  
  return { valid: true }
}

/**
 * Validate Figma URL format
 */
export function validateFigmaUrl(url: string): ValidationResult {
  if (!url) {
    return { valid: false, error: 'Figma URL is required' }
  }
  
  try {
    const parsedUrl = new URL(url)
    
    if (!parsedUrl.hostname.includes('figma.com')) {
      return { 
        valid: false, 
        error: 'URL must be a valid Figma URL (figma.com domain)' 
      }
    }
    
    return { valid: true }
  } catch {
    return { 
      valid: false, 
      error: 'Invalid URL format. Must be a valid URL starting with http:// or https://' 
    }
  }
}

/**
 * Validate template type
 */
export function validateTemplateType(template: string): ValidationResult {
  const validTemplates = ['default', 'detailed', 'modular']
  
  if (!validTemplates.includes(template)) {
    return {
      valid: false,
      error: `Invalid template type: ${template}. Valid options: ${validTemplates.join(', ')}`
    }
  }
  
  return { valid: true }
}

/**
 * Validate output format
 */
export function validateOutputFormat(output: string): ValidationResult {
  const validFormats = ['console', 'clipboard', 'both']
  
  if (!validFormats.includes(output)) {
    return {
      valid: false,
      error: `Invalid output format: ${output}. Valid options: ${validFormats.join(', ')}`
    }
  }
  
  return { valid: true }
}

/**
 * Validate framework name
 */
export function validateFramework(framework: string): ValidationResult {
  if (!framework) {
    return { valid: false, error: 'Framework is required' }
  }
  
  if (framework.length < 2) {
    return { valid: false, error: 'Framework name must be at least 2 characters long' }
  }
  
  return { valid: true }
}