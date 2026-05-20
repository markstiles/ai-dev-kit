export type { EndpointPlugin, TransformContext, TransformResult } from './types';
export { registerEndpointPlugin, getEndpointPlugin, listEndpointPlugins } from './registry';
export { SitecoreAuthoringPlugin } from './sitecore-authoring';
export { SitecoreMcpPlugin } from './sitecore-mcp';
export { KontentAiPlugin } from './kontent-ai';

// ─── Auto-register built-in endpoint plugins ────────────────────────────────

import { registerEndpointPlugin } from './registry';
import { SitecoreAuthoringPlugin } from './sitecore-authoring';
import { SitecoreMcpPlugin } from './sitecore-mcp';
import { KontentAiPlugin } from './kontent-ai';

registerEndpointPlugin(new SitecoreAuthoringPlugin());
registerEndpointPlugin(new SitecoreMcpPlugin());
registerEndpointPlugin(new KontentAiPlugin());
