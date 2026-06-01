import { existsSync } from 'fs';
import { createHash } from 'crypto';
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

function canResolvePackage(requireFn, packageName) {
  try {
    requireFn.resolve(packageName);
    return true;
  } catch {
    return false;
  }
}

function resolveWorkspaceRequire(siteDir) {
  const candidateRoots = [...new Set([
    findPackageRoot(siteDir),
    findPackageRoot(process.cwd()),
  ].filter(Boolean))];

  for (const root of candidateRoots) {
    const requireFromRoot = createRequire(join(root, 'package.json'));
    if (canResolvePackage(requireFromRoot, '@kontent-ai/management-sdk') && canResolvePackage(requireFromRoot, '@kontent-ai/core-sdk')) {
      return requireFromRoot;
    }
  }

  return createRequire(join(candidateRoots[0] || process.cwd(), 'package.json'));
}

function isNotFound(error) {
  const status = error?.response?.status || error?.request?.res?.statusCode || error?.statusCode || error?.status;
  const text = [
    error?.message,
    error?.response?.statusText,
    error?.response?.data?.message,
    error?.toString?.(),
  ].filter(Boolean).join(' ');
  return status === 404 || /404|not found/i.test(text);
}

function isDuplicateCodename(error, codename) {
  const validationErrors = error?.response?.data?.validation_errors;
  if (!Array.isArray(validationErrors) || !codename) {
    return false;
  }

  return validationErrors.some((entry) =>
    /codename/i.test(entry?.message || '') && String(entry?.message || '').includes(codename)
  );
}

function isInvalidRequestBody(error) {
  const status = error?.response?.status || error?.request?.res?.statusCode || error?.statusCode || error?.status;
  const message = String(error?.response?.data?.message || error?.message || '');
  return status === 400 && /request body is invalid/i.test(message);
}

