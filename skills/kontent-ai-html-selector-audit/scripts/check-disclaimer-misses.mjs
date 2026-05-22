import { getAllHtmlFiles, getRelativeLabel, loadHtml, requireExistingPath } from './html-audit-utils.mjs';

const htmlDir = requireExistingPath(process.argv[2], 'htmlDir');
const primarySelector = process.argv[3] || 'footer .component.rich-text.spacing-m-t-25.spacing-m-b-25';
const fallbackSelector = process.argv[4] || 'footer .component-content > .row > .component.rich-text';

const files = getAllHtmlFiles(htmlDir);
const misses = [];

for (const filePath of files) {
  const $ = loadHtml(filePath);
  if ($(primarySelector).length === 0) {
    misses.push({
      file: getRelativeLabel(htmlDir, filePath),
      fallbackHits: $(fallbackSelector).length,
      text: $(fallbackSelector).first().text().trim().slice(0, 120)
    });
  }
}

console.log('Pages missing preferred disclaimer selector:');
console.log(`Primary selector:  ${primarySelector}`);
console.log(`Fallback selector: ${fallbackSelector}`);
misses.forEach((entry) => {
  console.log(` ${entry.file} | structural hits: ${entry.fallbackHits} | "${entry.text}"`);
});