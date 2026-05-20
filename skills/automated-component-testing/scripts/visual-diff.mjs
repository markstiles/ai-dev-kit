/**
 * visual-diff.mjs
 *
 * Compares Figma reference screenshots against component screenshots
 * using pixelmatch. Auto-detects which figma-*.png / component-*.png pairs
 * exist in the directory — supports any viewport label (704, 1280, 1920, native, etc.).
 *
 * Usage:
 *   node .github/skills/automated-component-testing/scripts/visual-diff.mjs <visual-dir>
 *   node .github/skills/automated-component-testing/scripts/visual-diff.mjs <visual-dir> --figma-url <url>
 *   node .github/skills/automated-component-testing/scripts/visual-diff.mjs <visual-dir> --figma-url <url> --figma-label <label>
 *
 * When --figma-url is provided, the Figma reference PNG is fetched in memory
 * from the given URL (e.g. a pre-signed S3 URL from the Figma REST API) and
 * never written to disk. The label defaults to "native" unless --figma-label
 * overrides it.
 *
 * When --figma-url is NOT provided, the script falls back to reading
 * figma-{label}.png files from disk (original behavior).
 *
 * Expects component screenshots in <visual-dir>:
 *   component-{label}.png
 *
 * Outputs:
 *   diff-{label}.png     — pixel overlay highlighting differences in red
 *   visual-summary.json  — similarity percentage and verdict per label
 */

import fs from 'fs';
import path from 'path';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';

// --- Argument parsing ---
const rawArgs = process.argv.slice(2);
const visualDir = rawArgs.find(a => !a.startsWith('--'));

const figmaUrlIdx = rawArgs.indexOf('--figma-url');
const figmaUrl = figmaUrlIdx !== -1 ? rawArgs[figmaUrlIdx + 1] : null;

const figmaLabelIdx = rawArgs.indexOf('--figma-label');
const figmaUrlLabel = figmaLabelIdx !== -1 ? rawArgs[figmaLabelIdx + 1] : 'native';

if (!visualDir) {
  console.error('Usage: node visual-diff.mjs <visual-dir> [--figma-url <url>] [--figma-label <label>]');
  process.exit(1);
}

// --- Resolve labels ---
// When --figma-url is given, operate on a single in-memory label.
// Otherwise auto-detect from figma-*.png files already on disk.
let labels;
let figmaBuffers = {}; // label → Buffer (populated when --figma-url is used)

if (figmaUrl) {
  labels = [figmaUrlLabel];
  console.log(`Fetching Figma reference from URL (label: ${figmaUrlLabel})…`);
  const res = await fetch(figmaUrl);
  if (!res.ok) {
    console.error(`Failed to fetch Figma reference: HTTP ${res.status} ${res.statusText}`);
    process.exit(1);
  }
  const arrayBuffer = await res.arrayBuffer();
  figmaBuffers[figmaUrlLabel] = Buffer.from(arrayBuffer);
  console.log(`Fetched ${figmaBuffers[figmaUrlLabel].length} bytes`);
} else {
  const figmaFiles = fs.readdirSync(visualDir).filter(f => /^figma-.+\.png$/.test(f));
  labels = figmaFiles.map(f => f.replace('figma-', '').replace('.png', ''));

  if (labels.length === 0) {
    console.error('No figma-*.png files found in', visualDir);
    process.exit(1);
  }
}

/**
 * Reads a PNG file and returns a parsed PNG object.
 */
function readPng(filePath) {
  const data = fs.readFileSync(filePath);
  return PNG.sync.read(data);
}

/**
 * Parses a PNG from a Buffer (for in-memory Figma references).
 */
function readPngFromBuffer(buffer) {
  return PNG.sync.read(buffer);
}

/**
 * Pads the smaller image to match the larger image's dimensions with a white
 * background so pixelmatch can compare images of different sizes without error.
 */
function normalizeSize(img1, img2) {
  const width = Math.max(img1.width, img2.width);
  const height = Math.max(img1.height, img2.height);

  function padImage(img, targetWidth, targetHeight) {
    if (img.width === targetWidth && img.height === targetHeight) return img;
    const padded = new PNG({ width: targetWidth, height: targetHeight });
    for (let i = 0; i < padded.data.length; i += 4) {
      padded.data[i] = 255;
      padded.data[i + 1] = 255;
      padded.data[i + 2] = 255;
      padded.data[i + 3] = 255;
    }
    PNG.bitblt(img, padded, 0, 0, img.width, img.height, 0, 0);
    return padded;
  }

  return {
    img1: padImage(img1, width, height),
    img2: padImage(img2, width, height),
    width,
    height,
  };
}

const results = {};

for (const label of labels) {
  const figmaPath = path.join(visualDir, `figma-${label}.png`);
  const componentPath = path.join(visualDir, `component-${label}.png`);
  const diffPath = path.join(visualDir, `diff-${label}.png`);

  if (!fs.existsSync(componentPath)) {
    console.warn(`⚠ Skipping ${label} — no component screenshot found at ${componentPath}`);
    results[label] = { status: 'skipped', reason: 'No component screenshot' };
    continue;
  }

  try {
    // Use in-memory buffer when --figma-url was provided, otherwise read from disk
    const figmaImg = figmaBuffers[label]
      ? readPngFromBuffer(figmaBuffers[label])
      : readPng(figmaPath);
    const componentImg = readPng(componentPath);

    const { img1, img2, width, height } = normalizeSize(figmaImg, componentImg);
    const diff = new PNG({ width, height });

    const mismatchedPixels = pixelmatch(
      img1.data,
      img2.data,
      diff.data,
      width,
      height,
      {
        threshold: 0.15,           // tolerance for anti-aliasing
        includeAA: false,          // exclude anti-aliased pixels from diff count
        alpha: 0.3,                // transparency of unchanged pixels in diff overlay
        diffColor: [255, 0, 0],    // highlight differences in red
        diffColorAlt: [0, 255, 0], // alternate color for anti-aliased pixels
      }
    );

    const totalPixels = width * height;
    const similarity = ((1 - mismatchedPixels / totalPixels) * 100).toFixed(2);

    fs.writeFileSync(diffPath, PNG.sync.write(diff));

    let verdict;
    if (parseFloat(similarity) >= 95) {
      verdict = 'PASS';
    } else if (parseFloat(similarity) >= 85) {
      verdict = 'WARN';
    } else {
      verdict = 'FAIL';
    }

    results[label] = {
      status: verdict,
      similarity: `${similarity}%`,
      mismatchedPixels,
      totalPixels,
      diffImage: `diff-${label}.png`,
      figmaSize: { width: figmaImg.width, height: figmaImg.height },
      componentSize: { width: componentImg.width, height: componentImg.height },
      normalizedSize: { width, height },
    };

    console.log(`${label}: ${similarity}% similar (${verdict}) — ${mismatchedPixels} mismatched pixels`);
  } catch (err) {
    console.error(`✗ Error processing ${label}:`, err.message);
    results[label] = { status: 'error', reason: err.message };
  }
}

const summaryPath = path.join(visualDir, 'visual-summary.json');
fs.writeFileSync(summaryPath, JSON.stringify(results, null, 2));
console.log(`\nSummary written to ${summaryPath}`);
