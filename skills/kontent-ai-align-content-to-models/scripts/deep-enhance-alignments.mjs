#!/usr/bin/env node
/**
 * deep-enhance-alignments.mjs
 *
 * Replaces skeleton alignment reports with full deep-alignment reports.
 * Classifies HTML components as ignored / mapped / unmapped using
 * kontent-ai-analyzer-rules.json, extracts field values via CSS selectors,
 * and compares against the live Kontent.ai variant.
 *
 * Usage (from workspace root):
 *   node C:\Users\mark.stiles\.copilot\skills\kontent-ai-align-content-to-models\scripts\deep-enhance-alignments.mjs \
 *     --site-root .solution/migrations/forex-com \
 *     --locale en-us \
 *     --locale-id b3ff47c6-ce35-4ebe-b12a-fb9a2a3ea2a4 \
 *     --pages-file .solution/migrations/forex-com/page-alignment-list.json
 */

import './load-env.mjs';
import { createRequire } from 'module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join, resolve, dirname, basename } from 'path';
import { fileURLToPath } from 'url';

const ENVIRONMENT_ID = process.env.KONTENT_ENVIRONMENT_ID;
const API_KEY = process.env.KONTENT_API_KEY;

if (!ENVIRONMENT_ID || !API_KEY) {
  console.error('ERROR: KONTENT_ENVIRONMENT_ID and KONTENT_API_KEY must be set in .vscode/.env');
  process.exit(1);
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) { args[argv[i].slice(2)] = argv[i + 1]; i++; }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const siteRoot = args['site-root'] ? resolve(process.cwd(), args['site-root']) : process.cwd();
const locale = args['locale'] ?? 'en-us';
const localeId = args['locale-id'];
const pagesFile = args['pages-file'];

if (!localeId || !pagesFile) {
  console.error('Usage: node deep-enhance-alignments.mjs --site-root <path> --locale <locale> --locale-id <uuid> --pages-file <path>');
  process.exit(1);
}

const PAGES = JSON.parse(readFileSync(resolve(process.cwd(), pagesFile), 'utf-8'));
const HTML_BASE = join(siteRoot, 'locales', locale, 'html');
const OUT_DIR = join(siteRoot, 'locales', locale, 'page-alignments');

// Load dependencies
const req = createRequire(join(siteRoot, '__skill-runtime__.cjs'));
const { ManagementClient } = req('@kontent-ai/management-sdk');
const cheerio = req('cheerio');

const client = new ManagementClient({ environmentId: ENVIRONMENT_ID, apiKey: API_KEY });

// Load rules
const rulesPath = join(siteRoot, 'kontent-ai-analyzer-rules.json');
const rules = JSON.parse(readFileSync(rulesPath, 'utf-8'));
const ignoreSet = new Set(rules.ignoreComponents ?? []);
const ignoreFieldSet = new Set(rules.ignoreFields ?? []);
const componentMappings = rules.componentMappings ?? {};

// ── Helpers ───────────────────────────────────────────────────────────────────

