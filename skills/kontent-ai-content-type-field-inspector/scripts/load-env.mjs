/**
 * load-env.mjs
 * Loads .vscode/.env into process.env before any env var reads.
 */

import { existsSync, readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

function findEnvFile() {
  const cwdCandidate = join(process.cwd(), '.vscode', '.env');
  if (existsSync(cwdCandidate)) {
    return cwdCandidate;
  }

  let dir = dirname(fileURLToPath(import.meta.url));
  while (true) {
    const candidate = join(dir, '.vscode', '.env');
    if (existsSync(candidate)) {
      return candidate;
    }

    const parent = dirname(dir);
    if (parent === dir) {
      break;
    }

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

for (const line of readFileSync(envFile, 'utf-8').split('\n')) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) {
    continue;
  }

  const eqIndex = trimmed.indexOf('=');
  if (eqIndex === -1) {
    continue;
  }

  const key = trimmed.slice(0, eqIndex).trim();
  const value = trimmed.slice(eqIndex + 1).trim();
  if (key && !(key in process.env)) {
    process.env[key] = value;
  }
}