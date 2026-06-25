---
name: playwright-crawler
description: Zero-LLM-token Playwright site crawler. Pool-based concurrency, retry backoff, skip logic. Supports three discovery modes — listing page, sitemap, or URL file — plus a lesson-pages shortcut for the trading-academy use case.
---

# Playwright Crawler

Saves HTML files using Playwright directly — no agent, no `browser_snapshot`, no LLM cost.

## Prerequisites

Playwright browsers must be installed:
```bash
npx playwright install chromium
```

## Discovery modes

### `listing` — from a local HTML file
Reads a local HTML file, extracts links matching an optional selector, substring pattern, and path depth.

```bash
node ".claude/skills/playwright-crawler/scripts/crawl.mjs" \
  --base-url https://www.forex.com \
  --out-dir .solution/migrations/forex-com/locales/en-uk/html \
  --discover listing \
  --listing-file .solution/migrations/forex-com/locales/en-uk/html/trading-academy/courses.html \
  --link-pattern "/trading-academy/courses/" \
  --link-depth 5 \
  --strip-prefix /en-uk \
  --wait-for "h1.field-lessonname"
```

### `sitemap` — from a sitemap XML
Fetches and parses a sitemap, optionally filtering URLs by regex.

```bash
node ".claude/skills/playwright-crawler/scripts/crawl.mjs" \
  --base-url https://www.forex.com \
  --out-dir .solution/migrations/forex-com/locales/en-uk/html \
  --discover sitemap \
  --sitemap-url https://www.forex.com/sitemap.xml \
  --url-pattern "^https://www\.forex\.com/en-uk/" \
  --strip-prefix /en-uk \
  --wait-for main
```

### `urls` — from a URL list file
Reads a plain text file with one URL per line (lines starting with `#` are ignored).

```bash
node ".claude/skills/playwright-crawler/scripts/crawl.mjs" \
  --base-url https://www.forex.com \
  --out-dir .solution/migrations/forex-com/locales/en-uk/html \
  --discover urls \
  --url-file .solution/migrations/forex-com/url-list.txt \
  --wait-for main
```

## Lesson pages shortcut

When `--site-root` and `--locale` are given without explicit discovery options, the script defaults to the trading-academy lesson use case:

```bash
node ".claude/skills/playwright-crawler/scripts/crawl.mjs" \
  --site-root .solution/migrations/forex-com \
  --locale en-uk
```

This auto-configures:
- `--discover listing`
- `--listing-file {siteRoot}/locales/{locale}/html/trading-academy/courses.html`
- `--link-pattern /trading-academy/courses/`
- `--link-depth 5`
- `--strip-prefix /{locale}`
- `--out-dir {siteRoot}/locales/{locale}/html`
- `--base-url https://www.forex.com`
- `--wait-for h1.field-lessonname`

The `courses.html` listing file must already be saved at that path. If it isn't, crawl it first as a single URL (a fork-agent crawl of one page is acceptable).

## All options

| Flag | Default | Description |
|------|---------|-------------|
| `--discover listing\|sitemap\|urls` | — | Discovery mode (required unless using shortcut) |
| `--base-url <url>` | — | Base URL, e.g. `https://www.forex.com` |
| `--out-dir <dir>` | — | Output directory for HTML files |
| `--listing-file <path>` | — | Local HTML file to parse for links (listing mode) |
| `--link-selector <css>` | `a[href]` | CSS selector for link elements |
| `--link-pattern <str>` | — | Substring filter on href |
| `--link-depth <n>` | — | Filter by exact URL path segment count |
| `--sitemap-url <url>` | — | Sitemap URL to fetch and parse (sitemap mode) |
| `--url-pattern <regex>` | — | Regex filter on sitemap URLs |
| `--url-file <path>` | — | Text file with one URL per line (urls mode) |
| `--strip-prefix <str>` | — | Strip this prefix from URL path before building output file path |
| `--site-root <dir>` | — | Site root for lesson pages shortcut |
| `--locale <code>` | — | Locale for lesson pages shortcut |
| `--wait-for <selector>` | `body` | CSS selector confirming real content is loaded |
| `--min-size <bytes>` | `50000` | Minimum file size for valid-content check |
| `--concurrency <n>` | `2` | Parallel page slots (max 4; keep ≤2 for Cloudflare sites) |
| `--accept-language <lang>` | `en-GB` | Accept-Language header value |
| `--overwrite` | `false` | Re-crawl files that already have valid content |

## Skip logic

A file is considered valid (and skipped) when it exists, is ≥ `--min-size` bytes, and contains the last token of the `--wait-for` selector as a string. Use `--overwrite` to force re-crawl.

## Output path

URL path is mirrored to disk after stripping `--base-url` and any `--strip-prefix`:
- `https://www.forex.com/en-uk/trading-academy/courses/basics/intro/`
- with `--strip-prefix /en-uk` → `{out-dir}/trading-academy/courses/basics/intro.html`

## Retry behaviour

Each URL is attempted up to 4 times with delays of 8s → 15s → 30s. A `--wait-for` selector timeout is treated as a Cloudflare block and triggers a retry.
