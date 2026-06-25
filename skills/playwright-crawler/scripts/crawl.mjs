#!/usr/bin/env node
/**
 * Generic Playwright site crawler — zero LLM tokens.
 * Pool-based concurrency, retry backoff, skip logic.
 *
 * Usage:
 *   # Lesson pages shortcut (--site-root + --locale auto-configure everything):
 *   node crawl.mjs --site-root <dir> --locale <code> [options]
 *
 *   # Crawl from a local listing HTML file:
 *   node crawl.mjs --base-url <url> --out-dir <dir> \
 *     --discover listing --listing-file <path> \
 *     [--link-selector <css>] [--link-pattern <str>] [--link-depth <n>] [options]
 *
 *   # Crawl from a sitemap:
 *   node crawl.mjs --base-url <url> --out-dir <dir> \
 *     --discover sitemap --sitemap-url <url> [--url-pattern <regex>] [options]
 *
 *   # Crawl from a URL list file (one URL per line):
 *   node crawl.mjs --base-url <url> --out-dir <dir> \
 *     --discover urls --url-file <path> [options]
 */

import { chromium } from 'playwright';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { load } from 'cheerio';

// ---------------------------------------------------------------------------
// Arg parsing
// ---------------------------------------------------------------------------

function printUsage() {
  console.log(`
Usage:

  Lesson pages shortcut:
    node crawl.mjs --site-root <dir> --locale <code> [options]

  From a local listing HTML file:
    node crawl.mjs --base-url <url> --out-dir <dir> --discover listing
      --listing-file <path> [--link-selector <css>] [--link-pattern <str>]
      [--link-depth <n>] [--strip-prefix <str>] [options]

  From a sitemap:
    node crawl.mjs --base-url <url> --out-dir <dir> --discover sitemap
      --sitemap-url <url> [--url-pattern <regex>] [--strip-prefix <str>] [options]

  From a URL list file (one URL per line):
    node crawl.mjs --base-url <url> --out-dir <dir> --discover urls
      --url-file <path> [--strip-prefix <str>] [options]

Common options:
  --wait-for <selector>     CSS selector confirming real content (default: body)
  --min-size <bytes>        Minimum file size for valid-content check (default: 50000)
  --concurrency <n>         Parallel page slots (default: 2, max: 4)
  --accept-language <lang>  Accept-Language header (default: en-GB)
  --strip-prefix <str>      Strip this prefix from URL path when building output path
  --overwrite               Re-crawl files that already have valid content
  --help                    Show this message
`.trim());
}

function parseArgs(argv) {
  const opts = {
    // discovery
    discover: null,
    baseUrl: null,
    outDir: null,
    listingFile: null,
    linkSelector: 'a[href]',
    linkPattern: null,
    linkDepth: null,
    sitemapUrl: null,
    urlPattern: null,
    urlFile: null,
    stripPrefix: null,
    // lesson shortcut
    siteRoot: null,
    locale: null,
    // crawl behaviour
    waitFor: null,
    minSize: 50_000,
    concurrency: 2,
    acceptLanguage: 'en-GB',
    overwrite: false,
  };

  for (let i = 0; i < argv.length; i++) {
    switch (argv[i]) {
      case '--discover':        opts.discover       = argv[++i]; break;
      case '--base-url':        opts.baseUrl        = argv[++i]; break;
      case '--out-dir':         opts.outDir         = argv[++i]; break;
      case '--listing-file':    opts.listingFile    = argv[++i]; break;
      case '--link-selector':   opts.linkSelector   = argv[++i]; break;
      case '--link-pattern':    opts.linkPattern    = argv[++i]; break;
      case '--link-depth':      opts.linkDepth      = parseInt(argv[++i], 10); break;
      case '--sitemap-url':     opts.sitemapUrl     = argv[++i]; break;
      case '--url-pattern':     opts.urlPattern     = argv[++i]; break;
      case '--url-file':        opts.urlFile        = argv[++i]; break;
      case '--strip-prefix':    opts.stripPrefix    = argv[++i]; break;
      case '--site-root':       opts.siteRoot       = argv[++i]; break;
      case '--locale':          opts.locale         = argv[++i]; break;
      case '--wait-for':        opts.waitFor        = argv[++i]; break;
      case '--min-size':        opts.minSize        = parseInt(argv[++i], 10); break;
      case '--concurrency':     opts.concurrency    = Math.min(4, parseInt(argv[++i], 10)); break;
      case '--accept-language': opts.acceptLanguage = argv[++i]; break;
      case '--overwrite':       opts.overwrite      = true; break;
      case '--help': case '-h': opts.help           = true; break;
      default: throw new Error(`Unknown argument: ${argv[i]}`);
    }
  }
  return opts;
}

