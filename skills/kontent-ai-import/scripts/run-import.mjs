#!/usr/bin/env node
/**
 * run-import.mjs
 *
 * Builds per-page import plans from HTML selectors defined in
 * kontent-ai-analyzer-rules.json. The script can operate over an explicit file
 * list or every HTML file in a locale. By default it is plan-only and writes no
 * data to Kontent.ai.
 *
 * A guarded live-write path exists for update-only operations against existing
 * variants. Creation of missing variants or linked items is intentionally
 * blocked until explicitly implemented and approved.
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

const packageRoot = findPackageRoot(process.cwd());
const workspaceRequire = createRequire(join(packageRoot, 'package.json'));

let parse;
let dotenvConfig;
try {
  ({ parse } = workspaceRequire('node-html-parser'));
  ({ config: dotenvConfig } = workspaceRequire('dotenv'));
} catch {
  console.error('Missing dependency: run `npm install` in the workspace root.');
  process.exit(1);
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
    '  --cms-lang-id <uuid>        Kontent.ai language UUID',
    '  --output-dir <dir>          Output directory for import plans',
    '',
    'Input selection (choose one or more):',
    '  --file <path>               Single HTML file; may be repeated',
    '  --files <a,b,c>             Comma-separated HTML files',
    '  --files-from <path>         Text or JSON file listing HTML files',
    '  --all-files                 Process every HTML file under --html-base-dir',
    '',
    'Execution controls:',
    '  --execute                   Apply update-only operations to existing variants',
    '  --allow-updates             Required with --execute; acknowledges live updates',
    '  --limit <n>                 Limit number of files processed',
    '',
    'Compatibility:',
    '  node run-import.mjs <htmlFile> <htmlBaseDir> <analyzerRulesPath> <pageNodesPath> <localLangCode> <cmsPathPrefix> <cmsLangId> <outputDir>',
    '',
    'Notes:',
    '  - Default mode is plan-only. Nothing is written to Kontent.ai unless --execute is passed.',
    '  - Create operations are blocked. Missing variants or linked items are reported, not created.',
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
    'cmsLangId',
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

function stringifyCmsValue(raw) {
  if (raw === null) return null;
  if (Array.isArray(raw)) return raw.length ? JSON.stringify(raw) : null;
  if (typeof raw === 'object') return JSON.stringify(raw);
  return String(raw);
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

async function fetchVariant(itemId, languageId, credentials) {
  const url = `https://manage.kontent.ai/v2/projects/${credentials.environmentId}/items/${itemId}/variants/${languageId}`;
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${credentials.apiKey}` },
  });

  if (response.status === 404) {
    return {
      cmsAvailable: false,
      cmsFetchNote: 'Variant not found (404) — language variant may not yet exist for this page node.',
      variant: null,
      variantElementMap: {},
    };
  }

  if (!response.ok) {
    return {
      cmsAvailable: false,
      cmsFetchNote: `CMS API error ${response.status}: ${await response.text()}`,
      variant: null,
      variantElementMap: {},
    };
  }

  const variant = await response.json();
  const variantElementMap = {};
  for (const element of variant.elements || []) {
    variantElementMap[element.element.id] = {
      raw: element.value,
      stringValue: stringifyCmsValue(element.value),
    };
  }

  return {
    cmsAvailable: true,
    cmsFetchNote: null,
    variant,
    variantElementMap,
  };
}

function toKontentElementValue(fieldRule, extractedValue) {
  if (extractedValue === null || extractedValue === undefined || extractedValue === '') {
    return null;
  }

  if (fieldRule.extract === 'html') {
    return String(extractedValue);
  }

  return String(extractedValue);
}

function buildDirectUpdatePlan(componentResults, variantElementMap, cmsAvailable) {
  const updateElements = [];
  const blockedOperations = [];
  const seenElementValues = new Map();

  for (const component of componentResults) {
    for (const [fieldName, field] of Object.entries(component.fields)) {
      if (!field.fieldId || !field.extractedValue) {
        continue;
      }

      const variantElement = variantElementMap[field.fieldId];
      if (!cmsAvailable) {
        blockedOperations.push({
          type: 'missing-variant-context',
          componentName: component.componentName,
          fieldName,
          fieldId: field.fieldId,
          reason: 'Live variant data is unavailable, so direct updates cannot be confirmed.',
        });
        continue;
      }

      if (!variantElement) {
        blockedOperations.push({
          type: 'linked-or-missing-field',
          componentName: component.componentName,
          fieldName,
          fieldId: field.fieldId,
          reason: 'Field is not present on the existing page variant. This likely requires linked-item matching or creation.',
        });
        continue;
      }

      if (Array.isArray(variantElement.raw) || (variantElement.raw && typeof variantElement.raw === 'object')) {
        blockedOperations.push({
          type: 'unsupported-field-shape',
          componentName: component.componentName,
          fieldName,
          fieldId: field.fieldId,
          reason: 'Field is structured, linked, or asset-based. Update-only mode only writes scalar or rich-text values.',
        });
        continue;
      }

      if (field.status === 'populated') {
        continue;
      }

      if (field.status === 'drift' && component.onMatch !== 'update') {
        blockedOperations.push({
          type: 'drift-review',
          componentName: component.componentName,
          fieldName,
          fieldId: field.fieldId,
          reason: `Field differs in CMS and rule policy is ${component.onMatch || 'merge'}, not update.`,
        });
        continue;
      }

      const nextValue = toKontentElementValue(field.fieldRule, field.extractedValue);
      const prior = seenElementValues.get(field.fieldId);
      if (prior && prior !== nextValue) {
        blockedOperations.push({
          type: 'conflicting-values',
          componentName: component.componentName,
          fieldName,
          fieldId: field.fieldId,
          reason: 'Multiple extracted values targeted the same element id with different values.',
        });
        continue;
      }

      seenElementValues.set(field.fieldId, nextValue);
      updateElements.push({
        elementId: field.fieldId,
        fieldName,
        componentName: component.componentName,
        value: nextValue,
        status: field.status,
      });
    }

    if (component.onMissing === 'create') {
      blockedOperations.push({
        type: 'create-blocked',
        componentName: component.componentName,
        reason: 'Rule allows create, but this importer is currently update-only.',
      });
    }
  }

  const dedupedUpdates = [];
  const seen = new Set();
  for (const update of updateElements) {
    if (seen.has(update.elementId)) continue;
    seen.add(update.elementId);
    dedupedUpdates.push(update);
  }

  return { updateElements: dedupedUpdates, blockedOperations };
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
  lines.push(`| **Language ID** | \`${plan.cmsLangId}\` |`);
  lines.push(`| **CMS Fetch** | ${plan.cmsAvailable ? '✅ Live' : '⚪ Not fetched'} |`);
  lines.push(`| **Update Candidates** | ${plan.operationPlan.updateElements.length} |`);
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
  if (plan.operationPlan.blockedOperations.some((entry) => entry.type === 'create-blocked')) {
    lines.push('> **Create-blocked:** linked item creation remains disabled in this importer.', '');
  }

  for (const component of plan.componentResults) {
    lines.push('---', '', `## \`${component.componentName}\` → ${component.kontentType}`, '');
    if (component.partialNote) {
      lines.push(`> ⚠️ _${component.partialNote}_`, '');
    }
    const fieldEntries = Object.entries(component.fields);
    if (fieldEntries.length === 0) {
      lines.push('_No field mappings defined._', '');
      continue;
    }

    if (plan.cmsAvailable) {
      lines.push('| Field | Proposed Import Value | Live (CMS) | Status |', '|-------|------------------------|------------|--------|');
      for (const [name, field] of fieldEntries) {
        lines.push(`| **${name}** | ${truncate(field.extractedValue)} | ${truncate(field.cmsValue)} | ${STATUS_EMOJI[field.status] ?? '?'} ${field.status} |`);
      }
    } else {
      lines.push('| Field | Proposed Import Value | Status |', '|-------|------------------------|--------|');
      for (const [name, field] of fieldEntries) {
        lines.push(`| **${name}** | ${truncate(field.extractedValue)} | ${STATUS_EMOJI[field.status] ?? '?'} ${field.status} |`);
      }
    }
    lines.push('');
  }

  lines.push('---', '', '## Operation Plan', '');
  if (plan.operationPlan.updateElements.length > 0) {
    lines.push('| Element ID | Component | Field | Action | Value |', '|------------|-----------|-------|--------|-------|');
    for (const update of plan.operationPlan.updateElements) {
      lines.push(`| \`${update.elementId}\` | \`${update.componentName}\` | **${update.fieldName}** | update | ${truncate(update.value)} |`);
    }
    lines.push('');
  } else {
    lines.push('_No safe update-only operations were derived for this page._', '');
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
  if (plan.cmsAvailable) {
    lines.push(`| ✅ populated   | ${counts.populated || 0} |`);
    lines.push(`| ⚠️ missing    | ${counts.missing || 0} |`);
    lines.push(`| 🔄 drift      | ${counts.drift || 0} |`);
    lines.push(`| — no-html     | ${counts['no-html'] || 0} |`);
  } else {
    lines.push(`| 📤 extractable | ${counts.extractable || 0} |`);
    lines.push(`| — no-html      | ${counts['no-html'] || 0} |`);
  }
  lines.push(`| **Components** | ${plan.componentResults.length} |`);
  lines.push(`| **Fields total** | ${allFields.length} |`);
  lines.push(`| **Update operations** | ${plan.operationPlan.updateElements.length} |`);
  lines.push(`| **Blocked operations** | ${plan.operationPlan.blockedOperations.length} |`);
  lines.push('', '_Generated by kontent-ai-import_');

  writeFileSync(markdownPath, lines.join('\n'), 'utf8');
  writeFileSync(jsonPath, JSON.stringify(plan, null, 2), 'utf8');
  return { markdownPath, jsonPath };
}

async function executePlan(plan, credentials) {
  if (plan.operationPlan.updateElements.length === 0) {
    return { executed: false, status: 'skipped', message: 'No safe update operations to apply.' };
  }

  if (!plan.pageNodeMatch) {
    return { executed: false, status: 'blocked', message: 'Page node was not resolved; live update skipped.' };
  }

  const url = `https://manage.kontent.ai/v2/projects/${credentials.environmentId}/items/${plan.pageNodeMatch.nodeId}/variants/${plan.cmsLangId}`;
  const response = await fetch(url, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${credentials.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      elements: plan.operationPlan.updateElements.map((update) => ({
        element: { id: update.elementId },
        value: update.value,
      })),
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    return {
      executed: false,
      status: 'failed',
      message: `Kontent update failed with ${response.status}: ${errorText}`,
    };
  }

  return {
    executed: true,
    status: 'updated',
    message: `Updated ${plan.operationPlan.updateElements.length} element(s) on page node ${plan.pageNodeMatch.nodeId}.`,
  };
}

async function buildPlanForFile(htmlFile, context) {
  const htmlContent = readFileSync(htmlFile, 'utf8');
  const root = parse(htmlContent);
  const urlPath = deriveUrlPath(htmlFile, context.htmlBaseDir, context.localLangCode);
  const pageNodeMatch = findPageNode(urlPath, context.pageNodes, context.cmsPathPrefix);
  const foundComponents = collectMappedComponents(root, context.componentMappings, context.ignoreComponents);

  let cmsAvailable = false;
  let cmsFetchNote = null;
  let variantElementMap = {};
  if (context.credentials && pageNodeMatch) {
    const variantResult = await fetchVariant(pageNodeMatch.nodeId, context.cmsLangId, context.credentials);
    cmsAvailable = variantResult.cmsAvailable;
    cmsFetchNote = variantResult.cmsFetchNote;
    variantElementMap = variantResult.variantElementMap;
  } else if (context.credentials && !pageNodeMatch) {
    cmsFetchNote = 'Page node not found in page-nodes.json — cannot fetch CMS variant.';
  } else {
    cmsFetchNote = 'KONTENT_API_KEY / KONTENT_ENVIRONMENT_ID not set — running in plan-only extraction mode.';
  }

  const componentResults = [];
  for (const { element, componentName } of foundComponents) {
    const mapping = context.componentMappings[componentName];
    const componentResult = {
      componentName,
      kontentType: mapping.kontentType?.name || '(unknown)',
      kontentTypeId: mapping.kontentType?.id || null,
      pageNodeFieldId: mapping.pageNodeField?.id || null,
      onMatch: mapping.onMatch || 'merge',
      onMissing: mapping.onMissing || 'create',
      partialNote: mapping._status || null,
      fields: {},
    };

    for (const [fieldName, fieldRule] of Object.entries(mapping.fields || {})) {
      const { value: extractedValue, source: extractSource } = extractField(element, root, urlPath, fieldRule);
      const cmsValue = cmsAvailable && fieldRule.kontentField?.id
        ? (variantElementMap[fieldRule.kontentField.id]?.stringValue ?? null)
        : null;
      componentResult.fields[fieldName] = {
        fieldId: fieldRule.kontentField?.id || null,
        fieldRule,
        extractedValue,
        extractSource,
        cmsValue,
        status: cmsAvailable ? classify(extractedValue, cmsValue) : (extractedValue ? 'extractable' : 'no-html'),
      };
    }

    componentResults.push(componentResult);
  }

  const operationPlan = buildDirectUpdatePlan(componentResults, variantElementMap, cmsAvailable);

  return {
    generatedAt: new Date().toISOString(),
    htmlFile,
    urlPath,
    cmsLangId: context.cmsLangId,
    pageNodeMatch,
    cmsAvailable,
    cmsFetchNote,
    componentResults,
    operationPlan,
    execution: {
      mode: context.execute ? 'execute' : 'plan',
      allowUpdates: context.allowUpdates,
      createPolicy: 'blocked',
    },
  };
}

function writeBatchSummary(outputDir, summary) {
  if (!existsSync(outputDir)) mkdirSync(outputDir, { recursive: true });
  const summaryPath = join(outputDir, 'import-summary.json');
  writeFileSync(summaryPath, JSON.stringify(summary, null, 2), 'utf8');
  return summaryPath;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  assertOptions(options);

  const siteDir = dirname(resolve(options.analyzerRulesPath));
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

  if (htmlFiles.length === 0) {
    throw new Error('No HTML files were resolved from the provided input selection.');
  }

  const context = {
    analyzerRules,
    allowUpdates: options.allowUpdates,
    cmsLangId: options.cmsLangId,
    cmsPathPrefix: options.cmsPathPrefix,
    componentMappings: analyzerRules.componentMappings || {},
    credentials,
    execute: options.execute,
    htmlBaseDir: resolve(options.htmlBaseDir),
    ignoreComponents: new Set(analyzerRules.ignoreComponents || []),
    localLangCode: options.localLangCode,
    pageNodes,
  };

  const results = [];
  for (const htmlFile of htmlFiles) {
    const plan = await buildPlanForFile(htmlFile, context);
    let executionResult = { executed: false, status: 'planned', message: 'Plan only. No live write attempted.' };

    if (options.execute) {
      executionResult = await executePlan(plan, credentials);
    }

    plan.execution.result = executionResult;
    const artifacts = writeReportArtifacts(plan, context.htmlBaseDir, resolve(options.outputDir));
    results.push({
      htmlFile,
      urlPath: plan.urlPath,
      pageNodeId: plan.pageNodeMatch?.nodeId || null,
      updateCount: plan.operationPlan.updateElements.length,
      blockedCount: plan.operationPlan.blockedOperations.length,
      executionStatus: executionResult.status,
      markdownPath: artifacts.markdownPath,
      jsonPath: artifacts.jsonPath,
    });

    console.log(`✅ Import plan: ${artifacts.markdownPath}`);
    console.log(`   updates=${plan.operationPlan.updateElements.length} blocked=${plan.operationPlan.blockedOperations.length} status=${executionResult.status}`);
  }

  const summary = {
    generatedAt: new Date().toISOString(),
    mode: options.execute ? 'execute' : 'plan',
    createPolicy: 'blocked',
    totalFiles: results.length,
    totals: {
      updates: results.reduce((sum, item) => sum + item.updateCount, 0),
      blocked: results.reduce((sum, item) => sum + item.blockedCount, 0),
    },
    files: results,
  };

  const summaryPath = writeBatchSummary(resolve(options.outputDir), summary);
  console.log(`📄 Batch summary: ${summaryPath}`);
}

main().catch((error) => {
  printUsage();
  console.error(`\nERROR: ${error.message}`);
  process.exit(1);
});