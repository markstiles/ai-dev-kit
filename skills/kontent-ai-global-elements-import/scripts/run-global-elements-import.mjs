#!/usr/bin/env node

import { createHash } from 'crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { buildLocaleRelativePath } from './global-elements-core.mjs';
import { createKontentImportClient } from '../../kontent-ai-import/scripts/import-kontent-client.mjs';

const FIELD_IDS = {
  allPurpose: {
    images: 'c8960f1a-331e-4e06-b246-442b659c5fcb',
    link: 'e61fa478-2633-46ed-8d93-86238e32ee3a',
    textsPlain: 'ae873e13-a39b-495f-b965-a2088c9a376e',
    textsRich: '157f7f76-bd1d-4e47-a653-177058fdd6db',
    nested: '2a70b1ef-8043-42a4-941e-006e3a5ee4b2',
  },
  link: {
    label: 'ce83c50f-a3bd-4c8f-98c6-485732ad492c',
    urlExternal: 'a0f005d0-40b1-4af3-bef0-c758d8da699f',
    gtmName: '303733ff-af46-4b74-bc05-c2de932c63eb',
    gtmContext: '0e5f2b55-46fc-4806-8ec7-1d2c582e5bb4',
  },
  linkGroup: {
    title: '51eb177c-efab-4ef5-b941-0b4ec4a88b90',
    detailLink: '2dc0e861-b995-4874-9eff-253a5f6623b7',
    image: '75de3f79-3902-421b-9d3b-d469c7b6375e',
    links: '575f92d7-9027-420c-8934-c1531685fd14',
    groups: '9ad9dc0e-b118-4c94-8d03-24dd33df7d28',
  },
  image: {
    url: '4e54caf9-3631-4fa0-93c4-acc9c23dc3a6',
    alt: '30e8fe7d-0a37-4d0a-ac34-e1a3f20634f5',
    title: '865dadcb-cad8-47e5-8aff-f47cdb7d1d16',
  },
  textPlain: {
    text: '4b9b86bf-9c9c-4d13-99bf-10f23a5825aa',
  },
  textRich: {
    text: '0fb293c5-9b1d-41b8-8056-8f3b0eb9cfbc',
  },
};

const TYPE_IDS = {
  link: 'd101c06c-da3b-4787-917c-fb9bf8f2ce33',
  image: '736459eb-dcf0-4908-a837-ce410923509a',
  linkGroup: 'ba104fc6-1ecf-49df-a09c-11789f3bda8a',
  textRich: 'bd8e5b42-96f2-4fe6-9ee2-8e7fda83cd7a',
};

let defaultLanguageId = null;
let knownLocalePrefixes = new Set(['master']);
let debugTrace = [];

function traceStep(stage, detail = {}) {
  debugTrace.push({
    at: new Date().toISOString(),
    stage,
    ...detail,
  });
}

function parseArgs(argv) {
  const result = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith('--')) {
      continue;
    }

    const key = arg.slice(2);
    const next = argv[index + 1];
    if (!next || next.startsWith('--')) {
      result[key] = true;
      continue;
    }

    result[key] = next;
    index += 1;
  }
  return result;
}

function ensureArg(value, name) {
  if (!value) {
    throw new Error(`Missing required argument: --${name}`);
  }
  return value;
}

function normaliseScope(value) {
  const scope = normaliseText(value || 'all').toLowerCase();
  if (scope === 'header' || scope === 'footer' || scope === 'other' || scope === 'all') {
    return scope;
  }

  throw new Error(`Invalid --scope value: ${value}. Expected one of: all, header, footer, other`);
}

function normaliseText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildRichTextHtml(source) {
  const rawValue = String(source?.text || source?.html || source?.htmlValue || source?.value || '').trim();
  if (!rawValue) {
    return '';
  }

  const paragraphs = rawValue
    .replace(/\r\n/g, '\n')
    .split(/\n\s*\n+/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, '<br>')}</p>`);

  return paragraphs.join('');
}

function normaliseUrl(value) {
  return String(value || '')
    .replace(/^https?:\/\/www\.forex\.com/i, '')
    .replace(/^https?:\/\/[^/]+/i, '')
    .trim();
}

function loadSiteManifest(siteRoot) {
  const manifestPath = join(siteRoot, 'export-definition.json');
  if (!existsSync(manifestPath)) {
    return null;
  }

  return JSON.parse(readFileSync(manifestPath, 'utf8'));
}

function setKnownLocalePrefixes(manifest) {
  const nextPrefixes = new Set(['master']);
  for (const locale of manifest?.availableLocales || []) {
    const code = normaliseText(locale?.code).toLowerCase();
    if (code) {
      nextPrefixes.add(code);
    }

    const pathPrefix = normaliseUrl(locale?.pathPrefix || '');
    const pathSegment = pathPrefix.split('/').filter(Boolean)[0] || '';
    if (pathSegment) {
      nextPrefixes.add(pathSegment.toLowerCase());
    }
  }

  knownLocalePrefixes = nextPrefixes;
}

function stripKnownLocalePrefix(value) {
  const rawPath = normaliseUrl(value).replace(/[?#].*$/, '');
  if (!rawPath) {
    return '';
  }

  const segments = rawPath.split('/').filter(Boolean);
  if (segments.length > 0 && knownLocalePrefixes.has(String(segments[0] || '').toLowerCase())) {
    segments.shift();
  }

  return segments.length > 0 ? `/${segments.join('/')}` : '/';
}

function buildCanonicalMatchUrl(value) {
  const stripped = stripKnownLocalePrefix(value);
  if (!stripped) {
    return '';
  }

  const normalised = stripped.replace(/\/+$/, '') || '/';
  return normalised.toLowerCase();
}

function urlsMatch(left, right) {
  const leftCanonical = buildCanonicalMatchUrl(left);
  const rightCanonical = buildCanonicalMatchUrl(right);
  return Boolean(leftCanonical && rightCanonical && leftCanonical === rightCanonical);
}

function toAbsoluteForexUrl(value) {
  const normalised = normaliseUrl(value);
  if (!normalised) {
    return '';
  }
  if (/^https?:\/\//i.test(String(value || ''))) {
    return String(value).trim();
  }
  return `https://www.forex.com${normalised.startsWith('/') ? normalised : `/${normalised}`}`;
}

