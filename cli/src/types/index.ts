export interface PromptOptions {
  template: TemplateType
  output: OutputFormat
  framework: string
  isVariant?: boolean
  variantOf?: string
  bugfix?: boolean
}

export type TemplateType = "default" | "detailed" | "modular"
export type OutputFormat = "console" | "clipboard" | "both"

export interface ComponentPromptOptions {
  template: TemplateType
  output: OutputFormat
  framework: string
  isVariant?: boolean
  variantOf?: string
  bugfix?: boolean
  scaffold?: boolean
  style?: boolean
  test?: boolean
  split?: boolean
  figma?: string
  variants?: string
  modules?: string
}

export interface PromptGeneratorConfig {
  componentName: string
  jiraTicket: string
  figmaUrl: string
  variants: string[]
  framework: string
  isVariant?: boolean
  variantOf?: string
}

export interface WorkflowOptions {
  scaffold: boolean
  style: boolean
  test: boolean
}

export interface SplitPrompts {
  scaffoldPrompt: string
  dataModelingPrompt: string
  stylingPrompt: string
  designSystemPrompt: string
}

export interface ValidationResult {
  valid: boolean
  error?: string
}

export interface ScaffolderOptions {
  // Legacy interface - keeping for backward compatibility
  componentName: string
  variants: string[]
}