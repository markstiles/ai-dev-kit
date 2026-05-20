/**
 * Database connector — scaffold for direct DB access (SQL Server, PostgreSQL, etc.)
 */

import type {
  Connector,
  FetchConnector,
  ConnectorConfig,
  ConnectionStatus,
  FetchResult,
} from '../types';

export class DatabaseConnector implements FetchConnector {
  readonly type = 'database';
  readonly name: string;

  constructor(private config: ConnectorConfig) {
    this.name = `Database (${config.options?.driver || 'unknown'})`;
  }

  async testConnection(): Promise<ConnectionStatus> {
    return {
      connected: false,
      message: 'Database connector is a scaffold — implement with your DB driver (mssql, pg, etc.)',
    };
  }

  async fetch(_query: string, _options?: Record<string, unknown>): Promise<FetchResult> {
    return {
      success: false,
      error: 'Database connector not yet implemented. Install a DB driver and implement the query method.',
    };
  }

  async dispose(): Promise<void> {
    // Close DB connection pool when implemented
  }
}
