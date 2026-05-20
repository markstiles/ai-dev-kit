/**
 * Connector interfaces for source and target system plugins.
 *
 * Connectors handle authentication and low-level data access.
 * They are reusable across different endpoint plugins — e.g. the GraphQL
 * connector can be used by both Sitecore Authoring and any other GraphQL API.
 */

// ─── Authentication ──────────────────────────────────────────────────────────

/** Authentication method for a connector */
export type AuthMethod = 'none' | 'api-key' | 'bearer-token' | 'oauth2' | 'basic' | 'custom';

/** Base auth config — concrete implementations extend this */
export interface AuthConfig {
  method: AuthMethod;
}

export interface ApiKeyAuth extends AuthConfig {
  method: 'api-key';
  /** Env var name holding the API key */
  keyEnvVar: string;
  /** Where to send the key: header, query param, etc. */
  location: 'header' | 'query';
  /** Header or query param name */
  paramName: string;
}

export interface BearerTokenAuth extends AuthConfig {
  method: 'bearer-token';
  /** Env var name holding the token */
  tokenEnvVar: string;
}

export interface OAuth2Auth extends AuthConfig {
  method: 'oauth2';
  /** Token endpoint URL */
  tokenUrl: string;
  /** Env var for client ID */
  clientIdEnvVar: string;
  /** Env var for client secret */
  clientSecretEnvVar: string;
  /** OAuth2 scopes */
  scopes?: string[];
  /** Grant type */
  grantType: 'client_credentials' | 'authorization_code';
}

export interface BasicAuth extends AuthConfig {
  method: 'basic';
  /** Env var for username */
  usernameEnvVar: string;
  /** Env var for password */
  passwordEnvVar: string;
}

export interface NoAuth extends AuthConfig {
  method: 'none';
}

export type AnyAuthConfig = ApiKeyAuth | BearerTokenAuth | OAuth2Auth | BasicAuth | NoAuth;

// ─── Connector Interface ─────────────────────────────────────────────────────

/** Connection status */
export interface ConnectionStatus {
  connected: boolean;
  message: string;
  details?: Record<string, unknown>;
}

/** Configuration for a connector instance */
export interface ConnectorConfig {
  /** Base URL or connection string */
  baseUrl?: string;
  /** Authentication configuration */
  auth: AnyAuthConfig;
  /** Additional connector-specific options */
  options?: Record<string, unknown>;
}

/**
 * Abstract connector interface.
 * Each connector type (HTTP, GraphQL, Browser, etc.) implements this.
 */
export interface Connector {
  /** Connector type identifier */
  readonly type: string;
  /** Human-readable name */
  readonly name: string;

  /** Test the connection and return status */
  testConnection(): Promise<ConnectionStatus>;

  /** Clean up resources (close browser, disconnect DB, etc.) */
  dispose(): Promise<void>;
}

/** Connector that can fetch data (for exports) */
export interface FetchConnector extends Connector {
  /** Fetch raw data from a URL or path */
  fetch(url: string, options?: Record<string, unknown>): Promise<FetchResult>;
}

/** Connector that can push data (for imports) */
export interface PushConnector extends Connector {
  /** Push data to the target system */
  push(data: unknown, target: string, options?: Record<string, unknown>): Promise<PushResult>;
}

/** Result of a fetch operation */
export interface FetchResult {
  success: boolean;
  data?: unknown;
  contentType?: string;
  statusCode?: number;
  error?: string;
}

/** Result of a push operation */
export interface PushResult {
  success: boolean;
  id?: string;
  path?: string;
  statusCode?: number;
  error?: string;
}
