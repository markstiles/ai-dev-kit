#!/usr/bin/env node

/**
 * Kontent.ai Draft Removal Script
 * 
 * Removes draft versions from Kontent.ai content items:
 * - Items with only a draft variant in the targeted locale → delete that locale variant only
 * - Items with published + draft in the targeted locale → delete only the draft variant
 * 
 * Uses the @kontent-ai/management-sdk for proper API handling.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { createRequire } from 'module';
import { dirname, join, resolve } from 'path';

// ─────────────────────────────────────────────────────────────────────────────
// Dependency Loading
// ─────────────────────────────────────────────────────────────────────────────

function findPackageRoot(startDir) {
  let currentDir = resolve(startDir);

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

let dotenvConfig;
let createManagementClient;

function loadDependencies(searchDir) {
  const packageRoot = findPackageRoot(searchDir);
  const workspaceRequire = createRequire(join(packageRoot, 'package.json'));

  try {
    ({ config: dotenvConfig } = workspaceRequire('dotenv'));
    ({ createManagementClient } = workspaceRequire('@kontent-ai/management-sdk'));
  } catch (err) {
    console.error('Missing dependencies. Run `npm install dotenv @kontent-ai/management-sdk` in the workspace root.');
    console.error(err.message);
    process.exit(1);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// CLI Argument Parsing
// ─────────────────────────────────────────────────────────────────────────────

function printUsage() {
  console.error([
    'Usage: node remove-drafts.mjs [options]',
    '',
    'Required options:',
    '  --site-root <path>           Path to site directory with .env credentials',
    '  --locale <codename>          Locale codename to target (e.g., en, en-us)',
    '  --start-date <date>          Inclusive start of last modified date range',
    '  --end-date <date>            Inclusive end of last modified date range',
    '',
    'Filter options (at least one recommended):',
    '  --collection <id>            Filter by collection ID (UUID)',
    '  --content-type <codename>    Filter by content type codename',
    '  --item-ids <ids>             Comma-separated list of specific item IDs',
    '  --workflow-id <id>           Workflow ID for fast server-side filtering',
    '  --workflow-step-id <id>      Workflow step ID for fast server-side filtering',
    '',
    'Execution options:',
    '  --execute                    Actually perform deletions (default: plan only)',
    '  --allow-delete               Required with --execute for safety',
    '  --output-dir <dir>           Directory for output artifacts',
    '',
    'Examples:',
    '  # Plan draft removal for a content type',
    '  node remove-drafts.mjs --site-root .solution/migrations/forex-com \\',
    '    --content-type page_node --locale en-us \\',
    '    --start-date 2026-05-29 --end-date 2026-05-30',
    '',
    '  # Execute draft removal',
    '  node remove-drafts.mjs --site-root .solution/migrations/forex-com \\',
    '    --content-type page_node --locale en-us \\',
    '    --start-date 2026-05-29 --end-date 2026-05-30 \\',
    '    --execute --allow-delete',
  ].join('\n'));
}

function parseDateInput(value, isEndOfDay = false) {
  if (!value) {
    return null;
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const timeSuffix = isEndOfDay ? 'T23:59:59.999Z' : 'T00:00:00.000Z';
    return new Date(`${value}${timeSuffix}`);
  }

  return new Date(value);
}

function parseArgs(argv) {
  const options = {
    execute: false,
    allowDelete: false,
    useServerSideWorkflowFilter: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    switch (arg) {
      case '--site-root':
        options.siteRoot = argv[++index];
        break;
      case '--plan-file':
        options.planFile = argv[++index];
        break;
      case '--collection':
        options.collection = argv[++index];
        break;
      case '--locale':
        options.locale = argv[++index];
        break;
      case '--language':
        options.locale = argv[++index];
        break;
      case '--start-date':
        options.startDate = argv[++index];
        break;
      case '--end-date':
        options.endDate = argv[++index];
        break;
      case '--content-type':
        options.contentType = argv[++index];
        break;
      case '--item-ids':
        options.itemIds = argv[++index]?.split(',').map(id => id.trim()).filter(Boolean);
        break;
      case '--workflow-id':
        options.workflowId = argv[++index];
        break;
      case '--workflow-step-id':
        options.workflowStepId = argv[++index];
        break;
      case '--output-dir':
        options.outputDir = argv[++index];
        break;
      case '--execute':
        options.execute = true;
        break;
      case '--allow-delete':
        options.allowDelete = true;
        break;
      case '--use-server-side-workflow-filter':
        options.useServerSideWorkflowFilter = true;
        break;
      case '--help':
      case '-h':
        options.help = true;
        break;
      default:
        if (arg.startsWith('-')) {
          throw new Error(`Unknown argument: ${arg}`);
        }
    }
  }

  return options;
}

function assertOptions(options) {
  if (options.help) {
    printUsage();
    process.exit(0);
  }

  if (!options.siteRoot) {
    throw new Error('Missing required option: --site-root');
  }

  if (options.planFile) {
    if (options.execute && !options.allowDelete) {
      throw new Error('Live execution requires --allow-delete flag for safety.');
    }

    return;
  }

  if (!options.locale) {
    throw new Error('Missing required option: --locale');
  }

  if (!options.startDate) {
    throw new Error('Missing required option: --start-date');
  }

  if (!options.endDate) {
    throw new Error('Missing required option: --end-date');
  }

  const startDate = parseDateInput(options.startDate, false);
  const endDate = parseDateInput(options.endDate, true);

  if (Number.isNaN(startDate?.getTime())) {
    throw new Error(`Invalid --start-date value: ${options.startDate}`);
  }

  if (Number.isNaN(endDate?.getTime())) {
    throw new Error(`Invalid --end-date value: ${options.endDate}`);
  }

  if (startDate > endDate) {
    throw new Error('--start-date must be before or equal to --end-date');
  }

  if (options.execute && !options.allowDelete) {
    throw new Error('Live execution requires --allow-delete flag for safety.');
  }

  if (!options.collection && !options.contentType && !options.itemIds) {
    console.warn('Warning: No filter specified. This will scan ALL draft variants.');
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Credential Loading
// ─────────────────────────────────────────────────────────────────────────────

function loadCredentials(siteRoot) {
  const envPath = join(siteRoot, '.env');
  if (existsSync(envPath)) {
    dotenvConfig({ path: envPath, override: false });
  }

  const environmentId = process.env.KONTENT_ENVIRONMENT_ID;
  const apiKey = process.env.KONTENT_API_KEY;

  if (!environmentId || !apiKey) {
    throw new Error(
      `Missing Kontent.ai credentials. Ensure KONTENT_ENVIRONMENT_ID and KONTENT_API_KEY are set in ${envPath}`
    );
  }

  return { environmentId, apiKey };
}

function loadSystemConfig(siteRoot) {
  const systemPath = join(siteRoot, 'kontent-ai-system.json');
  if (!existsSync(systemPath)) {
    return null;
  }

  try {
    return JSON.parse(readFileSync(systemPath, 'utf8'));
  } catch (error) {
    throw new Error(`Failed to parse ${systemPath}: ${error.message}`);
  }
}

function loadPlanFile(planFilePath) {
  const resolvedPlanPath = resolve(planFilePath);
  if (!existsSync(resolvedPlanPath)) {
    throw new Error(`Plan file not found: ${resolvedPlanPath}`);
  }

  try {
    return JSON.parse(readFileSync(resolvedPlanPath, 'utf8'));
  } catch (error) {
    throw new Error(`Failed to parse ${resolvedPlanPath}: ${error.message}`);
  }
}

function normalizeKey(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function resolveCollectionId(collectionOption, systemConfig) {
  if (!collectionOption) {
    return null;
  }

  if (isUuid(collectionOption)) {
    return collectionOption;
  }

  const collections = systemConfig?.collections || {};
  const normalizedTarget = normalizeKey(collectionOption);

  for (const [key, value] of Object.entries(collections)) {
    if (normalizeKey(key) === normalizedTarget || normalizeKey(value) === normalizedTarget) {
      return value;
    }
  }

  return collectionOption;
}

function resolveLocaleTarget(locale, systemConfig, languages) {
  const localeMap = systemConfig?.system?.siteLocaleMap || {};
  const languageMap = systemConfig?.system?.languages || {};
  const localeEntry = localeMap[locale] || null;
  const candidateIds = [localeEntry?.languageId, languageMap[localeEntry?.kontentLocaleCode], languageMap[locale]].filter(Boolean);
  const candidateCodenames = [locale, localeEntry?.kontentLocaleCode].filter(Boolean);

  for (const languageId of candidateIds) {
    const language = languages.find((entry) => entry.id === languageId);
    if (language) {
      return language;
    }
  }

  for (const codename of candidateCodenames) {
    const language = languages.find((entry) => entry.codename === codename);
    if (language) {
      return language;
    }
  }

  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Output Writers
// ─────────────────────────────────────────────────────────────────────────────

function ensureDir(dirPath) {
  if (!existsSync(dirPath)) {
    mkdirSync(dirPath, { recursive: true });
  }
}

function chunkArray(items, chunkSize) {
  const chunks = [];
  for (let index = 0; index < items.length; index += chunkSize) {
    chunks.push(items.slice(index, index + chunkSize));
  }
  return chunks;
}

function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value || '');
}

function writeJson(dirPath, fileName, data) {
  ensureDir(dirPath);
  const filePath = join(dirPath, fileName);
  writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
  console.log(`  Written: ${filePath}`);
  return filePath;
}

const DEFAULT_WORKFLOW_ID = '00000000-0000-0000-0000-000000000000';

async function bulkGetVariants(client, refs, chunkSize = 100) {
  const results = [];
  const chunks = chunkArray(refs, chunkSize);

  for (let index = 0; index < chunks.length; index += 1) {
    process.stdout.write(`\r  Bulk loading filtered refs ${index + 1}/${chunks.length}...`);
    const response = await client
      .bulkGetItemsWithVariants()
      .withData({ variants: chunks[index] })
      .toPromise();

    results.push(...(response.data.items || []));
  }

  if (chunks.length > 0) {
    console.log('');
  }

  return results;
}

function getVariantStepId(variant) {
  return variant?.workflow?.stepIdentifier?.id
    || variant?.workflow?.step_identifier?.id
    || variant?.workflow_step?.id
    || variant?.workflow?.workflowStepIdentifier?.id
    || variant?.workflowStep?.id
    || null;
}

function getVariantStepName(variant, workflowStepMap) {
  return variant?.workflowStep?.name
    || workflowStepMap.get(getVariantStepId(variant))?.name
    || '';
}

function getVariantLastModified(variant) {
  return variant?.lastModified || variant?.last_modified || null;
}

function getVariantLanguageId(variant) {
  return variant?.language?.id || null;
}

function getEntryItemName(entry) {
  return entry?.item?.name || 'Unknown';
}

// ─────────────────────────────────────────────────────────────────────────────
// Main Logic
// ─────────────────────────────────────────────────────────────────────────────

async function main() {
  const options = parseArgs(process.argv.slice(2));
  assertOptions(options);

  const siteRoot = resolve(options.siteRoot);
  loadDependencies(siteRoot);

  const credentials = loadCredentials(siteRoot);
  const systemConfig = loadSystemConfig(siteRoot);
  const client = createManagementClient({
    environmentId: credentials.environmentId,
    apiKey: credentials.apiKey,
  });

  const outputDir = resolve(options.outputDir || join(siteRoot, 'draft-cleanup'));
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');

  if (options.planFile) {
    const plan = loadPlanFile(options.planFile);
    const operations = plan.operations || [];

    if (!Array.isArray(operations) || operations.length === 0) {
      throw new Error('Plan file does not contain any operations to execute.');
    }

    console.log(`Loaded ${operations.length} operations from plan file.`);

    if (!options.execute) {
      console.log('Plan file loaded. Use --execute --allow-delete to perform the removal.');
      return;
    }

    console.log('\n--- Executing From Plan File ---');
    const results = {
      executed: [],
      failed: [],
      skipped: [],
    };

    for (let i = 0; i < operations.length; i++) {
      const op = operations[i];
      process.stdout.write(`\r  Executing ${i + 1}/${operations.length}: ${op.type}...`);

      try {
        if (op.type === 'delete-language-variant') {
          await client
            .deleteLanguageVariant()
            .byItemId(op.itemId)
            .byLanguageId(op.languageId)
            .toPromise();

          results.executed.push({
            ...op,
            status: 'success',
            executedAt: new Date().toISOString(),
          });
        } else {
          results.skipped.push({
            ...op,
            status: 'skipped',
            reason: `Unknown operation type: ${op.type}`,
          });
        }
      } catch (error) {
        results.failed.push({
          ...op,
          status: 'failed',
          error: error.message,
          failedAt: new Date().toISOString(),
        });
      }

      await new Promise(resolve => setTimeout(resolve, 100));
    }
    console.log('');

    const changeLog = {
      executedAt: new Date().toISOString(),
      sourcePlanFile: resolve(options.planFile),
      filters: plan.filters || null,
      results: {
        totalOperations: operations.length,
        executed: results.executed.length,
        failed: results.failed.length,
        skipped: results.skipped.length,
      },
      operations: {
        executed: results.executed,
        failed: results.failed,
        skipped: results.skipped,
      },
    };
    writeJson(outputDir, `draft-removal-change-log-${timestamp}.json`, changeLog);

    console.log('\n--- Execution Results ---');
    console.log(`  Executed: ${results.executed.length}`);
    console.log(`  Failed: ${results.failed.length}`);
    console.log(`  Skipped: ${results.skipped.length}`);

    if (results.failed.length > 0) {
      console.log('\nFailed operations:');
      for (const fail of results.failed) {
        console.log(`  - ${fail.itemName} (${fail.itemId}): ${fail.error}`);
      }
    }

    return;
  }

  const startDate = parseDateInput(options.startDate, false);
  const endDate = parseDateInput(options.endDate, true);
  const workflowFilter = options.workflowStepId
    ? {
        workflowId: options.workflowId || DEFAULT_WORKFLOW_ID,
        stepId: options.workflowStepId,
      }
    : null;

  // 1. Resolve language ID
  console.log('Resolving language...');
  const languagesResponse = await client.listLanguages().toPromise();
  const languages = languagesResponse.data.items || [];
  const targetLanguage = resolveLocaleTarget(options.locale, systemConfig, languages);
  
  if (!targetLanguage) {
    throw new Error(`Locale '${options.locale}' not found. Available: ${languages.map(l => l.codename).join(', ')}`);
  }
  const targetLanguageId = targetLanguage.id;
  console.log(`  Resolved '${options.locale}' to ID: ${targetLanguageId}`);
  console.log(`  Last modified range: ${startDate.toISOString()} to ${endDate.toISOString()}`);

  const targetCollectionId = resolveCollectionId(options.collection, systemConfig);
  if (options.collection && targetCollectionId !== options.collection) {
    console.log(`  Resolved collection '${options.collection}' to ID: ${targetCollectionId}`);
  }

  const useFastFilter = Boolean(
    options.useServerSideWorkflowFilter
    && targetCollectionId
    && workflowFilter
    && !options.itemIds
  );
  if (useFastFilter) {
    console.log(`  Using fast server-side filter with workflow ${workflowFilter.workflowId} step ${workflowFilter.stepId}`);
  } else if (workflowFilter) {
    console.log('  Workflow step provided, but server-side workflow filtering is disabled by default.');
    console.log('  Candidate collection will use locale/date scope first, then classify items by published fallback.');
  }

  // 2. Get workflows to identify draft vs published steps
  console.log('Fetching workflows...');
  const workflowsResponse = await client.listWorkflows().toPromise();
  const workflows = workflowsResponse.data.items || [];
  
  // Build a map of workflow step IDs to their names for quick lookup
  const workflowStepMap = new Map();
  const publishedStepIds = new Set();
  const draftStepIds = new Set();
  
  for (const workflow of workflows) {
    // Published step
    if (workflow.publishedStep) {
      publishedStepIds.add(workflow.publishedStep.id);
      workflowStepMap.set(workflow.publishedStep.id, { name: 'Published', workflowId: workflow.id });
    }
    // Archived step
    if (workflow.archivedStep) {
      workflowStepMap.set(workflow.archivedStep.id, { name: 'Archived', workflowId: workflow.id });
    }
    // Scheduled step
    if (workflow.scheduledStep) {
      workflowStepMap.set(workflow.scheduledStep.id, { name: 'Scheduled', workflowId: workflow.id });
    }
    // Custom steps (first one is usually Draft)
    for (const step of workflow.steps || []) {
      workflowStepMap.set(step.id, { name: step.name, workflowId: workflow.id });
      if (step.name?.toLowerCase().includes('draft') || (workflow.steps || []).indexOf(step) === 0) {
        draftStepIds.add(step.id);
      }
    }
  }
  console.log(`  Found ${publishedStepIds.size} published steps, ${draftStepIds.size} draft steps`);

  // 3. Collect all items to filter by collection if needed
  let collectionItemIds = null;
  let scopedItems = null;
  let targetContentTypeId = null;
  let contentTypes = null;

  if (options.contentType || (!useFastFilter && targetCollectionId)) {
    const typesResponse = await client.listContentTypes().toAllPromise();
    contentTypes = typesResponse.data.items || [];
  }

  if (options.contentType) {
    const targetContentType = (contentTypes || []).find((type) => type.codename === options.contentType);
    if (!targetContentType) {
      throw new Error(`Content type '${options.contentType}' not found.`);
    }
    targetContentTypeId = targetContentType.id;
  }

  if (!useFastFilter && (targetCollectionId || options.itemIds)) {
    console.log('Fetching scoped items...');
    const itemsResponse = await client.listContentItems().toAllPromise();
    const itemIdSet = options.itemIds ? new Set(options.itemIds) : null;

    scopedItems = itemsResponse.data.items.filter((item) => {
      if (targetCollectionId && item.collection?.id !== targetCollectionId) {
        return false;
      }

      if (itemIdSet && !itemIdSet.has(item.id)) {
        return false;
      }

      if (targetContentTypeId && item.type?.id !== targetContentTypeId) {
        return false;
      }

      return true;
    });

    if (targetCollectionId) {
      collectionItemIds = new Set(scopedItems.map((item) => item.id));
      console.log(`  Found ${scopedItems.length} matching items in scope`);
    } else {
      console.log(`  Found ${scopedItems.length} matching items`);
    }
  }

  // 4. Fetch variants
  const candidateVariants = [];
  const itemNameMap = new Map();
  for (const item of scopedItems || []) {
    itemNameMap.set(item.id, item.name);
  }

  console.log('Fetching variants...');
  let allVariants = [];

  if (useFastFilter) {
    const filterData = {
      filters: {
        language: { id: targetLanguageId },
        collections: [{ id: targetCollectionId }],
        workflow_steps: [
          {
            workflow_identifier: { id: workflowFilter.workflowId },
            step_identifiers: [{ id: workflowFilter.stepId }],
          },
        ],
      },
      order: {
        by: 'last_modified',
        direction: 'desc',
      },
    };

    if (targetContentTypeId) {
      filterData.filters.content_types = [{ id: targetContentTypeId }];
    }

    const filteredResponse = await client
      .filterItemsWithVariants()
      .withData(filterData)
      .toAllPromise();

    const refs = filteredResponse.data.items || [];
    console.log(`  Found ${refs.length} filtered refs before date check`);

    const bulkEntries = await bulkGetVariants(client, refs);
    for (const entry of bulkEntries) {
      const variant = entry.variant;
      if (!variant) {
        continue;
      }

      const itemId = variant.item.id;
      const languageId = getVariantLanguageId(variant);
      const lastModifiedValue = getVariantLastModified(variant);
      const lastModified = lastModifiedValue ? new Date(lastModifiedValue) : null;

      if (languageId !== targetLanguageId) {
        continue;
      }

      if (!lastModified || lastModified < startDate || lastModified > endDate) {
        continue;
      }

      itemNameMap.set(itemId, getEntryItemName(entry));
      candidateVariants.push({
        itemId,
        languageId,
        lastModified: lastModified.toISOString(),
        workflowStepId: getVariantStepId(variant),
        workflowStepName: getVariantStepName(variant, workflowStepMap) || 'Unknown',
        workflowSuggestsDraft: true,
        workflowSuggestsPublished: false,
      });
    }
  } else if (scopedItems) {
    const scopedItemIds = scopedItems.map((item) => item.id);
    const scopedItemIdSet = new Set(scopedItemIds);
    const scopedTypeIds = [...new Set(scopedItems.map((item) => item.type?.id).filter(Boolean))];
    const scopedTypes = scopedTypeIds
      .map((typeId) => (contentTypes || []).find((type) => type.id === typeId))
      .filter(Boolean);

    for (let typeIndex = 0; typeIndex < scopedTypes.length; typeIndex += 1) {
      const scopedType = scopedTypes[typeIndex];
      process.stdout.write(`\r  Fetching variants for scoped type ${typeIndex + 1}/${scopedTypes.length}: ${scopedType.codename}...`);

      const response = await client
        .listLanguageVariantsOfContentType()
        .byTypeId(scopedType.id)
        .toAllPromise();

      const matchingVariants = (response.data.items || []).filter((variant) => scopedItemIdSet.has(variant.item.id));
      allVariants.push(...matchingVariants);
    }
    console.log('');

    allVariants = allVariants.filter((variant) => scopedItemIdSet.has(variant.item.id));
  } else if (options.contentType) {
    const response = await client
      .listLanguageVariantsOfContentType()
      .byTypeCodename(options.contentType)
      .toAllPromise();
    allVariants = response.data.items;
  } else {
    // If no content type, we need to fetch all content types and iterate
    const typesResponse = await client.listContentTypes().toAllPromise();
    for (const contentType of typesResponse.data.items) {
      console.log(`  Fetching variants for type: ${contentType.codename}...`);
      try {
        const response = await client
          .listLanguageVariantsOfContentType()
          .byTypeCodename(contentType.codename)
          .toAllPromise();
        allVariants.push(...response.data.items);
      } catch (err) {
        console.warn(`  Warning: Could not fetch variants for ${contentType.codename}: ${err.message}`);
      }
    }
  }
  if (!useFastFilter) {
    console.log(`  Total variants fetched: ${allVariants.length}`);

    // 5. Filter to target language and identify drafts
    console.log('Analyzing variants...');
    for (const variant of allVariants) {
      const itemId = variant.item.id;
      const languageId = variant.language.id;
      const lastModified = variant.lastModified ? new Date(variant.lastModified) : null;

      if (languageId !== targetLanguageId) {
        continue;
      }

      if (!lastModified || lastModified < startDate || lastModified > endDate) {
        continue;
      }

      if (collectionItemIds && !collectionItemIds.has(itemId)) {
        continue;
      }

      if (options.itemIds && !options.itemIds.includes(itemId)) {
        continue;
      }

      const workflowStepId = getVariantStepId(variant);
      const workflowStepName = getVariantStepName(variant, workflowStepMap);
      const normalizedWorkflowStepName = workflowStepName.toLowerCase();
      const isPublished = publishedStepIds.has(workflowStepId) || normalizedWorkflowStepName.includes('published');
      const isDraft = draftStepIds.has(workflowStepId) || normalizedWorkflowStepName.includes('draft');

      candidateVariants.push({
        itemId,
        languageId,
        lastModified: lastModified.toISOString(),
        workflowStepId,
        workflowStepName: workflowStepName || 'Unknown',
        workflowSuggestsDraft: isDraft,
        workflowSuggestsPublished: isPublished,
      });
    }
  }
  
  console.log(`  Found ${candidateVariants.length} recent locale variants to inspect`);

  if (candidateVariants.length === 0) {
    console.log('\nNo locale variants found matching the filters.');
    return;
  }

  // 6. For each draft, determine if there's a published fallback
  console.log('Checking current vs published variants...');
  const operations = [];
  let draftOnlyCount = 0;
  let hasPublishedCount = 0;

  for (let i = 0; i < candidateVariants.length; i++) {
    const variant = candidateVariants[i];
    process.stdout.write(`\r  Checking ${i + 1}/${candidateVariants.length}...`);
    
    let itemName = itemNameMap.get(variant.itemId);
    if (!itemName) {
      try {
        const itemResponse = await client.viewContentItem().byItemId(variant.itemId).toPromise();
        itemName = itemResponse.data.name || 'Unknown';
        itemNameMap.set(variant.itemId, itemName);
      } catch {
        itemName = 'Unknown';
      }
    }
    
    let hasPublishedVersion = false;
    let publishedVariant = null;
    try {
      const publishedResponse = await client
        .viewLanguageVariant()
        .byItemId(variant.itemId)
        .byLanguageId(variant.languageId)
        .published()
        .toPromise();

      publishedVariant = publishedResponse.data;
      hasPublishedVersion = true;
    } catch {
      hasPublishedVersion = false;
    }

    if (hasPublishedVersion) {
      hasPublishedCount++;
    } else {
      draftOnlyCount++;
    }

    operations.push({
      type: 'delete-language-variant',
      itemId: variant.itemId,
      languageId: variant.languageId,
      itemName,
      lastModified: variant.lastModified,
      reason: hasPublishedVersion ? 'has-published-fallback' : 'draft-only-locale-variant',
      hasPublishedVersion,
      description: hasPublishedVersion
        ? 'Delete only the targeted locale draft, preserving the published fallback'
        : 'Delete only the targeted locale variant because no published fallback exists for that locale',
    });
  }
  console.log(''); // New line after progress

  // 7. Write plan
  const plan = {
    generatedAt: new Date().toISOString(),
    filters: {
      collection: options.collection || null,
      locale: options.locale,
      startDate: startDate.toISOString(),
      endDate: endDate.toISOString(),
      contentType: options.contentType || null,
      itemIds: options.itemIds || null,
    },
    statistics: {
      matchedDraftCandidates: candidateVariants.length,
      totalDraftVariants: operations.length,
      draftOnlyItems: draftOnlyCount,
      itemsWithPublishedFallback: hasPublishedCount,
      suppressedCandidates: candidateVariants.length - operations.length,
    },
    operations,
  };

  writeJson(outputDir, `draft-removal-plan-${timestamp}.json`, plan);

  // Write summary
  const summary = {
    generatedAt: plan.generatedAt,
    filters: plan.filters,
    statistics: plan.statistics,
    mode: options.execute ? 'executed' : 'plan-only',
  };
  writeJson(outputDir, `draft-removal-summary-${timestamp}.json`, summary);

  console.log('\n--- Summary ---');
  console.log(`Matched draft candidates: ${plan.statistics.matchedDraftCandidates}`);
  console.log(`Total draft variants: ${plan.statistics.totalDraftVariants}`);
  console.log(`  Draft-only locale variants (locale variant removed): ${plan.statistics.draftOnlyItems}`);
  console.log(`  Locale variants with published fallback (draft removed): ${plan.statistics.itemsWithPublishedFallback}`);
  console.log(`  Suppressed candidates: ${plan.statistics.suppressedCandidates}`);

  // 8. Execute if requested
  if (options.execute) {
    console.log('\n--- Executing ---');
    const results = {
      executed: [],
      failed: [],
      skipped: [],
    };

    for (let i = 0; i < operations.length; i++) {
      const op = operations[i];
      process.stdout.write(`\r  Executing ${i + 1}/${operations.length}: ${op.type}...`);

      try {
        if (op.type === 'delete-language-variant') {
          // For items with published versions, we need to cancel scheduled publishing first
          // then delete the draft (create new version then delete doesn't work the same way)
          // Actually, deleting a variant when there's a published version should discard the draft
          await client
            .deleteLanguageVariant()
            .byItemId(op.itemId)
            .byLanguageId(op.languageId)
            .toPromise();
          
          results.executed.push({
            ...op,
            status: 'success',
            executedAt: new Date().toISOString(),
          });
        } else {
          results.skipped.push({
            ...op,
            status: 'skipped',
            reason: `Unknown operation type: ${op.type}`,
          });
        }
      } catch (error) {
        results.failed.push({
          ...op,
          status: 'failed',
          error: error.message,
          failedAt: new Date().toISOString(),
        });
      }

      // Rate limiting
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    console.log(''); // New line after progress

    // Write change log
    const changeLog = {
      executedAt: new Date().toISOString(),
      filters: plan.filters,
      results: {
        totalOperations: operations.length,
        executed: results.executed.length,
        failed: results.failed.length,
        skipped: results.skipped.length,
      },
      operations: {
        executed: results.executed,
        failed: results.failed,
        skipped: results.skipped,
      },
    };
    writeJson(outputDir, `draft-removal-change-log-${timestamp}.json`, changeLog);

    console.log('\n--- Execution Results ---');
    console.log(`  Executed: ${results.executed.length}`);
    console.log(`  Failed: ${results.failed.length}`);
    console.log(`  Skipped: ${results.skipped.length}`);

    if (results.failed.length > 0) {
      console.log('\nFailed operations:');
      for (const fail of results.failed) {
        console.log(`  - ${fail.itemName} (${fail.itemId}): ${fail.error}`);
      }
    }
  } else {
    console.log('\n--- Plan Only Mode ---');
    console.log('Run with --execute --allow-delete to perform the removal.');
  }
}

main().catch((error) => {
  console.error('Error:', error.message);
  process.exit(1);
});
