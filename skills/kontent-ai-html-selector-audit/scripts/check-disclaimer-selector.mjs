import { getAllHtmlFiles, getRelativeLabel, loadHtml, requireExistingPath } from './html-audit-utils.mjs';

const htmlDir = requireExistingPath(process.argv[2], 'htmlDir');
const candidateSelectors = process.argv.slice(3);
const selectors = candidateSelectors.length > 0
  ? candidateSelectors
  : [
      'footer .component.rich-text.spacing-m-t-25.spacing-m-b-25',
      'footer .component-content > .row > .component.rich-text'
    ];

const files = getAllHtmlFiles(htmlDir);
const results = {};
for (const selector of selectors) {
  results[selector] = { hits: 0, misses: 0, pages: [] };
}

for (const filePath of files) {
  const $ = loadHtml(filePath);

  for (const selector of selectors) {
    const matches = $(selector);
    if (matches.length > 0) {
      results[selector].hits += 1;
      results[selector].pages.push({
        file: getRelativeLabel(htmlDir, filePath),
        count: matches.length,
        text: matches.first().text().trim().slice(0, 80)
      });
    } else {
      results[selector].misses += 1;
    }
  }
}

for (const [selector, { hits, misses, pages }] of Object.entries(results)) {
  console.log(`\n=== ${selector} ===`);
  console.log(`  Hits: ${hits}  Miss: ${misses}  Total: ${files.length}`);
  if (pages.length <= 10) {
    pages.forEach(({ file, count, text }) => {
      console.log(`  [${count}] ${file.replace('.html', '')}: "${text}"`);
    });
  } else {
    pages.slice(0, 5).forEach(({ file, count, text }) => {
      console.log(`  [${count}] ${file.replace('.html', '')}: "${text}"`);
    });
    console.log(`  ... and ${pages.length - 5} more`);
  }
}

console.log('\n=== False-positive check (pages returning >1 element) ===');
const preferredSelector = selectors[0];
results[preferredSelector].pages
  .filter((page) => page.count > 1)
  .forEach(({ file, count }) => console.log(`  WARN: ${count} matches on ${file}`));