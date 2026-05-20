import fs from 'fs'
import path from 'path'
import dotenv from 'dotenv'

type ServerDefinition = {
  key: string
  label: string
  requiredInputIds: string[]
}

type McpServerConfig = {
  type?: string
  url?: string
  command?: string
  env?: Record<string, string>
}

type McpConfig = {
  servers?: Record<string, McpServerConfig>
  inputs?: Array<{ id?: string }>
}

type McpCheckResult = {
  label: string
  configured: 'PASS' | 'FAIL' | 'SKIP'
  inputDeps: 'PASS' | 'FAIL' | 'SKIP'
  httpReachable: 'PASS' | 'FAIL' | 'SKIP'
  notes: string
}

const REQUIRED_SERVERS: ServerDefinition[] = [
  {
    key: 'com.atlassian/atlassian-mcp-server',
    label: 'Atlassian',
    requiredInputIds: [],
  },
  {
    key: 'figma',
    label: 'Figma',
    // Figma Desktop's local HTTP MCP requires no token. If a future config
    // uses a token-based remote server, the token requirement is detected
    // dynamically via resolveInputIds() (any ${input:...} reference in env).
    requiredInputIds: [],

  },
  {
    key: 'marketer-mcp',
    label: 'Sitecore Marketing (XM Cloud)',
    requiredInputIds: [],
  },
]

function readJson(filePath: string): McpConfig {
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as McpConfig
}

function resolveInputIds(serverConfig: McpServerConfig): string[] {
  const values = Object.values(serverConfig.env ?? {})

  return values
    .map((value) => {
      const match = /^\$\{input:([^}]+)\}$/.exec(String(value).trim())
      return match ? match[1] : null
    })
    .filter((value): value is string => Boolean(value))
}

async function probeHttpUrl(url: string): Promise<{ ok: boolean; detail: string }> {
  try {
    const response = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        Accept: 'application/json, text/plain, */*',
      },
    })

    return {
      ok: true,
      detail: `${response.status} ${response.statusText}`.trim(),
    }
  } catch (error) {
    return {
      ok: false,
      detail: error instanceof Error ? error.message : String(error),
    }
  }
}

async function probeJiraCredentials(repoRoot: string, jiraBaseUrl: string): Promise<{ ok: boolean; detail: string }> {
  dotenv.config({ path: path.join(repoRoot, 'packages', 'cli', '.env') })

  const email = process.env.JIRA_USER_EMAIL
  const token = process.env.JIRA_API_TOKEN

  if (!email || !token) {
    return { 
      ok: false, 
      detail: 'JIRA_USER_EMAIL or JIRA_API_TOKEN missing from packages/cli/.env' 
    }
  }

  try {
    const authHeader = `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`
    const response = await fetch(`${jiraBaseUrl}/rest/api/3/myself`, {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
        'Authorization': authHeader
      }
    })

    if (response.ok) {
      return { ok: true, detail: 'Jira API Token valid' }
    }

    return { 
      ok: false, 
      detail: `Jira Auth Failed: ${response.status} ${response.statusText}` 
    }
  } catch (error) {
    return {
      ok: false,
      detail: error instanceof Error ? error.message : String(error),
    }
  }
}

