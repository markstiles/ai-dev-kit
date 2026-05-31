import * as fs from 'fs'
import * as path from 'path'
import { parseFigmaUrl } from '../utils/figmaHelpers'
import { FigmaApiClient, extractFigmaFileKey, getFigmaAccessToken } from '../utils/figmaApiClient'
import { convertFigmaVariablesToTokens } from '../utils/figmaTokenConverter'

export interface TokenValue {
  value: string | number
  type: string
}

export interface TokenCategory {
  [key: string]: TokenValue | TokenCategory
}

export interface TokensData {
  [category: string]: TokenCategory
}

export interface DesignSystemOptions {
  tokensFilePath?: string
  figmaUrl: string
  figmaToken?: string
  figmaOnly?: boolean
  outputPath?: string
  projectName?: string
  brandTheme?: string
  generateCSS?: boolean
  validateOnly?: boolean
  allThemes?: boolean // Generate separate files for all themes
}

/**
 * Parse tokens.json file and extract design tokens
 */
function parseTokensFile(filePath: string): TokensData {
  try {
    const content = fs.readFileSync(filePath, 'utf8')
    return JSON.parse(content)
  } catch (error) {
    throw new Error(`Failed to parse tokens file: ${(error as Error).message}`)
  }
}

/**
 * Resolve token references to actual values
 */
function resolveTokenReference(value: string, tokensData: TokensData): string {
  if (!value.startsWith('{') || !value.endsWith('}')) {
    return value
  }
  
  const reference = value.slice(1, -1) // Remove { and }
  const parts = reference.split('.')
  
  let current: any = tokensData['Color Theming/Value']
  for (const part of parts) {
    if (current && typeof current === 'object' && part in current) {
      current = current[part]
    } else {
      return value // Return original if reference can't be resolved
    }
  }
  
  return current?.value || value
}

/**
 * Extract color tokens from the parsed data
 */
function extractColorTokens(tokensData: TokensData, brandTheme: string = 'Brand A'): { 
  baseColors: any[]
  semanticColors: any[]
  darkModeColors: any[]
} {
  const baseColors: any[] = []
  const semanticColors: any[] = []
  const darkModeColors: any[] = []

  // Extract base color values
  const colorTheming = tokensData['Color Theming/Value']
  if (colorTheming) {
    extractColorValues(colorTheming, '', baseColors, 'base', tokensData)
  }

  // Extract semantic colors for the brand
  const semanticLight = tokensData[`Color Semantics/${brandTheme}`]
  if (semanticLight) {
    extractColorValues(semanticLight, '', semanticColors, 'semantic', tokensData)
  }

  // Extract dark mode colors
  const semanticDark = tokensData[`Color Semantics/${brandTheme} Dark`]
  if (semanticDark) {
    extractColorValues(semanticDark, '', darkModeColors, 'semantic-dark', tokensData)
  }

  return { baseColors, semanticColors, darkModeColors }
}

/**
 * Recursively extract color values from token object
 */
function extractColorValues(
  obj: any, 
  prefix: string, 
  results: any[], 
  category: string = 'base',
  tokensData?: TokensData
): void {
  for (const [key, value] of Object.entries(obj)) {
    if (typeof value === 'object' && value !== null) {
      if ('value' in value && 'type' in value && value.type === 'color') {
        const tokenName = prefix ? `${prefix}.${key}` : key
        const resolvedValue = tokensData ? resolveTokenReference(value.value as string, tokensData) : value.value
        results.push({
          tokenName,
          value: resolvedValue,
          category,
          cssVariable: `--vxa-color-${tokenName.replace(/\./g, '-')}`,
          tailwindClass: generateTailwindColorClass(tokenName, category)
        })
      } else {
        extractColorValues(value, prefix ? `${prefix}.${key}` : key, results, category, tokensData)
      }
    }
  }
}

/**
 * Generate appropriate Tailwind class name for color tokens
 */
function generateTailwindColorClass(tokenName: string, category: string): string {
  const cleanName = tokenName.replace(/\./g, '-').toLowerCase()
  
  if (category === 'semantic' || category === 'semantic-dark') {
    return `bg-${cleanName}`
  }
  
  return `bg-${cleanName}`
}

/**
 * Convert color value to a consistent format and generate swatch HTML
 */
