#!/usr/bin/env node
// Run from compiled dist if available; fall back to tsx for development (no build needed).
const path = require('path');
const fs = require('fs');

const dist = path.join(__dirname, '..', 'dist', 'index.js');

if (fs.existsSync(dist)) {
  require(dist).cli(process.argv);
} else {
  const { spawnSync } = require('child_process');
  const src = path.join(__dirname, '..', 'src', 'index.ts');
  const result = spawnSync(
    process.execPath,
    ['--import', 'tsx', src, ...process.argv.slice(2)],
    { stdio: 'inherit', env: process.env }
  );
  process.exit(result.status ?? 1);
}
