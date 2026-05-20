/**
 * capture-screenshot.mjs
 *
 * Captures a Playwright screenshot of a Storybook story at a specific viewport.
 * Run from the repository root. Playwright must be installed in headapps/nextjs-content-sdk.
 *
 * Usage:
 *   node .github/skills/automated-component-testing/scripts/capture-screenshot.mjs \
 *     <story-url> <output-path> <width> <height>
 *
 * Example:
 *   node .github/skills/automated-component-testing/scripts/capture-screenshot.mjs \
 *     "http://localhost:6006/iframe.html?id=components-video-promo--figma-default&viewMode=story" \
 *     "headapps/nextjs-content-sdk/src/components/vxa/video-promo/automated-testing/visual/component-native.png" \
 *     1440 900
 */

import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';

const [, , storyUrl, outputPath, widthStr, heightStr] = process.argv;

if (!storyUrl || !outputPath || !widthStr || !heightStr) {
  console.error('Usage: node capture-screenshot.mjs <story-url> <output-path> <width> <height>');
  process.exit(1);
}

const width = parseInt(widthStr, 10);
const height = parseInt(heightStr, 10);

if (isNaN(width) || isNaN(height) || width <= 0 || height <= 0) {
  console.error(`Error: width (${widthStr}) and height (${heightStr}) must be positive integers`);
  process.exit(1);
}

const absOutputPath = path.resolve(outputPath);
fs.mkdirSync(path.dirname(absOutputPath), { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width, height } });
const page = await context.newPage();

await page.goto(storyUrl, { waitUntil: 'networkidle' });
await page.waitForTimeout(500);
await page.screenshot({ path: absOutputPath, fullPage: false });

await browser.close();
console.log(`Screenshot saved: ${outputPath} (${width}×${height})`);
