import './load-env.mjs';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { createRequire } from 'module';
import { dirname, join, posix, resolve } from 'path';

const ENVIRONMENT_ID = process.env.KONTENT_ENVIRONMENT_ID;
const API_KEY = process.env.KONTENT_API_KEY;

if (!ENVIRONMENT_ID || !API_KEY) {
  console.error('ERROR: KONTENT_ENVIRONMENT_ID and KONTENT_API_KEY must be set in .vscode/.env');
  process.exit(1);
}

const FIELD_IDS = {
  allPurpose: {
    title: '8186c34b-5feb-4191-9829-e94265d25588',
    description: '2f77a40c-6313-42a9-b962-dca33531fb59',
    images: 'c8960f1a-331e-4e06-b246-442b659c5fcb',
    link: 'e61fa478-2633-46ed-8d93-86238e32ee3a',
    textsPlain: 'ae873e13-a39b-495f-b965-a2088c9a376e',
    textsRich: '157f7f76-bd1d-4e47-a653-177058fdd6db',
    disclaimers: 'ea314ae6-1d47-4a6b-adfa-698fd6183e5f',
    nested: '2a70b1ef-8043-42a4-941e-006e3a5ee4b2',
  },
  link: {
    label: 'ce83c50f-a3bd-4c8f-98c6-485732ad492c',
    urlExternal: 'a0f005d0-40b1-4af3-bef0-c758d8da699f',
    internalLink: 'e1706533-107a-4dd6-8b55-cfa2bf6916c2',
    gtmName: '303733ff-af46-4b74-bc05-c2de932c63eb',
    gtmContext: '0e5f2b55-46fc-4806-8ec7-1d2c582e5bb4',
  },
  linkGroup: {
    title: '51eb177c-efab-4ef5-b941-0b4ec4a88b90',
    description: '94e4ced8-4d7b-470e-92da-bfa599bee2a2',
    detailLink: '2dc0e861-b995-4874-9eff-253a5f6623b7',
    image: '75de3f79-3902-421b-9d3b-d469c7b6375e',
    links: '575f92d7-9027-420c-8934-c1531685fd14',
    groups: '9ad9dc0e-b118-4c94-8d03-24dd33df7d28',
  },
  textPlain: {
    text: '4b9b86bf-9c9c-4d13-99bf-10f23a5825aa',
  },
  textRich: {
    text: '0fb293c5-9b1d-41b8-8056-8f3b0eb9cfbc',
  },
  image: {
    url: '4e54caf9-3631-4fa0-93c4-acc9c23dc3a6',
    alt: '30e8fe7d-0a37-4d0a-ac34-e1a3f20634f5',
    title: '865dadcb-cad8-47e5-8aff-f47cdb7d1d16',
  },
};

const TYPE_IDS = {
  link: 'd101c06c-da3b-4787-917c-fb9bf8f2ce33',
  image: '736459eb-dcf0-4908-a837-ce410923509a',
  linkGroup: 'ba104fc6-1ecf-49df-a09c-11789f3bda8a',
  textPlain: '83781899-cb33-46ae-9cb7-4c2d26c04e3e',
  textRich: 'bd8e5b42-96f2-4fe6-9ee2-8e7fda83cd7a',
};

const dependencyCache = new Map();

function loadDependencies(siteRoot) {
  if (dependencyCache.has(siteRoot)) {
    return dependencyCache.get(siteRoot);
  }

  const requireFromSite = createRequire(join(siteRoot, '__skill-runtime__.cjs'));
  const dependencies = {
    ManagementClient: requireFromSite('@kontent-ai/management-sdk').ManagementClient,
    HttpService: requireFromSite('@kontent-ai/core-sdk').HttpService,
    cheerio: requireFromSite('cheerio'),
  };

  dependencyCache.set(siteRoot, dependencies);
  return dependencies;
}

function buildIgnoredNameSet(mapping, scope) {
  const names = mapping?.requirements?.[scope]?.ignore || [];
  return new Set(Array.isArray(names) ? names : []);
}

function createClient(siteRoot) {
  const { ManagementClient, HttpService } = loadDependencies(siteRoot);
  return new ManagementClient({
    environmentId: ENVIRONMENT_ID,
    apiKey: API_KEY,
    httpService: new HttpService({ logErrorsToConsole: false }),
  });
}

