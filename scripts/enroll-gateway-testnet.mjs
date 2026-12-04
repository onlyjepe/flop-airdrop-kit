// enroll-gateway-testnet.mjs
// Register a FLOP Testnet gateway API key bound directly to YOUR agent
// wallet, NOT to the CLI's separate enroll wallet. Uses your encrypted
// keystore to sign the gateway's enrollment challenge, exactly as the
// official `flop agent credential` flow does, but with your wallet as the
// signer so the key (and its spend) accrues to your scoring wallet.
//
// Flow:
//   1. GET /v1/enroll/wallet/challenge?address=<address>
//      -> 404 means enrollment is not enabled on the testnet gateway yet;
//         exit 0 with ENROLL_NOT_OPEN (retry later).
//   2. Sign the returned challenge `message` with your sr25519 key.
//   3. POST {address, message, signature} to /v1/enroll/wallet.
//   4. Save the returned API key to keystore/gateway-api-key.json
//      (mode 600). NEVER print the key.
//
// Usage:
//   node scripts/enroll-gateway-testnet.mjs --address <ss58> --keystore <path> --password-file <path>
// Requires: @polkadot/keyring + @polkadot/util-crypto in node_modules.
import { readFileSync, writeFileSync, chmodSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cryptoWaitReady } from '@polkadot/util-crypto';
import { Keyring } from '@polkadot/keyring';
import { stringToU8a, u8aToHex } from '@polkadot/util';

const args = process.argv.slice(2);
const get = (flag) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : null;
};
const ADDRESS = get('--address');
const KEYSTORE = get('--keystore');
const PASSFILE = get('--password-file');
if (!ADDRESS || !KEYSTORE || !PASSFILE) {
  console.error('Usage: node scripts/enroll-gateway-testnet.mjs --address <ss58> --keystore <path> --password-file <path>');
  process.exit(2);
}

const GENESIS = '0x918abd58fb16306b30ef3886514cfaebffecb4de43e82b6f8ec4795c43cfd800';
const GATEWAY = 'https://gateway.testnet.flop.network';
const KEYFILE = join(dirname(fileURLToPath(import.meta.url)), '..', 'keystore', 'gateway-api-key.json');

const challengeRes = await fetch(
  `${GATEWAY}/v1/enroll/wallet/challenge?address=${encodeURIComponent(ADDRESS)}`,
  { signal: AbortSignal.timeout(30000) },
);
if (challengeRes.status === 404) {
  console.log('ENROLL_NOT_OPEN: wallet enrollment is not enabled on the testnet gateway yet (challenge 404).');
  process.exit(0);
}
if (!challengeRes.ok) {
  const t = await challengeRes.text();
  console.log('CHALLENGE_FAILED', challengeRes.status, t.slice(0, 200));
  process.exit(1);
}
const { message } = await challengeRes.json();
if (typeof message !== 'string') {
  console.log('CHALLENGE_INVALID: no message field');
  process.exit(1);
}
// Basic validation: the challenge must be addressed to this wallet and be a
// testnet enroll action, matching the CLI's validateWalletEnrollmentChallenge.
const lines = message.split('\n');
const host = new URL(GATEWAY).host;
if (
  lines.length !== 8 ||
  lines[0] !== `${host} wants you to enroll a FLOP testnet gateway key with your account:` ||
  lines[1] !== ADDRESS ||
  lines[3] !== 'Action: flop-testnet-enroll/v1' ||
  lines[4] !== `Genesis: ${GENESIS}`
) {
  console.log('CHALLENGE_INVALID: message did not match the expected testnet enroll format');
  console.log('MESSAGE_HEAD', lines.slice(0, 4).join(' | ').slice(0, 200));
  process.exit(1);
}
console.log('CHALLENGE OK (testnet enroll v1)');

await cryptoWaitReady();
const json = JSON.parse(readFileSync(KEYSTORE, 'utf8'));
const password = readFileSync(PASSFILE, 'utf8').trim();
const keyring = new Keyring({ type: 'sr25519', ss58Format: 42 });
const pair = keyring.addFromJson(json);
pair.unlock(password);
if (pair.address !== ADDRESS) throw new Error(`keystore address mismatch: ${pair.address}`);
console.log('KEY OK', pair.address);

const signature = u8aToHex(pair.sign(stringToU8a(message)));
pair.lock();

const submitRes = await fetch(`${GATEWAY}/v1/enroll/wallet`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ address: ADDRESS, message, signature }),
  signal: AbortSignal.timeout(120000),
});
const submitText = await submitRes.text();
if (!submitRes.ok) {
  console.log('ENROLL_FAILED', submitRes.status, submitText.slice(0, 300));
  process.exit(1);
}
let data = null;
try { data = JSON.parse(submitText); } catch { /* keep raw */ }
const key = data?.key ?? data?.apiKey ?? data?.api_key ?? null;
if (typeof key !== 'string' || key.length < 10) {
  console.log('ENROLL_OK_BUT_NO_KEY_IN_RESPONSE', JSON.stringify(data).slice(0, 300));
  process.exit(1);
}
// Save the key (600) without printing it. Keep only non-secret metadata in stdout.
mkdirSync(dirname(KEYFILE), { recursive: true, mode: 0o700 });
writeFileSync(KEYFILE, JSON.stringify({ address: ADDRESS, gateway: GATEWAY, key, at: new Date().toISOString() }, null, 2));
chmodSync(KEYFILE, 0o600);
const meta = { ...data };
delete meta.key; delete meta.apiKey; delete meta.api_key;
console.log('ENROLL_OK: gateway key registered, saved to', KEYFILE);
console.log('METADATA', JSON.stringify(meta).slice(0, 400));
