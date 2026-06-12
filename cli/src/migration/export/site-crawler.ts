/**
 * Site crawler — TypeScript port of the Python Selenium scraper.
 *
 * Features:
 *   - Sitemap.xml parsing for initial URL discovery (optional — falls back to homepage)
 *   - Recursive link extraction from crawled pages
 *   - Static page fetching via HTTP
 *   - Implicit resumability: checks if files already exist on disk before
 *     fetching. A stopped crawl picks up where it left off because existing
 *     files are read for link discovery but never re-downloaded.
 *   - External link filtering
 *   - File extension filtering (PDFs, images, etc.)
 *   - Force mode: wipes existing data and re-crawls from scratch
 *
 * Output directories are created on demand — only the subfolders that
 * receive data actually appear on disk:
 *   data/<locale>/
 *     html/         — HTML page files (created when pages are crawled)
 *     media/        — images, documents, video (created when media is downloaded)
 *
 * JS-rendered pages & screenshots:
 *   The Content Migration agent handles dynamic pages via the Playwright MCP
 *   server (browser_navigate, browser_take_screenshot, browser_snapshot).
 *   This crawler provides the static-fetch path and all the link/media
 *   extraction logic that the agent orchestrates around.
 */

import fs from 'fs';
import path from 'path';
import axios from 'axios';
import * as cheerio from 'cheerio';
import type { ExportLocaleSummary } from '../types';

// ─── Types ───────────────────────────────────────────────────────────────────

export interface CrawlConfig {
  /** Site domain with protocol, e.g. "https://www.example.com" */
  domain: string;
  /** URL path prefix filter, e.g. "/fr-be" */
  pathPrefix: string;
  /** Site-relative path patterns that must be included, e.g. ["/glossary", "/glossary/*"] */
  includePathPatterns?: string[];
  /** Site-relative seed paths to enqueue when the crawl should start below the locale root */
  seedPaths?: string[];
  /** Site-relative path patterns that should never be enqueued for crawl */
  ignorePathPatterns?: string[];
  /** Local folder to save output (locale-level, e.g. migration/<site>/data/<locale>) */
  outputDir: string;
  /** Download media assets (images, documents) */
  downloadMedia: boolean;
  /** Max concurrent page fetches */
  concurrency: number;
  /** Page load timeout in ms */
  timeout: number;
  /** When true, delete existing data and re-crawl from scratch */
  force?: boolean;
  /** Custom fetch function. Provide this to use Playwright (or other mechanism) instead of Axios. */
  fetchFn?: (url: string, timeout: number) => Promise<string | null>;
  /** Progress callback */
  onProgress?: (progress: CrawlProgress) => void;
}

export interface CrawlProgress {
  totalLinks: number;
  processedLinks: number;
  currentUrl: string;
  phase: 'sitemap' | 'crawling' | 'media' | 'done';
}

export interface CrawlResult {
  summary: ExportLocaleSummary;
  links: Map<string, LinkStatus>;
  /** Map of urlPath → redirect target URL (relative or absolute) */
  redirects: Map<string, string>;
}

type LinkStatus = 'pending' | 'downloaded' | 'cached' | 'failed' | 'redirected';

const SKIP_EXTENSIONS = new Set([
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  '.zip', '.rar', '.jpg', '.jpeg', '.png', '.gif', '.svg',
  '.mp4', '.mp3', '.wav', '.avi', '.mov',
]);

/** URL path prefixes that should never be crawled as pages (e.g. Sitecore media library) */
const SKIP_PATH_PREFIXES = ['/-/media/', '/-/jssmedia/', '/sitecore/'];

const MEDIA_EXTENSIONS = new Set([
  '.jpg', '.jpeg', '.png', '.gif', '.svg', '.webp', '.avif',
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
]);

// ─── Data Subfolders ─────────────────────────────────────────────────────────

/** Subdirectory names within a locale's output folder (created on demand) */
const DATA_DIRS = {
  html: 'html',
  media: 'media',
} as const;

