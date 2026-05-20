import axios, { AxiosInstance, AxiosError } from 'axios';
import fs from 'fs';
import path from 'path';

export interface AuthoringClientConfig {
  /** CM host URL, e.g. "https://xmcloudcm.localhost" */
  cmUrl: string;
  /** API key for local container auth (used in query string) */
  apiKey?: string;
  /** Bearer token for cloud instance auth */
  accessToken?: string;
}

export interface GraphQLResponse<T = Record<string, unknown>> {
  data?: T;
  errors?: Array<{
    message: string;
    locations?: Array<{ line: number; column: number }>;
    path?: string[];
    extensions?: Record<string, unknown>;
  }>;
}

/**
 * Resolves authentication config from multiple sources in priority order:
 *   1. Explicit config passed in
 *   2. Environment variables (SC_CM_URL, SC_API_KEY, SC_ACCESS_TOKEN)
 *   3. .sitecore/user.json for the access token
 */
export function resolveConfig(overrides?: Partial<AuthoringClientConfig>): AuthoringClientConfig {
  const cmUrl = overrides?.cmUrl
    || process.env.SC_CM_URL
    || 'https://xmcloudcm.localhost';

  const apiKey = overrides?.apiKey
    || process.env.SC_API_KEY
    || '';

  let accessToken = overrides?.accessToken
    || process.env.SC_ACCESS_TOKEN
    || '';

  // Fall back to .sitecore/user.json if no explicit token
  if (!accessToken) {
    accessToken = readAccessTokenFromUserJson();
  }

  return { cmUrl, apiKey, accessToken };
}

/**
 * Reads the access token from .sitecore/user.json by walking up from cwd.
 */
function readAccessTokenFromUserJson(): string {
  const userJsonPath = findFileUpward('.sitecore/user.json');
  if (!userJsonPath) return '';

  try {
    const raw = fs.readFileSync(userJsonPath, 'utf-8');
    const parsed = JSON.parse(raw);
    return parsed?.endpoints?.xmCloud?.accessToken || '';
  } catch {
    return '';
  }
}

function findFileUpward(relativePath: string): string | null {
  let dir = process.cwd();
  const root = path.parse(dir).root;

  while (dir !== root) {
    const candidate = path.join(dir, relativePath);
    if (fs.existsSync(candidate)) return candidate;
    dir = path.dirname(dir);
  }
  return null;
}

/**
 * Low-level GraphQL client for the Sitecore Authoring API.
 *
 * Usage:
 *   const client = createAuthoringClient({ cmUrl: '...', apiKey: '...' });
 *   const result = await client.execute(MY_QUERY, { path: '/sitecore/content' });
 */
export function createAuthoringClient(configOverrides?: Partial<AuthoringClientConfig>) {
  const config = resolveConfig(configOverrides);
  const endpointUrl = `${config.cmUrl}/sitecore/api/authoring/graphql/v1`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (config.accessToken) {
    headers['Authorization'] = `Bearer ${config.accessToken}`;
  }

  const params: Record<string, string> = {};
  if (config.apiKey) {
    params['sc_apikey'] = config.apiKey;
  }

  // Warn early if no auth is configured at all
  if (!config.apiKey && !config.accessToken) {
    const noAuthMsg = [
      'No authentication configured for the Sitecore Authoring API.',
      '',
      'Provide one of the following:',
      '  1. --api-key flag (for local containers, e.g. --api-key C9697649EEE0489CB83CAF97128E9167)',
      '  2. SC_API_KEY environment variable',
      '  3. --token flag or SC_ACCESS_TOKEN env var (for cloud instances)',
      '  4. Run "dotnet sitecore login" to populate .sitecore/user.json',
      '',
      'For local development containers the API key is typically:',
      '  C9697649EEE0489CB83CAF97128E9167',
    ].join('\n');
    throw new Error(noAuthMsg);
  }

  const http: AxiosInstance = axios.create({
    baseURL: endpointUrl,
    headers,
    params,
    // Local dev containers often use self-signed certs
    httpsAgent: new (require('https').Agent)({ rejectUnauthorized: false }),
  });

  async function execute<T = Record<string, unknown>>(
    query: string,
    variables?: Record<string, unknown>
  ): Promise<T> {
    try {
      const response = await http.post<GraphQLResponse<T>>('', { query, variables });

      if (response.data.errors?.length) {
        const messages = response.data.errors.map(e => e.message).join('\n');
        throw new Error(`GraphQL errors:\n${messages}`);
      }

      if (!response.data.data) {
        throw new Error('GraphQL response contained no data');
      }

      return response.data.data;
    } catch (error) {
      if (error instanceof AxiosError) {
        // Connection failures (CM not running / unreachable)
        if (error.code === 'ECONNREFUSED' || error.code === 'ENOTFOUND' || error.code === 'ETIMEDOUT') {
          const connErrMsg = [
            `Cannot reach the Sitecore CM at: ${config.cmUrl}`,
            '',
            'Possible causes:',
            '  1. Local containers are not running (run "scripts/up.ps1" from local-containers/)',
            '  2. The CM URL is incorrect — check SC_CM_URL env var or --cm-url flag',
            '  3. Network/firewall is blocking the connection',
          ].join('\n');
          throw new Error(connErrMsg);
        }

        const status = error.response?.status;
        const body = error.response?.data;

        if (status === 401 || status === 403) {
          const authErrMsg = [
            `Authoring API authentication failed (${status}).`,
            '',
            'The API key or access token is invalid or expired.',
            '',
            'To fix:',
            '  1. Verify the API key value matches the CM instance (local default: C9697649EEE0489CB83CAF97128E9167)',
            '  2. Ensure the CM is running and reachable at: ' + config.cmUrl,
            '  3. For cloud instances, refresh the access token: dotnet sitecore login',
            '  4. Check SC_API_KEY / SC_ACCESS_TOKEN env vars if set',
          ].join('\n');
          throw new Error(authErrMsg);
        }

        throw new Error(
          `Authoring API request failed (${status}): ${JSON.stringify(body)}`
        );
      }
      throw error;
    }
  }

  return { execute, config };
}

export type AuthoringClient = ReturnType<typeof createAuthoringClient>;
