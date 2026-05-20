import { FigmaVariablesResponse, FigmaVariable, FigmaVariableCollection } from './figmaApiClient'
import { TokensData, TokenCategory, TokenValue } from '../generators/designSystemGenerator'
import {
  type AliasResolverPayload,
  type VariableIndex,
  asAlias,
  buildVariableIndex,
  resolveAlias,
} from './figmaAliasResolver'

export interface ConvertedTokens {
  tokensData: TokensData
  themes: string[]
  hasMultipleThemes: boolean
}

export function buildAliasPayload(
  variables: { [id: string]: FigmaVariable },
  collections: { [id: string]: FigmaVariableCollection }
): AliasResolverPayload {
  const variablesByCollection = new Map<string, FigmaVariable[]>()
  for (const v of Object.values(variables)) {
    const list = variablesByCollection.get(v.variableCollectionId) ?? []
    list.push(v)
    variablesByCollection.set(v.variableCollectionId, list)
  }
  return {
    collections: Object.values(collections).map(coll => ({
      name: coll.name,
      modes: coll.modes,
      variables: (variablesByCollection.get(coll.id) ?? []).map(v => ({
        id: v.id,
        name: v.name,
        valuesByMode: v.valuesByMode,
      })),
    })),
  }
}

export function resolveValueIfAlias(
  raw: unknown,
  modeName: string,
  payload: AliasResolverPayload,
  variableIndex: VariableIndex
): unknown {
  const alias = asAlias(raw)
  if (!alias) return raw
  const result = resolveAlias(alias, modeName, payload, new Set(), variableIndex)
  if (result.unresolved) {
    throw new Error(
      `Unresolved Figma alias: ${result.unresolved} (mode: ${modeName}). ` +
        `Cannot convert to color value.`
    )
  }
  return result.value
}

export function convertFigmaVariablesToTokens(figmaResponse: FigmaVariablesResponse): ConvertedTokens {
  const { variables, variableCollections } = figmaResponse.meta
  const tokensData: TokensData = {}
  const themes = new Set<string>()

  // Group variables by collection and type
  const colorVariables: FigmaVariable[] = []
  const typographyVariables: FigmaVariable[] = []
  const spacingVariables: FigmaVariable[] = []
  const otherVariables: FigmaVariable[] = []

  // Categorize variables by type
  Object.values(variables).forEach(variable => {
    switch (variable.resolvedType) {
      case 'COLOR':
        colorVariables.push(variable)
        break
      case 'FLOAT':
        // Could be spacing, font size, etc. - we'll infer from name
        if (isSpacingVariable(variable.name)) {
          spacingVariables.push(variable)
        } else if (isTypographyVariable(variable.name)) {
          typographyVariables.push(variable)
        } else {
          otherVariables.push(variable)
        }
        break
      case 'STRING':
        if (isFontFamilyVariable(variable.name)) {
          typographyVariables.push(variable)
        } else {
          otherVariables.push(variable)
        }
        break
      default:
        otherVariables.push(variable)
    }
  })

  // Extract theme names from variable collections
  Object.values(variableCollections).forEach(collection => {
    collection.modes.forEach(mode => {
      if (mode.name.toLowerCase() !== 'mode 1' && mode.name.toLowerCase() !== 'default') {
        themes.add(mode.name)
      }
    })
  })

  // If no explicit themes found, try to infer from variable names
  if (themes.size === 0) {
    colorVariables.forEach(variable => {
      const themeName = inferThemeFromVariableName(variable.name)
      if (themeName) {
        themes.add(themeName)
      }
    })
  }

  // Default to single theme if none found
  if (themes.size === 0) {
    themes.add('Default')
  }

  // Convert color variables
  const aliasPayload = buildAliasPayload(variables, variableCollections)
  const variableIndex = buildVariableIndex(aliasPayload)
  convertColorVariables(colorVariables, variableCollections, tokensData, Array.from(themes), aliasPayload, variableIndex)

  // Convert typography variables  
  convertTypographyVariables(typographyVariables, variableCollections, tokensData, Array.from(themes))

  // Convert spacing variables
  convertSpacingVariables(spacingVariables, variableCollections, tokensData, Array.from(themes))

  return {
    tokensData,
    themes: Array.from(themes),
    hasMultipleThemes: themes.size > 1
  }
}

