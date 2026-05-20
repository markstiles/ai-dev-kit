import { formatGuid } from '../../utils';
import { LayoutRendering, LayoutBuildOptions } from './types';

/**
 * Well-known IDs for layout XML construction.
 */
const DEVICE_ID = '{FE5D7FDF-89C0-4D99-9AA3-B5FBD009C9F3}';

/** Container (full-width) rendering definition ID */
export const CONTAINER_RENDERING_ID = '{02340885-3692-4CAD-AC11-ED61206501A3}';

/**
 * Generate a new GUID suitable for rendering UIDs.
 * Uses crypto.randomUUID() which is available in Node 19+.
 * Falls back to a simple generator for older runtimes.
 */
export function generateUid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `{${crypto.randomUUID().toUpperCase()}}`;
  }
  // Fallback: assemble from Math.random segments
  const s = () => Math.floor(Math.random() * 0x10000).toString(16).padStart(4, '0').toUpperCase();
  return `{${s()}${s()}-${s()}-${s()}-${s()}-${s()}${s()}${s()}}`;
}

/**
 * Encode rendering parameters as a Sitecore s:par querystring value.
 *
 * Sitecore stores rendering parameters as URL-encoded key=value pairs
 * joined by `&amp;` (XML-escaped ampersand). GUID values get their
 * braces percent-encoded.
 *
 * Default grid/style params are always appended to ensure Sitecore
 * Pages editor compatibility.
 */
export function encodeRenderingParameters(
  params: Record<string, string> = {},
  dynamicPlaceholderId?: number
): string {
  const defaultParams: Record<string, string> = {
    GridParameters: '',
    FieldNames: '',
    Styles: '',
    CSSStyles: '',
  };

  if (dynamicPlaceholderId !== undefined) {
    defaultParams['DynamicPlaceholderId'] = String(dynamicPlaceholderId);
  }

  const merged = { ...defaultParams, ...params };

  // If DynamicPlaceholderId came from the caller, keep it
  if (params.DynamicPlaceholderId) {
    merged.DynamicPlaceholderId = params.DynamicPlaceholderId;
  }

  const parts: string[] = [];
  for (const [key, value] of Object.entries(merged)) {
    if (value) {
      // Encode GUID braces
      const encoded = value.replace(/\{/g, '%7B').replace(/\}/g, '%7D');
      parts.push(`${key}=${encoded}`);
    } else {
      parts.push(key);
    }
  }

  return parts.join('&amp;');
}

/**
 * Build a complete Sitecore layout XML string from a set of rendering definitions.
 *
 * The layout XML wraps all renderings in the standard device node structure.
 * A container (full-width placeholder) is automatically prepended when any
 * rendering uses a placeholder path beneath "headless-main".
 *
 * @param options - The renderings to include in the layout
 * @returns Complete XML string suitable for the __Renderings field
 */
export function buildLayoutXml(options: LayoutBuildOptions): string {
  const { renderings } = options;

  if (renderings.length === 0) {
    return buildEmptyLayout();
  }

  // Track dynamic placeholder IDs — start at 1 for the container
  let dynamicPlaceholderId = 1;

  // Determine if we need a container wrapper
  const needsContainer = renderings.some(
    r => r.placeholderPath !== 'headless-main'
  );

  const renderingXmlParts: string[] = [];

  if (needsContainer) {
    // Add the full-width container as the first rendering
    const containerUid = generateUid();
    const containerParams = encodeRenderingParameters(
      {},
      dynamicPlaceholderId
    );
    dynamicPlaceholderId++;

    renderingXmlParts.push(
      `\t\t<r uid="${containerUid}" p:before="*" s:id="${formatGuid(CONTAINER_RENDERING_ID)}" s:par="${containerParams}" s:ph="headless-main" />`
    );
  }

  // Add each component rendering
  for (let i = 0; i < renderings.length; i++) {
    const rendering = renderings[i];
    const uid = rendering.uid || generateUid();
    const renderingId = formatGuid(rendering.renderingId);
    const params = encodeRenderingParameters(
      rendering.parameters || {},
      dynamicPlaceholderId
    );
    dynamicPlaceholderId++;

    // Position: first rendering in its placeholder gets p:before="*",
    // subsequent ones get p:after="*[1=2]"
    const isFirst = i === 0 && !needsContainer;
    const positionAttr = rendering.position === 'first' || isFirst
      ? 'p:before="*"'
      : 'p:after="*[1=2]"';

    // Datasource attribute
    const dsAttr = rendering.datasourceId
      ? ` s:ds="${formatGuid(rendering.datasourceId)}"`
      : '';

    renderingXmlParts.push(
      `\t\t<r uid="${uid}" ${positionAttr} s:id="${renderingId}" s:par="${params}" s:ph="${rendering.placeholderPath}"${dsAttr} />`
    );
  }

  const renderingLines = renderingXmlParts.join('\n');

  return [
    '<r xmlns:p="p" xmlns:s="s" p:p="1">',
    `\t<d id="${DEVICE_ID}">`,
    renderingLines,
    '\t</d>',
    '</r>',
  ].join('\n');
}

/**
 * Build an empty layout XML string (no renderings).
 */
export function buildEmptyLayout(): string {
  return [
    '<r xmlns:p="p" xmlns:s="s" p:p="1">',
    `\t<d id="${DEVICE_ID}">`,
    '\t</d>',
    '</r>',
  ].join('\n');
}

/**
 * Create a container + component layout for the common case of a single
 * component being placed in a full-width container under headless-main.
 *
 * @param renderingId - The component rendering GUID
 * @param datasourceId - Optional datasource item GUID
 * @param renderingParams - Optional rendering parameters
 * @returns Complete layout XML string
 */
export function buildSingleComponentLayout(
  renderingId: string,
  datasourceId?: string,
  renderingParams?: Record<string, string>
): string {
  return buildLayoutXml({
    renderings: [
      {
        renderingId,
        placeholderPath: '/headless-main/container-fullwidth-1',
        parameters: renderingParams,
        datasourceId,
      },
    ],
  });
}
