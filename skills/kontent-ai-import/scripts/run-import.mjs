#!/usr/bin/env node
/**
 * run-import.mjs
 *
 * Builds per-page import plans from HTML selectors defined in
 * kontent-ai-analyzer-rules.json. The script can operate over an explicit file
 * list or every HTML file in a locale. By default it is plan-only and writes no
 * data to Kontent.ai.
 *
 * When credentials are available, the planner resolves existing items,
 * deterministically plans create-item / create-variant / update-variant-elements
 * operations, and records rollback-friendly change logs.
 */

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'fs';
import { createRequire } from 'module';
import { dirname, join, relative, resolve } from 'path';
import {
  buildComponentSignature,
  buildDeterministicName,
  getSignatureHeadingText,
} from './import-signature.mjs';
import { createKontentImportClient } from './import-kontent-client.mjs';

const MASTER_LANGUAGE_ID = '00000000-0000-0000-0000-000000000000';

function findPackageRoot(startDir) {
  let currentDir = resolve(startDir);

  while (true) {
    const packageJsonPath = join(currentDir, 'package.json');
    if (existsSync(packageJsonPath)) {
      return currentDir;
    }

    const parentDir = dirname(currentDir);
    if (parentDir === currentDir) {
      return process.cwd();
    }

    currentDir = parentDir;
  }
}

let parse;
let dotenvConfig;
function loadDependencies(searchDir) {
  const packageRoot = findPackageRoot(searchDir);
  const workspaceRequire = createRequire(join(packageRoot, 'package.json'));

  try {
    ({ parse } = workspaceRequire('node-html-parser'));
    ({ config: dotenvConfig } = workspaceRequire('dotenv'));
  } catch {
    console.error('Missing dependency: run `npm install` in the workspace root.');
    process.exit(1);
  }
}

function printUsage() {
  console.error([
    'Usage: node run-import.mjs [options]',
    '',
    'Required options:',
    '  --html-base-dir <dir>       Root HTML directory',
    '  --analyzer-rules <path>     Path to kontent-ai-analyzer-rules.json',
    '  --page-nodes <path>         Path to kontent-ai-page-nodes.json',
    '  --locale <code>             Local locale code, e.g. ie',
    '  --cms-path-prefix <prefix>  Prefix used in page-nodes.json keys, e.g. master',
    '  --cms-lang-id <uuid>        Kontent.ai language UUID (optional when site locale map exists)',
    '  --output-dir <dir>          Output directory for import plans',
    '',
    'Input selection (choose one or more):',
    '  --file <path>               Single HTML file; may be repeated',
    '  --files <a,b,c>             Comma-separated HTML files',
    '  --files-from <path>         Text or JSON file listing HTML files',
    '  --all-files                 Process every HTML file under --html-base-dir',
    '',
    'Execution controls:',
    '  --execute                   Apply deterministic create/update/link operations',
    '  --allow-updates             Required with --execute; acknowledges live updates',
    '  --limit <n>                 Limit number of files processed',
    '',
    'Compatibility:',
    '  node run-import.mjs <htmlFile> <htmlBaseDir> <analyzerRulesPath> <pageNodesPath> <localLangCode> <cmsPathPrefix> <cmsLangId> <outputDir>',
    '',
    'Notes:',
    '  - Default mode is plan-only. Nothing is written to Kontent.ai unless --execute is passed.',
    '  - Planned operations include deterministic item creation, variant upserts, and page-node linking.',
    '  - Each run writes an import change log. Executed runs include applied operations for rollback.',
    '  - Env vars are auto-loaded from <site>/.env when present:',
    '      KONTENT_API_KEY',
    '      KONTENT_ENVIRONMENT_ID',
  ].join('\n'));
}

function parseArgs(argv) {
  if (argv.length >= 8 && !argv[0].startsWith('--')) {
    return {
      htmlBaseDir: argv[1],
      analyzerRulesPath: argv[2],
      pageNodesPath: argv[3],
      localLangCode: argv[4],
      cmsPathPrefix: argv[5],
      cmsLangId: argv[6],
      outputDir: argv[7],
      files: [argv[0]],
      execute: false,
      allowUpdates: false,
      limit: null,
      legacyMode: true,
    };
  }

  const options = {
    files: [],
    filesFrom: null,
    allFiles: false,
    execute: false,
    allowUpdates: false,
    limit: null,
    legacyMode: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    switch (arg) {
      case '--html-base-dir':
        options.htmlBaseDir = argv[++index];
        break;
      case '--analyzer-rules':
        options.analyzerRulesPath = argv[++index];
        break;
      case '--page-nodes':
        options.pageNodesPath = argv[++index];
        break;
      case '--locale':
        options.localLangCode = argv[++index];
        break;
      case '--cms-path-prefix':
        options.cmsPathPrefix = argv[++index];
        break;
      case '--cms-lang-id':
        options.cmsLangId = argv[++index];
        break;
      case '--output-dir':
        options.outputDir = argv[++index];
        break;
      case '--file':
        options.files.push(argv[++index]);
        break;
      case '--files':
        options.files.push(...String(argv[++index] || '')
          .split(',')
          .map((value) => value.trim())
          .filter(Boolean));
        break;
      case '--files-from':
        options.filesFrom = argv[++index];
        break;
      case '--all-files':
        options.allFiles = true;
        break;
      case '--execute':
        options.execute = true;
        break;
      case '--allow-updates':
        options.allowUpdates = true;
        break;
      case '--limit':
        options.limit = Number(argv[++index]);
        break;
      case '--help':
      case '-h':
        options.help = true;
        break;
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return options;
}

function assertOptions(options) {
  if (options.help) {
    printUsage();
    process.exit(0);
  }

  const required = [
    'htmlBaseDir',
    'analyzerRulesPath',
    'pageNodesPath',
    'localLangCode',
    'cmsPathPrefix',
    'outputDir',
  ];

  for (const field of required) {
    if (options[field] === undefined || options[field] === null) {
      throw new Error(`Missing required option: ${field}`);
    }
  }

  if (!options.allFiles && options.files.length === 0 && !options.filesFrom) {
    throw new Error('Provide --file, --files, --files-from, or --all-files.');
  }

  if (options.execute && !options.allowUpdates) {
    throw new Error('Live execution requires --allow-updates.');
  }

  if (options.limit !== null && (!Number.isInteger(options.limit) || options.limit < 1)) {
    throw new Error('--limit must be a positive integer.');
  }
}

function loadSystemConfig(siteDir) {
  const systemPath = join(siteDir, 'kontent-ai-system.json');
  if (!existsSync(systemPath)) {
    return null;
  }

  return JSON.parse(readFileSync(systemPath, 'utf8'));
}

function resolveCmsLocaleConfig({ systemConfig, localLangCode, cmsLangId }) {
  const siteLocaleCode = String(localLangCode || '').trim();
  const languages = systemConfig?.system?.languages || {};
  const siteLocaleMap = systemConfig?.system?.siteLocaleMap || {};
  const mapped = siteLocaleMap[siteLocaleCode] || null;
  const cmsLocaleCode = mapped?.kontentLocaleCode || siteLocaleCode;
  const resolvedCmsLangId = cmsLangId || mapped?.languageId || languages[cmsLocaleCode] || languages[siteLocaleCode] || null;

  if (mapped?.requiresNewLocale && !resolvedCmsLangId) {
    throw new Error(
      `Locale ${siteLocaleCode} maps to Kontent locale ${cmsLocaleCode}, which is marked as requiring a new locale before import.`
    );
  }

  if (!resolvedCmsLangId) {
    throw new Error(
      `Unable to resolve Kontent language for locale ${siteLocaleCode}. Provide --cms-lang-id or add a siteLocaleMap entry in kontent-ai-system.json.`
    );
  }

  return {
    cmsLangId: resolvedCmsLangId,
    cmsLocaleCode,
    requiresNewLocale: Boolean(mapped?.requiresNewLocale),
  };
}

function walkHtmlFiles(dirPath) {
  const files = [];
  for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
    const fullPath = join(dirPath, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkHtmlFiles(fullPath));
      continue;
    }
    if (entry.isFile() && fullPath.toLowerCase().endsWith('.html')) {
      files.push(fullPath);
    }
  }
  return files;
}

function readFilesFromManifest(filePath) {
  const content = readFileSync(filePath, 'utf8').trim();
  if (!content) return [];
  if (filePath.toLowerCase().endsWith('.json')) {
    const parsed = JSON.parse(content);
    if (!Array.isArray(parsed)) {
      throw new Error(`Expected JSON array in ${filePath}`);
    }
    return parsed.map((value) => String(value)).filter(Boolean);
  }
  return content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
}

