import fs from 'fs';
import path from 'path';

const LOG_DIR = path.resolve(__dirname, '..', '..', 'logs');
const LOG_FILE = path.join(LOG_DIR, 'authoring.log');

function ensureLogDir(): void {
  if (!fs.existsSync(LOG_DIR)) {
    fs.mkdirSync(LOG_DIR, { recursive: true });
  }
}

function timestamp(): string {
  return new Date().toISOString();
}

function formatValue(value: unknown): string {
  if (value === undefined || value === null) return String(value);
  if (typeof value === 'string') return value;
  return JSON.stringify(value, null, 2);
}

function writeLine(line: string): void {
  ensureLogDir();
  fs.appendFileSync(LOG_FILE, line + '\n', 'utf8');
}

/**
 * Log an operation call with its parameters.
 */
export function logOperation(fn: string, params: Record<string, unknown>): void {
  writeLine(`[${timestamp()}] CALL ${fn}`);
  for (const [key, val] of Object.entries(params)) {
    if (val !== undefined) {
      writeLine(`  ${key}: ${formatValue(val)}`);
    }
  }
}

/**
 * Log a decision point — a branch the code took with reasoning.
 */
export function logDecision(fn: string, decision: string, detail?: string): void {
  writeLine(`[${timestamp()}] DECISION ${fn} — ${decision}`);
  if (detail) {
    writeLine(`  ${detail}`);
  }
}

/**
 * Log the result of an operation.
 */
export function logResult(fn: string, result: Record<string, unknown>): void {
  writeLine(`[${timestamp()}] RESULT ${fn}`);
  for (const [key, val] of Object.entries(result)) {
    if (val !== undefined) {
      writeLine(`  ${key}: ${formatValue(val)}`);
    }
  }
  writeLine('');
}

/**
 * Log an error that occurred during an operation.
 */
export function logError(fn: string, error: Error): void {
  writeLine(`[${timestamp()}] ERROR ${fn} — ${error.message}`);
  writeLine('');
}
