import { Command } from 'commander';
import chalk from 'chalk';
import { createAuthoringClient } from './client';
import { getItemByPath } from './operations/getItem';
import { ensureItem } from './operations/ensureItem';
import { setItemField } from './operations/updateItem';
import { deleteItemByPath, deleteItemVersion } from './operations/deleteItem';
import { getTemplateByPath } from './operations/getTemplate';
import { ensureTemplate } from './operations/ensureTemplate';
import { createTemplateFolder } from './operations/createTemplate';
import { getMediaByPath } from './operations/getMedia';
import { uploadMedia } from './operations/uploadMedia';
import { downloadFile } from './operations/downloadFile';
import {
  createDatasourceTemplate,
  createDatasourceBranchTemplate,
  createDatasourceFolderTemplate as createDatasourceFolderTemplateOp,
  createRenderingParametersTemplate,
  createRenderingVariant,
  createSiteSetupItems,
  createRendering,
  addRenderingToPlaceholderSettings,
  createDictionaryEntries,
} from './operations/rendering/index';
import {
  createContentPage,
  createTestPage,
  buildLayoutXml,
  buildSingleComponentLayout,
  lookupRenderingByName,
  lookupRenderingByComponentName,
  lookupPageTemplate,
  lookupDatasourceTemplateByName,
} from './operations/content/index';
import type {
  ContentPageDefinition,
  DatasourceInstanceDefinition,
  ContentFieldValue,
} from './operations/content/types';
import { TemplateSectionInput } from './types';

/**
 * Register all Sitecore authoring CLI commands on the given Commander program.
 */
