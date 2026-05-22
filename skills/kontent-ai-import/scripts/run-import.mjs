#!/usr/bin/env node
/**
 * run-import.mjs
 *
 * Builds a proposed import payload from HTML selectors defined in
 * kontent-ai-analyzer-rules.json, optionally compares it to the live Kontent.ai
 * variant, and writes a markdown import plan.
 *
 * Usage:
 *   node run-import.mjs <htmlFile> <htmlBaseDir> <analyzerRulesPath>
 *     <pageNodesPath> <localLangCode> <cmsPathPrefix> <cmsLangId> <outputDir>
 *
 * Env vars (optional — enables live CMS comparison):
 *   KONTENT_API_KEY
 *   KONTENT_ENVIRONMENT_ID
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { createRequire } from 'module';
import { join, relative, dirname, resolve } from 'path';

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

const [
  ,, htmlFile, htmlBaseDir, analyzerRulesPath,
  pageNodesPath, localLangCode, cmsPathPrefix, cmsLangId, outputDir
] = process.argv;

if (!htmlFile || !htmlBaseDir || !analyzerRulesPath || !pageNodesPath ||
    !localLangCode || cmsPathPrefix === undefined || !cmsLangId || !outputDir) {
  console.error([
    'Usage: node run-import.mjs',
    '  <htmlFile>          path to the HTML file',
    '  <htmlBaseDir>       root HTML directory (used to derive the URL path)',
    '  <analyzerRulesPath> path to kontent-ai-analyzer-rules.json',
    '  <pageNodesPath>     path to page-nodes.json',
    '  <localLangCode>     local locale code, e.g. en-us',
    '  <cmsPathPrefix>     prefix used in page-nodes.json keys, e.g. master (pass "" for none)',
    '  <cmsLangId>         Kontent.ai language UUID, e.g. 00000000-0000-0000-0000-000000000000',
    '  <outputDir>         output directory for markdown import plans',
    '',
    'Env vars (optional, or auto-loaded from .env in the site folder):',
    '  KONTENT_API_KEY',
    '  KONTENT_ENVIRONMENT_ID',
  ].join('\n'));
  process.exit(1);
}

const siteDir = dirname(resolve(analyzerRulesPath));
const envPath = join(siteDir, '.env');
if (existsSync(envPath)) {
  const result = dotenvConfig({ path: envPath, override: false });
  if (result.error) {
    console.warn(`Warning: could not parse .env at ${envPath}: ${result.error.message}`);
  } else {
    console.log(`Loaded credentials from ${envPath}`);
  }
}

const KONTENT_API_KEY = process.env.KONTENT_API_KEY;
const KONTENT_ENVIRONMENT_ID = process.env.KONTENT_ENVIRONMENT_ID;
const canFetchCms = !!(KONTENT_API_KEY && KONTENT_ENVIRONMENT_ID);

const analyzerRules = JSON.parse(readFileSync(analyzerRulesPath, 'utf8'));
const pageNodes = JSON.parse(readFileSync(pageNodesPath, 'utf8'));
const htmlContent = readFileSync(htmlFile, 'utf8');

const componentMappings = analyzerRules.componentMappings || {};
const ignoreComponents = new Set(analyzerRules.ignoreComponents || []);

function deriveUrlPath(filePath, baseDir, localLang) {
  let rel = relative(baseDir, filePath).replace(/\\/g, '/');
  rel = rel.replace(/\.html$/, '');
  rel = rel.replace(/\/index$/, '').replace(/^index$/, '');
  if (!rel.startsWith('/')) rel = '/' + rel;
  const prefix = '/' + localLang;
  if (rel.startsWith(prefix + '/')) rel = rel.slice(prefix.length);
  else if (rel === prefix) rel = '/';
  return rel || '/';
}

const urlPath = deriveUrlPath(htmlFile, htmlBaseDir, localLangCode);

function findPageNode(path, nodes, cmsPrefix) {
  let pre = (cmsPrefix === '/' || cmsPrefix === '') ? '' : cmsPrefix;
  if (pre && !pre.startsWith('/')) pre = '/' + pre;
  const permutations = [
    `${pre}${path}`,
    `${pre}${path === '/' ? '' : path}/`,
    path,
    `${path === '/' ? '' : path}/`,
  ].filter((value, index, all) => all.indexOf(value) === index);

  for (const candidatePath of permutations) {
    if (nodes[candidatePath]) return { nodeId: nodes[candidatePath].id, matchedPath: candidatePath };
  }
  return null;
}

const pageNodeMatch = findPageNode(urlPath, pageNodes, cmsPathPrefix);
const root = parse(htmlContent);

const foundComponents = [];
for (const element of root.querySelectorAll('[class]')) {
  const tokens = (element.getAttribute('class') || '').split(/\s+/);
  const name = tokens[1];
  if (tokens[0] === 'component' && name && !ignoreComponents.has(name)) {
    foundComponents.push({ element, componentName: name });
  }
}

function extractField(componentEl, fieldRule) {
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
    }
    if (value) return { value, source: scope === componentEl ? 'component' : 'page' };
  }
  return { value: null, source: 'none' };
}

const componentResults = [];
for (const { element, componentName } of foundComponents) {
  const mapping = componentMappings[componentName];
  if (!mapping) continue;

  const componentResult = {
    componentName,
    kontentType: mapping.kontentType?.name || '(unknown)',
    kontentTypeId: mapping.kontentType?.id || null,
    partialNote: mapping._status || null,
    fields: {},
  };

  for (const [fieldName, fieldRule] of Object.entries(mapping.fields || {})) {
    const { value: extractedValue, source: extractSource } = extractField(element, fieldRule);
    componentResult.fields[fieldName] = {
      fieldId: fieldRule.kontentField?.id || null,
      extractedValue,
      extractSource,
      cmsValue: undefined,
      status: 'pending',
    };
  }

  componentResults.push(componentResult);
}

let cmsFieldMap = {};
let cmsAvailable = false;
let cmsFetchNote = null;

if (canFetchCms && pageNodeMatch) {
  try {
    const url = `https://manage.kontent.ai/v2/projects/${KONTENT_ENVIRONMENT_ID}/items/${pageNodeMatch.nodeId}/variants/${cmsLangId}`;
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${KONTENT_API_KEY}` },
    });
    if (response.status === 404) {
      cmsFetchNote = 'Variant not found (404) — language variant may not yet exist for this page node.';
    } else if (!response.ok) {
      cmsFetchNote = `CMS API error ${response.status}: ${await response.text()}`;
    } else {
      const variant = await response.json();
      for (const element of variant.elements || []) {
        const raw = element.value;
        cmsFieldMap[element.element.id] =
          raw === null            ? null :
          Array.isArray(raw)      ? (raw.length ? JSON.stringify(raw) : null) :
          typeof raw === 'object' ? JSON.stringify(raw) :
                                   String(raw);
      }
      cmsAvailable = true;
    }
  } catch (error) {
    cmsFetchNote = `Network error: ${error.message}`;
  }
} else if (canFetchCms && !pageNodeMatch) {
  cmsFetchNote = 'Page node not found in page-nodes.json — cannot fetch CMS variant.';
} else if (!canFetchCms) {
  cmsFetchNote = 'KONTENT_API_KEY / KONTENT_ENVIRONMENT_ID not set — running in extraction-only import preview mode.';
}

function classify(extracted, cms) {
  const hasExtracted = extracted !== null && extracted !== '';
  const hasCms = cms !== null && cms !== undefined && cms !== '' && cms !== 'null';
  if (hasCms && hasExtracted) {
    const normalize = (value) => (value || '').replace(/\s+/g, ' ').trim();
    return normalize(extracted) === normalize(cms) ? 'populated' : 'drift';
  }
  if (hasCms) return 'populated';
  if (hasExtracted) return 'missing';
  return 'no-html';
}

for (const component of componentResults) {
  for (const field of Object.values(component.fields)) {
    if (cmsAvailable) {
      field.cmsValue = field.fieldId ? (cmsFieldMap[field.fieldId] ?? null) : null;
      field.status = classify(field.extractedValue, field.cmsValue);
    } else {
      field.status = field.extractedValue ? 'extractable' : 'no-html';
    }
  }
}

const STATUS_EMOJI = {
  populated: '✅',
  missing: '⚠️',
  drift: '🔄',
  'no-html': '—',
  extractable: '📤',
  pending: '?',
};

function truncate(str, len = 100) {
  if (str === null || str === undefined) return '_null_';
  if (str === '') return '_empty_';
  const flat = String(str).replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
  const escaped = flat.replace(/\|/g, '\\|');
  return escaped.length > len ? `\`${escaped.slice(0, len)}…\`` : `\`${escaped}\``;
}

const pageName = urlPath === '/' ? 'homepage' : urlPath.replace(/^\//, '').replace(/\//g, '-');
const now = new Date().toISOString();
const lines = [];

lines.push(`# Import Plan: ${pageName}`, '');
lines.push('| | |', '|---|---|');
lines.push(`| **Page URL** | \`${urlPath}\` |`);
lines.push(`| **HTML File** | \`${htmlFile}\` |`);
lines.push(`| **Node ID** | \`${pageNodeMatch?.nodeId ?? 'not found'}\` |`);
lines.push(`| **Language ID** | \`${cmsLangId}\` |`);
lines.push(`| **CMS Fetch** | ${cmsAvailable ? '✅ Live' : '⚪ Not fetched'} |`);
lines.push(`| **Generated** | ${now} |`, '');

if (!pageNodeMatch) {
  lines.push('> **⚠️ Page node not found** — this page does not yet exist in Kontent.ai.',
             '> Create the page node before attempting a field import.', '');
}
if (cmsFetchNote) {
  lines.push(`> **ℹ️ CMS note:** ${cmsFetchNote}`, '');
}

if (componentResults.length === 0) {
  lines.push('> No mappable components found on this page.',
             '> All components may be listed in `ignoreComponents`, or none matched `componentMappings`.');
} else {
  for (const component of componentResults) {
    lines.push('---', '', `## \`${component.componentName}\` → ${component.kontentType}`, '');
    if (component.partialNote) {
      lines.push(`> ⚠️ _${component.partialNote}_`, '');
    }

    const fieldEntries = Object.entries(component.fields);
    if (fieldEntries.length === 0) {
      lines.push('_No field mappings defined._', '');
      continue;
    }

    if (cmsAvailable) {
      lines.push('| Field | Proposed Import Value | Live (CMS) | Status |',
                 '|-------|------------------------|------------|--------|');
      for (const [name, field] of fieldEntries) {
        lines.push(`| **${name}** | ${truncate(field.extractedValue)} | ${truncate(field.cmsValue)} | ${STATUS_EMOJI[field.status] ?? '?'} ${field.status} |`);
      }
    } else {
      lines.push('| Field | Proposed Import Value | Status |',
                 '|-------|------------------------|--------|');
      for (const [name, field] of fieldEntries) {
        lines.push(`| **${name}** | ${truncate(field.extractedValue)} | ${STATUS_EMOJI[field.status] ?? '?'} ${field.status} |`);
      }
    }
    lines.push('');
  }
}

const allFields = componentResults.flatMap((component) => Object.values(component.fields));
const counts = {};
for (const field of allFields) counts[field.status] = (counts[field.status] || 0) + 1;

lines.push('---', '', '## Summary', '');
lines.push('| Status | Count |', '|--------|-------|');
if (cmsAvailable) {
  lines.push(`| ✅ populated   | ${counts.populated || 0} |`);
  lines.push(`| ⚠️ missing    | ${counts.missing || 0} |`);
  lines.push(`| 🔄 drift      | ${counts.drift || 0} |`);
  lines.push(`| — no-html     | ${counts['no-html'] || 0} |`);
} else {
  lines.push(`| 📤 extractable | ${counts.extractable || 0} |`);
  lines.push(`| — no-html      | ${counts['no-html'] || 0} |`);
}
lines.push(`| **Components** | ${componentResults.length} |`);
lines.push(`| **Fields total** | ${allFields.length} |`);
lines.push('', '_Generated by kontent-ai-import_');

const markdown = lines.join('\n');
const relPath = relative(htmlBaseDir, htmlFile).replace(/\\/g, '/').replace(/\.html$/, '.md');
const outPath = join(outputDir, relPath);
const outDirPath = dirname(outPath);
if (!existsSync(outDirPath)) mkdirSync(outDirPath, { recursive: true });

writeFileSync(outPath, markdown, 'utf8');

console.log(`✅ Import plan: ${outPath}`);
console.log(`   Components: ${componentResults.length}  Fields: ${allFields.length}`);
if (cmsAvailable) {
  console.log(`   populated=${counts.populated || 0}  missing=${counts.missing || 0}  drift=${counts.drift || 0}  no-html=${counts['no-html'] || 0}`);
} else {
  console.log(`   extractable=${counts.extractable || 0}  no-html=${counts['no-html'] || 0}`);
}