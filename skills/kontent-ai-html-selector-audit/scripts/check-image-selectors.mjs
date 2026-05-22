import { getAllHtmlFiles, getRelativeLabel, loadHtml, requireExistingPath } from './html-audit-utils.mjs';

const htmlDir = requireExistingPath(process.argv[2], 'htmlDir');
const limitArg = process.argv[3];
const limit = limitArg ? Number.parseInt(limitArg, 10) : Number.POSITIVE_INFINITY;

if (Number.isNaN(limit)) {
  console.error('Error: limit must be an integer if provided.');
  process.exit(1);
}

const files = getAllHtmlFiles(htmlDir).slice(0, Number.isFinite(limit) ? limit : undefined);

let found = 0;
let missing = 0;
const suffixes = new Set();

for (const filePath of files) {
  const $ = loadHtml(filePath);
  const imageSrc =
    $('.field-pageheadingforegroundimage img').attr('src') ||
    $('.page-heading .field-image img').attr('src') ||
    $('.page-heading img').first().attr('src') ||
    null;

  const title = $('title').text();
  const parts = title.split(' | ');
  if (parts.length > 1) {
    suffixes.add(parts[parts.length - 1]);
  }

  if (imageSrc) {
    found += 1;
    console.log(`[IMG] ${getRelativeLabel(htmlDir, filePath).padEnd(60)} ${imageSrc.slice(0, 90)}`);
  } else {
    missing += 1;
  }
}

console.log(`\nPages with images: ${found} / ${files.length}`);
console.log(`Pages missing images: ${missing} / ${files.length}`);
console.log(`\nTitle suffixes found: ${JSON.stringify([...suffixes])}`);