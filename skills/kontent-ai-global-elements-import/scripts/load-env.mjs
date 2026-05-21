/**
 * load-env.mjs
 * Loads .vscode/.env into process.env before any env var reads.
 *
 * Resolution order:
 *   1. process.cwd()/.vscode/.env   — works when invoked from the workspace root (primary)
 *   2. Walk up __dirname tree        — fallback for nested invocations
 *
 * Exits with a clear, actionable error if the file cannot be found.
 *
 * Import this module FIRST in any entry-point script:
 *   import './load-env.mjs';
 */

import { existsSync, readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

function findEnvFile() {
  // 1. Check process.cwd() — works when run from the workspace root
  const cwdCandidate = join(process.cwd(), '.vscode', '.env');
  if (existsSync(cwdCandidate)) return cwdCandidate;

  // 2. Walk up from __dirname — fallback for other invocation patterns
  let dir = dirname(fileURLToPath(import.meta.url));
  while (true) {
    const candidate = join(dir, '.vscode', '.env');
    if (existsSync(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) break; // reached filesystem root
    dir = parent;
  }

  return null;
}

const envFile = findEnvFile();

if (!envFile) {
  console.error(
    '\nERROR: .vscode/.env not found.\n\n' +
    'To fix:\n' +
    '  1. Copy .vscode/.env.example to .vscode/.env\n' +
    '  2. Fill in the required values\n' +
    '\nRun scripts from the workspace root so .vscode/.env can be located.\n'
  );
  process.exit(1);
}

// Parse and inject into process.env.
// Skips blank lines and comments. Does NOT override existing shell env vars.
for (const line of readFileSync(envFile, 'utf-8').split('\n')) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) continue;
  const eqIdx = trimmed.indexOf('=');
  if (eqIdx === -1) continue;
  const key = trimmed.slice(0, eqIdx).trim();
  const value = trimmed.slice(eqIdx + 1).trim();
  if (key && !(key in process.env)) {
    process.env[key] = value;
  }
}
