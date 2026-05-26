import { createHash } from 'crypto';

function normaliseWords(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

export function getSignatureHeadingText(rootElement, selector) {
  if (!selector || !rootElement?.querySelector) {
    return '';
  }

  const found = rootElement.querySelector(selector);
  if (!found) {
    return '';
  }

  return String(found.textContent || found.getAttribute?.('alt') || found.getAttribute?.('src') || '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildComponentSignature({
  componentName,
  headingText,
  collisionMode,
  instanceIndex,
}) {
  const normalisedComponent = normaliseWords(componentName).join('-') || 'component';
  const headingWords = normaliseWords(headingText).slice(0, 5);
  const headingSlug = headingWords.join('-') || 'untitled';

  let seed = `${normalisedComponent}--${headingSlug}`;
  if (collisionMode === 'position-suffix') {
    seed = `${seed}--${instanceIndex}`;
  }

  const suffix = createHash('sha1').update(seed).digest('hex').slice(0, 12);
  const codename = `${normalisedComponent}__${headingSlug}__${suffix}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);

  return {
    headingText,
    seed,
    codename,
  };
}

export function buildDeterministicName({ componentName, headingText, urlPath }) {
  const cleanedHeading = String(headingText || '').replace(/\s+/g, ' ').trim();
  if (cleanedHeading) {
    return cleanedHeading.slice(0, 200);
  }

  const cleanedPath = String(urlPath || '/').replace(/^\//, '').replace(/\//g, ' > ') || 'homepage';
  return `${componentName} (${cleanedPath})`.slice(0, 200);
}