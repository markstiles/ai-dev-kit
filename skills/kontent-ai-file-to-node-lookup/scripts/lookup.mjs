import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'fs';
import { join, relative, extname, dirname, resolve } from 'path';
import { createRequire } from 'module';

const DEFAULT_LANGUAGE_ID = '00000000-0000-0000-0000-000000000000';

const htmlDir = process.argv[2];
const pageNodesPath = process.argv[3];
const localLangCode = process.argv[4];
const cmsLangCode = process.argv[5];
const reportPath = process.argv[6];
const extensionToStrip = process.argv[7] || '.html';
const indexFileName = process.argv[8] || 'index';

if (!htmlDir || !pageNodesPath || !localLangCode || !cmsLangCode || !reportPath) {
    console.error('Usage: node lookup.mjs <htmlDir> <pageNodesJsonPath> <localLangCode> <cmsLangCode> <outputReportPath> [extensionToStrip] [indexFileName]');
    process.exit(1);
}

if (!existsSync(htmlDir) || !existsSync(pageNodesPath)) {
    console.error('Error: htmlDir or pageNodesPath does not exist.');
    process.exit(1);
}

const siteDir = resolve(dirname(pageNodesPath));
const exportDefinitionPath = join(siteDir, 'export-definition.json');
const analyzerRulesPath = resolve(dirname(pageNodesPath), 'kontent-ai-analyzer-rules.json');
const packageRoot = findPackageRoot(siteDir);
const workspaceRequire = createRequire(join(packageRoot, 'package.json'));
const { createManagementClient } = workspaceRequire('@kontent-ai/management-sdk');
const dotenv = workspaceRequire('dotenv');
const { parse } = workspaceRequire('node-html-parser');

function findPackageRoot(startDir) {
    let currentDir = startDir;

    while (true) {
        const packageJsonPath = join(currentDir, 'package.json');
        if (existsSync(packageJsonPath)) {
            return currentDir;
        }

        const parentDir = dirname(currentDir);
        if (parentDir === currentDir) {
            return process.cwd();
        }

        currentDir = parentDir;
    }
}

let ignorePaths = [];
let pathRemappings = [];
let exactPathRemappings = new Map();
let prefixPathRemappings = [];
let pathConflictResolutions = [];
let pathConflictResolutionMap = new Map();
let fuzzyMatchThreshold = 0.6;
if (existsSync(analyzerRulesPath)) {
    const rules = JSON.parse(readFileSync(analyzerRulesPath, 'utf8'));
    ignorePaths = Array.isArray(rules.ignorePaths) ? rules.ignorePaths : [];
    pathRemappings = Array.isArray(rules.pathRemappings) ? [...rules.pathRemappings] : [];
    pathConflictResolutions = Array.isArray(rules.pathConflictResolutions) ? rules.pathConflictResolutions : [];
    if (typeof rules.fuzzyMatchThreshold === 'number') {
        fuzzyMatchThreshold = rules.fuzzyMatchThreshold;
    }
    pathRemappings.sort((left, right) => {
        const leftFrom = typeof left?.from === 'string' ? left.from.replace(/\/+$/, '') : '';
        const rightFrom = typeof right?.from === 'string' ? right.from.replace(/\/+$/, '') : '';
        return rightFrom.length - leftFrom.length;
    });
    for (const remap of pathRemappings) {
        const from = typeof remap?.from === 'string' ? remap.from.replace(/\/+$/, '') : '';
        const to = typeof remap?.to === 'string' ? remap.to.replace(/\/+$/, '') : '';
        if (!from || !to) {
            continue;
        }

        exactPathRemappings.set(from, to);
        prefixPathRemappings.push({ from, to });
    }
    pathConflictResolutionMap = new Map(
        pathConflictResolutions
            .map(resolution => {
                const destinationPath = normalizeComparablePath(resolution?.destinationPath);
                const preferredSource = normalizeComparablePath(resolution?.preferredSource);
                const blockedSources = Array.isArray(resolution?.blockedSources)
                    ? resolution.blockedSources.map(source => normalizeComparablePath(source)).filter(Boolean)
                    : [];

                if (!destinationPath || !preferredSource) {
                    return null;
                }

                return [destinationPath, {
                    destinationPath,
                    preferredSource,
                    blockedSources,
                    classification: resolution?.classification || 'structural-conflict',
                    notes: resolution?.notes || ''
                }];
            })
            .filter(Boolean)
    );
    if (ignorePaths.length > 0) {
        console.log(`Loaded ${ignorePaths.length} ignored paths from kontent-ai-analyzer-rules.json`);
    }
    if (pathRemappings.length > 0) {
        console.log(`Loaded ${pathRemappings.length} path remappings from kontent-ai-analyzer-rules.json`);
    }
    console.log(`Fuzzy match threshold: ${fuzzyMatchThreshold}`);
}