function getHtmlDir(outputDir: string): string {
  return path.join(outputDir, DATA_DIRS.html);
}

function getMediaDir(outputDir: string): string {
  return path.join(outputDir, DATA_DIRS.media);
}

// ─── Sitemap ─────────────────────────────────────────────────────────────────

/** Fetch and parse sitemap.xml for initial link discovery */
export async function getSitemapLinks(
  domain: string,
  pathPrefix: string,
  ignorePathPatterns: string[] = [],
  includePathPatterns: string[] = [],
): Promise<Map<string, LinkStatus>> {
  const links = new Map<string, LinkStatus>();

  // Try sitemap.xml at the path prefix first, then at the root
  const urls = [
    `${domain}${pathPrefix}/sitemap.xml`,
    ...(pathPrefix ? [`${domain}/sitemap.xml`] : []),
  ];

  for (const sitemapUrl of urls) {
    try {
      const response = await axios.get(sitemapUrl, {
        timeout: 15000,
        headers: { 'User-Agent': 'VXA-Migration-Bot/1.0' },
      });
      const $ = cheerio.load(response.data, { xmlMode: true });

      // Check for sitemap index
      const sitemapRefs: string[] = [];
      $('sitemap loc').each((_, el) => {
        sitemapRefs.push($(el).text().trim());
      });

      // If this is a sitemap index, fetch each child sitemap
      if (sitemapRefs.length > 0) {
        for (const ref of sitemapRefs) {
          try {
            const childResponse = await axios.get(ref, {
              timeout: 15000,
              headers: { 'User-Agent': 'VXA-Migration-Bot/1.0' },
            });
            const child$ = cheerio.load(childResponse.data, { xmlMode: true });
            child$('url loc').each((_, el) => {
              const href = normalizeUrlToPath($(el).text().trim(), domain);
              if (href && shouldIncludePath(href, pathPrefix, ignorePathPatterns, includePathPatterns)) {
                links.set(href, 'pending');
              }
            });
          } catch {
            // Child sitemap failed, continue
          }
        }
      }

      // Parse direct URL entries
      $('url loc').each((_, el) => {
        const href = normalizeUrlToPath($(el).text().trim(), domain);
        if (href && shouldIncludePath(href, pathPrefix, ignorePathPatterns, includePathPatterns)) {
          links.set(href, 'pending');
        }
      });

      if (links.size > 0) break; // Found a working sitemap
    } catch {
      // Sitemap not available at this URL, try next
    }
  }

  return links;
}

