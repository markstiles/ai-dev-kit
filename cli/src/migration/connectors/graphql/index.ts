/**
 * GraphQL connector — reusable for any GraphQL API.
 * Extends the HTTP connector pattern with GraphQL-specific query/mutation support.
 */

import axios, { AxiosInstance } from 'axios';
import type {
  Connector,
  FetchConnector,
  PushConnector,
  ConnectorConfig,
  ConnectionStatus,
  FetchResult,
  PushResult,
} from '../types';

export interface GraphQLQuery {
  query: string;
  variables?: Record<string, unknown>;
  operationName?: string;
}

export class GraphQLConnector implements FetchConnector, PushConnector {
  readonly type = 'graphql';
  readonly name: string;
  private client: AxiosInstance;
  private endpoint: string;

  constructor(private config: ConnectorConfig) {
    this.endpoint = config.baseUrl || '';
    this.name = `GraphQL (${this.endpoint})`;
    this.client = axios.create({
      headers: {
        'Content-Type': 'application/json',
        ...this.buildAuthHeaders(),
      },
      ...(config.options?.timeout ? { timeout: config.options.timeout as number } : {}),
    });
  }

  private buildAuthHeaders(): Record<string, string> {
    const headers: Record<string, string> = {};
    const auth = this.config.auth;

    switch (auth.method) {
      case 'bearer-token': {
        const token = process.env[auth.tokenEnvVar];
        if (token) headers['Authorization'] = `Bearer ${token}`;
        break;
      }
      case 'api-key': {
        if (auth.location === 'header') {
          const key = process.env[auth.keyEnvVar];
          if (key) headers[auth.paramName] = key;
        }
        break;
      }
    }

    return headers;
  }

  async testConnection(): Promise<ConnectionStatus> {
    try {
      const result = await this.execute<{ __typename: string }>({
        query: '{ __typename }',
      });
      return {
        connected: true,
        message: 'GraphQL connection successful',
        details: { typename: result.__typename },
      };
    } catch (error) {
      return {
        connected: false,
        message: `GraphQL connection failed: ${(error as Error).message}`,
      };
    }
  }

  /** Execute a GraphQL query and return typed data */
  async execute<T = Record<string, unknown>>(gql: GraphQLQuery): Promise<T> {
    const response = await this.client.post(this.endpoint, {
      query: gql.query,
      variables: gql.variables,
      operationName: gql.operationName,
    });

    const body = response.data;
    if (body.errors?.length) {
      const messages = body.errors.map((e: { message: string }) => e.message).join('; ');
      throw new Error(`GraphQL errors: ${messages}`);
    }

    return body.data as T;
  }

  /** Fetch via GraphQL query — the url param is treated as the query string */
  async fetch(url: string, options?: Record<string, unknown>): Promise<FetchResult> {
    try {
      const data = await this.execute({
        query: url,
        variables: options?.variables as Record<string, unknown>,
      });
      return { success: true, data, contentType: 'application/json' };
    } catch (error) {
      return { success: false, error: (error as Error).message };
    }
  }

  /** Push via GraphQL mutation — the target param is treated as the mutation string */
  async push(data: unknown, target: string, options?: Record<string, unknown>): Promise<PushResult> {
    try {
      const result = await this.execute({
        query: target,
        variables: { input: data, ...(options?.variables as Record<string, unknown>) },
      });
      return {
        success: true,
        id: (result as Record<string, unknown>)?.id as string,
        path: (result as Record<string, unknown>)?.path as string,
      };
    } catch (error) {
      return { success: false, error: (error as Error).message };
    }
  }

  async dispose(): Promise<void> {
    // No persistent connection to close
  }
}
