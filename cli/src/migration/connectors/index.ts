/**
 * Connector barrel — registers all built-in connectors and re-exports.
 */

export type {
  AuthMethod,
  AuthConfig,
  ApiKeyAuth,
  BearerTokenAuth,
  OAuth2Auth,
  BasicAuth,
  NoAuth,
  AnyAuthConfig,
  ConnectionStatus,
  ConnectorConfig,
  Connector,
  FetchConnector,
  PushConnector,
  FetchResult,
  PushResult,
} from './types';

export { registerConnector, createConnector, listConnectorTypes } from './registry';
export { HttpConnector } from './http';
export { GraphQLConnector } from './graphql';
export { BrowserConnector } from './browser';
export { DatabaseConnector } from './database';

// ─── Auto-register built-in connectors ───────────────────────────────────────

import { registerConnector } from './registry';
import { HttpConnector } from './http';
import { GraphQLConnector } from './graphql';
import { BrowserConnector } from './browser';
import { DatabaseConnector } from './database';

registerConnector('http', (config) => new HttpConnector(config));
registerConnector('graphql', (config) => new GraphQLConnector(config));
registerConnector('browser', (config) => new BrowserConnector(config));
registerConnector('database', (config) => new DatabaseConnector(config));
