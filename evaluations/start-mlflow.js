#!/usr/bin/env node
const { execFileSync, spawn } = require('child_process');
const { existsSync } = require('fs');
const { join } = require('path');

const scriptDir = __dirname;
const venvDir = join(scriptDir, '.env');
const requirements = join(scriptDir, 'requirements.txt');
const isWin = process.platform === 'win32';
const bin = isWin ? join(venvDir, 'Scripts') : join(venvDir, 'bin');
const pip = join(bin, isWin ? 'pip.exe' : 'pip');
const mlflow = join(bin, isWin ? 'mlflow.exe' : 'mlflow');
const python = isWin ? 'python' : 'python3';

// Create venv if it doesn't exist
if (!existsSync(bin)) {
  console.log(`Creating virtual environment at ${venvDir}...`);
  execFileSync(python, ['-m', 'venv', venvDir], { stdio: 'inherit' });
}

// Install/upgrade dependencies
console.log('Installing dependencies...');
execFileSync(pip, ['install', '--quiet', '--upgrade', 'pip'], { stdio: 'inherit' });
execFileSync(pip, ['install', '--quiet', '-r', requirements], { stdio: 'inherit' });

// Start MLflow server
console.log('Starting MLflow server...');
const child = spawn(mlflow, [
  'server',
  '--backend-store-uri', `sqlite:///${join(scriptDir, 'mlflow.db')}`,
  '--default-artifact-root', join(scriptDir, 'mlruns'),
  '--host', '127.0.0.1',
], { stdio: 'inherit' });

child.on('exit', (code) => process.exit(code ?? 1));