function generateColorSwatch(value: string, tokenName: string): string {
  // Clean up the value and ensure it's a valid CSS color
  let cleanValue = value.trim()
  
  // If it looks like a hex color without #, add it
  if (/^[0-9A-Fa-f]{6}$/.test(cleanValue)) {
    cleanValue = `#${cleanValue}`
  }
  
  // Remove any remaining curly braces from token references
  cleanValue = cleanValue.replace(/[{}]/g, '')
  
  // Create a simple color swatch using HTML
  return `<div style="display: inline-block; width: 20px; height: 20px; background-color: ${cleanValue}; border: 1px solid #ccc; border-radius: 4px; margin-right: 8px; vertical-align: middle;"></div>`
}

/**
 * Validate tokens structure and provide helpful feedback
 */
function validateTokensStructure(tokensData: TokensData, brandTheme: string): {
  isValid: boolean
  warnings: string[]
  errors: string[]
} {
  const warnings: string[] = []
  const errors: string[] = []
  
  // Check if brand theme exists
  const semanticPath = `Color Semantics/${brandTheme}`
  const tailwindPath = `Tailwind CSS Classes/${brandTheme}`
  
  if (!tokensData[semanticPath]) {
    warnings.push(`Brand theme "${brandTheme}" not found in Color Semantics. Available themes: ${Object.keys(tokensData).filter(k => k.startsWith('Color Semantics/')).map(k => k.replace('Color Semantics/', '')).join(', ')}`)
  }
  
  if (!tokensData[tailwindPath]) {
    warnings.push(`Brand theme "${brandTheme}" not found in Tailwind CSS Classes. Available themes: ${Object.keys(tokensData).filter(k => k.startsWith('Tailwind CSS Classes/')).map(k => k.replace('Tailwind CSS Classes/', '')).join(', ')}`)
  }
  
  // Check for basic required sections
  if (!tokensData['Color Theming/Value']) {
    errors.push('Missing "Color Theming/Value" section in tokens file')
  }
  
  return {
    isValid: errors.length === 0,
    warnings,
    errors
  }
}

/**
 * Extract typography tokens
 */
function extractTypographyTokens(tokensData: TokensData, brandTheme: string = 'Brand A'): {
  fontSizes: any[]
  fontWeights: any[]
  lineHeights: any[]
  fontFamilies: any[]
} {
  const fontSizes: any[] = []
  const fontWeights: any[] = []
  const lineHeights: any[] = []
  const fontFamilies: any[] = []

  // For dark mode themes, use the corresponding light mode theme for typography
  let typographyTheme = brandTheme
  if (brandTheme.endsWith(' Dark')) {
    typographyTheme = brandTheme.replace(' Dark', '')
  }

  const tailwindClasses = tokensData[`Tailwind CSS Classes/${typographyTheme}`]
  if (tailwindClasses) {
    // Font sizes
    if (tailwindClasses.fontSize) {
      extractTypographyValues(tailwindClasses.fontSize, 'fontSize', fontSizes)
    }
    
    // Font weights
    if (tailwindClasses.fontWeight) {
      extractTypographyValues(tailwindClasses.fontWeight, 'fontWeight', fontWeights)
    }
    
    // Line heights
    if (tailwindClasses.lineHeight) {
      extractTypographyValues(tailwindClasses.lineHeight, 'lineHeight', lineHeights)
    }
    
    // Font families
    if (tailwindClasses.fontFamily) {
      extractTypographyValues(tailwindClasses.fontFamily, 'fontFamily', fontFamilies)
    }
  }

  return { fontSizes, fontWeights, lineHeights, fontFamilies }
}

/**
 * Extract typography values
 */
function extractTypographyValues(obj: any, type: string, results: any[]): void {
  for (const [key, value] of Object.entries(obj)) {
    if (typeof value === 'object' && value !== null && 'value' in value) {
      results.push({
        tokenName: key,
        value: value.value,
        cssVariable: `--vxa-${type.replace(/([A-Z])/g, '-$1').toLowerCase()}-${key}`,
        tailwindClass: generateTailwindTypographyClass(key, type),
        type
      })
    }
  }
}

/**
 * Generate Tailwind typography class names
 */
