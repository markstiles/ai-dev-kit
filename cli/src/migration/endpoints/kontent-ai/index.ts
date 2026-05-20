/**
 * Kontent.ai endpoint plugin.
 *
 * Pushes content into Kontent.ai. The plugin is structured around an
 * abstract `KontentClient` so the underlying transport can be swapped:
 *   - MCP   — uses the `kontent-ai-stdio` MCP server (the Content Migration
 *             agent calls these tools directly; this plugin is invoked by the
 *             agent and records what it asked the MCP to do).
 *   - REST  — direct Management API v2 calls (fallback when MCP coverage is
 *             insufficient or for headless CI runs). Not implemented yet.
 *
 * The CLI-side implementation here:
 *   - Resolves the matching key for each source item per the plan's
 *     `MatchingRule` (slug / external-id / codename).
 *   - In dry-run mode, returns a synthetic codename and the would-be payload
 *     without invoking any client.
 *   - In live mode, delegates to the configured client.
 *
 * The agent (Content Migration) is expected to drive the live MCP path
 * directly; the CLI live path will be filled in once the REST fallback
 * client lands.
 */

import type { EndpointPlugin, TransformContext, TransformResult } from '../types';
import type { TransformRule, MatchingRule } from '../../types';

export type KontentTransport = 'mcp' | 'rest';

export interface KontentPluginConfig {
  /** Transport mechanism — defaults to 'mcp' */
  transport?: KontentTransport;
  /** Kontent environment id (UUID) */
  environmentId?: string;
  /** Default workflow step codename for newly created variants */
  defaultWorkflowStep?: string;
  /** Whether to publish variants after upserting (default: false — leave as draft) */
  publish?: boolean;
  /** Internal: dry-run flag passed by the import manager */
  __dryRun?: boolean;
}

export class KontentAiPlugin implements EndpointPlugin {
  readonly id = 'kontent-ai';
  readonly name = 'Kontent.ai';

  private config: KontentPluginConfig = {};

  async initialize(config: Record<string, unknown>): Promise<void> {
    this.config = config as KontentPluginConfig;
    if (this.config.__dryRun) return;

    const transport = this.config.transport ?? 'mcp';
    if (transport === 'mcp') {
      // Live MCP calls happen agent-side; nothing to validate here.
      return;
    }
    if (transport === 'rest') {
      // TODO: validate environment id + Management API key when the REST
      // client lands. For now we accept the config and let transform calls
      // surface the error.
      return;
    }
    throw new Error(`Unsupported Kontent transport: ${transport}`);
  }

  async transform(
    sourceData: string,
    rule: TransformRule,
    context: TransformContext
  ): Promise<TransformResult> {
    const matching = context.group.matching;
    const parsed = safeJsonParse(sourceData);

    // Resolve match key
    const matchKey = matching ? resolveMatchKey(matching, parsed, context) : undefined;
    const codename = matchKey ? toCodename(matchKey, matching!) : undefined;

    // Build the would-be payload
    const payload: Record<string, unknown> = {
      contentType: rule.config?.contentType ?? context.group.contentType,
      locale: context.locale,
      matchKey,
      codename,
      fields: rule.config?.fieldMap ?? {},
      ruleId: rule.id,
      transformType: rule.transformType,
    };

    if (context.dryRun) {
      return {
        success: true,
        dryRun: true,
        targetPath: codename ? `kontent://item/${codename}/${context.locale ?? 'default'}` : undefined,
        verdict: matching?.onMissing === 'skip' ? 'skip' : codename ? 'update' : 'create',
        payload,
        message: `[dry-run] Would ${codename ? 'update' : 'create'} ${payload.contentType} variant`,
      };
    }

    // Live path is driven by the agent through the kontent-ai MCP server.
    // CLI-direct execution is not yet implemented.
    return {
      success: false,
      verdict: 'skip',
      payload,
      message:
        'kontent-ai plugin live path is agent-driven via the kontent-ai-stdio MCP server. ' +
        'Run with dryRun=true for CLI previews, or invoke the Content Migration agent for live writes.',
    };
  }

  async dispose(): Promise<void> {
    this.config = {};
  }
}

/** Resolve the match key from source data using a MatchingRule. */
function resolveMatchKey(
  rule: MatchingRule,
  parsed: unknown,
  context: TransformContext
): string | undefined {
  if (rule.strategy === 'none') return undefined;

  let raw: unknown;
  if (rule.keySource) {
    raw = readJsonPath(parsed, rule.keySource) ?? readJsonPath({ context }, rule.keySource);
  }
  if (raw === undefined && rule.strategy === 'slug') {
    // Fall back to deriving slug from the source file path
    raw = deriveSlugFromPath(context.sourceFile);
  }
  if (raw === undefined) return undefined;

  const key = String(raw);
  return rule.keyTemplate ? rule.keyTemplate.replace('{key}', key) : key;
}

/** Convert an arbitrary key into a Kontent-safe codename (lowercase, _-separated, ≤ 60 chars). */
function toCodename(key: string, _rule: MatchingRule): string {
  return key
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
}

/** Read a dotted path from an object (e.g. "fields.title.value"). */
function readJsonPath(obj: unknown, jsonPath: string): unknown {
  if (obj == null) return undefined;
  return jsonPath.split('.').reduce<unknown>((acc, key) => {
    if (acc == null || typeof acc !== 'object') return undefined;
    return (acc as Record<string, unknown>)[key];
  }, obj);
}

/** Last segment of a file path, stripped of extension and "index". */
function deriveSlugFromPath(filePath: string): string {
  const parts = filePath.replace(/\\/g, '/').split('/');
  const last = parts[parts.length - 1].replace(/\.[^.]+$/, '');
  if (last === 'index' && parts.length > 1) return parts[parts.length - 2];
  return last;
}

function safeJsonParse(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return { raw: s };
  }
}
