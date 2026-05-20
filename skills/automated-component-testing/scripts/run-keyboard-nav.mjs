/**
 * run-keyboard-nav.mjs
 *
 * Audits keyboard navigation on a Storybook story: tabs through all focusable elements,
 * records tab order, checks for visible focus indicators, and reports elements missing them.
 *
 * Outputs a structured JSON report for Claude to interpret — does not make pass/fail
 * assertions since what's "correct" is component-specific.
 *
 * Usage:
 *   node .github/skills/automated-component-testing/scripts/run-keyboard-nav.mjs \
 *     <story-url> <output-path>
 *
 * Example:
 *   node .github/skills/automated-component-testing/scripts/run-keyboard-nav.mjs \
 *     "http://localhost:6006/iframe.html?id=components-video-promo--figma-default&viewMode=story" \
 *     "headapps/nextjs-content-sdk/src/components/vxa/video-promo/automated-testing/accessibility/keyboard-nav.json"
 */

import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const [, , storyUrl, outputPath] = process.argv;

if (!storyUrl || !outputPath) {
  console.error('Usage: node run-keyboard-nav.mjs <story-url> <output-path>');
  process.exit(1);
}

const absOutputPath = path.resolve(outputPath);
fs.mkdirSync(path.dirname(absOutputPath), { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();

await page.goto(storyUrl, { waitUntil: 'networkidle' });

const MAX_TABS = 60;
const tabOrder = [];
const seen = new Set();

for (let i = 0; i < MAX_TABS; i++) {
  await page.keyboard.press('Tab');

  const focusInfo = await page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body || el === document.documentElement) return null;

    const rect = el.getBoundingClientRect();
    const style = window.getComputedStyle(el);
    const focusStyle = window.getComputedStyle(el, ':focus-visible');

    // Consider a focus indicator present if there's a non-zero outline or a meaningful box-shadow
    const outlineWidth = parseFloat(style.outlineWidth);
    const hasOutline = outlineWidth > 0 && style.outlineStyle !== 'none';
    const hasShadow = style.boxShadow !== 'none' && style.boxShadow !== '';
    const hasFocusIndicator = hasOutline || hasShadow;

    const signature = `${el.tagName}:${Math.round(rect.top)}:${Math.round(rect.left)}:${el.textContent?.trim().substring(0, 30)}`;

    return {
      signature,
      tag: el.tagName.toLowerCase(),
      role: el.getAttribute('role') || null,
      type: el.getAttribute('type') || null,
      accessibleName:
        el.getAttribute('aria-label') ||
        el.getAttribute('title') ||
        el.textContent?.trim().substring(0, 80) ||
        '',
      href: el.getAttribute('href') || null,
      tabIndex: el.tabIndex,
      hasFocusIndicator,
      outlineStyle: style.outline,
      position: { top: Math.round(rect.top), left: Math.round(rect.left) },
    };
  });

  if (!focusInfo) break;
  if (seen.has(focusInfo.signature)) break; // wrapped back to first element
  seen.add(focusInfo.signature);

  const { signature, ...rest } = focusInfo;
  tabOrder.push(rest);
}

const missingIndicators = tabOrder.filter(el => !el.hasFocusIndicator);
const interactiveRoles = ['button', 'link', 'checkbox', 'radio', 'menuitem', 'tab', 'combobox', 'listbox', 'slider', 'switch'];
const interactiveElements = tabOrder.filter(
  el =>
    interactiveRoles.includes(el.role) ||
    interactiveRoles.includes(el.tag) ||
    el.tag === 'a' ||
    el.tag === 'button' ||
    el.tag === 'input' ||
    el.tag === 'select' ||
    el.tag === 'textarea'
);

const report = {
  url: storyUrl,
  timestamp: new Date().toISOString(),
  tabOrder,
  summary: {
    totalFocusable: tabOrder.length,
    withFocusIndicator: tabOrder.filter(el => el.hasFocusIndicator).length,
    missingFocusIndicator: missingIndicators.length,
    interactiveElements: interactiveElements.length,
  },
  missingFocusIndicators: missingIndicators,
};

fs.writeFileSync(absOutputPath, JSON.stringify(report, null, 2));

console.log(`Focusable elements found: ${tabOrder.length}`);
console.log(`  With focus indicator:    ${report.summary.withFocusIndicator}`);
if (missingIndicators.length > 0) {
  console.log(`  ⚠️  Missing indicator:    ${missingIndicators.length}`);
  missingIndicators.forEach(el =>
    console.log(`     - <${el.tag}> "${el.accessibleName.substring(0, 40)}"`)
  );
} else {
  console.log(`  All elements have visible focus indicators ✓`);
}
console.log(`Report saved: ${outputPath}`);

await browser.close();