function generateTailwindTypographyClass(tokenName: string, type: string): string {
  switch (type) {
    case 'fontSize':
      return `text-${tokenName}`
    case 'fontWeight':
      return `font-${tokenName}`
    case 'lineHeight':
      return `leading-${tokenName}`
    case 'fontFamily':
      return `font-${tokenName}`
    default:
      return `${type}-${tokenName}`
  }
}

/**
 * Extract spacing tokens
 */
function extractSpacingTokens(tokensData: TokensData, brandTheme: string = 'Brand A'): any[] {
  const spacing: any[] = []
  
  // For dark mode themes, use the corresponding light mode theme for spacing
  let spacingTheme = brandTheme
  if (brandTheme.endsWith(' Dark')) {
    spacingTheme = brandTheme.replace(' Dark', '')
  }
  
  const tailwindClasses = tokensData[`Tailwind CSS Classes/${spacingTheme}`]
  if (tailwindClasses && tailwindClasses.spacing) {
    extractSpacingValues(tailwindClasses.spacing, spacing)
  }

  return spacing
}

/**
 * Extract spacing values
 */
function extractSpacingValues(obj: any, results: any[]): void {
  for (const [key, value] of Object.entries(obj)) {
    if (typeof value === 'object' && value !== null && 'value' in value) {
      results.push({
        tokenName: key,
        value: value.value,
        cssVariable: `--vxa-spacing-${key}`,
        tailwindClass: `p-${key}, m-${key}`,
        remValue: `${(value.value as number) / 16}rem`,
        pixelValue: `${value.value}px`
      })
    }
  }
}

/**
 * Extract border radius tokens
 */
function extractBorderRadiusTokens(tokensData: TokensData, brandTheme: string = 'Brand A'): any[] {
  const borderRadius: any[] = []
  
  // For dark mode themes, use the corresponding light mode theme for border radius
  let radiusTheme = brandTheme
  if (brandTheme.endsWith(' Dark')) {
    radiusTheme = brandTheme.replace(' Dark', '')
  }
  
  const tailwindClasses = tokensData[`Tailwind CSS Classes/${radiusTheme}`]
  if (tailwindClasses && tailwindClasses.radius) {
    extractBorderRadiusValues(tailwindClasses.radius, borderRadius)
  }

  return borderRadius
}

/**
 * Extract border radius values
 */
function extractBorderRadiusValues(obj: any, results: any[]): void {
  for (const [key, value] of Object.entries(obj)) {
    if (typeof value === 'object' && value !== null && 'value' in value) {
      results.push({
        tokenName: key,
        value: value.value,
        cssVariable: `--vxa-border-radius-${key}`,
        tailwindClass: key === 'default' ? 'rounded-default' : `rounded-${key}`,
        remValue: value.value === 9999 ? '9999px' : `${(value.value as number) / 16}rem`
      })
    }
  }
}

/**
 * Generate the design system markdown content
 */
function generateDesignSystemMarkdown(
  tokensData: TokensData,
  figmaUrl: string,
  projectName: string = 'VXA',
  brandTheme: string = 'Brand A'
): string {
  const figmaInfo = parseFigmaUrl(figmaUrl)
  const colors = extractColorTokens(tokensData, brandTheme)
  const typography = extractTypographyTokens(tokensData, brandTheme)
  const spacing = extractSpacingTokens(tokensData, brandTheme)
  const borderRadius = extractBorderRadiusTokens(tokensData, brandTheme)

  return `# ${projectName} Design System Reference

This document serves as a reference for mapping Figma design tokens to CSS variables and Tailwind utility classes in the ${projectName} project. Use this reference when creating or modifying components to ensure consistency with the design system.

## Table of Contents

1. [Overview](#overview)
2. [Color System](#color-system)
3. [Typography](#typography)
4. [Spacing](#spacing)
5. [Border Radius](#border-radius)
6. [Usage in Components](#usage-in-components)
7. [Updating This Reference](#updating-this-reference)

## Overview

The ${projectName} design system implements a token-based approach where:

- Figma design tokens are mapped to CSS variables with the \`--vxa-*\` prefix
- These CSS variables are then mapped to Tailwind utility classes through the theme configuration
- When creating components, use the Tailwind utility classes to apply design tokens

**Figma File**: [${projectName} Design System](${figmaUrl})
**Brand Theme**: ${brandTheme}

## Summary

This design system includes:
- **${colors.baseColors.length}** base color tokens
- **${colors.semanticColors.length}** semantic color tokens${colors.darkModeColors.length > 0 ? `\n- **${colors.darkModeColors.length}** dark mode color tokens` : ''}
- **${typography.fontSizes.length}** font size tokens  
- **${typography.fontWeights.length}** font weight tokens
- **${typography.fontFamilies.length}** font family tokens
- **${spacing.length}** spacing tokens
- **${borderRadius.length}** border radius tokens

## Color System

### Primary Colors

These colors are used for primary UI elements, CTAs, and key interaction points.

| Preview | Figma Token | CSS Variable | Tailwind Class | Value | Usage |
|---------|-------------|--------------|----------------|-------|--------|
${colors.semanticColors
  .filter(color => color.tokenName.startsWith('primary') || color.tokenName.startsWith('secondary'))
  .map(color => `| ${generateColorSwatch(color.value, color.tokenName)} | ${color.tokenName} | \`${color.cssVariable}\` | \`${color.tailwindClass}\` | \`${color.value}\` | ${getColorUsage(color.tokenName)} |`)
  .join('\n')}