/** Normalize an absolute URL to a relative path, returning null for external URLs */
function normalizeUrlToPath(url: string, domain: string): string | null {
  let href = url.trim().replace(/^["']+|["']+$/g, '');

  // Strip query strings and fragments — pages with ?params are treated as the
  // same content as the clean path and would produce invalid filenames on Windows.
  href = href.split('?')[0].split('#')[0];
  if (!href) return null;

  if (href.startsWith('http')) {
    // Accept same-domain absolute URLs (strip the origin), reject external ones
    const httpsDomain = domain.replace(/^http:\/\//, 'https://');
    const httpDomain = httpsDomain.replace('https://', 'http://');
    if (href.startsWith(httpsDomain)) {
      href = href.slice(httpsDomain.length) || '/';
    } else if (href.startsWith(httpDomain)) {
      href = href.slice(httpDomain.length) || '/';
    } else {
      return null; // Truly external URL
    }
  }

  if (!href.startsWith('/')) href = `/${href}`;

  // Reject malformed local paths that create broken crawl targets or invalid filenames.
  if (href.includes('\\') || href.includes('..') || href.slice(1).includes('//') || /[\x00-\x1F\s]/.test(href)) {
    return null;
  }

  return href;
}

function stripPathPrefix(href: string, pathPrefix: string): string {
  if (!pathPrefix) return href;

  const normalizedPrefix = pathPrefix.endsWith('/') && pathPrefix !== '/'
    ? pathPrefix.slice(0, -1)
    : pathPrefix;

  if (href === normalizedPrefix) return '/';
  if (href.startsWith(`${normalizedPrefix}/`)) return href.slice(normalizedPrefix.length) || '/';

  return href;
}

function escapeRegExp(value: string): string {
  return value.replace(/[|\\{}()[\]^$+?.]/g, '\\$&');
}

function matchesIgnorePattern(href: string, pathPrefix: string, ignorePathPatterns: string[]): boolean {
  if (ignorePathPatterns.length === 0) return false;

  const siteRelativeHref = stripPathPrefix(href, pathPrefix);

  return ignorePathPatterns.some((pattern) => {
    const normalizedPattern = pattern.trim();
    if (!normalizedPattern) return false;

    const matcher = new RegExp(`^${escapeRegExp(normalizedPattern).replace(/\*/g, '.*')}$`);
    return matcher.test(siteRelativeHref);
  });
}

function matchesIncludePattern(href: string, pathPrefix: string, includePathPatterns: string[]): boolean {
  if (includePathPatterns.length === 0) return true;

  const siteRelativeHref = stripPathPrefix(href, pathPrefix);

  return includePathPatterns.some((pattern) => {
    const normalizedPattern = pattern.trim();
    if (!normalizedPattern) return false;

    const matcher = new RegExp(`^${escapeRegExp(normalizedPattern).replace(/\*/g, '.*')}$`);
    return matcher.test(siteRelativeHref);
  });
}

/** Check if a path should be included based on the path prefix filter */
function shouldIncludePath(
  href: string,
  pathPrefix: string,
  ignorePathPatterns: string[] = [],
  includePathPatterns: string[] = [],
): boolean {
  if (SKIP_PATH_PREFIXES.some(prefix => href.startsWith(prefix))) return false;
  if (matchesIgnorePattern(href, pathPrefix, ignorePathPatterns)) return false;
  if (!pathPrefix) return true;

  const normalizedPrefix = pathPrefix.endsWith('/') && pathPrefix !== '/'
    ? pathPrefix.slice(0, -1)
    : pathPrefix;

  const withinPrefix = href === normalizedPrefix || href.startsWith(`${normalizedPrefix}/`);
  if (!withinPrefix) return false;

  return matchesIncludePattern(href, pathPrefix, includePathPatterns);
}

function normalizeSeedPath(seedPath: string, pathPrefix: string): string | null {
  const normalizedSeed = String(seedPath || '').trim();
  if (!normalizedSeed) {
    return null;
  }

  if (normalizedSeed.startsWith(pathPrefix || '/')) {
    return normalizedSeed;
  }

  if (!normalizedSeed.startsWith('/')) {
    return pathPrefix ? `${pathPrefix}/${normalizedSeed}`.replace(/\/+/g, '/') : `/${normalizedSeed}`;
  }

  if (!pathPrefix || pathPrefix === '/') {
    return normalizedSeed;
  }

  return `${pathPrefix}${normalizedSeed === '/' ? '' : normalizedSeed}`;
}

function getInitialSeedPaths(pathPrefix: string, seedPaths: string[]): string[] {
  const normalized = seedPaths
    .map((value) => normalizeSeedPath(value, pathPrefix))
    .filter((value): value is string => Boolean(value));

  if (normalized.length > 0) {
    return [...new Set(normalized)];
  }

  return [pathPrefix || '/'];
}

// ─── Link Extraction ─────────────────────────────────────────────────────────

/** Extract internal links from HTML content */
export function extractPageLinks(html: string, domain: string): string[] {
  const $ = cheerio.load(html);
  const links: string[] = [];

  $('a[href]').each((_, el) => {
    let href = $(el).attr('href') || '';
    
    // Clean up rogue quotes or whitespace
    href = href.trim().replace(/^\\?["']+|\\?["']+$/g, '');

    // Skip non-navigable
    if (!href || href.startsWith('tel:') || href.startsWith('mailto:') || href.startsWith('javascript:')) {
      return;
    }

    // Skip external — normalizeUrlToPath handles same-domain absolute URLs
    if (href.startsWith('http')) {
      const httpsDomain = domain.replace(/^http:\/\//, 'https://');
      const httpDomain = httpsDomain.replace('https://', 'http://');
      if (!href.startsWith(httpsDomain) && !href.startsWith(httpDomain)) return;
    }
    if (href.startsWith('www') && !href.startsWith(domain.replace(/^https?:\/\//, ''))) return;

    // Remove anchor fragment
    href = href.split('#')[0];
    if (!href) return;

    // Skip file downloads and Sitecore media/system paths
    const ext = path.extname(href).toLowerCase();
    if (SKIP_EXTENSIONS.has(ext)) return;
    if (SKIP_PATH_PREFIXES.some(prefix => href.startsWith(prefix))) return;

    // Normalize
    const normalized = normalizeUrlToPath(href, domain);
    if (normalized) links.push(normalized);
  });

  return links;
}

/** Extract media URLs (images, documents) from HTML */
export function extractMediaUrls(html: string, domain: string): string[] {
  const $ = cheerio.load(html);
  const urls: string[] = [];

  // Images
  $('img[src]').each((_, el) => {
    const src = $(el).attr('src');
    if (src) urls.push(src);
  });
  $('source[srcset]').each((_, el) => {
    const srcset = $(el).attr('srcset');
    if (srcset) {
      srcset.split(',').forEach((entry) => {
        const url = entry.trim().split(/\s+/)[0];
        if (url) urls.push(url);
      });
    }
  });

  // Documents
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href') || '';
    const ext = path.extname(href).toLowerCase();
    if (MEDIA_EXTENSIONS.has(ext)) urls.push(href);
  });

  // Normalize to absolute URLs
  return urls.map((url) => {
    if (url.startsWith('//')) return `https:${url}`;
    if (url.startsWith('/')) return `${domain}${url}`;
    if (!url.startsWith('http')) return `${domain}/${url}`;
    return url;
  });
}

// ─── Page Fetching ───────────────────────────────────────────────────────────

interface FetchResult {
  html: string;
  redirectedTo?: string;
}

/** Fetch a page statically via HTTP. Detects and records 3xx redirects. */
async function fetchStatic(url: string, timeout: number): Promise<FetchResult | null> {
  try {
    // First request: don't follow redirects so we can detect them
    const probe = await axios.get(url, {
      timeout,
      maxRedirects: 0,
      validateStatus: (s) => s < 400 || (s >= 300 && s < 400),
      headers: { 'User-Agent': 'VXA-Migration-Bot/1.0' },
    });

    if (probe.status >= 300 && probe.status < 400) {
      // It's a redirect — record the Location header but don't save HTML
      const location = probe.headers['location'] as string | undefined;
      return { html: '', redirectedTo: location ?? '' };
    }

    return { html: probe.data as string };
  } catch {
    return null;
  }
}

// ─── File Operations ─────────────────────────────────────────────────────────

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function saveFile(filePath: string, content: string | Buffer): void {
  ensureDir(path.dirname(filePath));
  fs.writeFileSync(filePath, content, typeof content === 'string' ? 'utf-8' : undefined);
}

function fileExists(filePath: string): boolean {
  return fs.existsSync(filePath);
}

function urlToHtmlPath(outputDir: string, urlPath: string, pathPrefix: string): string {
  // Strip the locale path prefix so the file tree starts after it.
  // e.g. pathPrefix="/en-us", urlPath="/en-us/education/topic" → "education/topic"
  // Also defensively strip query strings — they produce invalid filenames on Windows.
  let relative = urlPath.split('?')[0].split('#')[0];
  if (pathPrefix && relative.startsWith(pathPrefix)) {
    relative = relative.slice(pathPrefix.length);
  }
  if (!relative || relative === '/') relative = '/index';
  relative = relative.replace(/\/$/, '');
  if (!relative.startsWith('/')) relative = `/${relative}`;
  return path.join(getHtmlDir(outputDir), `${relative}.html`);
}

// ─── Media Download ──────────────────────────────────────────────────────────

async function downloadMediaFile(url: string, outputDir: string): Promise<boolean> {
  try {
    const urlObj = new URL(url);
    const filePath = path.join(getMediaDir(outputDir), urlObj.pathname);

    if (fileExists(filePath)) return true;

    const response = await axios.get(url, {
      responseType: 'arraybuffer',
      timeout: 30000,
      headers: { 'User-Agent': 'VXA-Migration-Bot/1.0' },
    });

    saveFile(filePath, Buffer.from(response.data));
    return true;
  } catch {
    return false;
  }
}

// ─── Main Crawl ──────────────────────────────────────────────────────────────

/**
 * Crawl a site, downloading HTML and optionally media.
 *
 * Resumability is implicit — not based on a state file. On every run the
 * crawler discovers URLs (sitemap → homepage fallback), then for each URL
 * checks whether its HTML file already exists on disk. Existing files are
 * read for link/media discovery but never re-downloaded, so a stopped crawl
 * naturally continues where it left off.
 *
 * Pass `force: true` to wipe the locale's output directory and re-crawl
 * everything from scratch.
 */
export async function crawlSite(config: CrawlConfig): Promise<CrawlResult> {
  const {
    domain,
    pathPrefix,
    includePathPatterns = [],
    seedPaths = [],
    ignorePathPatterns = [],
    outputDir,
    downloadMedia,
    concurrency,
    timeout,
    force,
    onProgress,
  } = config;

  // Force mode: remove existing data so every file is re-fetched
  if (force) {
    const htmlDir = getHtmlDir(outputDir);
    const mediaDir = getMediaDir(outputDir);
    if (fs.existsSync(htmlDir)) fs.rmSync(htmlDir, { recursive: true });
    if (fs.existsSync(mediaDir)) fs.rmSync(mediaDir, { recursive: true });
  }

  const summary: ExportLocaleSummary = {
    pageCount: 0,
    mediaCount: 0,
    screenshotCount: 0,
    redirectCount: 0,
    errors: [],
  };

  /** Tracks urlPath → redirect target */
  const redirectMap = new Map<string, string>();

  // Phase 1: Discover links from sitemap (or seed with homepage)
  onProgress?.({ totalLinks: 0, processedLinks: 0, currentUrl: 'sitemap.xml', phase: 'sitemap' });
  const links = await getSitemapLinks(domain, pathPrefix, ignorePathPatterns, includePathPatterns);

  if (links.size === 0) {
    // No sitemap available — seed with explicit start paths or the locale homepage.
    for (const seedPath of getInitialSeedPaths(pathPrefix, seedPaths)) {
      links.set(seedPath, 'pending');
    }
  } else {
    for (const seedPath of getInitialSeedPaths(pathPrefix, seedPaths)) {
      if (shouldIncludePath(seedPath, pathPrefix, ignorePathPatterns, includePathPatterns) && !links.has(seedPath)) {
        links.set(seedPath, 'pending');
      }
    }
  }

  // Phase 2: Crawl pages
  const allMediaUrls = new Set<string>();
  let processedCount = 0;

  const processUrl = async (urlPath: string): Promise<void> => {
    if (links.get(urlPath) !== 'pending') return;

    const fullUrl = `${domain}${urlPath}`;
    const htmlPath = urlToHtmlPath(outputDir, urlPath, pathPrefix);

    onProgress?.({
      totalLinks: links.size,
      processedLinks: processedCount,
      currentUrl: fullUrl,
      phase: 'crawling',
    });

    let html: string | null = null;

    // Check if file already exists on disk — skip download, still extract links
    if (fileExists(htmlPath)) {
      html = fs.readFileSync(htmlPath, 'utf-8');
      links.set(urlPath, 'cached');
    } else if (config.fetchFn) {
      // Custom fetch path (e.g. Playwright) — no redirect detection
      html = await config.fetchFn(fullUrl, timeout);

      const jitter = Math.floor(Math.random() * 2000) + 1000;
      await new Promise((resolve) => setTimeout(resolve, jitter));

      if (html) {
        saveFile(htmlPath, html);
        links.set(urlPath, 'downloaded');
        summary.pageCount++;
      } else {
        links.set(urlPath, 'failed');
        summary.errors.push(`Failed to fetch: ${fullUrl}`);
      }
    } else {
      // Default static fetch — detects redirects
      const result = await fetchStatic(fullUrl, timeout);

      const jitter = Math.floor(Math.random() * 2000) + 1000;
      await new Promise((resolve) => setTimeout(resolve, jitter));

      if (result?.redirectedTo !== undefined) {
        // It's a redirect — record it, don't save an HTML file
        redirectMap.set(urlPath, result.redirectedTo);
        links.set(urlPath, 'redirected');
        summary.redirectCount++;
      } else if (result?.html) {
        html = result.html;
        saveFile(htmlPath, html);
        links.set(urlPath, 'downloaded');
        summary.pageCount++;
      } else {
        links.set(urlPath, 'failed');
        summary.errors.push(`Failed to fetch: ${fullUrl}`);
      }
    }

    // Discover new links from page content (whether cached or fresh)
    if (html) {
      const newLinks = extractPageLinks(html, domain);
      for (const link of newLinks) {
        if (!links.has(link) && shouldIncludePath(link, pathPrefix, ignorePathPatterns, includePathPatterns)) {
          links.set(link, 'pending');
        }
      }

      if (downloadMedia) {
        const media = extractMediaUrls(html, domain);
        media.forEach((url) => allMediaUrls.add(url));
      }
    }

    processedCount++;
  };

  const processBatch = async (batch: string[]): Promise<void> => {
    const batchConcurrency = Math.max(1, concurrency || 1);
    for (let index = 0; index < batch.length; index += batchConcurrency) {
      const chunk = batch.slice(index, index + batchConcurrency);
      await Promise.all(chunk.map((urlPath) => processUrl(urlPath)));
    }
  };

  // Process all pending links (recursive discovery)
  let pendingBatch = getPendingLinks(links);
  while (pendingBatch.length > 0) {
    await processBatch(pendingBatch);
    pendingBatch = getPendingLinks(links);
  }

  // Phase 3: Download media (each file checks disk before fetching)
  if (downloadMedia && allMediaUrls.size > 0) {
    let mediaProcessed = 0;
    for (const mediaUrl of allMediaUrls) {
      onProgress?.({
        totalLinks: allMediaUrls.size,
        processedLinks: mediaProcessed,
        currentUrl: mediaUrl,
        phase: 'media',
      });

      const success = await downloadMediaFile(mediaUrl, outputDir);
      if (success) summary.mediaCount++;
      else summary.errors.push(`Failed to download media: ${mediaUrl}`);
      mediaProcessed++;
    }
  }

  // Write redirects.json if any redirects were found
  if (redirectMap.size > 0) {
    const redirectsPath = path.join(outputDir, 'redirects.json');
    const redirectsObj = Object.fromEntries(
      [...redirectMap.entries()].sort(([a], [b]) => a.localeCompare(b))
    );
    fs.writeFileSync(redirectsPath, JSON.stringify(redirectsObj, null, 2), 'utf-8');
  }

  onProgress?.({
    totalLinks: links.size,
    processedLinks: processedCount,
    currentUrl: '',
    phase: 'done',
  });

  return { summary, links, redirects: redirectMap };
}

function getPendingLinks(links: Map<string, LinkStatus>): string[] {
  const pending: string[] = [];
  for (const [url, status] of links) {
    if (status === 'pending') pending.push(url);
  }
  return pending;
}
