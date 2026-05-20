import { AuthoringClient } from '../../client';
import { SitecoreItem } from '../../types';
import { ensureItem } from '../ensureItem';
import { logOperation, logResult } from '../../logger';
import { TEMPLATE_IDS } from '../../constants';

/**
 * Creates a rendering variant branch template with named variants.
 * Mirrors the SPE Create-RenderingVariant function.
 */
export async function createRenderingVariant(
  client: AuthoringClient,
  renderingGroup: string,
  renderingName: string,
  branchFolderPath: string,
  variantNames: string[],
  database: string = 'master'
): Promise<SitecoreItem> {
  logOperation('createRenderingVariant', {
    renderingGroup,
    renderingName,
    branchFolderPath,
    variantNames,
  });

  // 1. Ensure branch folder group
  const groupResult = await ensureItem(
    client,
    branchFolderPath,
    renderingGroup,
    TEMPLATE_IDS.branchFolder,
    undefined,
    database
  );

  // 2. Create branch item
  const branchName = `${renderingName} Variant`;
  const branchResult = await ensureItem(
    client,
    groupResult.item.path,
    branchName,
    TEMPLATE_IDS.branch,
    undefined,
    database
  );

  // 3. Create $name item using headless variants template
  const nameResult = await ensureItem(
    client,
    branchResult.item.path,
    '$name',
    TEMPLATE_IDS.headlessVariants,
    undefined,
    database
  );

  // 4. Create Default variant
  await ensureItem(
    client,
    nameResult.item.path,
    'Default',
    TEMPLATE_IDS.variantDefinition,
    undefined,
    database
  );

  // 5. Create named variants
  for (const variantName of variantNames) {
    const sanitizedName = variantName.replace(/\s+/g, '');
    await ensureItem(
      client,
      nameResult.item.path,
      sanitizedName,
      TEMPLATE_IDS.variantDefinition,
      [{ name: '__Display name', value: variantName }],
      database
    );
  }

  logResult('createRenderingVariant', {
    branchItemId: branchResult.item.itemId,
    variantsCreated: variantNames.length + 1,
  });

  return branchResult.item;
}