console.log(`Loading page nodes from ${pageNodesPath}...`);
const pageNodeDictionary = JSON.parse(readFileSync(pageNodesPath, 'utf8'));
const normalizedPageNodeDictionary = buildNormalizedPageNodeDictionary(pageNodeDictionary);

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

    const candidatePrefixes = new Set();

    let prefix = cmsLangCode === '/' ? '' : cmsLangCode;
    if (prefix && !prefix.startsWith('/')) {
        prefix = `/${prefix}`;
    }
    if (prefix) {
        candidatePrefixes.add(prefix);
    }

    candidatePrefixes.add('/master');

    for (const candidatePrefix of candidatePrefixes) {
        if (normalized === candidatePrefix || normalized.startsWith(`${candidatePrefix}/`)) {
            normalized = normalized.slice(candidatePrefix.length) || '/';
            break;
        }
    }

    return normalized.endsWith('/') && normalized !== '/' ? normalized.slice(0, -1) : normalized;
}

function normalizeComparablePath(pathValue) {
    const normalized = stripCmsPrefix(pathValue);
    return normalized || '';
}

function shouldIgnorePath(rawUrlPath) {
    return ignorePaths.some(ignoreRule => {
        const descendantOnly = ignoreRule.endsWith('/*');
        const rule = normalizeComparablePath(descendantOnly ? ignoreRule.slice(0, -2) : ignoreRule);
        if (!rule) {
            return false;
        }

        if (descendantOnly) {
            return rawUrlPath.startsWith(`${rule}/`);
        }

        return rawUrlPath === rule || rawUrlPath.startsWith(`${rule}/`);
    });
}

function tokenizePath(pathValue) {
    return pathValue.toLowerCase().split('-').filter(Boolean);
}

function tokenizeText(value) {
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
    for (let column = 0; column <= n; column++) dp[0][column] = column;
    for (let row = 1; row <= m; row++) {
        for (let column = 1; column <= n; column++) {
            dp[row][column] = a[row - 1] === b[column - 1]
                ? dp[row - 1][column - 1]
                : 1 + Math.min(dp[row - 1][column], dp[row][column - 1], dp[row - 1][column - 1]);
        }
    }
    return dp[m][n];
}

function normalizedLevenshtein(a, b) {
    const dist = levenshtein(a, b);
    const maxLen = Math.max(a.length, b.length);
    return maxLen === 0 ? 1 : 1 - dist / maxLen;
}

function getHybridScoreDetails(slugA, slugB) {
    const tokA = tokenizePath(slugA);
    const tokB = tokenizePath(slugB);
    const isShort = tokA.length <= 1 || tokB.length <= 1;
    const jWeight = isShort ? 0 : 0.7;
    const lWeight = isShort ? 1 : 0.3;
    const jaccard = jaccardSimilarity(tokA, tokB);
    const lev = normalizedLevenshtein(slugA, slugB);
    return {
        score: jaccard * jWeight + lev * lWeight,
        jaccard,
        levenshtein: lev,
        weights: {
            jaccard: jWeight,
            levenshtein: lWeight
        }
    };
}

