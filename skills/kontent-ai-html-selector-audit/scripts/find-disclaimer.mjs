import { requireExistingPath, loadHtml } from './html-audit-utils.mjs';

const htmlFile = requireExistingPath(process.argv[2], 'htmlFile');
const $ = loadHtml(htmlFile);

console.log(`=== All components on ${htmlFile} ===`);
const componentNames = new Set();
$('[class*="component "]').each((_, element) => {
  const className = $(element).attr('class') ?? '';
  const tokens = className.split(/\s+/);
  const componentIndex = tokens.indexOf('component');
  if (componentIndex >= 0 && tokens[componentIndex + 1]) {
    componentNames.add(tokens[componentIndex + 1]);
  }
});

[...componentNames].forEach((componentName) => console.log(' -', componentName));

console.log('\n=== Rich-text or disclaimer components outside <main> ===');
$('body [class]').each((_, element) => {
  const className = $(element).attr('class') ?? '';
  if (
    (className.includes('rich-text') || className.includes('disclaimer') || className.includes('legal')) &&
    !$(element).closest('main').length
  ) {
    console.log('\nTag:', element.tagName, '| class:', className);
    console.log('Text (first 200):', $(element).text().trim().slice(0, 200));
    const parents = [];
    let parent = element.parent;
    for (let index = 0; index < 5 && parent && parent.name; index += 1) {
      parents.push(`${parent.name}[class="${$(parent).attr('class') ?? ''}"]`);
      parent = parent.parent;
    }
    console.log('Parents:', parents.join(' > '));
  }
});

console.log('\n=== Footer content with rich text ===');
$('footer .rich-text, footer [class*="rich-text"]').each((_, element) => {
  console.log('\nTag:', element.tagName, '| class:', $(element).attr('class'));
  console.log('Text:', $(element).text().trim().slice(0, 300));
  const parents = [];
  let parent = element.parent;
  for (let index = 0; index < 6 && parent && parent.name; index += 1) {
    parents.push(`${parent.name}.${($(parent).attr('class') ?? '').replace(/\s+/g, '.')}`);
    parent = parent.parent;
  }
  console.log('Parents:', parents.join(' < '));
});

console.log('\n=== Footer elements containing risk/CFD language ===');
const disclaimerKeywords = ['risk', 'cfd', 'leveraged', 'lose', 'capital'];
$('footer *').each((_, element) => {
  const text = $(element).text().trim();
  const lowered = text.toLowerCase();
  if (
    disclaimerKeywords.some((keyword) => lowered.includes(keyword)) &&
    $(element).children().length === 0 &&
    text.length > 50
  ) {
    console.log('\nTag:', element.tagName, '| class:', $(element).attr('class') ?? '(none)');
    console.log('Text:', text.slice(0, 200));
  }
});