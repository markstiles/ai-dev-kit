/**
 * HTTP/REST connector — reusable for any REST API source or target.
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

export class HttpConnector implements FetchConnector, PushConnector {
  readonly type = 'http';
  readonly name: string;
  private client: AxiosInstance;

  constructor(private config: ConnectorConfig) {
    this.name = `HTTP (${config.baseUrl || 'no base URL'})`;
    this.client = axios.create({
      baseURL: config.baseUrl,
      headers: this.buildAuthHeaders(),
      ...(config.options?.timeout ? { timeout: config.options.timeout as number } : {}),
    });
  }

  private buildAuthHeaders(): Record<string, string> {
    const headers: Record<string, string> = {};
    const auth = this.config.auth;

    if (!auth) {
      return headers;
    }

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
      case 'basic': {
        const user = process.env[auth.usernameEnvVar] || '';
        const pass = process.env[auth.passwordEnvVar] || '';
        headers['Authorization'] = `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;
        break;
      }
    }

    return headers;
  }

  async testConnection(): Promise<ConnectionStatus> {
    try {
      const url = this.config.baseUrl || '/';
      await this.client.head(url);
      return { connected: true, message: 'Connection successful' };
    } catch (error) {
      return {
        connected: false,
        message: `Connection failed: ${(error as Error).message}`,
      };
    }
  }

  async fetch(url: string, options?: Record<string, unknown>): Promise<FetchResult> {
    try {
      const response = await this.client.get(url, {
        responseType: (options?.responseType as 'json' | 'arraybuffer' | 'stream') || 'json',
        params: options?.params as Record<string, string>,
      });
      return {
        success: true,
        data: response.data,
        contentType: response.headers['content-type'] as string | undefined,
        statusCode: response.status,
      };
    } catch (error) {
      const axiosErr = error as { response?: { status: number }; message: string };
      return {
        success: false,
        statusCode: axiosErr.response?.status,
        error: axiosErr.message,
      };
    }
  }

  async push(data: unknown, target: string, options?: Record<string, unknown>): Promise<PushResult> {
    try {
      const method = (options?.method as string) || 'POST';
      const response = await this.client.request({
        method,
        url: target,
        data,
        headers: options?.headers as Record<string, string>,
      });
      return {
        success: true,
        statusCode: response.status,
        id: response.data?.id,
        path: response.data?.path,
      };
    } catch (error) {
      const axiosErr = error as { response?: { status: number }; message: string };
      return {
        success: false,
        statusCode: axiosErr.response?.status,
        error: axiosErr.message,
      };
    }
  }

  async dispose(): Promise<void> {
    // No persistent connection to close for HTTP
  }
}
