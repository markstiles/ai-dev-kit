/**
 * run-axe.mjs
 *
 * Runs an axe-core WCAG 2.2 AA accessibility audit against a Storybook story.
 * Automatically filters Storybook infrastructure violations (html, body, #storybook-root)
 * so results reflect only component-level issues.
 *
 * Usage:
 *   node .github/skills/automated-component-testing/scripts/run-axe.mjs \
 *     <story-url> <output-path>
 *
 * Example:
 *   node .github/skills/automated-component-testing/scripts/run-axe.mjs \
 *     "http://localhost:6006/iframe.html?id=components-video-promo--figma-default&viewMode=story" \
 *     "headapps/nextjs-content-sdk/src/components/vxa/video-promo/automated-testing/accessibility/axe-report.json"
 */

import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import fs from 'fs';
import path from 'path';

const [, , storyUrl, outputPath] = process.argv;

if (!storyUrl || !outputPath) {
  console.error('Usage: node run-axe.mjs <story-url> <output-path>');
  process.exit(1);
}

const absOutputPath = path.resolve(outputPath);
fs.mkdirSync(path.dirname(absOutputPath), { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext();
const page = await context.newPage();

await page.goto(storyUrl, { waitUntil: 'networkidle' });

const results = await new AxeBuilder({ page })
  .withTags(['wcag2a', 'wcag2aa', 'wcag22aa', 'best-practice'])
  .analyze();

// Filter Storybook wrapper violations — they are infrastructure, not component issues
const wrapperSelectors = ['html', 'body', '#storybook-root', '#root', '.sb-show-main', '#storybook-docs'];
const componentViolations = results.violations
  .map(v => ({
    ...v,
    nodes: v.nodes.filter(n => !wrapperSelectors.some(sel => n.target.some(t => t === sel || t.startsWith(sel + ' ')))),
  }))
  .filter(v => v.nodes.length > 0);

const excludedCount = results.violations.length - componentViolations.length;

const report = {
  url: storyUrl,
  timestamp: new Date().toISOString(),
  componentViolations,
  allViolations: results.violations,
  passes: results.passes,
  incomplete: results.incomplete,
  inapplicable: results.inapplicable,
  meta: {
    storybookViolationsExcluded: excludedCount,
    totalViolations: results.violations.length,
    componentViolationCount: componentViolations.length,
  },
};

fs.writeFileSync(absOutputPath, JSON.stringify(report, null, 2));

const bySeverity = (violations, impact) => violations.filter(v => v.impact === impact).length;
const critical = bySeverity(componentViolations, 'critical');
const serious = bySeverity(componentViolations, 'serious');
const moderate = bySeverity(componentViolations, 'moderate');
const minor = bySeverity(componentViolations, 'minor');

console.log(`Component violations: ${componentViolations.length} (${critical} critical, ${serious} serious, ${moderate} moderate, ${minor} minor)`);
if (excludedCount > 0) console.log(`Storybook wrapper violations excluded: ${excludedCount}`);
if (componentViolations.length > 0) {
  componentViolations.forEach(v => console.log(`  [${v.impact}] ${v.id}: ${v.description}`));
}
console.log(`Report saved: ${outputPath}`);

await browser.close();
