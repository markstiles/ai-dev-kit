import { createManagementClient } from '@kontent-ai/management-sdk';
import { parse } from 'node-html-parser';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'fs';
import { dirname, extname, join, relative, resolve } from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const DEFAULT_LANGUAGE_ID = '00000000-0000-0000-0000-000000000000';

const siteDirArg = process.argv[2];
const localeCode = process.argv[3];
const outputReportPathArg = process.argv[4];
const extensionToStrip = process.argv[5] || '.html';
const indexFileName = process.argv[6] || 'index';

if (!siteDirArg || !localeCode) {
    console.error('Usage: node search.mjs <siteDir> <localeCode> [outputReportPath] [extensionToStrip] [indexFileName]');
    process.exit(1);
}

const siteDir = resolve(process.cwd(), siteDirArg);
const exportDefinitionPath = join(siteDir, 'export-definition.json');

if (!existsSync(exportDefinitionPath)) {
    console.error(`Error: export-definition.json not found at ${exportDefinitionPath}`);
    process.exit(1);
}

const exportDefinition = JSON.parse(readFileSync(exportDefinitionPath, 'utf8'));
const localeConfig = Array.isArray(exportDefinition.availableLocales)
    ? exportDefinition.availableLocales.find(locale => locale.code === localeCode)
    : null;

if (!localeConfig) {
    console.error(`Error: locale '${localeCode}' was not found in ${exportDefinitionPath}`);
    process.exit(1);
}

const cmsLangCode = localeConfig.cmsLangCode;
if (!cmsLangCode) {
    console.error(`Error: locale '${localeCode}' does not define cmsLangCode in export-definition.json`);
    process.exit(1);
}

const htmlDir = join(siteDir, 'locales', localeCode, 'html');
if (!existsSync(htmlDir)) {
    console.error(`Error: HTML directory not found at ${htmlDir}`);
    process.exit(1);
}

const outputReportPath = outputReportPathArg
    ? resolve(process.cwd(), outputReportPathArg)
    : join(siteDir, 'locales', localeCode, 'page-node-search-report.json');

dotenv.config({ path: join(siteDir, '.env') });

const environmentId = process.env.KONTENT_ENVIRONMENT_ID;
const apiKey = process.env.KONTENT_API_KEY;

if (!environmentId || !apiKey) {
    console.error('Error: KONTENT_ENVIRONMENT_ID and KONTENT_API_KEY environment variables are required.');
    process.exit(1);
}

const analyzerRulesPath = join(siteDir, 'kontent-ai-analyzer-rules.json');
let ignorePaths = [];
let pathRemappings = [];

if (existsSync(analyzerRulesPath)) {
    const rules = JSON.parse(readFileSync(analyzerRulesPath, 'utf8'));
    ignorePaths = Array.isArray(rules.ignorePaths) ? rules.ignorePaths : [];
    pathRemappings = Array.isArray(rules.pathRemappings) ? rules.pathRemappings : [];
}

const client = createManagementClient({
    environmentId,
    apiKey
});

function getAllHtmlFiles(dirPath, arrayOfFiles = []) {
    const files = readdirSync(dirPath);

    for (const file of files) {
        const fullPath = join(dirPath, file);
        if (statSync(fullPath).isDirectory()) {
            getAllHtmlFiles(fullPath, arrayOfFiles);
            continue;
        }

        if (extname(file) === extensionToStrip) {
            arrayOfFiles.push(fullPath);
        }
    }

    return arrayOfFiles;
}

function normalizeWhitespace(value) {
    return String(value || '').replace(/\s+/g, ' ').trim();
}

function normalizeText(value) {
    return normalizeWhitespace(value)
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '');
}

function safeUrlPath(value) {
    const text = normalizeWhitespace(value);
    if (!text) {
        return '';
    }

    try {
        if (text.startsWith('http://') || text.startsWith('https://')) {
            return new URL(text).pathname || '/';
        }
    } catch {
        return text;
    }

    return text;
}

function stripCmsPrefix(pathValue) {
    if (!pathValue) {
        return '';
    }

    let normalized = safeUrlPath(pathValue);
    if (!normalized.startsWith('/')) {
        normalized = `/${normalized}`;
    }

    let prefix = cmsLangCode === '/' ? '' : cmsLangCode;
    if (prefix && !prefix.startsWith('/')) {
        prefix = `/${prefix}`;
    }

    if (prefix && normalized.startsWith(prefix)) {
        normalized = normalized.slice(prefix.length) || '/';
    }

    return normalized.endsWith('/') && normalized !== '/' ? normalized.slice(0, -1) : normalized;
}