### Accent Colors

These colors are used for accents, highlights, and supporting UI elements.

| Preview | Figma Token | CSS Variable | Tailwind Class | Value | Usage |
|---------|-------------|--------------|----------------|-------|--------|
${colors.semanticColors
  .filter(color => color.tokenName.startsWith('accent') || color.tokenName.startsWith('on-primary'))
  .map(color => `| ${generateColorSwatch(color.value, color.tokenName)} | ${color.tokenName} | \`${color.cssVariable}\` | \`${color.tailwindClass}\` | \`${color.value}\` | ${getColorUsage(color.tokenName)} |`)
  .join('\n')}

### UI Colors

These colors are used for backgrounds, cards, borders, and other UI elements.

| Preview | Figma Token | CSS Variable | Tailwind Class | Value | Usage |
|---------|-------------|--------------|----------------|-------|--------|
${colors.semanticColors
  .filter(color => ['background', 'foreground', 'overlay', 'card', 'card-foreground', 'card-hover', 'popover', 'popover-foreground', 'border', 'input', 'ring', 'muted', 'muted-foreground'].includes(color.tokenName))
  .map(color => `| ${generateColorSwatch(color.value, color.tokenName)} | ${color.tokenName} | \`${color.cssVariable}\` | \`${color.tailwindClass}\` | \`${color.value}\` | ${getColorUsage(color.tokenName)} |`)
  .join('\n')}

### Feedback Colors

These colors are used for alerts, notifications, and feedback states.

| Preview | Figma Token | CSS Variable | Tailwind Class | Value | Usage |
|---------|-------------|--------------|----------------|-------|--------|
${colors.semanticColors
  .filter(color => color.tokenName.includes('destructive') || color.tokenName.includes('warning') || color.tokenName.includes('success') || color.tokenName.includes('info') || color.tokenName.includes('alert'))
  .map(color => `| ${generateColorSwatch(color.value, color.tokenName)} | ${color.tokenName} | \`${color.cssVariable}\` | \`${color.tailwindClass}\` | \`${color.value}\` | ${getColorUsage(color.tokenName)} |`)
  .join('\n')}

## Typography

### Font Families

${projectName} uses specific font families for consistent typography across the brand.

| Figma Token | CSS Variable | Tailwind Class | Value |
|-------------|--------------|----------------|-------|
${typography.fontFamilies
  .map(font => `| fontFamily.${font.tokenName} | \`${font.cssVariable}\` | \`${font.tailwindClass}\` | ${font.value} |`)
  .join('\n')}

### Font Sizes

${projectName} uses a responsive text size system. The actual class names are project-specific — consult \`typography.instructions.md\` for the authoritative list.

| Figma Token | CSS Variable | Tailwind Class | Pixel Value | REM Value |
|-------------|--------------|----------------|-------------|-----------|
${typography.fontSizes
  .map(font => `| fontSize.${font.tokenName} | \`${font.cssVariable}\` | \`${font.tailwindClass}\` | ${font.value}px | ${((font.value as number) / 16).toFixed(2)}rem |`)
  .join('\n')}

**IMPORTANT**: Always use the project's typography classes (see \`typography.instructions.md\`) instead of standard Tailwind \`text-*\` classes to ensure proper responsive behavior. Not all typography classes include a line-height — check the generated docs.