function applyLessonShortcut(opts) {
  if (!opts.siteRoot || !opts.locale) return;
  const siteRoot = resolve(opts.siteRoot);
  const locale   = opts.locale;
  opts.outDir       ??= join(siteRoot, 'locales', locale, 'html');
  opts.baseUrl      ??= 'https://www.forex.com';
  opts.discover     ??= 'listing';
  opts.listingFile  ??= join(siteRoot, 'locales', locale, 'html', 'trading-academy', 'courses.html');
  opts.linkPattern  ??= '/trading-academy/courses/';
  opts.linkDepth    ??= 5;
  opts.stripPrefix  ??= `/${locale}`;
  opts.waitFor      ??= 'h1.field-lessonname';
}

function assertOpts(opts) {
  if (!opts.baseUrl)  throw new Error('--base-url is required');
  if (!opts.outDir)   throw new Error('--out-dir is required');
  if (!opts.discover) throw new Error('--discover is required (listing|sitemap|urls)');
  if (!['listing', 'sitemap', 'urls'].includes(opts.discover)) {
    throw new Error(`--discover must be one of: listing, sitemap, urls`);
  }
  if (opts.discover === 'listing' && !opts.listingFile) throw new Error('--listing-file is required with --discover listing');
  if (opts.discover === 'sitemap' && !opts.sitemapUrl)  throw new Error('--sitemap-url is required with --discover sitemap');
  if (opts.discover === 'urls'    && !opts.urlFile)     throw new Error('--url-file is required with --discover urls');
  opts.waitFor ??= 'body';
}

// ---------------------------------------------------------------------------
// URL discovery
// ---------------------------------------------------------------------------

function discoverFromListing(opts) {
  if (!existsSync(opts.listingFile)) {
    throw new Error(`Listing file not found: ${opts.listingFile}`);
  }
  const html = readFileSync(opts.listingFile, 'utf8');
  const $ = load(html);
  const base = opts.baseUrl.replace(/\/$/, '');
  const seen = new Set();
  const urls = [];

  $(opts.linkSelector).each((_, el) => {
    let href = $(el).attr('href') || '';
    if (href.startsWith(base)) href = href.slice(base.length);
    if (!href.startsWith('/')) return;
    if (opts.linkPattern && !href.includes(opts.linkPattern)) return;
    if (opts.linkDepth !== null) {
      const depth = href.replace(/\/$/, '').split('/').filter(Boolean).length;
      if (depth !== opts.linkDepth) return;
    }
    if (seen.has(href)) return;
    seen.add(href);
    urls.push(base + href);
  });

  return urls;
}

async function discoverFromSitemap(opts) {
  const res = await fetch(opts.sitemapUrl);
  if (!res.ok) throw new Error(`Failed to fetch sitemap: ${res.status} ${opts.sitemapUrl}`);
  const xml = await res.text();
  const $ = load(xml, { xmlMode: true });
  const pattern = opts.urlPattern ? new RegExp(opts.urlPattern) : null;
  const urls = [];
  $('loc').each((_, el) => {
    const url = $(el).text().trim();
    if (pattern && !pattern.test(url)) return;
    urls.push(url);
  });
  return urls;
}

function discoverFromUrlFile(opts) {
  if (!existsSync(opts.urlFile)) throw new Error(`URL file not found: ${opts.urlFile}`);
  return readFileSync(opts.urlFile, 'utf8')
    .split('\n')
    .map(l => l.trim())
    .filter(l => l && !l.startsWith('#'));
}

async function discoverUrls(opts) {
  switch (opts.discover) {
    case 'listing': return discoverFromListing(opts);
    case 'sitemap': return await discoverFromSitemap(opts);
    case 'urls':    return discoverFromUrlFile(opts);
  }
}

// ---------------------------------------------------------------------------
// Output path
// ---------------------------------------------------------------------------

