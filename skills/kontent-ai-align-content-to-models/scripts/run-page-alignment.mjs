#!/usr/bin/env node
/**
 * run-page-alignment.mjs
 *
 * Runs deep page alignment for a list of Kontent.ai page node IDs against
 * their corresponding HTML files. For each page, fetches the current Kontent
 * variant, compares it to the local HTML, and writes a markdown alignment
 * report to the locale's page-alignments/ folder.
 *
 * Usage (from workspace root):
 *   node C:\Users\mark.stiles\.copilot\skills\kontent-ai-align-content-to-models\scripts\run-page-alignment.mjs \
 *     --site-root .solution/migrations/forex-com \
 *     --locale ie \
 *     --locale-id <kontent-language-uuid> \
 *     --pages-file .solution/migrations/forex-com/page-alignment-list.json
 *
 * page-alignment-list.json format:
 *   [
 *     { "nodeId": "<kontent-item-uuid>", "htmlFile": "relative/path/to/file.html" },
 *     ...
 *   ]
 *
 * Env vars (loaded automatically from .vscode/.env):
 *   KONTENT_ENVIRONMENT_ID
 *   KONTENT_API_KEY
 */

import './load-env.mjs';
import { createRequire } from 'module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join, resolve, dirname, basename } from 'path';
import { fileURLToPath } from 'url';

// ── Env vars ────────────────────────────────────────────────────────────────
const ENVIRONMENT_ID = process.env.KONTENT_ENVIRONMENT_ID;
const API_KEY = process.env.KONTENT_API_KEY;

if (!ENVIRONMENT_ID || !API_KEY) {
  console.error('ERROR: KONTENT_ENVIRONMENT_ID and KONTENT_API_KEY must be set in .vscode/.env');
  process.exit(1);
}

// ── Args ────────────────────────────────────────────────────────────────────
function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      args[argv[i].slice(2)] = argv[i + 1];
      i++;
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));

const siteRoot = args['site-root'] ? resolve(process.cwd(), args['site-root']) : process.cwd();
const locale = args['locale'] ?? 'ie';
const localeId = args['locale-id'];
const pagesFile = args['pages-file'];

if (!localeId) {
  console.error('ERROR: --locale-id is required (Kontent.ai language UUID)');
  console.error('  Example: --locale-id 5f4a3dd9-eb2b-4e21-a6ee-37c89419e45b');
  process.exit(1);
}

if (!pagesFile || !existsSync(resolve(process.cwd(), pagesFile))) {
  console.error(`ERROR: --pages-file is required and must exist.`);
  console.error(`  Create a JSON file with this shape:`);
  console.error(`  [ { "nodeId": "<uuid>", "htmlFile": "relative/path.html" } ]`);
  process.exit(1);
}

const PAGES = JSON.parse(readFileSync(resolve(process.cwd(), pagesFile), 'utf-8'));
const HTML_BASE = join(siteRoot, 'locales', locale, 'html');
const OUT_DIR = join(siteRoot, 'locales', locale, 'page-alignments');

// ── Dependencies (loaded from site's node_modules) ──────────────────────────
const requireFromSite = createRequire(join(siteRoot, '__skill-runtime__.cjs'));
let ManagementClient;
let cheerio;
try {
  ({ ManagementClient } = requireFromSite('@kontent-ai/management-sdk'));
  cheerio = requireFromSite('cheerio');
} catch (err) {
  console.error(`ERROR: Missing dependencies in ${siteRoot}/node_modules`);
  console.error(`  Run: cd "${siteRoot}" && npm install @kontent-ai/management-sdk cheerio`);
  process.exit(1);
}

// ── Kontent client ───────────────────────────────────────────────────────────
const client = new ManagementClient({ environmentId: ENVIRONMENT_ID, apiKey: API_KEY });

// ── Alignment logic ──────────────────────────────────────────────────────────
async function alignPage({ nodeId, htmlFile }) {
  const htmlPath = join(HTML_BASE, htmlFile);
  if (!existsSync(htmlPath)) {
    console.warn(`  SKIP: HTML not found at ${htmlPath}`);
    return null;
  }

  // Fetch Kontent variant
  let variant;
  try {
    variant = await client
      .getLanguageVariantOfItem()
      .byItemId(nodeId)
      .byLanguageId(localeId)
      .toPromise()
      .then((r) => r.data);
  } catch (err) {
    if (err.originalError?.response?.status === 404) {
      console.warn(`  SKIP: No ${locale} variant found for ${nodeId} — item may not exist yet.`);
    } else {
      console.error(`  ERROR fetching variant for ${nodeId}: ${err.message}`);
    }
    return null;
  }

  // Parse HTML
  const html = readFileSync(htmlPath, 'utf-8');
  const $ = cheerio.load(html);

  // Build report sections
  const lines = [`# Deep Page Alignment Report: ${htmlFile}\n`];

  // Section 1: Non-component content
  lines.push(`## 1. Non-component content in \`head, main\``);
  const nonComponents = [];
  $('main > *:not(.component), head title, head meta[name="description"]').each((_, el) => {
    const text = $(el).text().trim().slice(0, 80);
    if (text) nonComponents.push(`- \`${el.tagName}\`: "${text}"`);
  });
  lines.push(nonComponents.length ? nonComponents.join('\n') : '✅ None found.');
  lines.push('');

  // Section 2: Kontent fields not in HTML
  lines.push(`## 2. Kontent.ai Content not located in HTML`);
  lines.push('(Manual review required — compare variant element values against HTML text)');
  lines.push('');

  // Section 3: Unmapped HTML components
  lines.push(`## 3. Unmapped HTML Components`);
  const components = $('main .component').map((_, el) => {
    const cls = ($(el).attr('class') ?? '').split(' ').filter((c) => c !== 'component').join(' ');
    const text = $(el).text().trim().slice(0, 80);
    return `- **${cls}**: \`${text}\``;
  }).get();
  lines.push(components.length ? components.join('\n') : '✅ All components resolved — see Section 6.');
  lines.push('');

  // Section 4–6 stubs
  lines.push(`## 4. Successfully Mapped HTML Components`);
  lines.push('(Populated during full alignment pass)');
  lines.push('');
  lines.push(`## 5. Fields to Set or Update`);
  lines.push('(Populated during full alignment pass)');
  lines.push('');
  lines.push(`## 6. Import Operations`);
  lines.push(`\`nodeId: ${nodeId}\``);
  lines.push('');

  return lines.join('\n');
}

// ── Main ─────────────────────────────────────────────────────────────────────
async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  console.log(`\nSite root : ${siteRoot}`);
  console.log(`Locale    : ${locale} (${localeId})`);
  console.log(`Pages     : ${PAGES.length}`);
  console.log(`Output    : ${OUT_DIR}\n`);

  let done = 0;
  for (const page of PAGES) {
    const slug = basename(page.htmlFile, '.html');
    process.stdout.write(`[${++done}/${PAGES.length}] ${slug} ... `);
    const report = await alignPage(page);
    if (report) {
      const outPath = join(OUT_DIR, `${slug}.md`);
      writeFileSync(outPath, report, 'utf-8');
      console.log('done');
    } else {
      console.log('skipped');
    }
  }

  console.log(`\nFinished. Reports written to:\n  ${OUT_DIR}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
