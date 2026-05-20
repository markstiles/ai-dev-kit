/**
 * check-conventions.mjs
 *
 * Scans a VXA component directory for convention violations and warnings.
 * Checks TypeScript/TSX source files for anti-patterns that commonly cause
 * visual regressions, accessibility issues, or design system divergence.
 *
 * Outputs a human-readable summary to stdout and optionally saves a JSON report.
 *
 * Usage:
 *   node .github/skills/automated-component-testing/scripts/check-conventions.mjs \
 *     <component-dir> [output-path]
 *
 * Example:
 *   node .github/skills/automated-component-testing/scripts/check-conventions.mjs \
 *     "headapps/nextjs-content-sdk/src/components/vxa/video-promo" \
 *     "headapps/nextjs-content-sdk/src/components/vxa/video-promo/automated-testing/conventions-report.json"
 */

import fs from 'fs';
import path from 'path';

const [, , componentDir, outputPath] = process.argv;

if (!componentDir) {
  console.error('Usage: node check-conventions.mjs <component-dir> [output-path]');
  process.exit(1);
}

const absDir = path.resolve(componentDir);
if (!fs.existsSync(absDir)) {
  console.error(`Component directory not found: ${absDir}`);
  process.exit(1);
}

// Recursively find .tsx and .ts files (not test/spec files)
function findFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory() && !['node_modules', 'automated-testing', '__tests__'].includes(entry.name)) {
      results.push(...findFiles(full));
    } else if (entry.isFile() && /\.(tsx?)$/.test(entry.name) && !/\.(test|spec)\.(tsx?)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

const files = findFiles(absDir);
const violations = [];
const warnings = [];

// Track state across files for cross-file checks
let foundDataComponent = false;
let variantUsesContainer = false;
const fileContents = new Map();

function addViolation(file, line, rule, text, fix) {
  violations.push({ file, line, rule, text: text.trim().substring(0, 120), fix });
}

function addWarning(file, line, rule, text, fix) {
  warnings.push({ file, line, rule, text: text.trim().substring(0, 120), fix });
}

for (const filePath of files) {
  const content = fs.readFileSync(filePath, 'utf8');
  fileContents.set(filePath, content);
  const lines = content.split('\n');
  const rel = path.relative(process.cwd(), filePath);

  const isVariant = filePath.includes(`${path.sep}variants${path.sep}`) && filePath.endsWith('.tsx');
  const isStories = filePath.endsWith('.stories.tsx');

  // Track cross-file state
  if (content.includes('data-component')) foundDataComponent = true;
  if (isVariant && content.includes('@container')) variantUsesContainer = true;

  lines.forEach((line, idx) => {
    const lineNum = idx + 1;
    // Skip pure comment lines
    if (/^\s*(\/\/|\/\*|\*)/.test(line)) return;

    // ── VIOLATIONS ──────────────────────────────────────────────────────────

    // Manual badge styling instead of <Badge asChild>
    if (/className=[`"'][^`"']*rounded-full[^`"']*bg-accent[^`"']*px-3/.test(line)) {
      addViolation(rel, lineNum, 'manual-badge-styling', line,
        'Use <Badge asChild variant="default"><Text /></Badge> instead of manual styling');
    }

    // Manual button styling instead of <Button asChild>
    if (/className=[`"'][^`"']*bg-primary[^`"']*text-primary-foreground/.test(line)) {
      addViolation(rel, lineNum, 'manual-button-styling', line,
        'Use <Button asChild> instead of manual bg-primary/text-primary-foreground styling');
    }

    // DateField format prop (it does not work — renders raw ISO string)
    if (/<DateField[^>]+\bformat=/.test(line)) {
      addViolation(rel, lineNum, 'datefield-format-prop', line,
        'The format prop on DateField does not render formatted output — use render={formatSitecoreDateUTC} instead');
    }

    // Generic Tailwind text sizes (forbidden — use text-vxa-*)
    if (/\btext-(xs|sm|base|lg|xl|2xl|3xl|4xl|5xl)\b/.test(line) && /className/.test(line)) {
      addViolation(rel, lineNum, 'generic-text-size', line,
        'Replace generic text size with text-vxa-* class (e.g. text-vxa-body, text-vxa-heading-md)');
    }

    // Non-default border radius
    if (/\brounded-(lg|xl|2xl|3xl)\b/.test(line) && /className/.test(line)) {
      addViolation(rel, lineNum, 'rounded-non-default', line,
        'Use rounded-default from the design system instead of rounded-lg/xl/2xl/3xl');
    }

    // Wrong SDK import
    if (/@sitecore-jss\//.test(line)) {
      addViolation(rel, lineNum, 'wrong-sdk-import', line,
        'Use @sitecore-content-sdk/nextjs — @sitecore-jss/* is the deprecated package');
    }

    // Responsive prefix on vxa text classes (text-vxa-* are already responsive — don't prefix)
    if (/@[a-z0-9-]+:text-vxa-/.test(line)) {
      addViolation(rel, lineNum, 'responsive-vxa-prefix', line,
        'Remove the container-query prefix — text-vxa-* classes handle responsive sizing internally');
    }

    // ── WARNINGS ─────────────────────────────────────────────────────────────

    // Date formatting without UTC (can shift date by one day in non-UTC timezones)
    if (/toLocaleDateString/.test(line) && !/timeZone\s*:\s*['"]UTC['"]/.test(line)) {
      addWarning(rel, lineNum, 'date-missing-utc', line,
        "Add timeZone: 'UTC' to toLocaleDateString options to prevent off-by-one date errors");
    }

    // Inline style attribute (skip stories files — decorator wrappers legitimately use inline styles)
    if (/\bstyle=\{\{/.test(line) && !isStories) {
      addWarning(rel, lineNum, 'inline-style', line,
        'Replace inline styles with Tailwind classes or design tokens where possible');
    }

    // TypeScript any type
    if (/:\s*any\b/.test(line) && !/eslint-disable/.test(line)) {
      addWarning(rel, lineNum, 'typescript-any', line,
        'Replace any with a specific TypeScript type');
    }
  });

  // ── FILE-LEVEL CHECKS ────────────────────────────────────────────────────

  // Variant file: should use @container for responsive layout
  if (isVariant && !content.includes('@container')) {
    addWarning(rel, 0, 'missing-container-query', '',
      'Add @container class to the section root element to enable container-query breakpoints');
  }

  // Variant file: should use width constraint classes
  if (isVariant && !/max-w-(240|150|113|480)/.test(content)) {
    addWarning(rel, 0, 'missing-width-constraint', '',
      'Add a content width constraint (max-w-240, max-w-480, max-w-150, or max-w-113) on the inner content wrapper');
  }

  // Variant file: <section> elements should have aria-label or aria-labelledby so they register as landmarks
  if (isVariant && content.includes('<section') &&
    !content.includes('aria-label') && !content.includes('aria-labelledby')) {
    addWarning(rel, 0, 'section-missing-aria-label', '',
      "Add aria-label or aria-labelledby to <section> — without a name, the section doesn't register as a landmark for screen readers (axe rule: region)");
  }

  // Stories file: FigmaDefault story should have fullscreen layout
  if (isStories && content.includes('FigmaDefault') &&
    !/layout:\s*['"]fullscreen['"]/.test(content)) {
    addViolation(rel, 0, 'figma-default-layout', '',
      "Add layout: 'fullscreen' to the FigmaDefault story — without it visual diffs include Storybook chrome");
  }

  // Stories file: external CDN images are blocked in Playwright headless and render as grey placeholders
  if (isStories && /https?:\/\/(picsum\.photos|placehold\.it|placeholder\.com|via\.placeholder|lorempixel\.com|loremflickr\.com)/.test(content)) {
    addWarning(rel, 0, 'external-mock-images', '',
      'Replace external CDN image URLs (picsum, placehold, etc.) with local /public/assets/ paths — external images are blocked in Playwright headless and render as grey placeholders, artificially reducing visual diff scores');
  }
}

// ── CROSS-FILE CHECKS ─────────────────────────────────────────────────────

// data-component must appear somewhere in the component directory.
// Dispatcher files delegate rendering to variants, so we check the whole dir —
// not just the main file — to avoid a false positive on dispatcher-pattern components.
if (!foundDataComponent) {
  addWarning(path.relative(process.cwd(), absDir), 0, 'missing-data-component', '',
    'Add data-component="{ComponentName}" to the root element (dispatcher wrapper or variant root) for analytics tracking');
}

// @container in a variant file requires a containerType: 'inline-size' ancestor in the FigmaDefault story.
// Without it, container queries fire against the viewport and the multi-column layout won't activate in visual tests.
if (variantUsesContainer) {
  const storiesFile = files.find(f => f.endsWith('.stories.tsx'));
  if (storiesFile) {
    const storiesContent = fileContents.get(storiesFile) || '';
    if (storiesContent.includes('FigmaDefault') &&
      !storiesContent.includes("containerType: 'inline-size'") &&
      !storiesContent.includes('containerType: "inline-size"')) {
      addWarning(
        path.relative(process.cwd(), storiesFile), 0,
        'figma-default-missing-container-decorator', '',
        "FigmaDefault story needs a containerType: 'inline-size' decorator so @container queries have the correct ancestor context. " +
        "Without it, the multi-column layout won't activate in visual tests. " +
        "Add a decorator: decorators: [(Story) => <div style={{ containerType: 'inline-size', width: '100%' }}><Story /></div>]"
      );
    }
  }
}

// ── OUTPUT ────────────────────────────────────────────────────────────────

const totalIssues = violations.length + warnings.length;

if (totalIssues === 0) {
  console.log('✅ VXA Convention Check: No issues detected.');
} else {
  if (violations.length > 0) {
    console.log(`\n❌ ${violations.length} violation(s) — must fix:\n`);
    violations.forEach((v, i) => {
      const loc = v.line > 0 ? `:${v.line}` : '';
      console.log(`  ${i + 1}. [${v.rule}] ${v.file}${loc}`);
      if (v.text) console.log(`     Found:  ${v.text}`);
      console.log(`     Fix:    ${v.fix}\n`);
    });
  }

  if (warnings.length > 0) {
    console.log(`\n⚠️  ${warnings.length} warning(s) — review recommended:\n`);
    warnings.forEach((w, i) => {
      const loc = w.line > 0 ? `:${w.line}` : '';
      console.log(`  ${i + 1}. [${w.rule}] ${w.file}${loc}`);
      if (w.text) console.log(`     Found:  ${w.text}`);
      console.log(`     Fix:    ${w.fix}\n`);
    });
  }
}

const report = {
  componentDir: path.relative(process.cwd(), absDir),
  filesScanned: files.length,
  violations,
  warnings,
  summary: {
    violations: violations.length,
    warnings: warnings.length,
    total: totalIssues,
  },
};

if (outputPath) {
  const absOut = path.resolve(outputPath);
  fs.mkdirSync(path.dirname(absOut), { recursive: true });
  fs.writeFileSync(absOut, JSON.stringify(report, null, 2));
  console.log(`\nReport saved: ${outputPath}`);
}
