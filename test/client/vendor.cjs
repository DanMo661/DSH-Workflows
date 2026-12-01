'use strict';
// Test-only dependencies for the browser-half suites (React 18 = the major DSH hands to plugins, and jsdom).
// They live under test/vendor/ (gitignored, never shipped) exactly like dsh-status-capsules does. Nothing is
// present on a fresh clone, so the first `node test/run.cjs` installs them with the npm CLI that ships next to
// the current node executable. Run this file directly to pre-install: node test/client/vendor.cjs
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const VENDOR = path.join(__dirname, '..', 'vendor');
const PACKAGES = ['react@18.3.1', 'react-dom@18.3.1', 'jsdom@22.1.0'];
const MARKERS = ['react', 'react-dom', 'jsdom'].map((name) => path.join(VENDOR, 'node_modules', name, 'package.json'));

function installed() {
  return MARKERS.every((marker) => fs.existsSync(marker));
}

function npmCli() {
  const candidates = [
    path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.mjs'),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate));
}

/** Install the pinned test-only packages into test/vendor. Returns a list of problems (empty = ok). */
function install() {
  const cli = npmCli();
  if (!cli) return ['npm CLI not found next to ' + process.execPath + ' (looked for node_modules/npm/bin/npm-cli.js)'];
  fs.mkdirSync(VENDOR, { recursive: true });
  const registries = [process.env.DSH_WF_NPM_REGISTRY, 'https://registry.npmmirror.com', 'https://registry.npmjs.org']
    .filter((value, index, list) => value && list.indexOf(value) === index);
  const problems = [];
  for (const registry of registries) {
    const args = [cli, 'install', '--prefix', VENDOR, '--no-audit', '--no-fund', '--no-package-lock',
      '--ignore-scripts', '--no-save', '--registry', registry, ...PACKAGES];
    const run = spawnSync(process.execPath, args, { encoding: 'utf8', cwd: VENDOR, timeout: 240000 });
    if (run.status === 0 && installed()) return [];
    problems.push('npm install via ' + registry + ' failed (exit ' + run.status + '): '
      + ((run.stderr || run.stdout || '').split(/\r?\n/).filter(Boolean).slice(-3).join(' | ')));
  }
  return problems;
}

/** Synchronous: make the vendor packages available or throw one actionable error. */
function ensure() {
  if (installed()) return;
  const problems = install();
  if (problems.length) {
    throw new Error('test/vendor is incomplete. Run: node test/client/vendor.cjs\n  ' + problems.join('\n  '));
  }
}

module.exports = { VENDOR, PACKAGES, installed, ensure };

if (require.main === module) {
  if (installed()) {
    console.log('test/vendor already installed: ' + PACKAGES.join(', '));
  } else {
    const problems = install();
    if (problems.length) {
      console.error(problems.join('\n'));
      process.exit(1);
    }
    console.log('test/vendor installed: ' + PACKAGES.join(', '));
  }
}