/**
 * Convert color variables to token format
 */
function convertColorVariables(
  variables: FigmaVariable[],
  collections: { [id: string]: FigmaVariableCollection },
  tokensData: TokensData,
  themes: string[],
  aliasPayload: AliasResolverPayload,
  variableIndex: VariableIndex
): void {
  // Create base color values
  const baseColors: TokenCategory = {}
  
  // Create semantic colors for each theme
  themes.forEach(theme => {
    tokensData[`Color Semantics/${theme}`] = {}
    if (hasColorVariable(variables, 'dark', theme)) {
      tokensData[`Color Semantics/${theme} Dark`] = {}
    }
  })

  variables.forEach(variable => {
    const { name, valuesByMode } = variable
    const collection = collections[variable.variableCollectionId]
    
    if (!collection) return

    // Process each mode (theme variant)
    collection.modes.forEach(mode => {
      const value = valuesByMode[mode.modeId]
      if (!value) return

      const resolvedValue = resolveValueIfAlias(value, mode.name, aliasPayload, variableIndex)
      const colorValue = convertFigmaColorValue(resolvedValue)
      const tokenName = sanitizeTokenName(name)
      
      if (isBaseColorVariable(name)) {
        // Add to base colors
        if (!baseColors[tokenName]) {
          baseColors[tokenName] = {
            value: colorValue,
            type: 'color'
          }
        }
      } else {
        // Add to semantic colors
        const themeName = mode.name === 'Mode 1' ? themes[0] : mode.name
        const isDark = mode.name.toLowerCase().includes('dark')
        const semanticKey = isDark ? `Color Semantics/${themeName} Dark` : `Color Semantics/${themeName}`
        
        if (tokensData[semanticKey]) {
          setNestedTokenValue(tokensData[semanticKey] as TokenCategory, tokenName, {
            value: colorValue,
            type: 'color'
          })
        }
      }
    })
  })

  // Add base colors to tokens data
  if (Object.keys(baseColors).length > 0) {
    tokensData['Color Theming/Value'] = { base: baseColors }
  }
}

/**
 * Convert typography variables to token format
 */
function convertTypographyVariables(
  variables: FigmaVariable[],
  collections: { [id: string]: FigmaVariableCollection },
  tokensData: TokensData,
  themes: string[]
): void {
  themes.forEach(theme => {
    const tailwindClasses: TokenCategory = {
      fontFamily: {},
      fontSize: {},
      fontWeight: {},
      lineHeight: {},
      spacing: {}
    }

    variables.forEach(variable => {
      const { name, valuesByMode, resolvedType } = variable
      const collection = collections[variable.variableCollectionId]
      
      if (!collection) return

      const defaultMode = collection.modes.find(m => m.modeId === collection.defaultModeId)
      if (!defaultMode) return

      const value = valuesByMode[defaultMode.modeId]
      if (!value) return

      const tokenName = sanitizeTokenName(name)
      
      if (isFontFamilyVariable(name)) {
        (tailwindClasses.fontFamily as TokenCategory)[tokenName] = {
          value: value,
          type: 'string'
        }
      } else if (isFontSizeVariable(name)) {
        (tailwindClasses.fontSize as TokenCategory)[tokenName] = {
          value: value,
          type: 'number'
        }
      } else if (isFontWeightVariable(name)) {
        (tailwindClasses.fontWeight as TokenCategory)[tokenName] = {
          value: value,
          type: 'number'
        }
      } else if (isLineHeightVariable(name)) {
        (tailwindClasses.lineHeight as TokenCategory)[tokenName] = {
          value: value,
          type: 'number'
        }
      }
    })

    tokensData[`Tailwind CSS Classes/${theme}`] = tailwindClasses
  })
}

/**
 * Convert spacing variables to token format
 */