function resolveHtmlFiles(options) {
  const collected = new Set();

  if (options.allFiles) {
    for (const filePath of walkHtmlFiles(resolve(options.htmlBaseDir))) {
      collected.add(resolve(filePath));
    }
  }

  for (const filePath of options.files) {
    collected.add(resolve(filePath));
  }

  if (options.filesFrom) {
    for (const filePath of readFilesFromManifest(resolve(options.filesFrom))) {
      collected.add(resolve(filePath));
    }
  }

  const resolved = [...collected]
    .filter((filePath) => filePath.toLowerCase().endsWith('.html'))
    .filter((filePath) => existsSync(filePath) && statSync(filePath).isFile())
    .sort((left, right) => left.localeCompare(right));

  return options.limit ? resolved.slice(0, options.limit) : resolved;
}

function deriveUrlPath(filePath, baseDir, localLang) {
  let rel = relative(baseDir, filePath).replace(/\\/g, '/');
  rel = rel.replace(/\.html$/, '');
  rel = rel.replace(/\/index$/, '').replace(/^index$/, '');
  if (!rel.startsWith('/')) rel = `/${rel}`;
  const prefix = `/${localLang}`;
  if (rel.startsWith(`${prefix}/`)) rel = rel.slice(prefix.length);
  else if (rel === prefix) rel = '/';
  return rel || '/';
}

function buildSourceLocaleUrlPath(urlPath, localLangCode) {
  if (!localLangCode) {
    return urlPath || '/';
  }

  const safeUrlPath = urlPath || '/';
  return safeUrlPath === '/'
    ? `/${localLangCode}/`
    : `/${localLangCode}${safeUrlPath}`;
}

function buildKontentUrlPath(urlPath, cmsPathPrefix) {
  let prefix = String(cmsPathPrefix || '').trim();
  if (!prefix || prefix === '/') {
    prefix = '';
  } else if (!prefix.startsWith('/')) {
    prefix = `/${prefix}`;
  }

  const safeUrlPath = urlPath || '/';
  if (safeUrlPath === '/') {
    return prefix ? `${prefix}/` : '/';
  }

  return `${prefix}${safeUrlPath}`;
}

function findPageNode(path, nodes, cmsPrefix) {
  let prefix = (cmsPrefix === '/' || cmsPrefix === '') ? '' : cmsPrefix;
  if (prefix && !prefix.startsWith('/')) prefix = `/${prefix}`;

  const permutations = [
    `${prefix}${path}`,
    `${prefix}${path === '/' ? '' : path}/`,
    path,
    `${path === '/' ? '' : path}/`,
  ].filter((value, index, all) => all.indexOf(value) === index);

  for (const candidatePath of permutations) {
    if (nodes[candidatePath]) {
      return { nodeId: nodes[candidatePath].id, matchedPath: candidatePath };
    }
  }

  return null;
}