export function registerAuthoringCommands(program: Command): void {

program
  .command('get')
  .description('Get a Sitecore item by path and display its fields')
  .argument('<itemPath>', 'Full Sitecore path, e.g. /sitecore/content/Home')
  .option('--cm <url>', 'CM host URL', 'https://xmcloudcm.localhost')
  .option('--api-key <key>', 'API key for local auth')
  .option('--token <token>', 'Bearer access token')
  .option('--database <db>', 'Target database', 'master')
  .action(async (itemPath: string, options: { cm: string; apiKey?: string; token?: string; database: string }) => {
    try {
      const client = createAuthoringClient({
        cmUrl: options.cm,
        apiKey: options.apiKey,
        accessToken: options.token,
      });

      const item = await getItemByPath(client, itemPath, options.database);
      if (!item) {
        console.log(chalk.yellow(`Item not found: ${itemPath}`));
        process.exit(1);
      }

      console.log(chalk.green(`\nItem: ${item.name}`));
      console.log(chalk.gray(`  Path:       ${item.path}`));
      console.log(chalk.gray(`  ID:         ${item.itemId}`));
      console.log(chalk.gray(`  Template:   ${item.template?.name} (${item.template?.templateId})`));

      if (item.fields?.nodes?.length) {
        console.log(chalk.cyan('\n  Fields:'));
        for (const f of item.fields.nodes) {
          const display = f.value.length > 80 ? f.value.substring(0, 80) + '...' : f.value;
          console.log(chalk.white(`    ${f.name}: ${display}`));
        }
      }
    } catch (error) {
      console.error(chalk.red('Error:'), (error as Error).message);
      process.exit(1);
    }
  });

program
  .command('ensure')
  .description('Ensure a Sitecore item exists at a path (create if missing)')
  .argument('<parentPath>', 'Full Sitecore path of the parent item')
  .argument('<name>', 'Name for the item')
  .argument('<templateId>', 'Template GUID to use if creating')
  .option('--cm <url>', 'CM host URL', 'https://xmcloudcm.localhost')
  .option('--api-key <key>', 'API key for local auth')
  .option('--token <token>', 'Bearer access token')
  .option('--database <db>', 'Target database', 'master')
  .option('--field <pairs...>', 'Field values as name=value pairs')
  .action(async (parentPath: string, name: string, templateId: string, options: { cm: string; apiKey?: string; token?: string; database: string; field?: string[] }) => {
    try {
      const client = createAuthoringClient({
        cmUrl: options.cm,
        apiKey: options.apiKey,
        accessToken: options.token,
      });

      const fields = (options.field || []).map(pair => {
        const eqIndex = pair.indexOf('=');
        if (eqIndex === -1) throw new Error(`Invalid field format "${pair}". Expected name=value`);
        return { name: pair.substring(0, eqIndex), value: pair.substring(eqIndex + 1) };
      });

      const result = await ensureItem(client, parentPath, name, templateId, fields.length ? fields : undefined, options.database);

      const verb = result.created ? 'Created' : 'Already existed';
      console.log(chalk.green(`${verb}: ${result.item.path}`));
      console.log(chalk.gray(`  ID: ${result.item.itemId}`));
    } catch (error) {
      console.error(chalk.red('Error:'), (error as Error).message);
      process.exit(1);
    }
  });

program
  .command('set-field')
  .description('Set a field value on a Sitecore item')
  .argument('<itemPath>', 'Full Sitecore path of the item')
  .argument('<fieldName>', 'Name of the field to set')
  .argument('[fieldValue]', 'Value to set (omit when using --stdin)')
  .option('--cm <url>', 'CM host URL', 'https://xmcloudcm.localhost')
  .option('--api-key <key>', 'API key for local auth')
  .option('--token <token>', 'Bearer access token')
  .option('--database <db>', 'Target database', 'master')
  .option('--stdin', 'Read field value from stdin instead of argument (avoids shell quoting issues with XML)')
  .action(async (itemPath: string, fieldName: string, fieldValue: string | undefined, options: { cm: string; apiKey?: string; token?: string; database: string; stdin?: boolean }) => {
    try {
      let value: string;
      if (options.stdin) {
        value = await new Promise<string>((resolve, reject) => {
          const chunks: Buffer[] = [];
          process.stdin.on('data', (chunk: Buffer) => chunks.push(chunk));
          process.stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
          process.stdin.on('error', reject);
        });
      } else {
        if (fieldValue === undefined) {
          console.error(chalk.red('Error: fieldValue argument is required when --stdin is not used'));
          process.exit(1);
        }
        value = fieldValue;
      }

      const client = createAuthoringClient({
        cmUrl: options.cm,
        apiKey: options.apiKey,
        accessToken: options.token,
      });

      const item = await getItemByPath(client, itemPath, options.database);
      if (!item) {
        console.error(chalk.red(`Item not found: ${itemPath}`));
        process.exit(1);
      }

      const updated = await setItemField(client, item.itemId, fieldName, value, options.database);
      console.log(chalk.green(`Updated "${fieldName}" on ${updated.path}`));
    } catch (error) {
      console.error(chalk.red('Error:'), (error as Error).message);
      process.exit(1);
    }
  });

program
  .command('delete')
  .description('Delete a Sitecore item by path')
  .argument('<itemPath>', 'Full Sitecore path of the item to delete')
  .option('--cm <url>', 'CM host URL', 'https://xmcloudcm.localhost')
  .option('--api-key <key>', 'API key for local auth')
  .option('--token <token>', 'Bearer access token')
  .option('--database <db>', 'Target database', 'master')
  .option('--permanently', 'Permanently delete instead of recycling', false)
  .action(async (itemPath: string, options: { cm: string; apiKey?: string; token?: string; database: string; permanently: boolean }) => {
    try {
      const client = createAuthoringClient({
        cmUrl: options.cm,
        apiKey: options.apiKey,
        accessToken: options.token,
      });

      const success = await deleteItemByPath(client, itemPath, options.permanently, options.database);
      if (success) {
        const mode = options.permanently ? 'Permanently deleted' : 'Recycled';
        console.log(chalk.green(`${mode}: ${itemPath}`));
      } else {
        console.log(chalk.yellow(`Delete returned unsuccessful for: ${itemPath}`));
        process.exit(1);
      }
    } catch (error) {
      console.error(chalk.red('Error:'), (error as Error).message);
      process.exit(1);
    }
  });

program
  .command('delete-version')
  .description('Delete a specific version of a Sitecore item')
  .argument('<itemPath>', 'Full Sitecore path of the item')
  .argument('<version>', 'Version number to delete')
  .option('--cm <url>', 'CM host URL', 'https://xmcloudcm.localhost')
  .option('--api-key <key>', 'API key for local auth')
  .option('--token <token>', 'Bearer access token')
  .option('--database <db>', 'Target database', 'master')
  .option('--language <lang>', 'Language of the version', 'en')
  .action(async (itemPath: string, version: string, options: { cm: string; apiKey?: string; token?: string; database: string; language: string }) => {
    try {
      const client = createAuthoringClient({
        cmUrl: options.cm,
        apiKey: options.apiKey,
        accessToken: options.token,
      });

      const versionNum = parseInt(version, 10);
      if (isNaN(versionNum) || versionNum < 1) {
        console.error(chalk.red('Error: version must be a positive integer'));
        process.exit(1);
      }

      const item = await deleteItemVersion(client, itemPath, versionNum, options.language, options.database);
      console.log(chalk.green(`Deleted version ${versionNum} (${options.language}) of: ${item.path}`));
      console.log(chalk.gray(`  ID: ${item.itemId}`));
    } catch (error) {
      console.error(chalk.red('Error:'), (error as Error).message);
      process.exit(1);
    }
  });

// ─── Template Commands ─────────────────────────────────────────────

program
  .command('template:get')
  .description('Get a Sitecore template by path and display its sections and fields')
  .argument('<templatePath>', 'Full Sitecore path to the template')
  .option('--cm <url>', 'CM host URL', 'https://xmcloudcm.localhost')
  .option('--api-key <key>', 'API key for local auth')
  .option('--token <token>', 'Bearer access token')
  .option('--database <db>', 'Target database', 'master')
  .action(async (templatePath: string, options: { cm: string; apiKey?: string; token?: string; database: string }) => {
    try {
      const client = createAuthoringClient({
        cmUrl: options.cm,
        apiKey: options.apiKey,
        accessToken: options.token,
      });

      const template = await getTemplateByPath(client, templatePath, options.database);
      if (!template) {
        console.log(chalk.yellow(`Template not found: ${templatePath}`));
        process.exit(1);
      }

      console.log(chalk.green(`\nTemplate: ${template.name}`));
      console.log(chalk.gray(`  Full Name: ${template.fullName}`));
      console.log(chalk.gray(`  ID:        ${template.templateId}`));
      console.log(chalk.gray(`  Icon:      ${template.icon || '(none)'}`));

      if (template.sections?.nodes?.length) {
        console.log(chalk.cyan('\n  Sections:'));
        for (const sec of template.sections.nodes) {
          console.log(chalk.white(`    ${sec.name} (${sec.itemTemplateSectionId})`));
        }
      }

      if (template.ownFields?.nodes?.length) {
        console.log(chalk.cyan('\n  Fields:'));
        for (const f of template.ownFields.nodes) {
          const section = f.section?.name ? ` [${f.section.name}]` : '';
          const source = f.source ? ` source="${f.source}"` : '';
          const defVal = f.defaultValue ? ` default="${f.defaultValue}"` : '';
          console.log(chalk.white(`    ${f.name}: ${f.type}${section}${source}${defVal}`));
        }
      }
    } catch (error) {
      console.error(chalk.red('Error:'), (error as Error).message);
      process.exit(1);
    }
  });

program
  .command('template:ensure')
  .description('Ensure a template exists (create if missing, update if sections provided)')
  .argument('<parentPath>', 'Full Sitecore path of the parent folder')
  .argument('<name>', 'Template name')
  .option('--cm <url>', 'CM host URL', 'https://xmcloudcm.localhost')
  .option('--api-key <key>', 'API key for local auth')
  .option('--token <token>', 'Bearer access token')
  .option('--database <db>', 'Target database', 'master')
  .option('--icon <icon>', 'Template icon path')
  .option('--base-template <ids...>', 'Base template GUIDs to inherit from')
  .option('--standard-values', 'Create __Standard Values item')
  .option('--sections <json>', 'Sections and fields as JSON string')
  .action(async (parentPath: string, name: string, options: {
    cm: string; apiKey?: string; token?: string; database: string;
    icon?: string; baseTemplate?: string[]; standardValues?: boolean; sections?: string;
  }) => {
    try {
      const client = createAuthoringClient({
        cmUrl: options.cm,
        apiKey: options.apiKey,
        accessToken: options.token,
      });

      let sections: TemplateSectionInput[] | undefined;
      if (options.sections) {
        sections = JSON.parse(options.sections);
      }

      const result = await ensureTemplate(client, parentPath, name, sections, {
        icon: options.icon,
        baseTemplates: options.baseTemplate,
        createStandardValuesItem: options.standardValues,
        database: options.database,
      });

      const verb = result.created ? 'Created' : 'Already existed';
      console.log(chalk.green(`${verb}: ${result.template.fullName}`));
      console.log(chalk.gray(`  ID: ${result.template.templateId}`));

      if (result.template.ownFields?.nodes?.length) {
        console.log(chalk.cyan('  Fields:'));
        for (const f of result.template.ownFields.nodes) {
          console.log(chalk.white(`    ${f.name}: ${f.type} [${f.section?.name}]`));
        }
      }
    } catch (error) {
      console.error(chalk.red('Error:'), (error as Error).message);
      process.exit(1);
    }
  });

program
  .command('template:ensure-folder')
  .description('Ensure a template folder exists at a path')
  .argument('<parentPath>', 'Full Sitecore path of the parent')
  .argument('<name>', 'Folder name')
  .option('--cm <url>', 'CM host URL', 'https://xmcloudcm.localhost')
  .option('--api-key <key>', 'API key for local auth')
  .option('--token <token>', 'Bearer access token')
  .option('--database <db>', 'Target database', 'master')
  .action(async (parentPath: string, name: string, options: { cm: string; apiKey?: string; token?: string; database: string }) => {
    try {
      const client = createAuthoringClient({
        cmUrl: options.cm,
        apiKey: options.apiKey,
        accessToken: options.token,
      });

      // Check if folder already exists
      const existingPath = `${parentPath}/${name}`;
      const existing = await getItemByPath(client, existingPath, options.database);
      if (existing) {
        console.log(chalk.green(`Already existed: ${existing.path}`));
        console.log(chalk.gray(`  ID: ${existing.itemId}`));
        return;
      }

      const folder = await createTemplateFolder(client, parentPath, name, options.database);
      console.log(chalk.green(`Created: ${folder.path}`));
      console.log(chalk.gray(`  ID: ${folder.itemId}`));
    } catch (error) {
      console.error(chalk.red('Error:'), (error as Error).message);
      process.exit(1);
    }
  });

// ─── Media Commands ────────────────────────────────────────────────

program
  .command('media:get')
  .description('Get a media item by path')
  .argument('<mediaPath>', 'Full Sitecore media library path')
  .option('--cm <url>', 'CM host URL', 'https://xmcloudcm.localhost')
  .option('--api-key <key>', 'API key for local auth')
  .option('--token <token>', 'Bearer access token')
  .option('--database <db>', 'Target database', 'master')
  .action(async (mediaPath: string, options: { cm: string; apiKey?: string; token?: string; database: string }) => {
    try {
      const client = createAuthoringClient({
        cmUrl: options.cm,
        apiKey: options.apiKey,
        accessToken: options.token,
      });

      const media = await getMediaByPath(client, mediaPath, options.database);
      if (!media) {
        console.log(chalk.yellow(`Media item not found: ${mediaPath}`));
        process.exit(1);
      }

      console.log(chalk.green(`\nMedia: ${media.innerItem.name}`));
      console.log(chalk.gray(`  Path:      ${media.innerItem.path}`));
      console.log(chalk.gray(`  ID:        ${media.innerItem.itemId}`));
      console.log(chalk.gray(`  Extension: ${media.extension}`));
      console.log(chalk.gray(`  MIME:      ${media.mimeType}`));
      console.log(chalk.gray(`  Size:      ${media.size}`));
      console.log(chalk.gray(`  Alt:       ${media.alt || '(none)'}`));
      console.log(chalk.gray(`  URL:       ${media.url || '(none)'}`));
    } catch (error) {
      console.error(chalk.red('Error:'), (error as Error).message);
      process.exit(1);
    }
  });

program
  .command('media:upload')
  .description('Upload a file to the Sitecore media library')
  .argument('<filePath>', 'Local path to the file to upload')
  .argument('<itemPath>', 'Target Sitecore media library path')
  .option('--cm <url>', 'CM host URL', 'https://xmcloudcm.localhost')
  .option('--api-key <key>', 'API key for local auth')
  .option('--token <token>', 'Bearer access token')
  .option('--database <db>', 'Target database', 'master')
  .option('--alt <text>', 'Alt text for the media item')
  .option('--no-overwrite', 'Do not overwrite if the media item already exists')
  .action(async (filePath: string, itemPath: string, options: {
    cm: string; apiKey?: string; token?: string; database: string;
    alt?: string; overwrite: boolean;
  }) => {
    try {
      const client = createAuthoringClient({
        cmUrl: options.cm,
        apiKey: options.apiKey,
        accessToken: options.token,
      });

      await uploadMedia(client, filePath, itemPath, {
        alt: options.alt,
        overwriteExisting: options.overwrite,
        database: options.database,
      });

      console.log(chalk.green(`Uploaded: ${filePath} → ${itemPath}`));
    } catch (error) {
      console.error(chalk.red('Error:'), (error as Error).message);
      process.exit(1);
    }
  });

program
  .command('media:download')
  .description('Download a file from a URL to a local path')
  .argument('<url>', 'URL to download from')
  .argument('<destPath>', 'Local destination file path')
  .option('--header <pairs...>', 'HTTP headers as key=value pairs (e.g., Authorization="Bearer token")')
  .action(async (url: string, destPath: string, options: { header?: string[] }) => {
    try {
      const headers: Record<string, string> = {};
      if (options.header) {
        for (const pair of options.header) {
          const eqIndex = pair.indexOf('=');
          if (eqIndex > 0) {
            headers[pair.substring(0, eqIndex)] = pair.substring(eqIndex + 1);
          }
        }
      }

      const result = await downloadFile(url, destPath, Object.keys(headers).length > 0 ? headers : undefined);
      console.log(chalk.green(`Downloaded: ${result}`));
    } catch (error) {
      console.error(chalk.red('Error:'), (error as Error).message);
      process.exit(1);
    }
  });

program
  .command('media:upload-url')
  .description('Download a file from a URL and upload it to the Sitecore media library')
  .argument('<url>', 'URL to download from')
  .argument('<itemPath>', 'Target Sitecore media library path')
  .option('--cm <url>', 'CM host URL', 'https://xmcloudcm.localhost')
  .option('--api-key <key>', 'API key for local auth')
  .option('--token <token>', 'Bearer access token')
  .option('--database <db>', 'Target database', 'master')
  .option('--alt <text>', 'Alt text for the media item')
  .option('--no-overwrite', 'Do not overwrite if the media item already exists')
  .option('--header <pairs...>', 'HTTP headers for the download URL (e.g., Authorization="Bearer token")')
  .action(async (url: string, itemPath: string, options: {
    cm: string; apiKey?: string; token?: string; database: string;
    alt?: string; overwrite: boolean; header?: string[];
  }) => {
    try {
      // Parse download headers
      const downloadHeaders: Record<string, string> = {};
      if (options.header) {
        for (const pair of options.header) {
          const eqIndex = pair.indexOf('=');
          if (eqIndex > 0) {
            downloadHeaders[pair.substring(0, eqIndex)] = pair.substring(eqIndex + 1);
          }
        }
      }

      // Download to temp file
      const path = require('path');
      const os = require('os');
      const urlObj = new URL(url);
      const basename = path.basename(urlObj.pathname) || 'download';
      // Ensure the temp file has an extension (Jira content URLs don't include one)
      const hasExt = path.extname(basename).length > 1;
      const filename = hasExt ? basename : `${basename}.png`;
      const tempPath = path.join(os.tmpdir(), `sc-authoring-${Date.now()}-${filename}`);

      console.log(chalk.gray(`Downloading ${url} → ${tempPath}...`));
      await downloadFile(url, tempPath, Object.keys(downloadHeaders).length > 0 ? downloadHeaders : undefined);

      // Upload to Sitecore
      const client = createAuthoringClient({
        cmUrl: options.cm,
        apiKey: options.apiKey,
        accessToken: options.token,
      });

      console.log(chalk.gray(`Uploading ${tempPath} → ${itemPath}...`));
      await uploadMedia(client, tempPath, itemPath, {
        alt: options.alt,
        overwriteExisting: options.overwrite,
        database: options.database,
      });

      // Clean up temp file
      const fs = require('fs');
      fs.unlinkSync(tempPath);

      console.log(chalk.green(`Uploaded from URL: ${url} → ${itemPath}`));
    } catch (error) {
      console.error(chalk.red('Error:'), (error as Error).message);
      process.exit(1);
    }
  });

// ─── Jira Commands ─────────────────────────────────────────────────

program
  .command('jira:attachments')
  .description('List attachments on a Jira issue (uses JIRA_USER_EMAIL + JIRA_API_TOKEN from .env)')
  .argument('<issueKey>', 'Jira issue key (e.g. ASHRR-265)')
  .option('--base-url <url>', 'Jira base URL', 'https://velir.atlassian.net')
  .action(async (issueKey: string, options: { baseUrl: string }) => {
    try {
      const email = process.env.JIRA_USER_EMAIL;
      const token = process.env.JIRA_API_TOKEN;
      if (!email || !token) {
        console.error(chalk.red('Error: JIRA_USER_EMAIL and JIRA_API_TOKEN must be set in packages/cli/.env'));
        process.exit(1);
      }

      const auth = `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`;
      const url = `${options.baseUrl}/rest/api/3/issue/${encodeURIComponent(issueKey)}?fields=attachment`;
      const response = await fetch(url, {
        headers: { Authorization: auth, Accept: 'application/json' },
      });

      if (!response.ok) {
        console.error(chalk.red(`Error: Jira API returned ${response.status} ${response.statusText}`));
        process.exit(1);
      }

      const data = await response.json() as { fields?: { attachment?: Array<{ id: string; filename: string; mimeType: string; size: number; content: string }> } };
      const attachments = data.fields?.attachment ?? [];

      if (attachments.length === 0) {
        console.log(chalk.yellow('No attachments found.'));
        return;
      }

      console.log(chalk.gray(`Found ${attachments.length} attachment(s):\n`));
      for (const att of attachments) {
        const sizeKb = (att.size / 1024).toFixed(1);
        const isSmall = att.size < 5000;
        const marker = isSmall ? chalk.cyan(' ◀ likely icon') : '';
        console.log(`  ID: ${att.id}`);
        console.log(`  File: ${att.filename}`);
        console.log(`  Type: ${att.mimeType}`);
        console.log(`  Size: ${sizeKb} KB${marker}`);
        console.log(`  URL: ${att.content}`);
        console.log();
      }
    } catch (error) {
      console.error(chalk.red('Error:'), (error as Error).message);
      process.exit(1);
    }
  });

program
  .command('media:upload-jira-icon')
  .description('Find the likely icon attachment on a Jira issue and upload it to Sitecore in one step')
  .argument('<issueKey>', 'Jira issue key (e.g. ASHRR-265)')
  .argument('<itemPath>', 'Target Sitecore media library path')
  .option('--cm <url>', 'CM host URL', 'https://xmcloudcm.localhost')
  .option('--api-key <key>', 'API key for local auth')
  .option('--token <token>', 'Bearer access token')
  .option('--database <db>', 'Target database', 'master')
  .option('--base-url <url>', 'Jira base URL', 'https://velir.atlassian.net')
  .action(async (issueKey: string, itemPath: string, options: {
    cm: string; apiKey?: string; token?: string; database: string; baseUrl: string;
  }) => {
    try {
      const email = process.env.JIRA_USER_EMAIL;
      const token = process.env.JIRA_API_TOKEN;
      if (!email || !token) {
        console.error(chalk.red('Error: JIRA_USER_EMAIL and JIRA_API_TOKEN must be set in packages/cli/.env'));
        process.exit(1);
      }

      // Step 1: Fetch attachments from Jira
      const auth = `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`;
      const jiraUrl = `${options.baseUrl}/rest/api/3/issue/${encodeURIComponent(issueKey)}?fields=attachment`;
      const response = await fetch(jiraUrl, {
        headers: { Authorization: auth, Accept: 'application/json' },
      });

      if (!response.ok) {
        console.error(chalk.red(`Error: Jira API returned ${response.status} ${response.statusText}`));
        process.exit(1);
      }

      const data = await response.json() as { fields?: { attachment?: Array<{ id: string; filename: string; mimeType: string; size: number; content: string }> } };
      const attachments = data.fields?.attachment ?? [];

      // Step 2: Find the icon — smallest image attachment under 5 KB
      const imageAttachments = attachments.filter(a => a.mimeType.startsWith('image/'));
      if (imageAttachments.length === 0) {
        console.error(chalk.red('No image attachments found on this issue. Download the icon manually and use media:upload.'));
        process.exit(1);
      }

      const sorted = [...imageAttachments].sort((a, b) => a.size - b.size);
      const icon = sorted[0];

      if (icon.size >= 5000 && sorted.length > 1) {
        console.log(chalk.yellow(`Warning: No attachments under 5 KB. Using smallest image: ${icon.filename} (${(icon.size / 1024).toFixed(1)} KB)`));
      }

      console.log(chalk.gray(`Icon: ${icon.filename} (${(icon.size / 1024).toFixed(1)} KB)`));
      console.log(chalk.gray(`Downloading ${icon.content}...`));

      // Step 3: Download to temp file
      const path = require('path');
      const os = require('os');
      const fs = require('fs');
      const tempPath = path.join(os.tmpdir(), `sc-icon-${Date.now()}-${icon.filename}`);
      await downloadFile(icon.content, tempPath);

      // Step 4: Upload to Sitecore
      const client = createAuthoringClient({
        cmUrl: options.cm,
        apiKey: options.apiKey,
        accessToken: options.token,
      });

      console.log(chalk.gray(`Uploading → ${itemPath}...`));
      await uploadMedia(client, tempPath, itemPath, {
        overwriteExisting: true,
        database: options.database,
      });

      // Clean up
      fs.unlinkSync(tempPath);

      // Construct the icon path for --icon flags
      const iconRef = '/-/media/' + itemPath
        .replace('/sitecore/media library/', '')
        .replace(/ /g, '-');

      console.log(chalk.green(`Uploaded icon: ${icon.filename} → ${itemPath}`));
      console.log(chalk.cyan(`Icon path for --icon: ${iconRef}`));
    } catch (error) {
      console.error(chalk.red('Error:'), (error as Error).message);
      process.exit(1);
    }
  });

// ─── Rendering Commands (high-level composites) ────────────────────

program
  .command('rendering:datasource')
  .description('Create a datasource template with sections, fields, and base template matching')
  .argument('<renderingGroup>', 'Rendering group name (e.g. "VXA Body Content")')
  .argument('<datasourceName>', 'Datasource template name (e.g. "VXA Summary")')
  .option('--cm <url>', 'CM host URL', 'https://xmcloudcm.localhost')
  .option('--api-key <key>', 'API key for local auth')
  .option('--token <token>', 'Bearer access token')
  .option('--database <db>', 'Target database', 'master')
  .option('--path <path>', 'Datasource templates path', '/sitecore/templates/Feature/Velir Experience Accelerator')
  .option('--icon <icon>', 'Icon path')
  .option('--managed-item-id <id>', 'Managed item template ID for insert options')
  .option('--fields <json>', 'Field definitions as JSON array')
  .action(async (renderingGroup: string, datasourceName: string, options: {
    cm: string; apiKey?: string; token?: string; database: string;
    path: string; icon?: string; managedItemId?: string; fields?: string;
  }) => {
    try {
      const client = createAuthoringClient({
        cmUrl: options.cm,
        apiKey: options.apiKey,
        accessToken: options.token,
      });

      const fields = options.fields ? JSON.parse(options.fields) : [];
      const result = await createDatasourceTemplate(
        client,
        renderingGroup,
        datasourceName,
        options.path,
        fields,
        options.icon || '',
        options.managedItemId,
        options.database
      );

      console.log(chalk.green(`Created datasource template: ${result.templateItem.path}`));
      console.log(chalk.gray(`  ID: ${result.templateItem.itemId}`));
    } catch (error) {
      console.error(chalk.red('Error:'), (error as Error).message);
      process.exit(1);
    }
  });

program
  .command('rendering:branch')
  .description('Create a branch template for a datasource with managed items')
  .argument('<branchPath>', 'Branch templates path')
  .argument('<datasourcePath>', 'Path to the existing datasource template item')
  .option('--cm <url>', 'CM host URL', 'https://xmcloudcm.localhost')
  .option('--api-key <key>', 'API key for local auth')
  .option('--token <token>', 'Bearer access token')
  .option('--database <db>', 'Target database', 'master')
  .option('--managed-items <count>', 'Number of managed items to create', '3')
  .option('--managed-item-id <id>', 'Managed item template GUID')
  .option('--icon <icon>', 'Icon path')
  .action(async (branchPath: string, datasourcePath: string, options: {
    cm: string; apiKey?: string; token?: string; database: string;
    managedItems: string; managedItemId?: string; icon?: string;
  }) => {
    try {
      const client = createAuthoringClient({
        cmUrl: options.cm,
        apiKey: options.apiKey,
        accessToken: options.token,
      });

      if (!options.managedItemId) {
        console.error(chalk.red('Error: --managed-item-id is required'));
        process.exit(1);
      }

      const datasourceItem = await getItemByPath(client, datasourcePath, options.database);
      if (!datasourceItem) {
        console.error(chalk.red(`Datasource template not found: ${datasourcePath}`));
        process.exit(1);
      }

      const result = await createDatasourceBranchTemplate(
        client,
        branchPath,
        datasourceItem,
        parseInt(options.managedItems, 10),
        options.managedItemId,
        options.icon || '',
        options.database
      );

      console.log(chalk.green(`Created branch template: ${result.branchItem.path}`));
      console.log(chalk.gray(`  ID: ${result.branchItem.itemId}`));
    } catch (error) {
      console.error(chalk.red('Error:'), (error as Error).message);
      process.exit(1);
    }
  });

program
  .command('rendering:folder')
  .description('Create a datasource folder template with insert options')
  .argument('<renderingGroup>', 'Rendering group name')
  .argument('<folderName>', 'Folder template name')
  .option('--cm <url>', 'CM host URL', 'https://xmcloudcm.localhost')
  .option('--api-key <key>', 'API key for local auth')
  .option('--token <token>', 'Bearer access token')
  .option('--database <db>', 'Target database', 'master')
  .option('--path <path>', 'Templates path', '/sitecore/templates/Feature/Velir Experience Accelerator')
  .option('--datasource-template-id <id>', 'Datasource template ID for insert options')
  .action(async (renderingGroup: string, folderName: string, options: {
    cm: string; apiKey?: string; token?: string; database: string;
    path: string; datasourceTemplateId?: string;
  }) => {
    try {
      const client = createAuthoringClient({
        cmUrl: options.cm,
        apiKey: options.apiKey,
        accessToken: options.token,
      });

      const result = await createDatasourceFolderTemplateOp(
        client,
        renderingGroup,
        folderName,
        options.path,
        options.datasourceTemplateId || '',
        options.database
      );

      console.log(chalk.green(`Created folder template: ${result.path}`));
      console.log(chalk.gray(`  ID: ${result.itemId}`));
    } catch (error) {
      console.error(chalk.red('Error:'), (error as Error).message);
      process.exit(1);
    }
  });

program
  .command('rendering:parameters')
  .description('Create a rendering parameters template with base template matching')
  .argument('<renderingGroup>', 'Rendering group name')
  .argument('<parametersName>', 'Parameters template name')
  .option('--cm <url>', 'CM host URL', 'https://xmcloudcm.localhost')
  .option('--api-key <key>', 'API key for local auth')
  .option('--token <token>', 'Bearer access token')
  .option('--database <db>', 'Target database', 'master')
  .option('--path <path>', 'Templates path', '/sitecore/templates/Feature/Velir Experience Accelerator')
  .option('--has-variant', 'Include SXA base rendering variant in base templates')
  .option('--fields <json>', 'Field definitions as JSON array')
  .action(async (renderingGroup: string, parametersName: string, options: {
    cm: string; apiKey?: string; token?: string; database: string;
    path: string; hasVariant?: boolean; fields?: string;
  }) => {
    try {
      const client = createAuthoringClient({
        cmUrl: options.cm,
        apiKey: options.apiKey,
        accessToken: options.token,
      });

      const fields = options.fields ? JSON.parse(options.fields) : [];
      const result = await createRenderingParametersTemplate(
        client,
        renderingGroup,
        parametersName,
        options.path,
        fields,
        !!options.hasVariant,
        options.database
      );

      console.log(chalk.green(`Created parameters template: ${result.path}`));
      console.log(chalk.gray(`  ID: ${result.itemId}`));
    } catch (error) {
      console.error(chalk.red('Error:'), (error as Error).message);
      process.exit(1);
    }
  });

program
  .command('rendering:variant')
  .description('Create a rendering variant branch template')
  .argument('<renderingGroup>', 'Rendering group name')
  .argument('<renderingName>', 'Rendering name')
  .option('--cm <url>', 'CM host URL', 'https://xmcloudcm.localhost')
  .option('--api-key <key>', 'API key for local auth')
  .option('--token <token>', 'Bearer access token')
  .option('--database <db>', 'Target database', 'master')
  .option('--branch-path <path>', 'Branch templates path', '/sitecore/templates/Branches/Feature/Velir Experience Accelerator')
  .option('--variants <names...>', 'Named variant names (in addition to Default)')
  .action(async (renderingGroup: string, renderingName: string, options: {
    cm: string; apiKey?: string; token?: string; database: string;
    branchPath: string; variants?: string[];
  }) => {
    try {
      const client = createAuthoringClient({
        cmUrl: options.cm,
        apiKey: options.apiKey,
        accessToken: options.token,
      });

      const result = await createRenderingVariant(
        client,
        renderingGroup,
        renderingName,
        options.branchPath,
        options.variants || [],
        options.database
      );

      console.log(chalk.green(`Created variant branch: ${result.path}`));
      console.log(chalk.gray(`  ID: ${result.itemId}`));
    } catch (error) {
      console.error(chalk.red('Error:'), (error as Error).message);
      process.exit(1);
    }
  });

program
  .command('rendering:site-setup')
  .description('Create headless site setup items for datasource folders and variants')
  .argument('<renderingGroup>', 'Rendering group name')
  .argument('<renderingName>', 'Rendering name')
  .option('--cm <url>', 'CM host URL', 'https://xmcloudcm.localhost')
  .option('--api-key <key>', 'API key for local auth')
  .option('--token <token>', 'Bearer access token')
  .option('--database <db>', 'Target database', 'master')
  .option('--datasource-folder-id <id>', 'Datasource folder template ID')
  .option('--rendering-variant-id <id>', 'Rendering variant branch ID')
  .action(async (renderingGroup: string, renderingName: string, options: {
    cm: string; apiKey?: string; token?: string; database: string;
    datasourceFolderId?: string; renderingVariantId?: string;
  }) => {
    try {
      const client = createAuthoringClient({
        cmUrl: options.cm,
        apiKey: options.apiKey,
        accessToken: options.token,
      });

      await createSiteSetupItems(
        client,
        renderingGroup,
        renderingName,
        options.datasourceFolderId || '',
        options.renderingVariantId || '',
        options.database
      );

      console.log(chalk.green(`Site setup items created for ${renderingName}`));
    } catch (error) {
      console.error(chalk.red('Error:'), (error as Error).message);
      process.exit(1);
    }
  });

program
  .command('rendering:create')
  .description('Create a rendering definition with all field configurations')
  .argument('<renderingGroup>', 'Rendering group name')
  .argument('<renderingName>', 'Rendering name')
  .option('--cm <url>', 'CM host URL', 'https://xmcloudcm.localhost')
  .option('--api-key <key>', 'API key for local auth')
  .option('--token <token>', 'Bearer access token')
  .option('--database <db>', 'Target database', 'master')
  .option('--rendering-path <path>', 'Renderings path', '/sitecore/layout/Renderings/Feature/Velir Experience Accelerator')
  .option('--icon <icon>', 'Icon path')
  .option('--parameters-template-id <id>', 'Parameters template ID')
  .option('--datasource-location <loc>', 'Datasource location query')
  .option('--datasource-template-id <id>', 'Datasource template ID or Path')
  .option('--graphql-query <query>', 'Component GraphQL query')
  .option('--resolver <name>', 'Rendering contents resolver name')
  .option('--other-properties <json>', 'Other properties as JSON array of {key, value}')
  .action(async (renderingGroup: string, renderingName: string, options: {
    cm: string; apiKey?: string; token?: string; database: string;
    renderingPath: string; icon?: string; parametersTemplateId?: string;
    datasourceLocation?: string; datasourceTemplateId?: string;
    graphqlQuery?: string; resolver?: string; otherProperties?: string;
  }) => {
    try {
      const client = createAuthoringClient({
        cmUrl: options.cm,
        apiKey: options.apiKey,
        accessToken: options.token,
      });

      const otherProperties = options.otherProperties ? JSON.parse(options.otherProperties) : [];
      const result = await createRendering(
        client,
        renderingGroup,
        renderingName,
        options.renderingPath,
        otherProperties,
        options.parametersTemplateId || '',
        options.datasourceLocation || '',
        options.datasourceTemplateId || '',
        options.graphqlQuery || '',
        options.resolver || '',
        options.icon || '',
        options.database
      );

      console.log(chalk.green(`Created rendering: ${result.path}`));
      console.log(chalk.gray(`  ID: ${result.itemId}`));
    } catch (error) {
      console.error(chalk.red('Error:'), (error as Error).message);
      process.exit(1);
    }
  });

program
  .command('rendering:placeholder')
  .description('Add a rendering to placeholder settings (allowed controls)')
  .argument('<renderingId>', 'Rendering item ID')
  .option('--cm <url>', 'CM host URL', 'https://xmcloudcm.localhost')
  .option('--api-key <key>', 'API key for local auth')
  .option('--token <token>', 'Bearer access token')
  .option('--database <db>', 'Target database', 'master')
  .option('--containers <names...>', 'Container names to add the rendering to')
  .option('--pages <names...>', 'Page names to scope the update')
  .option('--placeholder-paths <paths...>', 'Placeholder settings paths to search')
  .action(async (renderingId: string, options: {
    cm: string; apiKey?: string; token?: string; database: string;
    containers?: string[]; pages?: string[]; placeholderPaths?: string[];
  }) => {
    try {
      const client = createAuthoringClient({
        cmUrl: options.cm,
        apiKey: options.apiKey,
        accessToken: options.token,
      });

      const defaultPlaceholderPaths = ['/sitecore/layout/Placeholder Settings/Project/Velir Experience Accelerator/VXA Pages'];
      const count = await addRenderingToPlaceholderSettings(
        client,
        options.containers || [],
        options.placeholderPaths || defaultPlaceholderPaths,
        options.pages || [],
        renderingId,
        options.database
      );

      console.log(chalk.green(`Updated ${count} placeholder setting(s)`));
    } catch (error) {
      console.error(chalk.red('Error:'), (error as Error).message);
      process.exit(1);
    }
  });

program
  .command('rendering:dictionary')
  .description('Create dictionary entries for a rendering')
  .argument('<renderingGroup>', 'Rendering group name')
  .argument('<renderingName>', 'Rendering name')
  .option('--cm <url>', 'CM host URL', 'https://xmcloudcm.localhost')
  .option('--api-key <key>', 'API key for local auth')
  .option('--token <token>', 'Bearer access token')
  .option('--database <db>', 'Target database', 'master')
  .option('--dictionary-path <path>', 'Dictionary path')
  .option('--entries <json>', 'Dictionary entries as JSON array of {name, key, phrase}')
  .action(async (renderingGroup: string, renderingName: string, options: {
    cm: string; apiKey?: string; token?: string; database: string;
    dictionaryPath?: string; entries?: string;
  }) => {
    try {
      const client = createAuthoringClient({
        cmUrl: options.cm,
        apiKey: options.apiKey,
        accessToken: options.token,
      });

      const defaultDictionaryPath = '/sitecore/templates/Branches/Feature/Velir Experience Accelerator/VXA Site/Site Dictionary/Velir Experience Accelerator/Feature';
      const entries = options.entries ? JSON.parse(options.entries) : [];
      await createDictionaryEntries(
        client,
        renderingGroup,
        renderingName,
        options.dictionaryPath || defaultDictionaryPath,
        entries,
        options.database
      );

      console.log(chalk.green(`Created ${entries.length} dictionary entries for ${renderingName}`));
    } catch (error) {
      console.error(chalk.red('Error:'), (error as Error).message);
      process.exit(1);
    }
  });

// ─── Content Population Commands ─────────────────────────────────

program
  .command('content:create-page')
  .description('Create a content page under a given parent path')
  .argument('<parentPath>', 'Full Sitecore path of the parent (e.g. /sitecore/content/MySite/Home/Tests)')
  .argument('<pageName>', 'Name for the page item')
  .requiredOption('--template <nameOrId>', 'Page template name or GUID')
  .option('--cm <url>', 'CM host URL', 'https://xmcloudcm.localhost')
  .option('--api-key <key>', 'API key for local auth')
  .option('--token <token>', 'Bearer access token')
  .option('--database <db>', 'Target database', 'master')
  .option('--field <pairs...>', 'Field values as name=value pairs')
  .action(async (parentPath: string, pageName: string, options: {
    template: string; cm: string; apiKey?: string; token?: string;
    database: string; field?: string[];
  }) => {
    try {
      const client = createAuthoringClient({
        cmUrl: options.cm,
        apiKey: options.apiKey,
        accessToken: options.token,
      });

      const fields: ContentFieldValue[] = (options.field || []).map(pair => {
        const eqIndex = pair.indexOf('=');
        if (eqIndex === -1) throw new Error(`Invalid field format "${pair}". Expected name=value`);
        return { name: pair.substring(0, eqIndex), value: pair.substring(eqIndex + 1) };
      });

      // Determine if template is a GUID or a name
      const isGuid = options.template.startsWith('{') || /^[0-9a-f]{32}$/i.test(options.template);

      const definition: ContentPageDefinition = {
        name: pageName,
        pageTemplateId: isGuid ? options.template : undefined,
        pageTemplateName: isGuid ? undefined : options.template,
        fields: fields.length > 0 ? fields : undefined,
      };

      const result = await createContentPage(client, parentPath, definition, options.database);
      console.log(chalk.green(`Page created: ${result.pageItem.path}`));
      console.log(chalk.gray(`  ID: ${result.pageItem.itemId}`));
    } catch (error) {
      console.error(chalk.red('Error:'), (error as Error).message);
      process.exit(1);
    }
  });

program
  .command('content:test-page')
  .description('Create a test page for a ticket under the /Tests folder')
  .argument('<siteContentPath>', 'Site content root path (e.g. /sitecore/content/MySite/Home)')
  .argument('<ticketKey>', 'Jira ticket key (e.g. DRXMC-221)')
  .requiredOption('--template <nameOrId>', 'Page template name or GUID')
  .option('--cm <url>', 'CM host URL', 'https://xmcloudcm.localhost')
  .option('--api-key <key>', 'API key for local auth')
  .option('--token <token>', 'Bearer access token')
  .option('--database <db>', 'Target database', 'master')
  .option('--field <pairs...>', 'Field values as name=value pairs')
  .action(async (siteContentPath: string, ticketKey: string, options: {
    template: string; cm: string; apiKey?: string; token?: string;
    database: string; field?: string[];
  }) => {
    try {
      const client = createAuthoringClient({
        cmUrl: options.cm,
        apiKey: options.apiKey,
        accessToken: options.token,
      });

      const fields: ContentFieldValue[] = (options.field || []).map(pair => {
        const eqIndex = pair.indexOf('=');
        if (eqIndex === -1) throw new Error(`Invalid field format "${pair}". Expected name=value`);
        return { name: pair.substring(0, eqIndex), value: pair.substring(eqIndex + 1) };
      });

      const isGuid = options.template.startsWith('{') || /^[0-9a-f]{32}$/i.test(options.template);

      const definition: ContentPageDefinition = {
        name: ticketKey,
        pageTemplateId: isGuid ? options.template : undefined,
        pageTemplateName: isGuid ? undefined : options.template,
        fields: fields.length > 0 ? fields : undefined,
      };

      const result = await createTestPage(client, siteContentPath, ticketKey, definition, options.database);
      console.log(chalk.green(`Test page created: ${result.pageItem.path}`));
      console.log(chalk.gray(`  ID: ${result.pageItem.itemId}`));
    } catch (error) {
      console.error(chalk.red('Error:'), (error as Error).message);
      process.exit(1);
    }
  });

program
  .command('content:lookup-rendering')
  .description('Look up a rendering from serialized files by name or component name')
  .argument('<name>', 'Rendering display name, item name, or componentName')
  .option('--by <field>', 'Lookup field: "name" or "component"', 'name')
  .action(async (name: string, options: { by: string }) => {
    try {
      const result = options.by === 'component'
        ? lookupRenderingByComponentName(name)
        : lookupRenderingByName(name);

      if (!result) {
        console.log(chalk.yellow(`Rendering not found: ${name}`));
        process.exit(1);
      }

      console.log(chalk.green(`\nRendering: ${result.name}`));
      console.log(chalk.gray(`  ID:                ${result.renderingId}`));
      console.log(chalk.gray(`  Component Name:    ${result.componentName || '(none)'}`));
      console.log(chalk.gray(`  Datasource Tmpl:   ${result.datasourceTemplatePath || '(none)'}`));
      console.log(chalk.gray(`  Parameters Tmpl:   ${result.parametersTemplateId || '(none)'}`));
    } catch (error) {
      console.error(chalk.red('Error:'), (error as Error).message);
      process.exit(1);
    }
  });

program
  .command('content:lookup-template')
  .description('Look up a page or datasource template from serialized files by name')
  .argument('<name>', 'Template name')
  .option('--type <type>', 'Template type: "page" or "datasource"', 'page')
  .option('--client-folder <folder>', 'Client-specific template folder name')
  .action(async (name: string, options: { type: string; clientFolder?: string }) => {
    try {
      const result = options.type === 'datasource'
        ? lookupDatasourceTemplateByName(name)
        : lookupPageTemplate(name, undefined, options.clientFolder);

      if (!result) {
        console.log(chalk.yellow(`Template not found: ${name}`));
        process.exit(1);
      }

      console.log(chalk.green(`\nTemplate: ${result.name}`));
      console.log(chalk.gray(`  ID:   ${result.templateId}`));
      console.log(chalk.gray(`  Path: ${result.path}`));
    } catch (error) {
      console.error(chalk.red('Error:'), (error as Error).message);
      process.exit(1);
    }
  });
}
