import { existsSync } from 'fs';
import { createRequire } from 'module';
import { dirname, join, resolve } from 'path';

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

function isNotFound(error) {
  const status = error?.response?.status || error?.request?.res?.statusCode || error?.statusCode || error?.status;
  return status === 404 || /404|not found/i.test(String(error?.message || ''));
}

function stringifyElementValue(raw) {
  if (raw === null || raw === undefined) return null;
  if (Array.isArray(raw)) return raw.length ? JSON.stringify(raw) : null;
  if (typeof raw === 'object') return JSON.stringify(raw);
  return String(raw);
}

function toElementMap(variant) {
  const map = {};
  for (const element of variant?.elements || []) {
    map[element.element.id] = {
      raw: element.value,
      stringValue: stringifyElementValue(element.value),
    };
  }
  return map;
}

export function createKontentImportClient({ siteDir, environmentId, apiKey }) {
  const packageRoot = findPackageRoot(siteDir);
  const workspaceRequire = createRequire(join(packageRoot, 'package.json'));
  const { createManagementClient } = workspaceRequire('@kontent-ai/management-sdk');

  const client = createManagementClient({ environmentId, apiKey });
  const cache = {
    contentTypesById: null,
    contentTypesByCodename: null,
    itemsById: null,
    itemsByCodename: null,
    variantsByTypeAndLanguage: new Map(),
    viewedItems: new Map(),
    viewedVariants: new Map(),
  };

  async function ensureContentTypes() {
    if (cache.contentTypesById) return;
    const response = await client.listContentTypes().toAllPromise();
    cache.contentTypesById = new Map();
    cache.contentTypesByCodename = new Map();
    for (const item of response.data.items) {
      cache.contentTypesById.set(item.id, item);
      cache.contentTypesByCodename.set(item.codename, item);
    }
  }

  async function ensureItems() {
    if (cache.itemsById) return;
    const response = await client.listContentItems().toAllPromise();
    cache.itemsById = new Map();
    cache.itemsByCodename = new Map();
    for (const item of response.data.items) {
      cache.itemsById.set(item.id, item);
      cache.itemsByCodename.set(item.codename, item);
    }
  }

  return {
    async getContentTypeById(id) {
      await ensureContentTypes();
      return cache.contentTypesById.get(id) || null;
    },

    async getContentTypeByCodename(codename) {
      await ensureContentTypes();
      return cache.contentTypesByCodename.get(codename) || null;
    },

    async getContentTypeCodenameById(id) {
      const type = await this.getContentTypeById(id);
      return type?.codename || null;
    },

    async findItemByCodename(codename) {
      await ensureItems();
      return cache.itemsByCodename.get(codename) || null;
    },

    async getContentItem(itemId) {
      await ensureItems();
      if (cache.itemsById.has(itemId)) {
        return cache.itemsById.get(itemId);
      }
      if (cache.viewedItems.has(itemId)) {
        return cache.viewedItems.get(itemId);
      }

      const response = await client.viewContentItem().byItemId(itemId).toPromise();
      cache.viewedItems.set(itemId, response.data);
      return response.data;
    },

    async getLanguageVariant(itemId, languageId) {
      const key = `${itemId}:${languageId}`;
      if (cache.viewedVariants.has(key)) {
        return cache.viewedVariants.get(key);
      }

      try {
        const response = await client
          .viewLanguageVariant()
          .byItemId(itemId)
          .byLanguageId(languageId)
          .toPromise();

        const result = {
          exists: true,
          variant: response.data,
          elementMap: toElementMap(response.data),
        };
        cache.viewedVariants.set(key, result);
        return result;
      } catch (error) {
        if (isNotFound(error)) {
          const result = { exists: false, variant: null, elementMap: {} };
          cache.viewedVariants.set(key, result);
          return result;
        }
        throw error;
      }
    },

    async listVariantsOfType(typeIdentifier, languageId) {
      const typeCodename = typeIdentifier.includes('-')
        ? await this.getContentTypeCodenameById(typeIdentifier)
        : typeIdentifier;

      if (!typeCodename) {
        return [];
      }

      const key = `${typeCodename}:${languageId}`;
      if (cache.variantsByTypeAndLanguage.has(key)) {
        return cache.variantsByTypeAndLanguage.get(key);
      }

      const response = await client
        .listLanguageVariantsOfContentType()
        .byTypeCodename(typeCodename)
        .toAllPromise();

      await ensureItems();
      const variants = response.data.items
        .filter((variant) => variant.language?.id === languageId)
        .map((variant) => ({
          variant,
          item: cache.itemsById.get(variant.item.id) || null,
          elementMap: toElementMap(variant),
        }));

      cache.variantsByTypeAndLanguage.set(key, variants);
      return variants;
    },

    async createItem({ name, codename, typeId, collectionId, externalId }) {
      const response = await client.addContentItem().withData({
        name,
        codename,
        external_id: externalId,
        type: { id: typeId },
        collection: collectionId ? { id: collectionId } : undefined,
      }).toPromise();

      const item = response.data;
      await ensureItems();
      cache.itemsById.set(item.id, item);
      if (item.codename) {
        cache.itemsByCodename.set(item.codename, item);
      }
      return item;
    },

    async upsertVariant({ itemId, languageId, elements }) {
      const response = await client
        .upsertLanguageVariant()
        .byItemId(itemId)
        .byLanguageId(languageId)
        .withData(() => ({ elements }))
        .toPromise();

      const key = `${itemId}:${languageId}`;
      const result = {
        exists: true,
        variant: response.data,
        elementMap: toElementMap(response.data),
      };
      cache.viewedVariants.set(key, result);
      return result;
    },

    async createNewVersion(itemId, languageId) {
      return client
        .createNewVersionOfLanguageVariant()
        .byItemId(itemId)
        .byLanguageId(languageId)
        .toPromise();
    },

    async deleteItem(itemId) {
      return client.deleteContentItem().byItemId(itemId).toPromise();
    },

    async deleteVariant(itemId, languageId) {
      return client.deleteLanguageVariant().byItemId(itemId).byLanguageId(languageId).toPromise();
    },
  };
}