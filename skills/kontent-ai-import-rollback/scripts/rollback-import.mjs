#!/usr/bin/env node

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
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

let dotenvConfig;
function loadDependencies(searchDir) {
  const packageRoot = findPackageRoot(searchDir);
  const workspaceRequire = createRequire(join(packageRoot, 'package.json'));

  try {
    ({ config: dotenvConfig } = workspaceRequire('dotenv'));
  } catch {
    console.error('Missing dependency: run `npm install` in the workspace root.');
    process.exit(1);
  }
}

function printUsage() {
  console.error([
    'Usage: node rollback-import.mjs --log <changeLogPath> [options]',
    '',
    'Required options:',
    '  --log <path>                Path to an executed import change log',
    '',
    'Optional:',
    '  --output-dir <dir>          Directory for rollback plan/summary artifacts',
    '  --execute                   Apply the rollback actions live',
    '  --allow-delete              Required with --execute',
    '',
    'Notes:',
    '  - Default mode is rollback planning only.',
    '  - Live rollback requires KONTENT_API_KEY and KONTENT_ENVIRONMENT_ID.',
  ].join('\n'));
}

function parseArgs(argv) {
  const options = {
    execute: false,
    allowDelete: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    switch (arg) {
      case '--log':
        options.logPath = argv[++index];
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
        throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return options;
}

function assertOptions(options) {
  if (options.help) {
    printUsage();
    process.exit(0);
  }

  if (!options.logPath) {
    throw new Error('Missing required option: --log');
  }

  if (options.execute && !options.allowDelete) {
    throw new Error('Live rollback requires --allow-delete.');
  }
}

function discoverSiteDir(startPath) {
  let currentDir = dirname(resolve(startPath));

  while (true) {
    if (existsSync(join(currentDir, 'export-definition.json'))) {
      return currentDir;
    }

    const parentDir = dirname(currentDir);
    if (parentDir === currentDir) {
      return null;
    }

    currentDir = parentDir;
  }
}

function loadCredentials(siteDir) {
  if (siteDir) {
    const envPath = join(siteDir, '.env');
    if (existsSync(envPath)) {
      dotenvConfig({ path: envPath, override: false });
    }
  }

  const environmentId = process.env.KONTENT_ENVIRONMENT_ID;
  const apiKey = process.env.KONTENT_API_KEY;
  return environmentId && apiKey ? { environmentId, apiKey } : null;
}

function writeJson(outputDir, fileName, data) {
  if (!existsSync(outputDir)) mkdirSync(outputDir, { recursive: true });
  const outPath = join(outputDir, fileName);
  writeFileSync(outPath, JSON.stringify(data, null, 2), 'utf8');
  return outPath;
}

function normalizeOperation(fileEntry, operation, fallbackIndex) {
  return {
    id: operation.id || `${fileEntry.pageNodeId || 'unknown'}:${fallbackIndex}`,
    type: operation.type,
    target: operation.target || {},
    source: operation.source || {
      htmlFile: fileEntry.htmlFile,
      urlPath: fileEntry.urlPath,
    },
    rollbackAction: operation.rollbackAction || null,
    appliedAt: operation.appliedAt || null,
  };
}

function buildRollbackPlan(changeLog) {
  const supported = [];
  const blocked = [];

  const fileEntries = Array.isArray(changeLog.files) ? [...changeLog.files].reverse() : [];
  for (const fileEntry of fileEntries) {
    const appliedOperations = Array.isArray(fileEntry.appliedOperations)
      ? [...fileEntry.appliedOperations].reverse()
      : [];

    for (let index = 0; index < appliedOperations.length; index += 1) {
      const operation = normalizeOperation(fileEntry, appliedOperations[index], index + 1);
      const rollbackAction = operation.rollbackAction;

      if (!rollbackAction) {
        blocked.push({ ...operation, reason: 'No rollback action was recorded for this applied operation.' });
        continue;
      }

      if (
        rollbackAction.type === 'restore-variant-elements' ||
        rollbackAction.type === 'delete-item' ||
        rollbackAction.type === 'delete-variant'
      ) {
        supported.push({
          id: `${operation.id}:rollback`,
          type: rollbackAction.type,
          target: rollbackAction.target || operation.target,
          source: operation.source,
          elements: rollbackAction.elements || [],
          createdItemId: rollbackAction.itemId || rollbackAction.target?.itemId || null,
          createdLanguageId: rollbackAction.languageId || rollbackAction.target?.languageId || null,
          derivedFromOperationId: operation.id,
        });
        continue;
      }

      blocked.push({ ...operation, reason: `Unsupported rollback action: ${rollbackAction.type}` });
    }
  }

  return { supported, blocked };
}

async function executeRollbackStep(step, credentials) {
  const baseUrl = `https://manage.kontent.ai/v2/projects/${credentials.environmentId}`;
  const headers = {
    Authorization: `Bearer ${credentials.apiKey}`,
    'Content-Type': 'application/json',
  };

  if (step.type === 'restore-variant-elements') {
    const response = await fetch(
      `${baseUrl}/items/${step.target.itemId}/variants/${step.target.languageId}`,
      {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          elements: step.elements.map((element) => ({
            element: { id: element.elementId },
            value: element.value,
          })),
        }),
      }
    );

    if (!response.ok) {
      return {
        executed: false,
        status: 'failed',
        message: `Restore failed with ${response.status}: ${await response.text()}`,
      };
    }

    return {
      executed: true,
      status: 'restored',
      message: `Restored ${step.elements.length} element(s) on ${step.target.itemId}/${step.target.languageId}.`,
    };
  }

  if (step.type === 'delete-item') {
    const response = await fetch(`${baseUrl}/items/${step.createdItemId}`, {
      method: 'DELETE',
      headers,
    });

    if (!response.ok) {
      return {
        executed: false,
        status: 'failed',
        message: `Delete item failed with ${response.status}: ${await response.text()}`,
      };
    }

    return {
      executed: true,
      status: 'deleted-item',
      message: `Deleted item ${step.createdItemId}.`,
    };
  }

  if (step.type === 'delete-variant') {
    const response = await fetch(
      `${baseUrl}/items/${step.target.itemId}/variants/${step.target.languageId}`,
      {
        method: 'DELETE',
        headers,
      }
    );

    if (!response.ok) {
      return {
        executed: false,
        status: 'failed',
        message: `Delete variant failed with ${response.status}: ${await response.text()}`,
      };
    }

    return {
      executed: true,
      status: 'deleted-variant',
      message: `Deleted variant ${step.target.itemId}/${step.target.languageId}.`,
    };
  }

  return {
    executed: false,
    status: 'blocked',
    message: `Unsupported rollback step type: ${step.type}`,
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  assertOptions(options);

  const logPath = resolve(options.logPath);
  const siteDir = discoverSiteDir(logPath);
  loadDependencies(siteDir || dirname(logPath));
  const changeLog = JSON.parse(readFileSync(logPath, 'utf8'));
  const rollbackPlan = buildRollbackPlan(changeLog);
  const outputDir = resolve(options.outputDir || dirname(logPath));
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');

  const planArtifact = {
    schemaVersion: '1.0',
    kind: 'kontent-ai-import-rollback-plan',
    generatedAt: new Date().toISOString(),
    inputLog: logPath,
    mode: options.execute ? 'execute' : 'plan',
    supportedSteps: rollbackPlan.supported,
    blockedSteps: rollbackPlan.blocked,
  };
  const planPath = writeJson(outputDir, `rollback-plan-${timestamp}.json`, planArtifact);

  let credentials = null;
  if (options.execute) {
    credentials = loadCredentials(siteDir);
    if (!credentials) {
      throw new Error('Live rollback requires KONTENT_API_KEY and KONTENT_ENVIRONMENT_ID.');
    }
  }

  const stepResults = [];
  for (const step of rollbackPlan.supported) {
    const result = options.execute
      ? await executeRollbackStep(step, credentials)
      : { executed: false, status: 'planned', message: 'Rollback planned only.' };

    stepResults.push({
      stepId: step.id,
      type: step.type,
      target: step.target,
      source: step.source,
      result,
    });
  }

  const summary = {
    schemaVersion: '1.0',
    kind: 'kontent-ai-import-rollback-summary',
    generatedAt: new Date().toISOString(),
    inputLog: logPath,
    planPath,
    mode: options.execute ? 'execute' : 'plan',
    totals: {
      supported: rollbackPlan.supported.length,
      blocked: rollbackPlan.blocked.length,
      executed: stepResults.filter((entry) => entry.result.executed).length,
      failed: stepResults.filter((entry) => entry.result.status === 'failed').length,
    },
    blockedSteps: rollbackPlan.blocked,
    stepResults,
  };
  const summaryPath = writeJson(outputDir, `rollback-summary-${timestamp}.json`, summary);

  console.log(`📄 Rollback plan: ${planPath}`);
  console.log(`📄 Rollback summary: ${summaryPath}`);
  console.log(`   supported=${summary.totals.supported} blocked=${summary.totals.blocked} executed=${summary.totals.executed}`);
}

main().catch((error) => {
  printUsage();
  console.error(`\nERROR: ${error.message}`);
  process.exit(1);
});