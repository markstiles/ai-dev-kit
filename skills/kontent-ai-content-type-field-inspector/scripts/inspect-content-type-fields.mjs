import './load-env.mjs';

import { createRequire } from 'module';
import { existsSync } from 'fs';
import { dirname, join, resolve } from 'path';

const contentTypeId = process.argv[2];

if (!contentTypeId) {
  console.error('Usage: node inspect-content-type-fields.mjs <contentTypeId>');
  process.exit(1);
}

if (!process.env.KONTENT_ENVIRONMENT_ID || !process.env.KONTENT_API_KEY) {
  console.error('ERROR: KONTENT_ENVIRONMENT_ID and KONTENT_API_KEY must be set in .vscode/.env');
  process.exit(1);
}

function findPackageRoot(startDir = process.cwd()) {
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

const workspaceRequire = createRequire(join(findPackageRoot(process.cwd()), 'package.json'));
const { createManagementClient } = workspaceRequire('@kontent-ai/management-sdk');

const client = createManagementClient({
  environmentId: process.env.KONTENT_ENVIRONMENT_ID,
  apiKey: process.env.KONTENT_API_KEY
});

const response = await client.viewContentType().byTypeId(contentTypeId).toPromise();

console.log(`Content type: ${response.data.name} (${response.data.id})`);
for (const element of response.data.elements) {
  const name = element.name ?? element.type;
  const codename = element.codename ?? '(none)';
  console.log(
    `  [${String(element.type ?? '').padEnd(18)}] ` +
    `${String(name ?? '').padEnd(42)} ` +
    `codename: ${codename.padEnd(32)} ` +
    `id: ${element.id}`
  );
}