### Font Weights

| Figma Token | CSS Variable | Tailwind Class | Value |
|-------------|--------------|----------------|-------|
${typography.fontWeights
  .map(font => `| fontWeight.${font.tokenName} | \`${font.cssVariable}\` | \`${font.tailwindClass}\` | ${font.value} |`)
  .join('\n')}

### Line Heights

| Figma Token | CSS Variable | Tailwind Class | Pixel Value | REM Value |
|-------------|--------------|----------------|-------------|-----------|
${typography.lineHeights
  .map(font => `| lineHeight.${font.tokenName} | \`${font.cssVariable}\` | \`${font.tailwindClass}\` | ${font.value}px | ${((font.value as number) / 16).toFixed(2)}rem |`)
  .join('\n')}

## Spacing

Spacing values for margin, padding, gap, etc.

| Figma Token | CSS Variable | Tailwind Class | REM Value | Pixel Value |
|-------------|--------------|----------------|-----------|-------------|
${spacing
  .map(space => `| spacing.${space.tokenName} | \`${space.cssVariable}\` | \`${space.tailwindClass}\` | ${space.remValue} | ${space.pixelValue} |`)
  .join('\n')}

## Border Radius

Border radius values for rounded corners.

| Figma Token | CSS Variable | Tailwind Class | Value |
|-------------|--------------|----------------|-------|
${borderRadius
  .map(radius => `| radius.${radius.tokenName} | \`${radius.cssVariable}\` | \`${radius.tailwindClass}\` | ${radius.remValue} |`)
  .join('\n')}

## Usage in Components

When creating components, use the Tailwind utility classes that correspond to the design tokens:

\`\`\`tsx
// Example component using design tokens
<div className="bg-primary text-primary-foreground p-6 rounded-default">
  <h2 className="text-{size} font-semibold">Heading</h2>
  <p className="text-{size}">Description text</p>
  <button className="bg-secondary text-secondary-foreground px-4 py-2 rounded-md hover:bg-secondary-hover">
    Click Me
  </button>
</div>
\`\`\`

### Common Patterns

1. **Text Styling**:
   \`\`\`tsx
   <h1 className="text-{size} font-bold text-foreground">
     Main Heading
   </h1>
   <p className="text-{size} text-muted-foreground">
     Secondary text
   </p>
   \`\`\`

2. **Button Styling**:
   \`\`\`tsx
   <button className="bg-primary text-primary-foreground hover:bg-primary-hover px-4 py-2 rounded-default">
     Primary Button
   </button>
   <button className="bg-secondary text-secondary-foreground hover:bg-secondary-hover px-4 py-2 rounded-default">
     Secondary Button
   </button>
   \`\`\`

3. **Card Styling**:
   \`\`\`tsx
   <div className="bg-card text-card-foreground p-6 rounded-lg border border-border shadow-md hover:bg-card-hover">
     <h3 className="text-{size} font-semibold mb-2">Card Title</h3>
     <p className="text-{size} text-muted-foreground">Card description</p>
   </div>
   \`\`\`

4. **Container and Spacing**:
   \`\`\`tsx
   <div className="max-w-96 mx-auto p-6 space-y-4">
     <section className="bg-background p-8 rounded-xl">
       Container Content
     </section>
   </div>
   \`\`\`

5. **Form Elements**:
   \`\`\`tsx
   <input 
     className="bg-input border border-border rounded-default px-3 py-2 text-foreground focus:ring-2 focus:ring-ring"
     placeholder="Enter text..."
   />
   \`\`\`

## Updating This Reference

This design system reference should be updated whenever:

1. New design tokens are added to Figma
2. Token values are modified in the tokens.json file
3. Tailwind configuration changes

To update this file:

1. Export the latest design tokens from Figma to tokens.json
2. Run the VXA CLI command to regenerate this file:
   \`\`\`bash
   vxa DesignSystem --tokens path/to/tokens.json --figma "${figmaUrl}" --output design-system.md
   \`\`\`
3. Review and commit the changes

Always keep this reference in sync with the actual design system implementation to ensure consistent component development.
`
}

/**
 * Generate CSS custom properties from tokens
 */
