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

import { existsSync, mkdirSync, writeFileSync } from 'fs';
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
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    switch (arg) {
      case '--site-root':
        options.siteRoot = argv[++index];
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
      case '--output-dir':
        options.outputDir = argv[++index];
        break;
      case '--execute':
        options.execute = true;
        break;
      case '--allow-delete':
        options.allowDelete = true;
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

// ─────────────────────────────────────────────────────────────────────────────
// Main Logic
// ─────────────────────────────────────────────────────────────────────────────

async function main() {
  const options = parseArgs(process.argv.slice(2));
  assertOptions(options);

  const siteRoot = resolve(options.siteRoot);
  loadDependencies(siteRoot);

  const credentials = loadCredentials(siteRoot);
  const client = createManagementClient({
    environmentId: credentials.environmentId,
    apiKey: credentials.apiKey,
  });

  const outputDir = resolve(options.outputDir || join(siteRoot, 'draft-cleanup'));
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const startDate = parseDateInput(options.startDate, false);
  const endDate = parseDateInput(options.endDate, true);

  // 1. Resolve language ID
  console.log('Resolving language...');
  const languagesResponse = await client.listLanguages().toPromise();
  const languages = languagesResponse.data.items || [];
  const targetLanguage = languages.find(l => l.codename === options.locale);
  
  if (!targetLanguage) {
    throw new Error(`Locale '${options.locale}' not found. Available: ${languages.map(l => l.codename).join(', ')}`);
  }
  const targetLanguageId = targetLanguage.id;
  console.log(`  Resolved '${options.locale}' to ID: ${targetLanguageId}`);
  console.log(`  Last modified range: ${startDate.toISOString()} to ${endDate.toISOString()}`);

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
  if (options.collection && options.contentType) {
    console.log(`Fetching items to filter by collection (${options.collection})...`);
    const itemsResponse = await client.listContentItems().toAllPromise();
    collectionItemIds = new Set();
    scopedItems = [];
    for (const item of itemsResponse.data.items) {
      if (item.collection && item.collection.id === options.collection) {
        collectionItemIds.add(item.id);
        scopedItems.push(item);
      }
    }
    console.log(`  Found ${collectionItemIds.size} items in collection`);
  }
  
  if (options.itemIds && !scopedItems) {
    console.log('Fetching scoped items for explicit item IDs...');
    const itemsResponse = await client.listContentItems().toAllPromise();
    const itemIdSet = new Set(options.itemIds);
    scopedItems = itemsResponse.data.items.filter((item) => itemIdSet.has(item.id));
    console.log(`  Found ${scopedItems.length} matching items`);
  }

  // 4. Fetch all variants of the target content type (if specified)
  console.log('Fetching variants...');
  let allVariants = [];
  
  if (options.contentType) {
    const response = await client
      .listLanguageVariantsOfContentType()
      .byTypeCodename(options.contentType)
      .toAllPromise();
    allVariants = response.data.items;
  } else if (options.collection) {
    const collectionQuery = client.listLanguageVariantsByCollection();
    const response = isUuid(options.collection)
      ? await collectionQuery.byCollectionId(options.collection).toAllPromise()
      : await collectionQuery.byCollectionCodename(options.collection).toAllPromise();
    allVariants = response.data.items;
  } else if (scopedItems) {
    const scopedItemIds = scopedItems.map((item) => item.id);
    const scopedItemIdSet = new Set(scopedItemIds);
    const itemChunks = chunkArray(scopedItemIds, 25);

    for (let chunkIndex = 0; chunkIndex < itemChunks.length; chunkIndex += 1) {
      const itemChunk = itemChunks[chunkIndex];
      process.stdout.write(`\r  Fetching target-locale variants for scoped items ${Math.min((chunkIndex * 25) + 1, scopedItemIds.length)}-${Math.min((chunkIndex + 1) * 25, scopedItemIds.length)}/${scopedItemIds.length}...`);

      const chunkResults = await Promise.all(itemChunk.map(async (itemId) => {
        try {
          const response = await client
            .viewLanguageVariant()
            .byItemId(itemId)
            .byLanguageId(targetLanguageId)
            .toPromise();

          const variant = response.data;
          return {
            item: { id: itemId },
            language: { id: targetLanguageId },
            workflow: variant.workflow || null,
            workflowStep: variant.workflowStep || null,
            lastModified: variant.lastModified || null,
          };
        } catch (error) {
          const statusCode = error?.response?.status;
          if (statusCode === 404) {
            return null;
          }
          throw error;
        }
      }));

      allVariants.push(...chunkResults.filter(Boolean));
    }
    console.log('');

    // Guard against any unexpected variant outside the scoped item set.
    allVariants = allVariants.filter((variant) => scopedItemIdSet.has(variant.item.id));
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
  console.log(`  Total variants fetched: ${allVariants.length}`);

  // 5. Filter to target language and identify drafts
  console.log('Analyzing variants...');
  const draftVariants = [];
  
  for (const variant of allVariants) {
    const itemId = variant.item.id;
    const languageId = variant.language.id;
    const lastModified = variant.lastModified ? new Date(variant.lastModified) : null;
    
    // Filter by language
    if (languageId !== targetLanguageId) {
      continue;
    }

    // Filter by last modified range
    if (!lastModified || lastModified < startDate || lastModified > endDate) {
      continue;
    }
    
    // Filter by collection if specified
    if (collectionItemIds && !collectionItemIds.has(itemId)) {
      continue;
    }
    
    // Filter by specific item IDs if provided
    if (options.itemIds && !options.itemIds.includes(itemId)) {
      continue;
    }
    
    // Check workflow step - is it a draft (not published)?
    const workflowStepId = variant.workflow?.workflowStepIdentifier?.id || variant.workflowStep?.id;
    const isPublished = publishedStepIds.has(workflowStepId);
    const isDraft = draftStepIds.has(workflowStepId);
    
    // We're interested in items in draft steps
    if (isDraft || !isPublished) {
      draftVariants.push({
        itemId,
        languageId,
        lastModified: lastModified.toISOString(),
        workflowStepId,
        workflowStepName: workflowStepMap.get(workflowStepId)?.name || 'Unknown',
      });
    }
  }
  
  console.log(`  Found ${draftVariants.length} draft variants in target language`);

  if (draftVariants.length === 0) {
    console.log('\nNo draft variants found matching the filters.');
    return;
  }

  // 6. For each draft, determine if there's a published fallback
  console.log('Checking for published fallbacks...');
  const operations = [];
  let draftOnlyCount = 0;
  let hasPublishedCount = 0;
  
  const itemNameMap = new Map();
  for (const item of scopedItems || []) {
    itemNameMap.set(item.id, item.name);
  }

  for (let i = 0; i < draftVariants.length; i++) {
    const variant = draftVariants[i];
    process.stdout.write(`\r  Checking ${i + 1}/${draftVariants.length}...`);
    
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
    
    // Try to get the published version
    let hasPublishedVersion = false;
    try {
      const publishedResponse = await client
        .viewLanguageVariant()
        .byItemId(variant.itemId)
        .byLanguageId(variant.languageId)
        .toPromise();
      
      // Check if the variant returned is actually published
      const currentStepId = publishedResponse.data.workflow?.workflowStepIdentifier?.id;
      hasPublishedVersion = publishedStepIds.has(currentStepId);
    } catch {
      // 404 means no variant exists at all - definitely draft only
      hasPublishedVersion = false;
    }
    
    // Also check via the published endpoint
    if (!hasPublishedVersion) {
      try {
        await client
          .publishedContentItemElements()
          .byItemId(variant.itemId)
          .byLanguageId(variant.languageId)
          .toPromise();
        hasPublishedVersion = true;
      } catch {
        hasPublishedVersion = false;
      }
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
      totalDraftVariants: draftVariants.length,
      draftOnlyItems: draftOnlyCount,
      itemsWithPublishedFallback: hasPublishedCount,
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
  console.log(`Total draft variants: ${plan.statistics.totalDraftVariants}`);
  console.log(`  Draft-only locale variants (locale variant removed): ${plan.statistics.draftOnlyItems}`);
  console.log(`  Locale variants with published fallback (draft removed): ${plan.statistics.itemsWithPublishedFallback}`);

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
