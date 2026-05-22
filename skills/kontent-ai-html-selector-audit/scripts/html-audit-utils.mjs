import { createRequire } from 'module';
import { existsSync, readFileSync, readdirSync, statSync } from 'fs';
import { dirname, join, relative, resolve } from 'path';

export function findPackageRoot(startDir = process.cwd()) {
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
export const cheerio = workspaceRequire('cheerio');

export function requireExistingPath(pathValue, label) {
  if (!pathValue) {
    console.error(`Usage error: missing ${label}.`);
    process.exit(1);
  }

  const resolved = resolve(pathValue);
  if (!existsSync(resolved)) {
    console.error(`Error: ${label} does not exist: ${resolved}`);
    process.exit(1);
  }

  return resolved;
}

export function getAllHtmlFiles(dirPath, results = []) {
  for (const file of readdirSync(dirPath)) {
    const fullPath = join(dirPath, file);
    if (statSync(fullPath).isDirectory()) {
      getAllHtmlFiles(fullPath, results);
    } else if (file.endsWith('.html')) {
      results.push(fullPath);
    }
  }

  return results;
}

export function loadHtml(filePath) {
  return cheerio.load(readFileSync(filePath, 'utf8'));
}

export function getRelativeLabel(baseDir, filePath) {
  return relative(baseDir, filePath).replace(/\\/g, '/');
}