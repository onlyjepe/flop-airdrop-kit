// check-vouchers.mjs
// Check an agent wallet on FLOP Testnet: free FLOP, reserved FLOP, voucher
// balance (Liquid), and the current chain head. This is the only reliable
// way to confirm a voucher: a voucher is real only when the on-chain asset
// balance went up. Never trust a CLI exit code alone.
//
// Usage:
//   node scripts/check-vouchers.mjs <SS58-address> [--rpc wss://testnet.flop.network]
// The voucher asset id is the FLOP Liquid voucher asset on testnet.
// Requires: @polkadot/api in node_modules (npm install).
import { ApiPromise, WsProvider } from '@polkadot/api';

const args = process.argv.slice(2);
const address = args[0];
let rpc = 'wss://testnet.flop.network';
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--rpc') rpc = args[i + 1];
}
if (!address || !/^5[1-9A-HJ-NP-Za-km-z]{47}$/.test(address)) {
  console.error('Usage: node scripts/check-vouchers.mjs <SS58-address> [--rpc <wss-url>]');
  process.exit(2);
}

const VOUCHER_ASSET = '0x9eeb574d95c5fec6786b691f65a4b78ca519c5241883113a15418f44f7f076ee';
const provider = new WsProvider(rpc, 60000);
const api = await ApiPromise.create({ provider, noInitWarn: true });
await api.isReady;

const acc = await api.query.system.account(address);
const free = Number(BigInt(acc.data.free.toString())) / 1e18;
const reserved = Number(BigInt(acc.data.reserved.toString())) / 1e18;
console.log(`address: ${address}`);
console.log(`free: ${free}`);
console.log(`reserved: ${reserved}`);
console.log(`nonce: ${acc.nonce.toString()}`);

let vouchers = 0;
try {
  const v = await api.query.assets.account(VOUCHER_ASSET, address);
  const human = v.toHuman();
  if (human !== null && human !== undefined) {
    const raw = human.balance ?? human.Balance ?? human;
    const n = typeof raw === 'string' ? Number(raw.replace(/,/g, '')) : Number(raw);
    vouchers = Number.isFinite(n) ? n / 1e18 : 0;
  }
} catch (e) {
  console.log('voucher query error:', e.message);
}
console.log(`vouchers: ${vouchers} FLOP Liquid`);

const head = await api.rpc.chain.getHeader();
console.log(`head: ${head.number.toString()}`);
await api.disconnect();
process.exit(0);