function tokenize(value) {
    return normalizeText(value)
        .split(/[^a-z0-9]+/)
        .filter(Boolean);
}

function jaccardSimilarity(tokensA, tokensB) {
    const setA = new Set(tokensA);
    const setB = new Set(tokensB);
    const intersection = [...setA].filter(token => setB.has(token)).length;
    const union = new Set([...setA, ...setB]).size;

    return union === 0 ? 0 : intersection / union;
}

function levenshtein(a, b) {
    const m = a.length;
    const n = b.length;
    const dp = Array.from({ length: m + 1 }, (_, index) => [index, ...Array(n).fill(0)]);

    for (let column = 0; column <= n; column++) {
        dp[0][column] = column;
    }

    for (let row = 1; row <= m; row++) {
        for (let column = 1; column <= n; column++) {
            dp[row][column] = a[row - 1] === b[column - 1]
                ? dp[row - 1][column - 1]
                : 1 + Math.min(dp[row - 1][column], dp[row][column - 1], dp[row - 1][column - 1]);
        }
    }

    return dp[m][n];
}

function textSimilarity(left, right) {
    const a = normalizeText(left);
    const b = normalizeText(right);

    if (!a || !b) {
        return 0;
    }

    if (a === b) {
        return 1;
    }

    const maxLength = Math.max(a.length, b.length);
    const levScore = maxLength === 0 ? 1 : 1 - levenshtein(a, b) / maxLength;
    const jaccardScore = jaccardSimilarity(tokenize(a), tokenize(b));

    return Math.max(levScore * 0.6 + jaccardScore * 0.4, levScore);
}

function addIndexedValue(index, rawValue, node, fieldName) {
    const normalized = normalizeText(rawValue);
    if (!normalized) {
        return;
    }

    if (!index.has(normalized)) {
        index.set(normalized, []);
    }

    index.get(normalized).push({ node, fieldName, value: rawValue });
}

function extractMetaContent(root, selector) {
    return normalizeWhitespace(root.querySelector(selector)?.getAttribute('content') || '');
}

function extractPageSignature(filePath) {
    const html = readFileSync(filePath, 'utf8');
    const root = parse(html);
    const title = normalizeWhitespace(root.querySelector('title')?.text || '');
    const h1 = normalizeWhitespace(root.querySelector('h1')?.text || '');
    const ogTitle = extractMetaContent(root, 'meta[property="og:title"]');
    const twitterTitle = extractMetaContent(root, 'meta[name="twitter:title"]');
    const metaDescription = extractMetaContent(root, 'meta[name="description"]');
    const canonicalUrl = normalizeWhitespace(root.querySelector('link[rel="canonical"]')?.getAttribute('href') || '');

    return {
        title,
        h1,
        ogTitle,
        twitterTitle,
        metaDescription,
        canonicalUrl,
        canonicalPath: stripCmsPrefix(canonicalUrl)
    };
}

function computeUrlPath(filePath) {
    let relativePath = relative(htmlDir, filePath).replace(/\\/g, '/');

    const escapedExt = extensionToStrip.replace(/\./g, '\\.');
    const indexNames = indexFileName.split(',');
    const indexRegexStr = indexNames.map(name => `\\/${name}${escapedExt}$|^${name}${escapedExt}$`).join('|');
    const indexRegex = new RegExp(indexRegexStr);
    const extRegex = new RegExp(`${escapedExt}$`);

    let urlPath = relativePath.replace(indexRegex, '').replace(extRegex, '');

    if (!urlPath.startsWith('/')) {
        urlPath = `/${urlPath}`;
    }

    if (indexNames.some(name => urlPath === `/${name}`) || urlPath === '' || urlPath === '/') {
        urlPath = '/';
    }

    const localPrefix = `/${localeCode}`;
    if (urlPath.startsWith(`${localPrefix}/`)) {
        urlPath = urlPath.slice(localPrefix.length);
    } else if (urlPath === localPrefix) {
        urlPath = '/';
    }

    let remappedFrom = null;
    for (const remap of pathRemappings) {
        const from = remap.from.endsWith('/') ? remap.from.slice(0, -1) : remap.from;
        const to = remap.to.endsWith('/') ? remap.to.slice(0, -1) : remap.to;
        if (urlPath === from || urlPath.startsWith(`${from}/`)) {
            remappedFrom = urlPath;
            urlPath = to + urlPath.slice(from.length);
            break;
        }
    }

    return {
        relativePath,
        urlPath: stripCmsPrefix(urlPath),
        remappedFrom
    };
}