function buildFallbackCodename(codename) {
  const digest = createHash('sha1').update(String(codename || '')).digest('hex').slice(0, 10);
  return `item_${codename || 'entry'}_${digest}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
}

function getErrorStatus(error) {
  return error?.response?.status || error?.request?.res?.statusCode || error?.statusCode || error?.status || null;
}

function isRateLimited(error) {
  return getErrorStatus(error) === 429;
}

function getRetryAfterMs(error, attempt) {
  const retryAfterHeader = error?.response?.headers?.['retry-after'];
  const retryAfterSeconds = Number.parseFloat(retryAfterHeader);
  if (Number.isFinite(retryAfterSeconds) && retryAfterSeconds >= 0) {
    return Math.max(250, Math.ceil(retryAfterSeconds * 1000));
  }

  const baseDelayMs = 1000;
  const maxDelayMs = 8000;
  return Math.min(maxDelayMs, baseDelayMs * 2 ** Math.max(0, attempt - 1));
}

function wait(ms) {
  return new Promise((resolvePromise) => {
    setTimeout(resolvePromise, ms);
  });
}

async function withKontentRetry(run, options = {}) {
  const retries = Number.isInteger(options.retries) ? options.retries : 5;

  for (let attempt = 0; ; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      if (!isRateLimited(error) || attempt >= retries) {
        throw error;
      }

      await wait(getRetryAfterMs(error, attempt + 1));
    }
  }
}

async function findExistingItemAfterDuplicate(refreshItemByCodename, codename, typeId) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const existingItem = await refreshItemByCodename(codename);
    if (existingItem && (!typeId || existingItem.type?.id === typeId)) {
      return existingItem;
    }
  }

  return null;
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
  const workspaceRequire = resolveWorkspaceRequire(siteDir);
  const { createManagementClient } = workspaceRequire('@kontent-ai/management-sdk');
  const { HttpService } = workspaceRequire('@kontent-ai/core-sdk');

  const client = createManagementClient({
    environmentId,
    apiKey,
    httpService: new HttpService({ logErrorsToConsole: false }),
  });
  const cache = {
    contentTypesById: null,
    contentTypesByCodename: null,
    itemsById: null,
    itemsByCodename: null,
    workflowsById: null,
    variantsByTypeAndLanguage: new Map(),
    viewedItems: new Map(),
    viewedVariants: new Map(),
  };

  function cacheItem(item) {
    if (!item?.id) {
      return item;
    }

    if (cache.itemsById) {
      cache.itemsById.set(item.id, item);
    }

    if (cache.itemsByCodename && item.codename) {
      cache.itemsByCodename.set(item.codename, item);
    }

    cache.viewedItems.set(item.id, item);
    return item;
  }

  async function ensureContentTypes() {
    if (cache.contentTypesById) return;
    const response = await withKontentRetry(() => client.listContentTypes().toAllPromise());
    cache.contentTypesById = new Map();
    cache.contentTypesByCodename = new Map();
    for (const item of response.data.items) {
      cache.contentTypesById.set(item.id, item);
      cache.contentTypesByCodename.set(item.codename, item);
    }
  }

  async function ensureItems(forceRefresh = false) {
    if (forceRefresh) {
      cache.itemsById = null;
      cache.itemsByCodename = null;
    }
    if (cache.itemsById) return;
    const response = await withKontentRetry(() => client.listContentItems().toAllPromise());
    cache.itemsById = new Map();
    cache.itemsByCodename = new Map();
    for (const item of response.data.items) {
      cache.itemsById.set(item.id, item);
      cache.itemsByCodename.set(item.codename, item);
    }
  }

  async function ensureWorkflows(forceRefresh = false) {
    if (forceRefresh) {
      cache.workflowsById = null;
    }
    if (cache.workflowsById) return;

    const response = await withKontentRetry(() => client.listWorkflows().toPromise());
    const workflows = Array.isArray(response.data) ? response.data : response.data?.items || [];
    cache.workflowsById = new Map();
    for (const workflow of workflows) {
      cache.workflowsById.set(workflow.id, workflow);
    }
  }

  function buildVariantElementsPayload(elements = []) {
    return elements.map((element) => ({
      element: { id: element.element.id },
      value: element.value,
    }));
  }

  async function viewItemByCodename(codename) {
    try {
      const response = await withKontentRetry(() => client.viewContentItem().byItemCodename(codename).toPromise());
      return cacheItem(response.data);
    } catch (error) {
      if (isNotFound(error)) {
        return null;
      }
      throw error;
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
      const directItem = await viewItemByCodename(codename);
      if (directItem) {
        return directItem;
      }

      await ensureItems();
      return cache.itemsByCodename.get(codename) || null;
    },

    async refreshItemByCodename(codename) {
      const directItem = await viewItemByCodename(codename);
      if (directItem) {
        return directItem;
      }

      await ensureItems(true);
      return cache.itemsByCodename.get(codename) || null;
    },

    async getContentItem(itemId) {
      if (cache.itemsById?.has(itemId)) {
        return cache.itemsById.get(itemId);
      }
      if (cache.viewedItems.has(itemId)) {
        return cache.viewedItems.get(itemId);
      }

      try {
        const response = await withKontentRetry(() => client.viewContentItem().byItemId(itemId).toPromise());
        return cacheItem(response.data);
      } catch (error) {
        if (isNotFound(error)) {
          return null;
        }
        throw error;
      }
    },

    async getLanguageVariant(itemId, languageId) {
      const key = `${itemId}:${languageId}`;
      if (cache.viewedVariants.has(key)) {
        return cache.viewedVariants.get(key);
      }

      try {
        const response = await withKontentRetry(() => client
          .viewLanguageVariant()
          .byItemId(itemId)
          .byLanguageId(languageId)
          .toPromise());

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

    async getWorkflowById(workflowId) {
      if (!workflowId) {
        return null;
      }

      await ensureWorkflows();
      return cache.workflowsById.get(workflowId) || null;
    },

    async getDraftWorkflowReference(workflowId) {
      const workflow = await this.getWorkflowById(workflowId);
      const draftStep = workflow?.steps?.find((step) => step.codename === 'draft') || null;
      if (!workflow || !draftStep) {
        return null;
      }

      return {
        workflow_identifier: { id: workflow.id },
        step_identifier: { id: draftStep.id },
      };
    },

    async ensureVariantFromLanguage({ itemId, languageId, sourceLanguageId }) {
      const existing = await this.getLanguageVariant(itemId, languageId);
      if (existing.exists || !sourceLanguageId || sourceLanguageId === languageId) {
        return existing;
      }

      const source = await this.getLanguageVariant(itemId, sourceLanguageId);
      if (!source.exists) {
        return existing;
      }

      const workflowId = source.variant?.workflow?.workflowIdentifier?.id || source.variant?._raw?.workflow?.workflow_identifier?.id || null;
      const workflow = await this.getDraftWorkflowReference(workflowId);

      const variantRequest = await client
        .upsertLanguageVariant()
        .byItemId(itemId)
        .byLanguageId(languageId)
        .withData(() => ({
          elements: buildVariantElementsPayload(source.variant?.elements || []),
          workflow: workflow || undefined,
        }));

      const response = await withKontentRetry(() => variantRequest.toPromise());

      const key = `${itemId}:${languageId}`;
      const result = {
        exists: true,
        variant: response.data,
        elementMap: toElementMap(response.data),
      };
      cache.viewedVariants.set(key, result);
      return result;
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

      const variantsRequest = await client
        .listLanguageVariantsOfContentType()
        .byTypeCodename(typeCodename);

      const response = await withKontentRetry(() => variantsRequest.toAllPromise());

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
      let response;
      const resolveExistingItem = async (targetCodename = codename) => findExistingItemAfterDuplicate(
        this.refreshItemByCodename.bind(this),
        targetCodename,
        typeId,
      );

      const createWithCollection = async (targetCollectionId, targetCodename = codename) => withKontentRetry(() => client.addContentItem().withData({
        name,
        codename: targetCodename,
        external_id: externalId,
        type: { id: typeId },
        collection: targetCollectionId ? { id: targetCollectionId } : undefined,
      }).toPromise());

      const createWithFallbackCodename = async (targetCollectionId) => {
        const fallbackCodename = buildFallbackCodename(codename);
        try {
          return await createWithCollection(targetCollectionId, fallbackCodename);
        } catch (fallbackError) {
          if (isDuplicateCodename(fallbackError, fallbackCodename) || isInvalidRequestBody(fallbackError)) {
            const existingItem = await resolveExistingItem(fallbackCodename);
            if (existingItem) {
              return { data: existingItem };
            }
          }
          throw fallbackError;
        }
      };

      try {
        response = await createWithCollection(collectionId);
      } catch (error) {
        if (collectionId && isInvalidRequestBody(error)) {
          const existingItem = await resolveExistingItem(codename);
          if (existingItem) {
            return existingItem;
          }

          try {
            response = await createWithCollection(null);
          } catch (retryError) {
            if (isDuplicateCodename(retryError, codename) || isInvalidRequestBody(retryError)) {
              const existingItem = await resolveExistingItem(codename);
              if (existingItem) {
                return existingItem;
              }
              response = await createWithFallbackCodename(null);
            } else {
              throw retryError;
            }
          }
        }

        if (response) {
          const item = response.data;
          await ensureItems();
          cache.itemsById.set(item.id, item);
          if (item.codename) {
            cache.itemsByCodename.set(item.codename, item);
          }
          return item;
        }

        if (isDuplicateCodename(error, codename) || isInvalidRequestBody(error)) {
          const existingItem = await resolveExistingItem(codename);
          if (existingItem) {
            return existingItem;
          }
          response = await createWithFallbackCodename(collectionId || null);
        } else {
          throw error;
        }
      }

      const item = response.data;
      await ensureItems();
      cache.itemsById.set(item.id, item);
      if (item.codename) {
        cache.itemsByCodename.set(item.codename, item);
      }
      return item;
    },

    async upsertVariant({ itemId, languageId, elements, workflow, sourceLanguageId }) {
      const currentVariant = await this.getLanguageVariant(itemId, languageId);
      if (!currentVariant.exists && sourceLanguageId) {
        await this.ensureVariantFromLanguage({ itemId, languageId, sourceLanguageId });
      }

      let workflowData = workflow || null;
      if (!workflowData) {
        const refreshedVariant = await this.getLanguageVariant(itemId, languageId);
        const workflowId = refreshedVariant.variant?.workflow?.workflowIdentifier?.id || refreshedVariant.variant?._raw?.workflow?.workflow_identifier?.id || null;
        workflowData = await this.getDraftWorkflowReference(workflowId);
      }

      const response = await withKontentRetry(() => client
        .upsertLanguageVariant()
        .byItemId(itemId)
        .byLanguageId(languageId)
        .withData(() => ({
          elements,
          workflow: workflowData || undefined,
        }))
        .toPromise());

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
      const key = `${itemId}:${languageId}`;
      cache.viewedVariants.delete(key);

      const response = await withKontentRetry(() => client
        .createNewVersionOfLanguageVariant()
        .byItemId(itemId)
        .byLanguageId(languageId)
        .toPromise());

      cache.viewedVariants.delete(key);
      return response;
    },

    clearVariantCache(itemId, languageId) {
      const key = `${itemId}:${languageId}`;
      cache.viewedVariants.delete(key);
    },

    async deleteItem(itemId) {
      return withKontentRetry(() => client.deleteContentItem().byItemId(itemId).toPromise());
    },

    async deleteVariant(itemId, languageId) {
      return withKontentRetry(() => client.deleteLanguageVariant().byItemId(itemId).byLanguageId(languageId).toPromise());
    },
  };
}