function generateCSSVariables(
  tokensData: TokensData,
  brandTheme: string = 'Brand A'
): string {
  const colors = extractColorTokens(tokensData, brandTheme)
  const typography = extractTypographyTokens(tokensData, brandTheme)
  const spacing = extractSpacingTokens(tokensData, brandTheme)
  const borderRadius = extractBorderRadiusTokens(tokensData, brandTheme)

  let css = `/* VXA Design System CSS Variables */
/* Generated from tokens.json - Brand Theme: ${brandTheme} */

:root {
  /* Color Variables */
`

  // Add color variables with resolved values
  colors.semanticColors.forEach(color => {
    // Ensure we have a properly formatted hex color
    let value = color.value
    if (value && !value.startsWith('#') && !value.startsWith('rgb') && !value.startsWith('hsl')) {
      // If it looks like a hex color without #, add it
      if (/^[0-9A-Fa-f]{6}$/.test(value)) {
        value = `#${value}`
      }
    }
    css += `  ${color.cssVariable}: ${value};\n`
  })

  css += `\n  /* Typography Variables */\n`
  
  // Add typography variables
  typography.fontSizes.forEach(token => {
    css += `  ${token.cssVariable}: ${token.value}px;\n`
  })
  
  typography.fontWeights.forEach(token => {
    css += `  ${token.cssVariable}: ${token.value};\n`
  })
  
  typography.lineHeights.forEach(token => {
    css += `  ${token.cssVariable}: ${token.value}px;\n`
  })

  // Add font families
  typography.fontFamilies.forEach(token => {
    css += `  ${token.cssVariable}: ${token.value};\n`
  })

  css += `\n  /* Spacing Variables */\n`
  
  // Add spacing variables
  spacing.forEach(token => {
    css += `  ${token.cssVariable}: ${token.remValue};\n`
  })

  css += `\n  /* Border Radius Variables */\n`
  
  // Add border radius variables
  borderRadius.forEach(token => {
    css += `  ${token.cssVariable}: ${token.remValue};\n`
  })

  css += `}\n`

  return css
}

/**
 * Get usage description for color tokens
 */
function getColorUsage(tokenName: string): string {
  const usageMap: { [key: string]: string } = {
    'primary': 'Primary backgrounds, main CTAs',
    'primary-foreground': 'Text on primary backgrounds',
    'primary-hover': 'Primary hover states',
    'primary-overlay': 'Primary overlay backgrounds',
    'secondary': 'Secondary backgrounds',
    'secondary-foreground': 'Text on secondary backgrounds',
    'secondary-hover': 'Secondary hover states',
    'secondary-overlay': 'Secondary overlay backgrounds',
    'background': 'Page and main container backgrounds',
    'foreground': 'Primary text color',
    'overlay': 'Modal and overlay backgrounds',
    'card': 'Card and panel backgrounds',
    'card-foreground': 'Text on cards and panels',
    'card-hover': 'Card hover states',
    'popover': 'Popover and tooltip backgrounds',
    'popover-foreground': 'Text on popovers and tooltips',
    'border': 'Borders and dividers',
    'input': 'Form input backgrounds',
    'ring': 'Focus ring colors',
    'muted': 'Muted backgrounds',
    'muted-foreground': 'Muted and secondary text',
    'accent': 'Accent colors and highlights',
    'accent-foreground': 'Text on accent backgrounds',
    'accent-hover': 'Accent hover states',
    'destructive': 'Error and danger states',
    'destructive-foreground': 'Text on error backgrounds',
    'destructive-hover': 'Error hover states',
    'warning': 'Warning states',
    'warning-foreground': 'Text on warning backgrounds',
    'success': 'Success states',
    'success-foreground': 'Text on success backgrounds',
    'info': 'Information states',
    'info-foreground': 'Text on information backgrounds',
    'on-primary': 'Alternative text on primary',
    'on-primary-foreground': 'Foreground for on-primary',
    'on-primary-hover': 'On-primary hover states'
  }
  
  // Check for exact matches first
  if (usageMap[tokenName]) {
    return usageMap[tokenName]
  }
  
  // Check for pattern matches
  if (tokenName.includes('alert-1')) return 'Information alerts'
  if (tokenName.includes('alert-2')) return 'Warning alerts'
  if (tokenName.includes('alert-3')) return 'Error alerts'
  if (tokenName.includes('alert')) return 'General alerts'
  if (tokenName.includes('destructive')) return 'Error and danger states'
  if (tokenName.includes('warning')) return 'Warning states'
  if (tokenName.includes('success')) return 'Success states'
  if (tokenName.includes('info')) return 'Information states'
  if (tokenName.includes('hover')) return 'Hover states'
  if (tokenName.includes('foreground')) return 'Text colors'
  if (tokenName.includes('overlay')) return 'Overlay backgrounds'
  
  return 'Custom usage'
}