function matchesLanguage(variantLanguage) {
    if (!variantLanguage) {
        return false;
    }

    if (normalizeText(cmsLangCode) === 'master') {
        return variantLanguage.id === DEFAULT_LANGUAGE_ID;
    }

    const normalizedTargets = new Set([
        normalizeText(cmsLangCode),
        normalizeText(localeCode),
        normalizeText(localeConfig.name || '')
    ]);

    return normalizedTargets.has(normalizeText(variantLanguage.codename || ''))
        || normalizedTargets.has(normalizeText(variantLanguage.name || ''));
}

function getElementValueMap(elements) {
    const values = new Map();

    for (const element of elements || []) {
        const elementId = element.element?.id;
        if (elementId) {
            values.set(elementId, element.value);
        }

        const codename = element.element?.codename;
        if (codename) {
            values.set(codename, element.value);
        }
    }

    return values;
}

function toTextValue(value) {
    if (typeof value === 'string') {
        return normalizeWhitespace(value);
    }

    return '';
}

function buildPageNodeRecord(variant) {
    const values = getElementValueMap(variant.elements);
    const urlPath = toTextValue(values.get('6393cd99-d83c-4cc8-b95d-43b6bb382001') || values.get('url'));
    const heading = toTextValue(values.get('2a0ab685-90bf-420c-958b-26ab166c5a62'));
    const metaTitle = toTextValue(values.get('2dd79f34-6992-433c-86d3-72d7f047e744'));
    const canonicalUrl = toTextValue(values.get('1b399d4e-b156-4eb0-b007-0166fa26c101'));
    const record = {
        id: variant.item.id,
        name: variant.item.name || '',
        urlPath,
        normalizedUrlPath: stripCmsPrefix(urlPath),
        heading,
        metaTitle,
        canonicalUrl,
        normalizedCanonicalPath: stripCmsPrefix(canonicalUrl)
    };

    return record;
}

function addCandidate(candidateMap, node, source, value, score) {
    if (!candidateMap.has(node.id)) {
        candidateMap.set(node.id, {
            node,
            score: 0,
            matchedBy: new Set(),
            evidence: []
        });
    }

    const entry = candidateMap.get(node.id);
    entry.score += score;
    entry.matchedBy.add(source);
    entry.evidence.push({ source, value, score: Math.round(score * 1000) / 1000 });
}

function scoreNodeAgainstSignature(signature, node) {
    let score = 0;
    const matchedBy = [];

    const fieldChecks = [
        ['h1', signature.h1, node.heading, 1.6, 0.84],
        ['metaTitle', signature.title, node.metaTitle, 1.4, 0.82],
        ['ogTitle', signature.ogTitle, node.metaTitle, 1.2, 0.82],
        ['twitterTitle', signature.twitterTitle, node.metaTitle, 1.1, 0.82],
        ['canonical', signature.canonicalPath, node.normalizedCanonicalPath || node.normalizedUrlPath, 1.5, 0.9],
        ['itemName', signature.h1 || signature.title, node.name, 0.8, 0.84]
    ];

    for (const [fieldName, left, right, weight, threshold] of fieldChecks) {
        const similarity = textSimilarity(left, right);
        if (similarity >= threshold) {
            score += similarity * weight;
            matchedBy.push(fieldName);
        }
    }

    return {
        score,
        matchedBy
    };
}

