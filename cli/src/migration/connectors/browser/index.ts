import { chromium } from 'playwright-extra';
import type { Browser, BrowserContext, Page } from 'playwright';
import path from 'path';
import type { FetchConnector, ConnectorConfig, ConnectionStatus, FetchResult } from '../types';

export interface BrowserFetchOptions {
  waitUntil?: 'load' | 'domcontentloaded' | 'networkidle';
  timeout?: number;
}

export class BrowserConnector implements FetchConnector {
  readonly type = 'browser';
  readonly name = 'Browser (Playwright Native)';
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;

  constructor(private config: ConnectorConfig) {}

  private async getContext(): Promise<BrowserContext> {
    if (!this.context) {
      const userDataDir = (this.config as unknown as Record<string, string>).userDataDir as string | undefined;
      
      if (userDataDir) {
        const absPath = path.resolve(process.cwd(), userDataDir);
        this.context = await chromium.launchPersistentContext(absPath, {
          headless: false,
          channel: 'msedge'
        });
      } else {
        this.browser = await chromium.launch({ 
          headless: false,
          channel: 'msedge'
        });
        this.context = await this.browser.newContext();
      }
    }
    return this.context;
  }

  async testConnection(): Promise<ConnectionStatus> {
    try {
      const ctx = await this.getContext();
      await ctx.close();
      this.context = null;
      return { connected: true, message: 'Playwright browser ready.' };
    } catch (e) {
      return { connected: false, message: `Failed to launch Playwright: ${e}` };
    }
  }

  async fetch(url: string, options?: Record<string, unknown>): Promise<FetchResult> {
    const opts = options as BrowserFetchOptions | undefined;
    const waitUntil = opts?.waitUntil ?? 'networkidle';
    const timeout = opts?.timeout ?? 30000;

    let page: Page | null = null;
    try {
      const ctx = await this.getContext();
      page = await ctx.newPage();
      let response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout });
      
      // Cloudflare check: title "Just a moment..." or "Attention Required"
      let title = await page.title();
      let wasChallenged = false;
      if (title.includes('Just a moment') || title.includes('Attention Required')) {
        console.log(`Cloudflare challenge detected, waiting up to 60s for manual resolution...`);
        wasChallenged = true;
        // Wait until title changes from the Cloudflare title
        await page.waitForFunction(() => !document.title.includes('Just a moment') && !document.title.includes('Attention Required'), { timeout: 60000 });
        // The page probably reloaded itself, so wait a moment for the real DOM to be ready
        await page.waitForLoadState('domcontentloaded');
      }

      // Add a tiny hard sleep to let SPAs boot
      await page.waitForTimeout(3000);

      const html = await page.content();
      // If we bypassed a challenge, the original response was 403, but the current page is now successful 200.
      const status = wasChallenged ? 200 : (response?.status() ?? 200);
      const isSuccess = status >= 200 && status < 400;

      if (!isSuccess) {
          console.log(`Browser returned HTTP ${status} for ${url}`);
      }

      return {
        success: isSuccess,
        data: html,
        contentType: response?.headers()['content-type'] ?? 'text/html',
        statusCode: status,
        error: isSuccess ? undefined : `HTTP ${status}`
      };
    } catch (error) {
      const err = error as Error;
      console.log(`Browser fetch failed for ${url}: ${err.stack}`);
      return {
        success: false,
        statusCode: 500,
        error: `Browser fetch failed for ${url}: ${err.stack || err.message}`,
      };
    } finally {
      if (page) {
        await page.close().catch(() => {});
      }
    }
  }

  async dispose(): Promise<void> {
    if (this.context) {
      await this.context.close().catch(() => {});
      this.context = null;
    }
    if (this.browser) {
      await this.browser.close().catch(() => {});
      this.browser = null;
    }
  }
}