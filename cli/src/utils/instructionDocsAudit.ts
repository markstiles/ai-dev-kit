/**
 * `vxa audit:instruction-docs` — verifies that the auto-generated design-system
 * instruction docs (`colors.instructions.md`, `typography.instructions.md`,
 * `spacing.instructions.md`) actually contain a row for every token defined in
 * the generated theme CSS. Catches "agent shortcut" regressions where the
 * tokens-phase worker writes a trimmed/sampled doc instead of the full table
 * the SKILL specifies.
 *
 * The expected-row counts are derived from the theme CSS files themselves —
 * no extra inputs.
 */

import fs from 'fs';
import path from 'path';

export interface DocFinding {
  file: string;
  severity: 'error' | 'warn';
  message: string;
}

export interface DocCheck {
  file: string;
  label: string;
  rowCount: number;
  expectedRows: number;
  shortfall: number;
}

export interface InstructionDocsResult {
  docsDir: string;
  themesDir: string;
  checks: DocCheck[];
  findings: DocFinding[];
  ok: boolean;
}

const DEFAULT_BRAND_FILES_RE = /^brand-[ab](?:-(?:dark|light))?\.css$/;

/** A single markdown data row in a `| ... |` table (excludes header + separator). */
function countMarkdownRows(section: string): number {
  const lines = section.split('\n');
  let count = 0;
  let inTable = false;
  let separatorSeen = false;
  for (const raw of lines) {
    const line = raw.trim();
    const isRow = line.startsWith('|') && line.endsWith('|');
    if (!isRow) {
      inTable = false;
      separatorSeen = false;
      continue;
    }
    if (!inTable) {
      inTable = true;
      separatorSeen = false;
      continue; // header
    }
    // Detect the `|---|---|` separator on its own line.
    if (!separatorSeen && /^\|\s*:?-{2,}/.test(line)) {
      separatorSeen = true;
      continue;
    }
    if (separatorSeen) count++;
  }
  return count;
}

/** Slice the doc content into named sections keyed by heading text (## or ### level). */
function splitSections(md: string): Map<string, string> {
  const out = new Map<string, string>();
  const lines = md.split('\n');
  let current = '__preamble__';
  let buf: string[] = [];
  const flush = () => out.set(current, buf.join('\n'));
  for (const line of lines) {
    const m = line.match(/^#{2,3}\s+(.+?)\s*$/);
    if (m) {
      flush();
      current = m[1].trim();
      buf = [];
    } else {
      buf.push(line);
    }
  }
  flush();
  return out;
}

/** All `--vxa-*` declarations in a CSS file, returned as a Set of token names. */
function readVxaTokens(filePath: string, prefixRe: RegExp): Set<string> {
  const txt = fs.readFileSync(filePath, 'utf8');
  const out = new Set<string>();
  const re = /(--vxa-[a-z0-9][a-z0-9-]*)\s*:/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(txt)) !== null) {
    if (prefixRe.test(m[1])) out.add(m[1]);
  }
  return out;
}

function listBrandFiles(themesDir: string): string[] {
  if (!fs.existsSync(themesDir)) return [];
  return fs
    .readdirSync(themesDir)
    .filter((f) => DEFAULT_BRAND_FILES_RE.test(f))
    .map((f) => path.join(themesDir, f))
    .sort();
}

interface CheckColorsInput {
  docPath: string;
  themesDir: string;
}

function checkColors({ docPath, themesDir }: CheckColorsInput): {
  check: DocCheck;
  findings: DocFinding[];
} {
  const findings: DocFinding[] = [];
  const brandFiles = listBrandFiles(themesDir);
  // Expected rows = sum over each brand of (# --vxa-color-* tokens in that brand).
  // (Dark themes redeclare every color in current writer output, so this
  // gives an exact count even if some brand later inherits a subset.)
  let expected = 0;
  for (const f of brandFiles) {
    expected += readVxaTokens(f, /^--vxa-color-/i).size;
  }

  let rowCount = 0;
  if (fs.existsSync(docPath)) {
    const md = fs.readFileSync(docPath, 'utf8');
    const sections = splitSections(md);
    const ref = sections.get('Token Reference') ?? '';
    rowCount = countMarkdownRows(ref);
  } else {
    findings.push({ file: docPath, severity: 'error', message: 'Instruction doc missing.' });
  }

  const shortfall = Math.max(0, expected - rowCount);
  if (rowCount < expected) {
    findings.push({
      file: docPath,
      severity: 'error',
      message: `colors.instructions.md '## Token Reference' has ${rowCount} rows, expected ${expected} (token × mode coverage). Shortfall: ${shortfall}. The SKILL requires every --vxa-color-* token to appear once per theme mode.`,
    });
  }

  return {
    check: {
      file: docPath,
      label: 'colors.instructions.md / Token Reference',
      rowCount,
      expectedRows: expected,
      shortfall,
    },
    findings,
  };
}