function normaliseText(value) {
  return String(value || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeHtmlDocument(value) {
  const text = String(value || '').trim();
  if (!text) {
    return '';
  }

  if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) {
    try {
      const parsed = JSON.parse(text);
      if (typeof parsed === 'string') {
        return parsed;
      }
    } catch {
      return text;
    }
  }

  return text;
}

function normaliseUrl(value) {
  return String(value || '')
    .replace(/^https?:\/\/([^.]+\.)*forex\.com/i, '')
    .trim();
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function isNotFoundError(error) {
  const status =
    error?.response?.status ||
    error?.request?.res?.statusCode ||
    error?.statusCode ||
    error?.status;

  return status === 404 || /404|not found/i.test(String(error?.message || ''));
}

function getElementValue(variant, fieldId) {
  const elements = Array.isArray(variant?.elements) ? variant.elements : [];
  const match = elements.find((element) => element.element?.id === fieldId);
  return match ? match.value : null;
}

function getHeadField($, field) {
  const element = $(field.selector).first();
  if (!element.length) return null;

  if (field.extract === 'text') return normaliseText(element.text());
  if (field.extract === 'attribute') return normaliseText(element.attr(field.attribute));
  return null;
}

function extractLinkFromElement($, element) {
  const link = $(element);
  const label = normaliseText(link.text());
  const href = normaliseUrl(link.attr('href'));
  const image = link.find('img').first();

  return {
    label,
    href,
    gtmName: normaliseText(link.attr('gtmlinkname')),
    gtmContext: normaliseText(link.attr('gtmlinkcontext')),
    imageAlt: image.length ? normaliseText(image.attr('alt')) : '',
    imageSrc: image.length ? normaliseUrl(image.attr('src')) : '',
  };
}

function extractOrderedLinks($, containerSelector, itemSelector) {
  const links = [];
  $(containerSelector)
    .find(itemSelector)
    .each((_, element) => {
      const link = extractLinkFromElement($, element);
      if (link.label || link.href || link.imageSrc) {
        links.push(link);
      }
    });
  return links;
}

function extractOrderedImages($, containerSelector, itemSelector) {
  const images = [];
  $(containerSelector)
    .find(itemSelector)
    .each((_, element) => {
      const image = $(element);
      images.push({
        alt: normaliseText(image.attr('alt')),
        src: normaliseUrl(image.attr('src')),
      });
    });
  return images;
}

function extractFirstText($, selector) {
  if (!selector) return '';
  const element = $(selector).first();
  return element.length ? normaliseText(element.text()) : '';
}

function extractFirstHtml($, selector) {
  if (!selector) return '';
  const element = $(selector).first();
  return element.length ? normaliseText(element.html()) : '';
}

function extractFirstLink($, selector) {
  if (!selector) return null;
  const container = $(selector).first();
  if (!container.length) return null;

  const anchor = container.is('a') ? container : container.find('a').first();
  if (!anchor.length) return null;
  const link = extractLinkFromElement($, anchor);
  return link.label || link.href || link.imageSrc ? link : null;
}

function extractFirstExistingLink($, ...selectors) {
  for (const selector of selectors) {
    const link = extractFirstLink($, selector);
    if (link) {
      return link;
    }
  }

  return null;
}

function extractLinks($, selector) {
  if (!selector) return [];
  const links = [];
  $(selector)
    .find('a')
    .each((_, element) => {
      const link = extractLinkFromElement($, element);
      if (link.label || link.href || link.imageSrc) {
        links.push(link);
      }
    });
  return links;
}

function extractLinksBySelector($, selector) {
  if (!selector) return [];
  const links = [];
  $(selector).each((_, element) => {
    const node = $(element);
    if (node.is('a')) {
      const link = extractLinkFromElement($, element);
      if (link.label || link.href || link.imageSrc) {
        links.push(link);
      }
      return;
    }

    node.find('a').each((__, linkElement) => {
      const link = extractLinkFromElement($, linkElement);
      if (link.label || link.href || link.imageSrc) {
        links.push(link);
      }
    });
  });
  return links;
}

function mergeDistinctLinks(...groups) {
  const merged = [];
  const seen = new Set();

  for (const group of groups) {
    for (const link of asArray(group)) {
      const key = [
        normaliseComparisonKey(link?.label || link?.gtmName),
        normaliseComparisonKey(link?.href),
        normaliseComparisonKey(link?.imageSrc),
      ].join('|');

      if (!key || seen.has(key)) {
        continue;
      }

      seen.add(key);
      merged.push(link);
    }
  }

  return merged;
}

function normaliseComparisonKey(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function slugifyValue(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'item';
}

function filterIgnoredLinks(links, ignoredLabels = []) {
  const ignored = new Set(ignoredLabels.map((label) => normaliseComparisonKey(label)));
  return links.filter((link) => {
    const key = normaliseComparisonKey(link.label || link.gtmName);
    return key && !ignored.has(key);
  });
}

function countRecursiveLinks(group) {
  const iconLinks = Array.isArray(group?.iconLinks) ? group.iconLinks.length : 0;
  const directLinks = Array.isArray(group?.links) ? group.links.length : 0;
  const promoLinks = Array.isArray(group?.promoLinks) ? group.promoLinks.length : 0;
  const subgroups = Array.isArray(group?.subgroups) ? group.subgroups : [];
  return iconLinks + directLinks + promoLinks + subgroups.reduce((sum, child) => sum + countRecursiveLinks(child), 0);
}

function extractNestedNavigationGroup($, element) {
  const group = $(element);
  const titleAnchor = group.children('.stx-megamenu__inner-title').find('a').first();
  const title = normaliseText(titleAnchor.length ? titleAnchor.text() : group.children('.stx-megamenu__inner-title').text());

  const links = [];
  group.children('.stx-megamenu__item--nested').each((_, linkElement) => {
    const anchor = $(linkElement).find('a').first();
    if (!anchor.length) return;
    const link = extractLinkFromElement($, anchor);
    if (link.label || link.href || link.imageSrc) {
      links.push(link);
    }
  });

  const subgroups = [];
  group.children('.stx-megamenu__submenu--nested').each((_, subgroupElement) => {
    const child = extractNestedNavigationGroup($, subgroupElement);
    if (child.title || child.links.length > 0 || child.subgroups.length > 0) {
      subgroups.push(child);
    }
  });

  return {
    title,
    links,
    subgroups,
    totalLinks: countRecursiveLinks({ links, subgroups }),
  };
}

function extractNavigationGroups($, containerSelector) {
  const groups = [];
  $(containerSelector).each((_, element) => {
    const group = $(element);
    const title = normaliseText(group.children('label').first().text());
    if (!title) return;

    const iconLinks = [];
    group.find('.stx-main--megamenu__inner_iconlinks a').each((__, linkElement) => {
      const link = extractLinkFromElement($, linkElement);
      if (link.label || link.href || link.imageSrc) {
        iconLinks.push(link);
      }
    });

    const subgroups = [];
    group.find('.stx-megamenu__submenu-container > .stx-megamenu__submenu--nested').each((__, subgroupElement) => {
      const child = extractNestedNavigationGroup($, subgroupElement);
      if (child.title || child.links.length > 0 || child.subgroups.length > 0) {
        subgroups.push(child);
      }
    });

    const promoLinks = [];
    group.find('.stx-megamenu__marketing-image-link a, a.stx-megamenu__marketing-image-link').each((__, linkElement) => {
      const link = extractLinkFromElement($, linkElement);
      if (link.label || link.href || link.imageSrc) {
        promoLinks.push(link);
      }
    });

    groups.push({
      title,
      iconLinks,
      promoLinks,
      subgroups,
      totalLinks: countRecursiveLinks({ iconLinks, promoLinks, subgroups }),
    });
  });
  return groups;
}

function extractFooterLinkGroups($, containerSelector) {
  const groups = [];
  $(containerSelector).each((_, element) => {
    groups.push(buildFooterGroupFromElement($, element));
  });
  return groups;
}

function extractFooterGroupTitle($, group) {
  return normaliseText(
    group
      .find('.desc, [data-as="h2"], [data-as="h3"], [data-as="h4"], h2, h3, h4, .field-title, .field-heading')
      .first()
      .text()
  );
}

function buildFooterGroupFromElement($, element, fallbackTitle = '') {
  const group = $(element);
  const title = extractFooterGroupTitle($, group) || normaliseText(fallbackTitle);
  const links = [];
  const images = [];

  group.find('a').each((__, linkElement) => {
    const link = extractLinkFromElement($, linkElement);
    if (link.label || link.href || link.imageSrc) {
      links.push(link);
    }
  });

  group.find('img').each((__, imageElement) => {
    const image = $(imageElement);
    images.push({
      alt: normaliseText(image.attr('alt')),
      src: normaliseUrl(image.attr('src')),
    });
  });

  return {
    title,
    links,
    images,
    totalLinks: links.length,
    totalImages: images.length,
  };
}

function extractFooterIconGroups($, containerSelector) {
  const groups = [];
  $(containerSelector).each((_, element) => {
    groups.push(buildFooterGroupFromElement($, element));
  });
  return groups;
}

function mergeFooterGroups(groups, title = '') {
  const sourceGroups = Array.isArray(groups) ? groups.filter(Boolean) : [];
  const links = [];
  const images = [];

  for (const group of sourceGroups) {
    links.push(...asArray(group.links));
    images.push(...asArray(group.images));
  }

  return {
    title: normaliseText(title || sourceGroups[0]?.title),
    links,
    images,
    totalLinks: links.length,
    totalImages: images.length,
  };
}

function extractFooterLabelText($, selector) {
  return normaliseText($(selector).first().text());
}

function scoreFooterIconGroupKinds(group) {
  const haystack = normaliseComparisonKey(
    [
      group?.title,
      ...(Array.isArray(group?.links) ? group.links.flatMap((link) => [link.label, link.href, link.gtmName, link.imageAlt, link.imageSrc]) : []),
      ...(Array.isArray(group?.images) ? group.images.flatMap((image) => [image.alt, image.src]) : []),
    ].join(' ')
  );

  const scores = {
    social: 0,
    apps: 0,
    payments: 0,
  };

  if (/facebook\.com|instagram\.com|youtube\.com|linkedin\.com|tiktok\.com|twitter\.com|x\.com/.test(haystack)) {
    scores.social += 4;
  }
  if (/icon-footer-(facebook|instagram|youtube|linkedin|tiktok|x)|\/social\//.test(haystack)) {
    scores.social += 3;
  }
  if (/facebook|instagram|youtube|twitter|x white|social|linkedin|tiktok/.test(haystack)) {
    scores.social += 1;
  }

  if (/apps\.apple\.com|play\.google\.com/.test(haystack)) {
    scores.apps += 4;
  }
  if (/trade-on-tradingview|tradingview-login-instructions|download-trading-platforms|app-store|google-store/.test(haystack)) {
    scores.apps += 3;
  }
  if (/app store|apps apple|google play|play google|tradingview|download now|get it on google play|download on the app store/.test(haystack)) {
    scores.apps += 1;
  }

  if (/fxall-mastercard|fxall-visa|wire transfer|wire|\bach\b|we accept|payment/.test(haystack)) {
    scores.payments += 3;
  }
  if (/mastercard|\bvisa\b/.test(haystack)) {
    scores.payments += 2;
  }

  return scores;
}

function classifyFooterIconGroup(group) {
  const scores = scoreFooterIconGroupKinds(group);
  const rankedKinds = Object.entries(scores)
    .filter(([, score]) => score > 0)
    .sort((left, right) => {
      if (right[1] !== left[1]) {
        return right[1] - left[1];
      }

      const priority = {
        apps: 0,
        social: 1,
        payments: 2,
      };

      return priority[left[0]] - priority[right[0]];
    });

  if (rankedKinds.length > 0) {
    return rankedKinds[0][0];
  }

  return null;
}

function inferFooterSubgroupTitle(value) {
  const text = normaliseText(value);
  const key = normaliseComparisonKey(text);

  if (/mastercard/.test(key)) return 'Mastercard';
  if (/\bvisa\b/.test(key)) return 'Visa';
  if (/wire/.test(key)) return 'Wire Transfer';
  if (/\bach\b/.test(key)) return 'ACH';
  if (/download on the app store|app store|apple/.test(key)) return 'Download on the app store';
  if (/get it on google play|google play|android|google/.test(key)) return 'Get it on Google Play';
  if (/tradingview/.test(key)) return 'Trade on TradingView';
  if (/facebook/.test(key)) return 'Facebook';
  if (/(^|\s)x(\s|$)|twitter/.test(key)) return 'X';
  if (/instagram/.test(key)) return 'Instagram';
  if (/youtube/.test(key)) return 'YouTube';
  if (/stonex/.test(key)) return 'StoneX';

  return text;
}

function buildFooterPaymentMethodSource(group, title = 'We accept') {
  const images = Array.isArray(group?.images) ? group.images.filter((image) => image?.alt || image?.src) : [];
  const subgroups = images.map((image) => ({
    title: inferFooterSubgroupTitle(image.alt || image.src),
    links: [],
    images: [image],
    totalLinks: 0,
    totalImages: 1,
  }));

  return {
    title: normaliseText(title || group?.title),
    links: [],
    images: [],
    subgroups,
    totalLinks: 0,
    totalImages: images.length,
  };
}

function buildFooterAppDownloadSource(group, title = 'Download now') {
  const links = Array.isArray(group?.links) ? group.links.filter((link) => link?.href || link?.label || link?.gtmName || link?.imageSrc) : [];
  const subgroups = links.map((link) => {
    const image = link.imageAlt || link.imageSrc
      ? [{ alt: normaliseText(link.imageAlt), src: normaliseUrl(link.imageSrc) }]
      : [];

    return {
      title: inferFooterSubgroupTitle(link.label || link.gtmName || link.imageAlt || link.href),
      links: [link],
      images: image,
      totalLinks: 1,
      totalImages: image.length,
    };
  });

  return {
    title: normaliseText(title || group?.title),
    links: [],
    images: [],
    subgroups,
    totalLinks: links.length,
    totalImages: subgroups.reduce((sum, subgroup) => sum + (subgroup.totalImages || 0), 0),
  };
}

function buildFooterLinksOnlySource(group, title = '') {
  const links = Array.isArray(group?.links) ? group.links.filter((link) => link?.href || link?.label || link?.gtmName) : [];

  return {
    title: normaliseText(title || group?.title),
    links,
    images: [],
    totalLinks: links.length,
    totalImages: 0,
  };
}

function assignFooterIconGroupSources($, localeCode, footerSelectorConfig) {
  const iconGroups = extractFooterIconGroups($, footerSelectorConfig.selectors.iconGroups).filter(
    (group) => group?.totalLinks > 0 || group?.totalImages > 0 || group?.title
  );

  if (String(localeCode || '').toLowerCase() === 'jp') {
    const appDownloadTitle = extractFooterLabelText($, '#footer .column-splitter table th p') || 'Download now';
    return {
      paymentMethods:
        iconGroups.length >= 3 ? mergeFooterGroups(iconGroups.slice(1, 3), 'We accept') : null,
      appDownloads: extractFooterLinksGroup($, '#footer .column-splitter table a', appDownloadTitle),
      socialMedia: iconGroups.length >= 1 ? mergeFooterGroups([iconGroups[0]], 'Connect') : null,
      iconGroups,
    };
  }

  const classified = {
    payments: [],
    apps: [],
    social: [],
    unknown: [],
  };

  for (const group of iconGroups) {
    const kind = classifyFooterIconGroup(group);
    if (kind === 'payments') {
      classified.payments.push(group);
    } else if (kind === 'apps') {
      classified.apps.push(group);
    } else if (kind === 'social') {
      classified.social.push(group);
    } else {
      classified.unknown.push(group);
    }
  }

  if (iconGroups.length === 1 && classified.social.length === 0 && classified.apps.length === 0 && classified.payments.length === 0) {
    classified.social.push(iconGroups[0]);
  }

  const paymentGroup = classified.payments.length > 0
    ? buildFooterPaymentMethodSource(mergeFooterGroups(classified.payments, 'We accept'))
    : null;
  const appGroup = classified.apps.length > 0
    ? buildFooterAppDownloadSource(mergeFooterGroups(classified.apps, 'Download now'))
    : null;
  const socialGroup = classified.social.length > 0
    ? buildFooterLinksOnlySource(mergeFooterGroups(classified.social, 'Connect'), 'Connect')
    : null;

  if (paymentGroup || appGroup || socialGroup) {
    return {
      paymentMethods: paymentGroup,
      appDownloads: appGroup,
      socialMedia: socialGroup,
      iconGroups,
    };
  }

  return {
    paymentMethods: buildFooterPaymentMethodSource(
      extractFooterGroupByTitle($, footerSelectorConfig.selectors.iconGroups, 'We accept'),
      'We accept'
    ),
    appDownloads: buildFooterAppDownloadSource(
      extractFooterGroupByTitle($, footerSelectorConfig.selectors.iconGroups, 'Download now'),
      'Download now'
    ),
    socialMedia: buildFooterLinksOnlySource(
      extractFooterGroupByTitle($, footerSelectorConfig.selectors.iconGroups, 'Connect'),
      'Connect'
    ),
    iconGroups,
  };
}

function extractFooterGroupByTitle($, containerSelector, title) {
  const expectedTitle = normaliseText(title).toLowerCase();
  if (!expectedTitle) {
    return null;
  }

  const match = $(containerSelector)
    .toArray()
    .find((element) => {
      const sourceGroup = buildFooterGroupFromElement($, element);
      const sourceTitle = normaliseText(sourceGroup.title).toLowerCase();
      return sourceTitle === expectedTitle || sourceTitle.includes(expectedTitle);
    });

  return match ? buildFooterGroupFromElement($, match, title) : null;
}

function extractFooterLinksGroup($, selector, title) {
  const links = extractLinksBySelector($, selector);
  if (links.length === 0 && !title) {
    return null;
  }

  return {
    title: normaliseText(title),
    links,
    images: [],
    totalLinks: links.length,
    totalImages: 0,
  };
}

function extractFooterImagesGroup($, selector, title, matcher) {
  const seen = new Set();
  const images = $(selector)
    .toArray()
    .map((imageElement) => {
      const image = $(imageElement);
      return {
        alt: normaliseText(image.attr('alt')),
        src: normaliseUrl(image.attr('src')),
      };
    })
    .filter((image) => (typeof matcher === 'function' ? matcher(image) : true))
    .filter((image) => {
      const key = `${image.alt || ''}::${image.src || ''}`;
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    })
    .filter((image) => image.alt || image.src);

  if (images.length === 0 && !title) {
    return null;
  }

  return {
    title: normaliseText(title),
    links: [],
    images,
    totalLinks: 0,
    totalImages: images.length,
  };
}

function filterFooterGroupImages(group, matcher) {
  if (!group) {
    return null;
  }

  const seen = new Set();
  const images = (Array.isArray(group.images) ? group.images : [])
    .filter((image) => (typeof matcher === 'function' ? matcher(image) : true))
    .filter((image) => image?.alt || image?.src)
    .filter((image) => {
      const key = `${image?.alt || ''}::${image?.src || ''}`;
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });

  return {
    title: group.title,
    links: [],
    images,
    totalLinks: 0,
    totalImages: images.length,
  };
}

function extractFooterRichTextLinkGroupByTitle($, selector, title) {
  const expectedTitle = normaliseText(title).toLowerCase();
  if (!expectedTitle) {
    return null;
  }

  const match = $(selector)
    .toArray()
    .find((element) => normaliseText($(element).text()).toLowerCase().includes(expectedTitle));

  if (!match) {
    return null;
  }

  const group = $(match);
  const links = [];
  group.find('a').each((__, linkElement) => {
    const link = extractLinkFromElement($, linkElement);
    if (link.label || link.href || link.imageSrc) {
      links.push(link);
    }
  });

  return {
    title: normaliseText(title),
    links,
    images: [],
    totalLinks: links.length,
    totalImages: 0,
  };
}

function extractRichTextBlocks($, containerSelector) {
  const blocks = [];
  $(containerSelector).each((_, element) => {
    blocks.push({
      html: normaliseText($(element).html()),
      text: normaliseText($(element).text()),
    });
  });
  return blocks.filter((block) => block.text);
}

function extractPreferredRichTextBlocks($, selectors) {
  const selectorList = Array.isArray(selectors) ? selectors : [selectors];

  for (const selectorEntry of selectorList) {
    const selector = typeof selectorEntry === 'string' ? selectorEntry : selectorEntry?.selector;
    if (!selector) {
      continue;
    }

    let blocks = extractRichTextBlocks($, selector);
    const includesText = normaliseText(
      typeof selectorEntry === 'string' ? '' : selectorEntry?.includesText || ''
    ).toLowerCase();

    if (includesText) {
      blocks = blocks.filter((block) => block.text.toLowerCase().includes(includesText));
    }

    if (blocks.length > 0) {
      return blocks;
    }
  }

  return [];
}

function combineRichTextBlocks(blocks) {
  const sourceBlocks = Array.isArray(blocks) ? blocks.filter((block) => block?.text) : [];
  if (sourceBlocks.length === 0) {
    return [];
  }

  return [
    {
      html: sourceBlocks.map((block) => block.html || block.text || '').filter(Boolean).join('\n\n'),
      text: sourceBlocks.map((block) => block.text || '').filter(Boolean).join('\n\n'),
    },
  ];
}

function resolveSiteRoot(siteRootOption) {
  const siteRoot = resolve(
    siteRootOption || process.env.KONTENT_AI_GLOBAL_ELEMENTS_SITE_ROOT || process.cwd()
  );

  const mappingPath = join(siteRoot, 'kontent-ai-global-elements-mapping.json');
  const systemPath = join(siteRoot, 'kontent-ai-system.json');

  if (!existsSync(mappingPath) || !existsSync(systemPath)) {
    throw new Error(
      `Site root must contain kontent-ai-global-elements-mapping.json and kontent-ai-system.json: ${siteRoot}`
    );
  }

  return siteRoot;
}

function loadSiteContext(options = {}) {
  const siteRoot = resolveSiteRoot(options.siteRoot);
  const mapping = JSON.parse(
    readFileSync(join(siteRoot, 'kontent-ai-global-elements-mapping.json'), 'utf-8')
  );
  const system = JSON.parse(readFileSync(join(siteRoot, 'kontent-ai-system.json'), 'utf-8'));

  return {
    siteRoot,
    mapping,
    system,
    defaultLanguageId: system.system.defaultLanguageId,
  };
}

function parseArgs(argv) {
  const result = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[index + 1];
      if (!next || next.startsWith('--')) {
        result[key] = true;
      } else {
        result[key] = next;
        index += 1;
      }
    }
  }
  return result;
}

function slugToLabel(value) {
  return String(value || '')
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function getLocalePathSegments(localeCode) {
  return String(localeCode || '')
    .split('/')
    .map((segment) => segment.trim())
    .filter(Boolean);
}

export function buildLocaleRelativePath(localeCode, ...parts) {
  return posix.join('locales', ...getLocalePathSegments(localeCode), ...parts);
}

function getLocaleLookupCandidates(localeCode) {
  const segments = getLocalePathSegments(localeCode);
  const normalizedLocaleCode = segments.join('/');
  const baseLocaleCode = segments[0] || normalizedLocaleCode;

  return Array.from(new Set([normalizedLocaleCode, baseLocaleCode].filter(Boolean)));
}

function resolveLocaleInfo(context, siteLocaleCode) {
  const localeCode = String(siteLocaleCode || '').trim();
  const systemConfig = context.system?.system || {};
  const siteLocaleMap = systemConfig.siteLocaleMap || {};
  const languages = systemConfig.languages || {};
  const localeCandidates = getLocaleLookupCandidates(localeCode);
  const mapped = localeCandidates.map((candidate) => siteLocaleMap[candidate]).find(Boolean) || null;
  const kontentLocaleCode = mapped?.kontentLocaleCode || localeCode;
  const languageId =
    mapped?.languageId ||
    languages[kontentLocaleCode] ||
    localeCandidates.map((candidate) => languages[candidate]).find(Boolean) ||
    null;

  return {
    siteLocaleCode: localeCode,
    kontentLocaleCode,
    languageId,
    requiresNewLocale: Boolean(mapped?.requiresNewLocale),
  };
}

function getConfiguredSiteLocaleCodes(context) {
  const configured = Object.keys(context.system?.system?.siteLocaleMap || {});
  if (configured.length > 0) {
    return configured.sort();
  }

  return Object.keys(context.system?.system?.languages || {}).sort();
}

function resolveSampleConfig(context, options = {}) {
  const localeCode = options.locale || context.mapping.locale;
  const localeInfo = resolveLocaleInfo(context, localeCode);
  if (localeInfo.requiresNewLocale && !localeInfo.languageId) {
    throw new Error(
      `Locale ${localeCode} maps to Kontent locale ${localeInfo.kontentLocaleCode}, which is marked as requiring a new locale before import.`
    );
  }

  if (!localeInfo.languageId) {
    throw new Error(`Unknown locale code: ${localeCode}`);
  }

  const mappedSample = context.mapping.samplePages?.[localeCode] || {};
  const fallbackSample = context.mapping.samplePage || {};
  const detectedSample = resolveAuditHtmlFile(context, localeCode);
  const htmlRelativePath =
    options.html ||
    mappedSample.htmlFile ||
    detectedSample?.htmlFile ||
    buildLocaleRelativePath(localeCode, 'html', 'about-us.html');
  const pageNodeId = options.pageNodeId || mappedSample.pageNodeId || fallbackSample.pageNodeId;

  return {
    localeCode,
    cmsLocaleCode: localeInfo.kontentLocaleCode,
    localeId: localeInfo.languageId,
    sample: {
      htmlFile: htmlRelativePath,
      pageNodeId,
    },
    htmlPath: join(context.siteRoot, htmlRelativePath),
    reportFileName: options.reportFileName || 'global-elements-about-us.md',
    planFileName: options.planFileName || 'global-elements-about-us-plan.json',
  };
}

async function createRuntime(context, config) {
  const client = createClient(context.siteRoot);
  const cache = new Map();
  const ignoredHeaderNames = buildIgnoredNameSet(context.mapping, 'header');

  async function fetchItem(itemId) {
    if (cache.has(itemId)) return cache.get(itemId);

    const promise = (async () => {
      let itemResponse;
      try {
        itemResponse = await client.viewContentItem().byItemId(itemId).toPromise();
      } catch (error) {
        if (isNotFoundError(error)) {
          return { item: null, variant: { item: { id: itemId }, elements: [] } };
        }
        throw error;
      }

      if (ignoredHeaderNames.has(itemResponse.data?.name)) {
        return {
          item: itemResponse.data,
          variant: { item: { id: itemId }, elements: [] },
        };
      }

      let variantResponse;

      try {
        variantResponse = await client
          .viewLanguageVariant()
          .byItemId(itemId)
          .byLanguageId(config.localeId)
          .toPromise();
      } catch (error) {
        if (!isNotFoundError(error) || config.localeId === context.defaultLanguageId) {
          throw error;
        }

        try {
          variantResponse = await client
            .viewLanguageVariant()
            .byItemId(itemId)
            .byLanguageId(context.defaultLanguageId)
            .toPromise();
        } catch (fallbackError) {
          if (!isNotFoundError(fallbackError)) {
            throw fallbackError;
          }
          variantResponse = { data: { item: { id: itemId }, elements: [] } };
        }
      }

      return { item: itemResponse.data, variant: variantResponse.data };
    })();

    cache.set(itemId, promise);
    return promise;
  }

  async function decodeReference(refId, depth = 0) {
    const { item, variant } = await fetchItem(refId);
    if (!item?.id) {
      return null;
    }
    const typeId = item.type?.id;

    if (typeId === TYPE_IDS.link) {
      return {
        id: refId,
        name: item.name,
        type: 'Link',
        label: normaliseText(getElementValue(variant, FIELD_IDS.link.label)),
        href: normaliseUrl(getElementValue(variant, FIELD_IDS.link.urlExternal)),
        gtmName: normaliseText(getElementValue(variant, FIELD_IDS.link.gtmName)),
        gtmContext: normaliseText(getElementValue(variant, FIELD_IDS.link.gtmContext)),
      };
    }

    if (typeId === TYPE_IDS.image) {
      return {
        id: refId,
        name: item.name,
        type: 'Image',
        title: normaliseText(getElementValue(variant, FIELD_IDS.image.title)),
        alt: normaliseText(getElementValue(variant, FIELD_IDS.image.alt)),
        src: normaliseUrl(getElementValue(variant, FIELD_IDS.image.url)),
      };
    }

    if (typeId === TYPE_IDS.textPlain) {
      return {
        id: refId,
        name: item.name,
        type: 'Text - plain',
        text: normaliseText(getElementValue(variant, FIELD_IDS.textPlain.text)),
      };
    }

    if (typeId === TYPE_IDS.textRich) {
      return {
        id: refId,
        name: item.name,
        type: 'Text - rich',
        text: normaliseText(getElementValue(variant, FIELD_IDS.textRich.text)),
      };
    }

    if (typeId === TYPE_IDS.linkGroup) {
      const directLinkRefs = asArray(getElementValue(variant, FIELD_IDS.linkGroup.detailLink));
      const linkRefs = asArray(getElementValue(variant, FIELD_IDS.linkGroup.links));
      const groupRefs = asArray(getElementValue(variant, FIELD_IDS.linkGroup.groups));
      const imageRefs = asArray(getElementValue(variant, FIELD_IDS.linkGroup.image));

      const detailLinks = [];
      for (const ref of directLinkRefs) detailLinks.push(await decodeReference(ref.id, depth + 1));

      const links = [];
      for (const ref of linkRefs) links.push(await decodeReference(ref.id, depth + 1));

      const images = [];
      for (const ref of imageRefs) images.push(await decodeReference(ref.id, depth + 1));

      const groups = [];
      if (depth < 1) {
        for (const ref of groupRefs) groups.push(await decodeReference(ref.id, depth + 1));
      }

      return {
        id: refId,
        name: item.name,
        type: 'Link Group',
        title: normaliseText(getElementValue(variant, FIELD_IDS.linkGroup.title)),
        description: normaliseText(getElementValue(variant, FIELD_IDS.linkGroup.description)),
        detailLinks: detailLinks.filter(Boolean),
        links: links.filter(Boolean),
        images: images.filter(Boolean),
        groups: groups.filter(Boolean),
        totalLinks:
          links.filter(Boolean).length
          + detailLinks.filter(Boolean).length
          + groups.filter(Boolean).reduce((sum, group) => sum + (group.totalLinks || 0), 0),
      };
    }

    return { id: refId, name: item.name, type: typeId || 'Unknown' };
  }

  async function decodeRootGlobalItem(itemId) {
    const { item, variant } = await fetchItem(itemId);
    const nestedRefs = asArray(getElementValue(variant, FIELD_IDS.allPurpose.nested));
    const topLevelLinkRefs = asArray(getElementValue(variant, FIELD_IDS.allPurpose.link));
    const topLevelImageRefs = asArray(getElementValue(variant, FIELD_IDS.allPurpose.images));
    const topLevelTextsPlainRefs = asArray(getElementValue(variant, FIELD_IDS.allPurpose.textsPlain));
    const disclaimerRefs = asArray(getElementValue(variant, FIELD_IDS.allPurpose.disclaimers));

    const nested = [];
    for (const ref of nestedRefs) nested.push(await decodeReference(ref.id));

    const topLevelLinks = [];
    for (const ref of topLevelLinkRefs) topLevelLinks.push(await decodeReference(ref.id));

    const topLevelImages = [];
    for (const ref of topLevelImageRefs) topLevelImages.push(await decodeReference(ref.id));

    const topLevelTextsPlain = [];
    for (const ref of topLevelTextsPlainRefs) topLevelTextsPlain.push(await decodeReference(ref.id));

    const disclaimerItems = [];
    for (const ref of disclaimerRefs) disclaimerItems.push(await decodeReference(ref.id));

    return {
      id: itemId,
      itemName: item.name,
      nested: nested.filter(Boolean),
      topLevelLinks: topLevelLinks.filter(Boolean),
      topLevelImages: topLevelImages.filter(Boolean),
      topLevelTextsPlain: topLevelTextsPlain.filter(Boolean),
      disclaimerItems: disclaimerItems.filter(Boolean),
    };
  }

  return { decodeRootGlobalItem };
}

function classifyHeaderTarget(headerTarget) {
  const ignoredNames = new Set(Array.isArray(headerTarget.ignoreNames) ? headerTarget.ignoreNames : []);
  const visibleNested = headerTarget.nested.filter((item) => !ignoredNames.has(item.name));
  return {
    textPlainFields: visibleNested.filter((item) => item.type === 'Text - plain'),
    disclaimers: visibleNested.filter(
      (item) =>
        (item.type === 'Text - rich' || item.type === 'Text - plain') && /disclaimer/i.test(item.name)
    ),
    orderedLinkSlots: visibleNested.filter((item) => item.type === 'Link'),
    logoGroups: visibleNested.filter(
      (item) => item.type === 'Link Group' && /^Header logo/i.test(item.name)
    ),
    primaryNavigationGroups: visibleNested.filter(
      (item) => item.type === 'Link Group' && !/^Header logo/i.test(item.name)
    ),
  };
}

function classifyFooterTarget(footerTarget) {
  return {
    topLevelCtas: footerTarget.topLevelLinks,
    orderedGroups: footerTarget.nested.filter((item) => item.type === 'Link Group'),
    logoImages: footerTarget.topLevelImages,
    supportingTexts: asArray(footerTarget.topLevelTextsPlain),
    disclaimerItems: asArray(footerTarget.disclaimerItems),
  };
}

function normaliseFooterTargetName(value) {
  return normaliseText(value)
    .toLowerCase()
    .replace(/\bbotton\b/g, 'bottom')
    .replace(/\bapps\b/g, 'app');
}

function findFooterTargetGroupsByName(footerTarget, name) {
  const expectedName = normaliseFooterTargetName(name);
  return footerTarget.orderedGroups.filter(
    (item) => normaliseFooterTargetName(item?.name) === expectedName
  );
}

function directComparison(label, htmlValue, targetValue) {
  const htmlText = normaliseText(htmlValue);
  const targetText = normaliseText(targetValue);
  return { label, htmlText, targetText, matches: Boolean(htmlText) && htmlText === targetText };
}

function orderedComparison(label, htmlItems, targetItems, toHtmlSummary, toTargetSummary) {
  const htmlCount = htmlItems.length;
  const targetCount = targetItems.length;
  const filled = Math.min(htmlCount, targetCount);
  const overflow = Math.max(0, htmlCount - targetCount);
  const unused = Math.max(0, targetCount - htmlCount);
  const pairings = [];
  for (let index = 0; index < filled; index += 1) {
    pairings.push({
      slot: index + 1,
      html: toHtmlSummary(htmlItems[index]),
      target: toTargetSummary(targetItems[index]),
      htmlItem: htmlItems[index],
      targetItem: targetItems[index],
    });
  }
  return { label, htmlCount, targetCount, filled, overflow, unused, pairings, htmlItems, targetItems };
}

function buildMarkdown({ mapping, localeCode, cmsLocaleCode, headResults, headerResults, footerResults, sample }) {
  const lines = [];
  lines.push('# Global Elements Alignment Report');
  lines.push('');
  lines.push(`- Sample HTML: \`${sample.htmlFile}\``);
  lines.push(`- Guide page node: \`${sample.pageNodeId || '(not set)'}\``);
  lines.push(`- Locale: \`${localeCode}\``);
  lines.push(`- Kontent locale: \`${cmsLocaleCode || localeCode}\``);
  lines.push(`- Header target: \`${mapping.targets.header.itemId}\``);
  lines.push(`- Footer target: \`${mapping.targets.footer.itemId}\``);
  lines.push('');
  lines.push('## Head Discovery');
  lines.push('');
  for (const result of headResults) {
    lines.push(`- **${result.key}**: \`${result.value || '(empty)'}\` -> ${result.candidateTarget}`);
  }
  lines.push('');
  lines.push('## Header Discovery');
  lines.push('');
  lines.push('### Direct fields');
  for (const result of headerResults.direct) {
    const verdict = result.matches ? 'match' : 'review';
    lines.push(`- **${result.label}** (${verdict})`);
    lines.push(`  - HTML: \`${result.htmlText || '(empty)'}\``);
    lines.push(`  - Kontent: \`${result.targetText || '(empty)'}\``);
  }
  lines.push('');
  lines.push('### Ordered slots');
  for (const result of headerResults.ordered) {
    lines.push(`- **${result.label}**: html=${result.htmlCount}, kontent=${result.targetCount}, fill=${result.filled}, overflow-create=${result.overflow}, unused-slots=${result.unused}`);
    for (const pairing of result.pairings.slice(0, 8)) {
      lines.push(`  - Slot ${pairing.slot}: HTML \`${pairing.html}\` -> Kontent \`${pairing.target}\``);
    }
  }
  if (Array.isArray(headerResults.fieldAware) && headerResults.fieldAware.length > 0) {
    lines.push('');
    lines.push('### Field-aware planning');
    for (const group of headerResults.fieldAware) {
      lines.push(`- **${group.sectionName}**: ${group.operations.length} planned operation(s)`);
    }
  }
  lines.push('');
  lines.push('## Footer Discovery');
  lines.push('');
  for (const result of footerResults.ordered) {
    lines.push(`- **${result.label}**: html=${result.htmlCount}, kontent=${result.targetCount}, fill=${result.filled}, overflow-create=${result.overflow}, unused-slots=${result.unused}`);
    for (const pairing of result.pairings.slice(0, 8)) {
      lines.push(`  - Slot ${pairing.slot}: HTML \`${pairing.html}\` -> Kontent \`${pairing.target}\``);
    }
  }
  if (footerResults.selectorAudit?.sections?.length) {
    lines.push('');
    lines.push('### Footer selector audit');
    for (const section of footerResults.selectorAudit.sections) {
      const selectors = section.matches
        .filter((match) => match.count > 0)
        .map((match) => `${match.selector} (${match.count})`)
        .join('; ');
      lines.push(`- **${section.name}**: ${selectors || 'no selector candidates matched'}`);
    }
  }
  lines.push('');
  lines.push('## Verdict');
  lines.push('');
  lines.push('- The global import should use ordered slot filling for header/footer child items.');
  lines.push('- Direct value matching is only reliable for disclaimer text and a small number of scalar/global fields.');
  lines.push('- HTML head metadata should be reported during discovery but currently remains page-scoped, not header/footer-scoped.');
  lines.push('- Any ordered source items beyond current Kontent slot count should trigger child item creation during import execution.');
  return lines.join('\n');
}

function createOperationGroup(groupName, sectionName, result) {
  const operations = [];

  for (const pairing of result.pairings) {
    operations.push({
      action: 'update-existing-slot',
      section: sectionName,
      slot: pairing.slot,
      source: pairing.htmlItem,
      target: pairing.targetItem,
    });
  }

  for (let index = result.filled; index < result.htmlItems.length; index += 1) {
    operations.push({
      action: 'create-overflow-slot',
      section: sectionName,
      slot: index + 1,
      source: result.htmlItems[index],
      target: null,
    });
  }

  for (let index = result.filled; index < result.targetItems.length; index += 1) {
    operations.push({
      action: 'leave-unused-slot',
      section: sectionName,
      slot: index + 1,
      source: null,
      target: result.targetItems[index],
    });
  }

  return { groupName, sectionName, operations };
}

function findHeaderDirectFieldRule(requirements, name) {
  return requirements?.directFields?.find((field) => field?.name === name) || null;
}

function getRuleSelector(rule, fallback) {
  return rule?.selector || fallback;
}

function getRuleItemSelector(rule, fallback) {
  return rule?.propertySelectors?.itemSelector || fallback;
}

function createFooterDisclaimerGroup(result, targetItemId) {
  const source = result.htmlItems[0] || null;
  const target = result.targetItems[0] || null;

  return {
    groupName: 'footer-footer-disclaimer-global-footer-text',
    targetItemId,
    groupNameDisplay: 'footer',
    sectionName: 'Footer disclaimer - Global footer text',
    operations: [
      {
        action: source && target ? 'update-existing-slot' : 'review-direct-value',
        field: 'Footer disclaimer - Global footer text',
        slot: 1,
        section: 'Footer disclaimer - Global footer text',
        source,
        target,
        htmlValue: source?.text || '',
        targetValue: target?.text || '',
        note: source
          ? 'Footer disclaimer text extracted from the targeted footer disclaimer rich-text block.'
          : 'No footer disclaimer text matched the configured selector in the source HTML.',
      },
    ],
  };
}

function createFooterTextPlainGroup({ groupName, sectionName, source, targetItemId, target }) {
  return {
    groupName,
    targetItemId,
    groupNameDisplay: 'footer',
    sectionName,
    operations: [
      {
        action: source?.text && target ? 'update-existing-slot' : 'review-direct-value',
        field: sectionName,
        slot: 1,
        section: sectionName,
        source,
        target,
        htmlValue: source?.text || '',
        targetValue: target?.text || '',
        note: source?.text
          ? `${sectionName} extracted from the source footer HTML.`
          : `No ${sectionName} text was found in the source footer HTML.`,
      },
    ],
  };
}

function buildImportPlan({ mapping, localeCode, cmsLocaleCode, sample, headResults, headerResults, footerResults }) {
  const groups = [];

  groups.push({
    groupName: 'head-observations',
    targetItemId: null,
    operations: headResults.map((result) => ({
      action: 'report-only',
      field: result.key,
      value: result.value,
      note: result.candidateTarget,
    })),
  });

  groups.push({
    groupName: 'header-direct-fields',
    targetItemId: mapping.targets.header.itemId,
    operations: headerResults.direct.map((result) => ({
      action: result.matches ? 'no-op' : 'review-direct-value',
      field: result.label,
      htmlValue: result.htmlText,
      targetValue: result.targetText,
    })),
  });

  const headerPlanGroups = Array.isArray(headerResults.fieldAware) && headerResults.fieldAware.length > 0
    ? headerResults.fieldAware
    : headerResults.ordered.map((result) => ({
        groupName: `header-${result.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        targetItemId: mapping.targets.header.itemId,
        ...createOperationGroup('header', result.label, result),
      }));

  for (const group of headerPlanGroups) {
    groups.push(group);
  }

  if (footerResults.selectorAudit?.sections?.length) {
    groups.push({
      groupName: 'footer-selector-audit',
      targetItemId: mapping.targets.footer.itemId,
      operations: footerResults.selectorAudit.sections.map((section) => ({
        action: 'report-only',
        field: section.name,
        value: section.matches.filter((match) => match.count > 0).map((match) => ({ selector: match.selector, count: match.count })),
        note: section.htmlFile,
      })),
    });
  }

  for (const result of footerResults.ordered) {
    if (result.label === 'Footer rich text support blocks') {
      groups.push(createFooterDisclaimerGroup(result, mapping.targets.footer.itemId));
      continue;
    }

    groups.push({
      groupName: `footer-${result.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      targetItemId: mapping.targets.footer.itemId,
      ...createOperationGroup('footer', result.label, result),
    });
  }

  const footerSupportingTexts = asArray(footerResults.targets?.supportingTexts);
  const footerBarTarget = footerSupportingTexts.find((item) => /footer bar/i.test(item?.name || '')) || null;
  const copyrightTarget = footerSupportingTexts.find((item) => /copyright text/i.test(item?.name || '')) || null;

  groups.push(
    createFooterTextPlainGroup({
      groupName: 'footer-footer-bar-its-your-world-trade-it',
      sectionName: "Footer bar - It's your world. Trade it.",
      source: footerResults.sources?.footerBarText || null,
      targetItemId: mapping.targets.footer.itemId,
      target: footerBarTarget,
    })
  );

  groups.push(
    createFooterTextPlainGroup({
      groupName: 'footer-copyright-text-forex-com-2026',
      sectionName: 'Copyright text - © FOREX.COM 2026',
      source: footerResults.sources?.copyrightText || null,
      targetItemId: mapping.targets.footer.itemId,
      target: copyrightTarget,
    })
  );

  return {
    version: '1.0',
    generatedAt: new Date().toISOString(),
    site: mapping.site,
    locale: localeCode,
    kontentLocale: cmsLocaleCode || localeCode,
    sample,
    strategy: 'ordered-slot-fill',
    targets: mapping.targets,
    groups,
  };
}

function buildHeaderFieldAwareGroups({ mapping, $, headerTarget, localeCode }) {
  const requirements = mapping.requirements?.header;
  if (!requirements) {
    return [];
  }

  const groups = [];
  const usedTargetIds = new Set();

  const findTargetLink = (matcher) => {
    const match = headerTarget.orderedLinkSlots.find(
      (item) => !usedTargetIds.has(item.id) && matcher(item)
    );
    if (match) {
      usedTargetIds.add(match.id);
    }
    return match || null;
  };

  const findPrimaryNavigationGroup = (matcher) =>
    headerTarget.primaryNavigationGroups.find((item) => matcher(item)) || null;

  const richDisclaimer = headerTarget.disclaimers.find((item) => item.type === 'Text - rich') || null;
  const plainDisclaimer = headerTarget.disclaimers.find((item) => item.type === 'Text - plain') || null;

  const directTextFields = [
    {
      name: 'Header alert disclaimer - CFD risk warning',
      sourceValue: extractFirstHtml($, '.field-bannercaptiondesktop'),
      target: richDisclaimer,
    },
    {
      name: 'Header alert disclaimer - CFD risk warning short',
      sourceValue: extractFirstText($, '.field-bannercaptionmobile'),
      target: plainDisclaimer,
    },
  ];

  for (const field of directTextFields) {
    groups.push({
      groupName: `header-${slugifyValue(field.name)}`,
      targetItemId: mapping.targets.header.itemId,
      groupNameDisplay: 'header',
      sectionName: field.name,
      operations: [
        {
          action: field.sourceValue && field.target ? 'update-existing-slot' : 'review-direct-value',
          field: field.name,
          slot: 1,
          source: { text: field.sourceValue },
          target: field.target,
          htmlValue: field.sourceValue,
          targetValue: field.target?.text || '',
        },
      ],
    });
  }

  const loginRule = findHeaderDirectFieldRule(requirements, 'Nav - Log In');
  const openAccountRule = findHeaderDirectFieldRule(requirements, 'Nav - Open an account');
  const searchRule = findHeaderDirectFieldRule(requirements, 'Nav - Search');
  const supportRule = findHeaderDirectFieldRule(requirements, 'Umbrella - Support');
  const backButtonRule = findHeaderDirectFieldRule(requirements, 'Header - Megamenu - back');
  const languageRule = findHeaderDirectFieldRule(requirements, 'Umbrella - Language selector');
  const leftLinksRule = findHeaderDirectFieldRule(requirements, 'Umbrella - Left links');

  const loginSource = extractFirstLink($, getRuleSelector(loginRule, '.stx-ctas .button.button-bordered-primary'));
  const openAccountSource = extractFirstLink($, getRuleSelector(openAccountRule, '.stx-ctas .button.button-solid.button-primary'));
  const localeIsJp = String(localeCode || '').toLowerCase() === 'jp';
  const searchSource = localeIsJp
    ? extractFirstExistingLink($, searchRule?.selector, '.stx-site-search')
    : extractFirstLink(
        $,
        getRuleSelector(
          searchRule,
          '.stx-site-search, .stx-top-bar .stx-umbrella.right .desktop-hidden > a.stx-umbrella__link-icon'
        )
      );
  const supportSource = extractFirstLink(
    $,
    getRuleSelector(supportRule, '.stx-top-bar .stx-umbrella.right .iconLinks > a.stx-umbrella__link-icon')
  );
  const backButtonTarget = headerTarget.textPlainFields.find(
    (item) => item.type === 'Text - plain' && /header\s*-\s*megamenu\s*-\s*back/i.test(item.name)
  );
  const backButtonLabel = extractFirstText($, getRuleSelector(backButtonRule, '.stx-back-button--regional'));
  const backButtonSource = backButtonLabel ? { text: backButtonLabel } : null;

  const directLinkFields = [
    {
      name: 'Nav - Log In',
      source: loginSource,
      target: findTargetLink((item) => /log in/i.test(item.label)),
    },
    {
      name: 'Nav - Open an account',
      source: openAccountSource,
      target: findTargetLink((item) => /open an account/i.test(item.label)),
    },
    {
      name: 'Nav - Search',
      source: searchSource,
      target: findTargetLink((item) => /search/i.test(item.label)),
    },
    {
      name: 'Umbrella - Support',
      source: supportSource,
      target: findTargetLink((item) => /support/i.test(item.label)),
    },
    {
      name: 'Header - Megamenu - back',
      source: backButtonSource,
      target: backButtonTarget,
    },
  ];

  for (const field of directLinkFields) {
    groups.push({
      groupName: `header-${slugifyValue(field.name)}`,
      targetItemId: mapping.targets.header.itemId,
      groupNameDisplay: 'header',
      sectionName: field.name,
      operations: [
        {
          action: field.source && field.target ? 'update-existing-slot' : 'review-direct-value',
          field: field.name,
          slot: 1,
          source: field.source,
          target: field.target,
          htmlValue: field.source?.label || field.source?.href || field.source?.imageAlt || field.source?.text || '',
          targetValue: field.target?.label || field.target?.href || field.target?.text || '',
        },
      ],
    });
  }

  const ignoredLeftLabels = [
    'Professional',
    'Accredited Investor',
    'VIP',
    'Institutional',
  ];
  const languageLinks = extractLinksBySelector(
    $,
    getRuleItemSelector(languageRule, '.stx-top-bar .stx-regional-switcher .stx-regional-switcher__list > a.stx-regional-switcher__link')
  ).filter((item) => item.label || item.href);
  const leftLinks = filterIgnoredLinks(
    extractLinksBySelector(
      $,
      getRuleItemSelector(leftLinksRule, '.stx-top-bar > .stx-umbrella > a.stx-umbrella__link-icon')
    ),
    ignoredLeftLabels
  );

  const languageTarget = findPrimaryNavigationGroup((item) => /Umbrella - Language selector/i.test(item?.name || ''));
  const leftLinksTarget = findPrimaryNavigationGroup((item) => /^Umbrella - Left links$/i.test(item?.name || ''));

  const groupFields = [
    {
      name: 'Umbrella - Language selector',
      source: languageLinks.length > 0
        ? { title: languageTarget?.title || 'Language', links: languageLinks }
        : null,
      target: languageTarget,
      htmlValue: languageLinks.map((item) => `${item.label || item.gtmName} -> ${item.href}`).join(' | '),
      targetValue: languageTarget?.name || '',
    },
    {
      name: 'Umbrella - Left links',
      source: leftLinks.length > 0
        ? { title: leftLinksTarget?.title || 'Umbrella links - Left side', links: leftLinks }
        : null,
      target: leftLinksTarget,
      htmlValue: leftLinks.map((item) => `${item.label || item.gtmName} -> ${item.href}`).join(' | '),
      targetValue: leftLinksTarget?.name || '',
    },
  ];

  for (const field of groupFields) {
    groups.push({
      groupName: `header-${slugifyValue(field.name)}`,
      targetItemId: mapping.targets.header.itemId,
      groupNameDisplay: 'header',
      sectionName: field.name,
      operations: [
        {
          action: field.source && field.target ? 'update-existing-slot' : 'review-direct-value',
          field: field.name,
          slot: 1,
          source: field.source,
          target: field.target,
          htmlValue: field.htmlValue,
          targetValue: field.targetValue,
        },
      ],
    });
  }

  const headerOrderedGroups = [
    orderedComparison(
      'Header logos',
      extractOrderedImages($, '.stx-main-bar > a.stx-logo', 'img'),
      headerTarget.logoGroups,
      (item) => `${item.alt || '(no alt)'} -> ${item.src}`,
      (item) => `${item.name} (${item.images.length} image ref, ${item.detailLinks.length} detail link)`
    ),
  ];

  for (const result of headerOrderedGroups) {
    groups.push({
      groupName: `header-${slugifyValue(result.label)}`,
      targetItemId: mapping.targets.header.itemId,
      ...createOperationGroup('header', result.label, result),
    });
  }

  const megaMenuGroups = extractNavigationGroups($, requirements.megaMenu?.selector || '.stx-megamenu__item--main');
  for (let index = 0; index < megaMenuGroups.length; index += 1) {
    const source = megaMenuGroups[index];
    const target = headerTarget.primaryNavigationGroups[index] || null;
    groups.push({
      groupName: `header-megamenu-nav-${index + 1}-${slugifyValue(source.title)}`,
      targetItemId: mapping.targets.header.itemId,
      groupNameDisplay: 'header',
      sectionName: `Megamenu nav ${index + 1} - ${source.title}`,
      operations: [
        {
          action: target ? 'update-existing-slot' : 'create-overflow-slot',
          slot: index + 1,
          source,
          target,
          templateStrategy: 'copy-from-master-template',
          note: 'Populate icon links, nested links, and promo links from the extracted mega menu subtree.',
        },
      ],
    });
  }

  groups.push({
    groupName: 'header-explicit-ignores',
    targetItemId: mapping.targets.header.itemId,
    groupNameDisplay: 'header',
    sectionName: 'Explicit ignores',
    operations: (requirements.ignore || []).map((name) => ({
      action: 'report-only',
      field: name,
      value: 'ignored',
      note: 'Explicitly excluded from global header import',
    })),
  });

  return groups;
}

function resolveAuditHtmlFile(context, localeCode) {
  const localeFileName = getLocalePathSegments(localeCode).slice(-1)[0] || String(localeCode || '').trim();
  const candidates = [
    buildLocaleRelativePath(localeCode, 'html', 'index.html'),
    buildLocaleRelativePath(localeCode, 'html', `${localeFileName}.html`),
    buildLocaleRelativePath(localeCode, 'html', 'about-us.html'),
  ];

  for (const relativePath of candidates) {
    const absolutePath = join(context.siteRoot, relativePath);
    if (existsSync(absolutePath)) {
      return { htmlFile: relativePath, htmlPath: absolutePath };
    }
  }

  return null;
}

function buildFooterSelectorDefinitions() {
  return [
    {
      key: 'footer_nav_login',
      name: 'Nav - Log in',
      selectors: [
        '#footer .component.link.button.button-bordered-secondary a',
        '#footer .get-started-cta .field-button2 a',
        '#footer .get-started-cta a[data-variantfieldname="Button2"]',
        '#footer .get-started-cta .button-bordered-secondary a',
        '#footer .get-started-cta .button-bordered-primary a',
      ],
    },
    {
      key: 'footer_nav_open_account',
      name: 'Nav - Open an account',
      selectors: [
        '#footer .component.link.button.button-solid.button-primary.col-12:not(#sticky-cta) a',
        '#footer .get-started-cta .field-button1 a',
        '#footer .get-started-cta a[data-variantfieldname="Button1"]',
        '#footer .get-started-cta .button-solid.button-primary a',
        '#footer #sticky-cta a',
      ],
    },
    {
      key: 'footer_nav_columns',
      name: 'Footer nav column',
      selectors: [
        '#landing-footer-content .component.link-list.vertical',
        '#landing-footer-content .link-list.vertical',
        '#footer .component.link-list.vertical',
        '#footer .link-list.vertical',
      ],
    },
    {
      key: 'footer_payment_methods',
      name: 'Footer sub 1 - Payment methods - We accept',
      selectors: [
        '#landing-footer-content .icon-link-list',
        '#footer .icon-link-list',
        '#footer .component.icon-link-list',
      ],
    },
    {
      key: 'footer_support_texts',
      name: 'Footer disclaimer - Global footer text',
      selectors: [
        '#landing-footer-content .component.link-list.horizontal + .component.divider + .component.rich-text.spacing-m-t-25.spacing-m-b-25 > .component-content',
        '#footer .component.link-list.horizontal + .component.divider + .component.rich-text.spacing-m-t-25.spacing-m-b-25 > .component-content',
        '#footer .component.divider + .component.rich-text.spacing-m-t-25.spacing-m-b-25 > .component-content',
      ],
    },
    {
      key: 'footer_legal_links',
      name: 'Footer sub 6 - Horizontal - Legal',
      selectors: [
        '#footer .component.link-list.horizontal .field-link a',
        '#footer .component.link-list.horizontal .simple-link a',
        '#footer .component.snippet .component.link .field-link a',
        '#footer .component.snippet .cta-with-modal > .component-content > .simple-link a',
      ],
    },
    {
      key: 'footer_utilities',
      name: 'Footer sub 7 - Botton - Utilities',
      selectors: [
        '#footer .component.link-list.default .field-link a',
        '#footer .component.link-list.default .simple-link a',
        '#footer .row.component.column-splitter .component.link-list.default .field-link a',
      ],
    },
  ];
}

function getFooterAuditSectionStatus($, section, matches) {
  const bestCount = matches.reduce((max, match) => Math.max(max, match.count || 0), 0);

  if (bestCount > 0) {
    return { status: 'matched' };
  }

  if (section?.key === 'footer_payment_methods' && $('#footer .icon-link-list').length === 0) {
    return {
      status: 'not_applicable',
      note: 'Footer does not render any icon-link-list groups for this locale',
    };
  }

  return { status: 'missing' };
}

function buildFooterSelectorAuditForDocument({ $, localeCode, htmlFile }) {
  const sections = buildFooterSelectorDefinitions().map((section) => {
    const matches = section.selectors.map((selector) => ({
      selector,
      count: $(selector).length,
      sample: $(selector)
        .slice(0, 2)
        .toArray()
        .map((element) => normaliseText($(element).text()).slice(0, 120))
        .filter(Boolean),
    }));
    const sectionStatus = getFooterAuditSectionStatus($, section, matches);

    return {
      key: section.key,
      name: section.name,
      htmlFile,
      status: sectionStatus.status,
      note: sectionStatus.note,
      matches,
    };
  });

  return {
    locale: localeCode,
    htmlFile,
    sections,
  };
}

function buildFooterSelectorAuditSummary(locales) {
  const entries = Array.isArray(locales) ? locales : [];
  const summaryByKey = new Map();

  for (const localeEntry of entries) {
    const localeCode = localeEntry?.locale || '';
    const localeStatus = localeEntry?.status || 'unknown';

    for (const section of asArray(localeEntry?.sections)) {
      const key = section?.key || 'unknown';
      if (!summaryByKey.has(key)) {
        summaryByKey.set(key, {
          key,
          name: section?.name || key,
          matchedCount: 0,
          missingCount: 0,
          notApplicableCount: 0,
          matchedLocales: [],
          missingLocales: [],
          notApplicableLocales: [],
        });
      }

      const summary = summaryByKey.get(key);
      const sectionStatus = section?.status || 'missing';

      if (sectionStatus === 'matched') {
        summary.matchedCount += 1;
        summary.matchedLocales.push(localeCode);
        continue;
      }

      if (sectionStatus === 'not_applicable') {
        summary.notApplicableCount += 1;
        summary.notApplicableLocales.push(localeCode);
        continue;
      }

      if (localeStatus !== 'missing-html') {
        summary.missingCount += 1;
        summary.missingLocales.push(localeCode);
      }
    }
  }

  return {
    localeCount: entries.length,
    sections: Array.from(summaryByKey.values()).sort((left, right) => left.name.localeCompare(right.name)),
  };
}

function loadExportDefinition(siteRoot) {
  const exportDefinitionPath = join(siteRoot, 'export-definition.json');
  if (!existsSync(exportDefinitionPath)) {
    return null;
  }
  return JSON.parse(readFileSync(exportDefinitionPath, 'utf-8'));
}

function loadFooterSelectorAuditFile(siteRoot) {
  const auditPath = join(siteRoot, 'footer-selector-audit.json');
  if (!existsSync(auditPath)) {
    return null;
  }
  return JSON.parse(readFileSync(auditPath, 'utf-8'));
}

function pickBestSelector(section) {
  const matches = Array.isArray(section?.matches) ? section.matches : [];
  let bestSelector = null;
  let bestCount = 0;

  for (const entry of matches) {
    const count = entry?.count || 0;
    if (count > bestCount) {
      bestCount = count;
      bestSelector = entry?.selector || null;
    }
  }

  return bestCount > 0 ? bestSelector : null;
}

function buildFooterSelectorConfig({ context, localeCode, fallbackAudit }) {
  const auditFile = loadFooterSelectorAuditFile(context.siteRoot);
  const localeAudit = auditFile?.locales?.find((entry) => entry.locale === localeCode) || fallbackAudit || null;
  const sections = Array.isArray(localeAudit?.sections) ? localeAudit.sections : [];
  const byKey = new Map(sections.map((section) => [section.key, section]));
  const localeIsJp = String(localeCode || '').toLowerCase() === 'jp';
  const localeIsCn = String(localeCode || '').toLowerCase() === 'cn';

  const selectors = {
    navLogin: pickBestSelector(byKey.get('footer_nav_login')),
    navOpenAccount: pickBestSelector(byKey.get('footer_nav_open_account')),
    navColumns: '#landing-footer-content .component.link-list.vertical, #landing-footer-content .link-list.vertical, #footer .component.link-list.vertical, #footer .link-list.vertical, .component.link-list.vertical',
    iconGroups: '#landing-footer-content .icon-link-list, #footer .icon-link-list, #footer .component.icon-link-list, .component.icon-link-list',
    supportTexts: localeIsJp
      ? [
          {
            selector: '#footer .component.rich-text.py-sm > .component-content',
            includesText: '金融商品取引法に基づく表示',
          },
          {
            selector: '#footer .component.rich-text.py-sm > .component-content',
            includesText: '【概要】',
          },
          '#landing-footer-content .component.link-list.horizontal + .component.divider + .component.rich-text.spacing-m-t-25.spacing-m-b-25 > .component-content',
          '#footer .component.link-list.horizontal + .component.divider + .component.rich-text.spacing-m-t-25.spacing-m-b-25 > .component-content',
          '#footer .component.divider + .component.rich-text.spacing-m-t-25.spacing-m-b-25 > .component-content',
        ]
      : localeIsCn
        ? [
            {
              selector: '#footer .component.rich-text.py-sm > .component-content',
              includesText: '我们提供的服务包括场外交易产品',
            },
            {
              selector: '#footer .component.rich-text.py-sm > .component-content',
              includesText: 'Please note that foreign exchange and other leveraged trading involves',
            },
            '#footer .component.link-list.horizontal + .component.divider + .component.rich-text.py-sm > .component-content',
            '#footer .component.divider + .component.rich-text.py-sm > .component-content',
            '#landing-footer-content .component.link-list.horizontal + .component.divider + .component.rich-text.spacing-m-t-25.spacing-m-b-25 > .component-content',
            '#footer .component.link-list.horizontal + .component.divider + .component.rich-text.spacing-m-t-25.spacing-m-b-25 > .component-content',
            '#footer .component.divider + .component.rich-text.spacing-m-t-25.spacing-m-b-25 > .component-content',
          ]
      : [
          '#landing-footer-content .component.link-list.horizontal + .component.divider + .component.rich-text.spacing-m-t-25.spacing-m-b-25 > .component-content',
          '#footer .component.link-list.horizontal + .component.divider + .component.rich-text.spacing-m-t-25.spacing-m-b-25 > .component-content',
          '#footer .component.divider + .component.rich-text.spacing-m-t-25.spacing-m-b-25 > .component-content',
        ],
    legalLinks: '#footer .horizontal .link-list-wrapper a, #landing-footer-content .horizontal .link-list-wrapper a, .horizontal .link-list-wrapper a',
    utilityLinks: '#footer .order-lg-last .link-list-wrapper a, #landing-footer-content .order-lg-last .link-list-wrapper a, .order-lg-last .link-list-wrapper a',
    contactHelpText: '#footer .component.rich-text .component-content p, #landing-footer-content .component.rich-text .component-content p, .component.rich-text .component-content p',
    contactLogoImages: '#footer .row > .component:nth-child(3) .row .column-splitter .image img, #footer .row > .component:nth-child(4) .row .column-splitter .image img, #footer .file-type-icon-media-link img, #landing-footer-content .file-type-icon-media-link img, .file-type-icon-media-link img',
  };

  return {
    localeAudit,
    selectors,
  };
}

function normaliseLocalePathPrefix(localeCode, exportDefinition) {
  const localeEntry = exportDefinition?.availableLocales?.find((entry) => entry.code === localeCode);
  if (localeEntry?.pathPrefix) {
    return localeEntry.pathPrefix;
  }
  if (localeCode === 'en') {
    return '/en';
  }
  return `/${String(localeCode || '').replace(/^\/+|\/+$/g, '')}`;
}

async function fetchText(url) {
  const response = await fetch(url, {
    redirect: 'follow',
    headers: {
      'user-agent': 'GitHub-Copilot-Content-Migration',
      accept: 'text/html,application/xhtml+xml',
    },
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${response.statusText}`);
  }

  return response.text();
}

export async function downloadAuditHomepages(options = {}) {
  const context = loadSiteContext(options);
  const exportDefinition = loadExportDefinition(context.siteRoot);
  const protocol = exportDefinition?.protocol || 'https';
  const domain = exportDefinition?.domain || context.mapping.domain || 'www.forex.com';
  const locales = context.mapping.requirements?.footer?.selectorAuditLocales || [];
  const results = [];

  for (const localeCode of locales) {
    const pathPrefix = normaliseLocalePathPrefix(localeCode, exportDefinition);
    const normalizedPrefix = pathPrefix.startsWith('/') ? pathPrefix : `/${pathPrefix}`;
    const trimmedPrefix = normalizedPrefix.replace(/\/$/, '');
    const candidateUrls = [
      `${protocol}://${domain}${trimmedPrefix}/`,
      `${protocol}://${domain}${trimmedPrefix}`,
    ];
    if (localeCode === 'en') {
      candidateUrls.push(`${protocol}://${domain}/`);
    }

    let downloaded = false;
    let lastError = null;
    const outputPath = join(context.siteRoot, buildLocaleRelativePath(localeCode, 'html', 'index.html'));

    for (const url of candidateUrls) {
      try {
        const html = await fetchText(url);
        mkdirSync(dirname(outputPath), { recursive: true });
        writeFileSync(outputPath, html, 'utf-8');
        results.push({ locale: localeCode, status: 'downloaded', url, outputPath: outputPath.replace(/\\/g, '/') });
        downloaded = true;
        break;
      } catch (error) {
        lastError = error;
      }
    }

    if (!downloaded) {
      results.push({
        locale: localeCode,
        status: 'failed',
        url: candidateUrls[0],
        outputPath: outputPath.replace(/\\/g, '/'),
        reason: String(lastError?.message || 'Unknown error'),
      });
    }
  }

  const outFile = join(context.siteRoot, 'homepage-download-report.json');
  writeFileSync(
    outFile,
    JSON.stringify({ generatedAt: new Date().toISOString(), site: context.mapping.site, results }, null, 2),
    'utf-8'
  );

  return { outFile, results };
}

export async function generateFooterSelectorAudit(options = {}) {
  const context = loadSiteContext(options);
  const requestedLocales = context.mapping.requirements?.footer?.selectorAuditLocales || [];
  const locales = requestedLocales.length > 0 ? requestedLocales : getConfiguredSiteLocaleCodes(context);
  const { cheerio } = loadDependencies(context.siteRoot);

  const results = [];
  for (const localeCode of locales) {
    const auditFile = resolveAuditHtmlFile(context, localeCode);
    if (!auditFile) {
      results.push({ locale: localeCode, status: 'missing-html', sections: [] });
      continue;
    }

    const html = decodeHtmlDocument(readFileSync(auditFile.htmlPath, 'utf-8'));
    const $ = cheerio.load(html);
    results.push({
      status: auditFile.htmlFile.endsWith('about-us.html') ? 'fallback-guide-page' : 'homepage',
      ...buildFooterSelectorAuditForDocument({ $, localeCode, htmlFile: auditFile.htmlFile }),
    });
  }

  const summary = buildFooterSelectorAuditSummary(results);
  const generatedAt = new Date().toISOString();

  const outFile = join(context.siteRoot, 'footer-selector-audit.json');
  writeFileSync(
    outFile,
    JSON.stringify(
      {
        generatedAt,
        site: context.mapping.site,
        summary,
        locales: results,
      },
      null,
      2
    ),
    'utf-8'
  );

  return { outFile, audit: { generatedAt, site: context.mapping.site, summary, locales: results } };
}

export async function collectGlobalElementsAnalysis(options = {}) {
  const context = loadSiteContext(options);
  const config = resolveSampleConfig(context, options);
  if (!existsSync(config.htmlPath)) {
    throw new Error(`Missing sample HTML file: ${config.htmlPath}`);
  }

  const runtime = await createRuntime(context, config);
  const { cheerio } = loadDependencies(context.siteRoot);
  const html = decodeHtmlDocument(readFileSync(config.htmlPath, 'utf-8'));
  const $ = cheerio.load(html);
  const footerAuditFile = resolveAuditHtmlFile(context, config.localeCode);
  const footerHtmlPath = footerAuditFile?.htmlPath || config.htmlPath;
  const footerHtmlFile = footerAuditFile?.htmlFile || config.sample.htmlFile;
  const footerHtml = decodeHtmlDocument(readFileSync(footerHtmlPath, 'utf-8'));
  const $footer = cheerio.load(footerHtml);

  const headResults = context.mapping.head.fields.map((field) => ({
    key: field.key,
    candidateTarget: field.candidateTarget,
    value: getHeadField($, field),
  }));

  const decodedHeaderTarget = await runtime.decodeRootGlobalItem(context.mapping.targets.header.itemId);
  decodedHeaderTarget.ignoreNames = context.mapping.requirements?.header?.ignore || [];
  const headerTarget = classifyHeaderTarget(decodedHeaderTarget);
  const footerTarget = classifyFooterTarget(
    await runtime.decodeRootGlobalItem(context.mapping.targets.footer.itemId)
  );

  const footerSelectorAudit = buildFooterSelectorAuditForDocument({
    $: $footer,
    localeCode: config.localeCode,
    htmlFile: footerHtmlFile,
  });
  const footerSelectorConfig = buildFooterSelectorConfig({
    context,
    localeCode: config.localeCode,
    fallbackAudit: footerSelectorAudit,
  });
  const footerBottomLinks = mergeDistinctLinks(
    extractLinksBySelector($, footerSelectorConfig.selectors.legalLinks),
    extractLinksBySelector($, footerSelectorConfig.selectors.utilityLinks)
  );

  const footerCtaSources = [
    extractFirstLink($footer, footerSelectorConfig.selectors.navLogin),
    extractFirstLink($footer, footerSelectorConfig.selectors.navOpenAccount),
  ].filter(Boolean);

  const footerIconGroupSources = assignFooterIconGroupSources($footer, config.localeCode, footerSelectorConfig);
  const footerPaymentMethodsSource = footerIconGroupSources.paymentMethods;
  const footerAppDownloadsSource = footerIconGroupSources.appDownloads;
  const footerContactUsSource = extractFooterRichTextLinkGroupByTitle(
    $footer,
    footerSelectorConfig.selectors.contactHelpText,
    'Need help?'
  );
  const footerSocialMediaSource = footerIconGroupSources.socialMedia;
  const footerContactLogoSource = extractFooterImagesGroup(
    $footer,
    footerSelectorConfig.selectors.contactLogoImages,
    'Part of StoneX',
    (image) => /part\s*of\s*stonex|partofstonex/i.test(`${image?.alt || ''} ${image?.src || ''}`)
  );
  const footerLegalLinksSource = extractFooterLinksGroup(
    $footer,
    footerSelectorConfig.selectors.legalLinks,
    'Legal'
  );
  const footerUtilityLinksSource = extractFooterLinksGroup(
    $footer,
    footerSelectorConfig.selectors.utilityLinks,
    'Utilities'
  );

  const headerDirect = [
    directComparison(
      'Risk disclaimer desktop',
      $('#header .warning-banner .field-bannercaptiondesktop').html(),
      headerTarget.disclaimers.find((item) => item.type === 'Text - rich')?.text
    ),
    directComparison(
      'Risk disclaimer mobile',
      $('#header .warning-banner .field-bannercaptionmobile').text(),
      headerTarget.disclaimers.find((item) => item.type === 'Text - plain')?.text
    ),
  ];

  const headerOrdered = [
    orderedComparison(
      'Header ordered link slots',
      extractOrderedLinks(
        $,
        '#header .stx-ctas, #header .stx-bottom-buttons, #header .stx-regional-switcher__list, #header .stx-top-bar .stx-umbrella > a.popup',
        'a'
      ),
      headerTarget.orderedLinkSlots,
      (item) => `${item.label || item.gtmName} -> ${item.href || item.imageSrc}`,
      (item) => `${item.label} -> ${item.href}`
    ),
    orderedComparison(
      'Header logo groups',
      extractOrderedImages($, '#header .stx-main-bar > a.stx-logo', 'img'),
      headerTarget.logoGroups,
      (item) => `${item.alt || '(no alt)'} -> ${item.src}`,
      (item) => `${item.name} (${item.images.length} image ref, ${item.detailLinks.length} detail link)`
    ),
    orderedComparison(
      'Header primary navigation groups',
      extractNavigationGroups($, '#header .stx-megamenu__item--main'),
      headerTarget.primaryNavigationGroups,
      (item) => `${item.title} (${item.totalLinks} links)`,
      (item) => `${item.name}${item.title ? ` / ${item.title}` : ''} (${item.totalLinks || 0} links)`
    ),
  ];

  const footerOrdered = [
    orderedComparison(
      'Footer CTA slots',
      footerCtaSources,
      footerTarget.topLevelCtas,
      (item) => `${item.label || item.gtmName} -> ${item.href}`,
      (item) => `${item.label} -> ${item.href}`
    ),
    orderedComparison(
      'Footer primary columns',
      extractFooterLinkGroups($footer, footerSelectorConfig.selectors.navColumns),
      footerTarget.orderedGroups.filter((item) => item.links.length > 0),
      (item) => `${item.title} (${item.totalLinks} links)`,
      (item) => `${item.name}${item.title ? ` / ${item.title}` : ''} (${item.totalLinks || 0} links)`
    ),
    orderedComparison(
      'Footer sub 1 - Payment methods - We accept',
      footerPaymentMethodsSource ? [footerPaymentMethodsSource] : [],
      findFooterTargetGroupsByName(footerTarget, 'Footer sub 1 - Payment methods - We accept'),
      (item) => `${item.title} (${item.totalLinks} links, ${item.totalImages} images)`,
      (item) => `${item.name}${item.title ? ` / ${item.title}` : ''} (${item.totalLinks || 0} links, ${item.images.length} images)`
    ),
    orderedComparison(
      'Footer sub 2 - Apps downloads - Download now',
      footerAppDownloadsSource ? [footerAppDownloadsSource] : [],
      findFooterTargetGroupsByName(footerTarget, 'Footer sub 2 - Apps downloads - Download now'),
      (item) => `${item.title} (${item.totalLinks} links, ${item.totalImages} images)`,
      (item) => `${item.name}${item.title ? ` / ${item.title}` : ''} (${item.totalLinks || 0} links, ${item.images.length} images)`
    ),
    orderedComparison(
      'Footer sub 3 - Contact us - Need help?',
      footerContactUsSource ? [footerContactUsSource] : [],
      findFooterTargetGroupsByName(footerTarget, 'Footer sub 3 - Contact us - Need help?'),
      (item) => `${item.title} (${item.totalLinks} links, ${item.totalImages} images)`,
      (item) => `${item.name}${item.title ? ` / ${item.title}` : ''} (${item.totalLinks || 0} links, ${item.images.length} images)`
    ),
    orderedComparison(
      'Footer sub 4 - Social media - Connect',
      footerSocialMediaSource ? [footerSocialMediaSource] : [],
      findFooterTargetGroupsByName(footerTarget, 'Footer sub 4 - Social media - Connect'),
      (item) => `${item.title} (${item.totalLinks} links, ${item.totalImages} images)`,
      (item) => `${item.name}${item.title ? ` / ${item.title}` : ''} (${item.totalLinks || 0} links, ${item.images.length} images)`
    ),
    orderedComparison(
      'Footer sub 5 - Contact logo - Part of StoneX',
      footerContactLogoSource ? [footerContactLogoSource] : [],
      findFooterTargetGroupsByName(footerTarget, 'Footer sub 5 - Contact logo - Part of StoneX'),
      (item) => `${item.title} (${item.totalLinks} links, ${item.totalImages} images)`,
      (item) => `${item.name}${item.title ? ` / ${item.title}` : ''} (${item.totalLinks || 0} links, ${item.images.length} images)`
    ),
    orderedComparison(
      'Footer rich text support blocks',
      combineRichTextBlocks(
        extractPreferredRichTextBlocks($footer, footerSelectorConfig.selectors.supportTexts)
      ),
      footerTarget.disclaimerItems,
      (item) => item.text,
      (item) => `${item.name}${item.text ? ` / ${item.text}` : ''}`
    ),
    orderedComparison(
      'Footer sub 6 - Horizontal - Legal',
      footerLegalLinksSource ? [footerLegalLinksSource] : [],
      findFooterTargetGroupsByName(footerTarget, 'Footer sub 6 - Horizontal - Legal'),
      (item) => `${item.title} (${item.totalLinks} links)`,
      (item) => `${item.name}${item.title ? ` / ${item.title}` : ''} (${item.totalLinks || 0} links)`
    ),
    orderedComparison(
      'Footer sub 7 - Botton - Utilities',
      footerUtilityLinksSource ? [footerUtilityLinksSource] : [],
      findFooterTargetGroupsByName(footerTarget, 'Footer sub 7 - Botton - Utilities'),
      (item) => `${item.title} (${item.totalLinks} links)`,
      (item) => `${item.name}${item.title ? ` / ${item.title}` : ''} (${item.totalLinks || 0} links)`
    ),
  ];

  const footerBarText = extractFirstText(
    $footer,
    '#footer .container-dark-background .component.rich-text p.custom, #footer .container-dark-background .component.rich-text div[style*="font-size: 24px"]'
  );
  const copyrightText = extractFirstText(
    $footer,
    '.component.link-list.horizontal + .component.divider + .component.rich-text + .row.component.column-splitter .component.rich-text p'
  );

  return {
    context,
    config,
    localeCode: config.localeCode,
    cmsLocaleCode: config.cmsLocaleCode,
    sample: config.sample,
    headResults,
    headerResults: {
      direct: headerDirect,
      ordered: headerOrdered,
      fieldAware: buildHeaderFieldAwareGroups({ mapping: context.mapping, $, headerTarget, localeCode: config.localeCode }),
    },
    footerResults: {
      ordered: footerOrdered,
      selectorAudit: footerSelectorAudit,
      targets: {
        supportingTexts: footerTarget.supportingTexts,
        disclaimerItems: footerTarget.disclaimerItems,
      },
      sources: {
        footerBarText: footerBarText ? { text: footerBarText } : null,
        copyrightText: copyrightText ? { text: copyrightText } : null,
      },
    },
  };
}

export async function runGlobalElementsAlignment(options = {}) {
  const analysis = await collectGlobalElementsAnalysis(options);
  const outDir = join(
    analysis.context.siteRoot,
    buildLocaleRelativePath(analysis.localeCode, 'import-tests')
  );
  const outFile = join(outDir, analysis.config.reportFileName);

  if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });

  const report = buildMarkdown({
    mapping: analysis.context.mapping,
    localeCode: analysis.localeCode,
    cmsLocaleCode: analysis.cmsLocaleCode,
    headResults: analysis.headResults,
    headerResults: analysis.headerResults,
    footerResults: analysis.footerResults,
    sample: analysis.sample,
  });

  writeFileSync(outFile, report, 'utf-8');
  return { outFile, analysis };
}

export async function generateGlobalElementsImportPlan(options = {}) {
  const analysis = await collectGlobalElementsAnalysis(options);
  const outDir = join(
    analysis.context.siteRoot,
    buildLocaleRelativePath(analysis.localeCode, 'import-tests')
  );
  const outFile = join(outDir, analysis.config.planFileName);

  if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });

  const plan = buildImportPlan({
    mapping: analysis.context.mapping,
    localeCode: analysis.localeCode,
    cmsLocaleCode: analysis.cmsLocaleCode,
    sample: analysis.sample,
    headResults: analysis.headResults,
    headerResults: analysis.headerResults,
    footerResults: analysis.footerResults,
  });

  writeFileSync(outFile, JSON.stringify(plan, null, 2), 'utf-8');
  return { outFile, plan, analysis };
}

export function getAvailableDiscoveryLocales(options = {}) {
  const context = loadSiteContext(options);
  return getConfiguredSiteLocaleCodes(context)
    .filter((localeCode) => existsSync(join(context.siteRoot, buildLocaleRelativePath(localeCode, 'html', 'about-us.html'))))
    .sort();
}

export { parseArgs, resolveSampleConfig, resolveSiteRoot, slugToLabel };