function normalizeValue(value) {
  return String(value || '')
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normaliseComparable(value) {
  return String(value || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function stringifyCmsValue(raw) {
  if (raw === null || raw === undefined) return null;
  if (Array.isArray(raw)) return raw.length ? JSON.stringify(raw) : null;
  if (typeof raw === 'object') return JSON.stringify(raw);
  return String(raw);
}

function buildChangeLogFileName(timestamp) {
  return `import-change-log-${timestamp.replace(/[:.]/g, '-')}.json`;
}

function classify(extracted, cms) {
  const hasExtracted = extracted !== null && extracted !== '';
  const hasCms = cms !== null && cms !== undefined && cms !== '' && cms !== 'null';

  if (hasCms && hasExtracted) {
    return normalizeValue(extracted) === normalizeValue(cms) ? 'populated' : 'drift';
  }
  if (hasCms) return 'populated';
  if (hasExtracted) return 'missing';
  return 'no-html';
}

function extractField(componentEl, root, urlPath, fieldRule) {
  if (fieldRule.value !== undefined) {
    return { value: String(fieldRule.value), source: 'static' };
  }

  if (fieldRule.source === 'pageCanonicalUrl') {
    return { value: urlPath, source: 'url' };
  }

  if (!fieldRule.selector) {
    return { value: null, source: 'none' };
  }

  for (const scope of [componentEl, root]) {
    const found = scope.querySelector(fieldRule.selector);
    if (!found) continue;

    let value;
    switch (fieldRule.extract) {
      case 'text':
        value = found.textContent?.trim() || null;
        break;
      case 'html':
        value = found.innerHTML?.trim() || null;
        break;
      case 'attribute':
        value = found.getAttribute(fieldRule.attribute) || null;
        break;
      default:
        value = found.textContent?.trim() || null;
        break;
    }

    if (value) {
      return { value, source: scope === componentEl ? 'component' : 'page' };
    }
  }

  return { value: null, source: 'none' };
}

function collectMappedComponents(root, componentMappings, ignoreComponents) {
  const foundComponents = [];
  for (const element of root.querySelectorAll('[class]')) {
    const tokens = (element.getAttribute('class') || '').split(/\s+/).filter(Boolean);
    const componentName = tokens[1];
    if (tokens[0] !== 'component' || !componentName || ignoreComponents.has(componentName)) {
      continue;
    }
    if (!componentMappings[componentName]) continue;
    foundComponents.push({ element, componentName });
  }
  return foundComponents;
}

function toKontentElementValue(fieldRule, extractedValue, targetElementType = null) {
  if (extractedValue === null || extractedValue === undefined || extractedValue === '') {
    return null;
  }

  if (fieldRule.extract === 'html' || targetElementType === 'rich_text') {
    if (fieldRule.extract !== 'html') {
      return toRichTextHtml(extractedValue);
    }
    return sanitiseRichTextHtml(extractedValue);
  }

  return String(extractedValue);
}

function isImageUrlField(fieldName, fieldRule, targetElement = null) {
  const combined = [
    fieldName,
    fieldRule?.type,
    fieldRule?.kontentField?.name,
    targetElement?.name,
    targetElement?.codename,
  ].filter(Boolean).join(' ');

  return /image[_\s-]*url/i.test(combined) || String(fieldRule?.type || '').toLowerCase() === 'image_url';
}

function normaliseImageUrlPath(value, localLangCode) {
  const rawValue = String(value || '').trim();
  if (!rawValue) {
    return null;
  }

  let relativePath = rawValue;
  try {
    if (/^https?:\/\//i.test(rawValue)) {
      const parsed = new URL(rawValue);
      relativePath = `${parsed.pathname || ''}${parsed.search || ''}`;
    }
  } catch {
    relativePath = rawValue;
  }

  if (!relativePath.startsWith('/')) {
    relativePath = `/${relativePath.replace(/^\/+/, '')}`;
  }

  const localePrefix = localLangCode ? `/${localLangCode.toLowerCase()}` : null;
  if (localePrefix) {
    const lowerPath = relativePath.toLowerCase();
    if (lowerPath === localePrefix) {
      relativePath = '/';
    } else if (lowerPath.startsWith(`${localePrefix}/`)) {
      relativePath = relativePath.slice(localePrefix.length) || '/';
    }
  }

  return relativePath;
}

function buildImageUrlAssignment({ pageNodeId, sitecoreUrl, kontentAiUrl, componentName, itemId, itemCodename, objectType, fieldName, languageId, imageUrl }) {
  return {
    pageId: pageNodeId || null,
    sitecoreUrl: sitecoreUrl || null,
    kontentAiUrl: kontentAiUrl || null,
    sitecoreComponent: componentName || null,
    objectId: itemId || null,
    objectCodename: itemCodename || null,
    objectType: objectType || null,
    fieldName: fieldName || null,
    languageId: languageId || null,
    imageUrl: imageUrl || null,
  };
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function toRichTextHtml(value) {
  const text = String(value || '').trim();
  if (!text) {
    return null;
  }

  const paragraphs = text
    .split(/\r?\n\s*\r?\n/)
    .map((part) => part.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map((part) => `<p>${escapeHtml(part)}</p>`)
    .join('');

  return paragraphs || null;
}

function buildParagraphsFromText(text) {
  return String(text || '')
    .split(/\r?\n\s*\r?\n/)
    .map((part) => part.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map((part) => `<p>${escapeHtml(part)}</p>`);
}

function normaliseRichTextBlocks(nodes, blocks) {
  for (const node of nodes || []) {
    if (!node) {
      continue;
    }

    if (node.nodeType === 3) {
      blocks.push(...buildParagraphsFromText(node.rawText || node.text || ''));
      continue;
    }

    const tagName = String(node.rawTagName || node.tagName || '').toLowerCase();
    if (!tagName) {
      continue;
    }

    const textContent = String(node.textContent || '')
      .replace(/\u00a0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!textContent) {
      continue;
    }

    if (/^h[1-6]$/.test(tagName)) {
      blocks.push(`<${tagName}>${escapeHtml(textContent)}</${tagName}>`);
      continue;
    }

    if (tagName === 'p' || tagName === 'blockquote') {
      blocks.push(`<p>${escapeHtml(textContent)}</p>`);
      continue;
    }

    if (tagName === 'ul' || tagName === 'ol') {
      for (const child of node.childNodes || []) {
        if (String(child.rawTagName || child.tagName || '').toLowerCase() !== 'li') {
          continue;
        }
        const itemText = String(child.textContent || '')
          .replace(/\u00a0/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (itemText) {
          blocks.push(`<p>${escapeHtml(itemText)}</p>`);
        }
      }
      continue;
    }

    normaliseRichTextBlocks(node.childNodes || [], blocks);
  }
}

function normaliseRichTextHtml(value) {
  if (!parse) {
    return String(value || '').trim() || null;
  }

  const root = parse(`<div>${String(value || '')}</div>`);
  const container = root.querySelector('div') || root;
  const blocks = [];
  normaliseRichTextBlocks(container.childNodes || [], blocks);
  return blocks.join('') || null;
}

function sanitiseRichTextHtml(value) {
  const html = String(value || '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, '')
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '')
    .replace(/<form\b[^>]*>[\s\S]*?<\/form>/gi, '')
    .replace(/<!--([\s\S]*?)-->/g, '')
    .trim();

  if (html && !/<[a-z][\s\S]*>/i.test(html)) {
    return toRichTextHtml(html);
  }

  const normalisedHtml = normaliseRichTextHtml(html);
  const textOnly = String(normalisedHtml || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return normalisedHtml && textOnly ? normalisedHtml : null;
}

function buildReference(item) {
  if (!item) return null;
  if (item.id) return { id: item.id, codename: item.codename || null };
  if (item.codename) return { codename: item.codename };
  return null;
}

function mergeReferenceValues(existingRefs, newRefs) {
  const merged = [];
  const seen = new Set();
  for (const ref of [...(existingRefs || []), ...(newRefs || [])]) {
    const key = ref?.id ? `id:${ref.id}` : ref?.codename ? `codename:${ref.codename}` : null;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(ref.id ? { id: ref.id } : { codename: ref.codename });
  }
  return merged;
}

function chooseMutationMode(onMatch, fieldStatus) {
  if (fieldStatus === 'populated' || fieldStatus === 'no-html') {
    return null;
  }
  if (fieldStatus === 'missing') {
    return 'set';
  }
  if (fieldStatus === 'drift' && onMatch === 'update') {
    return 'set';
  }
  return null;
}

function serialiseElementsForKontent(elements, runtimeItemIds = new Map()) {
  return elements.map((element) => ({
    element: { id: element.elementId },
    value: element.valueType === 'linkedItems'
      ? (element.value || []).map((ref) => {
        if (ref.id) {
          return { id: ref.id };
        }

        const runtimeItemId = ref.codename ? runtimeItemIds.get(ref.codename) : null;
        if (runtimeItemId) {
          return { id: runtimeItemId };
        }

        return { codename: ref.codename };
      })
      : element.value,
  }));
}

function getErrorStatus(error) {
  return error?.response?.status || error?.request?.res?.statusCode || error?.statusCode || error?.status || null;
}

function getErrorMessage(error) {
  return String(error?.response?.data?.message || error?.message || '').trim();
}

function isPublishedVariantUpdateError(error) {
  return getErrorStatus(error) === 400
    && /variant is published and cannot be updated/i.test(getErrorMessage(error));
}

function isPermissionDeniedError(error) {
  return getErrorStatus(error) === 403
    || error?.response?.data?.error_code === 16
    || /sufficient permissions/i.test(getErrorMessage(error))
    || /do not have permission/i.test(getErrorMessage(error));
}

function shouldBlockVariantExecution(error) {
  const message = getErrorMessage(error);
  return isPublishedVariantUpdateError(error)
    || isPermissionDeniedError(error)
    || /create a new version/i.test(message)
    || /variant is published/i.test(message);
}

function buildExecutionBlockedOperation(operation, itemId) {
  return {
    type: 'permission-required',
    componentName: operation.componentName,
    fieldName: operation.elements.map((element) => element.fieldName || element.elementId).join(', '),
    fieldId: null,
    reason: 'Target variant is published and current credentials cannot create a new version for update.',
    target: {
      itemId,
      itemCodename: operation.target.itemCodename || null,
      languageId: operation.target.languageId,
    },
  };
}

function resolveComponentRule(mappingName, rule, componentMappings) {
  if (!rule) return null;
  if (!rule.ref) {
    return {
      mappingName,
      ...rule,
    };
  }

  const baseRule = componentMappings[rule.ref];
  if (!baseRule) {
    return null;
  }

  return {
    ...baseRule,
    ...rule,
    mappingName: rule.ref,
    fields: rule.fields || baseRule.fields,
    children: rule.children || baseRule.children,
    kontentType: rule.kontentType || baseRule.kontentType,
    pageNodeField: rule.pageNodeField || baseRule.pageNodeField,
  };
}

function getFieldRole(fieldName, fieldRule) {
  if (fieldRule.source === 'pageCanonicalUrl' || /sitecore url where/i.test(fieldName)) {
    return 'pageUrl';
  }
  if (/sitecore component type/i.test(fieldName)) {
    return 'componentType';
  }
  if (/^title$/i.test(fieldName) || /heading/i.test(fieldName)) {
    return 'title';
  }
  return 'content';
}

function extractFieldSet(instanceRoot, pageRoot, urlPath, fields) {
  const result = {};
  for (const [fieldName, fieldRule] of Object.entries(fields || {})) {
    const { value: extractedValue, source: extractSource } = extractField(instanceRoot, pageRoot, urlPath, fieldRule);
    result[fieldName] = {
      fieldId: fieldRule.kontentField?.id || null,
      fieldRule,
      extractedValue,
      extractSource,
      cmsValue: null,
      status: extractedValue ? 'extractable' : 'no-html',
      role: getFieldRole(fieldName, fieldRule),
    };
  }
  return result;
}

function createEntityDescriptor({ componentName, mapping, instanceRoot, pageRoot, urlPath, instanceIndex, childParentFieldId }) {
  const headingText = getSignatureHeadingText(instanceRoot, mapping.signatureHeadingSelector);
  const signature = buildComponentSignature({
    componentName,
    headingText,
    collisionMode: mapping.onSignatureCollision,
    instanceIndex,
  });
  return {
    componentName,
    mappingName: mapping.mappingName || componentName,
    kontentType: mapping.kontentType?.name || '(unknown)',
    kontentTypeId: mapping.kontentType?.id || null,
    pageNodeFieldId: mapping.pageNodeField?.id || null,
    onMatch: mapping.onMatch || 'merge',
    onMissing: mapping.onMissing || 'create',
    partialNote: mapping._status || null,
    codename: signature.codename,
    signatureSeed: signature.seed,
    signatureHeading: headingText,
    itemName: buildDeterministicName({ componentName, headingText, urlPath }),
    childParentFieldId,
    fields: extractFieldSet(instanceRoot, pageRoot, urlPath, mapping.fields || {}),
    children: [],
  };
}

function buildEntityTreesForRule({ componentName, mapping, hostElement, pageRoot, urlPath, discovery }) {
  const instanceRoots = mapping.iterateSelector
    ? hostElement.querySelectorAll(mapping.iterateSelector)
    : [hostElement];
  const limit = mapping.allowMultiple === false ? Math.min(instanceRoots.length, 1) : instanceRoots.length;
  const entities = [];

  for (let index = 0; index < limit; index += 1) {
    const instanceRoot = instanceRoots[index];
    const entity = createEntityDescriptor({
      componentName,
      mapping,
      instanceRoot,
      pageRoot,
      urlPath,
      instanceIndex: index + 1,
      childParentFieldId: discovery.childParentFieldId,
    });

    const collisionKey = `${entity.kontentTypeId || entity.kontentType}:${entity.codename}`;
    const priorCount = discovery.pageEntityKeys.get(collisionKey) || 0;
    discovery.pageEntityKeys.set(collisionKey, priorCount + 1);
    if (priorCount > 0 && mapping.onSignatureCollision === 'warn-and-skip') {
      discovery.blocked.push({
        type: 'signature-collision',
        componentName,
        fieldName: null,
        fieldId: null,
        reason: `Deterministic codename ${entity.codename} collided on this page and rule policy is warn-and-skip.`,
      });
      continue;
    }

    for (const [childName, childRuleRaw] of Object.entries(mapping.children || {})) {
      const childRule = resolveComponentRule(childName, childRuleRaw, discovery.componentMappings);
      if (!childRule || !childRule.selector) {
        continue;
      }
      for (const childHost of instanceRoot.querySelectorAll(childRule.selector)) {
        const childEntities = buildEntityTreesForRule({
          componentName: childRule.mappingName || childName,
          mapping: childRule,
          hostElement: childHost,
          pageRoot,
          urlPath,
          discovery: {
            ...discovery,
            childParentFieldId: childRule.parentField?.id || null,
          },
        });
        entity.children.push(...childEntities);
      }
    }

    entities.push(entity);
  }

  return entities;
}

function summariseFieldMutation({ entity, fieldName, field, variantElement, nextValue, action }) {
  return {
    elementId: field.fieldId,
    fieldName,
    componentName: entity.componentName,
    itemCodename: entity.codename,
    previousValue: variantElement?.raw ?? null,
    previousStringValue: variantElement?.stringValue ?? null,
    value: nextValue,
    action,
    status: field.status,
  };
}

function buildCreateItemOperation(entity, pageCollectionId, source) {
  return {
    type: 'create-item',
    componentName: entity.componentName,
    target: {
      itemId: null,
      itemCodename: entity.codename,
      typeId: entity.kontentTypeId,
      collectionId: null,
    },
    data: {
      name: entity.itemName,
      codename: entity.codename,
      typeId: entity.kontentTypeId,
      collectionId: null,
    },
    source,
    rollbackAction: {
      type: 'delete-item',
      target: {
        itemId: null,
        itemCodename: entity.codename,
      },
    },
  };
}

function buildVariantOperation({ componentName, itemId, itemCodename, languageId, elements, source, createVariant, typeName = null }) {
  return {
    type: createVariant ? 'create-variant' : 'update-variant-elements',
    componentName,
    target: {
      itemId: itemId || null,
      itemCodename,
      languageId,
      typeName,
    },
    source,
    elements,
    rollbackAction: createVariant
      ? {
          type: 'delete-variant',
          target: {
            itemId: itemId || null,
            itemCodename,
            languageId,
          },
        }
      : {
          type: 'restore-variant-elements',
          target: {
            itemId: itemId || null,
            itemCodename,
            languageId,
          },
          elements: elements.map((element) => ({
            elementId: element.elementId,
            value: element.beforeValue,
          })),
        },
  };
}

async function getPageVariantContext(pageNodeMatch, context) {
  if (!pageNodeMatch || !context.kontentClient) {
    return {
      cmsAvailable: false,
      cmsFetchNote: context.kontentClient
        ? 'Page node not found in page-nodes.json — cannot fetch CMS variant.'
        : 'KONTENT_API_KEY / KONTENT_ENVIRONMENT_ID not set — deterministic matching is disabled.',
      variant: null,
      variantElementMap: {},
      pageItem: null,
    };
  }

  const pageItem = await context.kontentClient.getContentItem(pageNodeMatch.nodeId);
  const variantState = await context.kontentClient.getLanguageVariant(pageNodeMatch.nodeId, context.cmsLangId);
  return {
    cmsAvailable: variantState.exists,
    cmsFetchNote: variantState.exists ? null : 'Page node variant not found (404) — child references cannot be attached until this language variant exists.',
    variant: variantState.variant,
    variantElementMap: variantState.elementMap,
    pageItem,
  };
}

async function matchEntity(entity, context) {
  if (!context.kontentClient || !entity.kontentTypeId) {
    return null;
  }

  const runtimeMatch = context.runtimeItemsByCodename.get(entity.codename);
  if (runtimeMatch) {
    return runtimeMatch;
  }

  const directItem = await context.kontentClient.findItemByCodename(entity.codename);
  if (directItem) {
    const variantState = await context.kontentClient.getLanguageVariant(directItem.id, context.cmsLangId);
    const match = { item: directItem, variantState, matchedBy: 'codename' };
    context.runtimeItemsByCodename.set(entity.codename, match);
    return match;
  }

  const typeCodename = await context.kontentClient.getContentTypeCodenameById(entity.kontentTypeId);
  if (!typeCodename) {
    return null;
  }

  const variants = await context.kontentClient.listVariantsOfType(typeCodename, context.cmsLangId);
  const componentTypeField = Object.values(entity.fields).find((field) => field.role === 'componentType' && field.fieldId && field.extractedValue);
  const pageUrlField = Object.values(entity.fields).find((field) => field.role === 'pageUrl' && field.fieldId && field.extractedValue);
  const titleField = Object.values(entity.fields).find((field) => field.role === 'title' && field.fieldId && field.extractedValue);

  let candidates = variants;
  if (componentTypeField) {
    candidates = candidates.filter((candidate) =>
      normaliseComparable(candidate.elementMap[componentTypeField.fieldId]?.stringValue) === normaliseComparable(componentTypeField.extractedValue)
    );
  }
  if (pageUrlField) {
    candidates = candidates.filter((candidate) =>
      normaliseComparable(candidate.elementMap[pageUrlField.fieldId]?.stringValue) === normaliseComparable(pageUrlField.extractedValue)
    );
  }
  if (titleField) {
    candidates = candidates.filter((candidate) =>
      normaliseComparable(candidate.elementMap[titleField.fieldId]?.stringValue) === normaliseComparable(titleField.extractedValue)
    );
  }

  if (candidates.length === 1) {
    const match = {
      item: candidates[0].item,
      variantState: {
        exists: true,
        variant: candidates[0].variant,
        elementMap: candidates[0].elementMap,
      },
      matchedBy: 'metadata',
    };
    context.runtimeItemsByCodename.set(entity.codename, match);
    return match;
  }

  if (candidates.length > 1) {
    return {
      ambiguous: true,
      candidates: candidates.map((candidate) => ({
        itemId: candidate.item?.id || candidate.variant.item.id,
        itemCodename: candidate.item?.codename || null,
      })),
    };
  }

  return null;
}

async function getAllowedElementsForEntity(entity, match, context) {
  if (!context.kontentClient) {
    return null;
  }

  let resolvedMatchItem = match?.item || null;
  if ((!resolvedMatchItem?.type?.id && !resolvedMatchItem?.type?.codename) && resolvedMatchItem?.id) {
    resolvedMatchItem = await context.kontentClient.getContentItem(resolvedMatchItem.id);
  }

  const typeId = resolvedMatchItem?.type?.id || entity.kontentTypeId || null;
  const typeCodename = resolvedMatchItem?.type?.codename || null;
  if (!typeId && !typeCodename) {
    return null;
  }

  const cacheKey = typeId || typeCodename;
  if (context.allowedElementsByTypeId.has(cacheKey)) {
    return context.allowedElementsByTypeId.get(cacheKey);
  }

  let contentType = null;
  if (typeId) {
    contentType = await context.kontentClient.getContentTypeById(typeId);
  }
  if (!contentType && typeCodename) {
    contentType = await context.kontentClient.getContentTypeByCodename(typeCodename);
  }

  const allowedElements = new Map((contentType?.elements || [])
    .filter((element) => element?.id)
    .map((element) => [element.id, element]));
  context.allowedElementsByTypeId.set(cacheKey, allowedElements);
  return allowedElements;
}

async function getVariantStateForLanguage({ itemId, languageId, context, fallbackState = null }) {
  if (!itemId || !context.kontentClient) {
    return fallbackState || { exists: false, variant: null, elementMap: {} };
  }

  if (fallbackState && languageId === context.cmsLangId) {
    return fallbackState;
  }

  return context.kontentClient.getLanguageVariant(itemId, languageId);
}

function buildImageUrlAssignmentFromOperation(operation, resolvedItemId = null) {
  const assignments = [];
  for (const element of operation.elements || []) {
    if (!element.imageTracking || !element.value) {
      continue;
    }

    assignments.push(buildImageUrlAssignment({
      pageNodeId: operation.source?.pageNodeId,
      sitecoreUrl: operation.source?.sitecoreUrl,
      kontentAiUrl: operation.source?.kontentAiUrl,
      componentName: element.componentName || operation.componentName,
      itemId: resolvedItemId || operation.target?.itemId || null,
      itemCodename: operation.target?.itemCodename || null,
      objectType: operation.target?.typeName || null,
      fieldName: element.fieldName,
      languageId: operation.target?.languageId || null,
      imageUrl: element.value,
    }));
  }
  return assignments;
}

function buildPlannedImageUrlAssignments(plan) {
  return (plan.operationPlan.operations || []).flatMap((operation) =>
    buildImageUrlAssignmentFromOperation(operation, operation.target?.itemId || null)
  );
}

async function planEntityTree(entity, context, source, pageCollectionId) {
  const operations = [];
  const blockedOperations = [];
  const updateElements = [];
  const componentResults = [];
  const childRefsByField = new Map();

  for (const child of entity.children || []) {
    const childPlan = await planEntityTree(child, context, source, pageCollectionId);
    operations.push(...childPlan.operations);
    blockedOperations.push(...childPlan.blockedOperations);
    updateElements.push(...childPlan.updateElements);
    componentResults.push(...childPlan.componentResults);
    if (childPlan.reference && child.childParentFieldId) {
      const refs = childRefsByField.get(child.childParentFieldId) || [];
      refs.push(childPlan.reference);
      childRefsByField.set(child.childParentFieldId, refs);
    }
  }

  const match = await matchEntity(entity, context);
  if (match?.ambiguous) {
    blockedOperations.push({
      type: 'review-required',
      componentName: entity.componentName,
      fieldName: null,
      fieldId: null,
      reason: `Multiple existing items matched ${entity.codename}; review required before import.`,
      candidates: match.candidates,
    });
    componentResults.push({
      componentName: entity.componentName,
      kontentType: entity.kontentType,
      kontentTypeId: entity.kontentTypeId,
      pageNodeFieldId: entity.pageNodeFieldId,
      onMatch: entity.onMatch,
      onMissing: entity.onMissing,
      partialNote: entity.partialNote,
      matchedBy: null,
      targetCodename: entity.codename,
      fields: entity.fields,
    });
    return {
      operations,
      blockedOperations,
      updateElements,
      componentResults,
      reference: null,
      pageNodeFieldId: entity.pageNodeFieldId,
    };
  }

  const variantState = match?.variantState || { exists: false, variant: null, elementMap: {} };
  let reference = match ? buildReference(match.item) : null;
  const allowedElements = await getAllowedElementsForEntity(entity, match, context);

  if (!match && !context.kontentClient) {
    blockedOperations.push({
      type: 'cms-unavailable',
      componentName: entity.componentName,
      fieldName: null,
      fieldId: null,
      reason: 'Cannot safely match or create items without Kontent credentials.',
    });
  }

  if (!match && context.kontentClient) {
    if (entity.onMissing === 'create') {
      if (!entity.kontentTypeId) {
        blockedOperations.push({
          type: 'missing-content-type',
          componentName: entity.componentName,
          fieldName: null,
          fieldId: null,
          reason: `No target content type was resolved for ${entity.componentName}; create was skipped.`,
        });
      } else {
        operations.push(buildCreateItemOperation(entity, pageCollectionId, source));
        reference = buildReference({ codename: entity.codename });
      }
    } else {
      blockedOperations.push({
        type: 'missing-target',
        componentName: entity.componentName,
        fieldName: null,
        fieldId: null,
        reason: `No existing ${entity.kontentType} item matched and onMissing is ${entity.onMissing}.`,
      });
    }
  }

  const mutationElements = [];
  for (const [fieldName, field] of Object.entries(entity.fields)) {
    if (!field.fieldId) {
      continue;
    }

    if (allowedElements && !allowedElements.has(field.fieldId)) {
      blockedOperations.push({
        type: 'invalid-target-field',
        componentName: entity.componentName,
        fieldName,
        fieldId: field.fieldId,
        reason: `Field ${fieldName} is not present on target content type ${entity.kontentType}.`,
      });
      field.cmsValue = null;
      field.status = 'no-html';
      continue;
    }

    const variantElement = variantState.elementMap[field.fieldId] || null;
    const targetElement = allowedElements?.get(field.fieldId) || null;
    const targetElementType = targetElement?.type || null;
    const imageField = isImageUrlField(fieldName, field.fieldRule, targetElement);
    const extractedValue = imageField
      ? normaliseImageUrlPath(field.extractedValue, context.localLangCode)
      : toKontentElementValue(field.fieldRule, field.extractedValue, targetElementType);
    const cmsValue = variantElement?.stringValue ?? null;
    const status = variantState.exists ? classify(extractedValue, cmsValue) : (extractedValue ? 'missing' : 'no-html');
    field.cmsValue = cmsValue;
    field.status = status;

    if (targetElement?.is_non_localizable && !imageField) {
      field.status = extractedValue ? 'skipped-non-localizable' : 'no-html';
      continue;
    }

    const mutationMode = chooseMutationMode(entity.onMatch, status);
    if (!mutationMode || extractedValue === null) {
      continue;
    }

    let targetLanguageId = context.cmsLangId;
    let targetVariantState = variantState;
    let targetVariantElement = variantElement;
    if (imageField) {
      targetLanguageId = MASTER_LANGUAGE_ID;
      targetVariantState = await getVariantStateForLanguage({
        itemId: reference?.id || match?.item?.id || null,
        languageId: targetLanguageId,
        context,
      });
      targetVariantElement = targetVariantState.elementMap[field.fieldId] || null;
      field.cmsValue = targetVariantElement?.stringValue ?? null;
      field.status = targetVariantState.exists
        ? classify(extractedValue, field.cmsValue)
        : (extractedValue ? 'missing' : 'no-html');
    }

    const targetMutationMode = chooseMutationMode(entity.onMatch, field.status);
    if (!targetMutationMode || extractedValue === null) {
      continue;
    }

    mutationElements.push({
      elementId: field.fieldId,
      fieldName,
      componentName: entity.componentName,
      beforeValue: targetVariantElement?.raw ?? null,
      value: extractedValue,
      valueType: targetElementType === 'rich_text' || field.fieldRule.extract === 'html' ? 'richText' : 'text',
      targetLanguageId,
      imageTracking: imageField,
    });
    updateElements.push(summariseFieldMutation({
      entity,
      fieldName,
      field,
      variantElement: targetVariantElement,
      nextValue: extractedValue,
      action: targetVariantState.exists ? 'upsert-field' : 'set-field',
    }));
  }

  for (const [fieldId, refs] of childRefsByField.entries()) {
    if (allowedElements && !allowedElements.has(fieldId)) {
      blockedOperations.push({
        type: 'invalid-target-field',
        componentName: entity.componentName,
        fieldName: '(linked items)',
        fieldId,
        reason: `Linked-items field ${fieldId} is not present on target content type ${entity.kontentType}.`,
      });
      continue;
    }

    const targetElement = allowedElements?.get(fieldId) || null;
    if (targetElement?.is_non_localizable) {
      continue;
    }

    const variantElement = variantState.elementMap[fieldId] || null;
    const beforeRefs = Array.isArray(variantElement?.raw) ? variantElement.raw : [];
    const mergedRefs = mergeReferenceValues(beforeRefs, refs);
    if (JSON.stringify(beforeRefs) === JSON.stringify(mergedRefs)) {
      continue;
    }

    mutationElements.push({
      elementId: fieldId,
      fieldName: '(linked items)',
      componentName: entity.componentName,
      beforeValue: beforeRefs,
      value: mergedRefs,
      valueType: 'linkedItems',
    });
    updateElements.push({
      elementId: fieldId,
      fieldName: '(linked items)',
      componentName: entity.componentName,
      itemCodename: reference?.codename || entity.codename,
      previousValue: beforeRefs,
      previousStringValue: stringifyCmsValue(beforeRefs),
      value: mergedRefs,
      action: 'link-children',
      status: variantState.exists ? 'missing' : 'extractable',
    });
  }

  if (mutationElements.length > 0 && context.kontentClient && reference) {
    const elementsByLanguage = new Map();
    for (const element of mutationElements) {
      const targetLanguageId = element.targetLanguageId || context.cmsLangId;
      const existing = elementsByLanguage.get(targetLanguageId) || [];
      existing.push(element);
      elementsByLanguage.set(targetLanguageId, existing);
    }

    for (const [languageId, elements] of elementsByLanguage.entries()) {
      const targetVariantState = languageId === context.cmsLangId
        ? variantState
        : await getVariantStateForLanguage({
            itemId: reference.id || match?.item?.id || null,
            languageId,
            context,
          });

      operations.push(buildVariantOperation({
        componentName: entity.componentName,
        itemId: reference.id || null,
        itemCodename: reference.codename || entity.codename,
        languageId,
        elements: elements.map((element) => {
          const nextElement = { ...element };
          delete nextElement.targetLanguageId;
          return nextElement;
        }),
        source,
        createVariant: !targetVariantState.exists,
        typeName: entity.kontentType,
      }));
    }
  }

  componentResults.push({
    componentName: entity.componentName,
    kontentType: entity.kontentType,
    kontentTypeId: entity.kontentTypeId,
    pageNodeFieldId: entity.pageNodeFieldId,
    onMatch: entity.onMatch,
    onMissing: entity.onMissing,
    partialNote: entity.partialNote,
    matchedBy: match?.matchedBy || null,
    targetCodename: reference?.codename || entity.codename,
    fields: entity.fields,
  });

  return {
    operations,
    blockedOperations,
    updateElements,
    componentResults,
    reference,
    pageNodeFieldId: entity.pageNodeFieldId,
  };
}

function buildPlannedOperations(plan) {
  return plan.operationPlan.operations || [];
}

function truncate(value, len = 100) {
  if (value === null || value === undefined) return '_null_';
  if (value === '') return '_empty_';
  const flat = String(value).replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
  const escaped = flat.replace(/\|/g, '\\|');
  return escaped.length > len ? `\`${escaped.slice(0, len)}…\`` : `\`${escaped}\``;
}

const STATUS_EMOJI = {
  populated: '✅',
  missing: '⚠️',
  drift: '🔄',
  'no-html': '—',
  extractable: '📤',
  pending: '?',
};

function writeReportArtifacts(plan, htmlBaseDir, outputDir) {
  const relBase = relative(htmlBaseDir, plan.htmlFile).replace(/\\/g, '/').replace(/\.html$/, '');
  const markdownPath = join(outputDir, `${relBase}.md`);
  const jsonPath = join(outputDir, `${relBase}.plan.json`);
  const targetDir = dirname(markdownPath);
  if (!existsSync(targetDir)) mkdirSync(targetDir, { recursive: true });

  const lines = [];
  const pageName = plan.urlPath === '/' ? 'homepage' : plan.urlPath.replace(/^\//, '').replace(/\//g, '-');
  lines.push(`# Import Plan: ${pageName}`, '');
  lines.push('| | |', '|---|---|');
  lines.push(`| **Mode** | ${plan.execution.mode} |`);
  lines.push(`| **Page URL** | \`${plan.urlPath}\` |`);
  lines.push(`| **HTML File** | \`${plan.htmlFile}\` |`);
  lines.push(`| **Node ID** | \`${plan.pageNodeMatch?.nodeId ?? 'not found'}\` |`);
  lines.push(`| **Language Code** | \`${plan.cmsLocaleCode || plan.localLangCode || 'unknown'}\` |`);
  lines.push(`| **Language ID** | \`${plan.cmsLangId}\` |`);
  lines.push(`| **CMS Fetch** | ${plan.cmsAvailable ? '✅ Live' : '⚪ Limited'} |`);
  lines.push(`| **Planned Operations** | ${plan.operationPlan.operations.length} |`);
  lines.push(`| **Blocked Operations** | ${plan.operationPlan.blockedOperations.length} |`);
  lines.push(`| **Generated** | ${plan.generatedAt} |`, '');

  if (!plan.pageNodeMatch) {
    lines.push('> **⚠️ Page node not found** — this page cannot be imported until a target page node exists.', '');
  }
  if (plan.cmsFetchNote) {
    lines.push(`> **ℹ️ CMS note:** ${plan.cmsFetchNote}`, '');
  }
  if (plan.execution.mode !== 'execute') {
    lines.push('> **Safe mode:** this run did not write to Kontent.ai.', '');
  }

  for (const component of plan.componentResults) {
    lines.push('---', '', `## \`${component.componentName}\` → ${component.kontentType}`, '');
    if (component.partialNote) {
      lines.push(`> ⚠️ _${component.partialNote}_`, '');
    }
    if (component.matchedBy) {
      lines.push(`> Matched by **${component.matchedBy}** to \`${component.targetCodename}\`.`, '');
    } else if (component.targetCodename) {
      lines.push(`> Planned target codename: \`${component.targetCodename}\`.`, '');
    }

    const fieldEntries = Object.entries(component.fields);
    if (fieldEntries.length === 0) {
      lines.push('_No field mappings defined._', '');
      continue;
    }

    lines.push('| Field | Proposed Import Value | Live (CMS) | Status |', '|-------|------------------------|------------|--------|');
    for (const [name, field] of fieldEntries) {
      lines.push(`| **${name}** | ${truncate(field.extractedValue)} | ${truncate(field.cmsValue)} | ${STATUS_EMOJI[field.status] ?? '?'} ${field.status} |`);
    }
    lines.push('');
  }

  lines.push('---', '', '## Operation Plan', '');
  if (plan.operationPlan.operations.length > 0) {
    lines.push('| Type | Component | Target | Details |', '|------|-----------|--------|---------|');
    for (const operation of plan.operationPlan.operations) {
      const target = operation.target?.itemId || operation.target?.itemCodename || plan.pageNodeMatch?.nodeId || 'n/a';
      const detail = operation.type === 'create-item'
        ? truncate(operation.data?.name)
        : truncate((operation.elements || []).map((element) => element.fieldName || element.elementId).join(', '));
      lines.push(`| \`${operation.type}\` | \`${operation.componentName || 'page'}\` | \`${target}\` | ${detail} |`);
    }
    lines.push('');
  } else {
    lines.push('_No operations were derived for this page._', '');
  }

  if (plan.operationPlan.blockedOperations.length > 0) {
    lines.push('## Blocked Operations', '');
    lines.push('| Type | Component | Field | Reason |', '|------|-----------|-------|--------|');
    for (const blocked of plan.operationPlan.blockedOperations) {
      lines.push(`| \`${blocked.type}\` | \`${blocked.componentName || 'n/a'}\` | ${blocked.fieldName ? `**${blocked.fieldName}**` : '_n/a_'} | ${blocked.reason} |`);
    }
    lines.push('');
  }

  const allFields = plan.componentResults.flatMap((component) => Object.values(component.fields));
  const counts = {};
  for (const field of allFields) counts[field.status] = (counts[field.status] || 0) + 1;

  lines.push('## Summary', '');
  lines.push('| Status | Count |', '|--------|-------|');
  lines.push(`| ✅ populated   | ${counts.populated || 0} |`);
  lines.push(`| ⚠️ missing    | ${counts.missing || 0} |`);
  lines.push(`| 🔄 drift      | ${counts.drift || 0} |`);
  lines.push(`| 📤 extractable | ${counts.extractable || 0} |`);
  lines.push(`| — no-html     | ${counts['no-html'] || 0} |`);
  lines.push(`| **Components** | ${plan.componentResults.length} |`);
  lines.push(`| **Fields total** | ${allFields.length} |`);
  lines.push(`| **Element updates** | ${plan.operationPlan.updateElements.length} |`);
  lines.push(`| **Blocked operations** | ${plan.operationPlan.blockedOperations.length} |`);
  lines.push('', '_Generated by kontent-ai-import_');

  writeFileSync(markdownPath, lines.join('\n'), 'utf8');
  writeFileSync(jsonPath, JSON.stringify(plan, null, 2), 'utf8');
  return { markdownPath, jsonPath };
}

function writeBatchSummary(outputDir, summary) {
  if (!existsSync(outputDir)) mkdirSync(outputDir, { recursive: true });
  const summaryPath = join(outputDir, 'import-summary.json');
  writeFileSync(summaryPath, JSON.stringify(summary, null, 2), 'utf8');
  return summaryPath;
}

function writeChangeLog(outputDir, changeLog) {
  if (!existsSync(outputDir)) mkdirSync(outputDir, { recursive: true });
  const changeLogPath = join(outputDir, buildChangeLogFileName(changeLog.generatedAt));
  writeFileSync(changeLogPath, JSON.stringify(changeLog, null, 2), 'utf8');
  return changeLogPath;
}

function writeImageUrlAssignments(outputDir, imageUrlAssignments) {
  if (!existsSync(outputDir)) mkdirSync(outputDir, { recursive: true });
  const imageAssignmentsPath = join(outputDir, 'image-url-assignments.json');
  writeFileSync(imageAssignmentsPath, JSON.stringify({
    generatedAt: new Date().toISOString(),
    total: imageUrlAssignments.length,
    items: imageUrlAssignments,
  }, null, 2), 'utf8');
  return imageAssignmentsPath;
}

async function executePlan(plan, context) {
  if ((plan.operationPlan.operations || []).length === 0) {
    return { executed: false, status: 'skipped', message: 'No safe update operations to apply.', operations: [], blockedOperations: [] };
  }

  const appliedAt = new Date().toISOString();
  const appliedOperations = [];
  const blockedOperations = [];
  const imageUrlAssignments = [];
  const runtimeItemIds = new Map();

  async function applyVariantUpsert(operation, resolvedItemId) {
    return context.kontentClient.upsertVariant({
      itemId: resolvedItemId,
      languageId: operation.target.languageId,
      elements: serialiseElementsForKontent(operation.elements, runtimeItemIds),
    });
  }

  for (const [index, operation] of plan.operationPlan.operations.entries()) {
    try {
      if (operation.type === 'create-item') {
        const created = await context.kontentClient.createItem(operation.data);
        runtimeItemIds.set(operation.target.itemCodename, created.id);
        appliedOperations.push({
          ...operation,
          id: `${created.id}:${index + 1}`,
          appliedAt,
          status: 'applied',
          target: {
            ...operation.target,
            itemId: created.id,
            itemCodename: created.codename || operation.target.itemCodename,
          },
          rollbackAction: {
            ...operation.rollbackAction,
            target: {
              ...operation.rollbackAction.target,
              itemId: created.id,
              itemCodename: created.codename || operation.target.itemCodename,
            },
          },
        });
        imageUrlAssignments.push(...buildImageUrlAssignmentFromOperation(operation, resolvedItemId));
        continue;
      }

      if (operation.type === 'create-variant' || operation.type === 'update-variant-elements') {
        const resolvedItemId = operation.target.itemId || runtimeItemIds.get(operation.target.itemCodename);
        if (!resolvedItemId) {
          throw new Error(`Unable to resolve item id for ${operation.target.itemCodename}`);
        }

        let variantResult;

        if (operation.type === 'update-variant-elements') {
          try {
            variantResult = await applyVariantUpsert(operation, resolvedItemId);
          } catch (upsertError) {
            if (shouldBlockVariantExecution(upsertError)) {
              blockedOperations.push(buildExecutionBlockedOperation(operation, resolvedItemId));
              continue;
            }

            if (!isPublishedVariantUpdateError(upsertError)) {
              throw upsertError;
            }

            try {
              await context.kontentClient.createNewVersion(resolvedItemId, operation.target.languageId);
              variantResult = await applyVariantUpsert(operation, resolvedItemId);
            } catch (newVersionError) {
              if (!isPermissionDeniedError(newVersionError)) {
                throw newVersionError;
              }

              blockedOperations.push(buildExecutionBlockedOperation(operation, resolvedItemId));
              continue;
            }
          }
        } else {
          try {
            variantResult = await applyVariantUpsert(operation, resolvedItemId);
          } catch (upsertError) {
            if (shouldBlockVariantExecution(upsertError)) {
              blockedOperations.push(buildExecutionBlockedOperation(operation, resolvedItemId));
              continue;
            }

            throw upsertError;
          }
        }

        appliedOperations.push({
          ...operation,
          id: `${resolvedItemId}:${operation.target.languageId}:${index + 1}`,
          appliedAt,
          status: 'applied',
          target: {
            ...operation.target,
            itemId: resolvedItemId,
          },
          afterVariantId: variantResult.variant?.id || null,
        });
        continue;
      }

      throw new Error(`Unsupported operation type: ${operation.type}`);
    } catch (operationError) {
      if (operation.type === 'create-variant' || operation.type === 'update-variant-elements') {
        const resolvedItemId = operation.target.itemId || runtimeItemIds.get(operation.target.itemCodename) || null;
        if (resolvedItemId && shouldBlockVariantExecution(operationError)) {
          blockedOperations.push(buildExecutionBlockedOperation(operation, resolvedItemId));
          continue;
        }
      }
      throw operationError;
    }
  }

  return {
    executed: true,
    status: blockedOperations.length > 0 ? 'partial' : 'updated',
    message: blockedOperations.length > 0
      ? `Applied ${appliedOperations.length} operation(s); ${blockedOperations.length} blocked at execution.`
      : `Applied ${appliedOperations.length} operation(s).`,
    operations: appliedOperations,
    blockedOperations,
    imageUrlAssignments,
  };
}

async function buildPlanForFile(htmlFile, context) {
  const htmlContent = readFileSync(htmlFile, 'utf8');
  const root = parse(htmlContent);
  const urlPath = deriveUrlPath(htmlFile, context.htmlBaseDir, context.localLangCode);
  const pageNodeMatch = findPageNode(urlPath, context.pageNodes, context.cmsPathPrefix);
  const sourceSitecoreUrl = buildSourceLocaleUrlPath(urlPath, context.localLangCode);
  const kontentAiUrl = pageNodeMatch?.matchedPath || buildKontentUrlPath(urlPath, context.cmsPathPrefix);
  const foundComponents = collectMappedComponents(root, context.componentMappings, context.ignoreComponents);
  const pageVariantContext = await getPageVariantContext(pageNodeMatch, context);

  const discovery = {
    blocked: [],
    childParentFieldId: null,
    componentMappings: context.componentMappings,
    pageEntityKeys: new Map(),
  };

  const entityTrees = [];
  for (const { element, componentName } of foundComponents) {
    const mapping = resolveComponentRule(componentName, context.componentMappings[componentName], context.componentMappings);
    if (!mapping) {
      continue;
    }
    entityTrees.push(...buildEntityTreesForRule({
      componentName,
      mapping,
      hostElement: element,
      pageRoot: root,
      urlPath,
      discovery,
    }));
  }

  const operationPlan = {
    operations: [],
    updateElements: [],
    blockedOperations: [...discovery.blocked],
  };
  const componentResults = [];
  const pageRefsByField = new Map();
  const pageCollectionId = pageVariantContext.pageItem?.collection?.id || null;

  for (const entity of entityTrees) {
    const entityPlan = await planEntityTree(entity, context, {
      htmlFile,
      urlPath,
      pageNodeId: pageNodeMatch?.nodeId || null,
      sitecoreUrl: sourceSitecoreUrl,
      kontentAiUrl,
    }, pageCollectionId);
    operationPlan.operations.push(...entityPlan.operations);
    operationPlan.updateElements.push(...entityPlan.updateElements);
    operationPlan.blockedOperations.push(...entityPlan.blockedOperations);
    componentResults.push(...entityPlan.componentResults);
    if (entityPlan.reference && entityPlan.pageNodeFieldId) {
      const refs = pageRefsByField.get(entityPlan.pageNodeFieldId) || [];
      refs.push(entityPlan.reference);
      pageRefsByField.set(entityPlan.pageNodeFieldId, refs);
    }
  }

  if (pageNodeMatch && pageVariantContext.variant) {
    for (const [fieldId, refs] of pageRefsByField.entries()) {
      const variantElement = pageVariantContext.variantElementMap[fieldId] || null;
      const beforeRefs = Array.isArray(variantElement?.raw) ? variantElement.raw : [];
      const mergedRefs = mergeReferenceValues(beforeRefs, refs);
      if (JSON.stringify(beforeRefs) === JSON.stringify(mergedRefs)) {
        continue;
      }

      operationPlan.operations.push(buildVariantOperation({
        componentName: 'page_node',
        itemId: pageNodeMatch.nodeId,
        itemCodename: pageVariantContext.pageItem?.codename || 'page_node',
        languageId: context.cmsLangId,
        elements: [{
          elementId: fieldId,
          fieldName: '(page linked items)',
          componentName: 'page_node',
          beforeValue: beforeRefs,
          value: mergedRefs,
          valueType: 'linkedItems',
        }],
        source: {
          htmlFile,
          urlPath,
          pageNodeId: pageNodeMatch?.nodeId || null,
          sitecoreUrl: sourceSitecoreUrl,
          kontentAiUrl,
        },
        createVariant: false,
        typeName: pageVariantContext.pageItem?.type?.name || 'page_node',
      }));
      operationPlan.updateElements.push({
        elementId: fieldId,
        fieldName: '(page linked items)',
        componentName: 'page_node',
        itemCodename: pageVariantContext.pageItem?.codename || 'page_node',
        previousValue: beforeRefs,
        previousStringValue: stringifyCmsValue(beforeRefs),
        value: mergedRefs,
        action: 'link-page-node',
        status: 'missing',
      });
    }
  } else if (pageRefsByField.size > 0) {
    operationPlan.blockedOperations.push({
      type: 'page-variant-missing',
      componentName: 'page_node',
      fieldName: null,
      fieldId: null,
      reason: 'Planned child items could not be attached because the target page variant is missing.',
    });
  }

  return {
    generatedAt: new Date().toISOString(),
    htmlFile,
    urlPath,
    localLangCode: context.localLangCode,
    cmsLocaleCode: context.cmsLocaleCode,
    cmsLangId: context.cmsLangId,
    pageNodeMatch,
    cmsAvailable: pageVariantContext.cmsAvailable,
    cmsFetchNote: pageVariantContext.cmsFetchNote,
    componentResults,
    imageUrlAssignments: [],
    operationPlan,
    execution: {
      mode: context.execute ? 'execute' : 'plan',
      allowUpdates: context.allowUpdates,
      createPolicy: context.kontentClient ? 'create-or-upsert' : 'disabled-without-credentials',
    },
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  assertOptions(options);

  const siteDir = dirname(resolve(options.analyzerRulesPath));
  loadDependencies(siteDir);
  const envPath = join(siteDir, '.env');
  if (existsSync(envPath)) {
    const result = dotenvConfig({ path: envPath, override: false });
    if (result.error) {
      console.warn(`Warning: could not parse .env at ${envPath}: ${result.error.message}`);
    }
  }

  const credentials = process.env.KONTENT_API_KEY && process.env.KONTENT_ENVIRONMENT_ID
    ? {
        apiKey: process.env.KONTENT_API_KEY,
        environmentId: process.env.KONTENT_ENVIRONMENT_ID,
      }
    : null;

  if (options.execute && !credentials) {
    throw new Error('Live execution requires KONTENT_API_KEY and KONTENT_ENVIRONMENT_ID.');
  }

  const analyzerRules = JSON.parse(readFileSync(options.analyzerRulesPath, 'utf8'));
  const pageNodes = JSON.parse(readFileSync(options.pageNodesPath, 'utf8'));
  const htmlFiles = resolveHtmlFiles(options);
  const systemConfig = loadSystemConfig(siteDir);
  const cmsLocaleConfig = resolveCmsLocaleConfig({
    systemConfig,
    localLangCode: options.localLangCode,
    cmsLangId: options.cmsLangId,
  });

  if (htmlFiles.length === 0) {
    throw new Error('No HTML files were resolved from the provided input selection.');
  }

  const context = {
    analyzerRules,
    allowUpdates: options.allowUpdates,
    allowedElementsByTypeId: new Map(),
    cmsLangId: cmsLocaleConfig.cmsLangId,
    cmsLocaleCode: cmsLocaleConfig.cmsLocaleCode,
    cmsPathPrefix: options.cmsPathPrefix,
    componentMappings: analyzerRules.componentMappings || {},
    credentials,
    execute: options.execute,
    htmlBaseDir: resolve(options.htmlBaseDir),
    ignoreComponents: new Set(analyzerRules.ignoreComponents || []),
    kontentClient: credentials ? createKontentImportClient({
      siteDir,
      environmentId: credentials.environmentId,
      apiKey: credentials.apiKey,
    }) : null,
    localLangCode: options.localLangCode,
    pageNodes,
    runtimeItemsByCodename: new Map(),
  };

  const results = [];
  const allImageUrlAssignments = [];
  const batchId = `import-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  for (const htmlFile of htmlFiles) {
    const plan = await buildPlanForFile(htmlFile, context);
    plan.imageUrlAssignments = buildPlannedImageUrlAssignments(plan);
    let executionResult = { executed: false, status: 'planned', message: 'Plan only. No live write attempted.' };
    const plannedOperations = buildPlannedOperations(plan).map((operation, index) => ({
      id: `${plan.pageNodeMatch?.nodeId || 'unresolved'}:${plan.cmsLangId}:planned:${index + 1}`,
      status: 'planned',
      ...operation,
    }));

    if (options.execute) {
      executionResult = await executePlan(plan, context);
      if (executionResult.blockedOperations?.length) {
        plan.operationPlan.blockedOperations.push(...executionResult.blockedOperations);
      }
    }

    const imageUrlAssignments = options.execute
      ? (executionResult.imageUrlAssignments || [])
      : (plan.imageUrlAssignments || []);
    allImageUrlAssignments.push(...imageUrlAssignments);

    plan.execution.result = executionResult;
    const artifacts = writeReportArtifacts(plan, context.htmlBaseDir, resolve(options.outputDir));
    results.push({
      htmlFile,
      urlPath: plan.urlPath,
      pageNodeId: plan.pageNodeMatch?.nodeId || null,
      languageCode: plan.cmsLocaleCode,
      languageId: plan.cmsLangId,
      updateCount: plan.operationPlan.updateElements.length,
      blockedCount: plan.operationPlan.blockedOperations.length,
      executionStatus: executionResult.status,
      markdownPath: artifacts.markdownPath,
      jsonPath: artifacts.jsonPath,
      blockedOperations: plan.operationPlan.blockedOperations,
      plannedOperations,
      appliedOperations: executionResult.operations || [],
      imageUrlAssignments,
    });

    console.log(`✅ Import plan: ${artifacts.markdownPath}`);
    console.log(`   ops=${plan.operationPlan.operations.length} updates=${plan.operationPlan.updateElements.length} blocked=${plan.operationPlan.blockedOperations.length} status=${executionResult.status}`);
  }

  const summary = {
    generatedAt: new Date().toISOString(),
    batchId,
    mode: options.execute ? 'execute' : 'plan',
    sourceLocaleCode: context.localLangCode,
    targetLocaleCode: context.cmsLocaleCode,
    targetLanguageId: context.cmsLangId,
    createPolicy: context.kontentClient ? 'create-or-upsert' : 'disabled-without-credentials',
    totalFiles: results.length,
    totals: {
      updates: results.reduce((sum, item) => sum + item.updateCount, 0),
      blocked: results.reduce((sum, item) => sum + item.blockedCount, 0),
      imageUrlAssignments: allImageUrlAssignments.length,
    },
    imageUrlAssignments: allImageUrlAssignments,
    files: results,
  };

  const summaryPath = writeBatchSummary(resolve(options.outputDir), summary);
  const imageAssignmentsPath = writeImageUrlAssignments(resolve(options.outputDir), allImageUrlAssignments);
  const changeLog = {
    schemaVersion: '1.0',
    kind: 'kontent-ai-import-change-log',
    generatedAt: summary.generatedAt,
    batchId,
    mode: summary.mode,
    sourceLocaleCode: summary.sourceLocaleCode,
    targetLocaleCode: summary.targetLocaleCode,
    targetLanguageId: summary.targetLanguageId,
    environmentId: credentials?.environmentId || null,
    createPolicy: summary.createPolicy,
    imageUrlAssignments: allImageUrlAssignments,
    files: results.map((result) => ({
      htmlFile: result.htmlFile,
      urlPath: result.urlPath,
      pageNodeId: result.pageNodeId,
      languageCode: result.languageCode,
      languageId: result.languageId,
      executionStatus: result.executionStatus,
      markdownPath: result.markdownPath,
      jsonPath: result.jsonPath,
      blockedOperations: result.blockedOperations,
      plannedOperations: result.plannedOperations,
      appliedOperations: result.appliedOperations,
      imageUrlAssignments: result.imageUrlAssignments,
    })),
  };
  const changeLogPath = writeChangeLog(resolve(options.outputDir), changeLog);
  console.log(`📄 Batch summary: ${summaryPath}`);
  console.log(`🖼️ Image assignments: ${imageAssignmentsPath}`);
  console.log(`🧾 Change log: ${changeLogPath}`);
}

main().catch((error) => {
  printUsage();
  console.error(`\nERROR: ${error.message}`);
  process.exit(1);
});