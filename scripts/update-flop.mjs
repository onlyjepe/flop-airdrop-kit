// update-flop.mjs
// Auto-update the FLOP CLI and SDK to the latest published versions, then
// re-run the SDK check. Run this whenever sessions start failing with
// RUNTIME_INCOMPATIBLE, or weekly to stay current with chain upgrades.
//
// What it does:
//   1. Reads the installed @flop-labs/cli and @flop-labs/sdk versions.
//   2. Asks npm for the latest published version of each.
//   3. Installs the latest into the target dir (default: this repo's
//      node_modules, or the global install with --global).
//   4. Runs scripts/check-sdk.mjs to confirm no nested old SDK shadows it.
//   5. Prints the before/after versions. It never touches keystores,
//      passwords, or any wallet file.
//
// Usage:
//   node scripts/update-flop.mjs [--global] [--dry-run]
//   --global   update the global npm install instead of the local one
//   --dry-run  report what would change without installing anything
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const globalInstall = args.includes('--global');
const dryRun = args.includes('--dry-run');
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

function sh(cmd, cmdArgs, opts = {}) {
  return execFileSync(cmd, cmdArgs, { encoding: 'utf8', ...opts }).trim();
}

function installedVersion(pkg, cwd) {
  // Read the version from the package.json file directly. Using require()
  // here would print a stack trace to stderr for a missing module.
  const parts = pkg.split('/');
  const scoped = pkg.startsWith('@') ? join(parts[0], parts[1]) : parts[0];
  const p = join(cwd, 'node_modules', scoped, 'package.json');
  try {
    return JSON.parse(readFileSync(p, 'utf8')).version ?? null;
  } catch {
    return null;
  }
}

function latestVersion(pkg) {
  try {
    return sh('npm', ['view', pkg, 'version']);
  } catch (e) {
    console.log(`Could not query latest ${pkg}:`, String(e.message).slice(0, 200));
    return null;
  }
}

const pkgs = ['@flop-labs/cli', '@flop-labs/sdk'];
const target = globalInstall ? '(global)' : repoRoot;
console.log(`Target: ${target}${dryRun ? ' (dry run)' : ''}`);

for (const pkg of pkgs) {
  const before = installedVersion(pkg, globalInstall ? process.cwd() : repoRoot);
  const latest = latestVersion(pkg);
  console.log(`${pkg}: installed ${before ?? 'not found'}, latest ${latest ?? 'unknown'}`);
  if (!latest) continue;
  if (before === latest) {
    console.log(`  up to date.`);
    continue;
  }
  if (dryRun) {
    console.log(`  would update ${before ?? 'none'} -> ${latest}`);
    continue;
  }
  console.log(`  updating to ${latest}...`);
  try {
    if (globalInstall) {
      sh('npm', ['install', '-g', `${pkg}@${latest}`]);
    } else {
      sh('npm', ['install', `${pkg}@${latest}`], { cwd: repoRoot });
    }
    const after = installedVersion(pkg, globalInstall ? process.cwd() : repoRoot);
    console.log(`  now ${after ?? 'unknown'}`);
  } catch (e) {
    console.log(`  UPDATE FAILED for ${pkg}:`, String(e.message).slice(0, 300));
  }
}

// Re-check: a fresh install can recreate the nested old SDK.
// Skip in dry-run mode: nothing was installed, so there is nothing to re-check.
if (dryRun) {
  console.log('\nDry run: skipping SDK re-check (nothing installed).');
  console.log('UPDATE DONE (dry run).');
  process.exit(0);
}
console.log('\nRe-running SDK check...');
try {
  const out = sh('node', [join(repoRoot, 'scripts', 'check-sdk.mjs'), '--fix']);
  console.log(out);
} catch (e) {
  console.log((e.stdout || '').toString());
  console.log('SDK CHECK FAILED after update. See output above; do not run sessions until it passes.');
  process.exit(1);
}
console.log('UPDATE DONE.');
process.exit(0);
