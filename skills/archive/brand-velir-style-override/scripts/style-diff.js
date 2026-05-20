/**
 * style-diff.js
 * Compares computed CSS of a target element between velir.com and localhost:3000.
 *
 * Usage:
 *   Set VELIR_SELECTOR and LOCAL_SELECTOR below, then:
 *   Set-Location $env:TEMP; node path/to/style-diff.js
 *
 * VELIR_SELECTOR  - CSS selector that matches the element on velir.com
 * LOCAL_SELECTOR  - CSS selector that matches the same element on localhost:3000
 * MATCH_TEXT      - Optional: text content to find the element when selectors would be ambiguous
 */

const { chromium } = require('./node_modules/playwright');

// ---- CONFIGURE THESE ----
const VELIR_SELECTOR  = 'h2.text-banner__title';   // selector on velir.com
const LOCAL_SELECTOR  = '.brand-velir [data-component="RichText"] h2';  // selector on localhost
const MATCH_TEXT      = 'Digital Transformation';  // first unique words in section (or '')
// --------------------------

const CHROMIUM_EXE = 'C:/Users/danield/AppData/Local/ms-playwright/chromium-1217/chrome-win64/chrome.exe';

const PROPS = [
  'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing',
  'color', 'backgroundColor',
  'paddingTop', 'paddingBottom', 'paddingLeft', 'paddingRight',
  'marginTop', 'marginBottom',
  'borderRadius', 'borderTopLeftRadius',
  'textDecoration', 'textTransform',
  'display', 'alignSelf',
];

async function getStyles(page, selector, matchText) {
  return page.evaluate(({ sel, text, props }) => {
    let el = document.querySelector(sel);
    if (!el && text) {
      // Fallback: find by heading text
      const all = [...document.querySelectorAll('h1,h2,h3,h4,p,a,span')];
      el = all.find(e => e.textContent.trim().startsWith(text));
    }
    if (!el) return { error: `No element matched selector "${sel}"` };
    const cs = window.getComputedStyle(el);
    const result = {};
    props.forEach(p => { result[p] = cs[p]; });
    result.__tag = el.tagName;
    result.__class = String(el.className || '').substring(0, 80);
    return result;
  }, { sel: selector, text: matchText, props: PROPS });
}

(async () => {
  const browser = await chromium.launch({ executablePath: CHROMIUM_EXE });

  const [velirPage, localPage] = await Promise.all([
    browser.newPage(),
    browser.newPage(),
  ]);
  await Promise.all([
    velirPage.setViewportSize({ width: 1280, height: 900 }),
    localPage.setViewportSize({ width: 1280, height: 900 }),
  ]);

  console.log('Loading both sites...');
  await Promise.all([
    velirPage.goto('https://www.velir.com', { waitUntil: 'networkidle', timeout: 30000 }),
    localPage.goto('http://localhost:3000', { waitUntil: 'domcontentloaded', timeout: 60000 }),
  ]);

  const [velirStyles, localStyles] = await Promise.all([
    getStyles(velirPage, VELIR_SELECTOR, MATCH_TEXT),
    getStyles(localPage, LOCAL_SELECTOR, MATCH_TEXT),
  ]);

  await browser.close();

  if (velirStyles.error) { console.error('velir.com:', velirStyles.error); process.exit(1); }
  if (localStyles.error) { console.error('localhost:', localStyles.error); process.exit(1); }

  console.log('\nElement matched:');
  console.log('  velir.com  ->', velirStyles.__tag + (velirStyles.__class ? '.' + velirStyles.__class : ''));
  console.log('  localhost  ->', localStyles.__tag + (localStyles.__class ? '.' + localStyles.__class : ''));

  console.log('\n--- DIFFERENCES (velir.com vs localhost) ---');
  let diffs = 0;
  PROPS.forEach(prop => {
    const v = velirStyles[prop];
    const l = localStyles[prop];
    if (v !== l) {
      console.log(`  ${prop}:`);
      console.log(`    velir.com : ${v}`);
      console.log(`    localhost : ${l}`);
      diffs++;
    }
  });

  if (diffs === 0) {
    console.log('  (no differences found -- element may already match)');
  } else {
    console.log(`\n${diffs} propert${diffs === 1 ? 'y differs' : 'ies differ'}. Write overrides only for the above.`);
  }
})().catch(e => { console.error(e.message); process.exit(1); });
