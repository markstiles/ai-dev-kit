/**
 * Connector plugin registry.
 *
 * Connectors register themselves here so the migration framework can
 * instantiate them by type name from definition files.
 */

import type { Connector, ConnectorConfig } from './types';

export type ConnectorFactory = (config: ConnectorConfig) => Connector;

const registry = new Map<string, ConnectorFactory>();

/** Register a connector factory by type name */
export function registerConnector(type: string, factory: ConnectorFactory): void {
  if (registry.has(type)) {
    throw new Error(`Connector type "${type}" is already registered`);
  }
  registry.set(type, factory);
}

/** Create a connector instance by type name */
export function createConnector(type: string, config: ConnectorConfig): Connector {
  const factory = registry.get(type);
  if (!factory) {
    const available = Array.from(registry.keys()).join(', ');
    throw new Error(
      `Unknown connector type "${type}". Available: ${available || '(none registered)'}`
    );
  }
  return factory(config);
}

/** List all registered connector type names */
export function listConnectorTypes(): string[] {
  return Array.from(registry.keys());
}
