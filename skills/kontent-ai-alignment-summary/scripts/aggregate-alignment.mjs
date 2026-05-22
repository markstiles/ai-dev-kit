import { existsSync, readFileSync, readdirSync } from 'fs';
import { join, resolve } from 'path';

const alignmentDirArg = process.argv[2];

if (!alignmentDirArg) {
  console.error('Usage: node aggregate-alignment.mjs <alignmentDir>');
  process.exit(1);
}

const alignmentDir = resolve(alignmentDirArg);
if (!existsSync(alignmentDir)) {
  console.error(`Error: alignment directory does not exist: ${alignmentDir}`);
  process.exit(1);
}

const files = readdirSync(alignmentDir).filter((file) => file.endsWith('.md'));
if (files.length === 0) {
  console.error(`Error: no markdown alignment reports found in ${alignmentDir}`);
  process.exit(1);
}

let totalFields = 0;
let totalMatch = 0;
let totalMismatch = 0;
let totalComponents = 0;
let totalMapped = 0;
let totalUnmapped = 0;
let noComponents = 0;
let mappedWithNoKontent = 0;
const mismatchedPages = [];
const noComponentPages = [];
const sectionTwoFieldCounts = {};

function getSummaryValue(section, label) {
  const match = section.match(new RegExp(`${label}[^|]+\\|\\s*(\\d+)`));
  return match ? Number.parseInt(match[1], 10) : 0;
}

for (const file of files) {
  const content = readFileSync(join(alignmentDir, file), 'utf8');
  const summarySection = content.match(/## 6\. Summary[\s\S]*/)?.[0] || '';

  const fields = getSummaryValue(summarySection, 'Strategy fields compared');
  const matching = getSummaryValue(summarySection, 'Fields matching');
  const mismatched = getSummaryValue(summarySection, 'Fields mismatched');
  const components = getSummaryValue(summarySection, 'HTML components found');
  const mapped = getSummaryValue(summarySection, 'Mapped to Kontent type');
  const unmapped = getSummaryValue(summarySection, 'Unmapped .need rules.');

  totalFields += fields;
  totalMatch += matching;
  totalMismatch += mismatched;
  totalComponents += components;
  totalMapped += mapped;
  totalUnmapped += unmapped;

  if (mismatched > 0) {
    mismatchedPages.push({ file: file.replace('.md', ''), mismatched, fields });
  }

  if (components === 0) {
    noComponents += 1;
    noComponentPages.push(file.replace('.md', ''));
  }

  const successfulSection = content.match(/## 4\. Successfully[\s\S]*?(?=## 5\.)/)?.[0] || '';
  mappedWithNoKontent += (successfulSection.match(/No linked items found in Kontent/g) || []).length;

  const fieldAuditSection = content.match(/## 2\.[\s\S]*?(?=## 3\.)/)?.[0] || '';
  for (const match of fieldAuditSection.matchAll(/Field "([^"]+)"/g)) {
    const fieldName = match[1];
    sectionTwoFieldCounts[fieldName] = (sectionTwoFieldCounts[fieldName] || 0) + 1;
  }
}

const safePercent = (count, total) => (total > 0 ? Math.round((count / total) * 100) : 0);

console.log(`=== Aggregate across ${files.length} pages ===`);
console.log(`Scalar fields compared: ${totalFields}`);
console.log(`  Matching:   ${totalMatch} (${safePercent(totalMatch, totalFields)}%)`);
console.log(`  Mismatched: ${totalMismatch} (${safePercent(totalMismatch, totalFields)}%)`);
console.log(`HTML components found: ${totalComponents}`);
console.log(`  Mapped to Kontent:          ${totalMapped}`);
console.log(`  Unmapped (need rules):      ${totalUnmapped}`);
console.log(`  Mapped but no Kontent item: ${mappedWithNoKontent} (HTML content not yet imported)`);
console.log(`Pages with 0 HTML components: ${noComponents}`);
console.log('');
console.log('=== Pages with scalar mismatches ===');
mismatchedPages.forEach((page) => console.log(`  ${page.mismatched}/${page.fields} mismatched  ${page.file}`));
console.log('');
console.log('=== Pages with 0 HTML components ===');
noComponentPages.forEach((page) => console.log(`  ${page}`));
console.log('');
console.log(`=== Kontent fields not in HTML (frequency / ${files.length} pages) ===`);
Object.entries(sectionTwoFieldCounts)
  .sort((left, right) => right[1] - left[1])
  .forEach(([fieldName, count]) => console.log(`  ${count}/${files.length}\t${fieldName}`));