function cleanText(text, maxLen = 120) {
  return (text ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function extractFieldValue($el, fieldDef, $) {
  if (fieldDef.value) return fieldDef.value; // static value
  if (fieldDef.source === 'pageCanonicalUrl') return '(page URL)';
  if (!fieldDef.selector) return null;
  const $target = $el.find(fieldDef.selector).first();
  if (!$target.length) return null;
  if (fieldDef.extract === 'text') return cleanText($target.text());
  if (fieldDef.extract === 'html') return cleanText($target.html() ?? '');
  if (fieldDef.extract === 'attribute') return ($target.attr(fieldDef.attribute) ?? '').slice(0, 120);
  return cleanText($target.text());
}

/** Get the primary component class (the token after "component"). */
function getPrimaryClass(classAttr) {
  const parts = (classAttr ?? '').split(/\s+/).filter(Boolean);
  const idx = parts.indexOf('component');
  return idx >= 0 ? parts[idx + 1] ?? null : null;
}

/** Find all mapping keys that match any class in the element's classList. */
function findMappingKey(classAttr) {
  const parts = (classAttr ?? '').split(/\s+/).filter(Boolean);
  for (const cls of parts) {
    if (cls !== 'component' && componentMappings[cls]) return cls;
  }
  return null;
}

/** Format Kontent element value for display. */
function formatElementValue(el) {
  if (el.value === null || el.value === undefined) return null;
  if (typeof el.value === 'string') {
    const stripped = el.value.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return stripped.slice(0, 120) || null;
  }
  if (Array.isArray(el.value)) {
    if (el.value.length === 0) return null;
    return `[${el.value.length} linked item(s)]`;
  }
  return String(el.value).slice(0, 120);
}

// ── Core alignment logic ───────────────────────────────────────────────────────

async function alignPage({ nodeId, htmlFile }) {
  const htmlPath = join(HTML_BASE, htmlFile);
  if (!existsSync(htmlPath)) {
    console.warn(`  SKIP: HTML not found — ${htmlPath}`);
    return null;
  }

  // Fetch Kontent variant
  let variant = null;
  try {
    const res = await client.viewLanguageVariant().byItemId(nodeId).byLanguageId(localeId).toPromise();
    variant = res.data;
  } catch (err) {
    const status = err.originalError?.response?.status;
    if (status === 404) {
      console.warn(`  WARN: No ${locale} variant for node ${nodeId}`);
    } else {
      console.error(`  ERROR: ${err.message}`);
    }
  }

  // Parse HTML
  const html = readFileSync(htmlPath, 'utf-8');
  const $ = cheerio.load(html);

  // ── Section 1: Non-component content ────────────────────────────────────────
  const s1Lines = [];
  const title = $('title').text().trim();
  const metaDesc = $('meta[name="description"]').attr('content') ?? '';
  const h1Text = $('h1').first().text().trim();
  const canonUrl = $('link[rel="canonical"]').attr('href') ?? '';

  if (title) s1Lines.push(`- \`title\`: "${title.slice(0, 120)}"`);
  if (metaDesc) s1Lines.push(`- \`meta[description]\`: "${metaDesc.slice(0, 120)}"`);
  if (h1Text) s1Lines.push(`- \`h1\`: "${h1Text.slice(0, 120)}"`);
  if (canonUrl) s1Lines.push(`- \`canonical URL\`: ${canonUrl}`);

  // ── Classify HTML components ─────────────────────────────────────────────────
  const ignoredComponents = [];
  const mappedComponents = [];
  const unmappedComponents = [];

  /**
   * A component is "nested under a non-ignored parent" if any of its ancestors
   * is a .component element whose primary class is NOT in ignoreComponents.
   * Ignored parent containers (e.g. "container") are transparent — their
   * children are still treated as top-level content components.
   */
  function hasNonIgnoredComponentAncestor($el) {
    let $cur = $el.parent();
    while ($cur.length) {
      const classes = ($cur.attr('class') ?? '').split(/\s+/).filter(Boolean);
      if (classes.includes('component')) {
        const primaryCls = getPrimaryClass($cur.attr('class') ?? '');
        if (primaryCls && !ignoreSet.has(primaryCls)) {
          return true; // ancestor is a mapped/unmapped component
        }
        // ancestor is ignored — keep walking up
      }
      $cur = $cur.parent();
    }
    return false;
  }

  $('main .component').each((_, el) => {
    const $el = $(el);
    if (hasNonIgnoredComponentAncestor($el)) return; // true nested, skip

    const classAttr = $(el).attr('class') ?? '';
    const primaryCls = getPrimaryClass(classAttr);
    if (!primaryCls) return;

    const preview = cleanText($(el).text());
    const displayClasses = classAttr.split(/\s+/).filter(c => c && c !== 'component').join(' ');

    if (ignoreSet.has(primaryCls)) {
      ignoredComponents.push({ primaryCls, displayClasses, preview });
      return;
    }

    const mappingKey = findMappingKey(classAttr);
    if (mappingKey) {
      const mapping = componentMappings[mappingKey];
      const $el = $(el);
      const extractedFields = {};
      if (mapping.fields) {
        for (const [fieldName, fieldDef] of Object.entries(mapping.fields)) {
          const val = extractFieldValue($el, fieldDef, $);
          if (val) extractedFields[fieldName] = val;
        }
      }
      const isPartial = mapping._status === 'partial';
      mappedComponents.push({
        primaryCls: mappingKey,
        displayClasses,
        kontentType: mapping.kontentType?.name ?? 'All purpose',
        pageNodeField: mapping.pageNodeField?.name ?? '(unknown field)',
        allowMultiple: mapping.allowMultiple ?? false,
        extractedFields,
        preview,
        isPartial,
      });
    } else {
      unmappedComponents.push({ primaryCls, displayClasses, preview });
    }
  });

  // ── Section 2: Kontent content not in HTML ───────────────────────────────────
  const s2Fallback = [];
  const s2Gaps = [];
  const htmlFullText = $('main').text().replace(/\s+/g, ' ').toLowerCase();

  if (variant?.elements) {
    for (const el of variant.elements) {
      const preview = formatElementValue(el);
      if (!preview) continue;
      // We don't have element name here (would need the content type model),
      // so we just use the element ID
      const isLinkedItems = Array.isArray(el.value);
      const textInHtml = !isLinkedItems && htmlFullText.includes(
        preview.toLowerCase().replace(/\s+/g, ' ').slice(0, 40)
      );
      if (!isLinkedItems && !textInHtml && preview.length > 10) {
        s2Gaps.push(`- Element \`${el.element.id}\`: "${preview}"`);
      }
    }
  }

  // ── Section 5: Ignored fields ────────────────────────────────────────────────
  const s5Lines = [];
  if (variant?.elements) {
    for (const el of variant.elements) {
      // ignoreFields is based on field names, but we only have element IDs here
      // Flag nothing — this requires content-type model for accurate name lookup
    }
  }
  if (ignoredComponents.length > 0) {
    s5Lines.push(`${ignoredComponents.length} component(s) skipped per \`ignoreComponents\` rules:`);
    for (const c of ignoredComponents) {
      s5Lines.push(`- **${c.primaryCls}** (\`${c.displayClasses}\`): \`${c.preview.slice(0, 80)}\``);
    }
  }

  // ── Section 6: Ingestion order ───────────────────────────────────────────────
  const s6Lines = [];
  if (mappedComponents.length > 0) {
    s6Lines.push('Items are listed bottom-up (children before parents):\n');
    // Leaf items first (non-page-heading)
    let step = 1;
    const leaves = mappedComponents.filter(c => c.primaryCls !== 'page-heading');
    const roots = mappedComponents.filter(c => c.primaryCls === 'page-heading');
    for (const c of leaves) {
      const warning = c.isPartial ? ' ⚠️ _status: partial_' : '';
      s6Lines.push(`${step}. **${c.kontentType}** (from \`.${c.primaryCls}\`) → field: \`${c.pageNodeField}\`${warning}`);
      if (Object.keys(c.extractedFields).length > 0) {
        for (const [k, v] of Object.entries(c.extractedFields)) {
          s6Lines.push(`   - ${k}: \`${v.slice(0, 80)}\``);
        }
      }
      step++;
    }
    for (const c of roots) {
      s6Lines.push(`${step}. **${c.kontentType}** (from \`.${c.primaryCls}\`) → field: \`${c.pageNodeField}\``);
      step++;
    }
    s6Lines.push(`${step}. **Page node** \`${nodeId}\` — update \`${locale}\` variant references`);
  } else {
    s6Lines.push('(No mapped components — only the Page node scalar fields need updating)');
    s6Lines.push(`1. **Page node** \`${nodeId}\` — update \`${locale}\` variant with title/meta/h1`);
  }

  // ── Assemble report ───────────────────────────────────────────────────────────
  const L = (str = '') => str;
  const lines = [
    `# Deep Page Alignment Report: ${htmlFile}`,
    '',
    `**Kontent node:** \`${nodeId}\`  `,
    `**Locale:** ${locale} (\`${localeId}\`)`,
    variant ? `**Variant status:** ${variant.workflow?.step?.name ?? 'unknown'}` : `**Variant status:** ⚠️ NOT FOUND`,
    '',
    '---',
    '',
    '## 1. Non-component content in `head, main`',
    ...(s1Lines.length ? s1Lines : ['✅ None found.']),
    '',
    '## 2. Kontent.ai Content not located in HTML',
    ...(variant
      ? [
          '### Potential gaps (text present in Kontent but not found in HTML text)',
          ...(s2Gaps.length ? s2Gaps : ['✅ No obvious gaps detected (manual review still advised).']),
          '',
          '### Fallback Language Values',
          '(Manual review required — Kontent falls back to default language for empty locale fields)',
        ]
      : ['⚠️ No Kontent variant found — skip comparison.']),
    '',
    '## 3. Unmapped HTML Components (in `main`)',
    ...(unmappedComponents.length
      ? unmappedComponents.map(c => `- **${c.displayClasses}**: \`${c.preview.slice(0, 100)}\``)
      : ['✅ All components resolved — see Section 4 and Section 6.']),
    '',
    '## 4. Successfully Mapped HTML Components',
    ...(mappedComponents.length
      ? mappedComponents.map(c => {
          const fields = Object.entries(c.extractedFields)
            .map(([k, v]) => `\n  - ${k}: \`${v.slice(0, 80)}\``)
            .join('');
          const warn = c.isPartial ? ' ⚠️ _partial rule_' : '';
          return `- **${c.displayClasses}** → \`${c.kontentType}\`${warn}${fields}`;
        })
      : ['(No mapped components found on this page)']),
    '',
    '## 5. Ignored Components / Fields',
    ...(s5Lines.length ? s5Lines : ['✅ No ignored components on this page.']),
    '',
    '## 6. Ingestion Order (bottom-up)',
    ...s6Lines,
    '',
  ];

  return lines.join('\n');
}

// ── Main ──────────────────────────────────────────────────────────────────────
async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  console.log(`\nDeep alignment enhancement`);
  console.log(`Site root : ${siteRoot}`);
  console.log(`Locale    : ${locale} (${localeId})`);
  console.log(`Pages     : ${PAGES.length}`);
  console.log(`Output    : ${OUT_DIR}\n`);

  let done = 0;
  for (const page of PAGES) {
    const slug = basename(page.htmlFile, '.html');
    process.stdout.write(`[${++done}/${PAGES.length}] ${slug} ... `);
    try {
      const report = await alignPage(page);
      if (report) {
        const outPath = join(OUT_DIR, `${slug}.md`);
        writeFileSync(outPath, report, 'utf-8');
        console.log('done');
      } else {
        console.log('skipped');
      }
    } catch (err) {
      console.error(`ERROR: ${err.message}`);
    }
  }

  console.log(`\nFinished. Enhanced reports in:\n  ${OUT_DIR}`);
}

main().catch(err => {
  console.error(err.message);
  process.exit(1);
});