/**
 * Detect all available themes from tokens data
 */
function detectAvailableThemes(tokensData: TokensData): {
  colorThemes: string[]
  tailwindThemes: string[]
  allThemes: string[]
} {
  const colorThemes: string[] = []
  const tailwindThemes: string[] = []
  
  // Extract themes from Color Semantics
  Object.keys(tokensData).forEach(key => {
    if (key.startsWith('Color Semantics/')) {
      const theme = key.replace('Color Semantics/', '')
      if (!colorThemes.includes(theme)) {
        colorThemes.push(theme)
      }
    }
  })
  
  // Extract themes from Tailwind CSS Classes
  Object.keys(tokensData).forEach(key => {
    if (key.startsWith('Tailwind CSS Classes/')) {
      const theme = key.replace('Tailwind CSS Classes/', '')
      if (!tailwindThemes.includes(theme)) {
        tailwindThemes.push(theme)
      }
    }
  })
  
  // Get unique base themes (without "Dark" suffix)
  const allThemes = Array.from(new Set([
    ...colorThemes.filter(theme => !theme.endsWith(' Dark')),
    ...tailwindThemes
  ]))
  
  return { colorThemes, tailwindThemes, allThemes }
}

/**
 * Generate design system documentation for multiple themes
 */
function generateMultiThemeDesignSystems(
  tokensData: TokensData,
  figmaUrl: string,
  projectName: string = 'VXA',
  outputPath?: string
): { files: Array<{ theme: string, filename: string, content: string }>, summary: string } {
  const themes = detectAvailableThemes(tokensData)
  const files: Array<{ theme: string, filename: string, content: string }> = []
  
  themes.allThemes.forEach(baseTheme => {
    // Generate light mode
    const lightContent = generateDesignSystemMarkdown(tokensData, figmaUrl, projectName, baseTheme)
    const lightFilename = outputPath 
      ? outputPath.replace(/\.md$/, `-${baseTheme.toLowerCase().replace(/\s+/g, '-')}.md`)
      : `design-system-${baseTheme.toLowerCase().replace(/\s+/g, '-')}.md`
    
    files.push({
      theme: baseTheme,
      filename: lightFilename,
      content: lightContent
    })
    
    // Check if dark mode exists for this theme
    const darkTheme = `${baseTheme} Dark`
    if (themes.colorThemes.includes(darkTheme)) {
      const darkContent = generateDesignSystemMarkdown(tokensData, figmaUrl, projectName, darkTheme)
      const darkFilename = outputPath 
        ? outputPath.replace(/\.md$/, `-${baseTheme.toLowerCase().replace(/\s+/g, '-')}-dark.md`)
        : `design-system-${baseTheme.toLowerCase().replace(/\s+/g, '-')}-dark.md`
      
      files.push({
        theme: darkTheme,
        filename: darkFilename,
        content: darkContent
      })
    }
  })
  
  const summary = `Generated ${files.length} design system files for themes: ${themes.allThemes.join(', ')}`
  return { files, summary }
}

/**
 * Main function to generate design system documentation
 */
