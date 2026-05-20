import fs from 'fs';
import path from 'path';
import https from 'https';
import http from 'http';
import { logOperation, logDecision, logResult, logError } from '../logger';

/**
 * Resolve Atlassian API auth headers from environment variables.
 * Uses JIRA_USER_EMAIL + JIRA_API_TOKEN for Basic auth.
 * Returns undefined if neither env var is set.
 */
function resolveAtlassianAuth(): string | undefined {
  const email = process.env.JIRA_USER_EMAIL;
  const token = process.env.JIRA_API_TOKEN;
  if (email && token) {
    return `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`;
  }
  return undefined;
}

/**
 * Check if a URL points to an Atlassian API endpoint.
 */
function isAtlassianUrl(url: string): boolean {
  return url.includes('atlassian.com') || url.includes('atlassian.net');
}

/**
 * Download a file from a URL to a local path.
 *
 * For Atlassian URLs (Jira attachment downloads), auth is resolved automatically
 * from JIRA_USER_EMAIL and JIRA_API_TOKEN environment variables unless an explicit
 * Authorization header is provided.
 *
 * @param url       - The URL to download from
 * @param destPath  - Local destination file path
 * @param headers   - Optional headers (e.g., Authorization)
 * @returns The local file path where the file was saved
 */
export async function downloadFile(
  url: string,
  destPath: string,
  headers?: Record<string, string>
): Promise<string> {
  logOperation('downloadFile', { url: url.substring(0, 80), destPath });

  // Auto-resolve Atlassian auth for Jira attachment URLs
  const effectiveHeaders = { ...(headers || {}) };
  if (isAtlassianUrl(url) && !effectiveHeaders['Authorization'] && !effectiveHeaders['authorization']) {
    const atlassianAuth = resolveAtlassianAuth();
    if (atlassianAuth) {
      effectiveHeaders['Authorization'] = atlassianAuth;
      logDecision('downloadFile', 'Auto-resolved Atlassian auth from JIRA_USER_EMAIL + JIRA_API_TOKEN', url);
    }
  }

  // Ensure destination directory exists
  const destDir = path.dirname(destPath);
  if (!fs.existsSync(destDir)) {
    fs.mkdirSync(destDir, { recursive: true });
  }

  return new Promise((resolve, reject) => {
    const protocol = url.startsWith('https') ? https : http;
    const requestOptions: https.RequestOptions = {
      headers: effectiveHeaders,
      // Allow self-signed certs for local environments
      rejectUnauthorized: false,
    };

    const request = protocol.get(url, requestOptions, (response) => {
      // Follow redirects (301, 302, 307, 308)
      if (response.statusCode && response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
        downloadFile(response.headers.location, destPath, headers)
          .then(resolve)
          .catch(reject);
        return;
      }

      if (response.statusCode && response.statusCode !== 200) {
        const err = new Error(`Download failed with status ${response.statusCode}: ${url}`);
        logError('downloadFile', err);
        reject(err);
        return;
      }

      const fileStream = fs.createWriteStream(destPath);
      response.pipe(fileStream);

      fileStream.on('finish', () => {
        fileStream.close();
        const stats = fs.statSync(destPath);
        logResult('downloadFile', { destPath, size: stats.size });
        resolve(destPath);
      });

      fileStream.on('error', (err) => {
        fs.unlinkSync(destPath);
        logError('downloadFile', err);
        reject(err);
      });
    });

    request.on('error', (err) => {
      logError('downloadFile', err);
      reject(err);
    });
  });
}
