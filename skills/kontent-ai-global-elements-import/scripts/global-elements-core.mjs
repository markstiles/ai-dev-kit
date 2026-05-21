import './load-env.mjs';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { createRequire } from 'module';
import { join, resolve } from 'path';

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
    cheerio: requireFromSite('cheerio'),
  };

  dependencyCache.set(siteRoot, dependencies);
  return dependencies;
}

function createClient(siteRoot) {
  const { ManagementClient } = loadDependencies(siteRoot);
  return new ManagementClient({
    environmentId: ENVIRONMENT_ID,
    apiKey: API_KEY,
  });
}

function normaliseText(value) {
  return String(value || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normaliseUrl(value) {
  return String(value || '')
    .replace(/^https?:\/\/www\.forex\.com/i, '')
    .replace(/^https?:\/\/[^/]+/i, '')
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

function extractNavigationGroups($, containerSelector) {
  const groups = [];
  $(containerSelector).each((_, element) => {
    const group = $(element);
    const title = normaliseText(group.children('label').first().text());
    if (!title) return;

    const promoLinks = [];
    group.find('.stx-main--megamenu__inner_iconlinks a').each((__, linkElement) => {
      promoLinks.push(extractLinkFromElement($, linkElement));
    });

    const subgroups = [];
    group.find('.stx-megamenu__submenu--nested').each((__, subgroupElement) => {
      const subgroup = $(subgroupElement);
      const subgroupTitle = normaliseText(
        subgroup.find('.stx-megamenu__inner-title').first().text()
      );
      const links = [];
      subgroup.find('.stx-megamenu__item--nested a').each((___, linkElement) => {
        links.push(extractLinkFromElement($, linkElement));
      });
      if (subgroupTitle || links.length > 0) {
        subgroups.push({ title: subgroupTitle, links });
      }
    });

    groups.push({
      title,
      promoLinks,
      subgroups,
      totalLinks:
        promoLinks.length + subgroups.reduce((sum, subgroup) => sum + subgroup.links.length, 0),
    });
  });
  return groups;
}

function extractFooterLinkGroups($, containerSelector) {
  const groups = [];
  $(containerSelector).each((_, element) => {
    const group = $(element);
    const title = normaliseText(group.find('[data-as="h3"]').first().text());
    const links = [];
    group.find('a').each((__, linkElement) => {
      links.push(extractLinkFromElement($, linkElement));
    });
    groups.push({ title, links, totalLinks: links.length });
  });
  return groups;
}

function extractFooterIconGroups($, containerSelector) {
  const groups = [];
  $(containerSelector).each((_, element) => {
    const group = $(element);
    const title = normaliseText(group.find('.desc').first().text());
    const links = [];
    const images = [];
    group.find('a').each((__, linkElement) => {
      links.push(extractLinkFromElement($, linkElement));
    });
    group.find('img').each((__, imageElement) => {
      const image = $(imageElement);
      images.push({
        alt: normaliseText(image.attr('alt')),
        src: normaliseUrl(image.attr('src')),
      });
    });
    groups.push({
      title,
      links,
      images,
      totalLinks: links.length,
      totalImages: images.length,
    });
  });
  return groups;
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

function resolveSampleConfig(context, options = {}) {
  const localeCode = options.locale || context.mapping.locale;
  const localeInfo = context.system.system.languages[localeCode];
  if (!localeInfo) {
    throw new Error(`Unknown locale code: ${localeCode}`);
  }

  const mappedSample = context.mapping.samplePages?.[localeCode] || context.mapping.samplePage || {};
  const htmlRelativePath = options.html || mappedSample.htmlFile || `locales/${localeCode}/html/about-us.html`;
  const pageNodeId = options.pageNodeId || mappedSample.pageNodeId || context.mapping.samplePage?.pageNodeId;

  return {
    localeCode,
    localeId: localeInfo,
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

  async function fetchItem(itemId) {
    if (cache.has(itemId)) return cache.get(itemId);

    const promise = (async () => {
      const itemResponse = await client.viewContentItem().byItemId(itemId).toPromise();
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
        detailLinks,
        links,
        images,
        groups,
        totalLinks:
          links.length + detailLinks.length + groups.reduce((sum, group) => sum + (group.totalLinks || 0), 0),
      };
    }

    return { id: refId, name: item.name, type: typeId || 'Unknown' };
  }

  async function decodeRootGlobalItem(itemId) {
    const { item, variant } = await fetchItem(itemId);
    const nestedRefs = asArray(getElementValue(variant, FIELD_IDS.allPurpose.nested));
    const topLevelLinkRefs = asArray(getElementValue(variant, FIELD_IDS.allPurpose.link));
    const topLevelImageRefs = asArray(getElementValue(variant, FIELD_IDS.allPurpose.images));

    const nested = [];
    for (const ref of nestedRefs) nested.push(await decodeReference(ref.id));

    const topLevelLinks = [];
    for (const ref of topLevelLinkRefs) topLevelLinks.push(await decodeReference(ref.id));

    const topLevelImages = [];
    for (const ref of topLevelImageRefs) topLevelImages.push(await decodeReference(ref.id));

    return { id: itemId, itemName: item.name, nested, topLevelLinks, topLevelImages };
  }

  return { decodeRootGlobalItem };
}

function classifyHeaderTarget(headerTarget) {
  return {
    disclaimers: headerTarget.nested.filter(
      (item) =>
        (item.type === 'Text - rich' || item.type === 'Text - plain') && /disclaimer/i.test(item.name)
    ),
    orderedLinkSlots: headerTarget.nested.filter((item) => item.type === 'Link'),
    logoGroups: headerTarget.nested.filter(
      (item) => item.type === 'Link Group' && /^Header logo/i.test(item.name)
    ),
    primaryNavigationGroups: headerTarget.nested.filter(
      (item) => item.type === 'Link Group' && !/^Header logo/i.test(item.name)
    ),
  };
}

function classifyFooterTarget(footerTarget) {
  return {
    topLevelCtas: footerTarget.topLevelLinks,
    orderedGroups: footerTarget.nested.filter((item) => item.type === 'Link Group'),
    logoImages: footerTarget.topLevelImages,
  };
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

function buildMarkdown({ mapping, localeCode, headResults, headerResults, footerResults, sample }) {
  const lines = [];
  lines.push('# Global Elements Alignment Report');
  lines.push('');
  lines.push(`- Sample HTML: \`${sample.htmlFile}\``);
  lines.push(`- Guide page node: \`${sample.pageNodeId || '(not set)'}\``);
  lines.push(`- Locale: \`${localeCode}\``);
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
  lines.push('');
  lines.push('## Footer Discovery');
  lines.push('');
  for (const result of footerResults.ordered) {
    lines.push(`- **${result.label}**: html=${result.htmlCount}, kontent=${result.targetCount}, fill=${result.filled}, overflow-create=${result.overflow}, unused-slots=${result.unused}`);
    for (const pairing of result.pairings.slice(0, 8)) {
      lines.push(`  - Slot ${pairing.slot}: HTML \`${pairing.html}\` -> Kontent \`${pairing.target}\``);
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

function buildImportPlan({ mapping, localeCode, sample, headResults, headerResults, footerResults }) {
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

  for (const result of headerResults.ordered) {
    groups.push({
      groupName: `header-${result.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      targetItemId: mapping.targets.header.itemId,
      ...createOperationGroup('header', result.label, result),
    });
  }

  for (const result of footerResults.ordered) {
    groups.push({
      groupName: `footer-${result.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      targetItemId: mapping.targets.footer.itemId,
      ...createOperationGroup('footer', result.label, result),
    });
  }

  return {
    version: '1.0',
    generatedAt: new Date().toISOString(),
    site: mapping.site,
    locale: localeCode,
    sample,
    strategy: 'ordered-slot-fill',
    targets: mapping.targets,
    groups,
  };
}

export async function collectGlobalElementsAnalysis(options = {}) {
  const context = loadSiteContext(options);
  const config = resolveSampleConfig(context, options);
  if (!existsSync(config.htmlPath)) {
    throw new Error(`Missing sample HTML file: ${config.htmlPath}`);
  }

  const runtime = await createRuntime(context, config);
  const { cheerio } = loadDependencies(context.siteRoot);
  const html = readFileSync(config.htmlPath, 'utf-8');
  const $ = cheerio.load(html);

  const headResults = context.mapping.head.fields.map((field) => ({
    key: field.key,
    candidateTarget: field.candidateTarget,
    value: getHeadField($, field),
  }));

  const headerTarget = classifyHeaderTarget(
    await runtime.decodeRootGlobalItem(context.mapping.targets.header.itemId)
  );
  const footerTarget = classifyFooterTarget(
    await runtime.decodeRootGlobalItem(context.mapping.targets.footer.itemId)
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
      extractOrderedLinks($, '#footer #sticky-cta, #footer .get-started-cta', "a[gtmlinkcontext='footer']"),
      footerTarget.topLevelCtas,
      (item) => `${item.label || item.gtmName} -> ${item.href}`,
      (item) => `${item.label} -> ${item.href}`
    ),
    orderedComparison(
      'Footer primary columns',
      extractFooterLinkGroups($, '#footer .component.link-list.vertical'),
      footerTarget.orderedGroups.filter((item) => item.links.length > 0),
      (item) => `${item.title} (${item.totalLinks} links)`,
      (item) => `${item.name}${item.title ? ` / ${item.title}` : ''} (${item.totalLinks || 0} links)`
    ),
    orderedComparison(
      'Footer supporting icon groups',
      extractFooterIconGroups($, '#landing-footer-content .icon-link-list'),
      footerTarget.orderedGroups.filter(
        (item) => item.images.length > 0 || /contact|social|download|payment/i.test(item.name)
      ),
      (item) => `${item.title} (${item.totalLinks} links, ${item.totalImages} images)`,
      (item) => `${item.name}${item.title ? ` / ${item.title}` : ''} (${item.totalLinks || 0} links, ${item.images.length} images)`
    ),
    orderedComparison(
      'Footer rich text support blocks',
      extractRichTextBlocks($, '#landing-footer-content .rich-text .component-content'),
      footerTarget.orderedGroups.filter((item) => item.description),
      (item) => item.text,
      (item) => `${item.name}${item.description ? ` / ${item.description}` : ''}`
    ),
    orderedComparison(
      'Footer legal and utility links',
      extractOrderedLinks($, '#footer .snippet .component.link, #footer .snippet .cta-with-modal .simple-link', 'a'),
      footerTarget.orderedGroups.filter((item) => /legal|utilit/i.test(item.name)),
      (item) => `${item.label || item.gtmName} -> ${item.href}`,
      (item) => `${item.name}${item.title ? ` / ${item.title}` : ''} (${item.totalLinks || 0} links)`
    ),
  ];

  return {
    context,
    config,
    localeCode: config.localeCode,
    sample: config.sample,
    headResults,
    headerResults: { direct: headerDirect, ordered: headerOrdered },
    footerResults: { ordered: footerOrdered },
  };
}

export async function runGlobalElementsAlignment(options = {}) {
  const analysis = await collectGlobalElementsAnalysis(options);
  const outDir = join(analysis.context.siteRoot, 'locales', analysis.localeCode, 'import-tests');
  const outFile = join(outDir, analysis.config.reportFileName);

  if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });

  const report = buildMarkdown({
    mapping: analysis.context.mapping,
    localeCode: analysis.localeCode,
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
  const outDir = join(analysis.context.siteRoot, 'locales', analysis.localeCode, 'import-tests');
  const outFile = join(outDir, analysis.config.planFileName);

  if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });

  const plan = buildImportPlan({
    mapping: analysis.context.mapping,
    localeCode: analysis.localeCode,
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
  return Object.keys(context.system.system.languages)
    .filter((localeCode) => existsSync(join(context.siteRoot, 'locales', localeCode, 'html', 'about-us.html')))
    .sort();
}

export { parseArgs, resolveSampleConfig, resolveSiteRoot, slugToLabel };