export async function generateDesignSystem(options: DesignSystemOptions): Promise<string> {
  try {
    let tokensData: TokensData

    // Determine if we're using Figma-only mode or tokens.json
    if (options.figmaOnly || !options.tokensFilePath) {
      // Figma-only mode: fetch tokens directly from Figma API
      console.log('🎨 Using Figma API to fetch design tokens...')
      tokensData = await fetchTokensFromFigma(options.figmaUrl, options.figmaToken)
    } else {
      // Traditional mode: use provided tokens.json file
      console.log('📄 Using tokens.json file...')
      
      // Validate inputs
      if (!fs.existsSync(options.tokensFilePath)) {
        throw new Error(`Tokens file not found: ${options.tokensFilePath}`)
      }

      // Parse tokens
      tokensData = parseTokensFile(options.tokensFilePath)
    }
    
    // Validate tokens structure
    const brandTheme = options.brandTheme || 'Brand A'
    const validation = validateTokensStructure(tokensData, brandTheme)
    
    if (!validation.isValid) {
      throw new Error(`Invalid tokens structure:\n${validation.errors.join('\n')}`)
    }
    
    // Log warnings if any
    if (validation.warnings.length > 0) {
      console.warn('⚠️  Warnings:', validation.warnings.join('\n'))
    }

    // If validate-only mode, return validation results
    if (options.validateOnly) {
      return `✅ Tokens validation successful for brand theme "${brandTheme}"\n${validation.warnings.length > 0 ? `⚠️  ${validation.warnings.length} warnings found` : 'No warnings'}`
    }

    // Validate Figma URL if not in validate-only mode
    const figmaInfo = parseFigmaUrl(options.figmaUrl)
    if (!figmaInfo) {
      throw new Error(`Invalid Figma URL: ${options.figmaUrl}`)
    }

    const projectName = options.projectName || 'VXA'

    // If allThemes is true, generate files for all themes
    if (options.allThemes) {
      const result = generateMultiThemeDesignSystems(tokensData, options.figmaUrl, projectName, options.outputPath)
      
      // Write all files
      result.files.forEach(file => {
        const outputDir = path.dirname(file.filename)
        if (!fs.existsSync(outputDir)) {
          fs.mkdirSync(outputDir, { recursive: true })
        }
        fs.writeFileSync(file.filename, file.content, 'utf8')
        console.log(`📄 Generated: ${file.filename} (${file.theme})`)
      })
      
      // Generate CSS if requested for each theme
      if (options.generateCSS) {
        result.files.forEach(file => {
          const cssContent = generateCSSVariables(tokensData, file.theme)
          const cssPath = file.filename.replace(/\.md$/i, '.css')
          fs.writeFileSync(cssPath, cssContent, 'utf8')
          console.log(`📄 CSS generated: ${cssPath}`)
        })
      }
      
      return result.summary
    }
    
    // Single theme generation (existing behavior)
    const markdown = generateDesignSystemMarkdown(tokensData, options.figmaUrl, projectName, brandTheme)
    
    // Generate CSS if requested
    if (options.generateCSS && options.outputPath) {
      const cssContent = generateCSSVariables(tokensData, brandTheme)
      const cssPath = options.outputPath.replace(/\.(md|markdown)$/i, '.css')
      const outputDir = path.dirname(cssPath)
      if (!fs.existsSync(outputDir)) {
        fs.mkdirSync(outputDir, { recursive: true })
      }
      fs.writeFileSync(cssPath, cssContent, 'utf8')
      console.log(`📄 CSS variables file generated: ${cssPath}`)
    }

    // Write markdown to file if output path is provided
    if (options.outputPath) {
      const outputDir = path.dirname(options.outputPath)
      if (!fs.existsSync(outputDir)) {
        fs.mkdirSync(outputDir, { recursive: true })
      }
      fs.writeFileSync(options.outputPath, markdown, 'utf8')
    }

    return markdown
  } catch (error) {
    throw new Error(`Failed to generate design system: ${(error as Error).message}`)
  }
}

/**
 * Fetch and convert tokens from Figma API
 */
async function fetchTokensFromFigma(figmaUrl: string, figmaToken?: string): Promise<TokensData> {
  try {
    const fileKey = extractFigmaFileKey(figmaUrl)
    const accessToken = getFigmaAccessToken(figmaToken)
    
    const client = new FigmaApiClient(accessToken)
    
    // Test connection first
    const isConnected = await client.testConnection()
    if (!isConnected) {
      throw new Error('Failed to connect to Figma API. Please check your access token.')
    }
    
    console.log('🔍 Fetching design tokens from Figma...')
    
    // Fetch variables from Figma
    const variablesResponse = await client.getVariables(fileKey)
    
    // Convert Figma variables to tokens format
    const converted = convertFigmaVariablesToTokens(variablesResponse)
    
    console.log(`✅ Successfully fetched ${Object.keys(converted.tokensData).length} token categories`)
    if (converted.hasMultipleThemes) {
      console.log(`🎨 Detected themes: ${converted.themes.join(', ')}`)
    }
    
    return converted.tokensData
  } catch (error) {
    throw new Error(`Failed to fetch tokens from Figma: ${(error as Error).message}`)
  }
}
