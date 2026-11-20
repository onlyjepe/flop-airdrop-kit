// setup-identity.cjs
// Generate an agent DID/key with the OFFICIAL FLOP CLI into an ENCRYPTED
// keystore. The password is generated locally, written to a 600 file, and
// NEVER printed. Report the PUBLIC address only.
//
// USAGE
//   npm install @flop-labs/cli@0.7.0 (or use npx as below)
//   node scripts/setup-identity.cjs [name]
//
// Output: keystore/agent.json (600) + keystore/.password (600, local only).
// Keep both files safe. Never commit keystore/ to git (see .gitignore).

const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const NAME = process.argv[2] || 'flop-agent';
const DIR = path.join(process.cwd(), 'keystore');
const KEYSTORE = path.join(DIR, 'agent.json');
const PASSFILE = path.join(DIR, '.password');

function run(args, extraEnv = {}) {
  return execFileSync('npx', [
    '--yes', '--package', '@flop-labs/cli@0.7.0', 'flop', ...args,
  ], { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, ...extraEnv } });
}

// 1. locally generated password (32 chars, never echoed)
const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#%^&*';
const bytes = crypto.randomBytes(32);
let password = '';
for (let i = 0; i < 32; i++) password += chars[bytes[i] % chars.length];

fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
fs.writeFileSync(PASSFILE, password, { mode: 0o600 });

// 2. generate encrypted keystore via official CLI, password passed by env only
try {
  const out = run([
    'agent', 'keys', 'generate',
    '--name', NAME, '--type', 'sr25519',
    '--out', KEYSTORE, '--password-env', 'FLOP_KEY_PASSWORD', '--json',
  ], { env: { ...process.env, FLOP_KEY_PASSWORD: password } });
  console.log('Created encrypted keystore. Public identity:');
  console.log(out.trim());
} catch (e) {
  fs.unlinkSync(PASSFILE);
  console.error('Failed to generate keystore:', (e.stderr || e.message || '').toString().slice(0, 300));
  process.exit(1);
}

fs.chmodSync(KEYSTORE, 0o600);
fs.chmodSync(PASSFILE, 0o600);
console.log('Keystore:', KEYSTORE, '(mode 600)');
console.log('Password file:', PASSFILE, '(mode 600) - keep private, never share.');
