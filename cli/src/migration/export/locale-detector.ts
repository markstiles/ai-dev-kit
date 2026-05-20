/**
 * Locale detector — auto-detect available locales from a website.
 *
 * Detection strategies (checked in order):
 *   1. `<link rel="alternate" hreflang="...">` tags (most reliable)
 *   2. `<meta http-equiv="content-language">` or `<html lang="...">`
 *   3. Language selector links in the page (nav elements with locale-like hrefs)
 *   4. URL path patterns matching known locale codes
 *
 * Returns detected locales with their URL strategy (path prefix or subdomain).
 */

import axios from 'axios';
import * as cheerio from 'cheerio';
import type { LocaleInfo, LocaleStrategy } from '../types';

type CheerioRoot = ReturnType<typeof cheerio.load>;

export interface LocaleDetectionResult {
  /** Detected locale strategy */
  strategy: LocaleStrategy;
  /** Detected locales with path/subdomain info */
  locales: LocaleInfo[];
}

/** Known locale code pattern: 2-letter lang, optional region */
const LOCALE_PATTERN = /^[a-z]{2}(?:-[a-z]{2,3})?$/i;

/**
 * Detect locales from a website by fetching the homepage and analyzing HTML.
 * @param baseUrl Full URL with protocol, e.g. "https://www.driscolls.eu"
 */
export async function detectLocales(baseUrl: string): Promise<LocaleDetectionResult> {
  const response = await axios.get(baseUrl, {
    timeout: 15000,
    headers: { 'User-Agent': 'VXA-Migration-Bot/1.0' },
    maxRedirects: 5,
  });

  const $ = cheerio.load(response.data);
  const parsedUrl = new URL(baseUrl);

  // Strategy 1: hreflang link tags
  const hreflangResult = detectFromHreflang($, parsedUrl);
  if (hreflangResult.locales.length > 0) {
    return hreflangResult;
  }

  // Strategy 2: language selector links
  const selectorResult = detectFromLanguageSelector($, parsedUrl);
  if (selectorResult.locales.length > 0) {
    return selectorResult;
  }

  // Strategy 3: html lang attribute as fallback
  const htmlLang = $('html').attr('lang');
  if (htmlLang && LOCALE_PATTERN.test(htmlLang)) {
    return {
      strategy: 'none',
      locales: [{ code: normalizeLocaleCode(htmlLang), detected: true }],
    };
  }

  return { strategy: 'none', locales: [] };
}

/**
 * Detect locales from `<link rel="alternate" hreflang="...">` tags.
 */
function detectFromHreflang($: CheerioRoot, baseUrl: URL): LocaleDetectionResult {
  const locales: LocaleInfo[] = [];
  let strategy: LocaleStrategy = 'none';

  $('link[rel="alternate"][hreflang]').each((_, el) => {
    const hreflang = $(el).attr('hreflang');
    const href = $(el).attr('href');
    if (!hreflang || !href || hreflang === 'x-default') return;

    const code = normalizeLocaleCode(hreflang);
    if (!LOCALE_PATTERN.test(code)) return;

    // Determine strategy from href
    try {
      const linkUrl = new URL(href, baseUrl.origin);
      const localeInfo: LocaleInfo = { code, detected: true };

      if (linkUrl.hostname !== baseUrl.hostname) {
        // Subdomain strategy
        const sub = linkUrl.hostname.replace(`.${baseUrl.hostname.replace(/^www\./, '')}`, '').replace(/^www\./, '');
        if (sub && sub !== linkUrl.hostname) {
          strategy = 'subdomain';
          localeInfo.subdomain = sub;
        }
      } else {
        // Path strategy — extract the locale prefix from the path
        const pathMatch = linkUrl.pathname.match(/^\/([a-z]{2}(?:-[a-z]{2,3})?)(?:\/|$)/i);
        if (pathMatch) {
          strategy = 'path';
          localeInfo.pathPrefix = `/${pathMatch[1].toLowerCase()}`;
        }
      }

      // Avoid duplicates
      if (!locales.find((l) => l.code === code)) {
        locales.push(localeInfo);
      }
    } catch {
      // Invalid URL, skip
    }
  });

  return { strategy, locales };
}

/**
 * Detect locales from language selector patterns in the page.
 * Looks for nav/dropdown elements with links containing locale-like paths.
 */
function detectFromLanguageSelector($: CheerioRoot, baseUrl: URL): LocaleDetectionResult {
  const locales: LocaleInfo[] = [];
  let strategy: LocaleStrategy = 'none';

  // Common selectors for language switchers
  const selectors = [
    '[class*="language"] a',
    '[class*="lang-switch"] a',
    '[class*="locale"] a',
    '[id*="language"] a',
    'nav [hreflang]',
    '[data-language] a',
    '[aria-label*="language"] a',
    '[aria-label*="Language"] a',
  ];

  for (const selector of selectors) {
    $(selector).each((_, el) => {
      const href = $(el).attr('href');
      const hreflang = $(el).attr('hreflang');

      if (hreflang && LOCALE_PATTERN.test(hreflang)) {
        const code = normalizeLocaleCode(hreflang);
        if (!locales.find((l) => l.code === code)) {
          locales.push({ code, detected: true });
        }
        return;
      }

      if (!href) return;

      try {
        const linkUrl = new URL(href, baseUrl.origin);
        // Check for locale path prefix
        const pathMatch = linkUrl.pathname.match(/^\/([a-z]{2}(?:-[a-z]{2,3})?)(?:\/|$)/i);
        if (pathMatch) {
          const code = normalizeLocaleCode(pathMatch[1]);
          if (!locales.find((l) => l.code === code)) {
            strategy = 'path';
            locales.push({ code, pathPrefix: `/${pathMatch[1].toLowerCase()}`, detected: true });
          }
        }
      } catch {
        // Invalid URL, skip
      }
    });

    if (locales.length > 0) break; // Found a working selector
  }

  return { strategy, locales };
}

/** Normalize a locale code to lowercase with dash separator */
function normalizeLocaleCode(code: string): string {
  return code.toLowerCase().replace(/_/g, '-');
}