function buildCodename(seed) {
  return String(seed || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

function buildHashedCodename(prefix, seed) {
  const digest = createHash('sha1').update(String(seed || prefix)).digest('hex').slice(0, 10);
  const base = buildCodename(`${prefix}_${seed || 'item'}`);
  const maxBaseLength = Math.max(1, 48 - digest.length - 1);
  const trimmedBase = base.slice(0, maxBaseLength).replace(/_+$/g, '') || buildCodename(prefix).slice(0, maxBaseLength);
  return `${trimmedBase}_${digest}`;
}

function buildOverflowCodename(source, slot) {
  const seed = `${source?.label || 'link'}_${source?.href || slot}`;
  const digest = createHash('sha1').update(seed).digest('hex').slice(0, 10);
  return buildCodename(`global_header_overflow_${slot}_${digest}`);
}

function buildScopedCodename(prefix, seed) {
  return buildHashedCodename(prefix, seed);
}

function findTitleLinkMatch(title, candidates = []) {
  const normalisedTitle = normaliseText(title).toLowerCase();
  if (!normalisedTitle) {
    return null;
  }

  return candidates.find((candidate) => normaliseText(candidate?.label).toLowerCase() === normalisedTitle) || null;
}

function findNestedGroupMatch(title, groups = []) {
  const normalisedTitle = normaliseText(title).toLowerCase();
  if (!normalisedTitle) {
    return null;
  }

  return groups.find((group) => {
    const candidateTitle = normaliseText(group?.title).toLowerCase();
    const candidateName = normaliseText(group?.name)
      .toLowerCase()
      .split(' - ')
      .at(-1);
    return candidateTitle === normalisedTitle || candidateName === normalisedTitle;
  }) || null;
}

function findLinkMatchByUrl(source, candidates = []) {
  const sourceHref = source?.href;
  if (!sourceHref) {
    return null;
  }

  return candidates.find((candidate) => urlsMatch(sourceHref, candidate?.href)) || null;
}

function findLinkMatchByLabel(source, candidates = []) {
  const sourceLabel = normaliseText(source?.label || source?.gtmName).toLowerCase();
  if (!sourceLabel) {
    return null;
  }

  return candidates.find((candidate) => normaliseText(candidate?.label || candidate?.gtmName).toLowerCase() === sourceLabel) || null;
}

function candidateNameMatchesSourceLink(source, candidate) {
  const sourceLabel = normaliseText(source?.label || source?.gtmName).toLowerCase();
  if (!sourceLabel) {
    return true;
  }

  const candidateName = normaliseText(candidate?.name).toLowerCase();
  if (!candidateName) {
    return true;
  }

  const trailingSegment = candidateName.split(' - ').at(-1) || candidateName;
  return trailingSegment === sourceLabel;
}

function collectSourceGroupUrls(source = {}) {
  const urls = [
    ...(Array.isArray(source?.links) ? source.links : []),
    ...(Array.isArray(source?.promoLinks) ? source.promoLinks : []),
    ...(Array.isArray(source?.iconLinks) ? source.iconLinks : []),
  ]
    .map((entry) => buildCanonicalMatchUrl(entry?.href))
    .filter(Boolean);

  return [...new Set(urls)];
}

function collectTargetGroupUrls(target = {}) {
  const urls = [
    ...(Array.isArray(target?.links) ? target.links : []),
    ...(Array.isArray(target?.detailLinks) ? target.detailLinks : []),
  ]
    .map((entry) => buildCanonicalMatchUrl(entry?.href))
    .filter(Boolean);

  return [...new Set(urls)];
}

function hasRenderableGroupContent(source = {}) {
  return Boolean(
    (Array.isArray(source?.links) && source.links.length)
    || (Array.isArray(source?.promoLinks) && source.promoLinks.length)
    || (Array.isArray(source?.iconLinks) && source.iconLinks.length)
    || (Array.isArray(source?.images) && source.images.length)
    || (Array.isArray(source?.subgroups) && source.subgroups.length)
    || source?.src
    || source?.imageSrc
  );
}

function findLinkGroupMatchByUrl(source, candidates = []) {
  const sourceUrls = collectSourceGroupUrls(source);
  if (sourceUrls.length === 0) {
    return null;
  }

  let bestCandidate = null;
  let bestScore = 0;

  for (const candidate of candidates) {
    const candidateUrls = collectTargetGroupUrls(candidate);
    if (candidateUrls.length === 0) {
      continue;
    }

    const overlapCount = sourceUrls.filter((url) => candidateUrls.includes(url)).length;
    if (overlapCount > bestScore) {
      bestCandidate = candidate;
      bestScore = overlapCount;
    }
  }

  return bestScore > 0 ? bestCandidate : null;
}

function extractLastPathSegment(value) {
  const absoluteUrl = toAbsoluteForexUrl(value);
  const path = absoluteUrl.replace(/^https?:\/\/[^/]+/i, '').replace(/[?#].*$/, '');
  const segments = path.split('/').filter(Boolean);
  return segments.at(-1) || '';
}

function buildLinkLabel(source) {
  return normaliseText(source?.label || source?.gtmName || extractLastPathSegment(source?.href) || 'Link');
}

function buildLinkItemName({ parentName, note, source }) {
  const label = buildLinkLabel(source);

  if (/^Megamenu nav /i.test(parentName || '') || /header primary navigation groups/i.test(note || '')) {
    return `Megamenu link - ${label}`;
  }

  if (/^Footer /i.test(parentName || '') || /footer/i.test(note || '')) {
    return `Footer - ${label}`;
  }

  if (/^Umbrella /i.test(parentName || '')) {
    return `Umbrella - ${label}`;
  }

  if (/^Header logo /i.test(parentName || '')) {
    return `Header logo - ${label}`;
  }

  if (/header ordered link slots/i.test(note || '')) {
    return `Nav - ${label}`;
  }

  return `${normaliseText(parentName || 'Link')} - ${label}`;
}

function buildLinkItemCodename({ parentName, note, source }) {
  const label = buildLinkLabel(source);

  if (/^Megamenu nav /i.test(parentName || '') || /header primary navigation groups/i.test(note || '')) {
    return buildScopedCodename('megamenu_link', label);
  }

  if (/^Footer /i.test(parentName || '') || /footer/i.test(note || '')) {
    return buildScopedCodename('footer', label);
  }

  if (/^Umbrella /i.test(parentName || '')) {
    return buildScopedCodename('umbrella', label);
  }

  if (/header ordered link slots/i.test(note || '')) {
    return buildScopedCodename('nav', label);
  }

  return buildScopedCodename('link', `${parentName || 'group'}_${label}`);
}

function buildDryRunId(prefix, seed) {
  const digest = createHash('sha1').update(`${prefix}:${seed || ''}`).digest('hex').slice(0, 12);
  return `dry-run-${prefix}-${digest}`;
}

function isDryRunItemId(value) {
  return /^dry-run-/i.test(String(value || ''));
}

function loadSystem(siteRoot) {
  const systemPath = join(siteRoot, 'kontent-ai-system.json');
  return JSON.parse(readFileSync(systemPath, 'utf8'));
}

function loadPlan(planPath) {
  return JSON.parse(readFileSync(planPath, 'utf8'));
}

function getElementRaw(variantState, elementId) {
  return variantState?.variant?.elements?.find((element) => element.element?.id === elementId)?.value ?? null;
}

function getErrorStatus(error) {
  return error?.response?.status || error?.request?.res?.statusCode || error?.status || null;
}

function annotateError(error, context) {
  const note = normaliseText(context);
  if (!note) {
    return error;
  }

  if (error?.response?.data && typeof error.response.data === 'object') {
    const baseMessage = String(error.response.data.message || error.message || '').trim();
    error.response.data.message = baseMessage ? `${note}: ${baseMessage}` : note;
  }

  const baseErrorMessage = String(error?.message || '').trim();
  error.message = baseErrorMessage ? `${note}: ${baseErrorMessage}` : note;
  return error;
}

function getFieldName(fieldId) {
  const fieldMap = {
    [FIELD_IDS.allPurpose.images]: 'All purpose images',
    [FIELD_IDS.allPurpose.link]: 'All purpose link',
    [FIELD_IDS.allPurpose.textsPlain]: 'All purpose textsPlain',
    [FIELD_IDS.allPurpose.textsRich]: 'All purpose textsRich',
    [FIELD_IDS.link.label]: 'Link label',
    [FIELD_IDS.link.urlExternal]: 'Link external URL',
    [FIELD_IDS.link.gtmName]: 'Link GTM name',
    [FIELD_IDS.link.gtmContext]: 'Link GTM context',
    [FIELD_IDS.linkGroup.title]: 'Link Group title',
    [FIELD_IDS.linkGroup.detailLink]: 'Link Group detailLink refs',
    [FIELD_IDS.linkGroup.image]: 'Link Group image refs',
    [FIELD_IDS.linkGroup.links]: 'Link Group links refs',
    [FIELD_IDS.linkGroup.groups]: 'Link Group groups refs',
    [FIELD_IDS.textPlain.text]: 'Text plain text',
    [FIELD_IDS.textRich.text]: 'Text rich text',
    [FIELD_IDS.image.url]: 'Image URL',
    [FIELD_IDS.image.alt]: 'Image alt',
    [FIELD_IDS.image.title]: 'Image title',
  };

  return fieldMap[fieldId] || fieldId || 'unknown field';
}

function getErrorMessage(error) {
  const baseMessage = String(error?.response?.data?.message || error?.message || '').trim();
  const validationErrors = Array.isArray(error?.response?.data?.validation_errors)
    ? error.response.data.validation_errors
      .map((entry) => String(entry?.message || entry?.error_message || entry?.property_name || '').trim())
      .filter(Boolean)
    : [];

  if (!validationErrors.length) {
    return baseMessage;
  }

  return [baseMessage, ...validationErrors].filter(Boolean).join(' | ');
}

function waitForRetry(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function upsertVariantWithRetry(client, itemId, languageId, elements, options = {}) {
  const sourceLanguageId = Object.prototype.hasOwnProperty.call(options, 'sourceLanguageId')
    ? options.sourceLanguageId
    : (defaultLanguageId || undefined);
  const context = options.context;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      return await client.upsertVariant({ itemId, languageId, elements, sourceLanguageId });
    } catch (error) {
      const message = String(error?.response?.data?.message || error?.message || '');
      if (!/published|new version/i.test(message) || attempt === 3) {
        throw annotateError(error, context);
      }

      client.clearVariantCache?.(itemId, languageId);
      await client.createNewVersion(itemId, languageId);
      client.clearVariantCache?.(itemId, languageId);
      await waitForRetry(300 * (attempt + 1));
    }
  }
}

function buildElement(elementId, value) {
  return { element: { id: elementId }, value };
}

function getElementRawValue(elementMap, elementId) {
  return elementMap?.[elementId]?.raw ?? null;
}

function getElementValueWithFallback(primaryMap, fallbackMap, elementId) {
  const primaryValue = normaliseText(getElementRawValue(primaryMap, elementId));
  if (primaryValue) {
    return primaryValue;
  }

  return normaliseText(getElementRawValue(fallbackMap, elementId));
}

async function getVariantElementMaps(client, itemId, languageId, fallbackLanguageId = defaultLanguageId) {
  const variantResult = await client.getLanguageVariant(itemId, languageId);
  const fallbackResult = (!variantResult.exists && fallbackLanguageId && fallbackLanguageId !== languageId)
    ? await client.getLanguageVariant(itemId, fallbackLanguageId)
    : null;

  return {
    elementMap: variantResult.exists ? variantResult.elementMap : (fallbackResult?.elementMap || {}),
    fallbackElementMap: fallbackResult?.elementMap || {},
  };
}

function toReferenceArray(value) {
  if (Array.isArray(value)) {
    return value;
  }
  if (value && typeof value === 'object') {
    return [value];
  }
  return [];
}

function getTargetTypeName(typeId) {
  if (typeId === TYPE_IDS.link) {
    return 'Link';
  }
  if (typeId === TYPE_IDS.image) {
    return 'Image';
  }
  if (typeId === TYPE_IDS.linkGroup) {
    return 'Link Group';
  }
  return null;
}

async function buildReferencedTarget(client, ref, languageId) {
  const refId = ref?.id || ref?.item?.id || null;
  if (!refId) {
    return null;
  }

  let item;
  try {
    item = await client.getContentItem(refId);
  } catch (error) {
    throw annotateError(error, `Hydrate referenced target ${refId}`);
  }
  if (!item?.id) {
    return null;
  }

  const target = {
    id: item.id,
    name: item.name,
    type: getTargetTypeName(item.type?.id),
    label: '',
    href: '',
    title: '',
    detailLinks: [],
    links: [],
    images: [],
    groups: [],
  };

  if (item.type?.id === TYPE_IDS.linkGroup) {
    let variantResult;
    let fallbackResult;
    try {
      variantResult = await client.getLanguageVariant(refId, languageId);
      fallbackResult = (!variantResult.exists && defaultLanguageId && defaultLanguageId !== languageId)
        ? await client.getLanguageVariant(refId, defaultLanguageId)
        : null;
    } catch (error) {
      throw annotateError(error, `Hydrate Link Group ${item.name} (${refId})`);
    }
    const elementMap = variantResult.exists ? variantResult.elementMap : (fallbackResult?.elementMap || {});
    target.title = getElementValueWithFallback(elementMap, fallbackResult?.elementMap || {}, FIELD_IDS.linkGroup.title);
  }

  if (item.type?.id === TYPE_IDS.link) {
    let variantResult;
    let fallbackResult;
    try {
      variantResult = await client.getLanguageVariant(refId, languageId);
      fallbackResult = (!variantResult.exists && defaultLanguageId && defaultLanguageId !== languageId)
        ? await client.getLanguageVariant(refId, defaultLanguageId)
        : null;
    } catch (error) {
      throw annotateError(error, `Hydrate Link ${item.name} (${refId})`);
    }
    const elementMap = variantResult.exists ? variantResult.elementMap : (fallbackResult?.elementMap || {});
    target.label = getElementValueWithFallback(elementMap, fallbackResult?.elementMap || {}, FIELD_IDS.link.label);
    target.href = getElementValueWithFallback(elementMap, fallbackResult?.elementMap || {}, FIELD_IDS.link.urlExternal);
  }

  if (item.type?.id === TYPE_IDS.image) {
    let variantResult;
    let fallbackResult;
    try {
      variantResult = await client.getLanguageVariant(refId, languageId);
      fallbackResult = (!variantResult.exists && defaultLanguageId && defaultLanguageId !== languageId)
        ? await client.getLanguageVariant(refId, defaultLanguageId)
        : null;
    } catch (error) {
      throw annotateError(error, `Hydrate Image ${item.name} (${refId})`);
    }
    const elementMap = variantResult.exists ? variantResult.elementMap : (fallbackResult?.elementMap || {});
    target.title = getElementValueWithFallback(elementMap, fallbackResult?.elementMap || {}, FIELD_IDS.image.title);
    target.label = getElementValueWithFallback(elementMap, fallbackResult?.elementMap || {}, FIELD_IDS.image.alt);
    target.href = getElementValueWithFallback(elementMap, fallbackResult?.elementMap || {}, FIELD_IDS.image.url);
    target.src = target.href;
  }

  return target;
}

async function hydrateLinkGroupTarget(client, itemId, languageId, target = {}) {
  if (/^dry-run-/i.test(String(itemId || ''))) {
    return {
      ...target,
      id: itemId,
      type: target?.type || 'Link Group',
      detailLinks: Array.isArray(target?.detailLinks) ? target.detailLinks : [],
      links: Array.isArray(target?.links) ? target.links : [],
      images: Array.isArray(target?.images) ? target.images : [],
      groups: Array.isArray(target?.groups) ? target.groups : [],
    };
  }

  const variantResult = await client.getLanguageVariant(itemId, languageId);
  const fallbackResult = (!variantResult.exists && defaultLanguageId && defaultLanguageId !== languageId)
    ? await client.getLanguageVariant(itemId, defaultLanguageId)
    : null;
  const elementMap = variantResult.exists ? variantResult.elementMap : (fallbackResult?.elementMap || {});

  const hydrateRefs = async (fieldId) => {
    try {
      return await Promise.all(
        toReferenceArray(getElementRawValue(elementMap, fieldId)).map((ref) => buildReferencedTarget(client, ref, languageId))
      );
    } catch (error) {
      throw annotateError(error, `Hydrate ${target?.name || itemId} -> ${getFieldName(fieldId)}`);
    }
  };

  const [detailLinks, links, images, groups] = await Promise.all([
    hydrateRefs(FIELD_IDS.linkGroup.detailLink),
    hydrateRefs(FIELD_IDS.linkGroup.links),
    hydrateRefs(FIELD_IDS.linkGroup.image),
    hydrateRefs(FIELD_IDS.linkGroup.groups),
  ]);

  return {
    ...target,
    id: itemId,
    type: target?.type || 'Link Group',
    title: normaliseText(target?.title || getElementValueWithFallback(elementMap, fallbackResult?.elementMap || {}, FIELD_IDS.linkGroup.title)),
    detailLinks: detailLinks.filter(Boolean),
    links: links.filter(Boolean),
    images: images.filter(Boolean),
    groups: groups.filter(Boolean),
  };
}

async function updateTextItem({ client, itemId, languageId, source, target, execute, changes, note }) {
  if (!execute && isDryRunItemId(itemId)) {
    return;
  }

  const fieldId = target?.type === 'Text - rich' ? FIELD_IDS.textRich.text : FIELD_IDS.textPlain.text;
  const textValue = target?.type === 'Text - rich'
    ? buildRichTextHtml(source)
    : normaliseText(source?.text || source?.htmlValue || source?.value);

  const { elementMap, fallbackElementMap } = await getVariantElementMaps(client, itemId, languageId);
  const currentText = getElementRawValue(elementMap, fieldId) ?? getElementRawValue(fallbackElementMap, fieldId) ?? '';
  const hasChanges = target?.type === 'Text - rich'
    ? String(currentText || '').trim() !== String(textValue || '').trim()
    : normaliseText(currentText) !== normaliseText(textValue);

  if (!hasChanges) {
    return;
  }

  changes.push({ type: 'update-text', itemId, languageId, note, source: { text: textValue }, targetType: target?.type || null });
  if (!execute) {
    return;
  }

  await upsertVariantWithRetry(client, itemId, languageId, [buildElement(fieldId, textValue)], {
    context: `${note} -> ${getFieldName(fieldId)}`,
  });
}

async function updateLinkItem({ client, itemId, languageId, source, execute, changes, note, sourceLanguageId }) {
  if (!execute && isDryRunItemId(itemId)) {
    return;
  }

  const label = normaliseText(source?.label);
  const href = toAbsoluteForexUrl(source?.href);
  const gtmName = normaliseText(source?.gtmName);
  const gtmContext = normaliseText(source?.gtmContext);
  const elements = [
    buildElement(FIELD_IDS.link.label, label),
    buildElement(FIELD_IDS.link.urlExternal, href),
    buildElement(FIELD_IDS.link.gtmName, gtmName),
    buildElement(FIELD_IDS.link.gtmContext, gtmContext),
  ];

  const { elementMap, fallbackElementMap } = await getVariantElementMaps(client, itemId, languageId);
  const currentLabel = getElementValueWithFallback(elementMap, fallbackElementMap, FIELD_IDS.link.label);
  const currentHref = getElementValueWithFallback(elementMap, fallbackElementMap, FIELD_IDS.link.urlExternal);
  const currentGtmName = getElementValueWithFallback(elementMap, fallbackElementMap, FIELD_IDS.link.gtmName);
  const currentGtmContext = getElementValueWithFallback(elementMap, fallbackElementMap, FIELD_IDS.link.gtmContext);
  const hasChanges = currentLabel !== label
    || normaliseUrl(currentHref) !== normaliseUrl(href)
    || currentGtmName !== gtmName
    || currentGtmContext !== gtmContext;

  if (!hasChanges) {
    return;
  }

  changes.push({ type: 'update-link', itemId, languageId, note, source });
  if (!execute) {
    return;
  }

  await upsertVariantWithRetry(client, itemId, languageId, elements, {
    sourceLanguageId,
    context: `${note} -> Link fields`,
  });
}

async function updateImageItem({ client, itemId, languageId, source, execute, changes, note }) {
  if (!execute && isDryRunItemId(itemId)) {
    return;
  }

  const imageUrl = toAbsoluteForexUrl(source?.src || source?.imageSrc);
  const imageAlt = normaliseText(source?.alt || source?.imageAlt);
  const writeLanguageId = defaultLanguageId || languageId;
  const elements = [
    buildElement(FIELD_IDS.image.url, imageUrl),
    buildElement(FIELD_IDS.image.alt, imageAlt),
    buildElement(FIELD_IDS.image.title, imageAlt),
  ];

  const { elementMap, fallbackElementMap } = await getVariantElementMaps(client, itemId, writeLanguageId, null);
  const currentImageUrl = getElementValueWithFallback(elementMap, fallbackElementMap, FIELD_IDS.image.url);
  const currentImageAlt = getElementValueWithFallback(elementMap, fallbackElementMap, FIELD_IDS.image.alt);
  const currentImageTitle = getElementValueWithFallback(elementMap, fallbackElementMap, FIELD_IDS.image.title);
  const hasChanges = normaliseUrl(currentImageUrl) !== normaliseUrl(imageUrl)
    || currentImageAlt !== imageAlt
    || currentImageTitle !== imageAlt;

  if (!hasChanges) {
    return;
  }

  changes.push({
    type: 'update-image',
    itemId,
    languageId,
    writeLanguageId,
    note,
    source: { src: imageUrl, alt: imageAlt },
  });
  if (!execute) {
    return;
  }

  await upsertVariantWithRetry(client, itemId, writeLanguageId, elements, {
    sourceLanguageId: writeLanguageId === defaultLanguageId ? null : defaultLanguageId || undefined,
    context: `${note} -> Image fields`,
  });
}

async function createImageItem({ client, parentItemId, languageId, source, execute, changes, note }) {
  const imageUrl = toAbsoluteForexUrl(source?.src || source?.imageSrc);
  const imageAlt = normaliseText(source?.alt || source?.imageAlt);
  const parentItem = await client.getContentItem(parentItemId);
  const itemLabel = imageAlt || extractLastPathSegment(imageUrl) || 'image';
  const itemCodename = buildScopedCodename('image', `${parentItem?.name || 'group'}_${note}_${itemLabel}`);
  const existingItem = await client.findItemByCodename(itemCodename);

  if (!execute && existingItem?.type?.id === TYPE_IDS.image) {
    return {
      id: existingItem.id,
      type: 'Image',
      title: imageAlt,
      alt: imageAlt,
      src: imageUrl,
    };
  }

  changes.push({ type: 'create-image-item', parentItemId, languageId, note, source: { src: imageUrl, alt: imageAlt } });

  if (!execute) {
    return {
      id: buildDryRunId('image', `${note}:${imageAlt || imageUrl}`),
      type: 'Image',
      title: imageAlt,
      alt: imageAlt,
      src: imageUrl,
    };
  }

  const created = existingItem?.type?.id === TYPE_IDS.image
    ? existingItem
    : await client.createItem({
      name: `${normaliseText(parentItem?.name || 'Image')} - ${itemLabel}`,
      codename: itemCodename,
      typeId: TYPE_IDS.image,
      collectionId: parentItem?.collection?.id || null,
    });

  await updateImageItem({
    client,
    itemId: created.id,
    languageId,
    source,
    execute: true,
    changes,
    note: `${note} created`,
  });

  return {
    id: created.id,
    type: 'Image',
    title: imageAlt,
    alt: imageAlt,
    src: imageUrl,
  };
}

async function createLinkItem({ client, parentItemId, languageId, source, execute, changes, note }) {
  changes.push({ type: 'create-link-item', parentItemId, languageId, note, source });

  if (!execute) {
    return {
      id: buildDryRunId('link', `${note}:${source?.label || source?.href || ''}`),
      type: 'Link',
      label: normaliseText(source?.label),
      href: toAbsoluteForexUrl(source?.href),
      gtmName: normaliseText(source?.gtmName),
      gtmContext: normaliseText(source?.gtmContext),
    };
  }

  const parentItem = await client.getContentItem(parentItemId);
  const itemName = buildLinkItemName({ parentName: parentItem?.name, note, source });
  const itemCodename = buildLinkItemCodename({ parentName: parentItem?.name, note, source });
  const existingItem = await client.findItemByCodename(itemCodename);
  const created = existingItem?.type?.id === TYPE_IDS.link
    ? existingItem
    : await client.createItem({
      name: itemName,
      codename: itemCodename,
      typeId: TYPE_IDS.link,
      collectionId: parentItem?.collection?.id || null,
    });

  await updateLinkItem({
    client,
    itemId: created.id,
    languageId,
    source,
    execute: true,
    changes,
    note: `${note} created`,
    sourceLanguageId: existingItem ? undefined : null,
  });

  return {
    id: created.id,
    type: 'Link',
    label: normaliseText(source?.label),
    href: toAbsoluteForexUrl(source?.href),
    gtmName: normaliseText(source?.gtmName),
    gtmContext: normaliseText(source?.gtmContext),
  };
}

async function createLinkGroupItem({ client, parentItemId, languageId, source, execute, changes, note }) {
  const title = normaliseText(source?.title || source?.label || 'Group');
  changes.push({ type: 'create-link-group-item', parentItemId, languageId, note, source: { title } });

  if (!execute) {
    return {
      id: buildDryRunId('group', `${note}:${title}`),
      type: 'Link Group',
      title,
      detailLinks: [],
      links: [],
      images: [],
      groups: [],
    };
  }

  const parentItem = await client.getContentItem(parentItemId);
    const itemCodename = buildScopedCodename('global_group', `${note}_${title}`);
    const existingItem = await client.findItemByCodename(itemCodename);
    const created = existingItem?.type?.id === TYPE_IDS.linkGroup
      ? existingItem
      : await client.createItem({
          name: `${note} - ${title || 'group'}`,
          codename: itemCodename,
          typeId: TYPE_IDS.linkGroup,
          collectionId: parentItem?.collection?.id || null,
        });

  await upsertVariantWithRetry(client, created.id, languageId, [
    buildElement(FIELD_IDS.linkGroup.title, title),
  ], {
    sourceLanguageId: existingItem ? undefined : null,
    context: `${note} -> ${getFieldName(FIELD_IDS.linkGroup.title)}`,
  });

  return {
    id: created.id,
    type: 'Link Group',
    title,
    detailLinks: [],
    links: [],
    images: [],
    groups: [],
  };
}

async function createRichTextItem({ client, parentItemId, languageId, source, execute, changes, note, slot }) {
  changes.push({
    type: 'create-text-item',
    parentItemId,
    languageId,
    note,
    source: { text: String(source?.html || source?.text || '').slice(0, 200) },
  });

  if (!execute) {
    return {
      id: buildDryRunId('text-rich', `${note}:${slot}:${source?.text || source?.html || ''}`),
      type: 'Text - rich',
      text: String(source?.html || source?.text || '').trim(),
    };
  }

  const parentItem = await client.getContentItem(parentItemId);
  const seed = `${note}_${slot}_${source?.text || source?.html || ''}`;
  const itemCodename = buildScopedCodename('global_footer_rich_text', seed);
  const existingItem = await client.findItemByCodename(itemCodename);
  const created = existingItem?.type?.id === TYPE_IDS.textRich
    ? existingItem
    : await client.createItem({
      name: `Footer rich text ${slot} - ${normaliseText(source?.text).slice(0, 48) || 'support block'}`,
      codename: itemCodename,
      typeId: TYPE_IDS.textRich,
      collectionId: parentItem?.collection?.id || null,
    });

  await updateTextItem({
    client,
    itemId: created.id,
    languageId,
    source,
    target: { type: 'Text - rich' },
    execute: true,
    changes,
    note: `${note} created`,
  });

  return {
    id: created.id,
    type: 'Text - rich',
    text: String(source?.html || source?.text || '').trim(),
  };
}

async function syncLinkGroupRefs({ client, itemId, languageId, fieldId, entries, execute, changes, note, type }) {
  changes.push({ type, itemId, languageId, note, count: entries.length });
  if (!execute) {
    return;
  }

  await upsertVariantWithRetry(client, itemId, languageId, [
    buildElement(fieldId, entries.map((entry) => ({ id: entry.id }))),
  ], {
    context: `${note} -> ${getFieldName(fieldId)}`,
  });
}

async function ensureLinkTargets({ client, itemId, languageId, sourceItems, targetItems, execute, changes, note, fieldId, refType, preserveUnmatchedTargets = true, allowPositionalFallback = true, requireNameAlignedMatches = false }) {
  const unmatchedTargets = [...(targetItems || [])];
  const nextTargets = [];

  for (let index = 0; index < sourceItems.length; index += 1) {
    const sourceItem = sourceItems[index];
    const candidatePool = requireNameAlignedMatches
      ? unmatchedTargets.filter((candidate) => candidateNameMatchesSourceLink(sourceItem, candidate))
      : unmatchedTargets;
    const urlMatch = findLinkMatchByUrl(sourceItem, candidatePool);
    const labelMatch = urlMatch ? null : findLinkMatchByLabel(sourceItem, candidatePool);
    const fallbackTarget = urlMatch || labelMatch || (allowPositionalFallback ? unmatchedTargets[0] || null : null);

    if (fallbackTarget) {
      await ensureExistingChildVariant({
        client,
        itemId: fallbackTarget.id,
        languageId,
        execute,
        changes,
        note: `${note} ${refType} ${index + 1}`,
      });
      nextTargets.push(fallbackTarget);
      const matchedIndex = unmatchedTargets.findIndex((candidate) => candidate?.id === fallbackTarget.id);
      if (matchedIndex >= 0) {
        unmatchedTargets.splice(matchedIndex, 1);
      }
      continue;
    }

    const created = await createLinkItem({
      client,
      parentItemId: itemId,
      languageId,
      source: sourceItem,
      execute,
      changes,
      note: `${note} ${refType} ${index + 1}`,
    });
    nextTargets.push(created);
  }

  if (preserveUnmatchedTargets) {
    nextTargets.push(...unmatchedTargets);
  }

  const refsChanged = nextTargets.length !== (targetItems || []).length
    || nextTargets.some((entry, index) => entry?.id !== (targetItems || [])[index]?.id);

  if (refsChanged) {
    await syncLinkGroupRefs({
      client,
      itemId,
      languageId,
      fieldId,
      entries: nextTargets,
      execute,
      changes,
      note,
      type: `update-link-group-${refType}-refs`,
    });
  }

  return nextTargets;
}

function shouldCreateDistinctImageTargets() {
  return true;
}

async function ensureImageTargets({ client, itemId, languageId, sourceItems, targetItems, execute, changes, note }) {
  if (shouldCreateDistinctImageTargets()) {
    const nextTargets = [];

    for (let index = 0; index < sourceItems.length; index += 1) {
      const created = await createImageItem({
        client,
        parentItemId: itemId,
        languageId,
        source: sourceItems[index],
        execute,
        changes,
        note: `${note} image ${index + 1}`,
      });
      nextTargets.push(created);
    }

    const refsChanged = nextTargets.length !== (targetItems || []).length
      || nextTargets.some((entry, index) => entry?.id !== (targetItems || [])[index]?.id);

    if (refsChanged) {
      await syncLinkGroupRefs({
        client,
        itemId,
        languageId,
        fieldId: FIELD_IDS.linkGroup.image,
        entries: nextTargets,
        execute,
        changes,
        note,
        type: 'update-link-group-image-refs',
      });
    }

    return nextTargets;
  }

  const unmatchedTargets = [...(targetItems || [])];
  const nextTargets = [];

  for (let index = 0; index < sourceItems.length; index += 1) {
    const sourceItem = sourceItems[index];
    const sourceUrl = normaliseUrl(sourceItem?.src || sourceItem?.imageSrc);
    const sourceAlt = normaliseText(sourceItem?.alt || sourceItem?.imageAlt);
    const matchedTarget = unmatchedTargets.find((candidate) =>
      normaliseUrl(candidate?.src || candidate?.href) === sourceUrl
      || normaliseText(candidate?.alt || candidate?.label || candidate?.title) === sourceAlt
    ) || null;

    const positionalFallback = matchedTarget
      ? null
      : (unmatchedTargets.length === (sourceItems.length - index) || unmatchedTargets.length === 1
        ? unmatchedTargets[0] || null
        : null);

    const resolvedTarget = matchedTarget || positionalFallback;

    if (resolvedTarget) {
      nextTargets.push(resolvedTarget);
      const matchedIndex = unmatchedTargets.findIndex((candidate) => candidate?.id === resolvedTarget.id);
      if (matchedIndex >= 0) {
        unmatchedTargets.splice(matchedIndex, 1);
      }
      continue;
    }

    const created = await createImageItem({
      client,
      parentItemId: itemId,
      languageId,
      source: sourceItem,
      execute,
      changes,
      note: `${note} image ${index + 1}`,
    });
    nextTargets.push(created);
  }

  const refsChanged = nextTargets.length !== (targetItems || []).length
    || nextTargets.some((entry, index) => entry?.id !== (targetItems || [])[index]?.id);

  if (refsChanged) {
    await syncLinkGroupRefs({
      client,
      itemId,
      languageId,
      fieldId: FIELD_IDS.linkGroup.image,
      entries: nextTargets,
      execute,
      changes,
      note,
      type: 'update-link-group-image-refs',
    });
  }

  return nextTargets;
}

async function ensureGroupTargets({ client, itemId, languageId, sourceItems, targetItems, execute, changes, note }) {
  const unmatchedTargets = [...(targetItems || [])];
  const nextTargets = [];

  for (let index = 0; index < sourceItems.length; index += 1) {
    const sourceItem = sourceItems[index];
    const urlMatch = findLinkGroupMatchByUrl(sourceItem, unmatchedTargets);
    const titleMatch = urlMatch ? null : findNestedGroupMatch(sourceItem?.title || sourceItem?.label, unmatchedTargets);
    const sourceHasIdentity = Boolean(normaliseText(sourceItem?.title || sourceItem?.label))
      || collectSourceGroupUrls(sourceItem).length > 0;
    const fallbackTarget = urlMatch || titleMatch || (!sourceHasIdentity ? unmatchedTargets[0] || null : null);

    if (fallbackTarget) {
      await ensureExistingChildVariant({
        client,
        itemId: fallbackTarget.id,
        languageId,
        execute,
        changes,
        note: `${note} subgroup ${index + 1}`,
      });
      nextTargets.push(fallbackTarget);
      const matchedIndex = unmatchedTargets.findIndex((candidate) => candidate?.id === fallbackTarget.id);
      if (matchedIndex >= 0) {
        unmatchedTargets.splice(matchedIndex, 1);
      }
      continue;
    }

    const created = await createLinkGroupItem({
      client,
      parentItemId: itemId,
      languageId,
      source: sourceItem,
      execute,
      changes,
      note: `${note} subgroup ${index + 1}`,
    });
    nextTargets.push(created);
  }

  nextTargets.push(...unmatchedTargets);

  const refsChanged = nextTargets.length !== (targetItems || []).length
    || nextTargets.some((entry, index) => entry?.id !== (targetItems || [])[index]?.id);

  if (refsChanged) {
    await syncLinkGroupRefs({
      client,
      itemId,
      languageId,
      fieldId: FIELD_IDS.linkGroup.groups,
      entries: nextTargets,
      execute,
      changes,
      note,
      type: 'update-link-group-group-refs',
    });
  }

  return nextTargets;
}

async function updateMegamenuTemplateGroup({ client, itemId, languageId, source, target, execute, changes, blocked, note }) {
  traceStep('megamenu:start', { note, itemId, title: normaliseText(source?.title), execute });
  const title = normaliseText(source?.title);
  if (title && normaliseText(target?.title) !== title) {
    changes.push({ type: 'update-link-group', itemId, languageId, note, title });
    if (execute) {
      try {
        await upsertVariantWithRetry(client, itemId, languageId, [buildElement(FIELD_IDS.linkGroup.title, title)], {
          context: `${note} -> ${getFieldName(FIELD_IDS.linkGroup.title)}`,
        });
      } catch (error) {
        throw annotateError(error, `${note} -> update megamenu title`);
      }
    }
  }

  const templateGroups = Array.isArray(target?.groups) ? target.groups : [];
  const promoGroup = templateGroups.find((entry) => /promo/i.test(entry.name || '')) || null;
  const iconGroup = templateGroups.find((entry) => /icon links/i.test(entry.name || ''))
    || templateGroups.find((entry) => entry.id !== promoGroup?.id && !/promo/i.test(entry.name || ''))
    || null;
  const nestedGroups = templateGroups.filter((entry) => entry.id !== iconGroup?.id && entry.id !== promoGroup?.id);
  const directLinks = Array.isArray(source?.links) ? source.links : [];
  const explicitIconLinks = Array.isArray(source?.iconLinks) ? source.iconLinks : [];
  const fallbackIconLinks = explicitIconLinks.length > 0
    ? explicitIconLinks
    : (directLinks.length > 0
      ? directLinks
      : (iconGroup && Array.isArray(source?.promoLinks) && source.promoLinks.some((entry) => entry?.imageSrc || entry?.imageAlt)
        ? source.promoLinks
        : []));
  const promoLinks = Array.isArray(source?.promoLinks) ? source.promoLinks : [];
  const subgroupTitleLinkCandidates = explicitIconLinks.length > 0 ? explicitIconLinks : fallbackIconLinks;
  const iconGroupSource = {
    title: iconGroup?.title || '',
    links: fallbackIconLinks,
    promoLinks: promoGroup ? [] : promoLinks,
  };
  const shouldProcessIconGroup = Boolean(iconGroup) && hasRenderableGroupContent(iconGroupSource);
  const promoGroupSource = { title: promoGroup?.title || '', promoLinks };
  const shouldProcessPromoGroup = Boolean(promoGroup) && hasRenderableGroupContent(promoGroupSource);

  if (shouldProcessIconGroup) {
    await ensureExistingChildVariant({
      client,
      itemId: iconGroup.id,
      languageId,
      execute,
      changes,
      note: `${note} icon links`,
    });
    traceStep('megamenu:icon-group:start', { note, itemId: iconGroup.id });
    try {
      await updateLinkGroup({
        client,
        itemId: iconGroup.id,
        languageId,
        source: iconGroupSource,
        target: iconGroup,
        execute,
        changes,
        blocked,
        note: `${note} icon links`,
      });
      traceStep('megamenu:icon-group:done', { note, itemId: iconGroup.id });
    } catch (error) {
      traceStep('megamenu:icon-group:error', { note, itemId: iconGroup.id, error: getErrorMessage(error) || error.message || 'Unknown error' });
      throw annotateError(error, `${note} -> icon links group`);
    }
  } else if (fallbackIconLinks.length > 0) {
    blocked.push({ type: 'group-overflow', itemId, note: `${note} icon links`, sourceCount: fallbackIconLinks.length, targetCount: 0 });
  }

  const sourceSubgroups = (Array.isArray(source?.subgroups) ? source.subgroups : []).filter(hasRenderableGroupContent);
  const ensuredNestedGroups = [];
  const remainingNestedGroups = [...nestedGroups];

  for (let index = 0; index < sourceSubgroups.length; index += 1) {
    const subgroupSource = sourceSubgroups[index] || {};
    const urlMatch = findLinkGroupMatchByUrl(subgroupSource, remainingNestedGroups);
    const titleMatch = urlMatch ? null : findNestedGroupMatch(subgroupSource.title, remainingNestedGroups);
    const fallbackGroup = urlMatch || titleMatch ? null : remainingNestedGroups[0] || null;
    const matchedGroup = urlMatch || titleMatch || fallbackGroup;

    if (matchedGroup) {
      ensuredNestedGroups.push(matchedGroup);
      const matchedIndex = remainingNestedGroups.findIndex((entry) => entry?.id === matchedGroup.id);
      if (matchedIndex >= 0) {
        remainingNestedGroups.splice(matchedIndex, 1);
      }
      continue;
    }

    const createdGroup = await createLinkGroupItem({
      client,
      parentItemId: itemId,
      languageId,
      source: subgroupSource,
      execute,
      changes,
      note: `${note} nested column ${index + 1}`,
    });
    ensuredNestedGroups.push(createdGroup);
  }

  const nextTemplateGroups = [
    ...(iconGroup ? [iconGroup] : []),
    ...ensuredNestedGroups,
    ...remainingNestedGroups,
    ...(promoGroup ? [promoGroup] : []),
  ];

  const templateGroupRefsChanged = nextTemplateGroups.length !== templateGroups.length
    || nextTemplateGroups.some((entry, index) => entry?.id !== templateGroups[index]?.id);

  if (templateGroupRefsChanged) {
    traceStep('megamenu:template-group-refs:start', { note, itemId, count: nextTemplateGroups.length });
    try {
      await syncLinkGroupRefs({
        client,
        itemId,
        languageId,
        fieldId: FIELD_IDS.linkGroup.groups,
        entries: nextTemplateGroups,
        execute,
        changes,
        note,
        type: 'update-link-group-group-refs',
      });
      traceStep('megamenu:template-group-refs:done', { note, itemId, count: nextTemplateGroups.length });
    } catch (error) {
      traceStep('megamenu:template-group-refs:error', { note, itemId, error: getErrorMessage(error) || error.message || 'Unknown error' });
      throw annotateError(error, `${note} -> template group refs`);
    }
  }

  for (let index = 0; index < sourceSubgroups.length; index += 1) {
    const subgroupSource = source.subgroups[index] || {};
    const targetNestedGroup = ensuredNestedGroups[index];
    const supportsDetailLink = Array.isArray(targetNestedGroup?.detailLinks) && targetNestedGroup.detailLinks.length > 0;
    const titleLinkMatch = supportsDetailLink
      ? findTitleLinkMatch(subgroupSource.title, subgroupTitleLinkCandidates)
      : null;
    await ensureExistingChildVariant({
      client,
      itemId: targetNestedGroup?.id,
      languageId,
      execute,
      changes,
      note: `${note} nested column ${index + 1}`,
    });
    traceStep('megamenu:nested-column:start', { note, itemId: targetNestedGroup?.id || null, index: index + 1, title: normaliseText(subgroupSource?.title) });
    try {
      await updateLinkGroup({
        client,
        itemId: targetNestedGroup.id,
        languageId,
        source: {
          ...subgroupSource,
          promoLinks: titleLinkMatch ? [titleLinkMatch] : (Array.isArray(subgroupSource?.promoLinks) ? subgroupSource.promoLinks : []),
        },
        target: targetNestedGroup,
        execute,
        changes,
        blocked,
        note: `${note} nested column ${index + 1}`,
      });
      traceStep('megamenu:nested-column:done', { note, itemId: targetNestedGroup?.id || null, index: index + 1 });
    } catch (error) {
      traceStep('megamenu:nested-column:error', { note, itemId: targetNestedGroup?.id || null, index: index + 1, error: getErrorMessage(error) || error.message || 'Unknown error' });
      throw annotateError(error, `${note} -> nested column ${index + 1}`);
    }
  }

  if (shouldProcessPromoGroup) {
    await ensureExistingChildVariant({
      client,
      itemId: promoGroup.id,
      languageId,
      execute,
      changes,
      note: `${note} promo links`,
    });
    traceStep('megamenu:promo-group:start', { note, itemId: promoGroup.id, count: promoLinks.length });
    try {
      await updateLinkGroup({
        client,
        itemId: promoGroup.id,
        languageId,
        source: promoGroupSource,
        target: promoGroup,
        execute,
        changes,
        blocked,
        note: `${note} promo links`,
      });
      traceStep('megamenu:promo-group:done', { note, itemId: promoGroup.id, count: promoLinks.length });
    } catch (error) {
      traceStep('megamenu:promo-group:error', { note, itemId: promoGroup.id, error: getErrorMessage(error) || error.message || 'Unknown error' });
      throw annotateError(error, `${note} -> promo links group`);
    }
  } else if (promoLinks.length > 0) {
    blocked.push({ type: 'detail-link-overflow', itemId, note: `${note} promo links`, sourceCount: promoLinks.length, targetCount: 0 });
  }
}

async function updateLinkGroup({ client, itemId, languageId, source, target, execute, changes, blocked, note }) {
  traceStep('link-group:start', { note, itemId, execute, title: normaliseText(source?.title || source?.label) });
  let resolvedTarget;
  try {
    resolvedTarget = await hydrateLinkGroupTarget(client, itemId, languageId, target);
    traceStep('link-group:hydrate:done', {
      note,
      itemId,
      detailLinks: Array.isArray(resolvedTarget?.detailLinks) ? resolvedTarget.detailLinks.length : 0,
      links: Array.isArray(resolvedTarget?.links) ? resolvedTarget.links.length : 0,
      images: Array.isArray(resolvedTarget?.images) ? resolvedTarget.images.length : 0,
      groups: Array.isArray(resolvedTarget?.groups) ? resolvedTarget.groups.length : 0,
    });
  } catch (error) {
    traceStep('link-group:hydrate:error', { note, itemId, error: getErrorMessage(error) || error.message || 'Unknown error' });
    throw annotateError(error, `${note} -> hydrate target`);
  }
  const isLeafSourceGroup = !Array.isArray(source?.subgroups) && !Array.isArray(source?.iconLinks);
  if (resolvedTarget?.groups?.length && isLeafSourceGroup) {
    const matchedGroup = findNestedGroupMatch(source?.title, resolvedTarget.groups);
    if (matchedGroup) {
      return updateLinkGroup({
        client,
        itemId: matchedGroup.id,
        languageId,
        source,
        target: matchedGroup,
        execute,
        changes,
        blocked,
        note,
      });
    }
  }

  const hasMegamenuTemplateTarget = Array.isArray(resolvedTarget?.groups) && resolvedTarget.groups.some((entry) => /icon links|promo|column/i.test(entry?.name || ''));
  const hasMegamenuStructuredSource = Array.isArray(source?.iconLinks) || Array.isArray(source?.promoLinks) || Array.isArray(source?.subgroups);
  if (hasMegamenuTemplateTarget && hasMegamenuStructuredSource) {
    return updateMegamenuTemplateGroup({
      client,
      itemId,
      languageId,
      source,
      target: resolvedTarget,
      execute,
      changes,
      blocked,
      note,
    });
  }

  const title = Object.prototype.hasOwnProperty.call(source || {}, 'title') ? normaliseText(source?.title) : null;
  if (title !== null && normaliseText(resolvedTarget?.title) !== title) {
    changes.push({ type: 'update-link-group', itemId, languageId, note, title });
    if (execute) {
      try {
        await upsertVariantWithRetry(client, itemId, languageId, [buildElement(FIELD_IDS.linkGroup.title, title)], {
          context: `${note} -> ${getFieldName(FIELD_IDS.linkGroup.title)}`,
        });
      } catch (error) {
        throw annotateError(error, `${note} -> update title`);
      }
    }
  }

  const images = Array.isArray(source?.images)
    ? source.images
    : (source?.src || source?.alt || source?.imageSrc || source?.imageAlt)
      ? [{ src: source.src || source.imageSrc, alt: source.alt || source.imageAlt }]
      : [];

  let targetImages;
  try {
    traceStep('link-group:image-refs:start', { note, itemId, count: images.length });
    targetImages = await ensureImageTargets({
      client,
      itemId,
      languageId,
      sourceItems: images,
      targetItems: resolvedTarget?.images || [],
      execute,
      changes,
      note,
    });
    traceStep('link-group:image-refs:done', { note, itemId, count: targetImages.length });
  } catch (error) {
    traceStep('link-group:image-refs:error', { note, itemId, error: getErrorMessage(error) || error.message || 'Unknown error' });
    throw annotateError(error, `${note} -> image refs`);
  }

  for (let index = 0; index < images.length; index += 1) {
    try {
      await updateImageItem({
        client,
        itemId: targetImages[index].id,
        languageId,
        source: images[index],
        execute,
        changes,
        note: `${note} image ${index + 1}`,
      });
    } catch (error) {
      throw annotateError(error, `${note} -> image ${index + 1}`);
    }
  }
  if ((images.length || 0) > (targetImages?.length || 0)) {
    blocked.push({ type: 'image-overflow', itemId, note, sourceCount: images.length, targetCount: targetImages?.length || 0 });
  }

  const detailLinks = Array.isArray(source?.promoLinks) ? source.promoLinks : [];
  const hasAuthoritativeLinkList = /^Umbrella - (Language selector|Left links)\b/i.test(note || '');
  const preserveUnmatchedTargets = !hasAuthoritativeLinkList;
  const allowPositionalFallback = !hasAuthoritativeLinkList;
  const requireNameAlignedMatches = hasAuthoritativeLinkList;
  let targetDetailLinks;
  try {
    traceStep('link-group:detail-link-refs:start', { note, itemId, count: detailLinks.length });
    targetDetailLinks = await ensureLinkTargets({
      client,
      itemId,
      languageId,
      sourceItems: detailLinks,
      targetItems: resolvedTarget?.detailLinks || [],
      execute,
      changes,
      note,
      fieldId: FIELD_IDS.linkGroup.detailLink,
      refType: 'detail-link',
      preserveUnmatchedTargets,
      allowPositionalFallback,
      requireNameAlignedMatches,
    });
    traceStep('link-group:detail-link-refs:done', { note, itemId, count: targetDetailLinks.length });
  } catch (error) {
    traceStep('link-group:detail-link-refs:error', { note, itemId, error: getErrorMessage(error) || error.message || 'Unknown error' });
    throw annotateError(error, `${note} -> detail link refs`);
  }
  for (let index = 0; index < detailLinks.length; index += 1) {
    await updateLinkItem({
      client,
      itemId: targetDetailLinks[index].id,
      languageId,
      source: detailLinks[index],
      execute,
      changes,
      note: `${note} detail link ${index + 1}`,
    });
  }

  const links = Array.isArray(source?.links) ? source.links : [];
  let targetLinks;
  try {
    traceStep('link-group:link-refs:start', { note, itemId, count: links.length });
    targetLinks = await ensureLinkTargets({
      client,
      itemId,
      languageId,
      sourceItems: links,
      targetItems: resolvedTarget?.links || [],
      execute,
      changes,
      note,
      fieldId: FIELD_IDS.linkGroup.links,
      refType: 'link',
      preserveUnmatchedTargets,
      allowPositionalFallback,
      requireNameAlignedMatches,
    });
    traceStep('link-group:link-refs:done', { note, itemId, count: targetLinks.length });
  } catch (error) {
    traceStep('link-group:link-refs:error', { note, itemId, error: getErrorMessage(error) || error.message || 'Unknown error' });
    throw annotateError(error, `${note} -> link refs`);
  }
  for (let index = 0; index < links.length; index += 1) {
    try {
      traceStep('link-group:link-update:start', { note, itemId: targetLinks[index].id, index: index + 1, label: normaliseText(links[index]?.label) });
      await updateLinkItem({
        client,
        itemId: targetLinks[index].id,
        languageId,
        source: links[index],
        execute,
        changes,
        note: `${note} link ${index + 1}`,
      });
      traceStep('link-group:link-update:done', { note, itemId: targetLinks[index].id, index: index + 1, label: normaliseText(links[index]?.label) });
    } catch (error) {
      traceStep('link-group:link-update:error', { note, itemId: targetLinks[index]?.id || null, index: index + 1, label: normaliseText(links[index]?.label), error: getErrorMessage(error) || error.message || 'Unknown error' });
      throw annotateError(error, `${note} -> link ${index + 1}`);
    }
  }

  const groups = (Array.isArray(source?.subgroups) ? source.subgroups : []).filter(hasRenderableGroupContent);
  const targetGroups = await ensureGroupTargets({
    client,
    itemId,
    languageId,
    sourceItems: groups,
    targetItems: resolvedTarget?.groups || [],
    execute,
    changes,
    note,
  });
  for (let index = 0; index < groups.length; index += 1) {
    await updateLinkGroup({
      client,
      itemId: targetGroups[index].id,
      languageId,
      source: groups[index],
      target: targetGroups[index],
      execute,
      changes,
      blocked,
      note: `${note} subgroup ${index + 1}`,
    });
  }
}

async function createOverflowHeaderLink({ client, headerItemId, languageId, source, slot, execute, changes }) {
  changes.push({ type: 'create-overflow-link', headerItemId, languageId, slot, source });
  if (!execute) {
    return null;
  }

  const headerItem = await client.getContentItem(headerItemId);
    const itemCodename = buildOverflowCodename(source, slot);
    const existingItem = await client.findItemByCodename(itemCodename);
    const created = existingItem?.type?.id === TYPE_IDS.link
      ? existingItem
      : await client.createItem({
          name: `Header imported link ${slot} - ${normaliseText(source?.label) || 'untitled'}`,
          codename: itemCodename,
          typeId: TYPE_IDS.link,
          collectionId: headerItem?.collection?.id || null,
        });

  await updateLinkItem({
    client,
    itemId: created.id,
    languageId,
    source,
    execute: true,
    changes,
    note: `overflow header slot ${slot}`,
      sourceLanguageId: existingItem ? undefined : null,
  });

  return created.id;
}

async function insertOverflowHeaderLinks({ client, headerItemId, languageId, createdIds, execute, changes }) {
  if (!createdIds.length) {
    return;
  }

  let variantState = await client.getLanguageVariant(headerItemId, languageId);
  if (!variantState.exists && defaultLanguageId && defaultLanguageId !== languageId) {
    variantState = await client.getLanguageVariant(headerItemId, defaultLanguageId);
  }
  const beforeRefs = Array.isArray(getElementRaw(variantState, FIELD_IDS.allPurpose.nested))
    ? getElementRaw(variantState, FIELD_IDS.allPurpose.nested)
    : [];
  const afterRefs = [...beforeRefs];

  let insertionIndex = -1;
  for (let index = 0; index < afterRefs.length; index += 1) {
    const ref = afterRefs[index];
    const item = await client.getContentItem(ref.id);
    if (item?.type?.id === TYPE_IDS.link) {
      insertionIndex = index;
    }
  }

  const newRefs = createdIds.map((id) => ({ id }));
  if (insertionIndex === -1) {
    afterRefs.unshift(...newRefs);
  } else {
    afterRefs.splice(insertionIndex + 1, 0, ...newRefs);
  }

  changes.push({
    type: 'insert-header-overflow-links',
    headerItemId,
    languageId,
    createdIds,
    beforeCount: beforeRefs.length,
    afterCount: afterRefs.length,
  });

  if (!execute) {
    return;
  }

  await upsertVariantWithRetry(client, headerItemId, languageId, [
    buildElement(FIELD_IDS.allPurpose.nested, afterRefs),
  ]);
}

async function insertOverflowTopLevelLinks({ client, rootItemId, languageId, createdIds, execute, changes, note }) {
  if (!createdIds.length) {
    return;
  }

  let variantState = await client.getLanguageVariant(rootItemId, languageId);
  if (!variantState.exists && defaultLanguageId && defaultLanguageId !== languageId) {
    variantState = await client.getLanguageVariant(rootItemId, defaultLanguageId);
  }
  const beforeRefs = Array.isArray(getElementRaw(variantState, FIELD_IDS.allPurpose.link))
    ? getElementRaw(variantState, FIELD_IDS.allPurpose.link)
    : [];
  const afterRefs = [...beforeRefs, ...createdIds.map((id) => ({ id }))];

  changes.push({
    type: 'insert-top-level-link-refs',
    rootItemId,
    languageId,
    createdIds,
    beforeCount: beforeRefs.length,
    afterCount: afterRefs.length,
    note,
  });

  if (!execute) {
    return;
  }

  await upsertVariantWithRetry(client, rootItemId, languageId, [
    buildElement(FIELD_IDS.allPurpose.link, afterRefs),
  ]);
}

async function insertOverflowLinkGroupLinks({ client, groupItemId, languageId, createdIds, execute, changes, note }) {
  if (!createdIds.length) {
    return;
  }

  let variantState = await client.getLanguageVariant(groupItemId, languageId);
  if (!variantState.exists && defaultLanguageId && defaultLanguageId !== languageId) {
    variantState = await client.getLanguageVariant(groupItemId, defaultLanguageId);
  }
  const beforeRefs = Array.isArray(getElementRaw(variantState, FIELD_IDS.linkGroup.links))
    ? getElementRaw(variantState, FIELD_IDS.linkGroup.links)
    : [];
  const afterRefs = [...beforeRefs, ...createdIds.map((id) => ({ id }))];

  changes.push({
    type: 'insert-link-group-link-refs',
    groupItemId,
    languageId,
    createdIds,
    beforeCount: beforeRefs.length,
    afterCount: afterRefs.length,
    note,
  });

  if (!execute) {
    return;
  }

  await upsertVariantWithRetry(client, groupItemId, languageId, [
    buildElement(FIELD_IDS.linkGroup.links, afterRefs),
  ]);
}

async function insertOverflowRootRichTexts({ client, rootItemId, languageId, createdIds, execute, changes, note }) {
  if (!createdIds.length) {
    return;
  }

  let variantState = await client.getLanguageVariant(rootItemId, languageId);
  if (!variantState.exists && defaultLanguageId && defaultLanguageId !== languageId) {
    variantState = await client.getLanguageVariant(rootItemId, defaultLanguageId);
  }
  const beforeRefs = Array.isArray(getElementRaw(variantState, FIELD_IDS.allPurpose.textsRich))
    ? getElementRaw(variantState, FIELD_IDS.allPurpose.textsRich)
    : [];
  const seenIds = new Set(beforeRefs.map((entry) => entry?.id).filter(Boolean));
  const afterRefs = [...beforeRefs];

  for (const createdId of createdIds) {
    if (!seenIds.has(createdId)) {
      seenIds.add(createdId);
      afterRefs.push({ id: createdId });
    }
  }

  changes.push({
    type: 'insert-footer-rich-text-refs',
    rootItemId,
    languageId,
    createdIds,
    beforeCount: beforeRefs.length,
    afterCount: afterRefs.length,
    note,
  });

  if (!execute) {
    return;
  }

  await upsertVariantWithRetry(client, rootItemId, languageId, [
    buildElement(FIELD_IDS.allPurpose.textsRich, afterRefs),
  ]);
}

function recordSkippedOperation(blocked, group, operation) {
  const action = operation.action;
  if (action === 'report-only' || action === 'review-direct-value' || action === 'leave-unused-slot' || action === 'no-op') {
    blocked.push({ type: 'skipped', action, group: group.groupName, section: group.sectionName || null, slot: operation.slot || null });
    return true;
  }

  return false;
}

async function executeGenericOperation({ client, operation, group, languageId, execute, changes, blocked }) {
  if (recordSkippedOperation(blocked, group, operation)) {
    return null;
  }

  const action = operation.action;

  if (action !== 'update-existing-slot') {
    blocked.push({ type: 'unsupported-action', action, group: group.groupName, section: group.sectionName || null });
    return null;
  }

  const target = operation.target;
  if (!target?.id) {
    blocked.push({ type: 'missing-target', group: group.groupName, section: group.sectionName || null, slot: operation.slot || null });
    return null;
  }

  if (target.type === 'Link') {
    await updateLinkItem({
      client,
      itemId: target.id,
      languageId,
      source: operation.source,
      execute,
      changes,
      note: `${group.sectionName || group.groupName} slot ${operation.slot}`,
    });
    return null;
  }

  if (target.type === 'Text - plain' || target.type === 'Text - rich') {
    await updateTextItem({
      client,
      itemId: target.id,
      languageId,
      source: operation.source,
      target,
      execute,
      changes,
      note: `${group.sectionName || group.groupName} slot ${operation.slot || 1}`,
    });
    return null;
  }

  if (target.type === 'Image') {
    await updateImageItem({
      client,
      itemId: target.id,
      languageId,
      source: operation.source,
      execute,
      changes,
      note: `${group.sectionName || group.groupName} slot ${operation.slot}`,
    });
    return null;
  }

  if (target.type === 'Link Group') {
    await updateLinkGroup({
      client,
      itemId: target.id,
      languageId,
      source: operation.source,
      target,
      execute,
      changes,
      blocked,
      note: `${group.sectionName || group.groupName} slot ${operation.slot}`,
    });
    return null;
  }

  blocked.push({ type: 'unsupported-target-type', targetType: target.type, targetId: target.id, group: group.groupName });
  return null;
}

async function executeHeaderOperation({ client, operation, group, languageId, execute, changes, blocked }) {
  if (recordSkippedOperation(blocked, group, operation)) {
    return null;
  }

  if (operation.action === 'create-overflow-slot') {
    if (
      group.sectionName === 'Header ordered link slots'
      || group.sectionName === 'Umbrella - Language selector'
      || group.sectionName === 'Umbrella - Left links'
    ) {
      return {
        kind: 'header-top-level-link',
        createdId: await createOverflowHeaderLink({
          client,
          headerItemId: group.targetItemId,
          languageId,
          source: operation.source,
          slot: operation.slot,
          execute,
          changes,
        }),
      };
    }

    blocked.push({ type: 'unsupported-overflow', group: group.groupName, section: group.sectionName, slot: operation.slot });
    return null;
  }

  return executeGenericOperation({ client, operation, group, languageId, execute, changes, blocked });
}

async function executeFooterOperation({ client, operation, group, languageId, execute, changes, blocked }) {
  if (recordSkippedOperation(blocked, group, operation)) {
    return null;
  }

  if (operation.action === 'create-overflow-slot') {
    if (group.sectionName === 'Footer CTA slots') {
      const created = await createLinkItem({
        client,
        parentItemId: group.targetItemId,
        languageId,
        source: operation.source,
        execute,
        changes,
        note: `Footer CTA overflow slot ${operation.slot}`,
      });

      return {
        kind: 'footer-top-level-link',
        createdId: created?.id || null,
      };
    }

    if (group.sectionName === 'Footer legal and utility links') {
      const utilityGroup = group.operations
        ?.filter((entry) => entry.action === 'update-existing-slot' && entry.target?.type === 'Link Group')
        ?.map((entry) => entry.target)
        ?.find((target) => /bottom|utilit/i.test(`${target?.name || ''} ${target?.title || ''}`));

      if (!utilityGroup?.id) {
        blocked.push({ type: 'unsupported-overflow', group: group.groupName, section: group.sectionName, slot: operation.slot });
        return null;
      }

      const created = await createLinkItem({
        client,
        parentItemId: utilityGroup.id,
        languageId,
        source: operation.source,
        execute,
        changes,
        note: `Footer legal/utilities overflow slot ${operation.slot}`,
      });

      return {
        kind: 'footer-utility-group-link',
        parentGroupId: utilityGroup.id,
        createdId: created?.id || null,
      };
    }

    if (group.sectionName === 'Footer rich text support blocks') {
      const created = await createRichTextItem({
        client,
        parentItemId: group.targetItemId,
        languageId,
        source: operation.source,
        execute,
        changes,
        note: 'Footer rich text support blocks',
        slot: operation.slot,
      });

      return {
        kind: 'footer-root-rich-text',
        createdId: created?.id || null,
      };
    }

    blocked.push({ type: 'unsupported-overflow', group: group.groupName, section: group.sectionName, slot: operation.slot });
    return null;
  }

  return executeGenericOperation({ client, operation, group, languageId, execute, changes, blocked });
}

async function executeOperationByScope({ scope, client, operation, group, languageId, execute, changes, blocked }) {
  if (scope === 'header') {
    return executeHeaderOperation({ client, operation, group, languageId, execute, changes, blocked });
  }

  if (scope === 'footer') {
    return executeFooterOperation({ client, operation, group, languageId, execute, changes, blocked });
  }

  return executeGenericOperation({ client, operation, group, languageId, execute, changes, blocked });
}

function cloneOperationWith(overrides, operation) {
  return {
    ...operation,
    ...overrides,
  };
}

function findHeaderNavSource(operations, matcher) {
  return operations
    .map((operation) => operation?.source)
    .find((source) => source && matcher(source)) || null;
}

function findHeaderNavSourceByTarget(operations, target) {
  const targetHref = target?.href;
  if (targetHref) {
    const urlMatch = findHeaderNavSource(operations, (source) => urlsMatch(source?.href, targetHref));
    if (urlMatch) {
      return urlMatch;
    }
  }

  const targetName = target?.name || '';
  if (/^Nav - Log in$/i.test(targetName)) {
    return findHeaderNavSource(operations, (source) => {
      const label = normaliseText(source?.label).toLowerCase();
      const href = toAbsoluteForexUrl(source?.href);
      return label === 'log in' || /account-login/i.test(href);
    });
  }

  if (/^Nav - Open an account$/i.test(targetName)) {
    return findHeaderNavSource(operations, (source) => {
      const label = normaliseText(source?.label).toLowerCase();
      const href = toAbsoluteForexUrl(source?.href);
      return label === 'open an account' || /new-trading-account|application\/new-trading-account/i.test(href);
    });
  }

  if (/^Nav - Search$/i.test(targetName)) {
    return findHeaderNavSource(operations, (source) => {
      const label = normaliseText(source?.label).toLowerCase();
      const href = toAbsoluteForexUrl(source?.href);
      return label === 'search' || /search-results/i.test(href);
    });
  }

  return null;
}

function normaliseHeaderOrderedLinkOperations(group) {
  const operations = Array.isArray(group?.operations) ? group.operations : [];
  return operations.map((operation) => {
    const targetName = operation?.target?.name || '';
    const matchedSource = findHeaderNavSourceByTarget(operations, operation?.target);

    if (operation?.action === 'create-overflow-slot') {
      return cloneOperationWith({ action: 'no-op', source: null }, operation);
    }

    if (matchedSource) {
      return cloneOperationWith({ source: matchedSource }, operation);
    }

    if (/^Nav - Upgrade to Pro$/i.test(targetName) || /^Nav - Open Pro account/i.test(targetName) || /^Nav - VIP [12]$/i.test(targetName)) {
      return cloneOperationWith({ action: 'no-op', source: null }, operation);
    }

    if (/^Umbrella - /i.test(targetName)) {
      return cloneOperationWith({ action: 'no-op', source: null }, operation);
    }

    return operation;
  });
}

function normaliseHeaderLogoOperations(group) {
  const operations = Array.isArray(group?.operations) ? group.operations : [];

  return operations.map((operation) => {
    return cloneOperationWith({ action: 'leave-unused-slot', source: null }, operation);
  });
}

function normalisePlanGroup(group) {
  if (!group || !Array.isArray(group.operations)) {
    return group;
  }

  if (group.sectionName === 'Header ordered link slots') {
    return {
      ...group,
      operations: normaliseHeaderOrderedLinkOperations(group),
    };
  }

  if (group.sectionName === 'Header logo groups' || group.sectionName === 'Header logos') {
    return {
      ...group,
      operations: normaliseHeaderLogoOperations(group),
    };
  }

  return group;
}

function getPlanGroupScope(group) {
  const groupName = normaliseText(group?.groupName).toLowerCase();
  const sectionName = normaliseText(group?.sectionName).toLowerCase();

  if (groupName.startsWith('footer') || sectionName.startsWith('footer')) {
    return 'footer';
  }

  if (
    groupName.startsWith('header')
    || groupName.startsWith('head-')
    || sectionName.startsWith('header')
    || sectionName.startsWith('umbrella')
    || sectionName.startsWith('megamenu')
    || sectionName.startsWith('nav -')
  ) {
    return 'header';
  }

  return 'other';
}

async function executeScopedGroups({ scope, groups, client, languageId, execute, changes, blocked, onCreatedResult }) {
  for (const rawGroup of groups) {
    const group = normalisePlanGroup(rawGroup);
    for (const operation of group.operations || []) {
      let createdResult = null;
      try {
        createdResult = await executeOperationByScope({
          scope,
          client,
          operation,
          group,
          languageId,
          execute,
          changes,
          blocked,
        });
      } catch (error) {
        blocked.push({
          type: 'execution-blocked',
          action: operation.action,
          group: group.groupName,
          section: group.sectionName || null,
          slot: operation.slot || null,
          status: getErrorStatus(error),
          reason: getErrorMessage(error) || 'Unknown error',
        });
      }

      if (createdResult && onCreatedResult) {
        onCreatedResult(createdResult);
      }
    }
  }
}

async function executeHeaderPlan({ plan, client, languageId, execute, changes, blocked }) {
  const headerGroups = (plan.groups || []).filter((group) => getPlanGroupScope(group) === 'header');
  const createdHeaderOverflowIds = [];

  const ensuredMegamenuTargetIds = new Set();
  for (const group of headerGroups) {
    if (!/^header-megamenu-nav-/i.test(normaliseText(group?.groupName))) {
      continue;
    }

    for (const operation of group.operations || []) {
      const targetItemId = operation?.target?.id;
      if (!targetItemId || ensuredMegamenuTargetIds.has(targetItemId)) {
        continue;
      }

      ensuredMegamenuTargetIds.add(targetItemId);
      await ensureRootVariant({
        client,
        itemId: targetItemId,
        languageId,
        execute,
        changes,
        label: normaliseText(group?.sectionName || group?.groupName || 'Header megamenu'),
      });
    }
  }

  await executeScopedGroups({
    scope: 'header',
    groups: headerGroups,
    client,
    languageId,
    execute,
    changes,
    blocked,
    onCreatedResult: (createdResult) => {
      if (createdResult?.kind === 'header-top-level-link' && createdResult.createdId) {
        createdHeaderOverflowIds.push(createdResult.createdId);
      }
    },
  });

  if (createdHeaderOverflowIds.length === 0) {
    return;
  }

  try {
    await insertOverflowHeaderLinks({
      client,
      headerItemId: plan.targets?.header?.itemId,
      languageId,
      createdIds: createdHeaderOverflowIds,
      execute,
      changes,
    });
  } catch (error) {
    blocked.push({
      type: 'execution-blocked',
      action: 'insert-header-overflow-links',
      group: 'header',
      section: 'Header ordered link slots',
      slot: null,
      status: getErrorStatus(error),
      reason: getErrorMessage(error) || 'Unknown error',
    });
  }
}

async function executeFooterPlan({ plan, client, languageId, execute, changes, blocked }) {
  const footerGroups = (plan.groups || []).filter((group) => getPlanGroupScope(group) === 'footer');
  const createdFooterTopLevelLinkIds = [];
  const createdFooterUtilityLinkIdsByParent = new Map();
  const createdFooterRichTextIds = [];

  await executeScopedGroups({
    scope: 'footer',
    groups: footerGroups,
    client,
    languageId,
    execute,
    changes,
    blocked,
    onCreatedResult: (createdResult) => {
      if (createdResult?.kind === 'footer-top-level-link' && createdResult.createdId) {
        createdFooterTopLevelLinkIds.push(createdResult.createdId);
      }

      if (createdResult?.kind === 'footer-utility-group-link' && createdResult.createdId) {
        const existing = createdFooterUtilityLinkIdsByParent.get(createdResult.parentGroupId) || [];
        existing.push(createdResult.createdId);
        createdFooterUtilityLinkIdsByParent.set(createdResult.parentGroupId, existing);
      }

      if (createdResult?.kind === 'footer-root-rich-text' && createdResult.createdId) {
        createdFooterRichTextIds.push(createdResult.createdId);
      }
    },
  });

  if (createdFooterTopLevelLinkIds.length > 0) {
    try {
      await insertOverflowTopLevelLinks({
        client,
        rootItemId: plan.targets?.footer?.itemId,
        languageId,
        createdIds: createdFooterTopLevelLinkIds,
        execute,
        changes,
        note: 'Footer CTA slots',
      });
    } catch (error) {
      blocked.push({
        type: 'execution-blocked',
        action: 'insert-footer-top-level-link-refs',
        group: 'footer',
        section: 'Footer CTA slots',
        slot: null,
        status: getErrorStatus(error),
        reason: getErrorMessage(error) || 'Unknown error',
      });
    }
  }

  for (const [parentGroupId, createdIds] of createdFooterUtilityLinkIdsByParent.entries()) {
    try {
      await insertOverflowLinkGroupLinks({
        client,
        groupItemId: parentGroupId,
        languageId,
        createdIds,
        execute,
        changes,
        note: 'Footer legal and utility links',
      });
    } catch (error) {
      blocked.push({
        type: 'execution-blocked',
        action: 'insert-footer-utility-link-refs',
        group: 'footer',
        section: 'Footer legal and utility links',
        slot: null,
        status: getErrorStatus(error),
        reason: getErrorMessage(error) || 'Unknown error',
      });
    }
  }

  if (createdFooterRichTextIds.length > 0) {
    try {
      await insertOverflowRootRichTexts({
        client,
        rootItemId: plan.targets?.footer?.itemId,
        languageId,
        createdIds: createdFooterRichTextIds,
        execute,
        changes,
        note: 'Footer rich text support blocks',
      });
    } catch (error) {
      blocked.push({
        type: 'execution-blocked',
        action: 'insert-footer-rich-text-refs',
        group: 'footer',
        section: 'Footer rich text support blocks',
        slot: null,
        status: getErrorStatus(error),
        reason: getErrorMessage(error) || 'Unknown error',
      });
    }
  }
}

async function executeOtherPlanGroups({ plan, client, languageId, execute, changes, blocked }) {
  const otherGroups = (plan.groups || []).filter((group) => getPlanGroupScope(group) === 'other');
  await executeScopedGroups({
    scope: 'other',
    groups: otherGroups,
    client,
    languageId,
    execute,
    changes,
    blocked,
  });
}

async function ensureRootVariant({ client, itemId, languageId, execute, changes, label }) {
  if (!itemId || !languageId || !defaultLanguageId || defaultLanguageId === languageId) {
    return;
  }

  const existing = await client.getLanguageVariant(itemId, languageId);
  if (existing.exists) {
    return;
  }

  changes.push({
    type: 'ensure-root-variant',
    itemId,
    languageId,
    sourceLanguageId: defaultLanguageId,
    note: `${label} root variant created from master`,
  });

  if (!execute) {
    return;
  }

  await client.ensureVariantFromLanguage({
    itemId,
    languageId,
    sourceLanguageId: defaultLanguageId,
  });
}

async function ensureExistingChildVariant({ client, itemId, languageId, execute, changes, note }) {
  if (!itemId || !languageId || !defaultLanguageId || defaultLanguageId === languageId) {
    return;
  }

  const existing = await client.getLanguageVariant(itemId, languageId);
  if (existing.exists) {
    return;
  }

  changes.push({
    type: 'ensure-root-variant',
    itemId,
    languageId,
    sourceLanguageId: defaultLanguageId,
    note: `${note} variant created from master`,
  });

  if (!execute) {
    return;
  }

  await client.ensureVariantFromLanguage({
    itemId,
    languageId,
    sourceLanguageId: defaultLanguageId,
  });
}

async function main() {
  debugTrace = [];
  const args = parseArgs(process.argv.slice(2));
  const siteRoot = resolve(ensureArg(args['site-root'], 'site-root'));
  const localeCode = ensureArg(args.locale, 'locale');
  const planPath = resolve(
    args['plan-file'] ||
      join(siteRoot, buildLocaleRelativePath(localeCode, 'import-tests', 'global-elements-about-us-plan.json'))
  );
  const execute = Boolean(args.execute);
  const scope = normaliseScope(args.scope);
  setKnownLocalePrefixes(loadSiteManifest(siteRoot));

  if (!process.env.KONTENT_ENVIRONMENT_ID || !process.env.KONTENT_API_KEY) {
    throw new Error('KONTENT_ENVIRONMENT_ID and KONTENT_API_KEY must be set in the environment.');
  }

  if (!existsSync(planPath)) {
    throw new Error(`Plan file not found: ${planPath}`);
  }

  const system = loadSystem(siteRoot);
  const localeInfo = system.system.siteLocaleMap?.[localeCode] || null;
  if (localeInfo?.requiresNewLocale) {
    throw new Error(
      `Locale ${localeCode} maps to Kontent locale ${localeInfo.kontentLocaleCode}, which is marked as requiring a new locale before import.`
    );
  }

  const kontentLocaleCode = localeInfo?.kontentLocaleCode || localeCode;
  const languageId = localeInfo?.languageId || system.system.languages[kontentLocaleCode] || system.system.languages[localeCode];
  defaultLanguageId = system.system.defaultLanguageId || '00000000-0000-0000-0000-000000000000';
  if (!languageId) {
    throw new Error(`Locale ${localeCode} is not defined in kontent-ai-system.json`);
  }

  const plan = loadPlan(planPath);
  const client = createKontentImportClient({
    siteDir: siteRoot,
    environmentId: process.env.KONTENT_ENVIRONMENT_ID,
    apiKey: process.env.KONTENT_API_KEY,
  });

  const changes = [];
  const blocked = [];

  if (scope === 'all' || scope === 'header') {
    await ensureRootVariant({
      client,
      itemId: plan.targets?.header?.itemId,
      languageId,
      execute,
      changes,
      label: 'Header',
    });
  }

  if (scope === 'all' || scope === 'footer') {
    await ensureRootVariant({
      client,
      itemId: plan.targets?.footer?.itemId,
      languageId,
      execute,
      changes,
      label: 'Footer',
    });
  }

  if (scope === 'all' || scope === 'header') {
    await executeHeaderPlan({ plan, client, languageId, execute, changes, blocked });
  }

  if (scope === 'all' || scope === 'footer') {
    await executeFooterPlan({ plan, client, languageId, execute, changes, blocked });
  }

  if (scope === 'all' || scope === 'other') {
    await executeOtherPlanGroups({ plan, client, languageId, execute, changes, blocked });
  }

  const log = {
    generatedAt: new Date().toISOString(),
    mode: execute ? 'execute' : 'dry-run',
    scope,
    environmentId: process.env.KONTENT_ENVIRONMENT_ID,
    locale: localeCode,
    languageId,
    defaultLanguageId,
    planFile: planPath,
    changes,
    blocked,
  };

  const traceLog = {
    generatedAt: log.generatedAt,
    mode: log.mode,
    scope: log.scope,
    locale: log.locale,
    planFile: log.planFile,
    trace: debugTrace,
  };

  const outputDir = dirname(planPath);
  if (!existsSync(outputDir)) {
    mkdirSync(outputDir, { recursive: true });
  }
  const scopeSuffix = scope === 'all' ? '' : `-${scope}`;
  const outputPath = join(outputDir, `global-elements-about-us${scopeSuffix}-${execute ? 'execution' : 'dry-run'}.json`);
  const tracePath = join(outputDir, `global-elements-about-us${scopeSuffix}-${execute ? 'execution' : 'dry-run'}-trace.json`);
  writeFileSync(outputPath, JSON.stringify(log, null, 2), 'utf8');
  writeFileSync(tracePath, JSON.stringify(traceLog, null, 2), 'utf8');

  console.log(`Global elements import ${execute ? 'execution' : 'dry-run'} written to ${outputPath}`);
  console.log(`changes=${changes.length} blocked=${blocked.length}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});