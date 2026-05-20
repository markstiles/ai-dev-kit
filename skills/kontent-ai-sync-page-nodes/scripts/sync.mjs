import { createManagementClient } from '@kontent-ai/management-sdk';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Ensure required environment variables are set
dotenv.config({ path: join(__dirname, '../../../../.solution/migrations/forex-com/.env') });

const environmentId = process.env.KONTENT_ENVIRONMENT_ID;
const apiKey = process.env.KONTENT_API_KEY;

if (!environmentId || !apiKey) {
    console.error('Error: KONTENT_ENVIRONMENT_ID and KONTENT_API_KEY environment variables are required.');
    process.exit(1);
}

// Ensure target path is provided
const targetPath = process.argv[2];
if (!targetPath) {
    console.error('Error: Target output path for kontent-ai-page-nodes.json is required as the first argument.');
    process.exit(1);
}

// Optional 3rd argument: default to the standard Kontent default language ID if not provided
const targetLanguageId = process.argv[3] || '00000000-0000-0000-0000-000000000000';

// Optional 4th argument: filter by collection ID
const targetCollectionId = process.argv[4];

const client = createManagementClient({
    environmentId: environmentId,
    apiKey: apiKey
});

async function syncPageNodes() {
    console.log('Starting page_node synchronization...');

    // 1. Fetch all items to identify which ones belong to the target collection
    let targetItemIds = new Set();
    
    if (targetCollectionId) {
        console.log(`Fetching items to filter by collection (${targetCollectionId})...`);
        const itemsResponse = await client
            .listContentItems()
            .toAllPromise();
            
        itemsResponse.data.items.forEach(item => {
            if (item.collection && item.collection.id === targetCollectionId) {
                targetItemIds.add(item.id);
            }
        });
        console.log(`Found ${targetItemIds.size} total items in the target collection.`);
    }

    let allVariantItems = [];

    // 2. Fetch all page_node variants (paginated)
        console.log(`Fetching all variants (auto-paginated)`);
        const response = await client
            .listLanguageVariantsOfContentType()
            .byTypeCodename('page_node')
            .toAllPromise();

        allVariantItems = response.data.items;

    console.log(`Found ${allVariantItems.length} total page_node variants.`);

    // 2. Load existing dictionary to preserve existing entries and prevent duplicate heavy lookups
    const absoluteTargetPath = join(process.cwd(), targetPath);
    let dictionary = {};
    if (existsSync(absoluteTargetPath)) {
        try {
            const fileData = readFileSync(absoluteTargetPath, 'utf-8');
            dictionary = JSON.parse(fileData);
            console.log(`Loaded existing dictionary with ${Object.keys(dictionary).length} entries.`);
        } catch (e) {
            console.warn('Could not parse existing dictionary, starting fresh.');
        }
    }

    // Process nodes into dictionary
    for (const variant of allVariantItems) {
        const itemId = variant.item.id;
        const languageId = variant.language.id;

        // Filter by the target collection if a collection was specified
        if (targetCollectionId && !targetItemIds.has(itemId)) {
            continue;
        }

        // Filter by the target language to avoid bloating the dictionary with other locales
        if (languageId !== targetLanguageId) {
            continue;
        }
        
        try {
            // Note: In an ideal world, the list response provides the elements.
            // Since variants list mostly provides IDs, we might need a bulk fetch depending on SDK payload.
            // The management SDK returns elements for the variant directly in `listLanguageVariantsOfContentType`.
            
            const elements = variant.elements;
            
            // Find the URL element (assuming it's a strongly typed element or we look up by codename)
            // If elements are array of objects with value and element.id/codename:
            let urlVal = null;
            
            // If the elements array is present, try to extract url
            if (elements && Array.isArray(elements)) {
                // Heuristic: look for a field named url, slug, path, or a specific UUID.
                // Replace this with the exact element id/codename once known, for now we will stringify and search
                // Look using explicit ID or typical codenames
                const urlElement = elements.find(e => 
                    e.element?.codename === 'url' || 
                    e.element?.codename === 'slug' ||
                    e.element?.codename === 'route' ||
                    e.element?.id === '6393cd99-d83c-4cc8-b95d-43b6bb382001'
                );
                if (urlElement && typeof urlElement.value === 'string') {
                    urlVal = urlElement.value;
                }
            }

            if (urlVal) {
                 // Format path to consistently ensure leading slash
                 const path = urlVal.startsWith('/') ? urlVal : `/${urlVal}`;
                 dictionary[path] = { id: itemId };
            } else {
                console.log(`Warning: Could not extract URL array for item ${itemId}, writing to unknown`);
                dictionary[`/unknown/${itemId}`] = { id: itemId };
            }

        } catch (error) {
            console.error(`Error processing variant ${itemId}:`, error);
        }
    }

    console.log(`Writing ${Object.keys(dictionary).length} nodes to ${absoluteTargetPath}`);
    writeFileSync(absoluteTargetPath, JSON.stringify(dictionary, null, 2), 'utf-8');
    console.log('Sync complete.');
}

syncPageNodes().catch(error => {
    console.error('Fatal error during sync:', error);
    process.exit(1);
});