async function main() {
    console.log(`Scanning HTML files in ${htmlDir}...`);
    const htmlFiles = getAllHtmlFiles(htmlDir);

    console.log(`Fetching page_node variants for locale '${localeCode}' (${cmsLangCode})...`);
    const variantsResponse = await client
        .listLanguageVariantsOfContentType()
        .byTypeCodename('page_node')
        .toAllPromise();

    const pageNodes = variantsResponse.data.items
        .filter(variant => matchesLanguage(variant.language))
        .map(buildPageNodeRecord)
        .filter(node => Boolean(node.urlPath));

    console.log(`Loaded ${pageNodes.length} candidate page nodes for search.`);

    const headingIndex = new Map();
    const metaTitleIndex = new Map();
    const canonicalIndex = new Map();
    const itemNameIndex = new Map();

    for (const node of pageNodes) {
        addIndexedValue(headingIndex, node.heading, node, 'h1');
        addIndexedValue(metaTitleIndex, node.metaTitle, node, 'metaTitle');
        addIndexedValue(canonicalIndex, node.normalizedCanonicalPath || node.normalizedUrlPath, node, 'canonical');
        addIndexedValue(itemNameIndex, node.name, node, 'itemName');
    }

    const report = {
        generatedAt: new Date().toISOString(),
        site: exportDefinition.slug || exportDefinition.domain,
        locale: localeCode,
        cmsLangCode,
        totalScanned: htmlFiles.length,
        totalPageNodesSearched: pageNodes.length,
        summary: {
            matched: 0,
            renamedPaths: 0,
            unchangedPaths: 0,
            unmatched: 0
        },
        matched: {},
        unmatched: []
    };

    for (const filePath of htmlFiles) {
        const { relativePath, urlPath, remappedFrom } = computeUrlPath(filePath);

        if (ignorePaths.some(ignored => urlPath === ignored || urlPath.startsWith(`${ignored}/`))) {
            continue;
        }

        const signature = extractPageSignature(filePath);
        const candidateMap = new Map();

        const exactLookups = [
            ['h1', signature.h1, headingIndex, 1.7],
            ['metaTitle', signature.title, metaTitleIndex, 1.5],
            ['ogTitle', signature.ogTitle, metaTitleIndex, 1.2],
            ['twitterTitle', signature.twitterTitle, metaTitleIndex, 1.1],
            ['canonical', signature.canonicalPath, canonicalIndex, 1.8],
            ['itemName', signature.h1 || signature.title, itemNameIndex, 0.9]
        ];

        for (const [source, value, index, weight] of exactLookups) {
            const normalized = normalizeText(value);
            if (!normalized || !index.has(normalized)) {
                continue;
            }

            for (const match of index.get(normalized)) {
                addCandidate(candidateMap, match.node, source, value, weight);
            }
        }

        if (candidateMap.size === 0) {
            for (const node of pageNodes) {
                const scored = scoreNodeAgainstSignature(signature, node);
                if (scored.score >= 1.15) {
                    addCandidate(candidateMap, node, 'content-fuzzy', signature.h1 || signature.title, scored.score);
                    const entry = candidateMap.get(node.id);
                    for (const matchedBy of scored.matchedBy) {
                        entry.matchedBy.add(matchedBy);
                    }
                }
            }
        }

        const sortedCandidates = [...candidateMap.values()].sort((left, right) => right.score - left.score);
        const best = sortedCandidates[0];

        if (!best) {
            report.unmatched.push({
                file: relativePath,
                fileUrlPath: urlPath,
                extracted: signature
            });
            report.summary.unmatched += 1;
            continue;
        }

        const normalizedNodePath = stripCmsPrefix(best.node.urlPath);
        const pathStatus = normalizedNodePath === urlPath ? 'unchanged' : 'renamed';

        if (pathStatus === 'renamed') {
            report.summary.renamedPaths += 1;
        } else {
            report.summary.unchangedPaths += 1;
        }

        report.summary.matched += 1;
        report.matched[relativePath] = {
            fileUrlPath: urlPath,
            remappedFrom,
            extracted: signature,
            matchedNode: {
                id: best.node.id,
                name: best.node.name,
                urlPath: best.node.urlPath,
                normalizedUrlPath: normalizedNodePath,
                heading: best.node.heading,
                metaTitle: best.node.metaTitle,
                canonicalUrl: best.node.canonicalUrl
            },
            matchType: best.matchedBy.has('content-fuzzy') ? 'content-fuzzy' : 'content-exact',
            matchedBy: [...best.matchedBy],
            confidence: Math.round(Math.min(best.score / 3, 1) * 1000) / 1000,
            pathStatus,
            evidence: best.evidence,
            alternativeCandidates: sortedCandidates.slice(1, 4).map(candidate => ({
                id: candidate.node.id,
                name: candidate.node.name,
                urlPath: candidate.node.urlPath,
                confidence: Math.round(Math.min(candidate.score / 3, 1) * 1000) / 1000,
                matchedBy: [...candidate.matchedBy]
            }))
        };
    }

    writeFileSync(outputReportPath, JSON.stringify(report, null, 2), 'utf8');
    console.log(`Search report written to ${outputReportPath}`);
    console.log(`Matched: ${report.summary.matched}, Renamed: ${report.summary.renamedPaths}, Unmatched: ${report.summary.unmatched}`);
}

main().catch(error => {
    console.error('Fatal error while running file-to-node search:', error);
    process.exit(1);
});