function urlToOutputPath(url, baseUrl, outDir, stripPrefix) {
  const base = baseUrl.replace(/\/$/, '');
  let path = url.startsWith(base) ? url.slice(base.length) : new URL(url).pathname;
  if (stripPrefix) {
    const escaped = stripPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    path = path.replace(new RegExp(`^${escaped}`), '');
  }
  path = path.replace(/\/$/, '') || '/index';
  return join(resolve(outDir), path.replace(/^\//, '') + '.html');
}

// ---------------------------------------------------------------------------
// Valid-content check
// ---------------------------------------------------------------------------

function hasValidContent(filePath, waitFor, minSize) {
  if (!existsSync(filePath)) return false;
  try {
    const content = readFileSync(filePath, 'utf8');
    if (content.length < minSize) return false;
    // Extract the last meaningful token from the selector for a simple string check
    const token = waitFor.split(/[.\s[:#>+~]/).filter(Boolean).pop();
    return token ? content.includes(token) : true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Crawler
// ---------------------------------------------------------------------------

const RETRY_DELAYS_MS = [8_000, 15_000, 30_000];

async function crawlOne(page, { url, outputPath, waitFor }, label) {
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await page.waitForSelector(waitFor, { timeout: 15_000 });
      const html = await page.content();
      mkdirSync(dirname(outputPath), { recursive: true });
      writeFileSync(outputPath, html, 'utf8');
      console.log(`  ✓ ${label}  ${url}  (${Math.round(html.length / 1024)}KB)`);
      return { url, status: 'ok' };
    } catch (err) {
      const isLast  = attempt === RETRY_DELAYS_MS.length;
      const delay   = RETRY_DELAYS_MS[attempt];
      if (isLast) {
        console.log(`  ✗ ${label}  ${url}  — gave up (${err.message.split('\n')[0]})`);
        return { url, status: 'failed', error: err.message.split('\n')[0] };
      }
      const reason = err.message.includes('Timeout') ? 'BLOCKED/timeout' : err.message.split('\n')[0];
      console.log(`  ↺ ${label}  ${url}  — ${reason}, retry ${attempt + 1} in ${delay / 1000}s`);
      await new Promise(r => setTimeout(r, delay));
    }
  }
}

async function runPool(tasks, concurrency, worker) {
  let idx = 0;
  const results = new Array(tasks.length);
  async function slot(si) {
    while (idx < tasks.length) {
      const i = idx++;
      results[i] = await worker(tasks[i], i, si);
    }
  }
  await Promise.all(Array.from({ length: concurrency }, (_, si) => slot(si)));
  return results;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  if (opts.help) { printUsage(); process.exit(0); }

  applyLessonShortcut(opts);

  try {
    assertOpts(opts);
  } catch (err) {
    console.error(`Error: ${err.message}`);
    printUsage();
    process.exit(1);
  }

  const allUrls = await discoverUrls(opts).catch(err => {
    console.error(`Discovery failed: ${err.message}`);
    process.exit(1);
  });
  console.log(`Discovered ${allUrls.length} URLs via ${opts.discover}`);

  const tasks = [];
  let skipped = 0;
  for (const url of allUrls) {
    const outputPath = urlToOutputPath(url, opts.baseUrl, opts.outDir, opts.stripPrefix);
    if (!opts.overwrite && hasValidContent(outputPath, opts.waitFor, opts.minSize)) {
      skipped++;
      continue;
    }
    tasks.push({ url, outputPath, waitFor: opts.waitFor });
  }

  if (skipped > 0) console.log(`Skipping ${skipped} already-valid files (use --overwrite to re-crawl)`);
  if (tasks.length === 0) { console.log('Nothing to crawl.'); process.exit(0); }
  console.log(`Crawling ${tasks.length} pages  (concurrency=${opts.concurrency}, wait-for="${opts.waitFor}")\n`);

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    locale: opts.acceptLanguage.split(',')[0].trim(),
    extraHTTPHeaders: { 'Accept-Language': opts.acceptLanguage },
  });

  const total = tasks.length;
  const pages = await Promise.all(Array.from({ length: opts.concurrency }, () => context.newPage()));

  const results = await runPool(tasks, opts.concurrency, async (task, i, si) => {
    const label = `[${String(i + 1).padStart(String(total).length)}/${total}]`;
    return crawlOne(pages[si], task, label);
  });

  await browser.close();

  const ok     = results.filter(r => r?.status === 'ok').length;
  const failed = results.filter(r => r?.status === 'failed').length;
  console.log(`\nDone: ${ok} saved, ${failed} failed, ${skipped} skipped`);

  if (failed > 0) {
    console.log('\nFailed URLs:');
    results.filter(r => r?.status === 'failed').forEach(r => console.log(`  ${r.url}  (${r.error})`));
    process.exit(1);
  }
}

main().catch(err => { console.error(err); process.exit(1); });
