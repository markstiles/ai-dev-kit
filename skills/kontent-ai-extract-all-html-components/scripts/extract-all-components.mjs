import fs from 'fs';
import path from 'path';

/**
 * kontent-ai-extract-all-html-components
 *
 * Recursively scans a directory of HTML files and extracts all UI component
 * names using the class="component <name> ..." pattern. Produces a site-wide
 * inventory of unique component names, a per-page breakdown, and summary counts.
 *
 * Usage:
 *   node extract-all-components.mjs <htmlDir> <rulesFilePath> [outputPath]
 *
 * Args:
 *   htmlDir       - root directory containing .html files (recursed)
 *   rulesFilePath - path to kontent-ai-analyzer-rules.json (provides ignoreComponents)
 *   outputPath    - (optional) explicit output path; defaults to
 *                   <site-data-dir>/locales/<locale>/html-components.json
 */

const [,, htmlDir, rulesFilePath, explicitOutputPath] = process.argv;

if (!htmlDir || !rulesFilePath) {
  console.error('Usage: node extract-all-components.mjs <htmlDir> <rulesFilePath> [outputPath]');
  process.exit(1);
}

if (!fs.existsSync(htmlDir)) {
  console.error(`Directory not found: ${htmlDir}`);
  process.exit(1);
}

// -- Load rules ---------------------------------------------------------------
let ignoreComponents = new Set();

if (fs.existsSync(rulesFilePath)) {
  const rules = JSON.parse(fs.readFileSync(rulesFilePath, 'utf8'));
  if (Array.isArray(rules.ignoreComponents)) {
    ignoreComponents = new Set(rules.ignoreComponents);
  }
} else {
  console.warn(`Warning: rules file not found at ${rulesFilePath} - no components will be filtered.`);
}

// Layout-only wrappers that are never real components (defensive fallback)
const LAYOUT_WRAPPERS = new Set([
  'container', 'col-12', 'col-6', 'col-8', 'col-4', 'col-3', 'col-9', 'row'
]);

// -- Regex-based extraction (no DOM parser needed) ----------------------------
// Matches class="component <name> ..." - second token is the component name.
const COMPONENT_RE = /class="component\s+([\w-]+)/g;

function extractComponentsFromHtml(html) {
  const names = [];
  let match;
  COMPONENT_RE.lastIndex = 0;
  while ((match = COMPONENT_RE.exec(html)) !== null) {
    const name = match[1];
    if (!ignoreComponents.has(name) && !LAYOUT_WRAPPERS.has(name)) {
      names.push(name);
    }
  }
  return names;
}

// -- Walk directory -----------------------------------------------------------
const allComponents = new Set();
const perPage = {};
let totalPages = 0;

function walkDir(dir, baseDir) {
  for (const entry of fs.readdirSync(dir)) {
    const fullPath = path.join(dir, entry);
    if (fs.statSync(fullPath).isDirectory()) {
      walkDir(fullPath, baseDir);
    } else if (entry.endsWith('.html')) {
      const html = fs.readFileSync(fullPath, 'utf8');
      const names = extractComponentsFromHtml(html);
      // Key is relative path from baseDir using forward slashes
      const relKey = path.relative(baseDir, fullPath).replace(/\\/g, '/');
      const unique = [...new Set(names)];
      perPage[relKey] = unique;
      unique.forEach(n => allComponents.add(n));
      totalPages++;
    }
  }
}

walkDir(htmlDir, htmlDir);

// -- Derive output path -------------------------------------------------------
const pathParts = htmlDir.replace(/\\/g, '/').split('/');
// htmlDir is expected to be: .../<site>/locales/<locale>/html
const localesIndex = pathParts.lastIndexOf('locales');
const locale = localesIndex !== -1 && pathParts.length > localesIndex + 1
  ? pathParts[localesIndex + 1]
  : 'unknown';
const localeDir = localesIndex !== -1
  ? pathParts.slice(0, localesIndex + 2).join(path.sep)
  : htmlDir;

const outputPath = explicitOutputPath
  ? explicitOutputPath
  : path.join(localeDir, 'html-components.json');

// -- Write output -------------------------------------------------------------
fs.mkdirSync(path.dirname(outputPath), { recursive: true });
const output = {
  site: locale,
  generatedAt: new Date().toISOString(),
  totalComponents: allComponents.size,
  totalPages,
  components: [...allComponents].sort(),
  perPage,
};

fs.writeFileSync(outputPath, JSON.stringify(output, null, 2), 'utf8');
console.log(`Extracted ${allComponents.size} unique components across ${totalPages} pages -> ${outputPath}`);
