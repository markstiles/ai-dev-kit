/**
 * Endpoint plugin registry.
 *
 * Plugins register themselves here. The import manager looks up plugins
 * by their id (which matches the subfolder name under endpoints/).
 */

import type { EndpointPlugin } from './types';

const plugins = new Map<string, EndpointPlugin>();

/** Register an endpoint plugin */
export function registerEndpointPlugin(plugin: EndpointPlugin): void {
  if (plugins.has(plugin.id)) {
    throw new Error(`Endpoint plugin "${plugin.id}" is already registered`);
  }
  plugins.set(plugin.id, plugin);
}

/** Get an endpoint plugin by id */
export function getEndpointPlugin(id: string): EndpointPlugin | undefined {
  return plugins.get(id);
}

/** List all registered endpoint plugin ids */
export function listEndpointPlugins(): string[] {
  return Array.from(plugins.keys());
}
