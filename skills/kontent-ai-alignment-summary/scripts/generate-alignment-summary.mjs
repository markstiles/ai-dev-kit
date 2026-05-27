/**
 * Generates page-alignment-summary.md from all deep-enhance alignment reports
 * in locales/en-us/page-alignments/.
 *
 * Usage: node generate-alignment-summary.mjs <alignmentDir> <outputFile>
 */
import { readFileSync, readdirSync, writeFileSync } from 'fs';
import { join, resolve, basename } from 'path';

const alignmentDir = resolve(process.argv[2] || '');
const outputFile   = resolve(process.argv[3] || '');

if (!alignmentDir || !outputFile) {
  console.error('Usage: node generate-alignment-summary.mjs <alignmentDir> <outputFile>');
  process.exit(1);
}

const files = readdirSync(alignmentDir)
  .filter(f => f.endsWith('.md'))
  .sort();

// ── Per-page data ──────────────────────────────────────────────────────────────

const pages = [];
const componentTypeCounts   = {}; // { "All purpose": 12, "FAQ Group": 3, ... }
const componentClassCounts  = {}; // { "page-heading": 38, "cta-bar": 22, ... }
const unmappedClassCounts   = {}; // unmapped component class → count of pages

for (const file of files) {
  const raw  = readFileSync(join(alignmentDir, file), 'utf8');
  const name = basename(file, '.md');

  // Header metadata
  const nodeId = (raw.match(/\*\*Kontent node:\*\*\s+`([^`]+)`/) ?? [])[1] ?? 'unknown';

  // Section 1 — head content
  const s1 = raw.match(/## 1\. Non-component content[\s\S]*?(?=## 2\.)/)?.[0] ?? '';
  const title    = (s1.match(/- `title`: "([^"]*)"/) ?? [])[1] ?? '';
  const h1       = (s1.match(/- `h1`: "([^"]*)"/) ?? [])[1] ?? '';

  // Section 3 — unmapped components
  const s3 = raw.match(/## 3\. Unmapped[\s\S]*?(?=## 4\.)/)?.[0] ?? '';
  const allResolved = s3.includes('✅ All components resolved');
  const unmappedLines = allResolved ? [] :
    [...s3.matchAll(/^- \*\*([^*]+)\*\*/gm)].map(m => m[1].trim());
  // Primary class = first token of the class string
  const unmappedClasses = unmappedLines.map(l => l.split(/\s+/)[0]);

  // Section 4 — mapped components
  const s4 = raw.match(/## 4\. Successfully Mapped[\s\S]*?(?=## 5\.)/)?.[0] ?? '';
  const mappedEntries = [...s4.matchAll(/^- \*\*([^*]+)\*\* → `([^`]+)`/gm)]
    .map(m => ({ cls: m[1].trim(), type: m[2].trim() }));
  const primaryMapped = mappedEntries.map(e => ({
    cls: e.cls.split(/\s+/)[0],
    type: e.type,
  }));

  // Section 5 — ignored count
  const s5 = raw.match(/## 5\. Ignored[\s\S]*?(?=## 6\.)/)?.[0] ?? '';
  const ignoredCount = Number((s5.match(/(\d+) component\(s\) skipped/) ?? [])[1] ?? 0);

  // Section 6 — ingestion items (exclude the final Page node line)
  const s6 = raw.match(/## 6\. Ingestion Order[\s\S]*/)?.[0] ?? '';
  const ingestionItems = [...s6.matchAll(/^\d+\.\s+\*\*([^*]+)\*\*/gm)]
    .map(m => m[1].trim())
    .filter(t => !t.startsWith('Page node'));

  // Accumulate type totals
  for (const { cls, type } of primaryMapped) {
    componentTypeCounts[type]  = (componentTypeCounts[type]  || 0) + 1;
    componentClassCounts[cls]  = (componentClassCounts[cls]  || 0) + 1;
  }
  for (const cls of unmappedClasses) {
    unmappedClassCounts[cls] = (unmappedClassCounts[cls] || 0) + 1;
  }

  pages.push({
    name,
    nodeId,
    title,
    h1,
    mappedCount: primaryMapped.length,
    unmappedCount: unmappedClasses.length,
    unmappedClasses,
    ignoredCount,
    ingestionItemCount: ingestionItems.length,
    ingestionTypes: [...new Set(ingestionItems)],
    allResolved,
  });
}

// ── Aggregates ─────────────────────────────────────────────────────────────────

const totalMapped   = pages.reduce((s, p) => s + p.mappedCount, 0);
const totalUnmapped = pages.reduce((s, p) => s + p.unmappedCount, 0);
const totalIgnored  = pages.reduce((s, p) => s + p.ignoredCount, 0);
const totalIngestion = pages.reduce((s, p) => s + p.ingestionItemCount, 0);
const pagesAllResolved = pages.filter(p => p.allResolved).length;
const pagesWithUnmapped = pages.filter(p => !p.allResolved);

function sortedDesc(obj) {
  return Object.entries(obj).sort((a, b) => b[1] - a[1]);
}

// ── Build markdown ─────────────────────────────────────────────────────────────

const now = new Date().toISOString().slice(0, 10);
const lines = [];

lines.push(`# Page Alignment Summary — en-us`);
lines.push(`**Generated:** ${now}  `);
lines.push(`**Pages analysed:** ${pages.length}  `);
lines.push(`**Alignment directory:** locales/en-us/page-alignments/`);
lines.push('');

// ── Top-level stats
lines.push('## Coverage Overview');
lines.push('');
lines.push(`| Metric | Count |`);
lines.push(`|---|---|`);
lines.push(`| Pages analysed | ${pages.length} |`);
lines.push(`| Pages fully resolved (no unmapped components) | ${pagesAllResolved} |`);
lines.push(`| Pages with unmapped components | ${pagesWithUnmapped.length} |`);
lines.push(`| Total mapped component instances | ${totalMapped} |`);
lines.push(`| Total unmapped component instances | ${totalUnmapped} |`);
lines.push(`| Total ignored component instances | ${totalIgnored} |`);
lines.push(`| Total ingestion items required | ${totalIngestion} |`);
lines.push('');

// ── Component type distribution
lines.push('## Mapped Component Type Distribution');
lines.push('');
lines.push('How many component instances across all pages map to each Kontent content type.');
lines.push('');
lines.push(`| Kontent Type | Instances |`);
lines.push(`|---|---|`);
for (const [type, count] of sortedDesc(componentTypeCounts)) {
  lines.push(`| ${type} | ${count} |`);
}
lines.push('');

// ── Component class frequency
lines.push('## HTML Component Class Frequency (Mapped)');
lines.push('');
lines.push('Frequency of each primary component CSS class among mapped instances.');
lines.push('');
lines.push(`| Component Class | Instances |`);
lines.push(`|---|---|`);
for (const [cls, count] of sortedDesc(componentClassCounts)) {
  lines.push(`| \`${cls}\` | ${count} |`);
}
lines.push('');

// ── Unmapped components
if (totalUnmapped > 0) {
  lines.push('## Unmapped Component Classes');
  lines.push('');
  lines.push('Component classes found in HTML that have no entry in `componentMappings` and are not in `ignoreComponents`. These need new analyzer rules.');
  lines.push('');
  lines.push(`| Component Class | Pages |`);
  lines.push(`|---|---|`);
  for (const [cls, count] of sortedDesc(unmappedClassCounts)) {
    lines.push(`| \`${cls}\` | ${count} |`);
  }
  lines.push('');

  lines.push('### Pages with Unmapped Components');
  lines.push('');
  for (const p of pagesWithUnmapped) {
    lines.push(`- **${p.name}** — \`${p.unmappedClasses.join('`, `')}\``);
  }
  lines.push('');
} else {
  lines.push('## Unmapped Component Classes');
  lines.push('');
  lines.push('✅ All components on all pages are either mapped or ignored. No new analyzer rules needed.');
  lines.push('');
}

// ── Per-page table
lines.push('## Per-Page Summary');
lines.push('');
lines.push(`| Page | Node ID | Mapped | Unmapped | Ignored | Ingestion Items |`);
lines.push(`|---|---|---|---|---|---|`);
for (const p of pages) {
  const status = p.allResolved ? '✅' : '⚠️';
  lines.push(`| ${status} [${p.name}](page-alignments/${p.name}.md) | \`${p.nodeId.slice(0,8)}…\` | ${p.mappedCount} | ${p.unmappedCount} | ${p.ignoredCount} | ${p.ingestionItemCount} |`);
}
lines.push('');

// ── Ingestion type summary
const allIngestionTypes = {};
for (const p of pages) {
  for (const t of p.ingestionTypes) {
    allIngestionTypes[t] = (allIngestionTypes[t] || 0) + 1;
  }
}
lines.push('## Ingestion Type Summary');
lines.push('');
lines.push('Distinct Kontent types that will be created across the import (excluding Page node updates).');
lines.push('');
lines.push(`| Kontent Type | Pages requiring this type |`);
lines.push(`|---|---|`);
for (const [type, count] of sortedDesc(allIngestionTypes)) {
  lines.push(`| ${type} | ${count} |`);
}
lines.push('');

const output = lines.join('\n');
writeFileSync(outputFile, output, 'utf8');
console.log(`Written: ${outputFile}`);
console.log(`Pages: ${pages.length} | Mapped: ${totalMapped} | Unmapped: ${totalUnmapped} | Ingestion items: ${totalIngestion}`);