function hybridScore(slugA, slugB) {
    return getHybridScoreDetails(slugA, slugB).score;
}

function textSimilarity(left, right) {
    const a = normalizeText(left);
    const b = normalizeText(right);
    if (!a || !b) return 0;
    if (a === b) return 1;

    const maxLength = Math.max(a.length, b.length);
    const levScore = maxLength === 0 ? 1 : 1 - levenshtein(a, b) / maxLength;
    const jaccardScore = jaccardSimilarity(tokenizeText(a), tokenizeText(b));
    return Math.max(levScore * 0.6 + jaccardScore * 0.4, levScore);
}

function buildParentIndex(nodes, cmsPrefixCode) {
    const index = new Map();
    let prefix = cmsPrefixCode === '/' ? '' : cmsPrefixCode;
    if (prefix && !prefix.startsWith('/')) prefix = '/' + prefix;

    for (const [urlKey, node] of Object.entries(nodes)) {
        let clean = urlKey.endsWith('/') ? urlKey.slice(0, -1) : urlKey;
        if (prefix && clean.startsWith(prefix)) {
            clean = clean.slice(prefix.length) || '/';
        }
        const parts = clean.split('/').filter(Boolean);
        const slug = parts[parts.length - 1] || '';
        const parentPath = '/' + parts.slice(0, -1).join('/');
        if (!index.has(parentPath)) index.set(parentPath, []);
        index.get(parentPath).push({ slug, urlKey, node });
    }

    return index;
}

function getAllHtmlFiles(dirPath, arrayOfFiles = []) {
    const files = readdirSync(dirPath);
    files.forEach(file => {
        const fullPath = join(dirPath, file);
        if (statSync(fullPath).isDirectory()) {
            getAllHtmlFiles(fullPath, arrayOfFiles);
        } else if (extname(file) === extensionToStrip) {
            arrayOfFiles.push(fullPath);
        }
    });
    return arrayOfFiles;
}

function applyPathRemapping(urlPath) {
    const exactTarget = exactPathRemappings.get(urlPath);
    if (exactTarget) {
        return { urlPath: exactTarget, remappedFrom: urlPath };
    }

    for (const remap of prefixPathRemappings) {
        if (urlPath.startsWith(remap.from + '/')) {
            return {
                urlPath: remap.to + urlPath.slice(remap.from.length),
                remappedFrom: urlPath
            };
        }
    }

    return { urlPath, remappedFrom: null };
}

function getPrefixPriority(pathValue) {
    const normalizedPath = safeUrlPath(pathValue || '');

    let cmsPrefix = cmsLangCode === '/' ? '' : cmsLangCode;
    if (cmsPrefix && !cmsPrefix.startsWith('/')) {
        cmsPrefix = `/${cmsPrefix}`;
    }

    if (cmsPrefix && (normalizedPath === cmsPrefix || normalizedPath.startsWith(`${cmsPrefix}/`))) {
        return 3;
    }

    if (normalizedPath === '/master' || normalizedPath.startsWith('/master/')) {
        return 2;
    }

    return 1;
}

function buildNormalizedPageNodeDictionary(nodes) {
    const index = new Map();

    for (const [urlKey, node] of Object.entries(nodes)) {
        const normalizedKey = normalizeComparablePath(urlKey);
        if (!normalizedKey) {
            continue;
        }

        if (!index.has(normalizedKey)) {
            index.set(normalizedKey, []);
        }

        index.get(normalizedKey).push({ node, matchedPath: urlKey });
    }

    for (const candidates of index.values()) {
        candidates.sort((left, right) => getPrefixPriority(right.matchedPath) - getPrefixPriority(left.matchedPath));
    }

    return index;
}

