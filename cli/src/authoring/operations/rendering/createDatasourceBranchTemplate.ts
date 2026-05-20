import { AuthoringClient } from '../../client';
import { SitecoreItem } from '../../types';
import { ensureItem } from '../ensureItem';
import { logOperation, logResult } from '../../logger';
import { TEMPLATE_IDS } from '../../constants';
import { BranchTemplateResult } from './types';

/**
 * Creates a branch template for a datasource with managed items.
 * Mirrors the SPE Create-DatasourceBranchTemplate function.
 */
export async function createDatasourceBranchTemplate(
  client: AuthoringClient,
  branchPath: string,
  datasourceItem: SitecoreItem,
  numberOfManagedItems: number,
  managedItemId: string,
  icon: string = '',
  database: string = 'master'
): Promise<BranchTemplateResult> {
  logOperation('createDatasourceBranchTemplate', {
    branchPath,
    datasourceName: datasourceItem.name,
    numberOfManagedItems,
    managedItemId,
  });

  // 1. Create branch item
  const branchResult = await ensureItem(
    client,
    branchPath,
    datasourceItem.name,
    TEMPLATE_IDS.branch,
    [{ name: '__Icon', value: icon }],
    database
  );

  // 2. Create $name item using datasource template
  const nameResult = await ensureItem(
    client,
    branchResult.item.path,
    '$name',
    datasourceItem.itemId,
    undefined,
    database
  );

  // 3. Create managed items
  for (let i = 1; i <= numberOfManagedItems; i++) {
    const subItemName = `${datasourceItem.name} Item ${i}`;
    await ensureItem(
      client,
      nameResult.item.path,
      subItemName,
      managedItemId,
      undefined,
      database
    );
  }

  logResult('createDatasourceBranchTemplate', {
    branchItemId: branchResult.item.itemId,
    nameItemId: nameResult.item.itemId,
    managedItemsCreated: numberOfManagedItems,
  });

  return {
    branchItem: branchResult.item,
    nameItem: nameResult.item,
  };
}
