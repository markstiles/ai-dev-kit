import axios, { AxiosInstance } from 'axios'

export interface FigmaVariable {
  id: string
  name: string
  key: string
  variableCollectionId: string
  resolvedType: string
  valuesByMode: { [modeId: string]: any }
  remote: boolean
  description: string
  hiddenFromPublishing: boolean
  scopes: string[]
  codeSyntax: { [platform: string]: string }
}

export interface FigmaVariableCollection {
  id: string
  name: string
  modes: Array<{
    modeId: string
    name: string
  }>
  defaultModeId: string
  remote: boolean
  hiddenFromPublishing: boolean
  variableIds: string[]
}

export interface FigmaVariablesResponse {
  status: number
  error: boolean
  meta: {
    variableCollections: { [id: string]: FigmaVariableCollection }
    variables: { [id: string]: FigmaVariable }
  }
}

export interface FigmaNode {
  id: string
  name: string
  type: string
  children?: FigmaNode[]
  fills?: any[]
  strokes?: any[]
  effects?: any[]
  style?: any
}

export interface FigmaFile {
  name: string
  lastModified: string
  thumbnailUrl: string
  version: string
  document: FigmaNode
  components: { [id: string]: any }
  componentSets: { [id: string]: any }
  schemaVersion: number
  styles: { [id: string]: any }
}

export class FigmaApiClient {
  private api: AxiosInstance
  
  constructor(accessToken: string) {
    this.api = axios.create({
      baseURL: 'https://api.figma.com/v1',
      headers: {
        'X-Figma-Token': accessToken,
        'Content-Type': 'application/json'
      },
      timeout: 30000
    })
  }

  /**
   * Get file information from Figma
   */
  async getFile(fileKey: string): Promise<FigmaFile> {
    try {
      const response = await this.api.get(`/files/${fileKey}`)
      return response.data
    } catch (error: any) {
      if (error.response?.status === 403) {
        throw new Error('Invalid Figma access token or insufficient permissions')
      } else if (error.response?.status === 404) {
        throw new Error('Figma file not found or not accessible')
      }
      throw new Error(`Failed to fetch Figma file: ${error.message}`)
    }
  }

  /**
   * Get variables (design tokens) from Figma file
   */
  async getVariables(fileKey: string): Promise<FigmaVariablesResponse> {
    try {
      const response = await this.api.get(`/files/${fileKey}/variables/local`)
      return response.data
    } catch (error: any) {
      if (error.response?.status === 403) {
        throw new Error('Invalid Figma access token or insufficient permissions for variables')
      } else if (error.response?.status === 404) {
        throw new Error('Figma file not found or variables not accessible')
      }
      throw new Error(`Failed to fetch Figma variables: ${error.message}`)
    }
  }

  /**
   * Test if the API client is working with the provided token
   */
  async testConnection(): Promise<boolean> {
    try {
      await this.api.get('/me')
      return true
    } catch {
      return false
    }
  }
}

/**
 * Extract Figma file key from various Figma URL formats
 */
export function extractFigmaFileKey(url: string): string {
  // Handle various Figma URL formats:
  // https://www.figma.com/file/ABC123/Design-File
  // https://www.figma.com/design/ABC123/Design-File
  // https://figma.com/file/ABC123/
  const match = url.match(/figma\.com\/(?:file|design)\/([a-zA-Z0-9]+)/)
  if (!match || !match[1]) {
    throw new Error('Invalid Figma URL format. Expected: https://figma.com/file/[fileKey] or https://figma.com/design/[fileKey]')
  }
  return match[1]
}

/**
 * Get Figma access token from environment or parameter
 */
export function getFigmaAccessToken(providedToken?: string): string {
  const token = providedToken || process.env.FIGMA_ACCESS_TOKEN || process.env.FIGMA_TOKEN
  if (!token) {
    throw new Error(
      'Figma access token is required. Provide it via:\n' +
      '  • --figma-token parameter\n' +
      '  • FIGMA_ACCESS_TOKEN environment variable\n' +
      '  • FIGMA_TOKEN environment variable\n\n' +
      'Get your token at: https://www.figma.com/developers/api#access-tokens'
    )
  }
  return token
}
