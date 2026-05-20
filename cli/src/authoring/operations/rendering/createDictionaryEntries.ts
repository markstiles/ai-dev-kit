import { AuthoringClient } from '../../client';
import { ensureItem } from '../ensureItem';
import { logOperation, logResult } from '../../logger';
import { TEMPLATE_IDS } from '../../constants';
import { DictionaryEntryDefinition } from './types';

/**
 * Creates dictionary folder and entries for a rendering.
 * Mirrors the SPE Create-DictionaryEntries function.
 */
export async function createDictionaryEntries(
  client: AuthoringClient,
  renderingGroup: string,
  renderingName: string,
  dictionaryPath: string,
  dictionaryEntries: DictionaryEntryDefinition[],
  database: string = 'master'
): Promise<void> {
  logOperation('createDictionaryEntries', {
    renderingGroup,
    renderingName,
    dictionaryPath,
    entryCount: dictionaryEntries.length,
  });

  const groupName = renderingGroup.replace(/^VXA /, '');
  const renderingShortName = renderingName.replace(/^VXA /, '');

  // 1. Ensure group folder
  const groupResult = await ensureItem(
    client,
    dictionaryPath,
    groupName,
    TEMPLATE_IDS.dictionaryFolder,
    undefined,
    database
  );

  // 2. Ensure rendering folder
  const renderingFolderResult = await ensureItem(
    client,
    groupResult.item.path,
    renderingShortName,
    TEMPLATE_IDS.dictionaryFolder,
    undefined,
    database
  );

  // 3. Create entries
  for (const entry of dictionaryEntries) {
    await ensureItem(
      client,
      renderingFolderResult.item.path,
      entry.name,
      TEMPLATE_IDS.dictionaryEntry,
      [
        { name: 'Key', value: entry.key },
        { name: 'Phrase', value: entry.phrase },
      ],
      database
    );
  }

  logResult('createDictionaryEntries', {
    groupPath: groupResult.item.path,
    entriesCreated: dictionaryEntries.length,
  });
}
