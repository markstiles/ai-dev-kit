/**
 * Endpoint plugin interface.
 *
 * Each target system (Sitecore Authoring, Sitecore MCP, WordPress, etc.)
 * implements this interface in its own subfolder under endpoints/.
 *
 * Plugins handle:
 *   - Initialization with target-specific config
 *   - Transforming source data according to a rule
 *   - Pushing the transformed data to the target API
 *   - Cleanup/disposal
 */

import type { TransformGroup, TransformRule } from '../types';

/** Context passed to transform operations */
export interface TransformContext {
  /** Path to the source file being processed */
  sourceFile: string;
  /** The transform group being executed */
  group: TransformGroup;
  /** Root directory of the export */
  exportOutputDir: string;
  /**
   * When true, the plugin must NOT perform any mutating operation against the
   * target system. It should resolve the transform, return what *would* be
   * written, and set `dryRun: true` on the result.
   */
  dryRun?: boolean;
  /** Locale this source file belongs to (derived from path), if known */
  locale?: string;
}

/** Result of a transform + push operation */
export interface TransformResult {
  success: boolean;
  /** Path or ID in the target system */
  targetPath?: string;
  message?: string;
  /** True when this result represents a dry-run preview, not a real write */
  dryRun?: boolean;
  /** The would-be payload (dry-run) or echo of what was written */
  payload?: Record<string, unknown>;
  /** Whether this op would create a new item or update an existing one */
  verdict?: 'create' | 'update' | 'skip';
}

/** Plugin interface — one per target system */
export interface EndpointPlugin {
  /** Plugin identifier (matches the subfolder name) */
  readonly id: string;
  /** Human-readable name */
  readonly name: string;

  /** Initialize the plugin with target-specific config */
  initialize(config: Record<string, unknown>): Promise<void>;

  /**
   * Transform source data according to a rule, then push to the target.
   * The plugin decides how to interpret the transform rule for its API.
   */
  transform(
    sourceData: string,
    rule: TransformRule,
    context: TransformContext
  ): Promise<TransformResult>;

  /** Clean up resources */
  dispose(): Promise<void>;
}