interface SectionExpectation {
  /** Markdown section heading, e.g. "Type Scale". */
  section: string;
  /** Regex matching the `--vxa-*` token names that should populate this section. */
  tokenRe: RegExp;
  /** Friendly label for the table. */
  label: string;
}

function checkSectioned(
  docPath: string,
  themesDir: string,
  expectations: SectionExpectation[]
): { checks: DocCheck[]; findings: DocFinding[] } {
  const checks: DocCheck[] = [];
  const findings: DocFinding[] = [];

  if (!fs.existsSync(docPath)) {
    findings.push({ file: docPath, severity: 'error', message: 'Instruction doc missing.' });
    return { checks, findings };
  }

  // Typography & spacing tokens are theme-invariant — counting them in a
  // base (non-dark) brand file is sufficient. Dark themes only redeclare
  // colors, so they would yield 0 matches for typography/spacing scans.
  const brandFiles = listBrandFiles(themesDir);
  const referenceFile =
    brandFiles.find((f) => /brand-[ab]\.css$/.test(path.basename(f))) ?? brandFiles[0];
  if (!referenceFile) {
    findings.push({ file: docPath, severity: 'error', message: `No brand-*.css files found in ${themesDir}.` });
    return { checks, findings };
  }

  const md = fs.readFileSync(docPath, 'utf8');
  const sections = splitSections(md);

  for (const exp of expectations) {
    const expected = readVxaTokens(referenceFile, exp.tokenRe).size;
    const sectionMd = sections.get(exp.section) ?? '';
    const rowCount = countMarkdownRows(sectionMd);
    const shortfall = Math.max(0, expected - rowCount);
    checks.push({
      file: docPath,
      label: `${path.basename(docPath)} / ${exp.section}`,
      rowCount,
      expectedRows: expected,
      shortfall,
    });
    if (expected > 0 && rowCount < expected) {
      findings.push({
        file: docPath,
        severity: 'error',
        message: `'## ${exp.section}' table has ${rowCount} rows, expected ${expected} (one per matching --vxa-* token). Shortfall: ${shortfall}.`,
      });
    }
  }

  return { checks, findings };
}

export interface AuditInstructionDocsOptions {
  docsDir: string;
  themesDir: string;
  /** Optional override of which docs to check. Defaults to the three generated docs. */
  docs?: Array<'colors' | 'typography' | 'spacing'>;
}

export function auditInstructionDocs(opts: AuditInstructionDocsOptions): InstructionDocsResult {
  const docs = opts.docs ?? ['colors', 'typography', 'spacing'];
  const checks: DocCheck[] = [];
  const findings: DocFinding[] = [];

  if (docs.includes('colors')) {
    const r = checkColors({
      docPath: path.join(opts.docsDir, 'colors.instructions.md'),
      themesDir: opts.themesDir,
    });
    checks.push(r.check);
    findings.push(...r.findings);
  }

  if (docs.includes('typography')) {
    const r = checkSectioned(path.join(opts.docsDir, 'typography.instructions.md'), opts.themesDir, [
      { section: 'Type Scale', label: 'font-size', tokenRe: /^--vxa-font-size-/i },
      { section: 'Line Height', label: 'line-height', tokenRe: /^--vxa-line-height-/i },
      { section: 'Font Families', label: 'font-family', tokenRe: /^--vxa-font-family-/i },
      { section: 'Font Weights', label: 'font-weight', tokenRe: /^--vxa-font-weight-/i },
      { section: 'Letter Spacing', label: 'letter-spacing', tokenRe: /^--vxa-letter-spacing-/i },
    ]);
    checks.push(...r.checks);
    findings.push(...r.findings);
  }

  if (docs.includes('spacing')) {
    const r = checkSectioned(path.join(opts.docsDir, 'spacing.instructions.md'), opts.themesDir, [
      { section: 'Spacing Scale', label: 'spacing', tokenRe: /^--vxa-spacing-/i },
      { section: 'Radius Scale', label: 'radius', tokenRe: /^--vxa-radius-/i },
      { section: 'Width', label: 'width', tokenRe: /^--vxa-width-/i },
      { section: 'Height', label: 'height', tokenRe: /^--vxa-height-/i },
      { section: 'Max Width', label: 'max-width', tokenRe: /^--vxa-max-width-/i },
      { section: 'Min Width', label: 'min-width', tokenRe: /^--vxa-min-width-/i },
    ]);
    checks.push(...r.checks);
    findings.push(...r.findings);
  }

  return {
    docsDir: opts.docsDir,
    themesDir: opts.themesDir,
    checks,
    findings,
    ok: findings.every((f) => f.severity !== 'error'),
  };
}