function convertSpacingVariables(
  variables: FigmaVariable[],
  collections: { [id: string]: FigmaVariableCollection },
  tokensData: TokensData,
  themes: string[]
): void {
  themes.forEach(theme => {
    const spacingTokens: TokenCategory = {}

    variables.forEach(variable => {
      const { name, valuesByMode } = variable
      const collection = collections[variable.variableCollectionId]
      
      if (!collection) return

      const defaultMode = collection.modes.find(m => m.modeId === collection.defaultModeId)
      if (!defaultMode) return

      const value = valuesByMode[defaultMode.modeId]
      if (!value) return

      const tokenName = sanitizeTokenName(name)
      spacingTokens[tokenName] = {
        value: value,
        type: 'number'
      }
    })

    if (Object.keys(spacingTokens).length > 0) {
      const existingTailwind = tokensData[`Tailwind CSS Classes/${theme}`] as TokenCategory
      if (existingTailwind) {
        existingTailwind.spacing = spacingTokens
      }
    }
  })
}

// Helper functions for variable type detection
function isSpacingVariable(name: string): boolean {
  const spacingKeywords = ['spacing', 'padding', 'margin', 'gap', 'space']
  return spacingKeywords.some(keyword => name.toLowerCase().includes(keyword))
}

function isTypographyVariable(name: string): boolean {
  const typographyKeywords = ['font', 'text', 'heading', 'body', 'title']
  return typographyKeywords.some(keyword => name.toLowerCase().includes(keyword))
}

function isFontFamilyVariable(name: string): boolean {
  return name.toLowerCase().includes('font') && (name.toLowerCase().includes('family') || name.toLowerCase().includes('typeface'))
}

function isFontSizeVariable(name: string): boolean {
  return name.toLowerCase().includes('font') && name.toLowerCase().includes('size')
}

function isFontWeightVariable(name: string): boolean {
  return name.toLowerCase().includes('font') && name.toLowerCase().includes('weight')
}

function isLineHeightVariable(name: string): boolean {
  return name.toLowerCase().includes('line') && name.toLowerCase().includes('height')
}

function isBaseColorVariable(name: string): boolean {
  const baseKeywords = ['base', 'primitive', 'foundation', 'core']
  return baseKeywords.some(keyword => name.toLowerCase().includes(keyword))
}

function hasColorVariable(variables: FigmaVariable[], keyword: string, theme: string): boolean {
  return variables.some(v => 
    v.name.toLowerCase().includes(keyword.toLowerCase()) && 
    v.name.toLowerCase().includes(theme.toLowerCase())
  )
}

function inferThemeFromVariableName(name: string): string | null {
  const themePatterns = ['brand a', 'brand b', 'brand c', 'brand d', 'light', 'dark', 'primary', 'secondary']
  for (const pattern of themePatterns) {
    if (name.toLowerCase().includes(pattern)) {
      return pattern.replace(/^\w/, c => c.toUpperCase())
    }
  }
  return null
}

function sanitizeTokenName(name: string): string {
  return name.toLowerCase()
    .replace(/[^a-z0-9]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
}

export function convertFigmaColorValue(value: any): string {
  if (typeof value === 'string') {
    return value
  }
  
  if (value && typeof value === 'object') {
    // Handle RGBA object
    if ('r' in value && 'g' in value && 'b' in value) {
      const r = Math.round(value.r * 255)
      const g = Math.round(value.g * 255)
      const b = Math.round(value.b * 255)
      const a = value.a || 1
      
      if (a === 1) {
        return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`
      } else {
        return `rgba(${r}, ${g}, ${b}, ${a})`
      }
    }
  }
  
  throw new Error(
    `Cannot convert Figma value to color string. Expected RGBA object or hex string, got: ${
      typeof value === 'object' ? JSON.stringify(value) : String(value)
    }`
  )
}

function setNestedTokenValue(obj: TokenCategory, path: string, value: TokenValue): void {
  const parts = path.split('-')
  let current = obj
  
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i]
    if (!current[part]) {
      current[part] = {}
    }
    current = current[part] as TokenCategory
  }
  
  current[parts[parts.length - 1]] = value
}