export async function runMcpPreflight(repoRoot: string): Promise<{
  results: McpCheckResult[]
  hasFailure: boolean
}> {
  const mcpConfigPath = path.join(repoRoot, '.vscode', 'mcp.json')
  const config = readJson(mcpConfigPath)
  const servers = config.servers ?? {}
  const inputs = Array.isArray(config.inputs) ? config.inputs : []
  const inputIds = new Set(inputs.map((input) => input.id).filter((id): id is string => Boolean(id)))
  const results: McpCheckResult[] = []
  let hasFailure = false

  for (const server of REQUIRED_SERVERS) {
    const serverConfig = servers[server.key]

    if (!serverConfig) {
      hasFailure = true
      results.push({
        label: server.label,
        configured: 'FAIL',
        inputDeps: 'FAIL',
        httpReachable: 'FAIL',
        notes: 'Server entry missing from .vscode/mcp.json',
      })
      continue
    }

    const declaredInputIds = resolveInputIds(serverConfig)
    const missingInputIds = server.requiredInputIds.filter((inputId) => !inputIds.has(inputId))
    const undeclaredEnvInputs = declaredInputIds.filter((inputId) => !inputIds.has(inputId))
    const inputFailures = [...new Set([...missingInputIds, ...undeclaredEnvInputs])]
    const configured = serverConfig.url || serverConfig.command ? 'PASS' : 'FAIL'
    const inputDeps = inputFailures.length === 0 ? 'PASS' : 'FAIL'

    let httpReachable: McpCheckResult['httpReachable'] = 'SKIP'
    let reachableNote = 'Non-HTTP server type'

    if (serverConfig.type === 'http' && serverConfig.url) {
      const probe = await probeHttpUrl(serverConfig.url)
      httpReachable = probe.ok ? 'PASS' : 'FAIL'
      reachableNote = probe.detail
    }

    if (configured === 'FAIL' || inputDeps === 'FAIL' || httpReachable === 'FAIL') {
      hasFailure = true
    }

    const notes = []
    if (inputFailures.length > 0) {
      notes.push(`Missing input definitions: ${inputFailures.join(', ')}`)
    }
    notes.push(reachableNote)

    results.push({
      label: server.label,
      configured,
      inputDeps,
      httpReachable,
      notes: notes.join('; '),
    })
  }

  // Project Context & Jira Token Check
  const projectsDir = path.join(repoRoot, '.solution', 'projects')
  let projectFiles: string[] = []
  if (fs.existsSync(projectsDir)) {
    projectFiles = fs.readdirSync(projectsDir).filter(f => f.endsWith('.json'))
  }

  if (projectFiles.length === 0) {
    hasFailure = true
    results.push({
      label: 'Project Context',
      configured: 'SKIP',
      inputDeps: 'SKIP',
      httpReachable: 'SKIP',
      notes: 'No project JSON files found in .solution/projects (warning — required only for Jira-driven workflows).'
    })
  } else {
    // Read the first project file as default for the check
    const projectPath = path.join(projectsDir, projectFiles[0])
    try {
      const projectConfig = JSON.parse(fs.readFileSync(projectPath, 'utf8'))
      const jiraUrl = projectConfig.jiraBaseUrl || projectConfig.projectUrl || 'https://velir.atlassian.net'
      
      const jiraProbe = await probeJiraCredentials(repoRoot, jiraUrl)
      if (!jiraProbe.ok) hasFailure = true

      results.push({
        label: `Jira Local API Token (${projectFiles[0]})`,
        configured: projectFiles.length > 0 ? 'PASS' : 'FAIL',
        inputDeps: 'SKIP',
        httpReachable: jiraProbe.ok ? 'PASS' : 'FAIL',
        notes: jiraProbe.detail
      })
    } catch (e) {
      hasFailure = true
      results.push({
        label: 'Project Context',
        configured: 'FAIL',
        inputDeps: 'SKIP',
        httpReachable: 'SKIP',
        notes: `Failed to parse project file ${projectFiles[0]}: ${e instanceof Error ? e.message : String(e)}`
      })
    }
  }

  return {
    results,
    hasFailure,
  }
}

export function printMcpPreflight(results: McpCheckResult[]): void {
  const printRow = (columns: string[]) => {
    console.log(`| ${columns.join(' | ')} |`)
  }

  console.log('## MCP Configuration Check')
  console.log('')
  printRow(['Server', 'Configured', 'Input Deps', 'HTTP Reachable', 'Notes'])
  printRow(['---', '---', '---', '---', '---'])

  results.forEach((result) => {
    printRow([
      result.label,
      result.configured,
      result.inputDeps,
      result.httpReachable,
      result.notes,
    ])
  })

  console.log('')
  console.log('Manual step required: start or reconnect the MCP servers in VS Code before running agent preflight that depends on live MCP tool calls.')
  console.log('This check validates configuration and endpoint reachability only. It does not create agent tools or establish the active Copilot chat MCP session.')
}