function computeBaseUrlPath(filePath) {
    let relativePath = relative(htmlDir, filePath).replace(/\\/g, '/');
    const escapedExt = extensionToStrip.replace(/\./g, '\\.');
    const indexNames = indexFileName.split(',');
    const indexRegexStr = indexNames.map(name => `\\/${name}${escapedExt}$|^${name}${escapedExt}$`).join('|');
    const indexRegex = new RegExp(indexRegexStr);
    const extRegex = new RegExp(`${escapedExt}$`);

    let urlPath = relativePath.replace(indexRegex, '').replace(extRegex, '');
    if (!urlPath.startsWith('/')) urlPath = '/' + urlPath;
    if (indexNames.some(name => urlPath === `/${name}`) || urlPath === '' || urlPath === '/') {
        urlPath = '/';
    }

    const localPrefix = `/${localLangCode}`;
    if (urlPath.startsWith(`${localPrefix}/`)) {
        urlPath = urlPath.substring(localPrefix.length);
    } else if (urlPath === localPrefix) {
        urlPath = '/';
    }

    return { relativePath, urlPath };
}

function tryExactMatch(urlPath) {
    let prefix = cmsLangCode === '/' ? '' : cmsLangCode;
    if (prefix && !prefix.startsWith('/')) prefix = '/' + prefix;

    const permutations = [
        `${prefix}${urlPath}`,
        `${prefix}${urlPath === '/' ? '' : urlPath}/`,
        urlPath,
        `${urlPath === '/' ? '' : urlPath}/`
    ];

    for (const attemptedPath of [...new Set(permutations)]) {
        if (pageNodeDictionary[attemptedPath]) {
            return { node: pageNodeDictionary[attemptedPath], matchedPath: attemptedPath };
        }
    }

    const normalizedUrlPath = normalizeComparablePath(urlPath);
    const normalizedCandidates = normalizedPageNodeDictionary.get(normalizedUrlPath);
    if (normalizedCandidates?.length) {
        return normalizedCandidates[0];
    }

    return null;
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

function addIndexedValue(index, rawValue, node) {
    const normalized = normalizeText(rawValue);
    if (!normalized) return;
    if (!index.has(normalized)) index.set(normalized, []);
    index.get(normalized).push(node);
}

function getElementValueMap(elements) {
    const values = new Map();
    for (const element of elements || []) {
        if (element.element?.id) values.set(element.element.id, element.value);
        if (element.element?.codename) values.set(element.element.codename, element.value);
    }
    return values;
}

function toTextValue(value) {
    return typeof value === 'string' ? normalizeWhitespace(value) : '';
}

function buildPageNodeRecord(variant) {
    const values = getElementValueMap(variant.elements);
    const urlPath = toTextValue(values.get('6393cd99-d83c-4cc8-b95d-43b6bb382001') || values.get('url'));
    const heading = toTextValue(values.get('2a0ab685-90bf-420c-958b-26ab166c5a62'));
    const metaTitle = toTextValue(values.get('2dd79f34-6992-433c-86d3-72d7f047e744'));
    const canonicalUrl = toTextValue(values.get('1b399d4e-b156-4eb0-b007-0166fa26c101'));
    return {
        id: variant.item.id,
        name: variant.item.name || '',
        urlPath,
        normalizedUrlPath: stripCmsPrefix(urlPath),
        heading,
        metaTitle,
        canonicalUrl,
        normalizedCanonicalPath: stripCmsPrefix(canonicalUrl)
    };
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

    return { score, matchedBy };
}

async function initializeSearchContext() {
    if (!existsSync(exportDefinitionPath)) {
        console.log('Search phase disabled: export-definition.json not found.');
        return null;
    }

    const exportDefinition = JSON.parse(readFileSync(exportDefinitionPath, 'utf8'));
    const localeConfig = Array.isArray(exportDefinition.availableLocales)
        ? exportDefinition.availableLocales.find(locale => locale.code === localLangCode || locale.cmsLangCode === cmsLangCode)
        : null;
    if (!localeConfig) {
        console.log(`Search phase disabled: locale '${localLangCode}' not found in export-definition.json.`);
        return null;
    }

    dotenv.config({ path: join(siteDir, '.env') });
    const environmentId = process.env.KONTENT_ENVIRONMENT_ID;
    const apiKey = process.env.KONTENT_API_KEY;
    if (!environmentId || !apiKey) {
        console.log('Search phase disabled: Kontent.ai credentials not available in site .env.');
        return null;
    }

    const client = createManagementClient({ environmentId, apiKey });
    const languagesResponse = await client.listLanguages().toAllPromise();
    const languageById = new Map(
        (languagesResponse.data.items || []).map(language => [language.id, {
            id: language.id,
            codename: language.codename || '',
            name: language.name || ''
        }])
    );
    console.log(`Fetching page_node variants for search phase (${localLangCode}/${cmsLangCode})...`);
    const variantsResponse = await client.listLanguageVariantsOfContentType().byTypeCodename('page_node').toAllPromise();

    const matchesLanguage = variantLanguage => {
        if (!variantLanguage) return false;
        const resolvedLanguage = languageById.get(variantLanguage.id) || variantLanguage;
        if (normalizeText(cmsLangCode) === 'master') {
            return resolvedLanguage.id === DEFAULT_LANGUAGE_ID;
        }
        const normalizedTargets = new Set([
            normalizeText(cmsLangCode),
            normalizeText(localLangCode),
            normalizeText(localeConfig.name || '')
        ]);
        return normalizedTargets.has(normalizeText(resolvedLanguage.codename || ''))
            || normalizedTargets.has(normalizeText(resolvedLanguage.name || ''));
    };

    const pageNodes = variantsResponse.data.items
        .filter(variant => matchesLanguage(variant.language))
        .map(buildPageNodeRecord)
        .filter(node => Boolean(node.urlPath));

    const headingIndex = new Map();
    const metaTitleIndex = new Map();
    const canonicalIndex = new Map();
    const itemNameIndex = new Map();
    for (const node of pageNodes) {
        addIndexedValue(headingIndex, node.heading, node);
        addIndexedValue(metaTitleIndex, node.metaTitle, node);
        addIndexedValue(canonicalIndex, node.normalizedCanonicalPath || node.normalizedUrlPath, node);
        addIndexedValue(itemNameIndex, node.name, node);
    }

    console.log(`Search phase ready with ${pageNodes.length} page nodes.`);
    return { pageNodes, headingIndex, metaTitleIndex, canonicalIndex, itemNameIndex };
}

function findSearchMatch(searchContext, filePath) {
    const signature = extractPageSignature(filePath);
    const candidateMap = new Map();

    const addCandidate = (node, source, value, score) => {
        if (!candidateMap.has(node.id)) {
            candidateMap.set(node.id, { node, score: 0, matchedBy: new Set(), evidence: [] });
        }
        const entry = candidateMap.get(node.id);
        entry.score += score;
        entry.matchedBy.add(source);
        entry.evidence.push({ source, value, score: Math.round(score * 1000) / 1000 });
    };

    const exactLookups = [
        ['h1', signature.h1, searchContext.headingIndex, 1.7],
        ['metaTitle', signature.title, searchContext.metaTitleIndex, 1.5],
        ['ogTitle', signature.ogTitle, searchContext.metaTitleIndex, 1.2],
        ['twitterTitle', signature.twitterTitle, searchContext.metaTitleIndex, 1.1],
        ['canonical', signature.canonicalPath, searchContext.canonicalIndex, 1.8],
        ['itemName', signature.h1 || signature.title, searchContext.itemNameIndex, 0.9]
    ];

    for (const [source, value, index, weight] of exactLookups) {
        const normalized = normalizeText(value);
        if (!normalized || !index.has(normalized)) continue;
        for (const node of index.get(normalized)) {
            addCandidate(node, source, value, weight);
        }
    }

    if (candidateMap.size === 0) {
        for (const node of searchContext.pageNodes) {
            const scored = scoreNodeAgainstSignature(signature, node);
            if (scored.score >= 1.15) {
                addCandidate(node, 'search', signature.h1 || signature.title, scored.score);
                const entry = candidateMap.get(node.id);
                for (const matchedBy of scored.matchedBy) entry.matchedBy.add(matchedBy);
            }
        }
    }

    const sortedCandidates = [...candidateMap.values()].sort((left, right) => right.score - left.score);
    const best = sortedCandidates[0];
    if (!best) return null;

    return { signature, best, alternatives: sortedCandidates.slice(1, 4) };
}

function buildMatchedEntry(nodeId, matchedPath, matchType, extra = {}) {
    return { nodeId, urlPath: matchedPath, matchType, ...extra };
}

function getResolutionBucket(matchType) {
    if (matchType === 'fuzzy') {
        return { container: 'review', key: 'fuzzy' };
    }

    if (matchType === 'search') {
        return { container: 'review', key: 'search' };
    }

    return { container: 'matched', key: null };
}

function updateMatchTypeSummary(summary, matchType, delta) {
    if (matchType === 'exact') {
        summary.exactMatches += delta;
    } else if (matchType === 'renamed') {
        summary.renamedMatches += delta;
    } else if (matchType === 'fuzzy') {
        summary.fuzzyReviewCandidates += delta;
    } else if (matchType === 'search') {
        summary.searchReviewCandidates += delta;
    }
}

function buildBlockedEntry(relativePath, entry, blockedReason, blockedBy, resolution = null) {
    return {
        file: relativePath,
        fileUrlPath: entry.fileUrlPath || null,
        attemptedMatchType: entry.matchType,
        attemptedNodeId: entry.nodeId,
        attemptedUrlPath: entry.urlPath,
        remappedFrom: entry.remappedFrom || null,
        blockedReason,
        blockedBy: {
            file: blockedBy.file,
            matchType: blockedBy.entry.matchType,
            nodeId: blockedBy.entry.nodeId,
            urlPath: blockedBy.entry.urlPath,
            fileUrlPath: blockedBy.entry.fileUrlPath || null,
            remappedFrom: blockedBy.entry.remappedFrom || null
        },
        resolution: resolution ? {
            destinationPath: resolution.destinationPath,
            preferredSource: resolution.preferredSource,
            classification: resolution.classification,
            notes: resolution.notes
        } : null
    };
}

function getConflictPriority(entry, resolution) {
    const sourcePath = normalizeComparablePath(entry.fileUrlPath || entry.urlPath);
    if (!resolution) {
        return 1;
    }
    if (sourcePath === resolution.preferredSource) {
        return 2;
    }
    if (resolution.blockedSources.includes(sourcePath)) {
        return 0;
    }
    return 1;
}

function tryRecordMatchedEntry(report, claimedDestinations, relativePath, entry) {
    const destinationKey = normalizeComparablePath(entry.urlPath);
    const resolution = pathConflictResolutionMap.get(destinationKey) || null;
    const bucket = getResolutionBucket(entry.matchType);
    const existingClaim = claimedDestinations.get(destinationKey);
    if (existingClaim) {
        const existingPriority = getConflictPriority(existingClaim.entry, resolution);
        const incomingPriority = getConflictPriority(entry, resolution);

        if (incomingPriority > existingPriority) {
            if (existingClaim.bucket.container === 'matched') {
                delete report.matched[existingClaim.file];
            } else {
                delete report.review[existingClaim.bucket.key][existingClaim.file];
            }
            report.blocked.push(buildBlockedEntry(existingClaim.file, existingClaim.entry, 'destination-conflict', {
                file: relativePath,
                entry
            }, resolution));
            report.summary.blockedConflicts += 1;
            updateMatchTypeSummary(report.summary, existingClaim.entry.matchType, -1);
        } else {
            report.blocked.push(buildBlockedEntry(relativePath, entry, 'destination-conflict', existingClaim, resolution));
            report.summary.blockedConflicts += 1;
            return false;
        }
    }

    if (bucket.container === 'matched') {
        report.matched[relativePath] = entry;
    } else {
        report.review[bucket.key][relativePath] = entry;
    }

    claimedDestinations.set(destinationKey, { file: relativePath, entry, bucket });
    return true;
}

async function main() {
    console.log(`Scanning HTML files in ${htmlDir}...`);
    const htmlFiles = getAllHtmlFiles(htmlDir);
    const searchContext = await initializeSearchContext();

    const report = {
        generatedAt: new Date().toISOString(),
        totalScanned: htmlFiles.length,
        matched: {},
        review: {
            fuzzy: {},
            search: {}
        },
        blocked: [],
        unmatched: [],
        summary: {
            exactMatches: 0,
            renamedMatches: 0,
            fuzzyReviewCandidates: 0,
            searchReviewCandidates: 0,
            blockedConflicts: 0,
            unmatched: 0
        }
    };

    const unresolvedEntries = [];
    const claimedDestinations = new Map();

    for (const filePath of htmlFiles) {
        const { relativePath, urlPath: rawUrlPath } = computeBaseUrlPath(filePath);
        const { urlPath: remappedUrlPath, remappedFrom } = applyPathRemapping(rawUrlPath);

        if (shouldIgnorePath(rawUrlPath)) {
            continue;
        }

        const exactMatch = tryExactMatch(rawUrlPath);
        if (exactMatch) {
            const exactEntry = buildMatchedEntry(exactMatch.node.id, exactMatch.matchedPath, 'exact', {
                fileUrlPath: rawUrlPath
            });
            if (tryRecordMatchedEntry(report, claimedDestinations, relativePath, exactEntry)) {
                updateMatchTypeSummary(report.summary, 'exact', 1);
            }
            continue;
        }

        if (remappedFrom && remappedUrlPath !== rawUrlPath) {
            const renamedMatch = tryExactMatch(remappedUrlPath);
            if (renamedMatch) {
                const renamedEntry = buildMatchedEntry(renamedMatch.node.id, renamedMatch.matchedPath, 'renamed', {
                    fileUrlPath: rawUrlPath,
                    remappedFrom
                });
                if (tryRecordMatchedEntry(report, claimedDestinations, relativePath, renamedEntry)) {
                    updateMatchTypeSummary(report.summary, 'renamed', 1);
                }
                continue;
            }
        }

        unresolvedEntries.push({ filePath, relativePath, rawUrlPath, remappedFrom });
    }

    console.log(`Pass 1 complete. Exact: ${report.summary.exactMatches}, Renamed: ${report.summary.renamedMatches}, Remaining: ${unresolvedEntries.length}`);

    console.log(`Running fuzzy pass (threshold: ${fuzzyMatchThreshold})...`);
    const parentIndex = buildParentIndex(pageNodeDictionary, cmsLangCode);
    const searchQueue = [];

    for (const entry of unresolvedEntries) {
        const { relativePath, rawUrlPath, remappedFrom } = entry;
        const parts = rawUrlPath.split('/').filter(Boolean);
        if (parts.length === 0) {
            searchQueue.push(entry);
            continue;
        }

        const fileSlug = parts[parts.length - 1];
        const fileParent = '/' + parts.slice(0, -1).join('/');
        const candidates = parentIndex.get(fileParent) || [];
        let best = null;
        let bestDetails = null;

        for (const candidate of candidates) {
            const details = getHybridScoreDetails(fileSlug, candidate.slug);
            if (!bestDetails || details.score > bestDetails.score) {
                bestDetails = details;
                best = candidate;
            }
        }

        if (best && bestDetails && bestDetails.score >= fuzzyMatchThreshold) {
            const normalizedNodePath = stripCmsPrefix(best.urlKey);
            const fuzzyEntry = buildMatchedEntry(best.node.id, best.urlKey, 'fuzzy', {
                fileUrlPath: rawUrlPath,
                remappedFrom,
                pathStatus: normalizedNodePath === rawUrlPath ? 'unchanged' : 'renamed',
                matchedBy: [
                    ...(bestDetails.weights.jaccard > 0 ? ['path-jaccard'] : []),
                    ...(bestDetails.weights.levenshtein > 0 ? ['path-levenshtein'] : [])
                ],
                confidence: Math.round(bestDetails.score * 1000) / 1000,
                evidence: [
                    {
                        source: 'path-jaccard',
                        value: fileSlug,
                        candidateValue: best.slug,
                        score: Math.round(bestDetails.jaccard * 1000) / 1000,
                        weight: bestDetails.weights.jaccard
                    },
                    {
                        source: 'path-levenshtein',
                        value: fileSlug,
                        candidateValue: best.slug,
                        score: Math.round(bestDetails.levenshtein * 1000) / 1000,
                        weight: bestDetails.weights.levenshtein
                    }
                ]
            });
            if (tryRecordMatchedEntry(report, claimedDestinations, relativePath, fuzzyEntry)) {
                updateMatchTypeSummary(report.summary, 'fuzzy', 1);
            }
            continue;
        }

        searchQueue.push(entry);
    }

    console.log(`Fuzzy phase complete. Review candidates: ${report.summary.fuzzyReviewCandidates}, Remaining: ${searchQueue.length}`);

    if (searchContext) {
        console.log('Running content search phase on remaining pages...');
        for (const entry of searchQueue) {
            const searchMatch = findSearchMatch(searchContext, entry.filePath);
            if (!searchMatch) {
                report.unmatched.push({
                    file: entry.relativePath,
                    fileUrlPath: entry.rawUrlPath
                });
                continue;
            }

            const normalizedNodePath = stripCmsPrefix(searchMatch.best.node.urlPath);
            const searchEntry = buildMatchedEntry(searchMatch.best.node.id, searchMatch.best.node.urlPath, 'search', {
                fileUrlPath: entry.rawUrlPath,
                remappedFrom: entry.remappedFrom,
                pathStatus: normalizedNodePath === entry.rawUrlPath ? 'unchanged' : 'renamed',
                searchMatchType: searchMatch.best.matchedBy.has('search') ? 'content-fuzzy' : 'content-exact',
                matchedBy: [...searchMatch.best.matchedBy],
                confidence: Math.round(Math.min(searchMatch.best.score / 3, 1) * 1000) / 1000,
                evidence: searchMatch.best.evidence,
                extracted: searchMatch.signature,
                alternativeCandidates: searchMatch.alternatives.map(candidate => ({
                    id: candidate.node.id,
                    name: candidate.node.name,
                    urlPath: candidate.node.urlPath,
                    confidence: Math.round(Math.min(candidate.score / 3, 1) * 1000) / 1000,
                    matchedBy: [...candidate.matchedBy]
                }))
            });
            if (tryRecordMatchedEntry(report, claimedDestinations, entry.relativePath, searchEntry)) {
                updateMatchTypeSummary(report.summary, 'search', 1);
            }
        }
        console.log(`Search phase complete. Review candidates: ${report.summary.searchReviewCandidates}, Remaining unmatched: ${report.unmatched.length}`);
    } else {
        for (const entry of searchQueue) {
            report.unmatched.push({
                file: entry.relativePath,
                fileUrlPath: entry.rawUrlPath
            });
        }
    }

    report.summary.unmatched = report.unmatched.length;

    console.log(
        `Scan complete. Exact: ${report.summary.exactMatches}, ` +
        `Renamed: ${report.summary.renamedMatches}, ` +
        `Fuzzy review: ${report.summary.fuzzyReviewCandidates}, ` +
        `Search review: ${report.summary.searchReviewCandidates}, ` +
        `Blocked: ${report.summary.blockedConflicts}, ` +
        `Unmatched: ${report.summary.unmatched}`
    );

    writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf-8');
    console.log(`Report written to ${reportPath}`);
}

main().catch(error => {
    console.error('Fatal error during lookup:', error);
    process.exit(1);
});
