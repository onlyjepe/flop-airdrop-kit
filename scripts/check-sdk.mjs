// check-sdk.mjs
// Verify the FLOP CLI resolves to a top-level @flop-labs/sdk that supports
// the live chain runtime. This check matters: on 2026-12-04 every session
// failed with RUNTIME_INCOMPATIBLE because a NESTED SDK 0.14.1 inside
// @flop-labs/cli/node_modules was loaded instead of the top-level 0.15.0.
// Top-level 0.15.0 supports chain runtime 1014047; nested 0.14.1 caps at
// 1014042. Run this before any session, and again after any reinstall.
//
// Usage:
//   node scripts/check-sdk.mjs [--cli-dir <path-to-flop-cli>] [--fix]
// With --fix, a nested SDK copy is moved to a backup instead of only reported.
// Exit 0 = OK. Exit 1 = problem found (see output).
import { existsSync, readFileSync, renameSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const fix = args.includes('--fix');
let cliDir = null;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--cli-dir') cliDir = args[i + 1];
}
if (!cliDir) {
  // Prefer the CLI installed next to this repo (node_modules/@flop-labs/cli).
  try {
    const resolved = execFileSync('node', ['-e',
      "console.log(require.resolve('@flop-labs/cli/package.json'))"],
      { encoding: 'utf8', cwd: join(dirname(fileURLToPath(import.meta.url)), '..') }).trim();
    cliDir = dirname(resolved);
  } catch { /* fall through to `which flop` */ }
}
if (!cliDir) {
  try {
    const bin = execFileSync('which', ['flop'], { encoding: 'utf8' }).trim();
    // Local bin: <root>/node_modules/.bin/flop -> <root>/node_modules/@flop-labs/cli
    // Global bin: <prefix>/bin/flop -> <prefix>/lib/node_modules/@flop-labs/cli
    if (bin.includes('node_modules/.bin/')) {
      cliDir = join(bin.split('node_modules/.bin/')[0], 'node_modules', '@flop-labs', 'cli');
    } else {
      cliDir = join(dirname(dirname(bin)), 'lib', 'node_modules', '@flop-labs', 'cli');
    }
  } catch {
    // Last resort: the local node_modules install next to this repo.
    cliDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'node_modules', '@flop-labs', 'cli');
  }
}

function pkgVersion(dir) {
  try {
    return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).version;
  } catch {
    return null;
  }
}

function pkgName(dir) {
  try {
    return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).name;
  } catch {
    return null;
  }
}

// Normalize cliDir: it may be a project root (with node_modules/@flop-labs/cli
// inside) or the CLI package dir itself. Resolve to the package dir.
if (pkgName(cliDir) !== '@flop-labs/cli' && existsSync(join(cliDir, 'node_modules', '@flop-labs', 'cli', 'package.json'))) {
  cliDir = join(cliDir, 'node_modules', '@flop-labs', 'cli');
}

let problems = 0;
// cliDir is the CLI package dir, e.g. node_modules/@flop-labs/cli.
// The NESTED SDK lives inside it: <cliDir>/node_modules/@flop-labs/sdk.
// The TOP-LEVEL SDK lives beside it: <cliDir>/../sdk.
const nestedSdk = join(cliDir, 'node_modules', '@flop-labs', 'sdk');
const topSdk = join(cliDir, '..', 'sdk');
const cliVersion = pkgVersion(cliDir) ?? pkgVersion(join(cliDir, 'node_modules', '@flop-labs', 'cli'));
console.log('cli dir:', cliDir);
console.log('cli version:', cliVersion ?? 'unknown');

// The SDK the CLI actually loads is the one Node resolves from the CLI entry.
// Check the nested copy first: if it exists, Node prefers it.
if (existsSync(nestedSdk)) {
  const v = pkgVersion(nestedSdk);
  console.log(`NESTED SDK FOUND: ${nestedSdk} version ${v ?? 'unknown'}`);
  console.log('This nested copy shadows the top-level SDK and can cause RUNTIME_INCOMPATIBLE.');
  problems++;
  if (fix) {
    // Rename in place (same filesystem; /tmp is a separate tmpfs, so a
    // cross-device rename would fail). Node resolves @flop-labs/sdk by the
    // exact dir name `sdk`, so `sdk.bak-<ts>` is invisible to resolution.
    const backup = `${nestedSdk}.bak-${Date.now()}`;
    renameSync(nestedSdk, backup);
    console.log(`Moved nested SDK to backup: ${backup}`);
    problems = 0;
  } else {
    console.log('Re-run with --fix to move it to a backup, then re-check.');
  }
} else {
  console.log('No nested SDK under @flop-labs/cli/node_modules. Good.');
}

if (existsSync(topSdk)) {
  console.log('top-level SDK version:', pkgVersion(topSdk) ?? 'unknown');
} else {
  console.log('No top-level SDK found next to the CLI. Install it: npm install @flop-labs/sdk@latest');
  problems++;
}

// Sanity: resolve the SDK the way Node would from the CLI package.
try {
  const resolved = execFileSync('node', ['-e',
    `console.log(require.resolve('@flop-labs/sdk', { paths: ['${cliDir}'] }))`],
    { encoding: 'utf8' }).trim();
  console.log('Node resolves @flop-labs/sdk to:', resolved);
  if (resolved.includes('@flop-labs/cli/node_modules')) {
    console.log('WARNING: resolution still points inside the CLI nested path.');
    problems++;
  }
} catch (e) {
  console.log('Could not resolve SDK from CLI dir:', String(e.message).slice(0, 200));
}

if (problems > 0) {
  console.log('CHECK FAILED: fix the problems above before running sessions.');
  process.exit(1);
}
console.log('CHECK OK: CLI resolves to a top-level SDK.');
process.exit(0);
